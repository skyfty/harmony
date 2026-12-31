import { PagedSplats, SplatFileType } from '@sparkjsdev/spark'

export interface InspectedRadMetadata {
  formatVersion: string
  gaussianCount: number
  chunkCount: number
  lodLevels: number[]
  externalChunkFiles: string[]
}

/**
 * Inspects the bounded RAD header without loading or decoding splat payloads.
 * Callers pass at most the first MiB; Spark expands its header window up to
 * that limit when the optional index is larger.
 */
export async function inspectRadHeader(headerBytes: Uint8Array): Promise<InspectedRadMetadata> {
  if (!(headerBytes instanceof Uint8Array) || headerBytes.byteLength < 16) {
    throw new Error('RAD 文件头不完整')
  }
  const paged = new PagedSplats({
    fileBytes: headerBytes,
    fileType: SplatFileType.RAD,
  })
  try {
    const { meta } = await paged.getRadMeta()
    if (!Number.isSafeInteger(meta.count) || meta.count <= 0 || meta.chunks.length === 0) {
      throw new Error('RAD 文件没有可渲染的高斯数据')
    }
    const externalChunkFiles = meta.chunks
      .map((chunk) => chunk.filename?.trim() ?? '')
      .filter(Boolean)
    if (externalChunkFiles.length) {
      throw new Error('RAD 文件依赖外部 chunk 文件，不能作为单文件资产上传')
    }
    const lodLevels = Array.from(new Set([
      0,
      ...meta.chunks
        .map((chunk) => chunk.base)
        .filter((value): value is number =>
          typeof value === 'number' && Number.isInteger(value) && value >= 0,
        ),
    ])).sort((a, b) => a - b)
    return {
      formatVersion: `${meta.version}:${meta.type}`,
      gaussianCount: meta.count,
      chunkCount: meta.chunks.length,
      lodLevels,
      externalChunkFiles,
    }
  } finally {
    paged.dispose()
  }
}
