import { describe, expect, it } from 'vitest'
import * as THREE from 'three'

import { createDemRoadbedTarget } from '@schema/proceduralLandscape/demRoadbed'
import { buildRoadProximityIndex } from '@schema/proceduralLandscape/roadProximity'
import type { DemTerrainFlatteningTarget } from '@schema/proceduralLandscape/terrainFlattening'
import type { RoadTraceNode } from '@schema/proceduralLandscape/roadTrace'
import type { TerrainDemRuntimeGridData } from '@schema/terrainDemRuntimeGrid'
import {
  buildUnifiedDemTerrain,
  createUnifiedTerrainSurfaceSampler,
} from '@schema/proceduralLandscape/unifiedDemSurface'

function terrainGrid(): TerrainDemRuntimeGridData {
  const width = 17
  const height = 9
  const heights = new Float32Array(width * height)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      // A gently rising base catches seams that a completely flat fixture hides.
      heights[row * width + column] = row * 0.25
    }
  }
  return {
    width,
    height,
    cellSizeX: 10,
    cellSizeZ: 10,
    minX: -80,
    minZ: -40,
    maxX: 80,
    maxZ: 40,
    minElevation: 0,
    maxElevation: 2,
    sourceMinElevation: 0,
    sourceMaxElevation: 2,
    anchor: {
      latitudeDegrees: 30,
      longitudeDegrees: 110,
      groundElevationMeters: 0,
    },
    crs: { epsg: 32649, zone: 49, hemisphere: 'north' },
    filledRatio: 0,
    heights,
  }
}

function roadNode(index: number, x: number, z: number): RoadTraceNode {
  return {
    x,
    y: 10,
    z,
    heading: Math.PI / 2,
    index,
    lateral: 0,
    longitudinal: index * 160,
    turn: 0,
    headingDelta: 0,
  }
}

function roadTarget(data: TerrainDemRuntimeGridData) {
  const roadField = buildRoadProximityIndex(
    [roadNode(0, -80, 0), roadNode(1, 80, 0)],
    { maxDistance: 40 },
  )
  if (!roadField) throw new Error('road index was not created')
  return createDemRoadbedTarget({
    roadField,
    rawHeightAt: (x, z) => data.heights[
      Math.max(0, Math.min(data.height - 1, Math.round((z - data.minZ) / data.cellSizeZ)))
        * data.width
      + Math.max(0, Math.min(data.width - 1, Math.round((x - data.minX) / data.cellSizeX)))
    ]!,
    halfWidth: 4,
    shoulderWidth: 2,
    demCellSize: 10,
    sideWidth: 20,
    coverageWidth: 0,
    roadSurfaceLift: 0.05,
    coarseClearance: 0,
  })
}

describe('unified DEM road surface', () => {
  it('writes road, shoulder and cut/fill into one adaptive terrain mesh', () => {
    const data = terrainGrid()
    const target = roadTarget(data)
    const built = buildUnifiedDemTerrain(data, 1, {
      roadbed: target,
      refinementStep: 2,
    })
    const sampler = createUnifiedTerrainSurfaceSampler(
      built.chunks.map((chunk) => chunk.geometry),
      { roadbed: target },
    )

    // Only cells touched by the finite cut/fill footprint are refined.
    expect(built.roadRefinedCellCount).toBe(96)
    expect(built.roadRefinedCellCount).toBeLessThan(built.coarseCellCount)
    expect(built.triangleCount).toBeGreaterThan((data.width - 1) * (data.height - 1) * 2)

    const road = sampler.sample(3.3, 0)!
    expect(road.owner).toBe('road')
    expect(road.height).toBeCloseTo(10, 3)

    const shoulder = sampler.sample(3.3, 6)!
    expect(shoulder.owner).toBe('shoulder')
    expect(shoulder.height).toBeCloseTo(9.95, 3)

    const slope = sampler.sample(3.3, 12)!
    expect(slope.owner).toBe('cut-fill-slope')
    expect(slope.height).toBeGreaterThan(2.25)
    expect(slope.height).toBeLessThan(9.95)

    const reattached = sampler.sample(3.3, 26.001)!
    expect(reattached.owner).toBe('terrain')
    expect(reattached.height).toBeCloseTo(1.65, 2)

    const leftOfToe = sampler.sample(3.3, 25.999)!
    expect(Math.abs(leftOfToe.height - reattached.height)).toBeLessThan(0.01)
    expect(sampler.stats.maximumSlope).toBeLessThanOrEqual(0.72)
    expect(sampler.stats.overlapSampleCount).toBe(0)
  })

  it('restores raw terrain when the road is removed without retaining a surface', () => {
    const data = terrainGrid()
    const withRoad = buildUnifiedDemTerrain(data, 1, {
      roadbed: roadTarget(data),
      refinementStep: 2,
    })
    const withoutRoad = buildUnifiedDemTerrain(data, 1, { refinementStep: 2 })
    const sampler = createUnifiedTerrainSurfaceSampler(
      withoutRoad.chunks.map((chunk) => chunk.geometry),
    )

    expect(withRoad.roadRefinedCellCount).toBeGreaterThan(0)
    expect(withoutRoad.roadRefinedCellCount).toBe(0)
    expect(withoutRoad.triangleCount).toBe((data.width - 1) * (data.height - 1) * 2)
    expect(sampler.sample(3.3, 0)?.height).toBeCloseTo(1, 5)
    expect(sampler.sample(3.3, 0)?.owner).toBe('terrain')
  })

  it('selects the submitted road band triangles over the buried ground', () => {
    const data = terrainGrid()
    const target = roadTarget(data)
    const built = buildUnifiedDemTerrain(data, 1, {
      roadbed: target,
      refinementStep: 2,
    })
    const band = new THREE.BufferGeometry()
    band.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -80, 10.05, -4,
      80, 10.05, -4,
      80, 10.05, 4,
      -80, 10.05, 4,
    ]), 3))
    band.setIndex([0, 1, 2, 0, 2, 3])
    const sampler = createUnifiedTerrainSurfaceSampler(
      [...built.chunks.map((chunk) => chunk.geometry), band],
      { roadbed: target },
    )

    const surface = sampler.sample(3.3, 0)!
    expect(surface.owner).toBe('road')
    expect(surface.height).toBeCloseTo(10.05, 3)
    // The ground below is intentionally buried; it is not a duplicate surface.
    expect(sampler.stats.overlapSampleCount).toBe(0)
  })

  it('keeps road cut/fill below an opaque Floor at a junction', () => {
    const data = terrainGrid()
    const target = roadTarget(data)
    const underlayY = 8
    const floorTarget = {
      id: 'plaza',
      snapshot: { ownerType: 'Floor' },
      targetY: underlayY + 0.12,
      gradeY: underlayY,
      influenceWidth: 6,
      minX: 0,
      minZ: -12,
      maxX: 20,
      maxZ: 12,
      contains(x: number, z: number, padding = 0) {
        return x >= -padding && x <= 20 + padding
          && z >= -12 - padding && z <= 12 + padding
      },
      heightAt(x: number, z: number, rawHeight: number) {
        return x >= 0 && x <= 20 && z >= -12 && z <= 12
          ? underlayY
          : rawHeight
      },
      terrainHeightAt() {
        return underlayY
      },
    } as unknown as DemTerrainFlatteningTarget
    const built = buildUnifiedDemTerrain(data, 1, {
      roadbed: target,
      flattenTargets: [floorTarget],
      refinementStep: 2,
    })
    const sampler = createUnifiedTerrainSurfaceSampler(
      built.chunks.map((chunk) => chunk.geometry),
      { roadbed: target, flattenTargets: [floorTarget] },
    )

    const plaza = sampler.sample(10, 0)!
    expect(plaza.owner).toBe('flattened-terrain')
    expect(plaza.height).toBeCloseTo(underlayY, 3)
    expect(plaza.height).toBeLessThan(floorTarget.targetY)
    // The first ring outside the polygon stays on the same underlay plane so
    // a crossing triangle cannot interpolate the adjacent road slope inward.
    expect(sampler.sample(19.9, 0)!.height).toBeCloseTo(underlayY, 3)
    expect(sampler.sample(21, 0)!.height).toBeCloseTo(underlayY, 3)
    // Just outside the slab the road cut/fill still owns the terrain.
    expect(sampler.sample(21, 0)!.owner).not.toBe('flattened-terrain')
  })
})
