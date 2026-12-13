import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import { createCapsuleCollisionWorld } from '@schema/capsuleCollision'
import {
  COLLISION_ONLY_LAYER,
  createImportedModelCollisionMeshProxyForNode,
  createModelCollisionMeshProxyForNode,
  disposeImportedModelCollisionMeshProxy,
} from '@schema/importedModelCollisionMesh'

function createModelNode(
  id: string,
  options: {
    instanceLayout?: Record<string, unknown>
    components?: SceneNode['components']
  } = {},
): SceneNode {
  return {
    id,
    name: '扶手栏杆.glb',
    nodeType: 'Group',
    sourceAssetId: 'shared-railing-asset',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    visible: true,
    children: [],
    components: options.components ?? {},
    ...(options.instanceLayout ? { instanceLayout: options.instanceLayout } : {}),
  } as SceneNode
}

function createRailModel(): {
  root: THREE.Group
  geometry: THREE.BufferGeometry
} {
  const root = new THREE.Group()
  root.name = '扶手栏杆.glb'
  const geometry = new THREE.BoxGeometry(4, 2, 0.08)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
  mesh.name = 'RailMesh'
  root.add(mesh)
  root.updateMatrixWorld(true)
  return { root, geometry }
}

function resolveAcrossRail(
  world: ReturnType<typeof createCapsuleCollisionWorld>,
  approachSign: 1 | -1,
): THREE.Vector3 {
  const object = new THREE.Object3D()
  object.position.set(0, 1, approachSign * 1.2)
  object.updateMatrixWorld(true)
  const capsule = {
    radius: 0.35,
    segment: new THREE.Line3(
      new THREE.Vector3(0, -0.5, 0),
      new THREE.Vector3(0, 0.5, 0),
    ),
  }

  for (let index = 0; index < 100; index += 1) {
    object.position.z -= approachSign * 0.04
    object.updateMatrixWorld(true)
    const hits = world.resolveCapsule(object, capsule)
    for (const hit of hits) {
      object.position.addScaledVector(hit.normal, hit.depth)
    }
    object.updateMatrixWorld(true)
  }
  return object.position.clone()
}

describe('imported model collision mesh fallback', () => {
  it('shares source geometry without combining separate nodes into one obstacle', () => {
    const model = createRailModel()
    const world = createCapsuleCollisionWorld()
    const nodes = [-3, 3].map((x, index) => {
      const runtimeObject = new THREE.Object3D()
      runtimeObject.position.set(x, 1, 0)
      runtimeObject.updateMatrixWorld(true)
      const result = createImportedModelCollisionMeshProxyForNode({
        node: createModelNode(`railing-${index}`),
        runtimeObject,
        modelObject: model.root,
        templateBoundingBox: new THREE.Box3().setFromObject(model.root),
      })
      expect(result.status).toBe('created')
      if (result.status !== 'created') {
        throw new Error('Expected imported model collision proxy')
      }
      result.proxy.meshes.forEach((mesh) => {
        expect(mesh.geometry).toBe(model.geometry)
        expect(mesh.layers.isEnabled(COLLISION_ONLY_LAYER)).toBe(true)
        world.addMesh(mesh)
      })
      return result.proxy
    })

    expect(nodes).toHaveLength(2)
    expect(nodes[0]).not.toBe(nodes[1])
    expect(world.meshCount()).toBe(2)

    const object = new THREE.Object3D()
    object.position.set(0, 1, 0.3)
    object.updateMatrixWorld(true)
    const capsule = {
      radius: 0.35,
      segment: new THREE.Line3(
        new THREE.Vector3(0, -0.5, 0),
        new THREE.Vector3(0, 0.5, 0),
      ),
    }
    expect(world.resolveCapsule(object, capsule)).toHaveLength(0)

    object.position.x = 3
    object.updateMatrixWorld(true)
    expect(world.resolveCapsule(object, capsule).length).toBeGreaterThan(0)
  })

  it('preserves the active instance layout and erased indices', () => {
    const model = createRailModel()
    const runtimeObject = new THREE.Object3D()
    runtimeObject.updateMatrixWorld(true)
    const layout = {
      mode: 'grid',
      countX: 2,
      countY: 1,
      countZ: 1,
      spacingX: 1,
      spacingY: 0,
      spacingZ: 0,
      basisMode: 'axis',
      forwardLocal: { x: 0, y: 0, z: 1 },
      upLocal: { x: 0, y: 1, z: 0 },
      rollDegrees: 0,
      erasedIndices: [1],
    }
    const result = createImportedModelCollisionMeshProxyForNode({
      node: createModelNode('railing-layout', { instanceLayout: layout }),
      runtimeObject,
      modelObject: model.root,
      templateBoundingBox: new THREE.Box3().setFromObject(model.root),
    })

    expect(result.status).toBe('created')
    if (result.status !== 'created') {
      throw new Error('Expected imported model collision proxy')
    }
    expect(result.proxy.meshes).toHaveLength(1)

    const fullLayoutRuntime = new THREE.Object3D()
    fullLayoutRuntime.updateMatrixWorld(true)
    const fullLayoutResult = createImportedModelCollisionMeshProxyForNode({
      node: createModelNode('railing-layout-full', {
        instanceLayout: { ...layout, erasedIndices: [] },
      }),
      runtimeObject: fullLayoutRuntime,
      modelObject: model.root,
      templateBoundingBox: new THREE.Box3().setFromObject(model.root),
    })
    if (fullLayoutResult.status !== 'created') {
      throw new Error('Expected full imported model collision proxy')
    }
    expect(fullLayoutResult.proxy.meshes).toHaveLength(2)
    const positions = fullLayoutResult.proxy.meshes.map((mesh) => (
      mesh.getWorldPosition(new THREE.Vector3()).x
    ))
    expect(positions[0]).not.toBeCloseTo(positions[1]!, 5)
  })

  it('does not create collision proxies for hidden objects', () => {
    const model = createRailModel()
    const runtimeObject = new THREE.Object3D()
    runtimeObject.visible = false
    runtimeObject.updateMatrixWorld(true)
    const result = createImportedModelCollisionMeshProxyForNode({
      node: createModelNode('hidden-railing'),
      runtimeObject,
      modelObject: model.root,
      templateBoundingBox: new THREE.Box3().setFromObject(model.root),
    })

    expect(result).toEqual({ status: 'hidden' })
    expect(runtimeObject.children).toHaveLength(0)
  })

  it('solidifies thin imported meshes without replacing wider geometry', () => {
    const model = createRailModel()
    const runtimeObject = new THREE.Object3D()
    runtimeObject.updateMatrixWorld(true)
    const result = createImportedModelCollisionMeshProxyForNode({
      node: createModelNode('thin-solid-railing'),
      runtimeObject,
      modelObject: model.root,
      templateBoundingBox: new THREE.Box3().setFromObject(model.root),
      solidifyThinMeshes: true,
      thinMeshesOnly: true,
    })

    expect(result.status).toBe('created')
    if (result.status !== 'created') {
      throw new Error('Expected thin collision proxy')
    }
    expect(result.proxy.meshes).toHaveLength(1)
    const geometry = result.proxy.meshes[0]!.geometry
    expect(geometry).not.toBe(model.geometry)
    geometry.computeBoundingBox()
    const size = geometry.boundingBox!.getSize(new THREE.Vector3())
    expect(Math.min(size.x, size.y, size.z)).toBeCloseTo(0.12, 5)

    const wideObject = new THREE.Group()
    const wideMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshBasicMaterial(),
    )
    wideObject.add(wideMesh)
    wideObject.updateMatrixWorld(true)
    const wideRuntime = new THREE.Object3D()
    wideRuntime.updateMatrixWorld(true)
    const wideResult = createImportedModelCollisionMeshProxyForNode({
      node: createModelNode('wide-model'),
      runtimeObject: wideRuntime,
      modelObject: wideObject,
      templateBoundingBox: new THREE.Box3().setFromObject(wideObject),
      solidifyThinMeshes: true,
      thinMeshesOnly: true,
    })
    expect(wideResult).toEqual({ status: 'missing-meshes' })
  })

  it('blocks a capsule from both sides of a thin imported rail', () => {
    const model = createRailModel()
    const runtimeObject = new THREE.Object3D()
    runtimeObject.position.y = 1
    runtimeObject.updateMatrixWorld(true)
    const result = createImportedModelCollisionMeshProxyForNode({
      node: createModelNode('thin-railing'),
      runtimeObject,
      modelObject: model.root,
      templateBoundingBox: new THREE.Box3().setFromObject(model.root),
    })
    if (result.status !== 'created') {
      throw new Error('Expected imported model collision proxy')
    }
    const world = createCapsuleCollisionWorld()
    result.proxy.meshes.forEach((mesh) => world.addMesh(mesh))

    const positiveSide = resolveAcrossRail(world, 1)
    const negativeSide = resolveAcrossRail(world, -1)

    expect(positiveSide.z).toBeGreaterThan(0.3)
    expect(negativeSide.z).toBeLessThan(-0.3)
  })

  it('uses authored model collision faces before visual geometry', () => {
    const runtimeObject = new THREE.Object3D()
    runtimeObject.position.y = 1
    runtimeObject.updateMatrixWorld(true)
    const node = createModelNode('authored-collision', {
      components: {
        modelCollision: {
          id: 'model-collision',
          type: 'modelCollision',
          enabled: true,
          props: {
            defaultThickness: 0.05,
            faces: [{
              id: 'face-1',
              vertices: [
                { x: -2, y: -1, z: 0 },
                { x: 2, y: -1, z: 0 },
                { x: 0, y: 1, z: 0 },
              ],
            }],
          },
        },
      },
    })
    const result = createModelCollisionMeshProxyForNode({ node, runtimeObject })

    expect(result.status).toBe('created')
    if (result.status !== 'created') {
      throw new Error('Expected authored model collision proxy')
    }
    expect(result.proxy.meshes).toHaveLength(1)
    expect(result.proxy.root.userData.nodeId).toBe(node.id)
    expect(result.proxy.meshes[0]!.layers.isEnabled(COLLISION_ONLY_LAYER)).toBe(true)
    disposeImportedModelCollisionMeshProxy(result.proxy)
    expect(runtimeObject.children).toHaveLength(0)
  })
})
