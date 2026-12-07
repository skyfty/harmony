import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VIEW_POINT_COMPONENT_TYPE } from '@schema/components'
import {
  CAMERA_SHOT_PRESETS,
  applyCameraShotPreset,
  type CameraShotPresetId,
} from '@/utils/cameraShotPresets'
import { useSceneStore } from '@/stores/sceneStore'

function createTarget(
  store: ReturnType<typeof useSceneStore>,
  position = { x: 0, y: 1, z: 0 },
) {
  return store.addSceneNode({
    nodeType: 'Group',
    object: new THREE.Group(),
    name: 'Preset Target',
    position,
  })
}

describe('Camera Shot presets', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'camera-shot-preset-test'
    store.currentSceneMeta = {
      name: 'Camera Shot Preset Test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'camera-shot-test-project',
    }
    store.isSceneReady = true
    store.camera = {
      position: { x: 8, y: 5, z: 8 },
      target: { x: 0, y: 1, z: 0 },
      fov: 60,
    }
  })

  it('publishes all seven director presets', () => {
    expect(CAMERA_SHOT_PRESETS.map((preset) => preset.id)).toEqual([
      'pushIn',
      'pullOut',
      'orbit',
      'craneUp',
      'reveal',
      'trackingFollow',
      'dollyZoom',
    ])
  })

  it.each(CAMERA_SHOT_PRESETS.map((preset) => preset.id))(
    'creates editable View Point keyframes for %s',
    (presetId: CameraShotPresetId) => {
      const store = useSceneStore()
      const target = createTarget(store)
      const params = applyCameraShotPreset({
        store,
        presetId,
        targetNodeId: target!.id,
        behaviorName: `${presetId} Test`,
      })
      expect(params).not.toBeNull()
      expect(params!.keyframes.length).toBeGreaterThanOrEqual(2)
      expect(params!.segments).toHaveLength(params!.keyframes.length - 1)
      expect(params!.opening).toEqual({
        mode: 'cut',
        durationSeconds: 0,
        easing: 'linear',
      })
      for (const keyframe of params!.keyframes) {
        const node = store.getNodeById(keyframe.viewPointNodeId)
        expect(node?.components?.[VIEW_POINT_COMPONENT_TYPE]).toBeTruthy()
      }
      if (presetId === 'trackingFollow') {
        expect(params!.keyframes.every((keyframe) => keyframe.lookAtMode === 'node')).toBe(true)
        expect(params!.keyframes.every((keyframe) => keyframe.lookAtNodeId === target!.id)).toBe(true)
      }
    },
  )

  it('parents the tracking preset keyframe group to the moving target', () => {
    const store = useSceneStore()
    const target = createTarget(store)
    store.setSelection([target!.id], { primaryId: target!.id })
    applyCameraShotPreset({
      store,
      presetId: 'trackingFollow',
      targetNodeId: target!.id,
      behaviorName: 'Tracking Test',
    })
    expect(store.selectedNodeId).toBe(target!.id)
    const refreshedTarget = store.getNodeById(target!.id)
    expect(refreshedTarget?.children?.some((child) => child.name === 'Tracking Test Keyframes')).toBe(true)
  })
})
