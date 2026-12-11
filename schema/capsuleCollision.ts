import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import {
  isInNonPhysicsCollisionDebugRegion,
  isNonPhysicsCollisionDebugEnabled,
  logNonPhysicsCollisionDebug,
} from './nonPhysicsCollisionDebug'

export type CapsuleInfo = {
  segment: THREE.Line3
  radius: number
}

export type CapsuleCollisionHit = {
  normal: THREE.Vector3
  depth: number
  mesh: THREE.Mesh
}

export type GroundProbe = {
  point: THREE.Vector3
  normal: THREE.Vector3
  distance: number
  object: THREE.Object3D
}

export type GroundProbeOptions = {
  /**
   * Minimum world-space Y component for a face to count as walkable ground.
   * Callers that know the controller slope limit should pass its cosine.
   */
  minNormalY?: number
}

export type CapsuleGroundHeightSampler = (worldX: number, worldZ: number) => number | null

export type CapsuleCollisionStats = {
  totalMeshes: number
  candidateMeshes: number
  bvhCount: number
  lastResolveMs: number
  lastProbeGroundMs: number
  groundSamples: number
  groundCacheHits: number
}

export type CapsuleCollisionWorld = {
  addMesh(mesh: THREE.Mesh): void
  removeMesh(mesh: THREE.Mesh): void
  refreshMeshBounds(mesh: THREE.Mesh): void
  clear(): void
  meshCount(): number
  getStats(): CapsuleCollisionStats
  setGroundHeightSampler(sampler: CapsuleGroundHeightSampler | null): void
  ensureBVH(mesh: THREE.Mesh): void
  resolveCapsule(object: THREE.Object3D, capsule: CapsuleInfo): CapsuleCollisionHit[]
  probeGround(
    origin: THREE.Vector3,
    maxDistance: number,
    options?: GroundProbeOptions,
  ): GroundProbe | null
}

type SpatialMeshEntry = {
  mesh: THREE.Mesh
  bounds: THREE.Box3
  cellKeys: string[]
}

const SPATIAL_CELL_SIZE_METERS = 16
const GROUND_SAMPLE_CACHE_MS = 20
const GROUND_SAMPLE_CACHE_STEP_METERS = 0.1
const SKINNED_MESH_BOUNDS_REFRESH_MS = 100
const MIN_WALKABLE_GROUND_NORMAL_Y = 1e-4

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function cellKey(column: number, row: number): string {
  return `${column}:${row}`
}

function collectCellKeys(bounds: THREE.Box3): string[] {
  const minColumn = Math.floor(bounds.min.x / SPATIAL_CELL_SIZE_METERS)
  const maxColumn = Math.floor(bounds.max.x / SPATIAL_CELL_SIZE_METERS)
  const minRow = Math.floor(bounds.min.z / SPATIAL_CELL_SIZE_METERS)
  const maxRow = Math.floor(bounds.max.z / SPATIAL_CELL_SIZE_METERS)
  const keys: string[] = []
  for (let column = minColumn; column <= maxColumn; column += 1) {
    for (let row = minRow; row <= maxRow; row += 1) {
      keys.push(cellKey(column, row))
    }
  }
  return keys
}

function computeMeshWorldBounds(mesh: THREE.Mesh): THREE.Box3 {
  mesh.updateWorldMatrix(true, false)
  let bounds: THREE.Box3
  const skinnedMesh = mesh as THREE.SkinnedMesh
  if (skinnedMesh.isSkinnedMesh) {
    skinnedMesh.computeBoundingBox()
    bounds = skinnedMesh.boundingBox?.clone() ?? new THREE.Box3()
  } else {
    mesh.geometry.computeBoundingBox()
    bounds = mesh.geometry.boundingBox?.clone() ?? new THREE.Box3()
  }
  if (!bounds.isEmpty()) {
    bounds.applyMatrix4(mesh.matrixWorld)
  }
  return bounds
}

type CollisionTemps = {
  inverseMatrix: THREE.Matrix4
  localSegment: THREE.Line3
  localBounds: THREE.Box3
  closestSegment: THREE.Vector3
  closestTriangle: THREE.Vector3
  worldCorrection: THREE.Vector3
  worldNormal: THREE.Vector3
}

function createCollisionTemps(): CollisionTemps {
  return {
    inverseMatrix: new THREE.Matrix4(),
    localSegment: new THREE.Line3(),
    localBounds: new THREE.Box3(),
    closestSegment: new THREE.Vector3(),
    closestTriangle: new THREE.Vector3(),
    worldCorrection: new THREE.Vector3(),
    worldNormal: new THREE.Vector3(),
  }
}

const bvhCache = new WeakMap<THREE.BufferGeometry, MeshBVH>()

function getGeometryBVH(geometry: THREE.BufferGeometry): MeshBVH {
  const geometryWithTree = geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH }
  if (geometryWithTree.boundsTree) {
    return geometryWithTree.boundsTree
  }
  const cached = bvhCache.get(geometry)
  if (cached) {
    geometryWithTree.boundsTree = cached
    return cached
  }
  const tree = new MeshBVH(geometry)
  geometryWithTree.boundsTree = tree
  bvhCache.set(geometry, tree)
  return tree
}

function isRaycastMesh(mesh: THREE.Mesh): boolean {
  return Boolean(mesh.geometry && mesh.geometry.attributes.position)
}

export function describeCollisionMesh(mesh: THREE.Mesh): string {
  let parent = mesh.parent
  while (parent && !parent.name) {
    parent = parent.parent
  }
  return parent?.name ? `${parent.name}/${mesh.name || mesh.type}` : mesh.name || mesh.type
}

function resolveCapsuleAgainstMesh(
  object: THREE.Object3D,
  capsule: CapsuleInfo,
  mesh: THREE.Mesh,
  temps: CollisionTemps,
): CapsuleCollisionHit | null {
  if (!isRaycastMesh(mesh)) return null

  const boundsTree = getGeometryBVH(mesh.geometry)
  mesh.updateWorldMatrix(true, false)
  object.updateWorldMatrix(true, false)

  temps.inverseMatrix.copy(mesh.matrixWorld).invert()
  temps.localSegment.start
    .copy(capsule.segment.start)
    .applyMatrix4(object.matrixWorld)
    .applyMatrix4(temps.inverseMatrix)
  temps.localSegment.end
    .copy(capsule.segment.end)
    .applyMatrix4(object.matrixWorld)
    .applyMatrix4(temps.inverseMatrix)

  temps.localBounds.makeEmpty()
    .expandByPoint(temps.localSegment.start)
    .expandByPoint(temps.localSegment.end)
    .expandByScalar(capsule.radius)

  let maxDepth = 0
  let bestNormal: THREE.Vector3 | null = null
  boundsTree.shapecast({
    intersectsBounds: (box: THREE.Box3) => box.intersectsBox(temps.localBounds),
    intersectsTriangle: (triangle: any) => {
      const distance = triangle.closestPointToSegment(
        temps.localSegment,
        temps.closestSegment,
        temps.closestTriangle,
      ) as number
      if (!(distance < capsule.radius)) return

      const direction = temps.worldNormal
        .copy(temps.closestTriangle)
        .sub(temps.closestSegment)
      if (direction.lengthSq() < 1e-10) {
        triangle.getNormal(direction)
      }
      if (direction.lengthSq() < 1e-10) return
      direction.normalize()

      const depth = capsule.radius - distance
      temps.localSegment.start.addScaledVector(direction, depth)
      temps.localSegment.end.addScaledVector(direction, depth)
      if (depth > maxDepth) {
        maxDepth = depth
        bestNormal = direction.clone()
      }
    },
  })

  if (!bestNormal || maxDepth <= 0) return null
  temps.worldCorrection.copy(bestNormal).transformDirection(mesh.matrixWorld).normalize()
  return {
    normal: temps.worldCorrection.clone(),
    depth: maxDepth,
    mesh,
  }
}

export function createCapsuleCollisionWorld(): CapsuleCollisionWorld {
  const meshEntries = new Map<THREE.Mesh, SpatialMeshEntry>()
  const spatialCells = new Map<string, Set<THREE.Mesh>>()
  const raycaster = new THREE.Raycaster()
  const rayDirection = new THREE.Vector3(0, -1, 0)
  const temps = createCollisionTemps()
  const groundInverseMatrix = new THREE.Matrix4()
  const groundLocalRay = new THREE.Ray()
  const groundWorldScale = new THREE.Vector3()
  const groundScaledDirection = new THREE.Vector3()
  const builtBvhGeometries = new Set<THREE.BufferGeometry>()
  const groundSampleCache = new Map<string, {
    height: number | null
    normal: THREE.Vector3
    cachedAtMs: number
  }>()
  let groundHeightSampler: CapsuleGroundHeightSampler | null = null
  let groundCacheEpochMs = Number.NEGATIVE_INFINITY
  let lastCandidateCount = 0
  let lastResolveMs = 0
  let lastProbeGroundMs = 0
  let lastGroundSamples = 0
  let lastGroundCacheHits = 0
  let lastSkinnedMeshBoundsRefreshMs = Number.NEGATIVE_INFINITY
  let hasScheduledGroundSupportGridDebug = false

  const removeEntryFromIndex = (entry: SpatialMeshEntry): void => {
    for (const key of entry.cellKeys) {
      const bucket = spatialCells.get(key)
      bucket?.delete(entry.mesh)
      if (bucket?.size === 0) {
        spatialCells.delete(key)
      }
    }
  }

  const indexMesh = (mesh: THREE.Mesh, reuseBounds?: THREE.Box3): void => {
    const existing = meshEntries.get(mesh)
    if (existing) {
      removeEntryFromIndex(existing)
    }
    const bounds = reuseBounds ?? computeMeshWorldBounds(mesh)
    const entry: SpatialMeshEntry = {
      mesh,
      bounds,
      cellKeys: collectCellKeys(bounds),
    }
    meshEntries.set(mesh, entry)
    for (const key of entry.cellKeys) {
      let bucket = spatialCells.get(key)
      if (!bucket) {
        bucket = new Set<THREE.Mesh>()
        spatialCells.set(key, bucket)
      }
      bucket.add(mesh)
    }
  }

  const collectCandidates = (bounds: THREE.Box3): THREE.Mesh[] => {
    const candidates = new Set<THREE.Mesh>()
    for (const key of collectCellKeys(bounds)) {
      spatialCells.get(key)?.forEach((mesh) => candidates.add(mesh))
    }
    lastCandidateCount = candidates.size
    return Array.from(candidates)
  }

  const ensureEntryBvh = (mesh: THREE.Mesh): void => {
    if (builtBvhGeometries.has(mesh.geometry)) {
      return
    }
    getGeometryBVH(mesh.geometry)
    builtBvhGeometries.add(mesh.geometry)
  }

  const raycastGroundMeshIgnoringWinding = (
    mesh: THREE.Mesh,
    origin: THREE.Vector3,
    maxDistance: number,
  ): GroundProbe | null => {
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      return null
    }
    mesh.updateWorldMatrix(true, false)
    groundInverseMatrix.copy(mesh.matrixWorld).invert()
    groundLocalRay.copy(raycaster.ray).applyMatrix4(groundInverseMatrix)
    groundWorldScale.setFromMatrixScale(mesh.matrixWorld)
    groundScaledDirection
      .copy(groundLocalRay.direction)
      .multiply(groundWorldScale)
    const scaleFactor = groundScaledDirection.length()
    if (!(scaleFactor > 1e-8)) {
      return null
    }
    const hit = getGeometryBVH(mesh.geometry).raycastFirst(
      groundLocalRay,
      THREE.DoubleSide,
      0,
      maxDistance / scaleFactor,
    )
    if (!hit) {
      return null
    }
    const point = hit.point.clone().applyMatrix4(mesh.matrixWorld)
    const normal = hit.face
      ? hit.face.normal.clone().transformDirection(mesh.matrixWorld).normalize()
      : new THREE.Vector3(0, 1, 0)
    if (normal.y < 0) normal.negate()
    return {
      point,
      normal,
      distance: origin.distanceTo(point),
      object: mesh,
    }
  }

  const sampleHeightsAround = (
    origin: THREE.Vector3,
  ): { height: number; normal: THREE.Vector3 } | null => {
    if (!groundHeightSampler) {
      return null
    }
    const time = nowMs()
    if (time - groundCacheEpochMs > GROUND_SAMPLE_CACHE_MS) {
      groundCacheEpochMs = time
      groundSampleCache.clear()
    }
    const key = `${Math.round(origin.x / GROUND_SAMPLE_CACHE_STEP_METERS)}:${Math.round(origin.z / GROUND_SAMPLE_CACHE_STEP_METERS)}`
    const cached = groundSampleCache.get(key)
    if (cached) {
      lastGroundCacheHits += 1
      return cached.height !== null && Number.isFinite(cached.height)
        ? { height: cached.height, normal: cached.normal }
        : null
    }
    const height = groundHeightSampler(origin.x, origin.z)
    lastGroundSamples += 1
    if (height === null || !Number.isFinite(height)) {
      groundSampleCache.set(key, {
        height: null,
        normal: new THREE.Vector3(0, 1, 0),
        cachedAtMs: time,
      })
      return null
    }
    const epsilon = 0.05
    const left = groundHeightSampler(origin.x - epsilon, origin.z)
    const right = groundHeightSampler(origin.x + epsilon, origin.z)
    const back = groundHeightSampler(origin.x, origin.z - epsilon)
    const front = groundHeightSampler(origin.x, origin.z + epsilon)
    lastGroundSamples += 4
    const dx = Number.isFinite(left) && Number.isFinite(right)
      ? ((right as number) - (left as number)) / (epsilon * 2)
      : 0
    const dz = Number.isFinite(back) && Number.isFinite(front)
      ? ((front as number) - (back as number)) / (epsilon * 2)
      : 0
    const normal = new THREE.Vector3(-dx, 1, -dz).normalize()
    groundSampleCache.set(key, { height, normal, cachedAtMs: time })
    return { height, normal }
  }

  return {
    addMesh(mesh) {
      if (!isRaycastMesh(mesh)) {
        return
      }
      const bounds = computeMeshWorldBounds(mesh)
      if (bounds.isEmpty()) {
        return
      }
      indexMesh(mesh, bounds)
    },
    removeMesh(mesh) {
      const entry = meshEntries.get(mesh)
      if (!entry) {
        return
      }
      removeEntryFromIndex(entry)
      meshEntries.delete(mesh)
    },
    refreshMeshBounds(mesh) {
      if (meshEntries.has(mesh)) {
        indexMesh(mesh)
      }
    },
    clear() {
      meshEntries.clear()
      spatialCells.clear()
      groundSampleCache.clear()
    },
    meshCount() {
      return meshEntries.size
    },
    getStats() {
      return {
        totalMeshes: meshEntries.size,
        candidateMeshes: lastCandidateCount,
        bvhCount: builtBvhGeometries.size,
        lastResolveMs,
        lastProbeGroundMs,
        groundSamples: lastGroundSamples,
        groundCacheHits: lastGroundCacheHits,
      }
    },
    setGroundHeightSampler(sampler) {
      groundHeightSampler = sampler
      groundSampleCache.clear()
      groundCacheEpochMs = Number.NEGATIVE_INFINITY
    },
    ensureBVH(mesh) {
      if (isRaycastMesh(mesh)) {
        ensureEntryBvh(mesh)
      }
    },
    resolveCapsule(object, capsule) {
      const startedAtMs = nowMs()
      const hits: CapsuleCollisionHit[] = []
      object.updateWorldMatrix(true, false)
      const start = capsule.segment.start.clone().applyMatrix4(object.matrixWorld)
      const end = capsule.segment.end.clone().applyMatrix4(object.matrixWorld)
      const capsuleBounds = new THREE.Box3()
        .expandByPoint(start)
        .expandByPoint(end)
        .expandByScalar(capsule.radius)
      const candidates = collectCandidates(capsuleBounds)
      for (const mesh of candidates) {
        const entry = meshEntries.get(mesh)
        if (!entry || !entry.bounds.intersectsBox(capsuleBounds)) {
          continue
        }
        ensureEntryBvh(mesh)
        const hit = resolveCapsuleAgainstMesh(object, capsule, mesh, temps)
        if (hit) hits.push(hit)
      }
      lastResolveMs = nowMs() - startedAtMs
      return hits
    },
    probeGround(origin, maxDistance, options) {
      const startedAtMs = nowMs()
      lastGroundSamples = 0
      lastGroundCacheHits = 0
      const debugEnabled = isNonPhysicsCollisionDebugEnabled()
        && isInNonPhysicsCollisionDebugRegion(origin)
      if (debugEnabled && !hasScheduledGroundSupportGridDebug) {
        hasScheduledGroundSupportGridDebug = true
        setTimeout(() => {
          const results: Array<{
            x: number
            z: number
            mesh: string
            y: number
            normalY: number
          }> = []
          const gridX = [412, 413, 414, 415, 416]
          const gridZ = [-17, -18, -19, -20, -21, -22, -23]
          for (const x of gridX) {
            for (const z of gridZ) {
              const hit = this.probeGround(
                new THREE.Vector3(x, 18, z),
                15,
                { minNormalY: Math.cos(THREE.MathUtils.degToRad(50)) },
              )
              if (!hit || hit.point.y <= 7.4) {
                continue
              }
              results.push({
                x,
                z,
                mesh: describeCollisionMesh(hit.object as THREE.Mesh),
                y: Number(hit.point.y.toFixed(3)),
                normalY: Number(hit.normal.y.toFixed(3)),
              })
            }
          }
          logNonPhysicsCollisionDebug('supportGrid', {
            x: gridX,
            z: gridZ,
            resultCount: results.length,
            results,
          }, 0)
          const lowerResults: typeof results = []
          for (let x = 410; x <= 419; x += 1) {
            for (let z = -16; z >= -27; z -= 1) {
              const hit = this.probeGround(
                new THREE.Vector3(x, 12, z),
                5,
                { minNormalY: Math.cos(THREE.MathUtils.degToRad(50)) },
              )
              if (!hit || hit.point.y <= 7.4 || hit.point.y >= 12.9) {
                continue
              }
              lowerResults.push({
                x,
                z,
                mesh: describeCollisionMesh(hit.object as THREE.Mesh),
                y: Number(hit.point.y.toFixed(3)),
                normalY: Number(hit.normal.y.toFixed(3)),
              })
            }
          }
          logNonPhysicsCollisionDebug('supportGridLower', {
            resultCount: lowerResults.length,
            results: lowerResults,
          }, 0)
        }, 0)
      }
      const minimumGroundNormalY = options?.minNormalY ?? MIN_WALKABLE_GROUND_NORMAL_Y
      if (startedAtMs - lastSkinnedMeshBoundsRefreshMs >= SKINNED_MESH_BOUNDS_REFRESH_MS) {
        lastSkinnedMeshBoundsRefreshMs = startedAtMs
        meshEntries.forEach((_entry, mesh) => {
          if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
            indexMesh(mesh)
          }
        })
      }
      let sampledGround: GroundProbe | null = null
      const sampledHeight = sampleHeightsAround(origin)
      if (
        sampledHeight
        && sampledHeight.normal.y >= minimumGroundNormalY
      ) {
        sampledGround = {
          point: new THREE.Vector3(origin.x, sampledHeight.height, origin.z),
          normal: sampledHeight.normal,
          distance: Math.max(0, origin.y - sampledHeight.height),
          object: new THREE.Object3D(),
        }
      }
      raycaster.set(origin, rayDirection)
      raycaster.far = Math.max(0, maxDistance)
      const groundQueryBounds = new THREE.Box3(
        new THREE.Vector3(origin.x, origin.y - Math.max(0, maxDistance), origin.z),
        new THREE.Vector3(origin.x, origin.y, origin.z),
      )
      const candidates = collectCandidates(groundQueryBounds)
      const relevantCandidates = candidates.filter((mesh) => {
        const entry = meshEntries.get(mesh)
        return Boolean(
          entry
          && entry.bounds.max.y >= groundQueryBounds.min.y - 1e-6
          && entry.bounds.min.y <= groundQueryBounds.max.y + 1e-6,
        )
      })
      const intersections = raycaster.intersectObjects(
        relevantCandidates,
        false,
      )
      const debugRayHits = debugEnabled
        ? intersections.slice(0, 24).map((intersection) => {
            const normal = intersection.face?.normal
              ? intersection.face.normal.clone()
                .transformDirection(intersection.object.matrixWorld)
                .normalize()
              : new THREE.Vector3(0, 1, 0)
            if (normal.y < 0) normal.negate()
            return {
              mesh: describeCollisionMesh(intersection.object as THREE.Mesh),
              pointY: Number(intersection.point.y.toFixed(4)),
              distance: Number(intersection.distance.toFixed(4)),
              normalY: Number(normal.y.toFixed(4)),
              passesSlope: normal.y >= minimumGroundNormalY,
            }
          })
        : []
      let meshGround: GroundProbe | null = null
      const regularAcceptedMeshes = new Set<THREE.Mesh>()
      for (const intersection of intersections) {
        if (intersection.distance > maxDistance) {
          break
        }
        const normal = intersection.face?.normal
          ? intersection.face.normal.clone()
            .transformDirection(intersection.object.matrixWorld)
            .normalize()
          : new THREE.Vector3(0, 1, 0)
        if (normal.y < 0) normal.negate()
        const accepted = normal.y >= minimumGroundNormalY
        if (!accepted) {
          continue
        }
        regularAcceptedMeshes.add(intersection.object as THREE.Mesh)
        meshGround = {
          point: intersection.point.clone(),
          normal,
          distance: intersection.distance,
          object: intersection.object,
        }
        break
      }
      const fallbackProbes = relevantCandidates
        .filter((mesh) => !regularAcceptedMeshes.has(mesh))
        .map((mesh) => {
          const entry = raycastGroundMeshIgnoringWinding(mesh, origin, maxDistance)
          if (!entry) {
            return null
          }
          return entry
        })
      const fallbackGround = fallbackProbes
        .filter((entry): entry is GroundProbe => Boolean(
          entry
          && entry.normal.y >= minimumGroundNormalY,
        ))
        .sort((a, b) => a.distance - b.distance)[0] ?? null
      if (fallbackGround && (!meshGround || fallbackGround.distance < meshGround.distance)) {
        meshGround = fallbackGround
      }
      const selectedGround = !meshGround
        ? sampledGround
        : !sampledGround || meshGround.point.y > sampledGround.point.y
          ? meshGround
          : sampledGround
      if (debugEnabled) {
        logNonPhysicsCollisionDebug('probeGround', {
          origin: {
            x: Number(origin.x.toFixed(3)),
            y: Number(origin.y.toFixed(3)),
            z: Number(origin.z.toFixed(3)),
          },
          maxDistance: Number(maxDistance.toFixed(3)),
          minimumNormalY: Number(minimumGroundNormalY.toFixed(4)),
          candidates: relevantCandidates.map(describeCollisionMesh),
          rayHits: debugRayHits,
          reverseWindingHits: fallbackProbes
            .filter((entry): entry is GroundProbe => Boolean(entry))
            .map((entry) => ({
              mesh: describeCollisionMesh(entry.object as THREE.Mesh),
              pointY: Number(entry.point.y.toFixed(4)),
              distance: Number(entry.distance.toFixed(4)),
              normalY: Number(entry.normal.y.toFixed(4)),
              passesSlope: entry.normal.y >= minimumGroundNormalY,
            })),
          sampledGround: sampledGround
            ? {
                pointY: Number(sampledGround.point.y.toFixed(4)),
                normalY: Number(sampledGround.normal.y.toFixed(4)),
              }
            : null,
          meshGround: meshGround
            ? {
                mesh: describeCollisionMesh(meshGround.object as THREE.Mesh),
                pointY: Number(meshGround.point.y.toFixed(4)),
                distance: Number(meshGround.distance.toFixed(4)),
                normalY: Number(meshGround.normal.y.toFixed(4)),
              }
            : null,
          selectedGround: selectedGround
            ? {
                mesh: describeCollisionMesh(selectedGround.object as THREE.Mesh),
                pointY: Number(selectedGround.point.y.toFixed(4)),
                distance: Number(selectedGround.distance.toFixed(4)),
                normalY: Number(selectedGround.normal.y.toFixed(4)),
              }
            : null,
        })
      }
      lastProbeGroundMs = nowMs() - startedAtMs
      return selectedGround
    },
  }
}

