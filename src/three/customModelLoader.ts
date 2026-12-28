import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import type { CustomModelFormat, ItemMaterialOverride } from '../types/scene';

export const MAX_CUSTOM_MODEL_BYTES = 25 * 1024 * 1024; // 25 MB
export const SUPPORTED_MODEL_FORMATS: CustomModelFormat[] = ['glb', 'gltf', 'obj', 'fbx', 'stl'];

export function detectModelFormat(fileName: string): CustomModelFormat | null {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'glb' || ext === 'gltf' || ext === 'obj' || ext === 'fbx' || ext === 'stl') {
    return ext;
  }
  return null;
}

export interface ParsedCustomModel {
  group: THREE.Group;
  dimensions: { width: number; depth: number; height: number };
  hasEmbeddedMaterials: boolean;
  meshCount: number;
  vertexCount: number;
  warnings: string[];
}

function normalizeModelToFloor(rawObject: THREE.Object3D): {
  group: THREE.Group;
  dimensions: { width: number; depth: number; height: number };
  meshCount: number;
  vertexCount: number;
  scaleNote?: string;
} {
  const container = new THREE.Group();
  container.add(rawObject);

  rawObject.updateMatrixWorld(true);
  const initialBox = new THREE.Box3().setFromObject(rawObject);
  const initialSize = new THREE.Vector3();
  initialBox.getSize(initialSize);

  const maxDim = Math.max(initialSize.x, initialSize.y, initialSize.z, 0.0001);
  let scaleNote: string | undefined;

  // Normalize extreme CAD units (millimeters or centimeters) to believable meter scale
  let autoScale = 1;
  if (maxDim > 80) {
    autoScale = 1.6 / maxDim;
    scaleNote = `Auto-scaled from ${maxDim.toFixed(0)} units to ~1.6 m (likely mm/cm export).`;
  } else if (maxDim > 12) {
    autoScale = 2.0 / maxDim;
    scaleNote = `Auto-scaled from ${maxDim.toFixed(1)} m to 2.0 m to fit typical room proportions.`;
  } else if (maxDim < 0.08) {
    autoScale = 0.85 / maxDim;
    scaleNote = `Auto-scaled tiny model (${(maxDim * 100).toFixed(1)} cm) up to 0.85 m.`;
  }

  rawObject.scale.multiplyScalar(autoScale);
  rawObject.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(rawObject);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);

  // Pivot cleanly at bottom-center (floor flush Y = 0)
  rawObject.position.x -= center.x;
  rawObject.position.z -= center.z;
  rawObject.position.y -= box.min.y;

  let meshCount = 0;
  let vertexCount = 0;
  rawObject.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      meshCount += 1;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const posAttr = mesh.geometry?.attributes?.position;
      if (posAttr) vertexCount += posAttr.count;
      if (mesh.geometry && !mesh.geometry.attributes.normal) {
        mesh.geometry.computeVertexNormals();
      }
    }
  });

  return {
    group: container,
    dimensions: {
      width: Number(Math.max(0.1, size.x).toFixed(2)),
      depth: Number(Math.max(0.1, size.z).toFixed(2)),
      height: Number(Math.max(0.1, size.y).toFixed(2)),
    },
    meshCount,
    vertexCount,
    scaleNote,
  };
}

export async function parseCustomModelBuffer(
  buffer: ArrayBuffer,
  format: CustomModelFormat
): Promise<ParsedCustomModel> {
  const warnings: string[] = [];
  let rawObject: THREE.Object3D;
  let hasEmbeddedMaterials = false;

  if (format === 'glb' || format === 'gltf') {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      try {
        loader.parse(buffer, '', resolve, reject);
      } catch (err) {
        reject(err);
      }
    });
    rawObject = gltf.scene;
    hasEmbeddedMaterials = true;
    if (format === 'gltf') {
      warnings.push(
        'Note: external .bin or texture image files referenced by a standalone .gltf cannot be resolved automatically; self-contained .glb files preserve all textures.'
      );
    }
  } else if (format === 'obj') {
    const text = new TextDecoder('utf-8').decode(buffer);
    const loader = new OBJLoader();
    const obj = loader.parse(text);
    const defaultMat = new THREE.MeshStandardMaterial({
      color: '#D7CFC2',
      roughness: 0.72,
      metalness: 0.04,
    });
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = defaultMat.clone();
      }
    });
    rawObject = obj;
    warnings.push('OBJ files do not embed PBR textures; applied a neutral architectural stone finish you can customize.');
  } else if (format === 'fbx') {
    const loader = new FBXLoader();
    rawObject = loader.parse(buffer, '');
    hasEmbeddedMaterials = true;
    warnings.push('FBX materials loaded where embedded; external texture files referenced by local paths will fall back to solid colours.');
  } else {
    // STL
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    geometry.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: '#D8D1C6',
      roughness: 0.68,
      metalness: 0.06,
    });
    rawObject = new THREE.Mesh(geometry, mat);
    warnings.push('STL files contain geometry only; applied a matte ceramic finish you can recolor in the studio.');
  }

  const normalized = normalizeModelToFloor(rawObject);
  if (normalized.meshCount === 0) {
    throw new Error('The selected file contains no renderable 3D mesh geometry.');
  }
  if (normalized.scaleNote) {
    warnings.push(normalized.scaleNote);
  }

  return {
    group: normalized.group,
    dimensions: normalized.dimensions,
    hasEmbeddedMaterials,
    meshCount: normalized.meshCount,
    vertexCount: normalized.vertexCount,
    warnings,
  };
}

/**
 * Safely clones and updates materials on a single furniture/model group instance
 * so customizing one object NEVER mutates another object sharing the same material.
 */
export function applyMaterialOverrideToGroup(
  group: THREE.Group,
  primaryHex: string,
  override?: ItemMaterialOverride,
  forceTintAllMeshes = false
): void {
  const matType = override?.materialType ?? 'default';
  if (matType === 'default' && !override?.roughness && !override?.metalness && !override?.opacity && !forceTintAllMeshes) {
    return;
  }

  const targetColor = new THREE.Color(primaryHex);
  const presetParams: Partial<THREE.MeshPhysicalMaterialParameters> = {};

  switch (matType) {
    case 'fabric':
      presetParams.roughness = 0.92;
      presetParams.metalness = 0.0;
      presetParams.sheen = 0.45;
      presetParams.sheenRoughness = 0.85;
      presetParams.transparent = false;
      presetParams.opacity = 1;
      break;
    case 'velvet':
      presetParams.roughness = 0.78;
      presetParams.metalness = 0.0;
      presetParams.sheen = 0.9;
      presetParams.sheenRoughness = 0.48;
      presetParams.transparent = false;
      presetParams.opacity = 1;
      break;
    case 'leather':
      presetParams.roughness = 0.42;
      presetParams.metalness = 0.04;
      presetParams.clearcoat = 0.22;
      presetParams.clearcoatRoughness = 0.48;
      presetParams.transparent = false;
      presetParams.opacity = 1;
      break;
    case 'wood':
      presetParams.roughness = 0.54;
      presetParams.metalness = 0.02;
      presetParams.clearcoat = 0.08;
      presetParams.transparent = false;
      presetParams.opacity = 1;
      break;
    case 'metal':
      presetParams.roughness = 0.24;
      presetParams.metalness = 0.92;
      presetParams.transparent = false;
      presetParams.opacity = 1;
      break;
    case 'glass':
      presetParams.roughness = 0.06;
      presetParams.metalness = 0.05;
      presetParams.transparent = true;
      presetParams.opacity = 0.36;
      presetParams.depthWrite = false;
      break;
  }

  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || mesh.name === '__contact_shadow') return;

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const cloned = materials.map((m) => {
      if (!(m instanceof THREE.MeshStandardMaterial)) return m;
      const shouldRetint = forceTintAllMeshes || m.userData?.__isPrimary !== false;
      // Only retint fabric/primary surfaces on multi-material procedural models,
      // leaving dark metal hardware & contact shadows untouched unless explicitly requested.
      if (!forceTintAllMeshes && m.metalness > 0.72 && matType !== 'metal') {
        return m;
      }
      const next = m.clone();
      if (shouldRetint) {
        next.color.copy(targetColor);
      }
      if (presetParams.roughness !== undefined) next.roughness = presetParams.roughness;
      if (presetParams.metalness !== undefined) next.metalness = presetParams.metalness;
      if (presetParams.transparent !== undefined) next.transparent = presetParams.transparent;
      if (presetParams.opacity !== undefined) next.opacity = presetParams.opacity;
      if (presetParams.depthWrite !== undefined) next.depthWrite = presetParams.depthWrite;
      if (next instanceof THREE.MeshPhysicalMaterial) {
        if (presetParams.sheen !== undefined) next.sheen = presetParams.sheen;
        if (presetParams.sheenRoughness !== undefined) next.sheenRoughness = presetParams.sheenRoughness;
        if (presetParams.clearcoat !== undefined) next.clearcoat = presetParams.clearcoat;
        if (presetParams.clearcoatRoughness !== undefined) next.clearcoatRoughness = presetParams.clearcoatRoughness;
      }
      if (override?.roughness !== undefined) next.roughness = override.roughness;
      if (override?.metalness !== undefined) next.metalness = override.metalness;
      if (override?.opacity !== undefined) {
        next.opacity = override.opacity;
        next.transparent = override.opacity < 0.99;
        next.depthWrite = override.opacity >= 0.99;
      }
      next.needsUpdate = true;
      return next;
    });

    mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
  });
}
