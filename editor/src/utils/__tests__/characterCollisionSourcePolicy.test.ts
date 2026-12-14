import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  RIGIDBODY_COMPONENT_TYPE,
} from '@schema/components'
import {
  collectCharacterCollisionSourceNodeIds,
  resolveCharacterCollisionSource,
} from '@schema/characterCollisionSourcePolicy'

function createNode(options: {
  id?: string
  dynamicType?: 'Wall' | 'Floor' | 'Road' | 'Region' | 'ModelCollision'
  components?: SceneNode['components']
  children?: SceneNode[]
} = {}): SceneNode {
  return {
    id: options.id ?? 'policy-node',
    name: 'Policy Node',
    nodeType: 'Group',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    sourceAssetId: 'ordinary-model',
    ...(options.dynamicType ? { dynamicMesh: { type: options.dynamicType } } : {}),
    components: options.components ?? {},
    children: options.children ?? [],
  } as SceneNode
}

function component(type: string, props: Record<string, unknown> = {}, enabled = true) {
  return {
    id: `${type}-component`,
    type,
    enabled,
    props,
  }
}

describe('character collision source policy', () => {
  it('does not treat ordinary imported render meshes as implicit collision', () => {
    expect(resolveCharacterCollisionSource(createNode())).toBe('none')
    expect(collectCharacterCollisionSourceNodeIds([createNode()])).toEqual([])
  })

  it.each(['Wall', 'Floor', 'Road'] as const)('keeps %s dynamic meshes collidable', (type) => {
    expect(resolveCharacterCollisionSource(createNode({ dynamicType: type }))).toBe('builtInShape')
  })

  it('keeps built-in component sources collidable without dynamic mesh data', () => {
    expect(resolveCharacterCollisionSource(createNode({
      components: { wall: component('wall') },
    }))).toBe('builtInShape')
    expect(resolveCharacterCollisionSource(createNode({
      components: { floor: component('floor') },
    }))).toBe('builtInShape')
    expect(resolveCharacterCollisionSource(createNode({
      components: { road: component('road') },
    }))).toBe('builtInShape')
  })

  it('recognizes explicit proxy and authored collision sources', () => {
    expect(resolveCharacterCollisionSource(createNode({
      components: {
        [COLLIDER_MESH_COMPONENT_TYPE]: component(COLLIDER_MESH_COMPONENT_TYPE),
      },
    }))).toBe('colliderMesh')
    expect(resolveCharacterCollisionSource(createNode({
      components: {
        [RIGIDBODY_COMPONENT_TYPE]: component(RIGIDBODY_COMPONENT_TYPE, { bodyType: 'STATIC' }),
      },
    }))).toBe('staticRigidbody')
    expect(resolveCharacterCollisionSource(createNode({
      components: { modelCollision: component('modelCollision') },
    }))).toBe('modelCollision')
    expect(resolveCharacterCollisionSource(createNode({
      components: { boundaryWall: component('boundaryWall') },
    }))).toBe('boundaryWall')
  })

  it('keeps ground collision sources on the sampler path', () => {
    const kind = resolveCharacterCollisionSource(createNode({
      components: { groundCollisionSource: component('groundCollisionSource') },
    }))
    expect(kind).toBe('groundSampler')
    expect(collectCharacterCollisionSourceNodeIds([
      createNode({
        components: { groundCollisionSource: component('groundCollisionSource') },
      }),
    ])).toEqual([])
  })

  it('keeps a built-in floor mesh collidable when it also owns a ground collision source', () => {
    const floor = createNode({
      id: 'upper-floor',
      dynamicType: 'Floor',
      components: {
        floor: component('floor'),
        groundCollisionSource: component('groundCollisionSource'),
      },
    })

    expect(resolveCharacterCollisionSource(floor)).toBe('builtInShape')
    expect(collectCharacterCollisionSourceNodeIds([floor])).toEqual(['upper-floor'])
  })

  it('only makes Region collidable when an explicit collider component is enabled', () => {
    expect(resolveCharacterCollisionSource(createNode({ dynamicType: 'Region' }))).toBe('none')
    expect(resolveCharacterCollisionSource(createNode({
      dynamicType: 'Region',
      components: {
        [COLLIDER_MESH_COMPONENT_TYPE]: component(COLLIDER_MESH_COMPONENT_TYPE),
      },
    }))).toBe('colliderMesh')
    expect(resolveCharacterCollisionSource(createNode({
      dynamicType: 'Region',
      components: {
        [RIGIDBODY_COMPONENT_TYPE]: component(RIGIDBODY_COMPONENT_TYPE, { bodyType: 'STATIC' }),
      },
    }))).toBe('staticRigidbody')
  })

  it('excludes dynamic and kinematic rigidbodies from non-physics collision', () => {
    expect(resolveCharacterCollisionSource(createNode({
      components: {
        [RIGIDBODY_COMPONENT_TYPE]: component(RIGIDBODY_COMPONENT_TYPE, { bodyType: 'DYNAMIC' }),
      },
    }))).toBe('none')
    expect(resolveCharacterCollisionSource(createNode({
      components: {
        [RIGIDBODY_COMPONENT_TYPE]: component(RIGIDBODY_COMPONENT_TYPE, { bodyType: 'KINEMATIC' }),
      },
    }))).toBe('none')
  })

  it('lets Rigidbody authority override invalid dual Collider Mesh data', () => {
    expect(resolveCharacterCollisionSource(createNode({
      components: {
        [RIGIDBODY_COMPONENT_TYPE]: component(RIGIDBODY_COMPONENT_TYPE, { bodyType: 'DYNAMIC' }),
        [COLLIDER_MESH_COMPONENT_TYPE]: component(COLLIDER_MESH_COMPONENT_TYPE),
      },
    }))).toBe('none')
  })

  it('allows an enabled Collider Mesh when a conflicting Rigidbody is disabled', () => {
    expect(resolveCharacterCollisionSource(createNode({
      components: {
        [RIGIDBODY_COMPONENT_TYPE]: component(RIGIDBODY_COMPONENT_TYPE, { bodyType: 'STATIC' }, false),
        [COLLIDER_MESH_COMPONENT_TYPE]: component(COLLIDER_MESH_COMPONENT_TYPE),
      },
    }))).toBe('colliderMesh')
  })

  it('ignores disabled explicit sources', () => {
    expect(resolveCharacterCollisionSource(createNode({
      components: {
        [COLLIDER_MESH_COMPONENT_TYPE]: component(COLLIDER_MESH_COMPONENT_TYPE, {}, false),
        [RIGIDBODY_COMPONENT_TYPE]: component(RIGIDBODY_COMPONENT_TYPE, { bodyType: 'STATIC' }, false),
        boundaryWall: component('boundaryWall', {}, false),
      },
    }))).toBe('none')
  })

  it('collects explicit mesh sources across a subtree', () => {
    const wall = createNode({ id: 'wall', dynamicType: 'Wall' })
    const ordinary = createNode({ id: 'ordinary' })
    const collider = createNode({
      id: 'collider',
      components: {
        [COLLIDER_MESH_COMPONENT_TYPE]: component(COLLIDER_MESH_COMPONENT_TYPE),
      },
    })
    expect(collectCharacterCollisionSourceNodeIds([
      createNode({ id: 'root', children: [wall, ordinary, collider] }),
    ]).sort()).toEqual(['collider', 'wall'])
  })
})
