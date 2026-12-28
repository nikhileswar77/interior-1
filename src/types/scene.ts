export type RoomCategory =
  | 'living'
  | 'bedroom'
  | 'kitchen'
  | 'dining'
  | 'bathroom'
  | 'office'
  | 'study'
  | 'studio';

export type AssetCategory =
  | 'sofas'
  | 'chairs'
  | 'tables'
  | 'beds'
  | 'wardrobes'
  | 'cabinets'
  | 'appliances'
  | 'lighting'
  | 'decor'
  | 'openings'
  | 'flooring'
  | 'walls';

export type LibraryCategoryId =
  | 'living_room'
  | 'bedroom'
  | 'kitchen'
  | 'bathroom'
  | 'dining_room'
  | 'office'
  | 'outdoor'
  | 'lighting'
  | 'furniture'
  | 'decor'
  | 'plants'
  | 'openings'
  | 'architecture'
  | 'materials';

export type MaterialSampleType =
  | 'marble'
  | 'granite'
  | 'wood'
  | 'concrete'
  | 'ceramic'
  | 'tiles'
  | 'wallpaper'
  | 'glass'
  | 'fabric';

export type LightingPreset =
  | 'morning_daylight'
  | 'golden_hour'
  | 'evening_warm'
  | 'studio_neutral';

export type FlooringMaterialId =
  | 'european_oak'
  | 'smoked_walnut'
  | 'honed_travertine'
  | 'terrazzo_stone'
  | 'microcement'
  | 'herringbone_oak';

export type WallFinishId =
  | 'limewash_ivory'
  | 'warm_stone'
  | 'muted_sand'
  | 'soft_greige'
  | 'sage_olive'
  | 'charcoal_plaster'
  | 'clay_taupe';

export type CeilingFinishId =
  | 'matte_white'
  | 'warm_plaster'
  | 'oak_slats'
  | 'dark_charcoal';

export type FurnitureModelId =
  | 'sofa_l_sectional'
  | 'sofa_three_seat'
  | 'armchair_boucle'
  | 'recliner_lounge'
  | 'dining_chair'
  | 'office_chair'
  | 'bar_stool_leather'
  | 'coffee_table_travertine'
  | 'side_table_plinth'
  | 'dining_table_oak'
  | 'writing_desk'
  | 'bed_platform_king'
  | 'dressing_table_mirror'
  | 'floor_mirror_arch'
  | 'wardrobe_tall'
  | 'media_console_tv'
  | 'bookshelf_arch'
  | 'kitchen_island'
  | 'kitchen_cabinet_run'
  | 'fridge_tall'
  | 'oven_built_in'
  | 'bathroom_vanity'
  | 'bathtub_freestanding'
  | 'toilet_minimal'
  | 'shower_enclosure'
  | 'outdoor_lounger'
  | 'outdoor_planter_tall'
  | 'floor_lamp_arc'
  | 'pendant_alabaster'
  | 'chandelier_linear'
  | 'wall_sconce_brass'
  | 'table_lamp_ceramic'
  | 'plant_olive_tree'
  | 'fiddle_leaf_fig'
  | 'rug_woven'
  | 'wall_art_linen'
  | 'curtain_linen_pair'
  | 'sculpture_ceramic_vase'
  | 'fluted_wall_panel'
  | 'arch_column_plinth';

export type CameraViewMode = 'perspective' | 'top' | 'front' | 'walkthrough' | 'turntable';
export type CameraPresetId = 'wide' | 'eye_level' | 'corner' | 'closeup' | 'top' | 'front';
export type TransformMode = 'translate' | 'rotate' | 'scale';
export type RenderQuality = 'draft' | 'high' | 'ultra';
export type MeasurementUnit = 'metric' | 'imperial';
export type StudioUiMode = 'simple' | 'design' | 'professional';

export type MaterialType =
  | 'default'
  | 'fabric'
  | 'leather'
  | 'velvet'
  | 'wood'
  | 'metal'
  | 'glass';

export type WallSurfaceType =
  | 'plaster'
  | 'wallpaper'
  | 'marble'
  | 'stone'
  | 'wood'
  | 'tiles'
  | 'concrete';

export type CustomModelFormat = 'glb' | 'gltf' | 'obj' | 'fbx' | 'stl';

export interface CustomModelRef {
  id: string;
  fileName: string;
  format: CustomModelFormat;
  fileSizeBytes: number;
  hasEmbeddedMaterials: boolean;
}

export interface ItemMaterialOverride {
  materialType?: MaterialType;
  roughness?: number;  // 0 - 1
  metalness?: number;  // 0 - 1
  opacity?: number;    // 0.15 - 1
}

export interface WallConfig {
  color: string;
  surfaceType?: WallSurfaceType;
  roughness?: number; // 0.1 - 1
}

export interface RenderSettings {
  quality: RenderQuality;
  shadowResolution: 1024 | 2048 | 4096;
  reflectionIntensity: number; // 0.1 - 1.5
  lightingQuality: 'standard' | 'enhanced';
  aoStrength: number; // 0 - 1
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RoomDimensions {
  width: number;  // X axis (meters)
  length: number; // Z axis (meters)
  height: number; // Y axis (meters)
}

export type WallSide = 'north' | 'south' | 'east' | 'west';

export interface WallOpening {
  id: string;
  type: 'window' | 'door';
  wall: WallSide;
  /** Offset from center of the wall in meters */
  offset: number;
  width: number;
  height: number;
  sillHeight: number;
}

export interface RoomSurfaces {
  wallColor: string;
  wallFinish: WallFinishId;
  wallSurfaceType?: WallSurfaceType;
  wallRoughness?: number;
  accentWallColor?: string;
  accentWallSide?: WallSide;
  /** Independent per-wall color, surface texture, and roughness overrides */
  walls?: Partial<Record<WallSide, WallConfig>>;
  floorMaterial: FlooringMaterialId;
  floorColorTint: string;
  floorRoughness?: number;
  ceilingFinish: CeilingFinishId;
  ceilingColor: string;
  showCeiling: boolean;
}

export interface LightingConfig {
  preset: LightingPreset;
  brightness: number; // 0.5 - 1.6
  exposure: number;   // 0.75 - 1.45
  warmth: number;     // 0 (cool) - 1 (warm)
}

export interface SceneItem {
  id: string;
  assetId: string;
  modelId: FurnitureModelId;
  name: string;
  category: AssetCategory;
  position: Vec3;
  rotationY: number; // radians
  scale: number;     // uniform scale (0.6 - 1.6)
  variantId: string;
  color: string;
  secondaryColor?: string;
  /** Base dimensions at scale = 1 (meters) */
  dimensions: {
    width: number;
    depth: number;
    height: number;
  };
  /** Estimated USD cost for budgeting */
  priceUsd: number;
  /** Custom material & PBR surface overrides for this item instance only */
  materialOverride?: ItemMaterialOverride;
  /** Reference to a user-imported 3D model stored in IndexedDB */
  customModel?: CustomModelRef;
  /** Original factory defaults so users can reset customizations */
  originalColor?: string;
  originalSecondaryColor?: string;
  /** Whether item mounts on the north/back wall (like art) */
  wallMounted?: boolean;
  /** Whether item is hung from ceiling */
  ceilingMounted?: boolean;
  locked?: boolean;
  hidden?: boolean;
  groupId?: string;
  /** User-entered override price in USD (distinguished from studio reference estimate) */
  customPriceUsd?: number;
}

export interface CameraViewpoint {
  id: string;
  name: string;
  position: Vec3;
  target: Vec3;
}

export interface SceneDocument {
  id: string;
  name: string;
  roomType: RoomCategory;
  dimensions: RoomDimensions;
  openings: WallOpening[];
  surfaces: RoomSurfaces;
  lighting: LightingConfig;
  items: SceneItem[];
  viewpoints?: CameraViewpoint[];
  updatedAt: string;
}

export interface MaterialVariant {
  id: string;
  label: string;
  color: string;
  secondaryColor?: string;
}

export interface AssetCatalogItem {
  id: string;
  name: string;
  category: AssetCategory;
  libraryGroups?: LibraryCategoryId[];
  tags?: string[];
  modelId?: FurnitureModelId;
  floorMaterialId?: FlooringMaterialId;
  wallFinishId?: WallFinishId;
  materialSampleType?: MaterialSampleType;
  description: string;
  dimensions: {
    width: number;
    depth: number;
    height: number;
  };
  priceUsd: number;
  wallMounted?: boolean;
  ceilingMounted?: boolean;
  variants: MaterialVariant[];
}

export interface RoomTemplate {
  id: string;
  name: string;
  roomType: RoomCategory;
  subtitle: string;
  areaSqm: number;
  thumbnailUrl?: string;
  scene: SceneDocument;
}

export interface ProjectVersion {
  id: string;
  label: string;
  savedAt: string;
  scene: SceneDocument;
}

export interface ProjectRecord {
  id: string;
  name: string;
  roomType: RoomCategory;
  thumbnailUrl?: string;
  createdAt: string;
  updatedAt: string;
  scene: SceneDocument;
  versions: ProjectVersion[];
}

export interface UserPreferences {
  theme: 'light' | 'dark';
  unit: MeasurementUnit;
  defaultRenderQuality: RenderQuality;
  showDimensionsGrid: boolean;
  snapToGrid: boolean;
  autoSave: boolean;
  recentColors?: string[];
  favoriteColors?: string[];
  studioUiMode?: StudioUiMode;
}

export interface BudgetAlternative {
  existingItemId: string;
  existingName: string;
  existingPriceUsd: number;
  suggestedAssetId: string;
  suggestedName: string;
  suggestedPriceUsd: number;
  savingsUsd: number;
}

export interface BudgetBreakdown {
  furnitureUsd: number;
  flooringUsd: number;
  wallFinishUsd: number;
  lightingUsd: number;
  installationUsd: number;
  totalUsd: number;
  targetBudgetUsd?: number;
  remainingUsd?: number;
  overBudget: boolean;
  byCategory: { category: string; amountUsd: number; count: number }[];
  alternatives: BudgetAlternative[];
}

export type DesignCommand =
  | {
      type: 'set_wall_color';
      color: string;
      finish?: WallFinishId;
      wallSide?: WallSide;
      surfaceType?: WallSurfaceType;
      roughness?: number;
      accentWallSide?: WallSide;
      accentWallColor?: string;
    }
  | { type: 'set_floor_material'; material: FlooringMaterialId; colorTint?: string; roughness?: number }
  | { type: 'set_ceiling_finish'; finish: CeilingFinishId; color?: string; showCeiling?: boolean }
  | { type: 'set_lighting'; preset?: LightingPreset; brightness?: number; exposure?: number; warmth?: number }
  | { type: 'add_item'; assetId: string; x?: number; z?: number; rotationY?: number; variantId?: string }
  | { type: 'replace_item'; targetItemId?: string; targetCategory?: AssetCategory; newAssetId: string; variantId?: string }
  | { type: 'move_item'; itemId: string; x: number; z: number; y?: number; rotationY?: number }
  | { type: 'scale_item'; itemId: string; scale: number }
  | {
      type: 'recolor_item';
      itemId?: string;
      targetCategory?: AssetCategory;
      color: string;
      secondaryColor?: string;
      materialType?: MaterialType;
    }
  | { type: 'remove_item'; itemId: string }
  | { type: 'resize_room'; width?: number; length?: number; height?: number }
  | { type: 'auto_arrange' };

export interface AiDesignMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  commandsApplied?: number;
  commandSummaries?: string[];
  budgetNote?: string;
  timestamp: string;
}

export interface PlotPlanInput {
  plotWidth: number;
  plotLength: number;
  frontSetback: number;
  sideSetback: number;
  rearSetback: number;
  floors: number;
  bedrooms: number;
  bathrooms: number;
  includeStudy: boolean;
  includeDining: boolean;
}

export interface PlotPlanRoomAllocation {
  name: string;
  floor: number;
  areaSqm: number;
  sharePercent: number;
}

export interface PlotPlanResult {
  plotAreaSqm: number;
  buildableWidth: number;
  buildableLength: number;
  groundFootprintSqm: number;
  totalBuiltUpSqm: number;
  coveragePercent: number;
  estimatedFar: number;
  allocations: PlotPlanRoomAllocation[];
  valid: boolean;
  warning?: string;
}

export type PhotoMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface PhotoUploadItem {
  id: string;
  name: string;
  mimeType: PhotoMimeType;
  dataUrl: string;
  base64: string;
  sizeBytes: number;
}

export interface PhotoDetectedOpening {
  id: string;
  type: 'window' | 'door';
  wall: WallSide;
  offset: number;
  width: number;
  height: number;
  sillHeight: number;
  confidence: 'detected' | 'estimated';
  notes?: string;
}

export interface PhotoDetectedItem {
  id: string;
  label: string;
  category: string;
  approximateColor?: string;
  approximateMaterial?: string;
  action: 'preserve' | 'replace' | 'remove';
  matchedAssetId?: string;
  confidence: 'detected' | 'estimated';
}

export interface PhotoRoomAnalysis {
  roomType: RoomCategory;
  roomTypeConfidence: 'detected' | 'estimated';
  dimensions: {
    width: number;
    length: number;
    height: number;
    source: 'user' | 'estimated';
    confidence: 'low' | 'medium' | 'high';
    note: string;
  };
  walls: {
    primaryColor: string;
    surfaceType: WallSurfaceType;
    notes?: string;
    perWall?: Partial<Record<WallSide, { color: string; surfaceType?: WallSurfaceType }>>;
  };
  floor: {
    material: FlooringMaterialId;
    colorTint?: string;
    notes?: string;
  };
  ceiling: {
    finish: CeilingFinishId;
    color: string;
    notes?: string;
  };
  lighting: {
    preset: LightingPreset;
    sources: string[];
  };
  openings: PhotoDetectedOpening[];
  detectedItems: PhotoDetectedItem[];
  architecturalFeatures: string[];
  cornersVisible: number;
  summary: string;
  uncertaintyWarnings: string[];
  dimensionConfirmationNeeded: boolean;
}

export interface PhotoDesignRequirements {
  instructions: string;
  roomType: RoomCategory | 'auto';
  style: string;
  preferredColors: string;
  furniturePreferences: string;
  materialPreferences: string;
  budgetUsd?: number;
  preserveItems: string;
  removeItems: string;
}

export interface PhotoTo3DResult {
  scene: SceneDocument;
  rationale: string;
  warnings: string[];
  budgetNote?: string;
  estimatedCostUsd: number;
  placedAssetCount: number;
  preservedOpeningsCount: number;
}

