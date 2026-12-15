import * as THREE from 'three'
import type { SceneNode, SceneNodeComponentState } from './core'
import {
  BOUNDARY_WALL_COMPONENT_TYPE,
  clampBoundaryWallComponentProps,
  type BoundaryWallComponentProps,
} from './components'
import { buildBoundaryWallSegments } from './boundaryWall'
import { CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY } from './capsuleCollision'

export type BoundaryWallCollisionMeshProxy = {
  root: THREE.Group
  meshes: THREE.Mesh[]
  geometries: THREE.BoxGeometry[]
}

export type BoundaryWallCollisionMeshProxyResult =
  | {
      status: 'created'
      proxy: BoundaryWallCollisionMeshProxy
    }
  | {
      status: 'not-enabled' | 'no-collision-segments'
    }

const COLLISION_PROXY_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x00ffff,
  side: THREE.DoubleSide,
})

function resolveBoundaryWallComponent(
  node: SceneNode,
): SceneNodeComponentState<BoundaryWallComponentProps> | null {
  const state = node.components?.[BOUNDARY_WALL_COMPONENT_TYPE] as
    | SceneNodeComponentState<BoundaryWallComponentProps>
    | undefined
  return state && state.enabled !== false ? state : null
}

/**
 * Builds collision-only boxes for a Boundary Wall. The boxes are deliberately
 * detached from the render graph: a Boundary Wall has no visible mesh of its
 * own, and characters must collide with it even when another component owns
 * the node's visible geometry.
 */
export function createBoundaryWallCollisionMeshProxyForNode(params: {
  node: SceneNode
  runtimeObject: THREE.Object3D
}): BoundaryWallCollisionMeshProxyResult {
  const { node, runtimeObject } = params
  const component = resolveBoundaryWallComponent(node)
  if (!component) {
    return { status: 'not-enabled' }
  }
  const props = clampBoundaryWallComponentProps(
    component.props as Partial<BoundaryWallComponentProps> | null | undefined,
  )
  const segments = buildBoundaryWallSegments({
    node,
    object: runtimeObject,
    props,
  }).filter((segment) => (
    segment.halfExtents.every((value) => Number.isFinite(value) && value > 0)
    && segment.offset.every((value) => Number.isFinite(value))
    && segment.orientation.every((value) => Number.isFinite(value))
  ))
  if (!segments.length) {
    return { status: 'no-collision-segments' }
  }

  runtimeObject.updateWorldMatrix(true, false)
  const root = new THREE.Group()
  root.name = node.name || node.id
  root.userData.nodeId = node.id
  root.userData.boundaryWallCollisionProxy = true
  root.matrixAutoUpdate = false
  root.matrix.copy(runtimeObject.matrixWorld)
  root.matrixWorld.copy(root.matrix)

  const meshes: THREE.Mesh[] = []
  const geometries: THREE.BoxGeometry[] = []
  segments.forEach((segment, index) => {
    const [halfWidth, halfHeight, halfThickness] = segment.halfExtents
    const geometry = new THREE.BoxGeometry(
      halfWidth * 2,
      halfHeight * 2,
      halfThickness * 2,
    )
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    const mesh = new THREE.Mesh(geometry, COLLISION_PROXY_MATERIAL)
    mesh.name = `BoundaryWallCollisionMesh/${index}`
    mesh.position.fromArray(segment.offset)
    mesh.quaternion.fromArray(segment.orientation).normalize()
    mesh.frustumCulled = false
    mesh.userData.boundaryWallCollisionProxy = true
    mesh.userData[CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = {
      halfExtents: [halfWidth, halfHeight, halfThickness],
    }
    root.add(mesh)
    meshes.push(mesh)
    geometries.push(geometry)
  })
  root.updateMatrixWorld(true)

  return {
    status: 'created',
    proxy: {
      root,
      meshes,
      geometries,
    },
  }
}
