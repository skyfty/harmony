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
  const branches: Array<Record<string, any>> = []
  const routeBranches: Array<Record<string, any>> = []
  const extensions: Array<Record<string, any>> = []
  const activeBuildTool = ref<any>('guideRoute')
  const tool = createGuideRouteBuildTool({
    activeBuildTool,
    sceneStore: {
      nodes: [{ id: 'route-parent' }],
      createGuideRouteNode(payload: Record<string, any>) {
        created.push(payload)
        return { id: 'route-1' }
      },
      createGuideRouteBranchFromStop(payload: Record<string, any>) {
        branches.push(payload)
        return { id: 'branch-1' }
      },
      createGuideRouteBranchFromRoute(payload: Record<string, any>) {
        routeBranches.push(payload)
        return { id: 'route-branch-1' }
      },
      extendGuideRouteFromEndpoint(nodeId: string, payload: Record<string, any>) {
        extensions.push({ nodeId, ...payload })
        return true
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
  return { activeBuildTool, branches, created, extensions, routeBranches, tool }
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
    expect(created[0]!.stops).toBeUndefined()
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

  it('uses the session as the only drawing-mode authority', () => {
    const { branches, created, tool } = createTool()

    expect(tool.sessionMode.value).toBeNull()
    tool.beginBranch({
      nodeId: 'route-parent',
      stopId: 'stop-1',
      point: new THREE.Vector3(0, 0, 0),
      surfaceProviderNodeId: null,
    })
    expect(tool.getSession()?.mode).toBe('branch')
    expect(tool.sessionMode.value).toBe('branch')

    tool.handlePointerUp(pointerUp(12, 20))
    tool.handlePointerUp(pointerUp(12, 30))
    expect(branches).toHaveLength(1)
    expect(branches[0]).toMatchObject({
      parentRouteNodeId: 'route-parent',
      stopId: 'stop-1',
    })
    expect(branches[0]!.stops).toBeUndefined()
    expect(created).toHaveLength(0)
    expect(tool.sessionMode.value).toBeNull()

    tool.beginNewRoute()
    expect(tool.getSession()?.mode).toBe('new')
    expect(tool.sessionMode.value).toBe('new')
    tool.handlePointerUp(pointerUp(2, 40))
    tool.handlePointerUp(pointerUp(12, 60))
    tool.handlePointerUp(pointerUp(12, 70))
    expect(created).toHaveLength(1)
    expect(created[0]!.stops).toBeUndefined()
    expect(branches).toHaveLength(1)
  })

  it('keeps endpoint extension explicit and supports canceling a draft', () => {
    const { extensions, tool } = createTool()

    tool.beginExtension({
      nodeId: 'route-parent',
      endpoint: 'end',
      point: new THREE.Vector3(0, 0, 0),
      surfaceProviderNodeId: null,
    })
    expect(tool.sessionMode.value).toBe('extension')
    tool.handlePointerUp(pointerUp(12, 20))
    tool.handlePointerUp(pointerUp(12, 30))
    expect(extensions).toHaveLength(1)
    expect(extensions[0]).toMatchObject({
      nodeId: 'route-parent',
      endpoint: 'end',
    })
    expect(tool.sessionMode.value).toBeNull()

    tool.beginBranch({
      nodeId: 'route-parent',
      stopId: 'stop-1',
      point: new THREE.Vector3(0, 0, 0),
      surfaceProviderNodeId: null,
    })
    expect(tool.cancel()).toBe(true)
    expect(tool.getSession()).toBeNull()
    expect(tool.sessionMode.value).toBeNull()
  })

  it('creates a branch anchored at a clicked point on an existing route', () => {
    const { created, routeBranches, tool } = createTool()

    tool.beginBranchFromRoute({
      nodeId: 'road-guide-route',
      legId: 'road-leg-1',
      anchor: { x: 20, y: 6, z: -3 },
      anchorIndex: null,
      surfaceProviderNodeId: 'terrain',
    })
    expect(tool.getSession()).toMatchObject({
      mode: 'branch',
      targetNodeId: 'road-guide-route',
      branchStopId: null,
      branchRouteAnchor: {
        legId: 'road-leg-1',
        anchor: { x: 20, y: 6, z: -3 },
        anchorIndex: null,
      },
    })

    tool.handlePointerUp(pointerUp(12, 20))
    tool.handlePointerUp(pointerUp(12, 30))

    expect(routeBranches).toHaveLength(1)
    expect(routeBranches[0]).toMatchObject({
      parentRouteNodeId: 'road-guide-route',
      legId: 'road-leg-1',
      anchor: { x: 20, y: 6, z: -3 },
      anchorIndex: null,
      points: [
        { x: 20, y: 6, z: -3 },
        { x: 12, y: 0, z: 0 },
      ],
    })
    expect(created).toHaveLength(0)
    expect(tool.sessionMode.value).toBeNull()
  })
})
