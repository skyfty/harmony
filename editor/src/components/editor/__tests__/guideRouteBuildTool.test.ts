import * as THREE from 'three'
import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { createGuideRouteBuildTool } from '../GuideRouteBuildTool'

function pointerUp(clientX: number, timeStamp: number): PointerEvent {
  return {
    button: 0,
    buttons: 0,
    clientX,
    clientY: 10,
    pointerId: 1,
    timeStamp,
    preventDefault() {},
    stopPropagation() {},
    stopImmediatePropagation() {},
  } as unknown as PointerEvent
}

function createTool() {
  const created: Array<Record<string, any>> = []
  const activeBuildTool = ref<any>('guideRoute')
  const tool = createGuideRouteBuildTool({
    activeBuildTool,
    sceneStore: {
      nodes: [],
      createGuideRouteNode(payload: Record<string, any>) {
        created.push(payload)
        return { id: 'route-1' }
      },
      selectNode() {},
    } as any,
    rootGroup: new THREE.Group(),
    resolveRouteSurfacePlacementPoint: (_event, _options) => ({
      point: new THREE.Vector3(_event.clientX, _event.clientX < 10 ? 4 : 0, 0),
      nodeId: _event.clientX < 10 ? 'top-floor' : 'terrain',
      surfaceProviderNodeId: _event.clientX < 10 ? null : 'terrain',
    }),
    snapPoint: (point) => point,
    isAltOverrideActive: () => false,
    clickDragThresholdPx: 4,
  })
  return { activeBuildTool, created, tool }
}

describe('GuideRouteBuildTool building surfaces', () => {
  it('authors a character route in world space when drawing starts on a floor', () => {
    const { created, tool } = createTool()

    tool.handlePointerUp(pointerUp(2, 1))
    tool.handlePointerUp(pointerUp(12, 20))
    tool.handlePointerUp(pointerUp(12, 30))

    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({
      surfaceProviderNodeId: null,
      travelMode: 'character',
      points: [
        { x: 2, y: 4, z: 0 },
        { x: 12, y: 0, z: 0 },
      ],
    })
  })

  it('keeps terrain-only routes live-sampled by their terrain provider', () => {
    const { created, tool } = createTool()

    tool.handlePointerUp(pointerUp(20, 1))
    tool.handlePointerUp(pointerUp(30, 20))
    tool.handlePointerUp(pointerUp(30, 30))

    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({
      surfaceProviderNodeId: 'terrain',
      travelMode: 'vehicle',
    })
  })
})
