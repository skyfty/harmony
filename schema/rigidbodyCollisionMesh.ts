import * as THREE from 'three'
import type { SceneNode, SceneNodeComponentState } from './core'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  COLLIDER_METADATA_KEY,
  RIGIDBODY_COMPONENT_TYPE,
  clampRigidbodyComponentProps,
  type ColliderComponentProps,
  type ColliderComponentMetadata,
  type ColliderPhysicsShape,
  type ColliderVector3Tuple,
  type RigidbodyComponentProps,
} from './components'
import { buildRegionColliderShape } from './regionColliderShape'
import {
  CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY,
  CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY,
  type ConvexCapsuleCollisionBox,
} from './capsuleCollision'

export type ColliderCollisionGeometryBuildResult = {
  geometry: THREE.BufferGeometry
  offset: THREE.Vector3
}

export type ColliderCollisionMeshProxy = {
  root: THREE.Group
  mesh: THREE.Mesh
  geometry: THREE.BufferGeometry
  shapeKind: ColliderPhysicsShape['kind']
  componentType: typeof COLLIDER_MESH_COMPONENT_TYPE | typeof RIGIDBODY_COMPONENT_TYPE
}

export type ColliderCollisionMeshProxyResult =
  | {
      status: 'created'
      proxy: ColliderCollisionMeshProxy
    }
  | {
      status:
        | 'not-collider'
        | 'not-static-collider'
        | 'missing-shape'
        | 'invalid-shape'
        | 'unsupported-shape'
      shapeKind: ColliderPhysicsShape['kind'] | null
    }

const COLLISION_PROXY_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x00ffff,
  side: THREE.DoubleSide,
})

function createCapsuleCollisionMetadata(shape: ColliderPhysicsShape): {
  closedConvex: boolean
  box?: ConvexCapsuleCollisionBox
} {
  if (shape.kind === 'box') {
    const rotation = finiteVectorTuple(shape.rotation)
    const orientation = new THREE.Quaternion()
      .setFromEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ'))
      .normalize()
      .toArray() as [number, number, number, number]
    return {
      closedConvex: true,
      box: {
        halfExtents: finiteVectorTuple(shape.halfExtents),
        center: [0, 0, 0],
        orientation,
      },
    }
  }
  return {
    closedConvex: shape.kind !== 'static-mesh' && shape.kind !== 'heightfield',
  }
}

export function isColliderCollisionShapeSupported(
  shape: ColliderPhysicsShape | null | undefined,
): boolean {
  return shape?.kind === 'box'
    || shape?.kind === 'convex'
    || shape?.kind === 'convex-mesh'
    || shape?.kind === 'static-mesh'
    || shape?.kind === 'sphere'
    || shape?.kind === 'capsule'
    || shape?.kind === 'cylinder'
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

function finiteVectorTuple(value: ColliderVector3Tuple | undefined): ColliderVector3Tuple {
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
 * Builds triangle geometry in the collider host frame. The returned offset is
 * intentionally kept outside the geometry so callers can place either a
 * viewport overlay or a collision-only proxy without baking it twice.
 */
export function buildColliderCollisionGeometry(params: {
  shape: ColliderPhysicsShape
  scale: THREE.Vector3
}): ColliderCollisionGeometryBuildResult | null {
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
    vertices: ColliderVector3Tuple[],
    faces: number[][],
    rawPartOffset: ColliderVector3Tuple | undefined,
    rawPartRotation: ColliderVector3Tuple | undefined,
  ): boolean => {
    if (!Array.isArray(vertices) || vertices.length < 4) {
      return false
    }
    const validVertices: ColliderVector3Tuple[] = []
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

  const appendGeometry = (geometry: THREE.BufferGeometry): boolean => {
    const position = geometry.getAttribute('position')
    if (!position || position.count < 4) {
      geometry.dispose()
      return false
    }
    const vertices: ColliderVector3Tuple[] = []
    for (let index = 0; index < position.count; index += 1) {
      vertices.push([position.getX(index), position.getY(index), position.getZ(index)])
    }
    const faces: number[][] = []
    const indexAttribute = geometry.getIndex()
    if (indexAttribute) {
      for (let index = 0; index + 2 < indexAttribute.count; index += 3) {
        faces.push([
          indexAttribute.getX(index),
          indexAttribute.getX(index + 1),
          indexAttribute.getX(index + 2),
        ])
      }
    } else {
      for (let index = 0; index + 2 < vertices.length; index += 3) {
        faces.push([index, index + 1, index + 2])
      }
    }
    const appended = appendPart(vertices, faces, undefined, undefined)
    geometry.dispose()
    return appended
  }

  if (shape.kind === 'box') {
    const halfExtents = finiteVectorTuple(shape.halfExtents)
    if (!halfExtents.every((value) => value > 0)) {
      return null
    }
    const [halfWidth, halfHeight, halfDepth] = halfExtents
    const vertices: ColliderVector3Tuple[] = [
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
  } else if (shape.kind === 'sphere') {
    if (!(shape.radius > 0) || !appendGeometry(new THREE.SphereGeometry(shape.radius, 32, 16))) {
      return null
    }
  } else if (shape.kind === 'capsule') {
    const radius = Math.max(0, shape.radius)
    if (!(radius > 0) || !appendGeometry(new THREE.CapsuleGeometry(
      radius,
      Math.max(0, shape.height - radius * 2),
      8,
      16,
    ))) {
      return null
    }
  } else if (shape.kind === 'cylinder') {
    if (
      !(shape.height > 0)
      || !appendGeometry(new THREE.CylinderGeometry(
        Math.max(0, shape.radiusTop),
        Math.max(0, shape.radiusBottom),
        shape.height,
        Math.max(3, shape.segments ?? 16),
      ))
    ) {
      return null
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
 * Creates a hidden, collision-only proxy when an imported collider node no
 * longer exposes its real render meshes (for example after runtime model
 * instancing). The proxy is deliberately not attached to the render graph.
 */
export function createColliderCollisionMeshProxyForNode(params: {
  node: SceneNode
  runtimeObject: THREE.Object3D
}): ColliderCollisionMeshProxyResult {
  const { node, runtimeObject } = params
  const rigidbodyComponent = node.components?.[RIGIDBODY_COMPONENT_TYPE] as
    | SceneNodeComponentState<RigidbodyComponentProps>
    | undefined
  const colliderMeshComponent = node.components?.[COLLIDER_MESH_COMPONENT_TYPE] as
    | SceneNodeComponentState<ColliderComponentProps>
    | undefined
  const enabledRigidbodyComponent = rigidbodyComponent?.enabled !== false
    ? rigidbodyComponent
    : null
  const enabledColliderMeshComponent = colliderMeshComponent?.enabled !== false
    ? colliderMeshComponent
    : null
  const component = enabledRigidbodyComponent ?? enabledColliderMeshComponent
  if (!component) {
    return { status: 'not-collider', shapeKind: null }
  }
  const componentType = enabledRigidbodyComponent ? RIGIDBODY_COMPONENT_TYPE : COLLIDER_MESH_COMPONENT_TYPE
  if (enabledRigidbodyComponent) {
    const props = clampRigidbodyComponentProps(
      enabledRigidbodyComponent.props as Partial<RigidbodyComponentProps> | null | undefined,
    )
    if (props.bodyType !== 'STATIC') {
      return { status: 'not-static-collider', shapeKind: null }
    }
  }
  const metadata = component.metadata?.[COLLIDER_METADATA_KEY] as
    | ColliderComponentMetadata
    | undefined
  let shape = metadata?.shape ?? null
  let built = shape
    ? buildColliderCollisionGeometry({
        shape,
        scale: new THREE.Vector3(1, 1, 1),
      })
    : null

  // Region nodes are visual outlines by default. Once a Collider Mesh or
  // Rigidbody is attached, derive the same thin polygon-prism shape used by
  // the physics exporter instead of requiring a persisted manual auto-fit.
  if (!built && node.dynamicMesh?.type === 'Region') {
    const generatedShape = buildRegionColliderShape(node)
    if (generatedShape) {
      shape = generatedShape
      built = buildColliderCollisionGeometry({
        shape,
        scale: new THREE.Vector3(1, 1, 1),
      })
    }
  }

  if (!shape) {
    return { status: 'missing-shape', shapeKind: null }
  }
  if (!built) {
    return {
      status: isColliderCollisionShapeSupported(shape) ? 'invalid-shape' : 'unsupported-shape',
      shapeKind: shape.kind,
    }
  }

  runtimeObject.updateWorldMatrix(true, false)
  const root = new THREE.Group()
  root.name = node.name || node.id
  root.userData.nodeId = node.id
  root.userData.colliderCollisionProxy = true
  root.userData.colliderComponentType = componentType
  root.matrixAutoUpdate = false
  root.matrix.copy(runtimeObject.matrixWorld)
    .multiply(new THREE.Matrix4().makeTranslation(
      built.offset.x,
      built.offset.y,
      built.offset.z,
    ))
  root.matrixWorld.copy(root.matrix)

  const mesh = new THREE.Mesh(built.geometry, COLLISION_PROXY_MATERIAL)
  mesh.name = 'ColliderCollisionMesh'
  mesh.frustumCulled = false
  mesh.userData.colliderCollisionProxy = true
  const capsuleMetadata = createCapsuleCollisionMetadata(shape)
  if (capsuleMetadata.closedConvex) {
    mesh.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
  }
  if (capsuleMetadata.box) {
    mesh.userData[CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = capsuleMetadata.box
  }
  root.add(mesh)
  root.updateMatrixWorld(true)

  return {
    status: 'created',
    proxy: {
      root,
      mesh,
      geometry: built.geometry,
      shapeKind: shape.kind,
      componentType,
    },
  }
}
