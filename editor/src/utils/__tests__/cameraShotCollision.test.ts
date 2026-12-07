import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultCameraShotBehaviorParams } from '@schema/behaviors/cameraShotRuntime'
import {
  CAMERA_BLOCKER_COMPONENT_TYPE,
  VIEW_POINT_COMPONENT_TYPE,
} from '@schema/components'
import { getRuntimeObject, useSceneStore } from '@/stores/sceneStore'
import { countCameraShotCollisionRisks } from '@/utils/cameraShotCollision'

describe('Camera Shot collision warnings', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'camera-shot-collision-test'
    store.currentSceneMeta = {
      name: 'Camera Shot Collision Test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'camera-shot-test-project',
    }
    store.isSceneReady = true
    store.camera = {
      position: { x: 0, y: 2, z: 8 },
      target: { x: 0, y: 1, z: 0 },
      fov: 60,
    }
  })

  function createViewPoint(
    store: ReturnType<typeof useSceneStore>,
    name: string,
    position: { x: number; y: number; z: number },
  ) {
    const object = new THREE.Group()
    object.position.set(position.x, position.y, position.z)
    const node = store.addSceneNode({
      nodeType: 'Group',
      object,
      name,
      position,
    })!
    const result = store.addNodeComponent(node.id, VIEW_POINT_COMPONENT_TYPE)
    if (result?.component) {
      store.updateNodeComponentProps(node.id, result.component.id, {
        cameraLocalPositionX: 0,
        cameraLocalPositionY: 0,
        cameraLocalPositionZ: 0,
      })
    }
    return node
  }

  it('reports sampled positions inside Camera Blocker bounds', () => {
    const store = useSceneStore()
    createViewPoint(store, 'Collision Start', { x: 0, y: 2, z: 8 })
    const end = createViewPoint(store, 'Collision End', { x: 8, y: 2, z: 8 })
    const blockerObject = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    )
    blockerObject.position.set(4, 2, 8)
    blockerObject.scale.set(4, 4, 4)
    const blocker = store.addSceneNode({
      nodeType: 'Box',
      object: blockerObject,
      name: 'Collision Blocker',
      position: { x: 4, y: 2, z: 8 },
      scale: { x: 4, y: 4, z: 4 },
      components: {
        [CAMERA_BLOCKER_COMPONENT_TYPE]: {
          id: 'collision-blocker-component',
          type: CAMERA_BLOCKER_COMPONENT_TYPE,
          enabled: true,
          props: {},
        },
      },
    })!
    const start = store.nodes.find((node) => node.name === 'Collision Start')!
    expect(store.getNodeById(blocker.id)?.components?.[CAMERA_BLOCKER_COMPONENT_TYPE]).toBeTruthy()
    const params = createDefaultCameraShotBehaviorParams()
    params.keyframes = [
      {
        viewPointNodeId: start.id,
        holdSeconds: 0,
        lookAtMode: 'viewPoint',
        lookAtNodeId: null,
      },
      {
        viewPointNodeId: end.id,
        holdSeconds: 0,
        lookAtMode: 'viewPoint',
        lookAtNodeId: null,
      },
    ]
    params.segments = [{
      durationSeconds: 2,
      easing: 'linear',
      customBezier: null,
      pathMode: 'linear',
      startControlOffset: { x: 0, y: 0, z: 0 },
      endControlOffset: { x: 0, y: 0, z: 0 },
    }]
    const risks = countCameraShotCollisionRisks(params, {
      camera: store.camera,
      nodes: store.nodes,
      getNodeById: (nodeId) => store.getNodeById(nodeId),
      getRuntimeObject,
    })
    expect(risks).toBeGreaterThan(0)
  })

  it('does not warn when no Camera Blocker intersects the sampled path', () => {
    const store = useSceneStore()
    const start = createViewPoint(store, 'Clear Start', { x: 0, y: 2, z: 8 })
    const end = createViewPoint(store, 'Clear End', { x: 8, y: 2, z: 8 })
    const params = createDefaultCameraShotBehaviorParams()
    params.keyframes[0]!.viewPointNodeId = start.id
    params.keyframes[1]!.viewPointNodeId = end.id
    params.segments[0]!.pathMode = 'linear'
    expect(countCameraShotCollisionRisks(params, {
      camera: store.camera,
      nodes: store.nodes,
      getNodeById: (nodeId) => store.getNodeById(nodeId),
      getRuntimeObject,
    })).toBe(0)
  })
})
