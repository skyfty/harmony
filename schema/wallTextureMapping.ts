export type WallTextureWrapMode = 'clamp' | 'repeat'
export type WallPostFacing = 'wall' | 'camera'
export type WallBodyTextureLayout = 'stretch' | 'repeat'
export type WallBodyVerticalAnchor = 'fill' | 'top' | 'center' | 'bottom'

export type WallTextureAxis = {
  u: number
  v: number
}

export type WallTextureMapping = {
  /** Number of source-texture repeats across the generated texture patch. */
  repeat: WallTextureAxis
  /** Normalized UV offset applied after per-patch base coordinates are generated. */
  offset: WallTextureAxis
  wrap: {
    u: WallTextureWrapMode
    v: WallTextureWrapMode
  }
}

export const WALL_TEXTURE_REPEAT_MIN = 0.01
export const WALL_TEXTURE_REPEAT_MAX = 100
export const WALL_TEXTURE_OFFSET_MIN = -100
export const WALL_TEXTURE_OFFSET_MAX = 100

export function createDefaultWallTextureMapping(): WallTextureMapping {
  return {
    repeat: { u: 1, v: 1 },
    offset: { u: 0, v: 0 },
    wrap: { u: 'repeat', v: 'clamp' },
  }
}

function normalizeFiniteNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return fallback
  }
  return Math.max(min, Math.min(max, numeric))
}

function normalizeWrapMode(value: unknown, fallback: WallTextureWrapMode): WallTextureWrapMode {
  return value === 'clamp' || value === 'repeat' ? value : fallback
}

export function normalizeWallTextureMapping(
  value: unknown,
  fallback: WallTextureMapping = createDefaultWallTextureMapping(),
): WallTextureMapping {
  const record = value && typeof value === 'object'
    ? value as Record<string, unknown>
    : null
  const repeat = record?.repeat && typeof record.repeat === 'object'
    ? record.repeat as Record<string, unknown>
    : null
  const offset = record?.offset && typeof record.offset === 'object'
    ? record.offset as Record<string, unknown>
    : null
  const wrap = record?.wrap && typeof record.wrap === 'object'
    ? record.wrap as Record<string, unknown>
    : null

  return {
    repeat: {
      u: normalizeFiniteNumber(
        repeat?.u,
        fallback.repeat.u,
        WALL_TEXTURE_REPEAT_MIN,
        WALL_TEXTURE_REPEAT_MAX,
      ),
      v: normalizeFiniteNumber(
        repeat?.v,
        fallback.repeat.v,
        WALL_TEXTURE_REPEAT_MIN,
        WALL_TEXTURE_REPEAT_MAX,
      ),
    },
    offset: {
      u: normalizeFiniteNumber(
        offset?.u,
        fallback.offset.u,
        WALL_TEXTURE_OFFSET_MIN,
        WALL_TEXTURE_OFFSET_MAX,
      ),
      v: normalizeFiniteNumber(
        offset?.v,
        fallback.offset.v,
        WALL_TEXTURE_OFFSET_MIN,
        WALL_TEXTURE_OFFSET_MAX,
      ),
    },
    wrap: {
      u: normalizeWrapMode(wrap?.u, fallback.wrap.u),
      v: normalizeWrapMode(wrap?.v, fallback.wrap.v),
    },
  }
}

export function cloneWallTextureMapping(value: unknown): WallTextureMapping {
  return normalizeWallTextureMapping(value)
}

export function normalizeWallPostFacing(value: unknown, fallback: WallPostFacing = 'wall'): WallPostFacing {
  return value === 'wall' || value === 'camera' ? value : fallback
}

export function normalizeWallBodyTextureLayout(
  value: unknown,
  fallback: WallBodyTextureLayout = 'stretch',
): WallBodyTextureLayout {
  return value === 'stretch' || value === 'repeat' ? value : fallback
}

export function normalizeWallBodyVerticalAnchor(
  value: unknown,
  fallback: WallBodyVerticalAnchor = 'fill',
): WallBodyVerticalAnchor {
  return value === 'fill' || value === 'top' || value === 'center' || value === 'bottom'
    ? value
    : fallback
}
