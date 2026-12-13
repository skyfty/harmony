import * as THREE from 'three'
import type { SceneNode } from './core'
import {
  buildInstanceLayoutLocalMatrices,
  clampSceneNodeInstanceLayout,
  type SceneNodeInstanceLayout,
} from './instanceLayout'
import {
  resolveModelCollisionComponentPropsFromNode,
  type ModelCollisionComponentProps,
} from './components'
import { resolveModelCollisionFaceSegments } from './physicsShapeResolvers'
import { buildRigidbodyCollisionGeometry } from './rigidbodyCollisionMesh'

/**
 * Collision-only geometry must not leak into gameplay or editor rendering.
 * Camera layers normally use layer 0, so an otherwise-visible proxy on this
 * layer still participates in collision while remaining invisible.
 */
export const COLLISION_ONLY_LAYER = 31

const COLLISION_ONLY_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x00ffff,
  side: THREE.DoubleSide,
})
const MIN_SOLID_COLLISION_THICKNESS = 0.12
const THIN_GEOMETRY_RATIO = 0.25
const thinCollisionGeometryCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()

export type ImportedModelCollisionMeshProxy = {
  root: THREE.Group
  meshes: THREE.Mesh[]
  ownedGeometries: THREE.BufferGeometry[]
  nodeId: string
}

export type ImportedModelCollisionMeshProxyResult =
  | {
      status: 'created'
      proxy: ImportedModelCollisionMeshProxy
    }
  | {
      status: 'hidden' | 'excluded' | 'missing-model' | 'missing-meshes'
    }

type SceneNodeWithInstanceLayout = SceneNode & {
  instanceLayout?: SceneNodeInstanceLayout | null
}

function isEffectivelyVisible(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object
  while (current) {
    if (!current.visible) {
      return false
    }
    current = current.parent
  }
  return true
}

function createCollisionRoot(node: SceneNode, runtimeObject: THREE.Object3D): THREE.Group {
  const root = new THREE.Group()
  root.name = `${node.name || node.id}::Collision`
  root.userData.nodeId = node.id
  root.userData.importedModelCollisionProxy = true
  root.layers.set(COLLISION_ONLY_LAYER)
  runtimeObject.add(root)
  return root
}

function prepareCollisionMesh(mesh: THREE.Mesh, node: SceneNode): void {
  mesh.name = `${node.name || node.id}::CollisionMesh`
  mesh.material = COLLISION_ONLY_MATERIAL
  mesh.layers.set(COLLISION_ONLY_LAYER)
  mesh.castShadow = false
  mesh.receiveShadow = false
  mesh.frustumCulled = false
  mesh.userData = {
    ...(mesh.userData ?? {}),
    nodeId: node.id,
    importedModelCollisionProxy: true,
  }
}

function getActiveInstanceMatrices(
  node: SceneNodeWithInstanceLayout,
  templateBoundingBox: THREE.Box3 | null | undefined,
): THREE.Matrix4[] {
  const layout = clampSceneNodeInstanceLayout(node.instanceLayout ?? { mode: 'single' })
  const { localMatrices } = buildInstanceLayoutLocalMatrices(layout, templateBoundingBox)
  if (layout.mode !== 'grid' || layout.erasedIndices.length === 0) {
    return localMatrices
  }
  const erased = new Set(layout.erasedIndices)
  return localMatrices.filter((_matrix, index) => !erased.has(index))
}

export function isThinCollisionGeometry(
  geometry: THREE.BufferGeometry,
): boolean {
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  if (!bounds || bounds.isEmpty()) {
    return false
  }
  const size = bounds.getSize(new THREE.Vector3())
  const dimensions = [
    { axis: 'x' as const, value: size.x },
    { axis: 'y' as const, value: size.y },
    { axis: 'z' as const, value: size.z },
  ].sort((left, right) => left.value - right.value)
  const thickness = dimensions[0]?.value ?? 0
  const middle = dimensions[1]?.value ?? 0
  if (
    thickness <= 1e-6
    || thickness > Math.max(MIN_SOLID_COLLISION_THICKNESS, middle * THIN_GEOMETRY_RATIO)
  ) {
    return false
  }
  return true
}

function resolveThinCollisionGeometry(
  geometry: THREE.BufferGeometry,
): THREE.BufferGeometry | null {
  if (!isThinCollisionGeometry(geometry)) {
    return null
  }
  const bounds = geometry.boundingBox!
  const size = bounds.getSize(new THREE.Vector3())
  const dimensions = [
    { axis: 'x' as const, value: size.x },
    { axis: 'y' as const, value: size.y },
    { axis: 'z' as const, value: size.z },
  ].sort((left, right) => left.value - right.value)
  const cached = thinCollisionGeometryCache.get(geometry)
  if (cached) {
    return cached
  }
  const dimensionsMap = {
    x: Math.max(size.x, MIN_SOLID_COLLISION_THICKNESS),
    y: Math.max(size.y, MIN_SOLID_COLLISION_THICKNESS),
    z: Math.max(size.z, MIN_SOLID_COLLISION_THICKNESS),
  }
  dimensionsMap[dimensions[0]!.axis] = Math.max(
    MIN_SOLID_COLLISION_THICKNESS,
    dimensions[0]!.value,
  )
  const box = new THREE.BoxGeometry(
    dimensionsMap.x,
    dimensionsMap.y,
    dimensionsMap.z,
  )
  const center = bounds.getCenter(new THREE.Vector3())
  box.translate(center.x, center.y, center.z)
  box.computeBoundingBox()
  box.computeBoundingSphere()
  thinCollisionGeometryCache.set(geometry, box)
  return box
}

function createProxyResult(
  node: SceneNode,
  root: THREE.Group,
  meshes: THREE.Mesh[],
  ownedGeometries: THREE.BufferGeometry[] = [],
): ImportedModelCollisionMeshProxyResult | null {
  if (!meshes.length) {
    root.removeFromParent()
    return null
  }
  return {
    status: 'created',
    proxy: {
      root,
      meshes,
      ownedGeometries,
      nodeId: node.id,
    },
  }
}

/**
 * Creates collision triangles from authored Model Collision Faces. These are
 * authoritative over visual render geometry and remain available even when a
 * model instance has no per-node render meshes.
 */
export function createModelCollisionMeshProxyForNode(params: {
  node: SceneNode
  runtimeObject: THREE.Object3D
}): ImportedModelCollisionMeshProxyResult {
  const { node, runtimeObject } = params
  const component = node.components?.modelCollision
  if (component?.enabled === false) {
    return { status: 'excluded' }
  }
  const props: ModelCollisionComponentProps | null = resolveModelCollisionComponentPropsFromNode(node)
  if (!props?.faces.length) {
    return { status: 'missing-meshes' }
  }
  if (!isEffectivelyVisible(runtimeObject)) {
    return { status: 'hidden' }
  }
  if (
    node.userData?.collisionExcluded === true
    || runtimeObject.userData?.collisionExcluded === true
  ) {
    return { status: 'excluded' }
  }

  const root = createCollisionRoot(node, runtimeObject)
  const meshes: THREE.Mesh[] = []
  const ownedGeometries: THREE.BufferGeometry[] = []
  const segments = resolveModelCollisionFaceSegments({
    type: 'ModelCollision',
    faces: props.faces,
    defaultThickness: props.defaultThickness,
  })
  for (const segment of segments) {
    const built = buildRigidbodyCollisionGeometry({
      shape: segment.shape,
      scale: new THREE.Vector3(1, 1, 1),
    })
    if (!built) {
      continue
    }
    const mesh = new THREE.Mesh(built.geometry, COLLISION_ONLY_MATERIAL)
    mesh.position.copy(built.offset)
    prepareCollisionMesh(mesh, node)
    root.add(mesh)
    meshes.push(mesh)
    ownedGeometries.push(built.geometry)
  }
  const result = createProxyResult(node, root, meshes, ownedGeometries)
  return result ?? { status: 'missing-meshes' }
}

/**
 * Reconstructs collision triangles from the cached source GLB when runtime
 * instancing has replaced the node's render meshes with a shared proxy.
 *
 * Geometry is shared with the cached model. Only lightweight Mesh objects and
 * instance transforms are created, so BVH caches remain shared across all
 * nodes using the same asset.
 */
export function createImportedModelCollisionMeshProxyForNode(params: {
  node: SceneNode
  runtimeObject: THREE.Object3D
  modelObject: THREE.Object3D | null
  templateBoundingBox?: THREE.Box3 | null
  solidifyThinMeshes?: boolean
  thinMeshesOnly?: boolean
}): ImportedModelCollisionMeshProxyResult {
  const {
    node,
    runtimeObject,
    modelObject,
    templateBoundingBox,
    solidifyThinMeshes = false,
    thinMeshesOnly = false,
  } = params
  if (!isEffectivelyVisible(runtimeObject)) {
    return { status: 'hidden' }
  }
  if (!modelObject) {
    return { status: 'missing-model' }
  }
  if (
    node.userData?.collisionExcluded === true
    || runtimeObject.userData?.collisionExcluded === true
    || modelObject.userData?.collisionExcluded === true
  ) {
    return { status: 'excluded' }
  }

  modelObject.updateWorldMatrix(true, true)
  const inverseModelWorld = modelObject.matrixWorld.clone().invert()
  const sourceMeshes: Array<{
    geometry: THREE.BufferGeometry
    localMatrix: THREE.Matrix4
    name: string
    thinCollision: boolean
  }> = []
  modelObject.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) {
      return
    }
    if (
      child instanceof THREE.InstancedMesh
      || !child.geometry?.getAttribute('position')
      || child.userData?.collisionExcluded === true
      || !isEffectivelyVisible(child)
    ) {
      return
    }
    const thinGeometry = solidifyThinMeshes || thinMeshesOnly
      ? resolveThinCollisionGeometry(child.geometry)
      : null
    if (thinMeshesOnly && !thinGeometry) {
      return
    }
    child.updateWorldMatrix(true, false)
    sourceMeshes.push({
      geometry: thinGeometry ?? child.geometry,
      localMatrix: new THREE.Matrix4().multiplyMatrices(inverseModelWorld, child.matrixWorld),
      name: thinGeometry ? `${child.name}::ThinCollision` : child.name,
      thinCollision: Boolean(thinGeometry),
    })
  })
  if (!sourceMeshes.length) {
    return { status: 'missing-meshes' }
  }

  const instanceMatrices = getActiveInstanceMatrices(
    node as SceneNodeWithInstanceLayout,
    templateBoundingBox,
  )
  const root = createCollisionRoot(node, runtimeObject)
  const meshes: THREE.Mesh[] = []
  for (const instanceMatrix of instanceMatrices) {
    for (const source of sourceMeshes) {
      const mesh = new THREE.Mesh(source.geometry, COLLISION_ONLY_MATERIAL)
      mesh.matrixAutoUpdate = false
      mesh.matrix.copy(instanceMatrix).multiply(source.localMatrix)
      mesh.matrixWorldNeedsUpdate = true
      mesh.name = `${source.name || node.name || node.id}::CollisionMesh`
      prepareCollisionMesh(mesh, node)
      if (source.thinCollision) {
        mesh.userData.thinCollisionSurface = true
      }
      root.add(mesh)
      meshes.push(mesh)
    }
  }
  const result = createProxyResult(node, root, meshes)
  return result ?? { status: 'missing-meshes' }
}

export function disposeImportedModelCollisionMeshProxy(
  proxy: ImportedModelCollisionMeshProxy,
): void {
  proxy.root.removeFromParent()
  proxy.root.clear()
  proxy.ownedGeometries.forEach((geometry) => geometry.dispose())
}
