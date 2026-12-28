import {
  HARMONY_STREAMED_TERRAIN_EXTENSION,
  HARMONY_STREAMED_TERRAIN_KIND,
  HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION,
  isTerrainDescriptor,
  type TerrainDescriptorV1,
} from './protocol'

export function isStreamedTerrainConfigPath(path: string | null | undefined): boolean {
  return typeof path === 'string' && path.toLowerCase().endsWith(HARMONY_STREAMED_TERRAIN_EXTENSION)
}

export function parseTerrainDescriptor(input: unknown): TerrainDescriptorV1 {
  const value = typeof input === 'string' ? JSON.parse(input) as unknown : input
  if (!isTerrainDescriptor(value)) {
    throw new Error('无效的 Harmony 流式地形配置')
  }
  if (value.schemaVersion !== HARMONY_STREAMED_TERRAIN_SCHEMA_VERSION) {
    throw new Error(`不支持的地形配置版本：${String(value.schemaVersion)}`)
  }
  if (value.kind !== HARMONY_STREAMED_TERRAIN_KIND) {
    throw new Error('资产不是 Harmony 流式地形配置')
  }
  return value
}

export function createTerrainConfigFileName(name: string, revision: string): string {
  const safe = name
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)
  return `${safe || 'terrain'}-${revision.slice(0, 12)}${HARMONY_STREAMED_TERRAIN_EXTENSION}`
}

export function resolveTerrainContentUrl(baseUrl: string, value: string): string {
  try {
    return new URL(value, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`).toString()
  } catch {
    return value
  }
}
