import * as THREE from 'three'
import type { SceneNode } from './core'
import {
  RIGIDBODY_COMPONENT_TYPE,
  RIGIDBODY_METADATA_KEY,
  clampRigidbodyComponentProps,
  type RigidbodyComponentMetadata,
  type RigidbodyComponentProps,
  type RigidbodyPhysicsShape,
  type RigidbodyVector3Tuple,
} from './components'

export type RigidbodyCollisionGeometryBuildResult = {
  geometry: THREE.BufferGeometry
  offset: THREE.Vector3
}

export type RigidbodyCollisionMeshProxy = {
  root: THREE.Group
  mesh: THREE.Mesh
  geometry: THREE.BufferGeometry
  shapeKind: RigidbodyPhysicsShape['kind']
}

export type RigidbodyCollisionMeshProxyResult =
  | {
      status: 'created'
      proxy: RigidbodyCollisionMeshProxy
    }
  | {
      status:
        | 'not-static-rigidbody'
        | 'missing-shape'
        | 'invalid-shape'
        | 'unsupported-shape'
      shapeKind: RigidbodyPhysicsShape['kind'] | null
    }

const COLLISION_PROXY_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x00ffff,
  side: THREE.DoubleSide,
})

export function isRigidbodyCollisionShapeSupported(
  shape: RigidbodyPhysicsShape | null | undefined,
): boolean {
  return shape?.kind === 'box'
    || shape?.kind === 'convex'
    || shape?.kind === 'convex-mesh'
    || shape?.kind === 'static-mesh'
}

export function isCollidableRenderMesh(mesh: THREE.Mesh): boolean {
  if ((mesh as THREE.Mesh & { isInstancedMesh?: boolean }).isInstancedMesh === true) {
    return false
  }
  if (!mesh.geometry?.getAttribute('position')) {
    return false
  }
  if (mesh.userData?.collisionExcluded === true) {
    return false
  }
  let current: THREE.Object3D | null = mesh
  while (current) {
    if (!current.visible) {
      return false
    }
    current = current.parent
  }
  return true
}

function finiteVectorTuple(value: RigidbodyVector3Tuple | undefined): RigidbodyVector3Tuple {
  if (!Array.isArray(value) || value.length < 3) {
    return [0, 0, 0]
  }
  const x = Number(value[0])
  const y = Number(value[1])
  const z = Number(value[2])
  return [
    Number.isFinite(x) ? x : 0,
    Number.isFinite(y) ? y : 0,
    Number.isFinite(z) ? z : 0,
  ]
}

/**
 * Builds triangle geometry in the Rigidbody host frame. The returned offset is
 * intentionally kept outside the geometry so callers can place either a
 * viewport overlay or a collision-only proxy without baking it twice.
 */
export function buildRigidbodyCollisionGeometry(params: {
  shape: RigidbodyPhysicsShape
  scale: THREE.Vector3
}): RigidbodyCollisionGeometryBuildResult | null {
  const { shape, scale } = params
  const applyScale = shape.applyScale === true
  const scaleX = applyScale ? scale.x : 1
  const scaleY = applyScale ? scale.y : 1
  const scaleZ = applyScale ? scale.z : 1
  const shapeOffset = finiteVectorTuple(shape.offset)
  const offset = new THREE.Vector3(
    shapeOffset[0] * scaleX,
    shapeOffset[1] * scaleY,
    shapeOffset[2] * scaleZ,
  )
  const shapeRotation = finiteVectorTuple(shape.rotation)
  const shapeQuaternion = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(
      shapeRotation[0],
      shapeRotation[1],
      shapeRotation[2],
      'XYZ',
    ))
    .normalize()
  const positions: number[] = []
  const indices: number[] = []
  const point = new THREE.Vector3()
  const partOffset = new THREE.Vector3()
  const partQuaternion = new THREE.Quaternion()

  const appendPart = (
    vertices: RigidbodyVector3Tuple[],
    faces: number[][],
    rawPartOffset: RigidbodyVector3Tuple | undefined,
    rawPartRotation: RigidbodyVector3Tuple | undefined,
  ): boolean => {
    if (!Array.isArray(vertices) || vertices.length < 4) {
      return false
    }
    const validVertices: RigidbodyVector3Tuple[] = []
    for (const vertex of vertices) {
      if (!Array.isArray(vertex) || vertex.length < 3) {
        return false
      }
      const x = Number(vertex[0])
      const y = Number(vertex[1])
      const z = Number(vertex[2])
      if (![x, y, z].every(Number.isFinite)) {
        return false
      }
      validVertices.push([x, y, z])
    }

    const tupleOffset = finiteVectorTuple(rawPartOffset)
    partOffset
      .set(
        tupleOffset[0] * scaleX,
        tupleOffset[1] * scaleY,
        tupleOffset[2] * scaleZ,
      )
      .applyQuaternion(shapeQuaternion)
    const tupleRotation = finiteVectorTuple(rawPartRotation)
    partQuaternion
      .setFromEuler(new THREE.Euler(
        tupleRotation[0],
        tupleRotation[1],
        tupleRotation[2],
        'XYZ',
      ))
      .normalize()

    const baseIndex = positions.length / 3
    validVertices.forEach((vertex) => {
      point
        .set(vertex[0] * scaleX, vertex[1] * scaleY, vertex[2] * scaleZ)
        .applyQuaternion(partQuaternion)
        .applyQuaternion(shapeQuaternion)
        .add(partOffset)
      positions.push(point.x, point.y, point.z)
    })

    if (!Array.isArray(faces)) {
      return true
    }
    faces.forEach((face) => {
      if (!Array.isArray(face) || face.length < 3) {
        return
      }
      const first = Math.trunc(Number(face[0]))
      if (!Number.isInteger(first) || first < 0 || first >= validVertices.length) {
        return
      }
      for (let index = 1; index + 1 < face.length; index += 1) {
        const second = Math.trunc(Number(face[index]))
        const third = Math.trunc(Number(face[index + 1]))
        if (
          !Number.isInteger(second)
          || !Number.isInteger(third)
          || second < 0
          || third < 0
          || second >= validVertices.length
          || third >= validVertices.length
        ) {
          continue
        }
        indices.push(baseIndex + first, baseIndex + second, baseIndex + third)
      }
    })
    return true
  }

  if (shape.kind === 'box') {
    const halfExtents = finiteVectorTuple(shape.halfExtents)
    if (!halfExtents.every((value) => value > 0)) {
      return null
    }
    const [halfWidth, halfHeight, halfDepth] = halfExtents
    const vertices: RigidbodyVector3Tuple[] = [
      [-halfWidth, -halfHeight, -halfDepth],
      [halfWidth, -halfHeight, -halfDepth],
      [halfWidth, halfHeight, -halfDepth],
      [-halfWidth, halfHeight, -halfDepth],
      [-halfWidth, -halfHeight, halfDepth],
      [halfWidth, -halfHeight, halfDepth],
      [halfWidth, halfHeight, halfDepth],
      [-halfWidth, halfHeight, halfDepth],
    ]
    const faces = [
      [0, 2, 1], [0, 3, 2],
      [4, 5, 6], [4, 6, 7],
      [0, 1, 5], [0, 5, 4],
      [3, 7, 6], [3, 6, 2],
      [0, 4, 7], [0, 7, 3],
      [1, 2, 6], [1, 6, 5],
    ]
    if (!appendPart(vertices, faces, undefined, undefined)) {
      return null
    }
  } else if (shape.kind === 'static-mesh') {
    shape.vertices.forEach((vertex) => {
      point
        .set(vertex[0] * scaleX, vertex[1] * scaleY, vertex[2] * scaleZ)
        .applyQuaternion(shapeQuaternion)
      positions.push(point.x, point.y, point.z)
    })
    shape.indices.forEach((value) => {
      const index = Math.trunc(Number(value))
      if (Number.isInteger(index) && index >= 0 && index < shape.vertices.length) {
        indices.push(index)
      }
    })
  } else if (shape.kind === 'convex') {
    appendPart(shape.vertices, shape.faces, undefined, undefined)
  } else if (shape.kind === 'convex-mesh') {
    for (const part of shape.parts) {
      appendPart(part.vertices, part.faces, part.offset, part.rotation)
    }
  } else {
    return null
  }

  if (positions.length < 9 || indices.length < 3) {
    return null
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return { geometry, offset }
}

/**
 * Creates a hidden, collision-only proxy when an imported Rigidbody node no
 * longer exposes its real render meshes (for example after runtime model
 * instancing). The proxy is deliberately not attached to the render graph.
 */
export function createRigidbodyCollisionMeshProxyForNode(params: {
  node: SceneNode
  runtimeObject: THREE.Object3D
}): RigidbodyCollisionMeshProxyResult {
  const { node, runtimeObject } = params
  const component = node.components?.[RIGIDBODY_COMPONENT_TYPE]
  if (!component || component.enabled === false) {
    return { status: 'not-static-rigidbody', shapeKind: null }
  }
  const props = clampRigidbodyComponentProps(
    component.props as Partial<RigidbodyComponentProps> | null | undefined,
  )
  if (props.bodyType !== 'STATIC') {
    return { status: 'not-static-rigidbody', shapeKind: null }
  }
  const metadata = component.metadata?.[RIGIDBODY_METADATA_KEY] as
    | RigidbodyComponentMetadata
    | undefined
  const shape = metadata?.shape ?? null
  if (!shape) {
    return { status: 'missing-shape', shapeKind: null }
  }
  const built = buildRigidbodyCollisionGeometry({
    shape,
    scale: new THREE.Vector3(1, 1, 1),
  })
  if (!built) {
    return {
      status: isRigidbodyCollisionShapeSupported(shape) ? 'invalid-shape' : 'unsupported-shape',
      shapeKind: shape.kind,
    }
  }

  runtimeObject.updateWorldMatrix(true, false)
  const root = new THREE.Group()
  root.name = node.name || node.id
  root.userData.nodeId = node.id
  root.userData.rigidbodyCollisionProxy = true
  root.matrixAutoUpdate = false
  root.matrix.copy(runtimeObject.matrixWorld)
    .multiply(new THREE.Matrix4().makeTranslation(
      built.offset.x,
      built.offset.y,
      built.offset.z,
    ))
  root.matrixWorld.copy(root.matrix)

  const mesh = new THREE.Mesh(built.geometry, COLLISION_PROXY_MATERIAL)
  mesh.name = 'RigidbodyCollisionMesh'
  mesh.frustumCulled = false
  mesh.userData.rigidbodyCollisionProxy = true
  root.add(mesh)
  root.updateMatrixWorld(true)

  return {
    status: 'created',
    proxy: {
      root,
      mesh,
      geometry: built.geometry,
      shapeKind: shape.kind,
    },
  }
}
