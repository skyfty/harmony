import * as THREE from 'three';
import type { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type {
  SceneMaterial,
  SceneMaterialProps,
  SceneMaterialTextureRef,
  SceneMaterialTextureSettings,
  SceneMaterialTextureSlot,
  SceneMaterialTextureSlotMap,
  SceneMaterialType,
  SceneNode,
  SceneNodeMaterial,
  SceneResourceSummaryEntry,
} from './core';
import type { AssetCacheEntry } from './assetCache';
import type ResourceCache from './ResourceCache';
import { inferAssetTypeOrNull } from './assetTypeConversion';
import { hashString, stableSerialize } from './stableSerialize';
import { getDefaultUvDebugTexture } from './debugTextures';
import { FAST_KTX2_TRANSCODER_PATH, loadSharedKtx2Texture } from './ktx2Loader';
import { ensureMeshUvForTextures } from './textureUvFallback';

type HDRLoaderClass = new (manager?: THREE.LoadingManager) => HDRLoader;
let hdrLoaderClassPromise: Promise<HDRLoaderClass> | null = null;

async function createHdrLoader(manager?: THREE.LoadingManager): Promise<HDRLoader> {
  if (!hdrLoaderClassPromise) {
    // RGBE loading stays on the standard three examples module; only the
    // platform-sensitive loader entry points are overridden in the viewer build.
    hdrLoaderClassPromise = import('three/examples/jsm/loaders/HDRLoader.js').then(
      (module) => module.HDRLoader as HDRLoaderClass,
    );
  }
  const LoaderClass = await hdrLoaderClassPromise;
  return new LoaderClass(manager).setDataType(THREE.FloatType);
}

function isKtx2LikeAsset(asset: AssetCacheEntry): boolean {
  const candidates = [asset.filename, asset.downloadUrl, asset.blobUrl];
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    const match = /\.([a-z0-9]+)(?:\?.*)?$/i.exec(candidate);
    if (match?.[1]?.toLowerCase() === 'ktx2') {
      return true;
    }
  }
  return false;
}

export interface SceneMaterialFactoryOptions {
  provider: ResourceCache;
  resources: SceneResourceSummaryEntry[];
  loadingManager?: THREE.LoadingManager;
  textureLoader?: THREE.TextureLoader;
  hdrLoader?: HDRLoader;
  warn?: (message: string) => void;
}

export type MeshStandardTextureKey =
  | 'map'
  | 'envMap'
  | 'normalMap'
  | 'metalnessMap'
  | 'roughnessMap'
  | 'aoMap'
  | 'emissiveMap'
  | 'displacementMap'

export const STANDARD_TEXTURE_KEYS: MeshStandardTextureKey[] = [
  'map',
  'envMap',
  'normalMap',
  'metalnessMap',
  'roughnessMap',
  'aoMap',
  'emissiveMap',
  'displacementMap',
];

export function disposeMaterialTextures(material: THREE.Material | null | undefined): void {
  if (!material) {
    return;
  }
  disposeMaterialOverrides(material);
  const standard = material as THREE.MeshStandardMaterial &
    Partial<Record<MeshStandardTextureKey, THREE.Texture | null>>;
  const materialRecord = standard as unknown as Record<string, unknown>;
  STANDARD_TEXTURE_KEYS.forEach((key) => {
    const texture = standard[key];
    if (texture && typeof texture.dispose === 'function') {
      texture.dispose();
    }
    if (key in standard) {
      materialRecord[key] = null;
    }
  });
}

export const MATERIAL_TEXTURE_ASSIGNMENTS: Record<
  keyof SceneMaterialTextureSlotMap,
  { key: MeshStandardTextureKey; colorSpace?: THREE.ColorSpace }
> = {
  albedo: { key: 'map', colorSpace: THREE.SRGBColorSpace },
  normal: { key: 'normalMap' },
  metalness: { key: 'metalnessMap' },
  roughness: { key: 'roughnessMap' },
  ao: { key: 'aoMap' },
  emissive: { key: 'emissiveMap', colorSpace: THREE.SRGBColorSpace },
  displacement: { key: 'displacementMap' },
};

export const MATERIAL_TEXTURE_SLOTS = Object.keys(MATERIAL_TEXTURE_ASSIGNMENTS) as SceneMaterialTextureSlot[];

/**
 * Texture slots a material config controls.
 *
 * Imported-model overrides list their slots in `textureOverrides` (a listed slot
 * with a `null` ref means "remove the model texture"), while configs without
 * that list keep the historical behaviour of controlling every slot.
 */
export function resolveOverrideTextureSlots(
  config: SceneMaterial | SceneNodeMaterial | null | undefined,
): SceneMaterialTextureSlot[] {
  const declared = (config as { textureOverrides?: unknown } | null | undefined)?.textureOverrides;
  if (Array.isArray(declared)) {
    return Array.from(
      new Set(declared.filter((slot): slot is SceneMaterialTextureSlot => MATERIAL_TEXTURE_SLOTS.includes(slot as SceneMaterialTextureSlot))),
    );
  }
  const textures = config?.textures ?? null;
  if (!textures) {
    return [];
  }
  return MATERIAL_TEXTURE_SLOTS.filter((slot) => Boolean(textures[slot]));
}

/**
 * Copies the textures a material keeps inheriting onto a freshly created
 * material, so switching material type does not drop the model's textures.
 */
export function copyInheritedMaterialTextures(
  source: THREE.Material | null | undefined,
  target: THREE.Material,
  overrideSlots: readonly SceneMaterialTextureSlot[],
): void {
  if (!source || source === target) {
    return;
  }
  const owned = new Set(overrideSlots);
  const sourceTyped = source as unknown as Record<string, THREE.Texture | null | undefined>;
  const targetTyped = target as unknown as Record<string, unknown>;
  let changed = false;
  MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
    if (owned.has(slot)) {
      return;
    }
    const assignment = MATERIAL_TEXTURE_ASSIGNMENTS[slot];
    if (!assignment || !(assignment.key in targetTyped)) {
      return;
    }
    const texture = sourceTyped[assignment.key] ?? null;
    if (targetTyped[assignment.key] === texture) {
      return;
    }
    targetTyped[assignment.key] = texture;
    changed = true;
  });
  if (changed) {
    target.needsUpdate = true;
  }
}

const WALL_REPEAT_U_TEXTURE_SLOTS = [
  'map',
  'alphaMap',
  'lightMap',
  'aoMap',
  'bumpMap',
  'normalMap',
  'displacementMap',
  'emissiveMap',
  'metalnessMap',
  'roughnessMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularMap',
  'specularColorMap',
  'specularIntensityMap',
  'transmissionMap',
  'thicknessMap',
  'anisotropyMap',
] as const;

const MATERIAL_CLONED_KEY = '__harmonyMaterialCloned';
const MATERIAL_ORIGINAL_KEY = '__harmonyMaterialOriginal';
/**
 * Pristine material instance(s) a mesh had before an override touched it.
 * Swapping the material type allocates a brand new material, so restoring the
 * original look needs the original instance rather than just its property
 * baseline.
 */
const MATERIAL_ORIGINAL_INSTANCE_KEY = '__harmonyMaterialOriginalInstance';
const TEXTURE_SLOT_STATE_KEY = '__harmonyTextureSlots';
const TEXTURE_SLOT_RETRY_KEY = '__harmonyTextureRetry';
const TEXTURE_SLOT_OVERRIDES_KEY = '__harmonyTextureOverrides';
const MATERIAL_OVERRIDE_STATE_KEY = '__harmonyMaterialOverrideState';
const TEXTURE_SETTINGS_USERDATA_KEY = '__harmonyTextureSettings';
export const MATERIAL_CONFIG_ID_KEY = '__harmonyMaterialConfigId';
export const WALL_REPEAT_SCALE_KEY = '__harmonyWallRepeatScale';
export const WALL_REPEAT_UV_AXIS_KEY = '__harmonyWallRepeatUvAxis';
export const MATERIAL_TEXTURE_REPEAT_INFO_KEY = '__harmonyTextureRepeatInfo';
const LANDFORM_FEATHER_PATCHED_FLAG = '__landformFeatherPatched';

export type MaterialTextureRepeatInfo = {
  uvMetersPerUnit: { x: number; y: number };
  repeatScale?: { x: number; y: number };
};

type MaterialOverrideState = {
  signature: string;
  materialUUIDs: string[];
  selectorId?: string | null;
};

export const DEFAULT_TEXTURE_SETTINGS: SceneMaterialTextureSettings = {
  wrapS: 'ClampToEdgeWrapping',
  wrapT: 'ClampToEdgeWrapping',
  wrapR: 'ClampToEdgeWrapping',
  offset: { x: 0, y: 0 },
  repeat: { x: 1, y: 1 },
  tileSizeMeters: { x: 1, y: 1 },
  rotation: 0,
  center: { x: 0, y: 0 },
  matrixAutoUpdate: true,
  generateMipmaps: true,
  premultiplyAlpha: false,
  flipY: true,
};


export const MATERIAL_CLASS_NAMES = [
  'MeshBasicMaterial',
  'MeshNormalMaterial',
  'MeshLambertMaterial',
  'MeshMatcapMaterial',
  'MeshPhongMaterial',
  'MeshToonMaterial',
  'MeshStandardMaterial',
  'MeshPhysicalMaterial',
] as SceneMaterialType[]
export const MATERIAL_CLASS_MAP: Record<SceneMaterialType, new () => THREE.Material> = MATERIAL_CLASS_NAMES.reduce(
  (map, className) => {
    const candidate = (THREE as unknown as Record<SceneMaterialType, unknown>)[className]
    const ctor = typeof candidate === 'function'
      ? (candidate as new () => THREE.Material)
      : THREE.MeshStandardMaterial
    map[className] = ctor
    return map
  },
  {} as Record<SceneMaterialType, new () => THREE.Material>,
)

export type MaterialBaselineState = {
  color?: THREE.Color
  opacity: number
  transparent: boolean
  depthWrite: boolean
  alphaTest?: number
  wireframe?: boolean
  metalness?: number
  roughness?: number
  specular?: THREE.Color
  shininess?: number
  transmission?: number
  thickness?: number
  ior?: number
  clearcoat?: number
  clearcoatRoughness?: number
  attenuationColor?: THREE.Color
  attenuationDistance?: number
  emissive?: THREE.Color
  emissiveIntensity?: number
  side?: THREE.Side
  aoMapIntensity?: number
  envMapIntensity?: number
} & Partial<Record<MeshStandardTextureKey, THREE.Texture | null>>

export interface MaterialTextureAssignmentOptions {
  resolveTexture?: (ref: SceneMaterialTextureRef) => THREE.Texture | null | Promise<THREE.Texture | null>
  warn?: (message: string) => void
  defaultTextureSettingsSignature?: string
  hideTransparentMaterials?: boolean
  /**
   * Imported-model overrides only apply the texture slots the material lists in
   * `textureOverrides`; every other slot keeps the texture the target material
   * already has (the model's own texture). Without this option a node material
   * owns all texture slots and unset ones are cleared.
   */
  inheritUnspecifiedTextures?: boolean
}

/**
 * Resolve the options used when runtime node materials replace the materials
 * already present on a scene object.
 *
 * Surface images are user-authored transparent decals. Hiding every
 * transparent material would make the complete decal object disappear in
 * runtime viewers. Imported-model overrides similarly need their own
 * transparent texture slots to remain available.
 */
export function resolveNodeMaterialTextureAssignmentOptions<
  T extends MaterialTextureAssignmentOptions,
>(
  node: Pick<SceneNode, 'userData' | 'materials'>,
  options: T,
  importedModelOverride = false,
): T {
  const hasAuthoredTransparency = Array.isArray(node.materials)
    && node.materials.some((material) => (
      material?.transparent === true
      || (
        material?.type === 'MeshPhysicalMaterial'
        && typeof material.transmission === 'number'
        && material.transmission > 0
      )
    ));
  if (hasAuthoredTransparency) {
    return {
      ...options,
      hideTransparentMaterials: false,
    };
  }
  if (node.userData?.__surfaceImage) {
    return {
      ...options,
      hideTransparentMaterials: false,
    };
  }
  if (importedModelOverride && Array.isArray(node.materials) && node.materials.length > 0) {
    return {
      ...options,
      hideTransparentMaterials: false,
      inheritUnspecifiedTextures: true,
    };
  }
  return options;
}

export function createTextureSettings(
  overrides?: Partial<SceneMaterialTextureSettings> | null,
): SceneMaterialTextureSettings {
  const base = DEFAULT_TEXTURE_SETTINGS;
  const candidate = overrides ?? null;
  const tileSizeX = typeof candidate?.tileSizeMeters?.x === 'number' ? candidate.tileSizeMeters.x : Number.NaN;
  const tileSizeY = typeof candidate?.tileSizeMeters?.y === 'number' ? candidate.tileSizeMeters.y : Number.NaN;
  return {
    wrapS: candidate?.wrapS ?? base.wrapS,
    wrapT: candidate?.wrapT ?? base.wrapT,
    wrapR: candidate?.wrapR ?? base.wrapR,
    offset: {
      x: candidate?.offset?.x ?? base.offset.x,
      y: candidate?.offset?.y ?? base.offset.y,
    },
    repeat: {
      x: candidate?.repeat?.x ?? base.repeat.x,
      y: candidate?.repeat?.y ?? base.repeat.y,
    },
    tileSizeMeters: {
      x: Number.isFinite(tileSizeX) && tileSizeX > 1e-6 ? tileSizeX : base.tileSizeMeters.x,
      y: Number.isFinite(tileSizeY) && tileSizeY > 1e-6 ? tileSizeY : base.tileSizeMeters.y,
    },
    rotation: candidate?.rotation ?? base.rotation,
    center: {
      x: candidate?.center?.x ?? base.center.x,
      y: candidate?.center?.y ?? base.center.y,
    },
    matrixAutoUpdate: candidate?.matrixAutoUpdate ?? base.matrixAutoUpdate,
    generateMipmaps: candidate?.generateMipmaps ?? base.generateMipmaps,
    premultiplyAlpha: candidate?.premultiplyAlpha ?? base.premultiplyAlpha,
    flipY: candidate?.flipY ?? base.flipY,
  };
}

export function cloneTextureSettings(
  settings?: SceneMaterialTextureSettings | null,
): SceneMaterialTextureSettings {
  return createTextureSettings(settings ?? null);
}

export function textureSettingsSignature(
  settings?: SceneMaterialTextureSettings | null,
): string {
  const resolved = createTextureSettings(settings ?? null);
  return [
    resolved.wrapS,
    resolved.wrapT,
    resolved.wrapR,
    resolved.offset.x,
    resolved.offset.y,
    resolved.repeat.x,
    resolved.repeat.y,
    resolved.tileSizeMeters.x,
    resolved.tileSizeMeters.y,
    resolved.rotation,
    resolved.center.x,
    resolved.center.y,
    resolved.matrixAutoUpdate ? 1 : 0,
    resolved.generateMipmaps ? 1 : 0,
    resolved.premultiplyAlpha ? 1 : 0,
    resolved.flipY ? 1 : 0,
  ].join('|');
}

export const DEFAULT_TEXTURE_SETTINGS_SIGNATURE = textureSettingsSignature();

function sanitizeAutoRepeatAxisValue(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 1e-6) {
    return fallback;
  }
  return numeric;
}

function sanitizeWallRepeatScaleU(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function ensureWallMaterialRepeatWrapU(material: THREE.Material): void {
  const candidate = material as THREE.Material & Record<string, unknown>;
  let changed = false;
  WALL_REPEAT_U_TEXTURE_SLOTS.forEach((slot) => {
    const texture = candidate[slot] as THREE.Texture | null | undefined;
    if (!texture) {
      return;
    }
    if (texture.wrapS !== THREE.RepeatWrapping) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.needsUpdate = true;
      changed = true;
    }
  });
  if (changed) {
    candidate.needsUpdate = true;
  }
}

function createWallRepeatScaleMaterialVariantOne(
  source: THREE.Material,
  repeatScaleU: number,
): { material: THREE.Material; ownedTextures: THREE.Texture[]; shared: boolean } {
  const safeScale = sanitizeWallRepeatScaleU(repeatScaleU);
  if (Math.abs(safeScale - 1) <= 1e-6) {
    return { material: source, ownedTextures: [], shared: true };
  }

  const typedSource = source as THREE.MeshStandardMaterial & Record<string, unknown>;
  const cloned = source.clone() as THREE.Material & Record<string, unknown>;
  const ownedTextures: THREE.Texture[] = [];
  let changed = false;

  WALL_REPEAT_U_TEXTURE_SLOTS.forEach((slot) => {
    const texture = typedSource[slot] as THREE.Texture | null | undefined;
    if (!texture) {
      return;
    }
    const clonedTexture = texture.clone();
    clonedTexture.wrapS = THREE.RepeatWrapping;
    clonedTexture.repeat.x *= safeScale;
    clonedTexture.needsUpdate = true;
    cloned[slot] = clonedTexture;
    ownedTextures.push(clonedTexture);
    changed = true;
  });

  if (!changed) {
    cloned.dispose();
    return { material: source, ownedTextures: [], shared: true };
  }

  cloned.needsUpdate = true;
  return { material: cloned as THREE.Material, ownedTextures, shared: false };
}

export function createWallRepeatScaleMaterialVariant(
  source: THREE.Material | THREE.Material[],
  repeatScaleU: number,
): { material: THREE.Material | THREE.Material[]; ownedTextures: THREE.Texture[]; shared: boolean } {
  if (Array.isArray(source)) {
    const variants = source.map((entry) => createWallRepeatScaleMaterialVariantOne(entry, repeatScaleU));
    const shared = variants.every((entry) => entry.shared);
    return {
      material: shared ? source : variants.map((entry) => entry.material),
      ownedTextures: variants.flatMap((entry) => entry.ownedTextures),
      shared,
    };
  }
  return createWallRepeatScaleMaterialVariantOne(source, repeatScaleU);
}

export function resolveMaterialTextureRepeatInfo(value: unknown): MaterialTextureRepeatInfo | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as {
    uvMetersPerUnit?: { x?: unknown; y?: unknown } | null;
    repeatScale?: { x?: unknown; y?: unknown } | null;
  };
  const uvMetersPerUnit = {
    x: sanitizeAutoRepeatAxisValue(record.uvMetersPerUnit?.x, Number.NaN),
    y: sanitizeAutoRepeatAxisValue(record.uvMetersPerUnit?.y, Number.NaN),
  };
  if (!Number.isFinite(uvMetersPerUnit.x) || !Number.isFinite(uvMetersPerUnit.y)) {
    return null;
  }
  const repeatScale = record.repeatScale
    ? {
        x: sanitizeAutoRepeatAxisValue(record.repeatScale.x, 1),
        y: sanitizeAutoRepeatAxisValue(record.repeatScale.y, 1),
      }
    : undefined;
  return { uvMetersPerUnit, repeatScale };
}

function computeTextureAxisRepeat(
  settings: SceneMaterialTextureSettings,
  repeatInfo: MaterialTextureRepeatInfo | null,
  axis: 'x' | 'y',
): number {
  const manualRepeat = axis === 'x' ? settings.repeat.x : settings.repeat.y;
  if (!repeatInfo) {
    return manualRepeat;
  }
  const tileSize = axis === 'x' ? settings.tileSizeMeters.x : settings.tileSizeMeters.y;
  const uvMetersPerUnit = axis === 'x' ? repeatInfo.uvMetersPerUnit.x : repeatInfo.uvMetersPerUnit.y;
  const repeatScale = axis === 'x'
    ? repeatInfo.repeatScale?.x ?? 1
    : repeatInfo.repeatScale?.y ?? 1;
  return manualRepeat * repeatScale * (uvMetersPerUnit / Math.max(1e-6, tileSize));
}

function shouldForceTextureRepeatWrap(
  settings: SceneMaterialTextureSettings,
  repeatInfo: MaterialTextureRepeatInfo | null,
  axis: 'x' | 'y',
): boolean {
  if (!repeatInfo) {
    return false;
  }
  const tileSize = axis === 'x' ? settings.tileSizeMeters.x : settings.tileSizeMeters.y;
  const uvMetersPerUnit = axis === 'x' ? repeatInfo.uvMetersPerUnit.x : repeatInfo.uvMetersPerUnit.y;
  if (tileSize > 1e-6 && uvMetersPerUnit > 1e-6) {
    return true;
  }
  const repeatScale = axis === 'x'
    ? repeatInfo.repeatScale?.x ?? 1
    : repeatInfo.repeatScale?.y ?? 1;
  return Math.abs(repeatScale - 1) > 1e-6;
}

export function syncTextureRepeatFromAutoInfo(texture: THREE.Texture): void {
  const settings = createTextureSettings(texture.userData?.[TEXTURE_SETTINGS_USERDATA_KEY] ?? null);
  const repeatInfo = resolveMaterialTextureRepeatInfo(texture.userData?.[MATERIAL_TEXTURE_REPEAT_INFO_KEY] ?? null);
  texture.repeat.set(
    computeTextureAxisRepeat(settings, repeatInfo, 'x'),
    computeTextureAxisRepeat(settings, repeatInfo, 'y'),
  );
  if (shouldForceTextureRepeatWrap(settings, repeatInfo, 'x')) {
    texture.wrapS = THREE.RepeatWrapping;
  }
  if (shouldForceTextureRepeatWrap(settings, repeatInfo, 'y')) {
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.needsUpdate = true;
}

export function applyMaterialTextureRepeatInfo(
  material: THREE.Material,
  repeatInfo: MaterialTextureRepeatInfo | null | undefined,
): void {
  const resolvedRepeatInfo = resolveMaterialTextureRepeatInfo(repeatInfo ?? null);
  if (!resolvedRepeatInfo) {
    if (material.userData && MATERIAL_TEXTURE_REPEAT_INFO_KEY in material.userData) {
      delete material.userData[MATERIAL_TEXTURE_REPEAT_INFO_KEY];
    }
  } else {
    material.userData = {
      ...(material.userData ?? {}),
      [MATERIAL_TEXTURE_REPEAT_INFO_KEY]: resolvedRepeatInfo,
    };
  }
  const typed = material as THREE.MeshStandardMaterial & Partial<Record<MeshStandardTextureKey, THREE.Texture | null>>;
  STANDARD_TEXTURE_KEYS.forEach((key) => {
    const texture = typed[key];
    if (!texture) {
      return;
    }
    if (resolvedRepeatInfo) {
      texture.userData = {
        ...(texture.userData ?? {}),
        [MATERIAL_TEXTURE_REPEAT_INFO_KEY]: resolvedRepeatInfo,
      };
    } else if (texture.userData && MATERIAL_TEXTURE_REPEAT_INFO_KEY in texture.userData) {
      delete texture.userData[MATERIAL_TEXTURE_REPEAT_INFO_KEY];
    }
    syncTextureRepeatFromAutoInfo(texture);
  });
}

function createAutoTiledMaterialVariantOne(
  source: THREE.Material,
  repeatInfo: MaterialTextureRepeatInfo | null,
): { material: THREE.Material; ownedTextures: THREE.Texture[]; shared: boolean } {
  const resolvedRepeatInfo = resolveMaterialTextureRepeatInfo(repeatInfo);
  if (!resolvedRepeatInfo) {
    return { material: source, ownedTextures: [], shared: true };
  }

  const typedSource = source as THREE.MeshStandardMaterial & Partial<Record<MeshStandardTextureKey, THREE.Texture | null>>;
  const cloned = source.clone() as THREE.Material & Record<string, unknown>;
  const ownedTextures: THREE.Texture[] = [];
  let changed = false;

  STANDARD_TEXTURE_KEYS.forEach((key) => {
    const texture = typedSource[key];
    if (!texture) {
      return;
    }
    const clonedTexture = texture.clone();
    clonedTexture.userData = {
      ...(texture.userData ?? {}),
      [MATERIAL_TEXTURE_REPEAT_INFO_KEY]: resolvedRepeatInfo,
    };
    syncTextureRepeatFromAutoInfo(clonedTexture);
    cloned[key] = clonedTexture;
    ownedTextures.push(clonedTexture);
    changed = true;
  });

  if (!changed) {
    cloned.dispose();
    return { material: source, ownedTextures: [], shared: true };
  }

  applyMaterialTextureRepeatInfo(cloned as THREE.Material, resolvedRepeatInfo);
  return { material: cloned as THREE.Material, ownedTextures, shared: false };
}

export function createAutoTiledMaterialVariant(
  source: THREE.Material | THREE.Material[],
  repeatInfo: unknown,
): { material: THREE.Material | THREE.Material[]; ownedTextures: THREE.Texture[]; shared: boolean } {
  const resolvedRepeatInfo = resolveMaterialTextureRepeatInfo(repeatInfo);
  if (!resolvedRepeatInfo) {
    return { material: source, ownedTextures: [], shared: true };
  }
  if (Array.isArray(source)) {
    const variants = source.map((entry) => createAutoTiledMaterialVariantOne(entry, resolvedRepeatInfo));
    const shared = variants.every((entry) => entry.shared);
    return {
      material: shared ? source : variants.map((entry) => entry.material),
      ownedTextures: variants.flatMap((entry) => entry.ownedTextures),
      shared,
    };
  }
  return createAutoTiledMaterialVariantOne(source, resolvedRepeatInfo);
}

export const DEFAULT_SCENE_MATERIAL_ID = '__scene_default_material__';

export const DEFAULT_SCENE_MATERIAL_TYPE: SceneMaterialType = 'MeshStandardMaterial';

export const PHYSICAL_GLASS_MATERIAL_DEFAULTS: Partial<SceneMaterialProps> = {
  color: '#ffffff',
  transparent: true,
  opacity: 1,
  metalness: 0,
  roughness: 0.02,
  transmission: 0.75,
  thickness: 0.35,
  ior: 1.45,
  clearcoat: 0,
  clearcoatRoughness: 0,
  attenuationColor: '#ffffff',
  attenuationDistance: 4,
  side: 'double',
}

export function resolveSceneNodeMaterialSlots(
  materials: readonly SceneNodeMaterial[] | null | undefined,
  deviceProfileId?: string | null,
  warn?: (message: string) => void,
): SceneNodeMaterial[] {
  const entries = Array.isArray(materials) ? materials.filter(Boolean) : []
  if (!entries.length) return []
  const hasProfileAlternatives = entries.some((entry) => typeof entry.deviceProfileId === 'string' && entry.deviceProfileId.trim())
  if (!hasProfileAlternatives) {
    return [...entries]
  }

  const profileId = typeof deviceProfileId === 'string' ? deviceProfileId.trim() : ''
  if (profileId) {
    const matching = entries.filter((entry) => entry.deviceProfileId?.trim() === profileId)
    if (matching.length > 1) {
      warn?.(`Multiple material slots match device profile ${profileId}; using the first slot.`)
    }
    if (matching.length) {
      return [matching[0]!]
    }
  }
  const fallback = entries.find((entry) => !entry.deviceProfileId?.trim())
  if (fallback) {
    return [fallback]
  }
  warn?.('No material slot matches the active device profile and no default slot is configured; using the first slot.')
  return [entries[0]!]
}

export class SceneMaterialFactory {
  private readonly textureCache = new Map<string, Promise<THREE.Texture | null>>();
  private readonly resolvedTextures = new Map<string, THREE.Texture | null>();
  private readonly disposableUrls = new Set<string>();
  private readonly provider: ResourceCache;
  private readonly warn?: (message: string) => void;
  private readonly loadingManager: THREE.LoadingManager;
  private readonly textureLoader: THREE.TextureLoader;
  private readonly hdrLoader: HDRLoader | null;
  private hdrLoaderPromise: Promise<HDRLoader> | null = null;
  private readonly resourceEntrys: SceneResourceSummaryEntry[];
  constructor(options: SceneMaterialFactoryOptions) {
    if (!options?.provider) {
      throw new Error('SceneMaterialFactory requires a material asset provider');
    }
    this.provider = options.provider;
    this.resourceEntrys = options.resources ?? [];
    this.warn = options.warn;
    this.loadingManager = options.loadingManager ?? new THREE.LoadingManager();
    if (options.textureLoader) {
      options.textureLoader.manager = this.loadingManager;
      this.textureLoader = options.textureLoader;
    } else {
      this.textureLoader = new THREE.TextureLoader(this.loadingManager);
    }
    if (options.hdrLoader) {
      options.hdrLoader.manager = this.loadingManager;
      this.hdrLoader = options.hdrLoader;
    } else {
      this.hdrLoader = null;
    }
  }

  private getHdrLoader(): Promise<HDRLoader> {
    if (this.hdrLoader) {
      return Promise.resolve(this.hdrLoader);
    }
    if (!this.hdrLoaderPromise) {
      this.hdrLoaderPromise = createHdrLoader(this.loadingManager);
    }
    return this.hdrLoaderPromise;
  }

  async resolveNodeMaterials(
    entries: readonly SceneNodeMaterial[] | SceneNodeMaterial[] | null | undefined,
    context: { nodeId?: string | null; nodeName?: string | null; deviceProfileId?: string | null } = {},
  ): Promise<THREE.Material[]> {
    if (!Array.isArray(entries) || entries.length === 0) {
      return [this.createDefaultMaterial('#ffffff')];
    }

    const selectedEntries = resolveSceneNodeMaterialSlots(entries, context.deviceProfileId, this.warn)
    const resolved: THREE.Material[] = [];
    for (let index = 0; index < selectedEntries.length; index += 1) {
      const sourceEntry = selectedEntries[index];
      if (!sourceEntry) {
        continue;
      }
      const entry = sourceEntry;
      try {
        const material = await this.createMaterialForNode(entry);
        if (material) {
          resolved.push(material);
        }
      } catch (error) {
        console.warn('节点材质创建失败', entry, error);
        const label = context.nodeName ?? context.nodeId ?? '未命名节点';
        this.warn?.(`节点 ${label} 初始化材质失败`);
      }
    }
    return resolved.length ? resolved : [this.createDefaultMaterial('#ffffff')];
  }

  createDefaultMaterial(colorHex: string): THREE.Material {
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      map: getDefaultUvDebugTexture(),
      metalness: 0.2,
      roughness: 0.7,
    });
    material.side = THREE.DoubleSide;
    material.name = 'Default Material';
    return material;
  }

  async createMaterialForNode(entry: SceneNodeMaterial): Promise<THREE.Material | null> {
    return this.instantiateMaterial(entry);
  }

  dispose(): void {
    this.textureCache.clear();
    this.resolvedTextures.clear();
    this.disposableUrls.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch (_error) {
        /* noop */
      }
    });
    this.disposableUrls.clear();
  }

  private extractMaterialProps(material: SceneMaterial | SceneNodeMaterial): SceneMaterialProps {
    const isPhysicalMaterial = material.type === 'MeshPhysicalMaterial';
    const physicalDefaults = isPhysicalMaterial ? PHYSICAL_GLASS_MATERIAL_DEFAULTS : null;
    return {
      color: material.color ?? '#ffffff',
      transparent: material.transparent ?? (isPhysicalMaterial ? true : false),
      opacity: material.opacity ?? 1,
      alphaTest: material.alphaTest,
      side: material.side ?? (isPhysicalMaterial ? 'double' : 'front'),
      wireframe: material.wireframe ?? false,
      metalness: material.metalness ?? physicalDefaults?.metalness ?? 0.1,
      roughness: material.roughness ?? physicalDefaults?.roughness ?? 1.0,
      specular: material.specular ?? '#111111',
      shininess: material.shininess ?? 30,
      transmission: material.transmission ?? physicalDefaults?.transmission ?? 0,
      thickness: material.thickness ?? physicalDefaults?.thickness ?? 0,
      ior: material.ior ?? physicalDefaults?.ior ?? 1.5,
      clearcoat: material.clearcoat ?? physicalDefaults?.clearcoat ?? 0,
      clearcoatRoughness: material.clearcoatRoughness ?? physicalDefaults?.clearcoatRoughness ?? 0,
      attenuationColor: material.attenuationColor ?? physicalDefaults?.attenuationColor ?? '#ffffff',
      attenuationDistance: material.attenuationDistance ?? physicalDefaults?.attenuationDistance ?? 0,
      emissive: material.emissive ?? '#000000',
      emissiveIntensity: material.emissiveIntensity ?? 0,
      aoStrength: material.aoStrength ?? 1,
      envMapIntensity: material.envMapIntensity ?? 1,
      textures: (material.textures ?? {}) as SceneMaterialTextureSlotMap,
    };
  }

  private applyMaterialProps(material: THREE.Material, props: SceneMaterial | SceneNodeMaterial): void {
    const materialAny = material as Record<string, any>;
    if (typeof props.transparent === 'boolean') {
      materialAny.transparent = props.transparent;
    }
    if (typeof props.opacity === 'number') {
      materialAny.opacity = props.opacity;
    }
    if ('depthWrite' in materialAny) {
      materialAny.depthWrite = !(props.transparent && props.opacity <= 0)
    }
    if (typeof props.alphaTest === 'number') {
      materialAny.alphaTest = props.alphaTest;
    }
    materialAny.side = resolveMaterialSide(props.side);

    if (props.color && materialAny.color?.set) {
      materialAny.color.set(props.color);
    }
    if (props.emissive && materialAny.emissive?.set) {
      materialAny.emissive.set(props.emissive);
    }
    if (typeof props.emissiveIntensity === 'number' && 'emissiveIntensity' in materialAny) {
      materialAny.emissiveIntensity = props.emissiveIntensity;
    }
    if (typeof props.wireframe === 'boolean') {
      materialAny.wireframe = props.wireframe;
    }
    if (typeof props.metalness === 'number' && 'metalness' in materialAny) {
      materialAny.metalness = props.metalness;
    }
    if (typeof props.roughness === 'number' && 'roughness' in materialAny) {
      materialAny.roughness = props.roughness;
    }
    if (typeof props.specular === 'string' && 'specular' in materialAny && materialAny.specular?.set) {
      materialAny.specular.set(props.specular);
    }
    if (typeof props.shininess === 'number' && 'shininess' in materialAny) {
      materialAny.shininess = props.shininess;
    }
    if (typeof props.transmission === 'number' && 'transmission' in materialAny) {
      materialAny.transmission = props.transmission;
    }
    if (typeof props.thickness === 'number' && 'thickness' in materialAny) {
      materialAny.thickness = props.thickness;
    }
    if (typeof props.ior === 'number' && 'ior' in materialAny) {
      materialAny.ior = props.ior;
    }
    if (typeof props.clearcoat === 'number' && 'clearcoat' in materialAny) {
      materialAny.clearcoat = props.clearcoat;
    }
    if (typeof props.clearcoatRoughness === 'number' && 'clearcoatRoughness' in materialAny) {
      materialAny.clearcoatRoughness = props.clearcoatRoughness;
    }
    if (typeof props.attenuationColor === 'string' && 'attenuationColor' in materialAny && materialAny.attenuationColor?.set) {
      materialAny.attenuationColor.set(props.attenuationColor);
    }
    if (typeof props.attenuationDistance === 'number' && 'attenuationDistance' in materialAny) {
      materialAny.attenuationDistance = props.attenuationDistance;
    }
    if (typeof props.envMapIntensity === 'number' && 'envMapIntensity' in materialAny) {
      materialAny.envMapIntensity = props.envMapIntensity;
    }
    if (typeof props.aoStrength === 'number' && 'aoMapIntensity' in materialAny) {
      materialAny.aoMapIntensity = props.aoStrength;
    }

    material.needsUpdate = true;
  }

  private async instantiateMaterial(material: SceneMaterial | SceneNodeMaterial): Promise<THREE.Material | null> {
    const props = this.extractMaterialProps(material);
    const side = resolveMaterialSide(props.side);
    const color = new THREE.Color(props.color);
    const emissiveColor = new THREE.Color(props.emissive ?? '#000000');

    let instance: THREE.Material | null = null;
    switch (material.type) {
      case 'MeshBasicMaterial':
        instance = new THREE.MeshBasicMaterial({
          color,
          transparent: props.transparent,
          opacity: props.opacity,
          wireframe: props.wireframe,
          side,
        });
        break;
      case 'MeshLambertMaterial':
        instance = new THREE.MeshLambertMaterial({
          color,
          emissive: emissiveColor,
          emissiveIntensity: props.emissiveIntensity,
          transparent: props.transparent,
          opacity: props.opacity,
          wireframe: props.wireframe,
          side,
        });
        break;
      case 'MeshPhongMaterial':
        instance = new THREE.MeshPhongMaterial({
          color,
          specular: new THREE.Color(props.specular ?? '#111111'),
          shininess: props.shininess ?? 30,
          emissive: emissiveColor,
          emissiveIntensity: props.emissiveIntensity,
          transparent: props.transparent,
          opacity: props.opacity,
          wireframe: props.wireframe,
          side,
        });
        break;
      case 'MeshToonMaterial':
        instance = new THREE.MeshToonMaterial({
          color,
          transparent: props.transparent,
          opacity: props.opacity,
          wireframe: props.wireframe,
          side,
        });
        break;
      case 'MeshNormalMaterial':
        instance = new THREE.MeshNormalMaterial({
          flatShading: false,
          transparent: props.transparent,
          opacity: props.opacity,
          side,
        });
        break;
      case 'MeshPhysicalMaterial':
        instance = new THREE.MeshPhysicalMaterial({
          color,
          metalness: props.metalness ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.metalness ?? 0,
          roughness: props.roughness ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.roughness ?? 0,
          transmission: props.transmission ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.transmission ?? 0,
          thickness: props.thickness ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.thickness ?? 0,
          ior: props.ior ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.ior ?? 1.5,
          clearcoat: props.clearcoat ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.clearcoat ?? 0,
          clearcoatRoughness: props.clearcoatRoughness ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.clearcoatRoughness ?? 0,
          attenuationColor: new THREE.Color(props.attenuationColor ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.attenuationColor ?? '#ffffff'),
          attenuationDistance: props.attenuationDistance ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.attenuationDistance ?? 0,
          emissive: emissiveColor,
          emissiveIntensity: props.emissiveIntensity,
          transparent: props.transparent || (props.transmission ?? PHYSICAL_GLASS_MATERIAL_DEFAULTS.transmission ?? 0) > 0,
          opacity: props.opacity,
          wireframe: props.wireframe,
          side,
        });
        break;
      case 'MeshMatcapMaterial':
        instance = new THREE.MeshMatcapMaterial({
          color,
          transparent: props.transparent,
          opacity: props.opacity,
          side,
        });
        break;
      case 'MeshStandardMaterial':
      default:
        instance = new THREE.MeshStandardMaterial({
          color,
          metalness: props.metalness,
          roughness: props.roughness,
          emissive: emissiveColor,
          emissiveIntensity: props.emissiveIntensity,
          transparent: props.transparent,
          opacity: props.opacity,
          wireframe: props.wireframe,
          side,
        });
        break;
    }

    if (!instance) {
      return null;
    }

    this.applyMaterialProps(instance, material);
    await this.applyMaterialTextures(instance, props.textures);
    return instance;
  }

  private async applyMaterialTextures(
    material: THREE.Material,
    textures?: SceneMaterialTextureSlotMap | null,
  ): Promise<void> {
    if (!textures) {
      return;
    }
    const assignments = await this.resolveMaterialTextures(textures);
    this.assignResolvedTextures(material, assignments);
  }

  private async resolveMaterialTextures(
    textures: SceneMaterialTextureSlotMap,
  ): Promise<Record<string, THREE.Texture>> {
    const resolved: Record<string, THREE.Texture> = {};
    const entries = Object.entries(textures) as Array<[
      keyof SceneMaterialTextureSlotMap,
      SceneMaterialTextureRef | null,
    ]>;

    await Promise.all(
      entries.map(async ([slot, ref], _index) => {
        if (!ref || typeof ref !== 'object' || typeof ref.assetId !== 'string') {
          return;
        }
        try {
          const texture = await this.ensureTexture(ref.assetId, ref.settings ?? null);
          if (texture) {
            const assignment = MATERIAL_TEXTURE_ASSIGNMENTS[slot];
            if (assignment.colorSpace) {
              texture.colorSpace = assignment.colorSpace;
              texture.needsUpdate = true;
            }
            resolved[assignment.key] = texture;
          }
        } catch (error) {
          console.warn('材质纹理加载失败', ref, error);
          this.warn?.(`纹理 ${ref.assetId} 加载失败`);
        }
      }),
    );
    return resolved;
  }

  private assignResolvedTextures(
    material: THREE.Material,
    assignments: Record<string, THREE.Texture>,
  ): void {
    Object.entries(assignments).forEach(([key, texture]) => {
      if (!texture) {
        return;
      }
      const typed = material as unknown as Record<string, unknown>;
      typed[key] = texture;
    });
    material.needsUpdate = true;
  }

  private async ensureTexture(
    assetId: string,
    settings: Partial<SceneMaterialTextureSettings> | null,
  ): Promise<THREE.Texture | null> {
    const signature = `${assetId}::${textureSettingsSignature(settings as SceneMaterialTextureSettings | null)}`;
    if (this.textureCache.has(signature)) {
      return this.textureCache.get(signature)!;
    }

    const pending = this.createTextureInstance(assetId, settings)
      .catch(() => {
        this.warn?.(`纹理 ${assetId} 加载失败`);
        return null;
      });

    this.textureCache.set(signature, pending);
    void pending.then((texture) => {
      this.resolvedTextures.set(signature, texture);
    });
    return pending;
  }

  async loadTexture(
    assetId: string,
    settings: Partial<SceneMaterialTextureSettings> | null = null,
  ): Promise<THREE.Texture | null> {
    return this.ensureTexture(assetId, settings)
  }

  peekTexture(
    assetId: string,
    settings: Partial<SceneMaterialTextureSettings> | null = null,
  ): THREE.Texture | null {
    const signature = `${assetId}::${textureSettingsSignature(settings as SceneMaterialTextureSettings | null)}`;
    return this.resolvedTextures.get(signature) ?? null;
  }

  private isHdrTextureAsset(assetId: string, asset: AssetCacheEntry): boolean {
    const resourceEntry = this.resourceEntrys.find((entry) => entry.assetId === assetId);
    if (resourceEntry?.type) {
      return resourceEntry.type === 'hdri';
    }
    const inferredType = inferAssetTypeOrNull({
      mimeType: asset.mimeType,
      nameOrUrl: asset.filename ?? asset.downloadUrl ?? assetId,
    });
    return inferredType === 'hdri';
  }

  private async createTextureInstance(
    assetId: string,
    settings: Partial<SceneMaterialTextureSettings> | null,
  ): Promise<THREE.Texture | null> {
    let texture: THREE.Texture | null = null;
    const entry = await this.provider.acquireAssetEntry(assetId);
    if (entry) {
      texture = await this.loadTextureFromEntry(entry, {
        hdr: this.isHdrTextureAsset(assetId, entry),
      });
    }
    if (texture !== null) {
      applyTextureSettings(texture, settings);
    }
    return texture;
  }

  private async loadTextureFromEntry(asset: AssetCacheEntry, options?: { hdr?: boolean }): Promise<THREE.Texture | null> {
    try {
      const isWeChatMiniProgram = Boolean((globalThis as typeof globalThis & { wx?: { getSystemInfoSync?: () => unknown } }).wx
        && typeof (globalThis as typeof globalThis & { wx?: { getSystemInfoSync?: () => unknown } }).wx?.getSystemInfoSync === 'function');
      const preferredUrl = isWeChatMiniProgram
        ? (asset.downloadUrl && !asset.downloadUrl.startsWith('builtin') ? asset.downloadUrl : asset.blobUrl)
        : (asset.blobUrl || asset.downloadUrl);
      const downloadUrl = preferredUrl ?? '';
      if (!downloadUrl) {
        console.warn('纹理资源下载链接缺失', asset.assetId);
        return null;
      }

      if (options?.hdr) {
        const hdrLoader = await this.getHdrLoader();
        const texture = await new Promise<THREE.Texture>((resolve, reject) => {
          hdrLoader.load(
            downloadUrl,
            (loaded: unknown) => resolve(loaded as THREE.Texture),
            undefined,
            (error: unknown) => reject(error instanceof Error ? error : new Error(String(error))),
          );
        });
        return texture;
      }
      if (typeof window !== 'undefined' && isKtx2LikeAsset(asset)) {
        // Shared loader: was rebuilding the Basis transcoder, worker pool and a
        // throwaway WebGL context for every single KTX2 texture.
        return await loadSharedKtx2Texture(downloadUrl, {
          manager: this.loadingManager,
          transcoderPath: FAST_KTX2_TRANSCODER_PATH,
        });
      }
      return await new Promise<THREE.Texture>((resolve, reject) => {
        this.textureLoader.load(
          downloadUrl,
          (loaded: THREE.Texture) => {
            resolve(loaded);
          },
          undefined,
          (error: unknown) => {
            reject(error instanceof Error ? error : new Error(String(error)));
          },
        );
      });
    } catch (error) {
      console.warn('纹理资源加载失败', asset.assetId, error);
      return null;
    }
  }
}

export function ensureMeshMaterialsUnique(mesh: THREE.Mesh): void {
  const userData = mesh.userData ?? (mesh.userData = {});
  if (userData[MATERIAL_CLONED_KEY]) {
    return;
  }

  if (!mesh.material) {
    userData[MATERIAL_CLONED_KEY] = true;
    return;
  }

  if (Array.isArray(mesh.material)) {
    mesh.material = mesh.material.map((material: THREE.Material | null) => {
      if (!material) {
        return new THREE.MeshBasicMaterial();
      }
      repairNullMaterialColorFields(material);
      return material.clone();
    });
  } else if (mesh.material) {
    repairNullMaterialColorFields(mesh.material);
    mesh.material = mesh.material.clone();
  }

  userData[MATERIAL_CLONED_KEY] = true;
}

/**
 * Repairs material colour fields that were left as `null`/`undefined`.
 *
 * `material.clone()` copies every colour through `Color.copy(source.color)`, which reads
 * `source.color.r`. A single null field therefore threw
 * `null is not an object (evaluating 'e.r')` inside three on the mini-program runtime and
 * aborted scene initialization while a node was being mounted. Invalid fields fall back to
 * white so the scene still loads.
 */
export function repairNullMaterialColorFields(material: THREE.Material): void {
  const typed = material as THREE.Material & Record<string, unknown>;
  const colourFields = ['color', 'emissive', 'specular', 'sheenColor', 'attenuationColor'] as const;
  colourFields.forEach((field) => {
    if (!(field in typed)) {
      return;
    }
    const value = typed[field];
    if (value === null || value === undefined) {
      typed[field] = new THREE.Color(0xffffff);
    }
  });
}

/**
 * Visits the objects a scene node owns.
 *
 * Children tagged with `userData.nodeId` are containers of other scene nodes:
 * their materials belong to those nodes, which apply and restore their own
 * overrides. Whole-subtree material operations (apply / reset) must therefore
 * stop at those containers instead of reaching into them — otherwise a parent
 * reset (for example on an expanded imported-model root) wipes the overrides the
 * child nodes already applied. Asset clones inside a node carry no `nodeId`, so
 * their meshes are visited normally.
 */
function forEachOwnedObject(
  target: THREE.Object3D,
  visitor: (object: THREE.Object3D) => void,
): void {
  const isNodeContainer = (object: THREE.Object3D): boolean =>
    typeof (object.userData as { nodeId?: unknown } | undefined)?.nodeId === 'string';

  const visit = (object: THREE.Object3D, isTarget: boolean): void => {
    if (!isTarget && isNodeContainer(object)) {
      return;
    }
    visitor(object);
    const children = object.children;
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (child) {
        visit(child, false);
      }
    }
  };

  visit(target, true);
}

const MATERIAL_TYPES_WITHOUT_LIGHTING = new Set<string>([
  'MeshBasicMaterial',
  'MeshNormalMaterial',
]);

/**
 * Unlit imports (baked terrain tiles) are frequently exported without vertex
 * normals. Applying a lit material to such geometry makes it render black, so
 * normals are generated once per geometry before a lit override is applied.
 * Geometry is shared with the asset cache, which makes this a one-time repair.
 */
export function ensureGeometryNormalsForMaterial(mesh: THREE.Mesh, materialType?: string | null): boolean {
  if (!mesh || !materialType || MATERIAL_TYPES_WITHOUT_LIGHTING.has(materialType)) {
    return false;
  }
  const geometry = mesh.geometry as THREE.BufferGeometry | undefined;
  if (!geometry || typeof geometry.computeVertexNormals !== 'function') {
    return false;
  }
  if (typeof geometry.getAttribute === 'function' && geometry.getAttribute('normal')) {
    return false;
  }
  geometry.computeVertexNormals();
  return true;
}

export function ensureMaterialType(
  material: THREE.Material,
  type: SceneMaterialType | null | undefined,
): { material: THREE.Material; replaced: boolean; dispose?: () => void } {
  const desiredType = type ?? (material.type as SceneMaterialType | undefined) ?? 'MeshStandardMaterial';
  const currentType = material.type ?? material.constructor?.name ?? '';
  if (currentType === desiredType) {
    return { material, replaced: false };
  }

  const ctor = MATERIAL_CLASS_MAP[desiredType];
  if (!ctor) {
    return { material, replaced: false };
  }

  const next = new ctor();
  next.name = material.name;
  next.userData = { ...(material.userData ?? {}) };
  if (next.userData[MATERIAL_ORIGINAL_KEY]) {
    delete next.userData[MATERIAL_ORIGINAL_KEY];
  }

  return {
    material: next,
    replaced: true,
    dispose: typeof material.dispose === 'function' ? () => material.dispose() : undefined,
  };
}

function getMaterialBaseline(material: THREE.Material): MaterialBaselineState {
  const userData = material.userData ?? (material.userData = {});
  let state = userData[MATERIAL_ORIGINAL_KEY] as MaterialBaselineState | undefined;
  if (state) {
    return state;
  }

  const typed = material as THREE.Material & { color?: THREE.Color; wireframe?: boolean };
  const standard = material as THREE.MeshStandardMaterial & { emissive?: THREE.Color };
  const phong = material as THREE.MeshPhongMaterial & { specular?: THREE.Color; shininess?: number };

  const textureBaseline: Partial<Record<MeshStandardTextureKey, THREE.Texture | null>> = {};
  const textureSource = standard as unknown as Record<string, unknown>;
  STANDARD_TEXTURE_KEYS.forEach((key) => {
    if (!(key in textureSource)) {
      return;
    }
    const texture = textureSource[key];
    textureBaseline[key] = texture instanceof THREE.Texture ? texture : (texture as THREE.Texture | null);
  });

  state = {
    color: typed.color ? typed.color.clone() : undefined,
    opacity: material.opacity,
    transparent: material.transparent,
    depthWrite: material.depthWrite,
    alphaTest: material.alphaTest,
    wireframe: typeof typed.wireframe === 'boolean' ? typed.wireframe : undefined,
    metalness: 'metalness' in standard ? standard.metalness : undefined,
    roughness: 'roughness' in standard ? standard.roughness : undefined,
    specular: phong.specular ? phong.specular.clone() : undefined,
    shininess: typeof phong.shininess === 'number' ? phong.shininess : undefined,
    emissive: standard.emissive ? standard.emissive.clone() : undefined,
    emissiveIntensity: 'emissiveIntensity' in standard ? standard.emissiveIntensity : undefined,
    side: material.side,
    aoMapIntensity: 'aoMapIntensity' in standard ? standard.aoMapIntensity : undefined,
    envMapIntensity: 'envMapIntensity' in standard ? standard.envMapIntensity : undefined,
    ...textureBaseline,
  };
  userData[MATERIAL_ORIGINAL_KEY] = state;
  return state;
}

function disposeOverrideTexture(
  overrides: Record<SceneMaterialTextureSlot, THREE.Texture | null>,
  slot: SceneMaterialTextureSlot,
): void {
  const texture = overrides?.[slot] ?? null;
  if (texture) {
    texture.dispose?.();
    overrides[slot] = null;
  }
}

function resolveWallRepeatInfo(material: THREE.Material): { repeatScale: number; uvAxis: 'u' | 'v' } | null {
  const userData = material.userData ?? {};
  const repeatScaleRaw = userData[WALL_REPEAT_SCALE_KEY] as unknown;
  const uvAxisRaw = userData[WALL_REPEAT_UV_AXIS_KEY] as unknown;
  const repeatScale = typeof repeatScaleRaw === 'number' ? repeatScaleRaw : Number(repeatScaleRaw);
  const uvAxis = uvAxisRaw === 'v' ? 'v' : uvAxisRaw === 'u' ? 'u' : null;
  if (!uvAxis || !Number.isFinite(repeatScale) || Math.abs(repeatScale - 1) <= 1e-6) {
    return null;
  }
  return {
    repeatScale: Math.max(1e-6, repeatScale),
    uvAxis,
  };
}

function applyWallRepeatToTexture(texture: THREE.Texture, repeatInfo: { repeatScale: number; uvAxis: 'u' | 'v' }): void {
  if (repeatInfo.uvAxis === 'v') {
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.y *= repeatInfo.repeatScale;
  } else {
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.x *= repeatInfo.repeatScale;
  }
  texture.needsUpdate = true;
}

function assignTextureToMaterial(
  material: THREE.Material,
  slot: SceneMaterialTextureSlot,
  ref: SceneMaterialTextureRef | null | undefined,
  options: MaterialTextureAssignmentOptions = {},
): void {
  const assignment = MATERIAL_TEXTURE_ASSIGNMENTS[slot];
  if (!assignment) {
    return;
  }

  const typed = material as THREE.MeshStandardMaterial & Record<MeshStandardTextureKey, THREE.Texture | null>;
  const userData = material.userData ?? (material.userData = {});
  const slotState = (userData[TEXTURE_SLOT_STATE_KEY] ??= {} as Record<SceneMaterialTextureSlot, string | null>);
  const retryState = (userData[TEXTURE_SLOT_RETRY_KEY] ??=
    {} as Partial<Record<SceneMaterialTextureSlot, boolean>>);
  const overrideState = (userData[TEXTURE_SLOT_OVERRIDES_KEY] ??=
    {} as Record<SceneMaterialTextureSlot, THREE.Texture | null>);

  if (!ref) {
    disposeOverrideTexture(overrideState, slot);
    slotState[slot] = null;
    if (assignment.key in typed && typed[assignment.key] !== null) {
      typed[assignment.key] = null;
      material.needsUpdate = true;
    }
    return;
  }

  const settingsSignature = textureSettingsSignature(ref.settings);
  const defaultSignature = options.defaultTextureSettingsSignature ?? textureSettingsSignature();
  const wallRepeatInfo = resolveWallRepeatInfo(material);
  const materialRepeatInfo = resolveMaterialTextureRepeatInfo(material.userData?.[MATERIAL_TEXTURE_REPEAT_INFO_KEY] ?? null);
  const stateKey = `${ref.assetId}|${settingsSignature}`;
  const needsClone = settingsSignature !== defaultSignature || Boolean(wallRepeatInfo) || Boolean(materialRepeatInfo);

  if (slotState[slot] === stateKey) {
    const current = typed[assignment.key] ?? null;
    if (needsClone) {
      if (current && overrideState[slot] && current === overrideState[slot]) {
        return;
      }
    } else if (current && !overrideState[slot]) {
      return;
    }
  }

  slotState[slot] = stateKey;

  const applyResolvedTexture = (texture: THREE.Texture | null) => {
    if (!texture) {
      // A failed or unavailable texture must not look like a completed
      // assignment. Otherwise a later material refresh short-circuits and the
      // surface remains on its baseline/default material forever.
      if (slotState[slot] === stateKey) {
        slotState[slot] = null;
      }
      retryState[slot] = true;
      return;
    }
    if (slotState[slot] !== stateKey) {
      return;
    }
    if (!(assignment.key in typed)) {
      return;
    }

    disposeOverrideTexture(overrideState, slot);
    let instance = texture;
    if (needsClone) {
      instance = texture.clone();
      applyTextureSettings(instance, ref.settings ?? null);
      if (materialRepeatInfo) {
        instance.userData = {
          ...(instance.userData ?? {}),
          [MATERIAL_TEXTURE_REPEAT_INFO_KEY]: materialRepeatInfo,
        };
        syncTextureRepeatFromAutoInfo(instance);
      }
      if (wallRepeatInfo) {
        applyWallRepeatToTexture(instance, wallRepeatInfo);
      }
      overrideState[slot] = instance;
    } else {
      overrideState[slot] = null;
    }

    if (assignment.colorSpace) {
      instance.colorSpace = assignment.colorSpace;
      instance.needsUpdate = true;
    }

    typed[assignment.key] = instance;
    material.needsUpdate = true;
    delete retryState[slot];
  };

  if (!options.resolveTexture) {
    options.warn?.(`缺少纹理加载函数，跳过纹理 ${ref.assetId}`);
    slotState[slot] = null;
    disposeOverrideTexture(overrideState, slot);
    return;
  }

  try {
    const resolved = options.resolveTexture(ref)
    if (resolved && typeof (resolved as Promise<THREE.Texture | null>).then === 'function') {
      void (resolved as Promise<THREE.Texture | null>)
        .then((texture) => {
          applyResolvedTexture(texture)
        })
        .catch((error) => {
          console.warn('Failed to resolve material texture', ref, error)
          options.warn?.(`纹理 ${ref.assetId} 加载失败`)
        })
      return
    }
    applyResolvedTexture(resolved as THREE.Texture | null)
  } catch (error) {
    console.warn('Failed to resolve material texture', ref, error)
    options.warn?.(`纹理 ${ref.assetId} 加载失败`)
  }
}

export function applyMaterialConfigToMaterial(
  material: THREE.Material,
  config: SceneMaterial | SceneNodeMaterial,
  options: MaterialTextureAssignmentOptions = {},
): void {
  const typed = material as THREE.Material & { color?: THREE.Color; wireframe?: boolean };
  const baseline = getMaterialBaseline(material);
  let needsUpdate = false;

  const color = config.color ? new THREE.Color(config.color) : null;
  if (color && typed.color) {
    typed.color.copy(color);
    needsUpdate = true;
  }

  if (typeof config.wireframe === 'boolean' && typeof typed.wireframe === 'boolean' && typed.wireframe !== config.wireframe) {
    typed.wireframe = config.wireframe;
    needsUpdate = true;
  }

  const standard = material as THREE.MeshStandardMaterial & { [key: string]: unknown };

  const transparent = typeof config.transparent === 'boolean' ? config.transparent : undefined;
  const opacity = typeof config.opacity === 'number' ? THREE.MathUtils.clamp(config.opacity, 0, 1) : undefined;

  let desiredTransparent = baseline.transparent;
  let desiredDepthWrite = baseline.depthWrite;

  if (transparent !== undefined) {
    desiredTransparent = transparent;
    desiredDepthWrite = transparent ? false : baseline.depthWrite;
  }

  if (opacity !== undefined) {
    typed.opacity = opacity;
    if (opacity < 0.999) {
      desiredTransparent = true;
      desiredDepthWrite = false;
    }
    needsUpdate = true;
  }

  if (typed.transparent !== desiredTransparent) {
    typed.transparent = desiredTransparent;
    needsUpdate = true;
  }
  if (typed.depthWrite !== desiredDepthWrite) {
    typed.depthWrite = desiredDepthWrite;
    needsUpdate = true;
  }

  if (typeof config.side === 'string') {
    const sideValue = resolveMaterialSide(config.side);
    if (material.side !== sideValue) {
      material.side = sideValue;
      needsUpdate = true;
    }
  }

  if ('metalness' in standard && typeof config.metalness === 'number' && standard.metalness !== config.metalness) {
    standard.metalness = config.metalness;
    needsUpdate = true;
  }

  if ('roughness' in standard && typeof config.roughness === 'number' && standard.roughness !== config.roughness) {
    standard.roughness = config.roughness;
    needsUpdate = true;
  }

  const phong = material as THREE.MeshPhongMaterial & { specular?: THREE.Color; shininess?: number };
  if (typeof config.specular === 'string' && phong.specular) {
    const specularColor = new THREE.Color(config.specular);
    if (!phong.specular.equals(specularColor)) {
      phong.specular.copy(specularColor);
      needsUpdate = true;
    }
  }

  if (typeof config.shininess === 'number' && phong.shininess !== config.shininess) {
    phong.shininess = config.shininess;
    needsUpdate = true;
  }

  const physical = material as THREE.MeshPhysicalMaterial & {
    transmission?: number
    thickness?: number
    ior?: number
    clearcoat?: number
    clearcoatRoughness?: number
    attenuationColor?: THREE.Color
    attenuationDistance?: number
  }
  if ('transmission' in physical && typeof config.transmission === 'number' && physical.transmission !== config.transmission) {
    physical.transmission = config.transmission
    needsUpdate = true
  }
  if ('thickness' in physical && typeof config.thickness === 'number' && physical.thickness !== config.thickness) {
    physical.thickness = config.thickness
    needsUpdate = true
  }
  if ('ior' in physical && typeof config.ior === 'number' && physical.ior !== config.ior) {
    physical.ior = config.ior
    needsUpdate = true
  }
  if ('clearcoat' in physical && typeof config.clearcoat === 'number' && physical.clearcoat !== config.clearcoat) {
    physical.clearcoat = config.clearcoat
    needsUpdate = true
  }
  if ('clearcoatRoughness' in physical && typeof config.clearcoatRoughness === 'number' && physical.clearcoatRoughness !== config.clearcoatRoughness) {
    physical.clearcoatRoughness = config.clearcoatRoughness
    needsUpdate = true
  }
  if ('attenuationColor' in physical && typeof config.attenuationColor === 'string' && physical.attenuationColor) {
    const attenuationColor = new THREE.Color(config.attenuationColor)
    if (!physical.attenuationColor.equals(attenuationColor)) {
      physical.attenuationColor.copy(attenuationColor)
      needsUpdate = true
    }
  }
  if ('attenuationDistance' in physical && typeof config.attenuationDistance === 'number' && physical.attenuationDistance !== config.attenuationDistance) {
    physical.attenuationDistance = config.attenuationDistance
    needsUpdate = true
  }

  if ('transmission' in physical && typeof config.transmission === 'number' && config.transmission > 0) {
    if (typed.transparent !== true) {
      typed.transparent = true
      needsUpdate = true
    }
    if (typed.depthWrite !== false) {
      typed.depthWrite = false
      needsUpdate = true
    }
  }

  const emissiveColor = config.emissive ? new THREE.Color(config.emissive) : null;
  if (emissiveColor && 'emissive' in standard && standard.emissive) {
    standard.emissive.copy(emissiveColor);
    needsUpdate = true;
  }

  if ('emissiveIntensity' in standard && typeof config.emissiveIntensity === 'number' && standard.emissiveIntensity !== config.emissiveIntensity) {
    standard.emissiveIntensity = config.emissiveIntensity;
    needsUpdate = true;
  }

  if ('aoMapIntensity' in standard && typeof config.aoStrength === 'number' && standard.aoMapIntensity !== config.aoStrength) {
    standard.aoMapIntensity = config.aoStrength;
    needsUpdate = true;
  }

  if ('envMapIntensity' in standard && typeof config.envMapIntensity === 'number' && standard.envMapIntensity !== config.envMapIntensity) {
    standard.envMapIntensity = config.envMapIntensity;
    needsUpdate = true;
  }

  if (options.inheritUnspecifiedTextures) {
    // Imported-model override: only the slots the material claims are touched,
    // everything else keeps the texture the model material already carries.
    resolveOverrideTextureSlots(config).forEach((slot) => {
      const ref = config.textures?.[slot] ?? null;
      assignTextureToMaterial(material, slot, ref, options);
    });
  } else {
    MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
      const ref = config.textures?.[slot] ?? null;
      assignTextureToMaterial(material, slot, ref, options);
    });
  }

  if (material.userData?.[LANDFORM_FEATHER_PATCHED_FLAG] === true) {
    if (!typed.transparent) {
      typed.transparent = true;
      needsUpdate = true;
    }
    if (typed.depthWrite) {
      typed.depthWrite = false;
      needsUpdate = true;
    }
    if (!typed.polygonOffset) {
      typed.polygonOffset = true;
      needsUpdate = true;
    }
    if (typed.alphaTest < 0.001) {
      typed.alphaTest = 0.001;
      needsUpdate = true;
    }
    if (typed.side !== THREE.DoubleSide) {
      typed.side = THREE.DoubleSide;
      needsUpdate = true;
    }
  }

  if (needsUpdate) {
    typed.needsUpdate = true;
  }
}

export function restoreMaterialFromBaseline(material: THREE.Material): void {
  const typed = material as THREE.Material & { color?: THREE.Color; wireframe?: boolean };
  const baseline = (typed.userData?.[MATERIAL_ORIGINAL_KEY] ?? null) as MaterialBaselineState | null;
  if (!baseline) {
    return;
  }

  if (baseline.color && typed.color) {
    typed.color.copy(baseline.color);
  }
  typed.opacity = baseline.opacity;
  typed.transparent = baseline.transparent;
  typed.depthWrite = baseline.depthWrite;
  if (typeof baseline.alphaTest === 'number') {
    typed.alphaTest = baseline.alphaTest;
  }
  if (typeof baseline.wireframe === 'boolean' && typeof typed.wireframe === 'boolean') {
    typed.wireframe = baseline.wireframe;
  }
  material.side = baseline.side ?? material.side;

  const standard = material as THREE.MeshStandardMaterial & { [key: string]: unknown };
  if (baseline.metalness !== undefined && 'metalness' in standard) {
    standard.metalness = baseline.metalness;
  }
  if (baseline.roughness !== undefined && 'roughness' in standard) {
    standard.roughness = baseline.roughness;
  }
  const phong = material as THREE.MeshPhongMaterial & { specular?: THREE.Color; shininess?: number };
  if (baseline.specular && phong.specular) {
    phong.specular.copy(baseline.specular);
  }
  if (baseline.shininess !== undefined) {
    phong.shininess = baseline.shininess;
  }
  const physical = material as THREE.MeshPhysicalMaterial & {
    transmission?: number
    thickness?: number
    ior?: number
    clearcoat?: number
    clearcoatRoughness?: number
    attenuationColor?: THREE.Color
    attenuationDistance?: number
  }
  if (baseline.transmission !== undefined && 'transmission' in physical) {
    physical.transmission = baseline.transmission
  }
  if (baseline.thickness !== undefined && 'thickness' in physical) {
    physical.thickness = baseline.thickness
  }
  if (baseline.ior !== undefined && 'ior' in physical) {
    physical.ior = baseline.ior
  }
  if (baseline.clearcoat !== undefined && 'clearcoat' in physical) {
    physical.clearcoat = baseline.clearcoat
  }
  if (baseline.clearcoatRoughness !== undefined && 'clearcoatRoughness' in physical) {
    physical.clearcoatRoughness = baseline.clearcoatRoughness
  }
  if (baseline.attenuationColor && 'attenuationColor' in physical && physical.attenuationColor) {
    physical.attenuationColor.copy(baseline.attenuationColor)
  }
  if (baseline.attenuationDistance !== undefined && 'attenuationDistance' in physical) {
    physical.attenuationDistance = baseline.attenuationDistance
  }
  if (baseline.emissive && 'emissive' in standard && standard.emissive) {
    standard.emissive.copy(baseline.emissive);
  }
  if (baseline.emissiveIntensity !== undefined && 'emissiveIntensity' in standard) {
    standard.emissiveIntensity = baseline.emissiveIntensity;
  }
  if (baseline.aoMapIntensity !== undefined && 'aoMapIntensity' in standard) {
    standard.aoMapIntensity = baseline.aoMapIntensity;
  }
  if (baseline.envMapIntensity !== undefined && 'envMapIntensity' in standard) {
    standard.envMapIntensity = baseline.envMapIntensity;
  }

  const standardRecord = standard as unknown as Record<string, unknown>;
  STANDARD_TEXTURE_KEYS.forEach((key) => {
    const value = baseline[key];
    if (value === undefined) {
      return;
    }
    if (!(key in standardRecord)) {
      return;
    }
    standardRecord[key] = value ?? null;
  });

  const slotState = typed.userData?.[TEXTURE_SLOT_STATE_KEY] as Record<SceneMaterialTextureSlot, string | null> | undefined;
  const retryState = typed.userData?.[TEXTURE_SLOT_RETRY_KEY] as
    | Partial<Record<SceneMaterialTextureSlot, boolean>>
    | undefined;
  const overrideState = typed.userData?.[TEXTURE_SLOT_OVERRIDES_KEY] as
    | Record<SceneMaterialTextureSlot, THREE.Texture | null>
    | undefined;
  if (slotState) {
    MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
      slotState[slot] = null;
    });
  }
  if (overrideState) {
    MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
      disposeOverrideTexture(overrideState, slot);
    });
  }
  if (retryState) {
    MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
      delete retryState[slot];
    });
  }
  typed.needsUpdate = true;
}

export function applyMaterialOverrides(
  target: THREE.Object3D,
  materialConfigs?: SceneNodeMaterial[] | null,
  options: MaterialTextureAssignmentOptions = {},
): void {
  const configs = materialConfigs?.length ? materialConfigs : [];
  if (!configs.length) {
    resetMaterialOverrides(target);
    return;
  }

  const overrideSignature = materialConfigsSignature(configs);

  // Imported-model overrides may claim texture slots on meshes whose geometry
  // carries no UVs (glTF allows meshes without TEXCOORD_0). Such a surface can
  // only ever sample one texel - the dropped texture would show up as a flat
  // colour. Build a box projection before the override runs so the texture is
  // actually visible; meshes that already have UVs are untouched.
  if (options.inheritUnspecifiedTextures) {
    const claimedTextureSlots = new Set<string>();
    configs.forEach((config) => {
      resolveOverrideTextureSlots(config).forEach((slot) => claimedTextureSlots.add(slot));
    });
    if (claimedTextureSlots.size) {
      forEachOwnedObject(target, (child: THREE.Object3D) => {
        const mesh = child as THREE.Mesh & { isMesh?: boolean };
        if (!mesh?.isMesh || mesh.userData?.instancedPickProxy || mesh.userData?.overrideMaterial) {
          return;
        }
        const uvState = ensureMeshUvForTextures(mesh as THREE.Mesh);
        if (uvState === 'generated') {
          // The generated box projection is in object-local units (meters),
          // which is the unit the texture "tile size (meters)" control expects.
          mesh.userData = {
            ...(mesh.userData ?? {}),
            [MATERIAL_TEXTURE_REPEAT_INFO_KEY]: { uvMetersPerUnit: { x: 1, y: 1 } },
          };
        }
      });
    }
  }

  forEachOwnedObject(target, (child: THREE.Object3D) => {
    const mesh = child as THREE.Mesh & { isMesh?: boolean };
    if (!mesh?.isMesh) {
      return;
    }

    if (options.hideTransparentMaterials) {
      const shouldHide = Array.isArray(mesh.material)
        ? mesh.material.some((material) => Boolean(material && (material as THREE.Material & { transparent?: boolean }).transparent))
        : Boolean(mesh.material && (mesh.material as THREE.Material & { transparent?: boolean }).transparent)
      if (shouldHide) {
        mesh.visible = false
        return
      }
    }

    // Never apply material overrides to the invisible instanced pick proxy.
    // It is an editor interaction helper and should remain non-rendered.
    if (mesh.userData?.instancedPickProxy) {
      return;
    }

    const overrideMaterial = Boolean(mesh.userData?.overrideMaterial)
    if (overrideMaterial) {
      if (mesh.userData && MATERIAL_OVERRIDE_STATE_KEY in mesh.userData) {
        delete mesh.userData[MATERIAL_OVERRIDE_STATE_KEY];
      }
      return;
    }

    const currentMaterial = mesh.material;
    if (!currentMaterial) {
      if (mesh.userData && MATERIAL_OVERRIDE_STATE_KEY in mesh.userData) {
        delete mesh.userData[MATERIAL_OVERRIDE_STATE_KEY];
      }
      return;
    }

    const previousState = (mesh.userData?.[MATERIAL_OVERRIDE_STATE_KEY] ?? null) as MaterialOverrideState | null;
    const requestedSelectorIdRaw = mesh.userData?.[MATERIAL_CONFIG_ID_KEY] as unknown;
    const requestedSelectorId = typeof requestedSelectorIdRaw === 'string' ? requestedSelectorIdRaw.trim() : '';
    const isWallAsset = mesh.userData?.dynamicMeshType === 'WallAsset';
    const currentMaterialUUIDs = collectMaterialUUIDs(currentMaterial);
    const currentMaterials = Array.isArray(currentMaterial) ? currentMaterial : [currentMaterial];
    const hasTextureRetry = currentMaterials.some((material) => {
      const retryState = material.userData?.[TEXTURE_SLOT_RETRY_KEY] as
        | Partial<Record<SceneMaterialTextureSlot, boolean>>
        | undefined;
      return Boolean(retryState && Object.values(retryState).some(Boolean));
    });
    if (
      previousState &&
      previousState.signature === overrideSignature &&
      (previousState.selectorId ?? null) === (requestedSelectorId || null) &&
      arraysShallowEqual(previousState.materialUUIDs, currentMaterialUUIDs) &&
      !hasTextureRetry
    ) {
      return;
    }

    ensureMeshMaterialsUnique(mesh);
    const resolvedMaterial = mesh.material;
    if (!resolvedMaterial) {
      if (!mesh.userData) {
        mesh.userData = {};
      }
      mesh.userData[MATERIAL_OVERRIDE_STATE_KEY] = { signature: overrideSignature, materialUUIDs: [] };
      return;
    }

    const materials = Array.isArray(resolvedMaterial) ? resolvedMaterial : [resolvedMaterial];
    if (!mesh.userData) {
      mesh.userData = {};
    }
    // Remember the pristine instance(s) once, before the override can swap the
    // material type or mutate properties in place.
    if (!(MATERIAL_ORIGINAL_INSTANCE_KEY in mesh.userData)) {
      mesh.userData[MATERIAL_ORIGINAL_INSTANCE_KEY] = Array.isArray(resolvedMaterial)
        ? resolvedMaterial.slice()
        : resolvedMaterial;
    }
    const originalInstances = Array.isArray(mesh.userData[MATERIAL_ORIGINAL_INSTANCE_KEY])
      ? (mesh.userData[MATERIAL_ORIGINAL_INSTANCE_KEY] as THREE.Material[])
      : [mesh.userData[MATERIAL_ORIGINAL_INSTANCE_KEY] as THREE.Material];
    const meshRepeatInfo = resolveMaterialTextureRepeatInfo(mesh.userData?.[MATERIAL_TEXTURE_REPEAT_INFO_KEY] ?? null);
    const configById = requestedSelectorId
      ? (configs.find((entry) => typeof entry?.id === 'string' && entry.id === requestedSelectorId) ?? null)
      : null;
    const disposables: Array<(() => void) | undefined> = [];
    let replaced = false;
    materials.forEach((materialRef, index) => {
      const config = configById ?? (!requestedSelectorId && !isWallAsset
        ? (configs.length === 1 ? configs[0] : configs[index] ?? null)
        : null);
      if (config) {
        const inheritedTextureSlots = options.inheritUnspecifiedTextures
          ? resolveOverrideTextureSlots(config)
          : null;
        const { material: ensured, replaced: didReplace, dispose } = ensureMaterialType(materialRef, config.type);
        if (didReplace) {
          // Material type changed: copy every texture of the previous material as
          // a fallback. Slots owned by this config are overwritten (or cleared)
          // right below, so:
          // - unlisted slots keep the model's own texture, and
          // - a listed slot whose texture is still loading / failed to load keeps
          //   the model texture instead of leaving the surface texture-less.
          if (inheritedTextureSlots) {
            copyInheritedMaterialTextures(materialRef, ensured, []);
          }
          materials[index] = ensured;
          replaced = true;
          // Never dispose the pristine instance: it is restored as soon as the
          // override is removed again.
          if (!originalInstances.includes(materialRef)) {
            disposables.push(dispose);
          }
        }
        applyMaterialTextureRepeatInfo(materials[index]!, meshRepeatInfo);
        applyMaterialConfigToMaterial(materials[index]!, config, options);
      } else {
        applyMaterialTextureRepeatInfo(materials[index]!, meshRepeatInfo);
        restoreMaterialFromBaseline(materials[index]!);
      }
    });

    if (!Array.isArray(resolvedMaterial) && replaced) {
      mesh.material = materials[0]!;
    } else if (Array.isArray(resolvedMaterial) && replaced) {
      mesh.material = materials.slice();
    }
    disposables.forEach((dispose) => dispose?.());

    // Imported-model overrides may switch unlit geometry to a lit material.
    // Such geometry is often exported without normals and would render black,
    // so generate them once (geometry is shared with the asset cache).
    if (options.inheritUnspecifiedTextures) {
      const appliedMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      appliedMaterials.forEach((entry) => {
        if (entry) {
          ensureGeometryNormalsForMaterial(mesh, entry.type);
        }
      });
    }

    if (!mesh.userData) {
      mesh.userData = {};
    }
    mesh.userData[MATERIAL_OVERRIDE_STATE_KEY] = {
      signature: overrideSignature,
      selectorId: requestedSelectorId || null,
      materialUUIDs: collectMaterialUUIDs(mesh.material),
    };
  });
}

export function resetMaterialOverrides(target: THREE.Object3D): void {
  forEachOwnedObject(target, (child: THREE.Object3D) => {
    const mesh = child as THREE.Mesh & { isMesh?: boolean };
    if (!mesh?.isMesh) {
      return;
    }

    // Never apply material overrides to the invisible instanced pick proxy.
    if (mesh.userData?.instancedPickProxy) {
      return;
    }

    const overrideMaterial = Boolean(mesh.userData?.overrideMaterial);
    if (overrideMaterial) {
      if (mesh.userData && MATERIAL_OVERRIDE_STATE_KEY in mesh.userData) {
        delete mesh.userData[MATERIAL_OVERRIDE_STATE_KEY];
      }
      return;
    }

    const currentMaterial = mesh.material;
    if (!currentMaterial) {
      if (mesh.userData && MATERIAL_OVERRIDE_STATE_KEY in mesh.userData) {
        delete mesh.userData[MATERIAL_OVERRIDE_STATE_KEY];
      }
      return;
    }

    const materials = Array.isArray(currentMaterial) ? currentMaterial : [currentMaterial];

    // Restore the pristine material instance when the override swapped the
    // material type; property-only overrides keep using the baseline below.
    const originalRef = mesh.userData?.[MATERIAL_ORIGINAL_INSTANCE_KEY] as
      | THREE.Material
      | THREE.Material[]
      | undefined;
    if (originalRef) {
      const originalMaterials = Array.isArray(originalRef) ? originalRef : [originalRef];
      originalMaterials.forEach((material: THREE.Material) => {
        if (material) {
          restoreMaterialFromBaseline(material);
        }
      });
      materials.forEach((material: THREE.Material) => {
        if (!material || originalMaterials.includes(material)) {
          return;
        }
        disposeMaterialOverrides(material);
        material.dispose?.();
      });
      mesh.material = Array.isArray(originalRef) ? originalRef.slice() : originalRef;
      if (mesh.userData) {
        delete mesh.userData[MATERIAL_ORIGINAL_INSTANCE_KEY];
        delete mesh.userData[MATERIAL_OVERRIDE_STATE_KEY];
      }
      return;
    }

    materials.forEach((material: THREE.Material) => {
      restoreMaterialFromBaseline(material);
    });
    if (mesh.userData && MATERIAL_OVERRIDE_STATE_KEY in mesh.userData) {
      delete mesh.userData[MATERIAL_OVERRIDE_STATE_KEY];
    }
  });
}

export function disposeMaterialOverrides(material: THREE.Material): void {
  const overrideState = material.userData?.[TEXTURE_SLOT_OVERRIDES_KEY] as
    | Record<SceneMaterialTextureSlot, THREE.Texture | null>
    | undefined;
  if (!overrideState) {
    return;
  }
  MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
    disposeOverrideTexture(overrideState, slot);
  });
}

function resolveMaterialSide(side?: string): THREE.Side {
  switch (side) {
    case 'back':
      return THREE.BackSide;
    case 'double':
      return THREE.DoubleSide;
    case 'front':
    default:
      return THREE.FrontSide;
  }
}

function applyTextureSettings(
  texture: THREE.Texture,
  overrides: Partial<SceneMaterialTextureSettings> | null,
): void {
  const settings = createTextureSettings(overrides);
  texture.userData = {
    ...(texture.userData ?? {}),
    [TEXTURE_SETTINGS_USERDATA_KEY]: cloneTextureSettings(settings),
  };
  texture.wrapS = resolveWrapMode(settings.wrapS);
  texture.wrapT = resolveWrapMode(settings.wrapT);
  if ('wrapR' in texture) {
    (texture as unknown as { wrapR?: THREE.Wrapping }).wrapR = resolveWrapMode(settings.wrapR);
  }

  texture.offset.set(settings.offset.x, settings.offset.y);
  texture.center.set(settings.center.x, settings.center.y);
  texture.rotation = settings.rotation;
  texture.matrixAutoUpdate = settings.matrixAutoUpdate;
  if (!texture.matrixAutoUpdate && typeof texture.updateMatrix === 'function') {
    texture.updateMatrix();
  }
  texture.generateMipmaps = settings.generateMipmaps;
  texture.premultiplyAlpha = settings.premultiplyAlpha;
  texture.flipY = settings.flipY;
  syncTextureRepeatFromAutoInfo(texture);
}

function resolveWrapMode(mode: string): THREE.Wrapping {
  switch (mode) {
    case 'RepeatWrapping':
      return THREE.RepeatWrapping;
    case 'MirroredRepeatWrapping':
      return THREE.MirroredRepeatWrapping;
    case 'ClampToEdgeWrapping':
    default:
      return THREE.ClampToEdgeWrapping;
  }
}

function materialConfigsSignature(configs: SceneNodeMaterial[]): string {
  if (!configs.length) {
    return '';
  }
  const serialized = stableSerialize(configs);
  return hashString(serialized);
}

function collectMaterialUUIDs(material: THREE.Material | THREE.Material[]): string[] {
  if (Array.isArray(material)) {
    return material.map((entry) => (entry?.uuid ?? ''));
  }
  return material ? [material.uuid ?? ''] : [];
}

function arraysShallowEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

