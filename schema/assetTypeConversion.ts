import { DEFAULT_ASSET_TYPE, type AssetType } from './asset-types'

export type InferAssetTypeOptions = {
  mimeType?: string | null | undefined
  nameOrUrl?: string | null | undefined
  fallbackType?: AssetType
}

export const CONFIG_ASSET_EXTENSIONS = [
  'json',
  'prefab',
  'lod',
  'dice',
  'wall',
  'floor',
  'road',
  'landform',
  'material',
] as const

export const EDITOR_ONLY_CONFIG_ASSET_EXTENSIONS = [
  'prefab',
  'lod',
  'dice',
  'wall',
  'floor',
  'road',
  'landform',
] as const

export const CONFIG_ASSET_EXTENSION_SET = new Set<string>(CONFIG_ASSET_EXTENSIONS)
export const EDITOR_ONLY_CONFIG_ASSET_EXTENSION_SET = new Set<string>(EDITOR_ONLY_CONFIG_ASSET_EXTENSIONS)

const ASSET_TYPE_BY_EXTENSION: Readonly<Record<string, AssetType>> = {
  // images
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  svg: 'image',
  tif: 'image',
  tiff: 'image',
  ico: 'image',

  // textures
  ktx: 'texture',
  ktx2: 'texture',
  dds: 'texture',
  tga: 'texture',

  // models
  gltf: 'model',
  glb: 'model',
  fbx: 'model',
  obj: 'model',
  stl: 'model',
  rad: 'gaussian-splat',
  gsplat: 'gaussian-splat-config',

  // prefabs
  prefab: 'prefab',
  lod: 'lod',
  dice: 'dice',

  // materials
  mtl: 'material',
  material: 'material',
  mat: 'material',
  'material.json': 'material',
  'mat.json': 'material',

  // hdri
  hdr: 'hdri',
  exr: 'hdri',

  // audio
  mp3: 'audio',
  wav: 'audio',
  flac: 'audio',
  aac: 'audio',
  m4a: 'audio',
  opus: 'audio',

  // videos
  mp4: 'video',
  mov: 'video',
  webm: 'video',
  ogv: 'video',
  ogg: 'video',
  m4v: 'video',
  mkv: 'video',
  avi: 'video',
}

const IMAGE_LIKE_EXTENSIONS = new Set<string>([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'tif',
  'tiff',
  'svg',
  'avif',
  'ico',
  'heic',
  'heif',
  'tga',
  'hdr',
  'exr',
  'ktx2'
])

const KNOWN_ASSET_EXTENSIONS_DESC = Object.keys(ASSET_TYPE_BY_EXTENSION)
  .slice()
  .sort((a, b) => b.length - a.length)

// Centralized mapping: extension -> mime type. Use this as the single source
// for simple extension-based inference. More complex inference still falls
// back to regex-based parsing below.
const MIME_BY_EXTENSION: Record<string, string> = {
  // images
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
  avif: 'image/avif',

  // textures / hdri
  ktx: 'image/ktx',
  hdr: 'image/vnd.radiance',
  exr: 'image/exr',
  ktx2:'image/ktx2',

  // videos
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  // audio
  mp3: 'audio/mpeg',

  // models
  gltf: 'model/gltf+json',
  glb: 'model/gltf-binary',
  fbx: 'model/fbx',
  rad: 'application/vnd.sparkjs.rad',

  // misc
  json: 'application/json',
  txt: 'text/plain',
}

// Derived reverse map: mime -> preferred extension
const EXTENSION_BY_MIME: Record<string, string> = {}
Object.keys(MIME_BY_EXTENSION).forEach((ext) => {
  const mime = MIME_BY_EXTENSION[ext]
  if (mime && !EXTENSION_BY_MIME[mime]) {
    EXTENSION_BY_MIME[mime] = ext
  }
})

export function normalizeExtension(input: string | null | undefined): string | null {
  if (!input) {
    return null
  }
  const trimmed = input.trim()
  if (!trimmed.length) {
    return null
  }
  const withoutQuery = trimmed.split(/[?#]/)[0] ?? trimmed
  const withoutDot = withoutQuery.replace(/^[.]/, '')
  const normalized = withoutDot.toLowerCase()
  return normalized.length ? normalized : null
}

export function getLastExtensionFromFilenameOrUrl(filenameOrUrl: string | null | undefined): string | null {
  if (!filenameOrUrl) {
    return null
  }
  const trimmed = filenameOrUrl.trim()
  if (!trimmed.length) {
    return null
  }
  if (trimmed.startsWith('data:')) {
    return null
  }
  const withoutFragment = trimmed.split(/[?#]/)[0] ?? trimmed
  const match = /\.([a-z0-9]+)$/i.exec(withoutFragment)
  return match ? match[1]!.toLowerCase() : null
}

export function getKnownExtensionFromFilename(
  filenameOrUrl: string | null | undefined,
  knownExtensions: readonly string[],
): string | null {
  if (!filenameOrUrl) {
    return null
  }
  const trimmed = filenameOrUrl.trim()
  if (!trimmed.length) {
    return null
  }
  if (trimmed.startsWith('data:')) {
    return null
  }
  const withoutFragment = trimmed.split(/[?#]/)[0] ?? trimmed
  const lastSegment = withoutFragment.split('/').filter(Boolean).pop() ?? withoutFragment
  const candidate = lastSegment.toLowerCase()

  const sorted = [...knownExtensions].sort((a, b) => b.length - a.length)
  for (const known of sorted) {
    const normalizedKnown = normalizeExtension(known)
    if (!normalizedKnown) {
      continue
    }
    if (candidate === normalizedKnown || candidate.endsWith(`.${normalizedKnown}`)) {
      return normalizedKnown
    }
  }
  return null
}

export function getAssetTypeFromExtension(extension: string | null | undefined): AssetType | null {
  const normalized = normalizeExtension(extension)
  if (!normalized) {
    return null
  }
  return ASSET_TYPE_BY_EXTENSION[normalized] ?? null
}

export function isConfigAssetExtension(extension: string | null | undefined): boolean {
  const normalized = normalizeExtension(extension)
  return normalized !== null && CONFIG_ASSET_EXTENSION_SET.has(normalized)
}

export function isEditorOnlyConfigAssetExtension(extension: string | null | undefined): boolean {
  const normalized = normalizeExtension(extension)
  return normalized !== null && EDITOR_ONLY_CONFIG_ASSET_EXTENSION_SET.has(normalized)
}

export function getAssetTypeFromMimeType(mimeType: string | null | undefined): AssetType | null {
  if (!mimeType) {
    return null
  }
  const normalized = mimeType.toLowerCase()
  if (normalized.includes('ktx') || normalized.includes('texture') || normalized.includes('dds') || normalized.includes('tga')) {
    return 'texture'
  }
  if (normalized.startsWith('audio/')) {
    return 'audio'
  }
  if (normalized.startsWith('image/')) {
    return 'image'
  }
  if (normalized.startsWith('video/')) {
    return 'video'
  }
  if (normalized.startsWith('model/')) {
    return 'model'
  }
  if (
    normalized.includes('gltf')
    || normalized.includes('fbx')
    || normalized.includes('obj')
    || normalized.includes('stl')
    || normalized.includes('sparkjs.rad')
  ) {
    return 'model'
  }
  if (normalized.includes('material')) {
    return 'material'
  }
  return null
}

export function getAssetTypeFromFilenameOrUrl(filenameOrUrl: string | null | undefined): AssetType | null {
  const knownExtension = getKnownExtensionFromFilename(filenameOrUrl, KNOWN_ASSET_EXTENSIONS_DESC)
  if (!knownExtension) {
    return null
  }
  return getAssetTypeFromExtension(knownExtension)
}

export function inferAssetTypeOrNull(options: InferAssetTypeOptions): AssetType | null {
  const mimeTypeResult = getAssetTypeFromMimeType(options?.mimeType ?? null)
  if (mimeTypeResult) {
    return mimeTypeResult
  }
  return getAssetTypeFromFilenameOrUrl(options?.nameOrUrl ?? null)
}

export function inferAssetType(options: InferAssetTypeOptions): AssetType {
  const inferred = inferAssetTypeOrNull(options)
  if (inferred) {
    return inferred
  }
  return options?.fallbackType ?? DEFAULT_ASSET_TYPE
}

export function getExtensionFromMimeType(mimeType: string | null | undefined): string | null {
  if (!mimeType) {
    return null
  }
  const normalized = mimeType.toLowerCase()
  // Exact mapping preferred
  const direct = EXTENSION_BY_MIME[normalized]
  if (direct) return direct

  // Fallback: parse subtype from common top-level types and return subtype
  const imageMatch = /^image\/([a-z0-9.+-]+)$/i.exec(normalized)
  if (imageMatch) {
    return imageMatch[1]!.toLowerCase()
  }
  const modelMatch = /^model\/([a-z0-9.+-]+)$/i.exec(normalized)
  if (modelMatch) {
    return modelMatch[1]!.toLowerCase()
  }
  const audioMatch = /^audio\/([a-z0-9.+-]+)$/i.exec(normalized)
  if (audioMatch) {
    return audioMatch[1]!.toLowerCase()
  }
  const videoMatch = /^video\/([a-z0-9.+-]+)$/i.exec(normalized)
  if (videoMatch) {
    return videoMatch[1]!.toLowerCase()
  }
  return null
}

export function inferExtFromMimeType(mimeType: string | null | undefined): string {
  const extFromMap = getExtensionFromMimeType(mimeType)
  if (extFromMap) {
    if (extFromMap === 'jpeg') return 'jpg'
    return extFromMap
  }
  const normalized = (mimeType ?? '').toLowerCase().trim()
  if (!normalized) return 'bin'
  if (normalized.includes('png')) return 'png'
  if (normalized.includes('jpeg')) return 'jpg'
  if (normalized.includes('jpg')) return 'jpg'
  if (normalized.includes('webp')) return 'webp'
  if (normalized.includes('gif')) return 'gif'
  if (normalized.includes('json')) return 'json'
  if (normalized.includes('gltf')) return 'gltf'
  if (normalized.includes('glb')) return 'glb'
  if (normalized.includes('fbx')) return 'fbx'
  if (normalized.includes('mp3')) return 'mp3'
  if (normalized.includes('mp4')) return 'mp4'
  if (normalized.includes('octet-stream')) return 'bin'
  return 'bin'
}

/**
 * Infer a MIME type from a filename, URL or asset id.
 * Exported so other packages can reuse the same mapping logic.
 */
export function inferMimeTypeFromAssetId(assetId: string | null | undefined): string | null {
  const ext = getLastExtensionFromFilenameOrUrl(assetId)
  if (!ext) return null
  const lower = ext.toLowerCase()
  return MIME_BY_EXTENSION[lower] ?? null
}

export function isImageLikeExtension(extension: string | null | undefined): boolean {
  const normalized = normalizeExtension(extension)
  if (!normalized) {
    return false
  }
  return IMAGE_LIKE_EXTENSIONS.has(normalized)
}

export function isVideoLikeExtension(extension: string | null | undefined): boolean {
  const normalized = normalizeExtension(extension)
  if (!normalized) {
    return false
  }
  return normalized === 'mp4'
    || normalized === 'webm'
    || normalized === 'ogv'
    || normalized === 'ogg'
    || normalized === 'mov'
    || normalized === 'm4v'
    || normalized === 'mkv'
    || normalized === 'avi'
}

export function isHdriLikeExtension(extension: string | null | undefined): boolean {
  const normalized = normalizeExtension(extension)
  if (!normalized) {
    return false
  }
  return normalized === 'hdr'
    || normalized === 'hdri'
    || normalized === 'rgbe'
    || normalized === 'exr'
}

export function isKtx2LikeExtension(extension: string | null | undefined): boolean {
  const normalized = normalizeExtension(extension)
  if (!normalized) {
    return false
  }
  return normalized === 'ktx2'
}
export function isSkyCubeArchiveExtension(extension: string | null | undefined): boolean {
  const normalized = normalizeExtension(extension)
  if (!normalized) {
    return false
  }
  return normalized === 'skycube'
}

export function getAssetTypeFromCategoryIdSuffix(categoryId: string | null | undefined): AssetType | null {
  if (!categoryId) {
    return null
  }
  const normalized = categoryId.toLowerCase()
  if (normalized.endsWith('-models')) return 'model'
  if (normalized.endsWith('-meshes')) return 'mesh'
  if (normalized.endsWith('-images')) return 'image'
  if (normalized.endsWith('-textures')) return 'texture'
  if (normalized.endsWith('-materials')) return 'material'
  if (normalized.endsWith('-behaviors')) return 'behavior'
  if (normalized.endsWith('-prefabs')) return 'prefab'
  if (normalized.endsWith('-videos')) return 'video'
  if (normalized.endsWith('-hdri')) return 'hdri'
  return null
}
