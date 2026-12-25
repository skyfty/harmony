import * as THREE from 'three'
import type { QuickPlacementFailureCode } from '@/types/quick-placement'

export type QuickPlacementGeometryResult =
  | {
      ok: true
      contactPointWorld: THREE.Vector3
      worldDelta: THREE.Vector3
      outboundNormalWorld: THREE.Vector3
    }
  | {
      ok: false
      code: QuickPlacementFailureCode
      message: string
    }

type MeshWithEvaluatedVertices = THREE.Mesh & {
  getVertexPosition?: (index: number, target: THREE.Vector3) => THREE.Vector3
}

function recordExtremeVertex(
  vertices: Map<string, THREE.Vector3>,
  keyScale: number,
  minimumProjection: number,
  tolerance: number,
  point: THREE.Vector3,
  projection: number,
): void {
  if (projection > minimumProjection + tolerance) {
    return
  }
  const key = `${Math.round(point.x * keyScale)},${Math.round(point.y * keyScale)},${Math.round(point.z * keyScale)}`
  if (!vertices.has(key)) {
    vertices.set(key, point.clone())
  }
}

function resolveDiscreteSupportCenter(
  points: THREE.Vector3[],
  normal: THREE.Vector3,
): THREE.Vector3 | null {
  if (!points.length) {
    return null
  }
  if (points.length === 1) {
    return points[0].clone()
  }

  // Project the support set to the contact plane and use its convex hull. This
  // removes triangulation density and duplicate vertices from the anchor.
  const reference = Math.abs(normal.x) <= Math.abs(normal.y) && Math.abs(normal.x) <= Math.abs(normal.z)
    ? new THREE.Vector3(1, 0, 0)
    : Math.abs(normal.y) <= Math.abs(normal.z)
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(0, 0, 1)
  const tangentU = new THREE.Vector3().crossVectors(normal, reference).normalize()
  const tangentV = new THREE.Vector3().crossVectors(normal, tangentU).normalize()
  const projected = points.map((point) => ({
    x: point.dot(tangentU),
    y: point.dot(tangentV),
    point,
  }))
  projected.sort((a, b) => a.x - b.x || a.y - b.y)

  const cross2 = (
    origin: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number },
  ) => (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x)
  const lower: typeof projected = []
  for (const point of projected) {
    while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], point) <= 1e-12) {
      lower.pop()
    }
    lower.push(point)
  }
  const upper: typeof projected = []
  for (let index = projected.length - 1; index >= 0; index -= 1) {
    const point = projected[index]
    while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], point) <= 1e-12) {
      upper.pop()
    }
    upper.push(point)
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1))

  if (hull.length >= 3) {
    let signedAreaTwice = 0
    let centroidX = 0
    let centroidY = 0
    for (let index = 0; index < hull.length; index += 1) {
      const current = hull[index]
      const next = hull[(index + 1) % hull.length]
      const area = current.x * next.y - next.x * current.y
      signedAreaTwice += area
      centroidX += (current.x + next.x) * area
      centroidY += (current.y + next.y) * area
    }
    if (Math.abs(signedAreaTwice) > 1e-12) {
      centroidX /= 3 * signedAreaTwice
      centroidY /= 3 * signedAreaTwice
      const normalOffset = points.reduce((sum, point) => sum + point.dot(normal), 0) / points.length
      return tangentU.multiplyScalar(centroidX)
        .addScaledVector(tangentV, centroidY)
        .addScaledVector(normal, normalOffset)
    }
  }

  // A single point or a line contact has no hull area. The midpoint of its
  // extreme endpoints is stable for both.
  let first = points[0]
  let second = points[1]
  let maximumDistance = -1
  for (let a = 0; a < points.length; a += 1) {
    for (let b = a + 1; b < points.length; b += 1) {
      const distance = points[a].distanceToSquared(points[b])
      if (distance > maximumDistance) {
        maximumDistance = distance
        first = points[a]
        second = points[b]
      }
    }
  }
  return first.clone().add(second).multiplyScalar(0.5)
}

function isEditorOnlyObject(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object
  while (current) {
    if (current.userData?.editorOnly === true) {
      return true
    }
    current = current.parent
  }
  return false
}

function isWorldVisible(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object
  while (current) {
    if (!current.visible) {
      return false
    }
    current = current.parent
  }
  return true
}

function readVertex(
  mesh: MeshWithEvaluatedVertices,
  index: number,
  instanceMatrix: THREE.Matrix4 | null,
  target: THREE.Vector3,
): THREE.Vector3 | null {
  const position = mesh.geometry?.getAttribute?.('position')
  if (!position || index < 0 || index >= position.count) {
    return null
  }

  if (typeof mesh.getVertexPosition === 'function') {
    mesh.getVertexPosition(index, target)
  } else {
    target.fromBufferAttribute(position, index)
  }

  if (instanceMatrix) {
    const instancedMesh = mesh as THREE.InstancedMesh
    if (!instancedMesh.isInstancedMesh || !instancedMesh.instanceMatrix) {
      return null
    }
    target.applyMatrix4(instanceMatrix)
  }

  return target.applyMatrix4(mesh.matrixWorld)
}

function forEachTriangle(
  mesh: THREE.Mesh,
  visit: (a: number, b: number, c: number, instanceMatrix: THREE.Matrix4 | null) => void,
): void {
  const geometry = mesh.geometry
  const position = geometry?.getAttribute?.('position')
  if (!position?.count) {
    return
  }

  const index = geometry.getIndex()
  const total = index ? index.count : position.count
  const rawStart = Number.isFinite(geometry.drawRange.start)
    ? Math.max(0, Math.floor(geometry.drawRange.start))
    : 0
  const rawCount = Number.isFinite(geometry.drawRange.count)
    ? Math.max(0, Math.floor(geometry.drawRange.count))
    : total - rawStart
  const start = Math.min(total, rawStart)
  const end = Math.min(total, start + rawCount)

  const emitForInstance = (instanceMatrix: THREE.Matrix4 | null) => {
    for (let offset = start; offset + 2 < end; offset += 3) {
      const a = index ? index.getX(offset) : offset
      const b = index ? index.getX(offset + 1) : offset + 1
      const c = index ? index.getX(offset + 2) : offset + 2
      if (a < 0 || b < 0 || c < 0 || a >= position.count || b >= position.count || c >= position.count) {
        continue
      }
      visit(a, b, c, instanceMatrix)
    }
  }

  const instancedMesh = mesh as THREE.InstancedMesh
  if (instancedMesh.isInstancedMesh) {
    const count = Math.min(Math.max(0, Math.floor(instancedMesh.count)), instancedMesh.instanceMatrix?.count ?? 0)
    const instanceMatrix = new THREE.Matrix4()
    for (let instanceId = 0; instanceId < count; instanceId += 1) {
      instancedMesh.getMatrixAt(instanceId, instanceMatrix)
      emitForInstance(instanceMatrix)
    }
    return
  }

  emitForInstance(null)
}

function forEachSourceTriangle(
  source: THREE.Object3D,
  visit: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => void,
): void {
  source.updateWorldMatrix(true, true)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()

  source.traverse((object) => {
    if (
      !(object as THREE.Mesh).isMesh
      || !object.visible
      || isEditorOnlyObject(object)
      || !isWorldVisible(object)
    ) {
      return
    }

    const mesh = object as MeshWithEvaluatedVertices
    forEachTriangle(mesh, (ia, ib, ic, instanceMatrix) => {
      if (
        !readVertex(mesh, ia, instanceMatrix, a)
        || !readVertex(mesh, ib, instanceMatrix, b)
        || !readVertex(mesh, ic, instanceMatrix, c)
      ) {
        return
      }
      visit(a, b, c)
    })
  })
}

/**
 * Finds the area-weighted center of the support patch facing the placement
 * surface. Keeping the source orientation fixed means the patch is the set of
 * geometry furthest along the outward surface normal.
 */
export function resolveQuickPlacementGeometry(
  source: THREE.Object3D,
  hitPointWorld: THREE.Vector3,
  visibleSurfaceNormalWorld: THREE.Vector3,
): QuickPlacementGeometryResult {
  if (
    !Number.isFinite(hitPointWorld.x)
    || !Number.isFinite(hitPointWorld.y)
    || !Number.isFinite(hitPointWorld.z)
    || !Number.isFinite(visibleSurfaceNormalWorld.x)
    || !Number.isFinite(visibleSurfaceNormalWorld.y)
    || !Number.isFinite(visibleSurfaceNormalWorld.z)
    || visibleSurfaceNormalWorld.lengthSq() < 1e-20
  ) {
    return {
      ok: false,
      code: 'invalid-geometry',
      message: '目标表面的几何数据无效。',
    }
  }

  const outboundNormalWorld = visibleSurfaceNormalWorld.clone().normalize()
  let triangleCount = 0
  let minimumProjection = Number.POSITIVE_INFINITY
  let maximumProjection = Number.NEGATIVE_INFINITY

  forEachSourceTriangle(source, (a, b, c) => {
    triangleCount += 1
    const projectionA = a.dot(outboundNormalWorld)
    const projectionB = b.dot(outboundNormalWorld)
    const projectionC = c.dot(outboundNormalWorld)
    minimumProjection = Math.min(minimumProjection, projectionA, projectionB, projectionC)
    maximumProjection = Math.max(maximumProjection, projectionA, projectionB, projectionC)
  })

  if (!triangleCount || !Number.isFinite(minimumProjection) || !Number.isFinite(maximumProjection)) {
    return {
      ok: false,
      code: 'source-has-no-surface',
      message: '当前节点没有可用于落位的可见模型表面。',
    }
  }

  const extent = Math.max(0, maximumProjection - minimumProjection)
  const magnitude = Math.max(Math.abs(minimumProjection), Math.abs(maximumProjection), 1)
  const tolerance = Math.max(1e-7, extent * 1e-6, magnitude * 1e-11)
  let supportArea = 0
  const supportCentroid = new THREE.Vector3()
  const extremeVertices = new Map<string, THREE.Vector3>()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const cross = new THREE.Vector3()
  const triangleSum = new THREE.Vector3()
  const vertexKeyScale = 1 / Math.max(1e-9, magnitude * 1e-12)

  forEachSourceTriangle(source, (a, b, c) => {
    const da = a.dot(outboundNormalWorld)
    const db = b.dot(outboundNormalWorld)
    const dc = c.dot(outboundNormalWorld)
    recordExtremeVertex(extremeVertices, vertexKeyScale, minimumProjection, tolerance, a, da)
    recordExtremeVertex(extremeVertices, vertexKeyScale, minimumProjection, tolerance, b, db)
    recordExtremeVertex(extremeVertices, vertexKeyScale, minimumProjection, tolerance, c, dc)

    if (
      da > minimumProjection + tolerance
      || db > minimumProjection + tolerance
      || dc > minimumProjection + tolerance
    ) {
      return
    }

    ab.subVectors(b, a)
    ac.subVectors(c, a)
    const area = cross.crossVectors(ab, ac).length() * 0.5
    if (!Number.isFinite(area) || area <= 1e-16) {
      return
    }
    triangleSum.copy(a).add(b).add(c)
    supportCentroid.addScaledVector(triangleSum, area / 3)
    supportArea += area
  })

  const contactPointWorld = supportArea > 1e-16
    ? supportCentroid.multiplyScalar(1 / supportArea)
    : resolveDiscreteSupportCenter([...extremeVertices.values()], outboundNormalWorld)

  if (
    !contactPointWorld
    || !Number.isFinite(contactPointWorld.x)
    || !Number.isFinite(contactPointWorld.y)
    || !Number.isFinite(contactPointWorld.z)
  ) {
    return {
      ok: false,
      code: 'invalid-geometry',
      message: '无法计算当前节点的表面接触位置。',
    }
  }

  return {
    ok: true,
    contactPointWorld,
    worldDelta: hitPointWorld.clone().sub(contactPointWorld),
    outboundNormalWorld,
  }
}

/**
 * Derives a face normal from the evaluated triangle rather than a collider or
 * interpolated vertex normal. The returned normal always faces the visible
 * side of the surface that the ray hit.
 */
export function resolveVisibleSurfaceNormal(
  intersection: THREE.Intersection,
  rayDirection: THREE.Vector3,
): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
  const mesh = intersection.object as MeshWithEvaluatedVertices
  const face = intersection.face
  if (
    !mesh?.isMesh
    || !face
    || !intersection.point
    || !Number.isFinite(rayDirection.x)
    || !Number.isFinite(rayDirection.y)
    || !Number.isFinite(rayDirection.z)
    || rayDirection.lengthSq() < 1e-20
  ) {
    return null
  }

  mesh.updateWorldMatrix(true, false)
  const instanceId = typeof intersection.instanceId === 'number' && intersection.instanceId >= 0
    ? intersection.instanceId
    : null
  let instanceMatrix: THREE.Matrix4 | null = null
  if (instanceId !== null && (mesh as THREE.InstancedMesh).isInstancedMesh) {
    instanceMatrix = new THREE.Matrix4()
    ;(mesh as THREE.InstancedMesh).getMatrixAt(instanceId, instanceMatrix)
  }
  const a = readVertex(mesh, face.a, instanceMatrix, new THREE.Vector3())
  const b = readVertex(mesh, face.b, instanceMatrix, new THREE.Vector3())
  const c = readVertex(mesh, face.c, instanceMatrix, new THREE.Vector3())
  if (!a || !b || !c) {
    return null
  }

  const normal = new THREE.Vector3()
    .crossVectors(b.sub(a), c.sub(a))
  if (!Number.isFinite(normal.x) || !Number.isFinite(normal.y) || !Number.isFinite(normal.z) || normal.lengthSq() < 1e-20) {
    return null
  }
  normal.normalize()
  if (normal.dot(rayDirection) > 0) {
    normal.negate()
  }

  return {
    point: intersection.point.clone(),
    normal,
  }
}

export function convertWorldDeltaToParentLocalDelta(
  parentWorldMatrix: THREE.Matrix4,
  worldDelta: THREE.Vector3,
): THREE.Vector3 | null {
  if (!Number.isFinite(worldDelta.x) || !Number.isFinite(worldDelta.y) || !Number.isFinite(worldDelta.z)) {
    return null
  }
  try {
    const inverse = parentWorldMatrix.clone().invert()
    const elements = inverse.elements
    if (elements.some((value) => !Number.isFinite(value))) {
      return null
    }
    const linear = new THREE.Matrix3().setFromMatrix4(inverse)
    return worldDelta.clone().applyMatrix3(linear)
  } catch {
    return null
  }
}
