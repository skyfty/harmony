import * as THREE from 'three'
import type { RoadBandRow } from './roadBandRows'
import type { RoadProximityIndex } from './roadProximity'
import { smoothstep } from './noise'

export interface DemRoadbedTargetOptions {
  roadField: RoadProximityIndex
  rawHeightAt(x: number, z: number): number | null
  halfWidth: number
  shoulderWidth: number
  demCellSize: number
  sideWidth?: number
  coverageWidth?: number
  roadDrop?: number
  /** Vertical offset of the rendered road band above the road design surface. */
  roadSurfaceLift?: number
  coarseClearance?: number
  /** Maximum outer cut/fill slope as rise over run (2/3 = 1V:1.5H). */
  maxSideSlope?: number
}

/**
 * DEM cut/fill design surface. The carriageway and shoulder share one
 * centerline height per row; the outer slope returns to the raw DEM surface.
 */
export interface DemRoadbedTarget {
  readonly halfWidth: number
  readonly shoulderWidth: number
  readonly sideWidth: number
  readonly innerHalfWidth: number
  readonly outerHalfWidth: number
  readonly meshHalfWidth: number
  readonly influenceHalfWidth: number
  readonly coarseClearance: number
  readonly roadSurfaceLift: number
  distanceAt(x: number, z: number): number
  roadProximityAt(x: number, z: number): number
  heightAt(x: number, z: number): number
  /**
   * Integrated terrain profile at a flattened base-terrain height. The road
   * carriageway resolves to the visible road-band elevation; outside the
   * outer cut/fill toe this returns terrainY unchanged.
   */
  terrainHeightAboveSurfaceAt(x: number, z: number, terrainY: number): number
  surfaceKindAt(x: number, z: number): 'road' | 'shoulder' | 'cut-fill-slope' | 'terrain'
  intersectsBounds(minX: number, minZ: number, maxX: number, maxZ: number): boolean
  /** Height of the visible surface used by characters and vehicle wheels. */
  walkableHeightAt(x: number, z: number): number
  coarseHeightAt(x: number, z: number): number
  rawHeightAt(x: number, z: number): number
  rawNormalAt(x: number, z: number): { x: number; y: number; z: number }
}

export function createDemRoadbedTarget(options: DemRoadbedTargetOptions): DemRoadbedTarget {
  const halfWidth = Math.max(0.5, options.halfWidth)
  const shoulderWidth = Math.max(0, options.shoulderWidth)
  const innerHalfWidth = halfWidth + shoulderWidth
  const sideWidth = Math.max(1, options.sideWidth ?? Math.max(30, options.demCellSize * 1.5))
  const coverageWidth = Math.max(0, options.coverageWidth ?? options.demCellSize * 0.5)
  const outerHalfWidth = innerHalfWidth + sideWidth
  const meshHalfWidth = outerHalfWidth + coverageWidth
  const roadDrop = Math.max(0, options.roadDrop ?? 0.05)
  const roadSurfaceLift = Math.max(0, options.roadSurfaceLift ?? 0)
  const coarseClearance = Math.max(0, options.coarseClearance ?? 0.1)
  const maxSideSlope = Math.max(
    0.1,
    Number.isFinite(options.maxSideSlope) ? options.maxSideSlope! : 2 / 3,
  )
  const rawAt = (x: number, z: number): number => options.rawHeightAt(x, z) ?? 0

  const heightAt = (x: number, z: number): number => {
    const terrainY = rawAt(x, z)
    const distance = options.roadField.distanceAt(x, z)
    const designY = options.roadField.heightAt(x, z)
    if (designY == null || distance > meshHalfWidth) {
      return terrainY
    }
    if (distance <= innerHalfWidth) {
      return designY - roadDrop
    }
    if (distance >= outerHalfWidth) {
      return terrainY
    }
    const t = smoothstep(innerHalfWidth, outerHalfWidth, distance)
    return (designY - roadDrop) + (terrainY - (designY - roadDrop)) * t
  }

  const terrainHeightAboveSurfaceAt = (
    x: number,
    z: number,
    terrainY: number,
  ): number => {
    const sampled = options.roadField.sampleAt?.(x, z)
    const distance = sampled?.distance ?? options.roadField.distanceAt(x, z)
    const designY = sampled ? sampled.height : options.roadField.heightAt(x, z)
    if (designY == null || distance >= outerHalfWidth) {
      return terrainY
    }
    if (distance <= halfWidth) {
      // Keep the integrated ground just below the separately materialized
      // road band. The final surface index selects the higher road triangles.
      return designY + roadSurfaceLift - roadDrop
    }
    const shoulderY = designY - roadDrop
    if (distance <= innerHalfWidth) {
      return shoulderY
    }
    const t = smoothstep(innerHalfWidth, outerHalfWidth, distance)
    const blended = shoulderY + (terrainY - shoulderY) * t
    const maximumRise = Math.max(0, distance - innerHalfWidth) * maxSideSlope
    return terrainY >= shoulderY
      ? Math.min(blended, shoulderY + maximumRise)
      : Math.max(blended, shoulderY - maximumRise)
  }

  const walkableHeightAt = (x: number, z: number): number => {
    const distance = options.roadField.distanceAt(x, z)
    if (distance <= halfWidth) {
      const designY = options.roadField.heightAt(x, z)
      if (designY != null) {
        return designY + roadSurfaceLift
      }
    }
    return distance <= meshHalfWidth ? heightAt(x, z) : rawAt(x, z)
  }

  return {
    halfWidth,
    shoulderWidth,
    sideWidth,
    innerHalfWidth,
    outerHalfWidth,
    meshHalfWidth,
    influenceHalfWidth: meshHalfWidth,
    coarseClearance,
    roadSurfaceLift,
    distanceAt: (x, z) => options.roadField.distanceAt(x, z),
    roadProximityAt: (x, z) => options.roadField.distanceAt(x, z) - halfWidth,
    heightAt,
    terrainHeightAboveSurfaceAt,
    surfaceKindAt(x: number, z: number): 'road' | 'shoulder' | 'cut-fill-slope' | 'terrain' {
      const distance = options.roadField.distanceAt(x, z)
      if (distance <= halfWidth) return 'road'
      if (distance <= innerHalfWidth) return 'shoulder'
      if (distance < outerHalfWidth) return 'cut-fill-slope'
      return 'terrain'
    },
    intersectsBounds(minX: number, minZ: number, maxX: number, maxZ: number): boolean {
      return options.roadField.intersectsBounds
        ? options.roadField.intersectsBounds(minX, minZ, maxX, maxZ, outerHalfWidth)
        : true
    },
    walkableHeightAt,
    coarseHeightAt(x: number, z: number): number {
      const distance = options.roadField.distanceAt(x, z)
      const target = heightAt(x, z)
      if (distance >= meshHalfWidth) {
        return rawAt(x, z)
      }
      const fade = 1 - smoothstep(outerHalfWidth, meshHalfWidth, distance)
      return target - coarseClearance * fade
    },
    rawHeightAt: rawAt,
    rawNormalAt(x: number, z: number): { x: number; y: number; z: number } {
      const step = Math.max(0.75, options.demCellSize * 0.05)
      const dx = (rawAt(x + step, z) - rawAt(x - step, z)) / (2 * step)
      const dz = (rawAt(x, z + step) - rawAt(x, z - step)) / (2 * step)
      const inverseLength = 1 / Math.hypot(dx, 1, dz)
      return { x: -dx * inverseLength, y: inverseLength, z: -dz * inverseLength }
    },
  }
}

export interface DemRoadbedGeometryOptions {
  rows: ReadonlyArray<RoadBandRow>
  halfWidth: number
  shoulderWidth: number
  /** Horizontal width of the cut/fill slope on each side. */
  sideWidth: number
  /** Extra ring outside the slope so the mesh tucks under the coarse terrain. */
  coverageWidth: number
  /** Roadbed height relative to the design road height (negative = below road). */
  roadDrop: number
  /** Outer coverage ring drop below the raw terrain, hides the seam. */
  edgeDrop: number
  lateralStep: number
  rawHeightAt: (x: number, z: number) => number | null
  hostInverse: THREE.Matrix4
}

export interface DemRoadbedGeometryResult {
  geometry: THREE.BufferGeometry
  innerHalfWidth: number
  outerHalfWidth: number
  meshHalfWidth: number
  vertexCount: number
  triangleCount: number
}

export interface DemRoadbedTargetGeometryResult extends DemRoadbedGeometryResult {
  maxCutFill: number
  /** Largest positive gap between the coverage ring's outer surface and the visible coarse DEM. */
  maxOuterGap: number
  /** Kept for callers that report whether the roadbed protrudes above raw terrain. */
  outerError: number
  lateralStep: number
  rowSpacing: number
  maxVerticalError: number
  /** Number of rounded roadbed caps emitted for open road ends. */
  endCapCount: number
  endCapVertexCount: number
  endCapTriangleCount: number
  /** Maximum height mismatch between an end cap and the adjacent ribbon edge. */
  maxEndCapSeamGap: number
}

export interface DemRoadbedTargetGeometryOptions {
  lateralStep?: number
  rowSpacing?: number
  lift?: number
  /** Extend the apron inward under the asphalt to seal the edge seam. */
  asphaltOverlap?: number
  /** Exact visible coarse DEM surface height in world space. */
  coarseSurfaceHeightAt?: ((x: number, z: number) => number | null) | null
  /** Minimum distance below the coarse DEM at the coverage ring's outer edge. */
  burialDepth?: number
  /** Extra downward wall at the outer edge to hide the mesh from below. */
  edgeSkirtDepth?: number
  /** Maximum vertical interpolation error allowed while reducing roadbed detail. */
  maxVerticalError?: number
  /** Emit a rounded cut/fill cap at each open road end. */
  capEnds?: boolean
  hostInverse: THREE.Matrix4
}

/**
 * High-resolution DEM roadbed side ribbons. The asphalt width is intentionally
 * left open: the road band owns that surface, so a cut/fill apron can never be
 * rendered above the asphalt. Beyond the cut/fill toe, the coverage ring dives
 * below the visible coarse DEM and ends in a short skirt. This prevents the DEM
 * cell interpolation from exposing a vertical cliff at the apron boundary.
 * The extra attributes keep the gravel/rock palette continuous with the
 * adjacent coarse terrain.
 */
export function createDemRoadbedTargetGeometry(
  rows: ReadonlyArray<RoadBandRow>,
  target: DemRoadbedTarget,
  options: DemRoadbedTargetGeometryOptions,
): DemRoadbedTargetGeometryResult | null {
  if (rows.length < 2) {
    return null
  }
  const requestedLateralStep = Math.max(1, options.lateralStep ?? 3)
  const lift = options.lift ?? 0.01
  const burialDepth = Math.max(0, options.burialDepth ?? 0.3)
  const edgeSkirtDepth = Math.max(0, options.edgeSkirtDepth ?? 0.5)
  const baseRowSpacing = Math.max(0.1, Math.hypot(
    rows[1]!.x - rows[0]!.x,
    rows[1]!.z - rows[0]!.z,
  ))
  const halfWidth = target.meshHalfWidth
  const asphaltOverlap = Math.max(0, options.asphaltOverlap ?? 0.5)
  const asphaltHalfWidth = Math.max(
    0,
    Math.min(halfWidth, target.halfWidth - asphaltOverlap),
  )
  const sideSpan = Math.max(0.001, halfWidth - asphaltHalfWidth)
  let rowStride = options.rowSpacing
    ? Math.max(1, Math.round(options.rowSpacing / baseRowSpacing))
    : 1
  let lateralStep = requestedLateralStep
  let resolvedMaxVerticalError = 0
  const maxVerticalError = Math.max(0, options.maxVerticalError ?? 0)
  if (maxVerticalError > 0 && rows.length > 2) {
    const heightAt = (row: RoadBandRow, lateral: number): number => {
      const normalX = -Math.sin(row.heading)
      const normalZ = Math.cos(row.heading)
      const x = row.x + normalX * lateral
      const z = row.z + normalZ * lateral
      const rawY = target.rawHeightAt(x, z)
      const distance = Math.abs(lateral)
      const coarseY = options.coarseSurfaceHeightAt?.(x, z) ?? rawY
      let surfaceY = target.heightAt(x, z)
      if (distance > target.outerHalfWidth) {
        const buriedY = Math.min(rawY, coarseY - burialDepth)
        const trough = smoothstep(target.outerHalfWidth, halfWidth, distance)
        surfaceY = rawY + (buriedY - rawY) * trough
      }
      return surfaceY + lift
    }
    const lateralCandidates = [requestedLateralStep, 4, 5, 6, 8, 10, 12]
      .filter((value, index, all) => value >= requestedLateralStep
        && value <= Math.max(requestedLateralStep, sideSpan)
        && all.indexOf(value) === index)
    let selectedLateralStep = requestedLateralStep
    let selectedLateralError = 0
    for (const candidateStep of lateralCandidates) {
      let maxError = 0
      const rowStep = Math.max(1, Math.floor(rows.length / 256))
      for (let rowIndex = 0; rowIndex < rows.length; rowIndex += rowStep) {
        const row = rows[rowIndex]!
        for (const side of [-1, 1]) {
          let distance = asphaltHalfWidth
          while (distance < halfWidth - 1e-6) {
            const nextDistance = Math.min(halfWidth, distance + candidateStep)
            const middle = (distance + nextDistance) * 0.5
            const startY = heightAt(row, side * distance)
            const endY = heightAt(row, side * nextDistance)
            const middleY = heightAt(row, side * middle)
            maxError = Math.max(maxError, Math.abs(middleY - (startY + endY) * 0.5))
            distance = nextDistance
          }
        }
      }
      if (maxError > maxVerticalError) {
        break
      }
      selectedLateralStep = candidateStep
      selectedLateralError = maxError
    }
    lateralStep = selectedLateralStep

    const maxRowSpacing = Math.max(baseRowSpacing, baseRowSpacing * 6)
    const rowCandidates = [baseRowSpacing, baseRowSpacing * 2, baseRowSpacing * 3, baseRowSpacing * 4, maxRowSpacing]
    let selectedRowStride = 1
    let selectedRowError = 0
    for (const candidateSpacing of rowCandidates) {
      const candidateStride = Math.max(1, Math.round(candidateSpacing / baseRowSpacing))
      let maxError = 0
      for (let rowIndex = 0; rowIndex + candidateStride < rows.length; rowIndex += candidateStride) {
        const start = rows[rowIndex]!
        const end = rows[rowIndex + candidateStride]!
        for (let lateral = -halfWidth; lateral <= halfWidth + 1e-6; lateral += requestedLateralStep) {
          const startNormalX = -Math.sin(start.heading)
          const startNormalZ = Math.cos(start.heading)
          const endNormalX = -Math.sin(end.heading)
          const endNormalZ = Math.cos(end.heading)
          const middleX = (
            start.x + startNormalX * lateral
            + end.x + endNormalX * lateral
          ) * 0.5
          const middleZ = (
            start.z + startNormalZ * lateral
            + end.z + endNormalZ * lateral
          ) * 0.5
          const middleRow: RoadBandRow = {
            ...start,
            x: middleX,
            z: middleZ,
            heading: start.heading + Math.atan2(
              Math.sin(end.heading - start.heading),
              Math.cos(end.heading - start.heading),
            ) * 0.5,
          }
          const startY = heightAt(start, lateral)
          const endY = heightAt(end, lateral)
          const middleY = heightAt(middleRow, lateral)
          maxError = Math.max(maxError, Math.abs(middleY - (startY + endY) * 0.5))
        }
      }
      if (maxError > maxVerticalError) {
        break
      }
      selectedRowStride = candidateStride
      selectedRowError = maxError
    }
    rowStride = selectedRowStride
    resolvedMaxVerticalError = Math.max(selectedLateralError, selectedRowError)
  }
  const selectedRows: RoadBandRow[] = []
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += rowStride) {
    selectedRows.push(rows[rowIndex]!)
  }
  if (selectedRows[selectedRows.length - 1] !== rows[rows.length - 1]) {
    selectedRows.push(rows[rows.length - 1]!)
  }
  const surfaceColumns = Math.max(2, Math.ceil(sideSpan / lateralStep) + 1)
  const columns = surfaceColumns + (edgeSkirtDepth > 0 ? 1 : 0)
  const endCapCount = options.capEnds === true ? 2 : 0
  const endCapRadius = endCapCount > 0 ? target.meshHalfWidth : 0
  const requestedAngularSegments = Math.ceil(
    (Math.PI * endCapRadius)
      / Math.max(1.5, requestedLateralStep * 0.5),
  )
  const endCapAngularSegments = endCapCount > 0
    ? Math.max(
        24,
        Math.min(64, Math.ceil(requestedAngularSegments / 2) * 2),
      )
    : 0
  const endCapColumns = endCapAngularSegments + 1
  const endCapRadialStep = Math.min(requestedLateralStep, 2)
  const endCapRingRadii: number[] = []
  if (endCapCount > 0) {
    for (
      let radius = endCapRadialStep;
      radius < endCapRadius - 1e-6;
      radius += endCapRadialStep
    ) {
      endCapRingRadii.push(radius)
    }
    endCapRingRadii.push(
      asphaltHalfWidth,
      target.halfWidth,
      target.innerHalfWidth,
      target.outerHalfWidth,
      endCapRadius,
    )
    endCapRingRadii.sort((a, b) => a - b)
    for (let index = endCapRingRadii.length - 1; index > 0; index -= 1) {
      if (Math.abs(endCapRingRadii[index]! - endCapRingRadii[index - 1]!) < 1e-6) {
        endCapRingRadii.splice(index, 1)
      }
    }
  }
  const endCapSurfaceVertexCount = endCapCount > 0
    ? 1 + endCapRingRadii.length * endCapColumns
    : 0
  const endCapSkirtVertexCount = endCapCount > 0 && edgeSkirtDepth > 0
    ? endCapColumns
    : 0
  const endCapVertexCountPerEnd = endCapSurfaceVertexCount + endCapSkirtVertexCount
  const endCapTriangleCountPerEnd = endCapCount > 0
    ? endCapAngularSegments
      + Math.max(0, endCapRingRadii.length - 1) * endCapAngularSegments * 2
      + (endCapSkirtVertexCount > 0 ? endCapAngularSegments * 2 : 0)
    : 0
  const stripCount = 2
  const verticesPerStrip = selectedRows.length * columns
  const ribbonVertexCount = verticesPerStrip * stripCount
  const vertexCount = ribbonVertexCount + endCapCount * endCapVertexCountPerEnd
  const triangleCount = (selectedRows.length - 1) * (columns - 1) * 2 * stripCount
    + endCapCount * endCapTriangleCountPerEnd
  const positions = new Float32Array(vertexCount * 3)
  const normals = new Float32Array(vertexCount * 3)
  const baseHeights = new Float32Array(vertexCount)
  const baseNormals = new Float32Array(vertexCount * 3)
  const indices = new Uint32Array(triangleCount * 3)
  const point = new THREE.Vector3()
  let maxCutFill = 0
  let maxOuterGap = 0
  let outerError = 0
  let maxEndCapSeamGap = 0

  const crossSpacing = sideSpan / (surfaceColumns - 1)
  const rowSpan = Math.max(0.5, Math.hypot(
    selectedRows[1]!.x - selectedRows[0]!.x,
    selectedRows[1]!.z - selectedRows[0]!.z,
  ))
  let cursor = 0

  const ribbonSurfaceHeightAt = (
    x: number,
    z: number,
    distance: number,
  ): number => {
    const surfaceY = target.heightAt(x, z)
    if (distance <= target.outerHalfWidth) {
      return surfaceY
    }
    const rawY = target.rawHeightAt(x, z)
    const coarseY = options.coarseSurfaceHeightAt?.(x, z) ?? rawY
    const buriedY = Math.min(rawY, coarseY - burialDepth)
    const trough = smoothstep(target.outerHalfWidth, halfWidth, distance)
    return rawY + (buriedY - rawY) * trough
  }

  /**
   * Height of the already-triangulated side ribbon at its terminal cross
   * section. The cap boundary uses this piecewise-linear profile so its extra
   * radial vertices lie exactly on the ribbon edge instead of opening a
   * T-junction when the two subdivisions differ.
   */
  const terminalRibbonHeightAt = (
    endpoint: RoadBandRow,
    side: -1 | 1,
    distance: number,
  ): number => {
    const resolvedDistance = Math.max(
      asphaltHalfWidth,
      Math.min(halfWidth, distance),
    )
    const scaledColumn = Math.max(
      0,
      Math.min(
        surfaceColumns - 1,
        (resolvedDistance - asphaltHalfWidth) / crossSpacing,
      ),
    )
    const lowerColumn = Math.max(
      0,
      Math.min(surfaceColumns - 2, Math.floor(scaledColumn)),
    )
    const upperColumn = Math.min(surfaceColumns - 1, lowerColumn + 1)
    const fraction = scaledColumn - lowerColumn
    const normalX = -Math.sin(endpoint.heading)
    const normalZ = Math.cos(endpoint.heading)
    const lowerDistance = asphaltHalfWidth + lowerColumn * crossSpacing
    const upperDistance = asphaltHalfWidth + upperColumn * crossSpacing
    const lowerX = endpoint.x + normalX * side * lowerDistance
    const lowerZ = endpoint.z + normalZ * side * lowerDistance
    const upperX = endpoint.x + normalX * side * upperDistance
    const upperZ = endpoint.z + normalZ * side * upperDistance
    const lowerY = ribbonSurfaceHeightAt(
      lowerX,
      lowerZ,
      lowerDistance,
    )
    const upperY = ribbonSurfaceHeightAt(
      upperX,
      upperZ,
      upperDistance,
    )
    return lowerY + (upperY - lowerY) * fraction
  }

  for (let strip = 0; strip < stripCount; strip += 1) {
    const side = strip === 0 ? -1 : 1
    const vertexBase = strip * verticesPerStrip

    for (let rowIndex = 0; rowIndex < selectedRows.length; rowIndex += 1) {
      const row = selectedRows[rowIndex]!
      const normalX = -Math.sin(row.heading)
      const normalZ = Math.cos(row.heading)
      for (let column = 0; column < columns; column += 1) {
        const isSkirt = column >= surfaceColumns
        const t = isSkirt ? 1 : column / (surfaceColumns - 1)
        const lateral = side * (asphaltHalfWidth + t * sideSpan)
        const x = row.x + normalX * lateral
        const z = row.z + normalZ * lateral
        const index = vertexBase + rowIndex * columns + column
        const rawY = target.rawHeightAt(x, z)
        const distance = Math.abs(lateral)
        const coarseY = options.coarseSurfaceHeightAt?.(x, z) ?? rawY
        const surfaceY = ribbonSurfaceHeightAt(x, z, distance)
        const y = isSkirt ? surfaceY - edgeSkirtDepth : surfaceY
        if (!isSkirt) {
          maxCutFill = Math.max(maxCutFill, Math.abs(surfaceY - rawY))
        }
        baseHeights[index] = rawY
        if (column === surfaceColumns - 1) {
          maxOuterGap = Math.max(maxOuterGap, surfaceY - coarseY)
          // Preserve the old diagnostic meaning: never protrude above raw.
          outerError = Math.max(outerError, surfaceY - rawY)
        }
        const baseNormal = target.rawNormalAt(x, z)
        baseNormals[index * 3] = baseNormal.x
        baseNormals[index * 3 + 1] = baseNormal.y
        baseNormals[index * 3 + 2] = baseNormal.z
        point.set(x, y + lift, z).applyMatrix4(options.hostInverse)
        positions[index * 3] = point.x
        positions[index * 3 + 1] = point.y
        positions[index * 3 + 2] = point.z
      }
    }

    for (let rowIndex = 0; rowIndex < selectedRows.length; rowIndex += 1) {
      for (let column = 0; column < surfaceColumns; column += 1) {
        const index = vertexBase + rowIndex * columns + column
        const leftIndex = vertexBase + rowIndex * columns + Math.max(0, column - 1)
        const rightIndex = vertexBase + rowIndex * columns + Math.min(surfaceColumns - 1, column + 1)
        const upIndex = vertexBase + Math.max(0, rowIndex - 1) * columns + column
        const downIndex = vertexBase + Math.min(selectedRows.length - 1, rowIndex + 1) * columns + column
        const dx = (positions[rightIndex * 3 + 1]! - positions[leftIndex * 3 + 1]!)
          / Math.max(1e-4, crossSpacing * 2)
        const dz = (positions[downIndex * 3 + 1]! - positions[upIndex * 3 + 1]!)
          / Math.max(1e-4, rowSpan * 2)
        const inverseLength = 1 / Math.hypot(dx, 1, dz)
        normals[index * 3] = -dx * inverseLength
        normals[index * 3 + 1] = inverseLength
        normals[index * 3 + 2] = -dz * inverseLength
      }
    }
    if (surfaceColumns < columns) {
      for (let rowIndex = 0; rowIndex < selectedRows.length; rowIndex += 1) {
        const row = selectedRows[rowIndex]!
        const index = vertexBase + rowIndex * columns + surfaceColumns
        normals[index * 3] = side * -Math.sin(row.heading)
        normals[index * 3 + 1] = 0
        normals[index * 3 + 2] = side * Math.cos(row.heading)
      }
    }

    for (let rowIndex = 0; rowIndex < selectedRows.length - 1; rowIndex += 1) {
      for (let column = 0; column < columns - 1; column += 1) {
        const a = vertexBase + rowIndex * columns + column
        const b = a + 1
        const c = a + columns
        const d = c + 1
        if (side < 0) {
          indices[cursor++] = a
          indices[cursor++] = c
          indices[cursor++] = d
          indices[cursor++] = a
          indices[cursor++] = d
          indices[cursor++] = b
        } else {
          indices[cursor++] = a
          indices[cursor++] = d
          indices[cursor++] = c
          indices[cursor++] = a
          indices[cursor++] = b
          indices[cursor++] = d
        }
      }
    }
  }

  if (endCapCount > 0) {
    const capNormalStep = Math.max(0.1, endCapRadialStep * 0.5)
    const leftSample = new THREE.Vector3()
    const rightSample = new THREE.Vector3()
    const backSample = new THREE.Vector3()
    const frontSample = new THREE.Vector3()
    const tangentSample = new THREE.Vector3()
    const acrossSample = new THREE.Vector3()
    const capNormal = new THREE.Vector3()

    const endCapSurfaceHeightAt = (
      x: number,
      z: number,
      endpointX: number,
      endpointZ: number,
    ): number => ribbonSurfaceHeightAt(
      x,
      z,
      Math.hypot(x - endpointX, z - endpointZ),
    ) + lift

    const sampleCapLocalPoint = (
      x: number,
      z: number,
      endpointX: number,
      endpointZ: number,
    ): THREE.Vector3 => new THREE.Vector3(
      x,
      endCapSurfaceHeightAt(x, z, endpointX, endpointZ),
      z,
    ).applyMatrix4(options.hostInverse)

    const sampleCapNormal = (
      x: number,
      z: number,
      endpointX: number,
      endpointZ: number,
    ): THREE.Vector3 => {
      leftSample.copy(sampleCapLocalPoint(
        x - capNormalStep,
        z,
        endpointX,
        endpointZ,
      ))
      rightSample.copy(sampleCapLocalPoint(
        x + capNormalStep,
        z,
        endpointX,
        endpointZ,
      ))
      backSample.copy(sampleCapLocalPoint(
        x,
        z - capNormalStep,
        endpointX,
        endpointZ,
      ))
      frontSample.copy(sampleCapLocalPoint(
        x,
        z + capNormalStep,
        endpointX,
        endpointZ,
      ))
      tangentSample.subVectors(rightSample, leftSample)
      acrossSample.subVectors(frontSample, backSample)
      capNormal.crossVectors(tangentSample, acrossSample)
      if (!Number.isFinite(capNormal.x) || capNormal.lengthSq() <= 1e-12) {
        return new THREE.Vector3(0, 1, 0)
      }
      capNormal.normalize()
      if (capNormal.y < 0) {
        capNormal.negate()
      }
      return capNormal.clone()
    }

    const writeCapVertex = (
      index: number,
      x: number,
      surfaceY: number,
      z: number,
      normal: THREE.Vector3,
    ): void => {
      const rawY = target.rawHeightAt(x, z)
      const baseNormal = target.rawNormalAt(x, z)
      baseHeights[index] = rawY
      baseNormals[index * 3] = baseNormal.x
      baseNormals[index * 3 + 1] = baseNormal.y
      baseNormals[index * 3 + 2] = baseNormal.z
      normals[index * 3] = normal.x
      normals[index * 3 + 1] = normal.y
      normals[index * 3 + 2] = normal.z
      point.set(x, surfaceY, z).applyMatrix4(options.hostInverse)
      positions[index * 3] = point.x
      positions[index * 3 + 1] = point.y
      positions[index * 3 + 2] = point.z
    }

    for (let endIndex = 0; endIndex < endCapCount; endIndex += 1) {
      const startsAtFirstRow = endIndex === 0
      const endpoint = startsAtFirstRow
        ? selectedRows[0]!
        : selectedRows[selectedRows.length - 1]!
      const headingX = Math.cos(endpoint.heading)
      const headingZ = Math.sin(endpoint.heading)
      const outwardX = startsAtFirstRow ? -headingX : headingX
      const outwardZ = startsAtFirstRow ? -headingZ : headingZ
      const normalX = -Math.sin(endpoint.heading)
      const normalZ = Math.cos(endpoint.heading)
      const capBase = ribbonVertexCount + endIndex * endCapVertexCountPerEnd
      const centerIndex = capBase
      const ringBase = centerIndex + 1
      const skirtBase = ringBase + endCapRingRadii.length * endCapColumns

      const centerY = endCapSurfaceHeightAt(
        endpoint.x,
        endpoint.z,
        endpoint.x,
        endpoint.z,
      )
      writeCapVertex(
        centerIndex,
        endpoint.x,
        centerY,
        endpoint.z,
        sampleCapNormal(endpoint.x, endpoint.z, endpoint.x, endpoint.z),
      )

      for (let ringIndex = 0; ringIndex < endCapRingRadii.length; ringIndex += 1) {
        const radius = endCapRingRadii[ringIndex]!
        for (let angleIndex = 0; angleIndex < endCapColumns; angleIndex += 1) {
          const angle = (angleIndex / endCapAngularSegments) * Math.PI
          const lateralOffset = Math.cos(angle) * radius
          const outwardOffset = Math.sin(angle) * radius
          const x = endpoint.x
            + normalX * lateralOffset
            + outwardX * outwardOffset
          const z = endpoint.z
            + normalZ * lateralOffset
            + outwardZ * outwardOffset
          const index = ringBase + ringIndex * endCapColumns + angleIndex
          const isTerminalSeam = (
            radius >= asphaltHalfWidth - 1e-6
            && (angleIndex === 0 || angleIndex === endCapColumns - 1)
          )
          const surfaceY = isTerminalSeam
            ? terminalRibbonHeightAt(
                endpoint,
                angleIndex === 0 ? 1 : -1,
                radius,
              ) + lift
            : endCapSurfaceHeightAt(
                x,
                z,
                endpoint.x,
                endpoint.z,
              )
          writeCapVertex(
            index,
            x,
            surfaceY,
            z,
            sampleCapNormal(x, z, endpoint.x, endpoint.z),
          )
          const rawY = target.rawHeightAt(x, z)
          maxCutFill = Math.max(maxCutFill, Math.abs(surfaceY - lift - rawY))
          if (isTerminalSeam) {
            maxEndCapSeamGap = Math.max(
              maxEndCapSeamGap,
              Math.abs(
                surfaceY
                - (
                  terminalRibbonHeightAt(
                    endpoint,
                    angleIndex === 0 ? 1 : -1,
                    radius,
                  ) + lift
                ),
              ),
            )
          }
          if (ringIndex === endCapRingRadii.length - 1) {
            const coarseY = options.coarseSurfaceHeightAt?.(x, z)
              ?? target.rawHeightAt(x, z)
            maxOuterGap = Math.max(maxOuterGap, surfaceY - lift - coarseY)
            outerError = Math.max(outerError, surfaceY - lift - rawY)
          }
        }
      }

      if (endCapSkirtVertexCount > 0) {
        const outerRadius = endCapRingRadii[endCapRingRadii.length - 1]!
        for (let angleIndex = 0; angleIndex < endCapColumns; angleIndex += 1) {
          const angle = (angleIndex / endCapAngularSegments) * Math.PI
          const lateralOffset = Math.cos(angle) * outerRadius
          const outwardOffset = Math.sin(angle) * outerRadius
          const x = endpoint.x
            + normalX * lateralOffset
            + outwardX * outwardOffset
          const z = endpoint.z
            + normalZ * lateralOffset
            + outwardZ * outwardOffset
          const outerSurfaceY = endCapSurfaceHeightAt(
            x,
            z,
            endpoint.x,
            endpoint.z,
          )
          const radialX = (
            normalX * Math.cos(angle)
            + outwardX * Math.sin(angle)
          )
          const radialZ = (
            normalZ * Math.cos(angle)
            + outwardZ * Math.sin(angle)
          )
          writeCapVertex(
            skirtBase + angleIndex,
            x,
            outerSurfaceY - edgeSkirtDepth,
            z,
            new THREE.Vector3(radialX, 0, radialZ).normalize(),
          )
        }
      }

      const firstRingBase = ringBase
      for (let angleIndex = 0; angleIndex < endCapAngularSegments; angleIndex += 1) {
        const first = firstRingBase + angleIndex
        const next = first + 1
        if (startsAtFirstRow) {
          indices[cursor++] = centerIndex
          indices[cursor++] = next
          indices[cursor++] = first
        } else {
          indices[cursor++] = centerIndex
          indices[cursor++] = first
          indices[cursor++] = next
        }
      }

      for (let ringIndex = 0; ringIndex < endCapRingRadii.length - 1; ringIndex += 1) {
        const innerBase = ringBase + ringIndex * endCapColumns
        const outerBase = innerBase + endCapColumns
        for (let angleIndex = 0; angleIndex < endCapAngularSegments; angleIndex += 1) {
          const innerA = innerBase + angleIndex
          const innerB = innerA + 1
          const outerA = outerBase + angleIndex
          const outerB = outerA + 1
          if (startsAtFirstRow) {
            indices[cursor++] = innerA
            indices[cursor++] = innerB
            indices[cursor++] = outerB
            indices[cursor++] = innerA
            indices[cursor++] = outerB
            indices[cursor++] = outerA
          } else {
            indices[cursor++] = innerA
            indices[cursor++] = outerB
            indices[cursor++] = innerB
            indices[cursor++] = innerA
            indices[cursor++] = outerA
            indices[cursor++] = outerB
          }
        }
      }

      if (endCapSkirtVertexCount > 0) {
        const outerBase = ringBase
          + (endCapRingRadii.length - 1) * endCapColumns
        for (let angleIndex = 0; angleIndex < endCapAngularSegments; angleIndex += 1) {
          const surfaceA = outerBase + angleIndex
          const surfaceB = surfaceA + 1
          const skirtA = skirtBase + angleIndex
          const skirtB = skirtA + 1
          if (startsAtFirstRow) {
            indices[cursor++] = surfaceA
            indices[cursor++] = surfaceB
            indices[cursor++] = skirtA
            indices[cursor++] = surfaceB
            indices[cursor++] = skirtB
            indices[cursor++] = skirtA
          } else {
            indices[cursor++] = surfaceA
            indices[cursor++] = skirtA
            indices[cursor++] = surfaceB
            indices[cursor++] = surfaceB
            indices[cursor++] = skirtA
            indices[cursor++] = skirtB
          }
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geometry.setAttribute('aBaseHeight', new THREE.BufferAttribute(baseHeights, 1))
  geometry.setAttribute('aBaseNormal', new THREE.BufferAttribute(baseNormals, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return {
    geometry,
    innerHalfWidth: target.halfWidth + target.shoulderWidth,
    outerHalfWidth: target.outerHalfWidth,
    meshHalfWidth: target.meshHalfWidth,
    vertexCount,
    triangleCount,
    maxCutFill,
    maxOuterGap,
    outerError,
    lateralStep,
    rowSpacing: rowStride * baseRowSpacing,
    maxVerticalError: resolvedMaxVerticalError,
    endCapCount,
    endCapVertexCount: endCapCount * endCapVertexCountPerEnd,
    endCapTriangleCount: endCapCount * endCapTriangleCountPerEnd,
    maxEndCapSeamGap,
  }
}

/**
 * High-resolution cut/fill roadbed for DEM terrain.
 *
 * The coarse DEM triangle can rise several meters between its 30m vertices.
 * Hiding the road under a shader-flattened coarse surface is not reliable, so
 * this mesh spans the asphalt/shoulder, a smooth side slope and a small
 * coverage ring, and meets the raw terrain at its outer edge.
 */
export function createDemRoadbedGeometry(
  options: DemRoadbedGeometryOptions,
): DemRoadbedGeometryResult | null {
  const rows = options.rows
  if (rows.length < 2) {
    return null
  }
  const innerHalfWidth = Math.max(0, options.halfWidth + options.shoulderWidth)
  const outerHalfWidth = innerHalfWidth + Math.max(0, options.sideWidth)
  const meshHalfWidth = outerHalfWidth + Math.max(0, options.coverageWidth)
  const lateralStep = Math.max(0.75, options.lateralStep)
  const columns = Math.max(3, Math.ceil((meshHalfWidth * 2) / lateralStep) + 1)
  const vertexCount = rows.length * columns
  const triangleCount = (rows.length - 1) * (columns - 1) * 2
  const positions = new Float32Array(vertexCount * 3)
  const indices = new Uint32Array(triangleCount * 3)
  const point = new THREE.Vector3()
  let vertexCursor = 0

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]!
    const normalX = -Math.sin(row.heading)
    const normalZ = Math.cos(row.heading)
    const roadY = row.y - options.roadDrop
    for (let col = 0; col < columns; col += 1) {
      const t = columns > 1 ? col / (columns - 1) : 0.5
      const lateral = -meshHalfWidth + t * meshHalfWidth * 2
      const distance = Math.abs(lateral)
      const x = row.x + normalX * lateral
      const z = row.z + normalZ * lateral
      const raw = options.rawHeightAt(x, z) ?? row.y
      let y: number
      if (distance <= innerHalfWidth) {
        y = roadY
      } else if (distance < outerHalfWidth) {
        y = roadY + (raw - roadY) * smoothstep(innerHalfWidth, outerHalfWidth, distance)
      } else {
        // Tuck the outer ring slightly under the raw surface so any DEM
        // interpolation difference reads as a seam-free join, not a crack.
        y = raw - options.edgeDrop * smoothstep(outerHalfWidth, meshHalfWidth, distance)
      }
      point.set(x, y, z).applyMatrix4(options.hostInverse)
      positions[vertexCursor++] = point.x
      positions[vertexCursor++] = point.y
      positions[vertexCursor++] = point.z
    }
  }

  let indexCursor = 0
  for (let row = 0; row < rows.length - 1; row += 1) {
    const rowOffset = row * columns
    for (let col = 0; col < columns - 1; col += 1) {
      const a = rowOffset + col
      const b = a + 1
      const c = a + columns
      const d = c + 1
      indices[indexCursor++] = a
      indices[indexCursor++] = b
      indices[indexCursor++] = c
      indices[indexCursor++] = b
      indices[indexCursor++] = d
      indices[indexCursor++] = c
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return {
    geometry,
    innerHalfWidth,
    outerHalfWidth,
    meshHalfWidth,
    vertexCount,
    triangleCount,
  }
}
