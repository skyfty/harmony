import * as THREE from 'three'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FloorDynamicMesh, WallDynamicMesh } from '@schema/core'
import { applySceneOperations } from '@/agent/operations'
import { queryScene } from '@/agent/query'
import { resolveSceneNodeWorldMatrix, useSceneStore } from '@/stores/sceneStore'

function createPlaneRuntime(width: number, depth: number): THREE.Group {
  const root = new THREE.Group()
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial(),
  )
  plane.rotation.x = -Math.PI / 2
  root.add(plane)
  return root
}

function worldFootprintSize(
  store: ReturnType<typeof useSceneStore>,
  nodeId: string,
  points: Array<{ x: number; z: number }>,
): { size: THREE.Vector3; center: THREE.Vector3 } {
  const matrix = resolveSceneNodeWorldMatrix(store.nodes, nodeId)
  if (!matrix) {
    throw new Error(`Missing world matrix for ${nodeId}`)
  }
  const bounds = new THREE.Box3()
  for (const point of points) {
    bounds.expandByPoint(new THREE.Vector3(point.x, 0, point.z).applyMatrix4(matrix))
  }
  return {
    size: bounds.getSize(new THREE.Vector3()),
    center: bounds.getCenter(new THREE.Vector3()),
  }
}

describe('Agent flat footprint fitting', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const store = useSceneStore()
    store.currentSceneId = 'agent-flat-footprint-test'
    store.currentSceneMeta = {
      name: 'Agent flat footprint test',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectId: 'agent-test-project',
    }
    store.isSceneReady = true
    vi.spyOn(store, 'flushPendingSceneAutoSave').mockResolvedValue(null)
  })

  it('fits Floor and Wall geometry to a reference as one undoable revision', async () => {
    const store = useSceneStore()
    const reference = store.addSceneNode({
      nodeType: 'Group',
      object: createPlaneRuntime(100, 80),
      name: 'Reference footprint',
      position: { x: 40, y: 2, z: -25 },
    })
    const floorVertices: FloorDynamicMesh['vertices'] = [
      [-10, -15],
      [10, -15],
      [10, 15],
      [-10, 15],
    ]
    const floor = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(20, 30),
      name: 'Floor target',
      position: { x: 5, y: 3, z: 7 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      scale: { x: 1.1, y: 1, z: 0.9 },
      dynamicMesh: {
        type: 'Floor',
        vertices: floorVertices,
        thickness: 0.25,
        smooth: 0.2,
        sideUvScale: { x: 2, y: 3 },
      },
    })
    floor.locked = true

    const wallPoints = [
      { x: -12, y: 0, z: -14 },
      { x: 12, y: 0, z: -14 },
      { x: 12, y: 0, z: 14 },
      { x: -12, y: 0, z: 14 },
    ]
    const wallMesh: WallDynamicMesh = {
      type: 'Wall',
      chains: [{ points: wallPoints, closed: true }],
      openings: [{ chainIndex: 0, start: 2, end: 4 }],
      dimensions: { height: 2, width: 0.2, thickness: 0.3 },
    }
    const wall = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(24, 28),
      name: 'Wall target',
      position: { x: -6, y: 1, z: -3 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      dynamicMesh: wallMesh,
    })
    const untouched = store.addSceneNode({
      nodeType: 'Group',
      object: new THREE.Group(),
      name: 'Untouched',
      position: { x: 12, y: 4, z: 18 },
    })
    const untouchedTransform = {
      position: { ...untouched.position },
      rotation: { ...untouched.rotation },
      scale: { ...untouched.scale },
    }
    const transformsBefore = [floor, wall].map((node) => ({
      position: { ...node.position },
      rotation: { ...node.rotation },
      scale: { ...node.scale },
    }))
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    const result = await applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'domain.apply',
        domain: 'builder',
        action: 'fit_flat_footprint',
        args: {
          nodeIds: [floor.id, wall.id],
          referenceNodeId: reference.id,
          preserveCenter: true,
          allowLockedNodes: true,
        },
      }],
    })

    expect(result.afterRevision).toBe(initialRevision + 1)
    expect(store.undoStack).toHaveLength(initialUndoCount + 1)
    expect(result.results[0]).toHaveLength(2)
    expect(store.getNodeById(floor.id)?.locked).toBe(true)
    expect(floor.dynamicMesh).toMatchObject({
      type: 'Floor',
      thickness: 0.25,
      smooth: 0.2,
      sideUvScale: { x: 2, y: 3 },
    })

    const fittedFloor = store.getNodeById(floor.id)?.dynamicMesh as FloorDynamicMesh
    const fittedWall = store.getNodeById(wall.id)?.dynamicMesh as WallDynamicMesh
    expect(fittedWall.dimensions).toEqual(wallMesh.dimensions)
    expect(fittedWall.openings).toHaveLength(1)
    const floorFootprint = worldFootprintSize(
      store,
      floor.id,
      fittedFloor.vertices.map(([x, z]) => ({ x, z })),
    )
    const wallFootprint = worldFootprintSize(
      store,
      wall.id,
      fittedWall.chains[0]!.points,
    )
    expect(floorFootprint.size.x).toBeCloseTo(100, 6)
    expect(floorFootprint.size.z).toBeCloseTo(80, 6)
    expect(wallFootprint.size.x).toBeCloseTo(100, 6)
    expect(wallFootprint.size.z).toBeCloseTo(80, 6)
    expect(floorFootprint.center.x).toBeCloseTo(5, 6)
    expect(floorFootprint.center.z).toBeCloseTo(7, 6)
    expect(wallFootprint.center.x).toBeCloseTo(-6, 6)
    expect(wallFootprint.center.z).toBeCloseTo(-3, 6)
    expect([floor, wall].map((node) => ({
      position: { ...node.position },
      rotation: { ...node.rotation },
      scale: { ...node.scale },
    }))).toEqual(transformsBefore)
    expect({
      position: { ...untouched.position },
      rotation: { ...untouched.rotation },
      scale: { ...untouched.scale },
    }).toEqual(untouchedTransform)

    await store.undo()
    expect((store.getNodeById(floor.id)?.dynamicMesh as FloorDynamicMesh).vertices)
      .toEqual(floorVertices)
    expect((store.getNodeById(wall.id)?.dynamicMesh as WallDynamicMesh).chains[0]?.points)
      .toEqual(wallPoints)
    vi.clearAllTimers()
  })

  it('rolls back an unlocked target when a later target is locked', async () => {
    const store = useSceneStore()
    const reference = store.addSceneNode({
      nodeType: 'Group',
      object: createPlaneRuntime(50, 40),
      name: 'Reference footprint',
    })
    const first = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(10, 10),
      name: 'Unlocked target',
      dynamicMesh: {
        type: 'Floor',
        vertices: [[-5, -5], [5, -5], [5, 5], [-5, 5]],
      },
    })
    const second = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(10, 10),
      name: 'Locked target',
      dynamicMesh: {
        type: 'Floor',
        vertices: [[-5, -5], [5, -5], [5, 5], [-5, 5]],
      },
    })
    second.locked = true
    const firstVerticesBefore = (first.dynamicMesh as FloorDynamicMesh).vertices.map(
      (vertex) => [...vertex],
    )
    const initialRevision = store.sceneRevision
    const initialUndoCount = store.undoStack.length

    await expect(applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'domain.apply',
        domain: 'builder',
        action: 'fit_flat_footprint',
        args: {
          nodeIds: [first.id, second.id],
          referenceNodeId: reference.id,
        },
      }],
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })

    expect(store.sceneRevision).toBe(initialRevision)
    expect(store.undoStack).toHaveLength(initialUndoCount)
    expect((store.getNodeById(first.id)?.dynamicMesh as FloorDynamicMesh).vertices)
      .toEqual(firstVerticesBefore)
    vi.clearAllTimers()
  })

  it('rebuilds rotated Floor and Wall footprints on the reference four corners', async () => {
    const store = useSceneStore()
    const reference = store.addSceneNode({
      nodeType: 'Group',
      object: createPlaneRuntime(100, 80),
      name: 'Reference footprint',
      position: { x: 40, y: 2, z: -25 },
    })
    const floor = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(20, 30),
      name: 'Rotated Floor',
      position: { x: 5, y: 3, z: 7 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      scale: { x: 1.1, y: 1, z: 0.9 },
      dynamicMesh: {
        type: 'Floor',
        vertices: [[-10, 0], [0, -15], [10, 0], [0, 15]],
        thickness: 0.25,
      },
    })
    floor.locked = true
    const wallMesh: WallDynamicMesh = {
      type: 'Wall',
      chains: [{
        closed: true,
        points: [
          { x: -12, y: 0, z: -14 },
          { x: 12, y: 0, z: -14 },
          { x: 12, y: 0, z: 14 },
          { x: -12, y: 0, z: 14 },
        ],
      }],
      openings: [{ chainIndex: 0, start: 1, end: 3 }],
      dimensions: { height: 2, width: 0.2, thickness: 0.3 },
    }
    const wall = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(24, 28),
      name: 'Rotated Wall',
      position: { x: -6, y: 1, z: -3 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      dynamicMesh: wallMesh,
    })
    const transformsBefore = [floor, wall].map((node) => ({
      position: { ...node.position },
      rotation: { ...node.rotation },
      scale: { ...node.scale },
    }))
    const floorVerticesBefore = (floor.dynamicMesh as FloorDynamicMesh).vertices.map(
      (vertex) => [...vertex],
    )
    const wallPointsBefore = wallMesh.chains[0]!.points.map((point) => ({ ...point }))
    const initialRevision = store.sceneRevision

    const result = await applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'domain.apply',
        domain: 'builder',
        action: 'align_flat_footprint',
        args: {
          nodeIds: [floor.id, wall.id],
          referenceNodeId: reference.id,
          allowLockedNodes: true,
        },
      }],
    })

    expect(result.afterRevision).toBe(initialRevision + 1)
    expect(store.getNodeById(floor.id)?.locked).toBe(true)
    expect([floor, wall].map((node) => ({
      position: { ...node.position },
      rotation: { ...node.rotation },
      scale: { ...node.scale },
    }))).toEqual(transformsBefore)

    const fittedFloor = store.getNodeById(floor.id)?.dynamicMesh as FloorDynamicMesh
    const fittedWall = store.getNodeById(wall.id)?.dynamicMesh as WallDynamicMesh
    expect(fittedFloor.vertices).toHaveLength(4)
    expect(fittedWall.chains).toHaveLength(1)
    expect(fittedWall.chains[0]?.closed).toBe(true)
    expect(fittedWall.chains[0]?.points).toHaveLength(4)
    expect(fittedWall.dimensions).toEqual(wallMesh.dimensions)
    expect(fittedWall.openings).toHaveLength(1)
    const floorFootprint = worldFootprintSize(
      store,
      floor.id,
      fittedFloor.vertices.map(([x, z]) => ({ x, z })),
    )
    const wallFootprint = worldFootprintSize(
      store,
      wall.id,
      fittedWall.chains[0]!.points,
    )
    expect(floorFootprint.size.x).toBeCloseTo(100, 6)
    expect(floorFootprint.size.z).toBeCloseTo(80, 6)
    expect(wallFootprint.size.x).toBeCloseTo(99.7, 6)
    expect(wallFootprint.size.z).toBeCloseTo(79.7, 6)
    expect(floorFootprint.center.x).toBeCloseTo(40, 6)
    expect(floorFootprint.center.z).toBeCloseTo(-25, 6)
    expect(wallFootprint.center.x).toBeCloseTo(40, 6)
    expect(wallFootprint.center.z).toBeCloseTo(-25, 6)

    const wallQuery = queryScene(store, {
      nodeId: wall.id,
      includeGeometry: true,
    })
    expect(wallQuery.nodes[0]?.geometry?.worldWallChains?.[0]?.points).toHaveLength(4)

    await store.undo()
    expect((store.getNodeById(floor.id)?.dynamicMesh as FloorDynamicMesh).vertices)
      .toEqual(floorVerticesBefore)
    expect((store.getNodeById(wall.id)?.dynamicMesh as WallDynamicMesh).chains[0]?.points)
      .toEqual(wallPointsBefore)
    vi.clearAllTimers()
  })

  it('uses the actual rotated Region corners instead of an axis-aligned box', async () => {
    const store = useSceneStore()
    const reference = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(80, 60),
      name: 'Rotated Region reference',
      position: { x: 12, y: 2, z: -8 },
      rotation: { x: 0, y: Math.PI / 4, z: 0 },
      dynamicMesh: {
        type: 'Region',
        vertices: [[-40, -25], [40, -25], [40, 25], [-40, 25]],
      },
    })
    const floor = store.addSceneNode({
      nodeType: 'Mesh',
      object: createPlaneRuntime(20, 20),
      name: 'Floor target',
      position: { x: -5, y: 3, z: 6 },
      rotation: { x: 0, y: 0.25, z: 0 },
      dynamicMesh: {
        type: 'Floor',
        vertices: [[-10, -10], [10, -10], [10, 10], [-10, 10]],
      },
    })
    const initialRevision = store.sceneRevision

    await applySceneOperations(store, {
      expectedRevision: initialRevision,
      operations: [{
        op: 'domain.apply',
        domain: 'builder',
        action: 'align_flat_footprint',
        args: {
          nodeIds: [floor.id],
          referenceNodeId: reference.id,
        },
      }],
    })

    const referenceQuery = queryScene(store, {
      nodeId: reference.id,
      includeGeometry: true,
    })
    const fittedFloor = store.getNodeById(floor.id)?.dynamicMesh as FloorDynamicMesh
    const matrix = resolveSceneNodeWorldMatrix(store.nodes, floor.id)
    if (!matrix) throw new Error('Missing fitted Floor world matrix')
    const fittedCorners = fittedFloor.vertices.map(([x, z]) => (
      new THREE.Vector3(x, 0, z).applyMatrix4(matrix)
    ))
    const expectedCorners = referenceQuery.nodes[0]?.geometry?.worldRegionVertices ?? []
    expect(fittedCorners).toHaveLength(4)
    expect(expectedCorners).toHaveLength(4)
    fittedCorners.forEach((corner, index) => {
      expect(corner.x).toBeCloseTo(expectedCorners[index]!.x, 6)
      expect(corner.z).toBeCloseTo(expectedCorners[index]!.z, 6)
    })
    vi.clearAllTimers()
  })
})
