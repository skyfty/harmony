import * as THREE from 'three'
import type { TerrainDemRuntimeGridData } from '../terrainDemRuntimeGrid'
import type { DemRoadbedTarget } from './demRoadbed'
import {
  selectDemTerrainFlatteningTargetAt,
  type DemTerrainFlatteningTarget,
} from './terrainFlattening'

export type UnifiedTerrainSurfaceOwner =
  | 'road'
  | 'shoulder'
  | 'cut-fill-slope'
  | 'flattened-terrain'
  | 'terrain'

export interface UnifiedDemTerrainBuildOptions {
  roadbed?: DemRoadbedTarget | null
  flattenTargets?: ReadonlyArray<DemTerrainFlatteningTarget>
  worldOffset?: {
    x: number
    y: number
    z: number
  } | null
  /** Target spacing in cells intersecting a road or terrain-flattening area. */
  refinementStep?: number
  /** Maximum number of fine cells along one refined coarse-DEM cell edge. */
  maxSubdivision?: number
}

export interface UnifiedDemTerrainChunk {
  geometry: THREE.BufferGeometry
  row: number
  column: number
  rows: number
  columns: number
  vertexCount: number
  triangleCount: number
}

export interface UnifiedDemTerrainBuildResult {
  chunks: UnifiedDemTerrainChunk[]
  vertexCount: number
  triangleCount: number
  coarseCellCount: number
  roadRefinedCellCount: number
  flatteningRefinedCellCount: number
  rowCount: number
  columnCount: number
  sampleStep: number
}

const CHUNK_CELLS = 16

interface RawCell {
  h00: number
  h10: number
  h01: number
  h11: number
}

interface MutableChunk {
  row: number
  column: number
  rows: number
  columns: number
  positions: number[]
  normals: number[]
  uvs: number[]
  indices: number[]
  vertexCount: number
  triangleCount: number
}

function rawCoarseHeight(
  data: TerrainDemRuntimeGridData,
  sampleStep: number,
  col: number,
  row: number,
): number {
  const sourceCol = Math.min(data.width - 1, col * sampleStep)
  const sourceRow = Math.min(data.height - 1, row * sampleStep)
  return data.heights[sourceRow * data.width + sourceCol]!
}

function coarseTriangleHeight(
  cell: RawCell,
  tx: number,
  tz: number,
): number {
  // Match the a-c-d / a-d-b triangulation of the original rectangular DEM.
  return tz >= tx
    ? cell.h00 + (cell.h01 - cell.h00) * tz + (cell.h11 - cell.h01) * tx
    : cell.h00 + (cell.h10 - cell.h00) * tx + (cell.h11 - cell.h10) * tz
}

function getChunk(
  chunks: Map<number, MutableChunk>,
  row: number,
  column: number,
): MutableChunk {
  const blockRow = Math.floor(row / CHUNK_CELLS)
  const blockColumn = Math.floor(column / CHUNK_CELLS)
  const key = blockRow * 1_000_003 + blockColumn
  let chunk = chunks.get(key)
  if (!chunk) {
    chunk = {
      row: blockRow * CHUNK_CELLS,
      column: blockColumn * CHUNK_CELLS,
      rows: 0,
      columns: 0,
      positions: [],
      normals: [],
      uvs: [],
      indices: [],
      vertexCount: 0,
      triangleCount: 0,
    }
    chunks.set(key, chunk)
  }
  chunk.rows = Math.max(chunk.rows, row - chunk.row + 1)
  chunk.columns = Math.max(chunk.columns, column - chunk.column + 1)
  return chunk
}

function pushCellToChunk(
  chunk: MutableChunk,
  heights: Float64Array,
  size: number,
  localMinX: number,
  localMinZ: number,
  cellSizeX: number,
  cellSizeZ: number,
  data: TerrainDemRuntimeGridData,
  surfaceHeightAt: (localX: number, localZ: number) => number,
  coarseHeightAt: (localX: number, localZ: number) => number,
): void {
  const stride = size + 1
  const baseVertex = chunk.vertexCount
  const stepX = cellSizeX / size
  const stepZ = cellSizeZ / size
  const uvWidth = Math.max(1e-9, data.maxX - data.minX)
  const uvDepth = Math.max(1e-9, data.maxZ - data.minZ)
  for (let zIndex = 0; zIndex <= size; zIndex += 1) {
    const localZ = localMinZ + zIndex * stepZ
    for (let xIndex = 0; xIndex <= size; xIndex += 1) {
      const localX = localMinX + xIndex * stepX
      const height = heights[zIndex * stride + xIndex]!
      // Sample across cell ownership so normals remain continuous on both
      // refined/coarse seams and between two independently generated chunks.
      const normalStepX = Math.min(1, stepX * 0.5)
      const normalStepZ = Math.min(1, stepZ * 0.5)
      const usesLocalGrid = size > 1
        && xIndex > 0 && xIndex < size
        && zIndex > 0 && zIndex < size
      const normalHeightAt = size === 1
        ? coarseHeightAt
        : surfaceHeightAt
      const left = usesLocalGrid
        ? heights[zIndex * stride + xIndex - 1]!
        : normalHeightAt(localX - normalStepX, localZ)
      const right = usesLocalGrid
        ? heights[zIndex * stride + xIndex + 1]!
        : normalHeightAt(localX + normalStepX, localZ)
      const back = usesLocalGrid
        ? heights[(zIndex - 1) * stride + xIndex]!
        : normalHeightAt(localX, localZ - normalStepZ)
      const front = usesLocalGrid
        ? heights[(zIndex + 1) * stride + xIndex]!
        : normalHeightAt(localX, localZ + normalStepZ)
      const dx = (right - left) / Math.max(
        1e-6,
        (usesLocalGrid ? stepX : normalStepX) * 2,
      )
      const dz = (front - back) / Math.max(
        1e-6,
        (usesLocalGrid ? stepZ : normalStepZ) * 2,
      )
      const inverseLength = 1 / Math.hypot(dx, 1, dz)
      chunk.positions.push(localX, height, localZ)
      chunk.normals.push(-dx * inverseLength, inverseLength, -dz * inverseLength)
      chunk.uvs.push(
        (localX - data.minX) / uvWidth,
        (localZ - data.minZ) / uvDepth,
      )
    }
  }
  for (let zIndex = 0; zIndex < size; zIndex += 1) {
    for (let xIndex = 0; xIndex < size; xIndex += 1) {
      const a = baseVertex + zIndex * stride + xIndex
      const b = a + 1
      const c = a + stride
      const d = c + 1
      chunk.indices.push(a, c, d, a, d, b)
      chunk.triangleCount += 2
    }
  }
  chunk.vertexCount += stride * stride
}

/**
 * Builds one connected DEM surface. Coarse cells outside the road corridor
 * remain untouched; crossed cells are locally subdivided and sample the road
 * cross-section directly. There is deliberately no roadbed overlay mesh.
 */
export function buildUnifiedDemTerrain(
  data: TerrainDemRuntimeGridData,
  requestedStep: number,
  options: UnifiedDemTerrainBuildOptions = {},
): UnifiedDemTerrainBuildResult {
  const sampleStep = Math.max(1, Math.min(8, Math.round(requestedStep)))
  const columns = Math.max(2, Math.floor((data.width - 1) / sampleStep) + 1)
  const rows = Math.max(2, Math.floor((data.height - 1) / sampleStep) + 1)
  const cellSizeX = (data.maxX - data.minX) / (columns - 1)
  const cellSizeZ = (data.maxZ - data.minZ) / (rows - 1)
  const offsetX = options.worldOffset?.x ?? 0
  const offsetY = options.worldOffset?.y ?? 0
  const offsetZ = options.worldOffset?.z ?? 0
  const refinementStep = Math.max(0.5, options.refinementStep ?? 2)
  const maxSubdivision = Math.max(1, Math.min(32, Math.round(options.maxSubdivision ?? 24)))
  const maximumRefinedSubdivision = Math.min(
    maxSubdivision,
    Math.max(2, Math.ceil(Math.max(cellSizeX, cellSizeZ) / refinementStep)),
  )
  const floorGuardWidth = (
    Math.SQRT2 * Math.max(cellSizeX, cellSizeZ) / maximumRefinedSubdivision
    + 0.25
  )
  const flattenTargets = options.flattenTargets ?? []
  const coarseHeightAt = (localX: number, localZ: number): number => {
    const gridX = Math.max(0, Math.min(columns - 1, (localX - data.minX) / cellSizeX))
    const gridZ = Math.max(0, Math.min(rows - 1, (localZ - data.minZ) / cellSizeZ))
    const column = Math.min(columns - 2, Math.floor(gridX))
    const row = Math.min(rows - 2, Math.floor(gridZ))
    return coarseTriangleHeight({
      h00: rawCoarseHeight(data, sampleStep, column, row),
      h10: rawCoarseHeight(data, sampleStep, column + 1, row),
      h01: rawCoarseHeight(data, sampleStep, column, row + 1),
      h11: rawCoarseHeight(data, sampleStep, column + 1, row + 1),
    }, gridX - column, gridZ - row)
  }
  const resolveIntegratedHeight = (
    worldX: number,
    worldZ: number,
    terrainWorld: number,
    _flattenTarget: DemTerrainFlatteningTarget | null,
  ): number => {
    // An opaque Floor owns its footprint. Keep the integrated terrain at the
    // Floor underlay and let the separate road band remain visible above the
    // slab. Protect a complete refined-triangle neighbourhood: a vertex test
    // with a fixed 0.25m pad misses triangles whose interior crosses the slab
    // edge and interpolates a higher road slope over the Floor.
    const floorGuardTarget = flattenTargets.find((target) => (
      target.snapshot.ownerType === 'Floor'
      && target.contains(worldX, worldZ, floorGuardWidth)
    ))
    if (floorGuardTarget) {
      return floorGuardTarget.terrainHeightAt(worldX, worldZ)
    }
    return !options.roadbed
      ? terrainWorld
      : options.roadbed.terrainHeightAboveSurfaceAt(worldX, worldZ, terrainWorld)
  }
  const surfaceHeightAt = (localX: number, localZ: number): number => {
    const gridX = Math.max(0, Math.min(columns - 1, (localX - data.minX) / cellSizeX))
    const gridZ = Math.max(0, Math.min(rows - 1, (localZ - data.minZ) / cellSizeZ))
    const column = Math.min(columns - 2, Math.floor(gridX))
    const row = Math.min(rows - 2, Math.floor(gridZ))
    const tx = gridX - column
    const tz = gridZ - row
    const rawLocal = coarseTriangleHeight({
      h00: rawCoarseHeight(data, sampleStep, column, row),
      h10: rawCoarseHeight(data, sampleStep, column + 1, row),
      h01: rawCoarseHeight(data, sampleStep, column, row + 1),
      h11: rawCoarseHeight(data, sampleStep, column + 1, row + 1),
    }, tx, tz)
    const worldX = localX + offsetX
    const worldZ = localZ + offsetZ
    let terrainWorld = rawLocal + offsetY
    const flattenTarget = selectDemTerrainFlatteningTargetAt(
      flattenTargets,
      worldX,
      worldZ,
    )
    if (flattenTarget) {
      terrainWorld = flattenTarget.heightAt(worldX, worldZ, terrainWorld)
    }
    return resolveIntegratedHeight(worldX, worldZ, terrainWorld, flattenTarget) - offsetY
  }
  const chunks = new Map<number, MutableChunk>()
  let vertexCount = 0
  let triangleCount = 0
  let roadRefinedCellCount = 0
  let flatteningRefinedCellCount = 0

  for (let row = 0; row < rows - 1; row += 1) {
    const localMinZ = data.minZ + row * cellSizeZ
    for (let column = 0; column < columns - 1; column += 1) {
      const localMinX = data.minX + column * cellSizeX
      const localMaxX = localMinX + cellSizeX
      const localMaxZ = localMinZ + cellSizeZ
      const worldMinX = localMinX + offsetX
      const worldMaxX = localMaxX + offsetX
      const worldMinZ = localMinZ + offsetZ
      const worldMaxZ = localMaxZ + offsetZ
      const roadAffectsCell = Boolean(
        options.roadbed?.intersectsBounds(
          worldMinX,
          worldMinZ,
          worldMaxX,
          worldMaxZ,
        ),
      )
      const flattenAffectsCell = flattenTargets.some((target) => (
        target.maxX >= worldMinX
        && target.minX <= worldMaxX
        && target.maxZ >= worldMinZ
        && target.minZ <= worldMaxZ
      ))
      if (roadAffectsCell) roadRefinedCellCount += 1
      if (flattenAffectsCell) flatteningRefinedCellCount += 1
      const needsRefinement = roadAffectsCell || flattenAffectsCell
      const subdivision = needsRefinement
        ? Math.max(2, Math.min(
            maxSubdivision,
            Math.ceil(Math.max(cellSizeX, cellSizeZ) / refinementStep),
          ))
        : 1
      const rawCell: RawCell = {
        h00: rawCoarseHeight(data, sampleStep, column, row),
        h10: rawCoarseHeight(data, sampleStep, column + 1, row),
        h01: rawCoarseHeight(data, sampleStep, column, row + 1),
        h11: rawCoarseHeight(data, sampleStep, column + 1, row + 1),
      }
      const stride = subdivision + 1
      const heights = new Float64Array(stride * stride)
      for (let zIndex = 0; zIndex <= subdivision; zIndex += 1) {
        const tz = zIndex / subdivision
        const localZ = localMinZ + cellSizeZ * tz
        for (let xIndex = 0; xIndex <= subdivision; xIndex += 1) {
          const tx = xIndex / subdivision
          const localX = localMinX + cellSizeX * tx
          const worldX = localX + offsetX
          const worldZ = localZ + offsetZ
          const rawLocal = coarseTriangleHeight(rawCell, tx, tz)
          let terrainWorld = rawLocal + offsetY
          const flattenTarget = selectDemTerrainFlatteningTargetAt(
            flattenTargets,
            worldX,
            worldZ,
          )
          if (flattenTarget) {
            terrainWorld = flattenTarget.heightAt(worldX, worldZ, terrainWorld)
          }
          const finalWorld = resolveIntegratedHeight(
            worldX,
            worldZ,
            terrainWorld,
            flattenTarget,
          )
          heights[zIndex * stride + xIndex] = finalWorld - offsetY
        }
      }
      const chunk = getChunk(chunks, row, column)
      pushCellToChunk(
        chunk,
        heights,
        subdivision,
        localMinX,
        localMinZ,
        cellSizeX,
        cellSizeZ,
        data,
        surfaceHeightAt,
        coarseHeightAt,
      )
      vertexCount += stride * stride
      triangleCount += subdivision * subdivision * 2
    }
  }

  const resultChunks: UnifiedDemTerrainChunk[] = []
  for (const chunk of chunks.values()) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(chunk.positions), 3),
    )
    geometry.setAttribute(
      'normal',
      new THREE.BufferAttribute(new Float32Array(chunk.normals), 3),
    )
    geometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(chunk.uvs), 2),
    )
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(chunk.indices), 1))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    resultChunks.push({
      geometry,
      row: chunk.row,
      column: chunk.column,
      rows: chunk.rows,
      columns: chunk.columns,
      vertexCount: chunk.vertexCount,
      triangleCount: chunk.triangleCount,
    })
  }
  resultChunks.sort((a, b) => a.row - b.row || a.column - b.column)
  return {
    chunks: resultChunks,
    vertexCount,
    triangleCount,
    coarseCellCount: (columns - 1) * (rows - 1),
    roadRefinedCellCount,
    flatteningRefinedCellCount,
    rowCount: rows,
    columnCount: columns,
    sampleStep,
  }
}

export interface UnifiedTerrainSurfaceSample {
  height: number
  normal: THREE.Vector3
  owner: UnifiedTerrainSurfaceOwner
  x: number
  z: number
}

export interface UnifiedTerrainSurfaceStats {
  triangleCount: number
  bucketCount: number
  maximumSlope: number
  overlapSampleCount: number
  queriedSampleCount: number
}

export interface UnifiedTerrainSurfaceSampler {
  sample(x: number, z: number): UnifiedTerrainSurfaceSample | null
  readonly stats: UnifiedTerrainSurfaceStats
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number }
}

interface IndexedGeometry {
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
  index: THREE.BufferAttribute | null
}

const SURFACE_BUCKET_SIZE = 32

/**
 * Exact rendered-triangle sampler. Buckets store actual submitted triangles;
 * no analytic road height is consulted when answering a query.
 */
export function createUnifiedTerrainSurfaceSampler(
  geometries: ReadonlyArray<THREE.BufferGeometry>,
  options: {
    worldOffset?: { x: number; y: number; z: number } | null
    roadbed?: DemRoadbedTarget | null
    flattenTargets?: ReadonlyArray<DemTerrainFlatteningTarget>
  } = {},
): UnifiedTerrainSurfaceSampler {
  const offsetX = options.worldOffset?.x ?? 0
  const offsetY = options.worldOffset?.y ?? 0
  const offsetZ = options.worldOffset?.z ?? 0
  const sources: IndexedGeometry[] = []
  let triangleCount = 0
  let minX = Number.POSITIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  for (const geometry of geometries) {
    const position = geometry.getAttribute('position')
    if (!position) continue
    const index = geometry.getIndex()
    const count = index ? Math.floor(index.count / 3) : Math.floor(position.count / 3)
    if (!count) continue
    sources.push({ position, index })
    triangleCount += count
    const box = geometry.boundingBox ?? (geometry.computeBoundingBox(), geometry.boundingBox!)
    minX = Math.min(minX, box.min.x + offsetX)
    minZ = Math.min(minZ, box.min.z + offsetZ)
    maxX = Math.max(maxX, box.max.x + offsetX)
    maxZ = Math.max(maxZ, box.max.z + offsetZ)
  }
  if (!triangleCount) {
    minX = minZ = maxX = maxZ = 0
  }
  const triangles = new Float64Array(triangleCount * 9)
  const buckets = new Map<number, number[]>()
  const bucketColumns = Math.max(1, Math.ceil((maxX - minX) / SURFACE_BUCKET_SIZE) + 1)
  const keyAt = (bucketX: number, bucketZ: number): number => bucketX + bucketZ * bucketColumns
  let cursor = 0
  let maximumSlope = 0
  for (const source of sources) {
    const count = source.index
      ? Math.floor(source.index.count / 3)
      : Math.floor(source.position.count / 3)
    for (let triangle = 0; triangle < count; triangle += 1) {
      const ia = source.index ? source.index.getX(triangle * 3) : triangle * 3
      const ib = source.index ? source.index.getX(triangle * 3 + 1) : triangle * 3 + 1
      const ic = source.index ? source.index.getX(triangle * 3 + 2) : triangle * 3 + 2
      const base = cursor * 9
      const ax = source.position.getX(ia) + offsetX
      const ay = source.position.getY(ia) + offsetY
      const az = source.position.getZ(ia) + offsetZ
      const bx = source.position.getX(ib) + offsetX
      const by = source.position.getY(ib) + offsetY
      const bz = source.position.getZ(ib) + offsetZ
      const cx = source.position.getX(ic) + offsetX
      const cy = source.position.getY(ic) + offsetY
      const cz = source.position.getZ(ic) + offsetZ
      triangles[base] = ax
      triangles[base + 1] = ay
      triangles[base + 2] = az
      triangles[base + 3] = bx
      triangles[base + 4] = by
      triangles[base + 5] = bz
      triangles[base + 6] = cx
      triangles[base + 7] = cy
      triangles[base + 8] = cz
      const ux = bx - ax
      const uy = by - ay
      const uz = bz - az
      const vx = cx - ax
      const vy = cy - ay
      const vz = cz - az
      const nx = uy * vz - uz * vy
      const ny = uz * vx - ux * vz
      const nz = ux * vy - uy * vx
      const length = Math.hypot(nx, ny, nz)
      if (length > 1e-12) {
        maximumSlope = Math.max(maximumSlope, Math.hypot(nx, nz) / Math.max(1e-12, Math.abs(ny)))
      }
      const bx0 = Math.floor((Math.min(ax, bx, cx) - minX) / SURFACE_BUCKET_SIZE)
      const bx1 = Math.floor((Math.max(ax, bx, cx) - minX) / SURFACE_BUCKET_SIZE)
      const bz0 = Math.floor((Math.min(az, bz, cz) - minZ) / SURFACE_BUCKET_SIZE)
      const bz1 = Math.floor((Math.max(az, bz, cz) - minZ) / SURFACE_BUCKET_SIZE)
      for (let bucketZ = bz0; bucketZ <= bz1; bucketZ += 1) {
        for (let bucketX = bx0; bucketX <= bx1; bucketX += 1) {
          const key = keyAt(bucketX, bucketZ)
          const list = buckets.get(key)
          if (list) list.push(cursor)
          else buckets.set(key, [cursor])
        }
      }
      cursor += 1
    }
  }
  const stats: UnifiedTerrainSurfaceStats = {
    triangleCount,
    bucketCount: buckets.size,
    maximumSlope,
    overlapSampleCount: 0,
    queriedSampleCount: 0,
  }
  return {
    bounds: { minX, minZ, maxX, maxZ },
    stats,
    sample(x: number, z: number): UnifiedTerrainSurfaceSample | null {
      if (
        !Number.isFinite(x) || !Number.isFinite(z)
        || x < minX || x > maxX || z < minZ || z > maxZ
      ) {
        return null
      }
      stats.queriedSampleCount += 1
      const bucketX = Math.floor((x - minX) / SURFACE_BUCKET_SIZE)
      const bucketZ = Math.floor((z - minZ) / SURFACE_BUCKET_SIZE)
      const list = buckets.get(keyAt(bucketX, bucketZ))
      if (!list?.length) return null
      let bestHeight = Number.NEGATIVE_INFINITY
      let bestNormal: THREE.Vector3 | null = null
      let coincidentInteriorHit = false
      const epsilon = 1e-7
      for (const triangle of list) {
        const base = triangle * 9
        const ax = triangles[base]!
        const ay = triangles[base + 1]!
        const az = triangles[base + 2]!
        const bx = triangles[base + 3]!
        const by = triangles[base + 4]!
        const bz = triangles[base + 5]!
        const cx = triangles[base + 6]!
        const cy = triangles[base + 7]!
        const cz = triangles[base + 8]!
        const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
        if (Math.abs(denominator) <= 1e-12) continue
        const wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / denominator
        const wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / denominator
        const wc = 1 - wa - wb
        if (wa < -epsilon || wb < -epsilon || wc < -epsilon) continue
        const height = wa * ay + wb * by + wc * cy
        const strictInterior = wa > 1e-4 && wb > 1e-4 && wc > 1e-4
        if (height > bestHeight) {
          coincidentInteriorHit = false
          bestHeight = height
          const ux = bx - ax
          const uy = by - ay
          const uz = bz - az
          const vx = cx - ax
          const vy = cy - ay
          const vz = cz - az
          const nx = uy * vz - uz * vy
          const ny = uz * vx - ux * vz
          const nz = ux * vy - uy * vx
          const sign = ny < 0 ? -1 : 1
          const length = Math.hypot(nx, ny, nz) || 1
          bestNormal = new THREE.Vector3(
            sign * nx / length,
            sign * ny / length,
            sign * nz / length,
          )
        } else if (
          strictInterior
          && Math.abs(height - bestHeight) <= 0.01
        ) {
          // Coincident visible triangles are a defect. Buried construction
          // surfaces more than 1cm below the winning triangle are intentional.
          coincidentInteriorHit = true
        }
      }
      if (!bestNormal) return null
      if (coincidentInteriorHit) stats.overlapSampleCount += 1
      let owner: UnifiedTerrainSurfaceOwner = 'terrain'
      const flattenTarget = selectDemTerrainFlatteningTargetAt(
        options.flattenTargets ?? [],
        x,
        z,
      )
      if (
        flattenTarget?.snapshot.ownerType === 'Floor'
        && flattenTarget.contains(x, z)
      ) {
        owner = 'flattened-terrain'
      } else if (options.roadbed) {
        owner = options.roadbed.surfaceKindAt(x, z)
      } else if (flattenTarget) {
        owner = 'flattened-terrain'
      }
      return { height: bestHeight, normal: bestNormal, owner, x, z }
    },
  }
}
