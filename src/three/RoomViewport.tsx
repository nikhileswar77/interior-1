import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  CameraPresetId,
  CameraViewMode,
  RenderQuality,
  RenderSettings,
  SceneDocument,
  SceneItem,
  TransformMode,
  WallOpening,
  WallSide,
  WallSurfaceType,
} from '../types/scene';
import { clampItemToRoom, snapValue } from '../lib/sceneLogic';
import { loadCustomModelBinary } from '../lib/modelStore';
import {
  createCeilingTexture,
  createContactShadowTexture,
  createFloorTextureSet,
  createPlasterBumpTexture,
  createWallTextureSet,
} from './textures';
import { buildFurnitureGroup, disposeGroup } from './furniture';
import { applyMaterialOverrideToGroup, parseCustomModelBuffer } from './customModelLoader';

export interface RoomViewportHandle {
  renderSnapshot: (quality: RenderQuality) => string | null;
  resetCamera: () => void;
  setCameraPreset: (preset: CameraPresetId) => void;
  getCameraState: () => { position: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } } | null;
  setCameraState: (position: { x: number; y: number; z: number }, target: { x: number; y: number; z: number }) => void;
}

interface RoomViewportProps {
  sceneDoc: SceneDocument;
  selectedItemId: string | null;
  transformMode: TransformMode;
  viewMode: CameraViewMode;
  showGrid: boolean;
  snapToGrid?: boolean;
  allowYAxis?: boolean;
  renderSettings?: RenderSettings;
  collidingIds?: string[];
  darkTheme: boolean;
  onSelectItem: (itemId: string | null) => void;
  onUpdateItemTransform: (
    itemId: string,
    patch: { x: number; y: number; z: number; rotationY: number; scale: number }
  ) => void;
}

// Pre-allocated scratch objects to avoid GC in animation loops
const _camTarget = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _ndc = new THREE.Vector2();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const RoomViewport = forwardRef<RoomViewportHandle, RoomViewportProps>(
  function RoomViewport(
    {
      sceneDoc,
      selectedItemId,
      transformMode,
      viewMode,
      showGrid,
      snapToGrid = false,
      allowYAxis = false,
      renderSettings,
      collidingIds = [],
      darkTheme,
      onSelectItem,
      onUpdateItemTransform,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);

    const onSelectRef = useRef(onSelectItem);
    const onTransformRef = useRef(onUpdateItemTransform);
    const sceneDocRef = useRef(sceneDoc);
    const viewModeRef = useRef(viewMode);
    const selectedIdRef = useRef(selectedItemId);
    const darkRef = useRef(darkTheme);
    const snapRef = useRef(snapToGrid);
    const collidingRef = useRef<string[]>(collidingIds);
    const renderSettingsRef = useRef<RenderSettings | undefined>(renderSettings);
    const allowYRef = useRef(allowYAxis);

    onSelectRef.current = onSelectItem;
    onTransformRef.current = onUpdateItemTransform;
    sceneDocRef.current = sceneDoc;
    viewModeRef.current = viewMode;
    selectedIdRef.current = selectedItemId;
    darkRef.current = darkTheme;
    snapRef.current = snapToGrid;
    collidingRef.current = collidingIds;
    renderSettingsRef.current = renderSettings;
    allowYRef.current = allowYAxis;

    const engineRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      orbit: OrbitControls;
      gizmo: TransformControls;
      roomGroup: THREE.Group;
      itemsGroup: THREE.Group;
      gridHelper: THREE.GridHelper;
      hemiLight: THREE.HemisphereLight;
      keyLight: THREE.DirectionalLight;
      fillLight: THREE.DirectionalLight;
      warmPool: THREE.PointLight;
      windowSoftbox?: THREE.RectAreaLight;
      selectionRing: THREE.Mesh;
      itemMap: Map<string, THREE.Group>;
      itemSignatureMap: Map<string, string>;
      customModelCache: Map<string, THREE.Group>;
      customModelLoading: Set<string>;
      contactShadowTex: THREE.CanvasTexture;
      plasterBumpTex: THREE.CanvasTexture;
      floorDispose?: () => void;
      wallDisposes: Array<() => void>;
      ceilingTex?: THREE.CanvasTexture;
      isSoftwareGl: boolean;
      requestRender: () => void;
      startCameraTransition: (pos: THREE.Vector3, target: THREE.Vector3) => void;
    } | null>(null);

    // Helper: compute lighting values from doc + quality settings
    const applyLighting = (doc: SceneDocument) => {
      const eng = engineRef.current;
      if (!eng) return;
      const rs = renderSettingsRef.current;
      const { brightness, exposure, warmth } = doc.lighting;
      const warmColor = new THREE.Color('#FFD9A8').lerp(new THREE.Color('#FFF6E8'), 1 - warmth * 0.72);
      const skyFill = new THREE.Color('#C8D6E8').lerp(new THREE.Color('#E3D7C5'), warmth * 0.52);
      eng.keyLight.color.copy(warmColor);
      eng.keyLight.intensity = 1.2 * brightness;
      eng.hemiLight.color.copy(skyFill);
      eng.hemiLight.groundColor.set('#6E5C47');
      eng.hemiLight.intensity = (0.44 + (rs?.aoStrength ?? 0.5) * 0.14) * brightness;
      eng.fillLight.intensity = 0.28 * brightness;
      eng.warmPool.intensity = (0.3 + warmth * 0.85) * brightness;
      eng.warmPool.color.set(warmth > 0.6 ? '#FFD192' : '#FFEED4');
      if (eng.windowSoftbox) {
        eng.windowSoftbox.intensity = (rs?.lightingQuality === 'enhanced' ? 2.4 : 1.4) * brightness;
        eng.windowSoftbox.color.copy(skyFill);
      }
      eng.scene.environmentIntensity = rs?.reflectionIntensity ?? 0.42;
      eng.renderer.toneMappingExposure = Math.min(1.26, exposure * 0.9);

      if (!eng.isSoftwareGl && rs) {
        const nextRes = rs.shadowResolution;
        if (eng.keyLight.shadow.mapSize.width !== nextRes) {
          eng.keyLight.shadow.mapSize.width = nextRes;
          eng.keyLight.shadow.mapSize.height = nextRes;
          eng.keyLight.shadow.map?.dispose();
          eng.keyLight.shadow.map = null;
        }
      }
    };

    // Helper: rebuild architectural room shell
    const rebuildRoomShell = (doc: SceneDocument) => {
      const eng = engineRef.current;
      if (!eng) return;
      while (eng.roomGroup.children.length > 0) {
        const child = eng.roomGroup.children[0];
        eng.roomGroup.remove(child);
        disposeGroup(child);
      }
      eng.floorDispose?.();
      for (const d of eng.wallDisposes) d();
      eng.wallDisposes = [];
      eng.ceilingTex?.dispose();

      const { width, length, height } = doc.dimensions;
      const halfW = width / 2;
      const halfL = length / 2;
      const wallThick = 0.14;
      const maxAniso = eng.renderer.capabilities.getMaxAnisotropy();

      // Floor with procedural PBR albedo + bump + roughness maps and user color tint
      const floorSet = createFloorTextureSet(doc.surfaces.floorMaterial, maxAniso, width, length);
      eng.floorDispose = floorSet.dispose;
      const defaultFloorRough =
        doc.surfaces.floorMaterial === 'honed_travertine' ||
        doc.surfaces.floorMaterial === 'terrazzo_stone'
          ? 0.42
          : 0.62;
      const floorMesh = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.08, 0.12, length + 0.08),
        new THREE.MeshPhysicalMaterial({
          color: doc.surfaces.floorColorTint || '#FFFFFF',
          map: floorSet.map,
          bumpMap: floorSet.bumpMap,
          bumpScale: 0.016,
          roughnessMap: floorSet.roughnessMap,
          roughness: doc.surfaces.floorRoughness ?? defaultFloorRough,
          metalness: 0.03,
          clearcoat:
            doc.surfaces.floorMaterial === 'honed_travertine' ||
            doc.surfaces.floorMaterial === 'terrazzo_stone'
              ? 0.18
              : 0.05,
          clearcoatRoughness: 0.35,
        })
      );
      floorMesh.position.y = -0.06;
      floorMesh.receiveShadow = true;
      eng.roomGroup.add(floorMesh);

      // Exterior thin plinth shadow skirt for crisp architectural presentation
      const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.36, 0.16, length + 0.36),
        new THREE.MeshStandardMaterial({
          color: darkRef.current ? '#23221E' : '#DAD4C8',
          roughness: 0.85,
          metalness: 0.02,
        })
      );
      plinth.position.y = -0.18;
      plinth.receiveShadow = true;
      eng.roomGroup.add(plinth);

      // Independent per-wall material helper (color, surface texture, roughness)
      const wallTexCache = new Map<WallSurfaceType, ReturnType<typeof createWallTextureSet>>();
      const getWallTex = (surface: WallSurfaceType) => {
        let found = wallTexCache.get(surface);
        if (!found) {
          found = createWallTextureSet(surface, maxAniso);
          wallTexCache.set(surface, found);
          eng.wallDisposes.push(found.dispose);
        }
        return found;
      };

      const makeWallMat = (side: WallSide) => {
        const wallCfg = doc.surfaces.walls?.[side];
        const useAccent =
          !wallCfg && doc.surfaces.accentWallSide === side && Boolean(doc.surfaces.accentWallColor);
        const color = wallCfg?.color ?? (useAccent ? doc.surfaces.accentWallColor! : doc.surfaces.wallColor);
        const surfaceType: WallSurfaceType = wallCfg?.surfaceType ?? doc.surfaces.wallSurfaceType ?? 'plaster';
        const roughness =
          wallCfg?.roughness ??
          doc.surfaces.wallRoughness ??
          (surfaceType === 'marble' ? 0.28 : surfaceType === 'tiles' ? 0.36 : 0.88);
        const tex = getWallTex(surfaceType);
        return new THREE.MeshPhysicalMaterial({
          color,
          map: surfaceType === 'plaster' ? null : tex.map,
          bumpMap: tex.bumpMap,
          bumpScale: surfaceType === 'wood' || surfaceType === 'stone' ? 0.022 : 0.009,
          roughness,
          metalness: surfaceType === 'marble' ? 0.04 : 0.0,
          clearcoat: surfaceType === 'marble' ? 0.35 : surfaceType === 'tiles' ? 0.28 : 0,
          clearcoatRoughness: surfaceType === 'marble' ? 0.2 : 0.32,
        });
      };

      const baseboardMat = new THREE.MeshStandardMaterial({
        color: '#E7E2D9',
        roughness: 0.65,
        metalness: 0.02,
      });

      const addWallBaseboard = (side: 'north' | 'south' | 'east' | 'west') => {
        const bh = 0.11;
        const bt = 0.025;
        if (side === 'north' || side === 'south') {
          const z = side === 'north' ? -halfL + bt / 2 : halfL - bt / 2;
          const bb = new THREE.Mesh(new THREE.BoxGeometry(width, bh, bt), baseboardMat);
          bb.position.set(0, bh / 2, z);
          eng.roomGroup.add(bb);
        } else {
          const x = side === 'west' ? -halfW + bt / 2 : halfW - bt / 2;
          const bb = new THREE.Mesh(new THREE.BoxGeometry(bt, bh, length), baseboardMat);
          bb.position.set(x, bh / 2, 0);
          eng.roomGroup.add(bb);
        }
      };

      // North (-Z) and West (-X) are full primary studio walls
      const northWall = new THREE.Mesh(
        new THREE.BoxGeometry(width + wallThick * 2, height, wallThick),
        makeWallMat('north')
      );
      northWall.position.set(0, height / 2, -halfL - wallThick / 2);
      northWall.receiveShadow = true;
      eng.roomGroup.add(northWall);
      addWallBaseboard('north');

      const westWall = new THREE.Mesh(
        new THREE.BoxGeometry(wallThick, height, length + wallThick),
        makeWallMat('west')
      );
      westWall.position.set(-halfW - wallThick / 2, height / 2, 0);
      westWall.receiveShadow = true;
      eng.roomGroup.add(westWall);
      addWallBaseboard('west');

      // East & South walls are low architectural cutaways in Orbit/Top view for unobstructed visibility,
      // and full walls in Walkthrough mode!
      const isWalk = viewModeRef.current === 'walkthrough';
      const eastH = isWalk ? height : 0.24;
      const eastWall = new THREE.Mesh(
        new THREE.BoxGeometry(wallThick, eastH, length + wallThick),
        makeWallMat('east')
      );
      eastWall.position.set(halfW + wallThick / 2, eastH / 2, 0);
      eastWall.receiveShadow = true;
      eng.roomGroup.add(eastWall);

      const southH = isWalk ? height : 0.24;
      const southWall = new THREE.Mesh(
        new THREE.BoxGeometry(width + wallThick * 2, southH, wallThick),
        makeWallMat('south')
      );
      southWall.position.set(0, southH / 2, halfL + wallThick / 2);
      southWall.receiveShadow = true;
      eng.roomGroup.add(southWall);

      // Subtle architectural ceiling (visible from walkthrough or if toggled in high view)
      if (doc.surfaces.showCeiling && isWalk) {
        const ceilTex = createCeilingTexture(doc.surfaces.ceilingFinish, maxAniso);
        eng.ceilingTex = ceilTex;
        const ceil = new THREE.Mesh(
          new THREE.PlaneGeometry(width + 0.1, length + 0.1),
          new THREE.MeshStandardMaterial({
            color: doc.surfaces.ceilingFinish === 'oak_slats' ? '#FFFFFF' : doc.surfaces.ceilingColor,
            map: ceilTex,
            roughness: 0.92,
            side: THREE.DoubleSide,
          })
        );
        ceil.rotation.x = Math.PI / 2;
        ceil.position.y = height;
        eng.roomGroup.add(ceil);
      }

      // Render architectural openings (windows with mullions + sheer linen curtains; doors with jambs)
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#2F2D29',
        roughness: 0.34,
        metalness: 0.85,
      });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: '#EDF3F7',
        emissive: '#FFF5E4',
        emissiveIntensity: 0.45,
        roughness: 0.08,
        metalness: 0.05,
        transparent: true,
        opacity: 0.55,
      });
      const curtainMat = new THREE.MeshStandardMaterial({
        color: '#EFEAE0',
        roughness: 0.96,
        transparent: true,
        opacity: 0.72,
      });
      const doorWoodMat = new THREE.MeshStandardMaterial({
        color: '#6A503B',
        roughness: 0.52,
        metalness: 0.04,
      });
      const bronzeMat = new THREE.MeshStandardMaterial({
        color: '#9A805F',
        roughness: 0.28,
        metalness: 0.9,
      });

      const addOpening = (op: WallOpening) => {
        if (op.wall === 'east' && !isWalk && op.type === 'door') {
          // Place subtle door threshold marker on cutaway edge so room layout stays legible
          const marker = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.25, op.width), doorWoodMat);
          marker.position.set(halfW + 0.07, 0.125, op.offset);
          eng.roomGroup.add(marker);
          return;
        }
        if (op.wall === 'south' && !isWalk) return;

        const g = new THREE.Group();
        const oy = op.sillHeight + op.height / 2;

        if (op.type === 'window') {
          const pane = new THREE.Mesh(new THREE.PlaneGeometry(op.width, op.height), glassMat);
          g.add(pane);
          // Perimeter mullions
          const t = 0.045;
          const topBar = new THREE.Mesh(new THREE.BoxGeometry(op.width + t * 2, t, 0.08), frameMat);
          topBar.position.y = op.height / 2;
          g.add(topBar);
          const botBar = new THREE.Mesh(new THREE.BoxGeometry(op.width + t * 2, t, 0.08), frameMat);
          botBar.position.y = -op.height / 2;
          g.add(botBar);
          for (const mx of [-op.width / 2, 0, op.width / 2]) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(t, op.height, 0.08), frameMat);
            m.position.x = mx;
            g.add(m);
          }
          // Flanking sheer curtains
          for (const side of [-1, 1]) {
            const drape = new THREE.Mesh(
              new THREE.BoxGeometry(0.32, Math.min(height - 0.18, op.height + 0.35), 0.07),
              curtainMat
            );
            drape.position.set(side * (op.width / 2 + 0.14), (height / 2) - oy, 0.08);
            g.add(drape);
          }
        } else {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(op.width, op.height, 0.06), doorWoodMat);
          g.add(panel);
          const jambT = 0.06;
          for (const s of [-1, 1]) {
            const j = new THREE.Mesh(new THREE.BoxGeometry(jambT, op.height + jambT, 0.11), frameMat);
            j.position.x = s * (op.width / 2 + jambT / 2);
            g.add(j);
          }
          const head = new THREE.Mesh(new THREE.BoxGeometry(op.width + jambT * 2, jambT, 0.11), frameMat);
          head.position.y = op.height / 2 + jambT / 2;
          g.add(head);
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.05), bronzeMat);
          handle.position.set(op.width / 2 - 0.12, -0.05, 0.05);
          g.add(handle);
        }

        if (op.wall === 'west') {
          g.position.set(-halfW + 0.015, oy, op.offset);
          g.rotation.y = Math.PI / 2;
        } else if (op.wall === 'east') {
          g.position.set(halfW - 0.015, oy, op.offset);
          g.rotation.y = -Math.PI / 2;
        } else if (op.wall === 'north') {
          g.position.set(op.offset, oy, -halfL + 0.015);
        } else {
          g.position.set(op.offset, oy, halfL - 0.015);
          g.rotation.y = Math.PI;
        }
        eng.roomGroup.add(g);
      };

      doc.openings.forEach(addOpening);
      // Adjust grid helper scale
      eng.gridHelper.position.y = 0.004;
      eng.gridHelper.scale.set(width / 10, 1, length / 10);
      eng.keyLight.target.position.set(0, 0, 0);
    };

    // Helper: sync furniture meshes against SceneDocument.items
    const syncFurniture = (items: SceneItem[]) => {
      const eng = engineRef.current;
      if (!eng) return;

      const activeIds = new Set(items.map((i) => i.id));
      // Remove deleted items
      for (const [id, grp] of eng.itemMap.entries()) {
        if (!activeIds.has(id)) {
          if (eng.gizmo.object === grp) eng.gizmo.detach();
          eng.itemsGroup.remove(grp);
          disposeGroup(grp);
          eng.itemMap.delete(id);
          eng.itemSignatureMap.delete(id);
        }
      }

      for (const item of items) {
        const ovSig = item.materialOverride
          ? `${item.materialOverride.materialType ?? ''}:${item.materialOverride.roughness ?? ''}:${item.materialOverride.metalness ?? ''}:${item.materialOverride.opacity ?? ''}`
          : '';
        const sig = `${item.customModel?.id ?? item.modelId}|${item.color}|${item.secondaryColor ?? ''}|${ovSig}`;
        let grp = eng.itemMap.get(item.id);
        if (!grp || eng.itemSignatureMap.get(item.id) !== sig) {
          if (grp) {
            if (eng.gizmo.object === grp) eng.gizmo.detach();
            eng.itemsGroup.remove(grp);
            disposeGroup(grp);
          }

          if (item.customModel) {
            const cachedProto = eng.customModelCache.get(item.customModel.id);
            if (cachedProto) {
              grp = cachedProto.clone(true);
              grp.userData.itemId = item.id;
              const hasOverride =
                Boolean(item.materialOverride?.materialType && item.materialOverride.materialType !== 'default') ||
                item.materialOverride?.roughness !== undefined ||
                item.materialOverride?.metalness !== undefined ||
                item.materialOverride?.opacity !== undefined ||
                item.color !== item.originalColor;
              if (hasOverride) {
                applyMaterialOverrideToGroup(grp, item.color, item.materialOverride, true);
              }
            } else {
              // Lightweight placeholder while loading binary from IndexedDB
              grp = new THREE.Group();
              grp.userData.itemId = item.id;
              const ph = new THREE.Mesh(
                new THREE.BoxGeometry(item.dimensions.width, item.dimensions.height, item.dimensions.depth),
                new THREE.MeshStandardMaterial({
                  color: item.color,
                  transparent: true,
                  opacity: 0.35,
                  wireframe: true,
                })
              );
              ph.position.y = item.dimensions.height / 2;
              grp.add(ph);

              const customRef = item.customModel;
              if (!eng.customModelLoading.has(customRef.id)) {
                eng.customModelLoading.add(customRef.id);
                loadCustomModelBinary(customRef.id)
                  .then((rec) => (rec ? parseCustomModelBuffer(rec.buffer, rec.format) : null))
                  .then((parsed) => {
                    eng.customModelLoading.delete(customRef.id);
                    if (!parsed) return;
                    eng.customModelCache.set(customRef.id, parsed.group);
                    // Trigger clean rebuild for all instances referencing this model
                    for (const [k, v] of eng.itemSignatureMap.entries()) {
                      if (v.startsWith(`${customRef.id}|`)) eng.itemSignatureMap.delete(k);
                    }
                    syncFurniture(sceneDocRef.current.items);
                    eng.requestRender();
                  })
                  .catch(() => {
                    eng.customModelLoading.delete(customRef.id);
                  });
              }
            }
          } else {
            grp = buildFurnitureGroup(item, eng.contactShadowTex);
            if (item.materialOverride) {
              applyMaterialOverrideToGroup(grp, item.color, item.materialOverride, false);
            }
          }

          eng.itemsGroup.add(grp);
          eng.itemMap.set(item.id, grp);
          eng.itemSignatureMap.set(item.id, sig);
        }
        grp.position.set(item.position.x, item.position.y, item.position.z);
        grp.rotation.set(0, item.rotationY, 0);
        grp.scale.setScalar(item.scale);
        grp.visible = item.hidden
          ? false
          : item.ceilingMounted
            ? viewModeRef.current === 'walkthrough'
            : true;
      }

      // Attach gizmo & selection halo (skip gizmo when locked or hidden)
      const selId = selectedIdRef.current;
      if (selId && viewModeRef.current !== 'walkthrough') {
        const target = eng.itemMap.get(selId);
        const item = items.find((i) => i.id === selId);
        if (target && item && !item.hidden) {
          if (item.locked) {
            eng.gizmo.detach();
          } else {
            eng.gizmo.attach(target);
          }
          eng.selectionRing.visible = true;
          eng.selectionRing.position.set(target.position.x, 0.018, target.position.z);
          const r = Math.max(item.dimensions.width, item.dimensions.depth) * 0.56 * item.scale;
          eng.selectionRing.scale.set(r, r, 1);
          const isColliding = collidingRef.current.includes(selId);
          (eng.selectionRing.material as THREE.MeshBasicMaterial).color.set(
            item.locked ? '#8A7152' : isColliding ? '#B86B2B' : '#565A42'
          );
        } else {
          eng.gizmo.detach();
          eng.selectionRing.visible = false;
        }
      } else {
        eng.gizmo.detach();
        eng.selectionRing.visible = false;
      }
    };

    useImperativeHandle(ref, () => ({
      renderSnapshot(quality: RenderQuality): string | null {
        const eng = engineRef.current;
        if (!eng) return null;
        const prevPR = eng.renderer.getPixelRatio();
        const prevGrid = eng.gridHelper.visible;
        const prevRing = eng.selectionRing.visible;
        const prevGizmo = eng.gizmo.getHelper().visible;

        eng.gridHelper.visible = false;
        eng.selectionRing.visible = false;
        eng.gizmo.getHelper().visible = false;
        eng.gizmo.detach();

        const targetPR =
          quality === 'ultra' ? (eng.isSoftwareGl ? 1.5 : 2.5) : quality === 'high' ? (eng.isSoftwareGl ? 1.15 : 1.75) : 0.9;
        eng.renderer.setPixelRatio(targetPR);
        eng.renderer.render(eng.scene, eng.camera);
        const dataUrl = eng.renderer.domElement.toDataURL('image/png');

        eng.renderer.setPixelRatio(prevPR);
        eng.gridHelper.visible = prevGrid;
        eng.selectionRing.visible = prevRing;
        eng.gizmo.getHelper().visible = prevGizmo;
        if (selectedIdRef.current) {
          const item = sceneDocRef.current.items.find((i) => i.id === selectedIdRef.current);
          const grp = eng.itemMap.get(selectedIdRef.current);
          if (item && grp && !item.locked && !item.hidden) {
            eng.gizmo.attach(grp);
          }
        }
        eng.requestRender();
        return dataUrl;
      },
      resetCamera() {
        const eng = engineRef.current;
        if (!eng) return;
        const d = sceneDocRef.current.dimensions;
        eng.startCameraTransition(
          new THREE.Vector3(d.width * 0.92, d.height * 1.42, d.length * 1.12),
          new THREE.Vector3(-0.2, 0.72, -0.25)
        );
      },
      setCameraPreset(preset: CameraPresetId) {
        const eng = engineRef.current;
        if (!eng) return;
        const d = sceneDocRef.current.dimensions;
        const sel = selectedIdRef.current
          ? sceneDocRef.current.items.find((i) => i.id === selectedIdRef.current)
          : undefined;
        if (preset === 'wide') {
          eng.startCameraTransition(
            new THREE.Vector3(d.width * 0.95, d.height * 1.32, d.length * 1.2),
            new THREE.Vector3(0, 0.65, -0.15)
          );
        } else if (preset === 'eye_level') {
          eng.startCameraTransition(
            new THREE.Vector3(d.width * 0.28, 1.58, d.length * 0.44),
            new THREE.Vector3(-0.15, 1.15, -d.length * 0.35)
          );
        } else if (preset === 'corner') {
          eng.startCameraTransition(
            new THREE.Vector3(d.width * 0.46, 2.05, d.length * 0.46),
            new THREE.Vector3(-d.width * 0.2, 0.75, -d.length * 0.2)
          );
        } else if (preset === 'closeup') {
          const tx = sel?.position.x ?? 0;
          const ty = (sel?.position.y ?? 0) + (sel?.dimensions.height ?? 0.8) * 0.5;
          const tz = sel?.position.z ?? 0;
          const dist = Math.max(1.8, (sel ? Math.max(sel.dimensions.width, sel.dimensions.depth) : 1.5) * 1.4);
          eng.startCameraTransition(
            new THREE.Vector3(tx + dist * 0.7, ty + dist * 0.45, tz + dist * 0.78),
            new THREE.Vector3(tx, ty, tz)
          );
        } else if (preset === 'top') {
          eng.startCameraTransition(
            new THREE.Vector3(0, Math.max(d.width, d.length) * 1.45, 0.01),
            new THREE.Vector3(0, 0, 0)
          );
        } else if (preset === 'front') {
          eng.startCameraTransition(
            new THREE.Vector3(0, d.height * 0.62, d.length * 1.55),
            new THREE.Vector3(0, d.height * 0.36, -0.35)
          );
        }
      },
      getCameraState() {
        const eng = engineRef.current;
        if (!eng) return null;
        return {
          position: {
            x: Number(eng.camera.position.x.toFixed(2)),
            y: Number(eng.camera.position.y.toFixed(2)),
            z: Number(eng.camera.position.z.toFixed(2)),
          },
          target: {
            x: Number(eng.orbit.target.x.toFixed(2)),
            y: Number(eng.orbit.target.y.toFixed(2)),
            z: Number(eng.orbit.target.z.toFixed(2)),
          },
        };
      },
      setCameraState(position, target) {
        const eng = engineRef.current;
        if (!eng) return;
        eng.startCameraTransition(
          new THREE.Vector3(position.x, position.y, position.z),
          new THREE.Vector3(target.x, target.y, target.z)
        );
      },
    }));

    // Mount WebGL renderer ONCE
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareGl();
      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(container.clientWidth || 960, container.clientHeight || 640);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const bgHex = darkRef.current ? '#171613' : '#E5DFD4';
      scene.background = new THREE.Color(bgHex);
      scene.fog = new THREE.Fog(bgHex, 18, 42);

      // Studio PBR Environment reflection
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      scene.environmentIntensity = 0.34;
      pmrem.dispose();

      const aspect = (container.clientWidth || 960) / (container.clientHeight || 640);
      const camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 80);
      const initDims = sceneDocRef.current.dimensions;
      camera.position.set(initDims.width * 0.88, initDims.height * 1.38, initDims.length * 1.24);

      const orbit = new OrbitControls(camera, renderer.domElement);
      orbit.enableDamping = !isSoftwareGl;
      orbit.dampingFactor = 0.06;
      orbit.minDistance = 2.0;
      orbit.maxDistance = 19;
      orbit.maxPolarAngle = Math.PI * 0.49;
      orbit.target.set(-0.1, 0.65, -0.35);
      orbit.update();

      const gizmo = new TransformControls(camera, renderer.domElement);
      gizmo.setSize(0.75);
      scene.add(gizmo.getHelper());

      // Warm/cool 3-point lighting rig
      const hemiLight = new THREE.HemisphereLight('#DCE6F2', '#7C6D5A', 0.8);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight('#FFEAD0', 2.1);
      keyLight.position.set(-7.5, 9.5, 5.5);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 28;
      const d = 6.5;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.025;
      scene.add(keyLight);
      scene.add(keyLight.target);

      const fillLight = new THREE.DirectionalLight('#D8E3EF', 0.6);
      fillLight.position.set(7, 5, -4);
      scene.add(fillLight);

      const warmPool = new THREE.PointLight('#FFD89D', 1.1, 14, 1.8);
      warmPool.position.set(0, 2.55, 0);
      scene.add(warmPool);

      // Studio window softbox RectAreaLight (skipped on software WebGL for performance)
      let windowSoftbox: THREE.RectAreaLight | undefined;
      if (!isSoftwareGl) {
        RectAreaLightUniformsLib.init();
        windowSoftbox = new THREE.RectAreaLight('#E6EFF8', 1.6, 3.6, 2.2);
        windowSoftbox.position.set(-initDims.width / 2 + 0.15, initDims.height * 0.56, 0);
        windowSoftbox.lookAt(0, initDims.height * 0.35, 0);
        scene.add(windowSoftbox);
      }

      const roomGroup = new THREE.Group();
      const itemsGroup = new THREE.Group();
      scene.add(roomGroup);
      scene.add(itemsGroup);

      const gridHelper = new THREE.GridHelper(10, 20, '#8A7152', '#C5BEB2');
      gridHelper.position.y = 0.004;
      (gridHelper.material as THREE.Material).opacity = 0.35;
      (gridHelper.material as THREE.Material).transparent = true;
      scene.add(gridHelper);

      const selectionRing = new THREE.Mesh(
        new THREE.RingGeometry(0.92, 1.0, 48),
        new THREE.MeshBasicMaterial({
          color: '#565A42',
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      selectionRing.rotation.x = -Math.PI / 2;
      selectionRing.visible = false;
      scene.add(selectionRing);

      const contactShadowTex = createContactShadowTexture();
      const plasterBumpTex = createPlasterBumpTexture(renderer.capabilities.getMaxAnisotropy());

      // On-demand render scheduler with afterDraw() pacing for software WebGL
      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let disposed = false;

      let transActive = false;
      let transGoalPos = new THREE.Vector3();
      let transGoalTarget = new THREE.Vector3();

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || !gl.fenceSync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const pressedKeys = new Set<string>();
      let lastTime = performance.now();

      function requestRender() {
        if (disposed) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          if (disposed) return;
          renderDirty = false;
          const now = performance.now();
          const dt = Math.min(0.05, (now - lastTime) / 1000);
          lastTime = now;

          let needsAnother = false;

          // Smooth camera transition
          if (transActive && viewModeRef.current !== 'walkthrough') {
            const k = 1 - Math.exp(-8 * dt);
            camera.position.lerp(transGoalPos, k);
            orbit.target.lerp(transGoalTarget, k);
            if (
              camera.position.distanceTo(transGoalPos) < 0.03 &&
              orbit.target.distanceTo(transGoalTarget) < 0.03
            ) {
              camera.position.copy(transGoalPos);
              orbit.target.copy(transGoalTarget);
              transActive = false;
            } else {
              needsAnother = true;
            }
          }

          // First-person WASD walkthrough movement
          if (viewModeRef.current === 'walkthrough' && pressedKeys.size > 0) {
            camera.getWorldDirection(_fwd);
            _fwd.y = 0;
            _fwd.normalize();
            _right.crossVectors(_fwd, _up).normalize();
            const speed = 2.6 * dt;
            if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) {
              camera.position.addScaledVector(_fwd, speed);
              orbit.target.addScaledVector(_fwd, speed);
            }
            if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) {
              camera.position.addScaledVector(_fwd, -speed);
              orbit.target.addScaledVector(_fwd, -speed);
            }
            if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) {
              camera.position.addScaledVector(_right, speed);
              orbit.target.addScaledVector(_right, speed);
            }
            if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) {
              camera.position.addScaledVector(_right, -speed);
              orbit.target.addScaledVector(_right, -speed);
            }
            const dims = sceneDocRef.current.dimensions;
            camera.position.x = THREE.MathUtils.clamp(camera.position.x, -dims.width / 2 + 0.45, dims.width / 2 - 0.45);
            camera.position.z = THREE.MathUtils.clamp(camera.position.z, -dims.length / 2 + 0.45, dims.length / 2 - 0.45);
            camera.position.y = 1.62;
            needsAnother = true;
          }

          // 360 Turntable rotation
          if (viewModeRef.current === 'turntable') {
            const angle = dt * 0.32;
            const dx = camera.position.x - orbit.target.x;
            const dz = camera.position.z - orbit.target.z;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            camera.position.x = orbit.target.x + dx * cos - dz * sin;
            camera.position.z = orbit.target.z + dx * sin + dz * cos;
            needsAnother = true;
          }

          orbit.update();
          renderer.render(scene, camera);

          const done = () => {
            renderBusy = false;
            if (renderDirty || needsAnother) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      }

      const startCameraTransition = (pos: THREE.Vector3, target: THREE.Vector3) => {
        if (isSoftwareGl) {
          camera.position.copy(pos);
          orbit.target.copy(target);
          orbit.update();
          transActive = false;
          requestRender();
          return;
        }
        transGoalPos.copy(pos);
        transGoalTarget.copy(target);
        transActive = true;
        requestRender();
      };

      engineRef.current = {
        renderer,
        scene,
        camera,
        orbit,
        gizmo,
        roomGroup,
        itemsGroup,
        gridHelper,
        hemiLight,
        keyLight,
        fillLight,
        warmPool,
        windowSoftbox,
        selectionRing,
        itemMap: new Map(),
        itemSignatureMap: new Map(),
        customModelCache: new Map(),
        customModelLoading: new Set(),
        contactShadowTex,
        plasterBumpTex,
        wallDisposes: [],
        isSoftwareGl,
        requestRender,
        startCameraTransition,
      };

      orbit.addEventListener('change', requestRender);
      orbit.addEventListener('start', () => {
        transActive = false;
      });

      // Gizmo dragging disables OrbitControls and syncs clamped coordinates back to React state
      gizmo.addEventListener('dragging-changed', (ev) => {
        const isDragging = Boolean((ev as unknown as { value: boolean }).value);
        orbit.enabled = !isDragging;
        if (!isDragging && gizmo.object) {
          const itemId = gizmo.object.userData.itemId as string | undefined;
          const item = sceneDocRef.current.items.find((i) => i.id === itemId);
          if (item && itemId) {
            const useSnap = snapRef.current;
            const rawX = useSnap ? snapValue(gizmo.object.position.x, 0.25) : gizmo.object.position.x;
            const rawZ = useSnap ? snapValue(gizmo.object.position.z, 0.25) : gizmo.object.position.z;
            const rawRot = useSnap
              ? snapValue(gizmo.object.rotation.y, Math.PI / 12)
              : gizmo.object.rotation.y;
            const clamped = clampItemToRoom(
              {
                ...item,
                position: {
                  x: rawX,
                  y: item.wallMounted || allowYRef.current ? gizmo.object.position.y : item.position.y,
                  z: rawZ,
                },
                rotationY: rawRot,
                scale: gizmo.object.scale.x,
              },
              sceneDocRef.current.dimensions
            );
            gizmo.object.position.set(clamped.position.x, clamped.position.y, clamped.position.z);
            gizmo.object.rotation.set(0, clamped.rotationY, 0);
            gizmo.object.scale.setScalar(clamped.scale);
            selectionRing.position.set(clamped.position.x, 0.018, clamped.position.z);
            onTransformRef.current(itemId, {
              x: clamped.position.x,
              y: clamped.position.y,
              z: clamped.position.z,
              rotationY: clamped.rotationY,
              scale: clamped.scale,
            });
          }
        }
      });
      gizmo.addEventListener('change', requestRender);

      // Raycasting selection (distinguish click vs orbit drag)
      const raycaster = new THREE.Raycaster();
      let downX = 0;
      let downY = 0;
      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };
      const onPointerUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
        if (viewModeRef.current === 'walkthrough') return;
        const rect = renderer.domElement.getBoundingClientRect();
        _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(_ndc, camera);
        const hits = raycaster.intersectObjects(itemsGroup.children, true);
        for (const hit of hits) {
          let curr: THREE.Object3D | null = hit.object;
          while (curr && !curr.userData.itemId) {
            curr = curr.parent;
          }
          if (curr?.userData.itemId && curr.visible) {
            onSelectRef.current(curr.userData.itemId as string);
            return;
          }
        }
        onSelectRef.current(null);
      };
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);

      // Keyboard listeners for walkthrough movement
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        ) {
          return;
        }
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
          pressedKeys.add(e.code);
          if (viewModeRef.current === 'walkthrough') {
            requestRender();
          }
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        pressedKeys.delete(e.code);
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);

      // WebGL context loss safety
      const onLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const onRestored = () => {
        setContextLost(false);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', onLost);
      renderer.domElement.addEventListener('webglcontextrestored', onRestored);

      // Resize observer
      const ro = new ResizeObserver(() => {
        if (!container || disposed) return;
        const w = container.clientWidth || 640;
        const h = container.clientHeight || 480;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
      ro.observe(container);

      // Initial scene build
      gridHelper.visible = showGrid;
      applyLighting(sceneDocRef.current);
      rebuildRoomShell(sceneDocRef.current);
      syncFurniture(sceneDocRef.current.items);
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      requestRender();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        ro.disconnect();
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('webglcontextlost', onLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
        orbit.dispose();
        gizmo.dispose();
        envTex.dispose();
        contactShadowTex.dispose();
        plasterBumpTex.dispose();
        engineRef.current?.floorDispose?.();
        for (const wd of engineRef.current?.wallDisposes ?? []) wd();
        engineRef.current?.ceilingTex?.dispose();
        engineRef.current?.customModelCache.forEach((grp) => disposeGroup(grp));
        engineRef.current?.customModelCache.clear();
        disposeGroup(roomGroup);
        disposeGroup(itemsGroup);
        renderer.dispose();
        engineRef.current = null;
      };
    }, []);

    // Sync scene mutations (dimensions, surfaces, lighting, items, render settings)
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      applyLighting(sceneDoc);
      rebuildRoomShell(sceneDoc);
      syncFurniture(sceneDoc.items);
      eng.gridHelper.visible = showGrid;
      if (!eng.isSoftwareGl && renderSettings) {
        const pr =
          renderSettings.quality === 'ultra'
            ? Math.min(window.devicePixelRatio, 2)
            : renderSettings.quality === 'high'
              ? Math.min(window.devicePixelRatio, 1.5)
              : 1.0;
        eng.renderer.setPixelRatio(pr);
      }
      eng.requestRender();
    }, [sceneDoc, showGrid, darkTheme, renderSettings]);

    // Sync theme backdrop
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const bg = darkTheme ? '#171613' : '#EAE6DE';
      eng.scene.background = new THREE.Color(bg);
      eng.scene.fog = new THREE.Fog(bg, 18, 42);
      eng.requestRender();
    }, [darkTheme]);

    // Sync snapping settings
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.gizmo.setTranslationSnap(snapToGrid ? 0.25 : null);
      eng.gizmo.setRotationSnap(snapToGrid ? Math.PI / 12 : null);
    }, [snapToGrid]);

    // Sync selection & gizmo mode
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.gizmo.setMode(transformMode);
      if (transformMode === 'translate') {
        const selItem = sceneDocRef.current.items.find((i) => i.id === selectedItemId);
        eng.gizmo.showX = true;
        eng.gizmo.showY = Boolean(allowYAxis || selItem?.wallMounted);
        eng.gizmo.showZ = true;
      } else if (transformMode === 'rotate') {
        eng.gizmo.showX = false;
        eng.gizmo.showY = true;
        eng.gizmo.showZ = false;
      } else {
        eng.gizmo.showX = true;
        eng.gizmo.showY = true;
        eng.gizmo.showZ = true;
      }
      syncFurniture(sceneDocRef.current.items);
      eng.requestRender();
    }, [selectedItemId, transformMode, collidingIds, allowYAxis]);

    // Sync camera view mode transitions
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const d = sceneDocRef.current.dimensions;
      rebuildRoomShell(sceneDocRef.current);

      if (viewMode === 'top') {
        eng.orbit.maxPolarAngle = Math.PI * 0.49;
        _camGoal.set(0, Math.max(d.width, d.length) * 1.45, 0.01);
        _camTarget.set(0, 0, 0);
        eng.startCameraTransition(_camGoal, _camTarget);
      } else if (viewMode === 'front') {
        eng.orbit.maxPolarAngle = Math.PI * 0.52;
        _camGoal.set(0, d.height * 0.62, d.length * 1.55);
        _camTarget.set(0, d.height * 0.36, -0.35);
        eng.startCameraTransition(_camGoal, _camTarget);
      } else if (viewMode === 'walkthrough') {
        eng.gizmo.detach();
        eng.selectionRing.visible = false;
        eng.orbit.maxPolarAngle = Math.PI * 0.85;
        _camGoal.set(0, 1.62, Math.max(0.5, d.length * 0.36));
        _camTarget.set(0, 1.45, -d.length * 0.35);
        eng.startCameraTransition(_camGoal, _camTarget);
      } else if (viewMode === 'turntable') {
        eng.orbit.maxPolarAngle = Math.PI * 0.49;
        _camGoal.set(d.width * 0.92, d.height * 1.38, d.length * 1.05);
        _camTarget.set(0, 0.65, 0);
        eng.startCameraTransition(_camGoal, _camTarget);
        eng.requestRender();
      } else {
        eng.orbit.maxPolarAngle = Math.PI * 0.49;
        _camGoal.set(d.width * 0.92, d.height * 1.42, d.length * 1.12);
        _camTarget.set(-0.2, 0.72, -0.25);
        eng.startCameraTransition(_camGoal, _camTarget);
      }
      syncFurniture(sceneDocRef.current.items);
    }, [viewMode]);

    return (
      <div className="relative h-full w-full overflow-hidden">
        <div
          ref={mountRef}
          data-testid="room-canvas-container"
          className="h-full w-full cursor-grab active:cursor-grabbing"
          aria-label="Interactive 3D room design viewport"
        />
        {contextLost && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#F6F4F0] dark:bg-[#131311] p-6 text-center">
            <div className="max-w-sm space-y-2">
              <p className="font-display text-2xl">Viewport paused</p>
              <p className="text-sm text-[#5F5B53] dark:text-[#A6A096]">
                WebGL graphics context was interrupted. Restore or reload the tab to continue editing.
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }
);
