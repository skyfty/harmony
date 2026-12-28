import { describe, expect, it } from 'vitest'
import {
  pointInsideTerrainRegion,
  terrainBoundsIntersectsRegion,
} from '../../../../schema/streamedTerrain/protocol'
import { resolveTerrainMaterialMode } from '../../../../schema/streamedTerrain/proceduralRuntime'
import { compressTerrainMesh, decodeTerrainMesh } from '../../../../schema/streamedTerrain/meshFormat'

describe('streamed terrain runtime contracts', () => {
  it('treats excluded polygons as hard request boundaries', () => {
    const bounds = { min: [-100, 0, -100] as [number, number, number], max: [100, 20, 100] as [number, number, number] }
    const excluded = [[[-10, -10], [10, -10], [10, 10], [-10, 10]]] as Array<Array<[number, number]>>
    expect(pointInsideTerrainRegion(50, 50, bounds, excluded)).toBe(true)
    expect(pointInsideTerrainRegion(0, 0, bounds, excluded)).toBe(false)
    expect(terrainBoundsIntersectsRegion(
      { min: [-20, 0, -20], max: [20, 1, 20] },
      bounds,
      excluded,
    )).toBe(true)
  })

  it('maps procedural base-map modes to texture demand', () => {
    const base = {
      surface: {
        enabled: true,
        baseMapMode: 'replace' as 'replace' | 'aerial' | 'blend',
      },
    }
    expect(resolveTerrainMaterialMode(base as never)).toBe('replace')
    expect(resolveTerrainMaterialMode({
      surface: { ...base.surface, baseMapMode: 'aerial' },
    } as never)).toBe('aerial')
    expect(resolveTerrainMaterialMode({
      surface: { ...base.surface, baseMapMode: 'blend' },
    } as never)).toBe('blend')
  })

  it('decompresses built terrain blocks before decoding geometry', () => {
    const compressed = compressTerrainMesh({
      positions: [0, 0, 0, 2, 0, 0, 0, 1, 2],
      normals: [0, 1, 0, 0, 1, 0, 0, 1, 0],
      uvs: [0, 0, 1, 0, 0, 1],
    })
    expect(compressed[0]).toBe(0x1f)
    expect(compressed[1]).toBe(0x8b)
    expect(decodeTerrainMesh(compressed).triangleCount).toBe(1)
  })
})
