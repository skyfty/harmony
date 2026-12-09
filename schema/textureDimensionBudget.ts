export function resolveLimitedTextureSize(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number; changed: boolean } {
  const safeWidth = Math.max(1, Math.round(width))
  const safeHeight = Math.max(1, Math.round(height))
  const safeMax = Math.max(1, Math.round(maxDimension))
  const scale = Math.min(1, safeMax / Math.max(safeWidth, safeHeight))
  const nextWidth = Math.max(1, Math.round(safeWidth * scale))
  const nextHeight = Math.max(1, Math.round(safeHeight * scale))
  return {
    width: nextWidth,
    height: nextHeight,
    changed: nextWidth !== safeWidth || nextHeight !== safeHeight,
  }
}
