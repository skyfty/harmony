import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import {
  CAMERA_AVOIDANCE_COMPONENT_TYPE,
  CAMERA_BLOCKER_COMPONENT_TYPE,
  cameraAvoidanceComponentDefinition,
  cameraBlockerComponentDefinition,
  clampCameraAvoidanceComponentProps,
  DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS,
} from '@schema/components'
import {
  CameraAvoidanceConstraint,
  type CameraObstacleHit,
  type CameraObstacleQueryParams,
} from '@schema/followCameraAvoidance'
import { SceneCameraAvoidanceRuntime } from '@schema/sceneCameraAvoidanceRuntime'
import type { CameraFollowPoseConstraint } from '@schema/followCameraController'

const DEFAULT_PROPS = clampCameraAvoidanceComponentProps(null)

function createConstraintParams(
  query: (params: CameraObstacleQueryParams) => CameraObstacleHit | null,
  options: {
    nowMs?: number
    deltaSeconds?: number
    props?: Partial<typeof DEFAULT_PROPS>
    cameraPosition?: THREE.Vector3
    ignoreNodeIds?: string[]
  } = {},
): Parameters<CameraAvoidanceConstraint['apply']>[0] {
  const target = new THREE.Vector3(0, 1.2, 3)
  const cameraPosition = options.cameraPosition?.clone() ?? new THREE.Vector3(0, 3.2, -6.8)
  return {
    camera: new THREE.PerspectiveCamera(),
    position: cameraPosition,
    target,
    desiredPosition: cameraPosition.clone(),
    desiredTarget: target.clone(),
    anchor: new THREE.Vector3(),
    heading: new THREE.Vector3(0, 0, 1),
    deltaSeconds: options.deltaSeconds ?? 0,
    props: clampCameraAvoidanceComponentProps({
      ...DEFAULT_PROPS,
      ...options.props,
    }),
    query,
    ignoreNodeIds: options.ignoreNodeIds ?? ['player'],
    nowMs: options.nowMs ?? 0,
  }
}

function createWallHit(distance: number): CameraObstacleHit {
  return {
    distance,
    point: new THREE.Vector3(0, 1.2, -distance),
    normal: new THREE.Vector3(0, 0, 1),
    source: 'mesh',
  }
}

describe('camera avoidance component', () => {
  it('is opt-in and only attaches to character or vehicle nodes', () => {
    const publicProps = {
      probeRadius: 0.42,
      minimumDistance: 9,
      pivotHeight: 9,
      raiseEnabled: false,
      raiseHeight: 9,
      shoulderEnabled: false,
      shoulderOffset: 9,
      returnDelaySeconds: 9,
      returnSpeed: 99,
    }
    expect(CAMERA_AVOIDANCE_COMPONENT_TYPE).toBe('cameraAvoidance')
    expect(cameraAvoidanceComponentDefinition.createDefaultProps({} as never))
      .toEqual(DEFAULT_CAMERA_AVOIDANCE_COMPONENT_PROPS)
    expect(clampCameraAvoidanceComponentProps(publicProps)).toMatchObject({
      probeRadius: 0.42,
      minimumDistance: 5,
      pivotHeight: 4,
      raiseEnabled: false,
      raiseHeight: 3,
      shoulderEnabled: false,
      shoulderOffset: 3,
      returnDelaySeconds: 2,
      returnSpeed: 20,
    })
    expect(cameraAvoidanceComponentDefinition.canAttach({
      id: 'plain',
      components: {},
    } as never)).toBe(false)
    expect(cameraAvoidanceComponentDefinition.canAttach({
      id: 'character',
      components: { characterController: { enabled: true } },
    } as never)).toBe(true)
    expect(cameraAvoidanceComponentDefinition.canAttach({
      id: 'vehicle',
      components: { vehicle: { enabled: true } },
    } as never)).toBe(true)
    expect(CAMERA_BLOCKER_COMPONENT_TYPE).toBe('cameraBlocker')
    expect(cameraBlockerComponentDefinition.createDefaultProps({} as never)).toEqual({})
    expect(cameraBlockerComponentDefinition.canAttach({
      id: 'wall',
      nodeType: 'Mesh',
    } as never)).toBe(true)
    expect(cameraBlockerComponentDefinition.canAttach({
      id: 'building',
      nodeType: 'Group',
    } as never)).toBe(true)
    expect(cameraBlockerComponentDefinition.canAttach({
      id: 'light',
      nodeType: 'Light',
    } as never)).toBe(false)
  })
})

describe('camera avoidance constraint', () => {
  it('leaves the ideal follow camera pose untouched when the sight line is clear', () => {
    const constraint = new CameraAvoidanceConstraint()
    const params = createConstraintParams(() => null)
    const expectedPosition = params.position.clone()

    const result = constraint.apply(params)

    expect(result.obstructed).toBe(false)
    expect(result.candidateId).toBe('base')
    expect(params.camera.position.distanceTo(expectedPosition)).toBeLessThan(1e-6)
  })

  it('pulls the camera in before a wall and passes ignored node ids to the query', () => {
    const query = vi.fn((_params: CameraObstacleQueryParams) => createWallHit(2))
    const constraint = new CameraAvoidanceConstraint()
    const params = createConstraintParams(query, {
      ignoreNodeIds: ['player', 'player-visual'],
    })
    const pivot = params.anchor.clone().add(new THREE.Vector3(0, params.props.pivotHeight, 0))

    const result = constraint.apply(params)

    expect(result.obstructed).toBe(true)
    expect(result.safeDistance).toBe(2)
    expect(params.camera.position.distanceTo(pivot)).toBeCloseTo(2, 5)
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      radius: DEFAULT_PROPS.probeRadius,
      ignoreNodeIds: ['player', 'player-visual'],
    })
  })

  it('eases into the safe boom distance instead of jumping there in one frame', () => {
    const constraint = new CameraAvoidanceConstraint()
    const clear = createConstraintParams(() => null, { deltaSeconds: 1 / 60 })
    constraint.apply(clear)
    const idealPosition = clear.position.clone()
    const obstacle = createConstraintParams(() => createWallHit(2), {
      deltaSeconds: 1 / 60,
    })

    constraint.apply(obstacle)
    const firstStepDistance = obstacle.camera.position.distanceTo(idealPosition)
    expect(firstStepDistance).toBeGreaterThan(0.1)
    expect(firstStepDistance).toBeLessThanOrEqual(0.28 + 1e-6)
    expect(obstacle.camera.position.distanceTo(obstacle.position)).toBeLessThan(1)

    for (let frame = 0; frame < 30; frame += 1) {
      constraint.apply(obstacle)
    }
    const pivot = obstacle.anchor.clone().add(new THREE.Vector3(0, obstacle.props.pivotHeight, 0))
    expect(obstacle.camera.position.distanceTo(pivot)).toBeCloseTo(2, 1)
  })

  it('uses a raised view when the base boom cannot preserve the minimum distance', () => {
    const query = vi.fn((params: CameraObstacleQueryParams) => (
      params.to.y < 4
        ? createWallHit(2)
        : null
    ))
    const constraint = new CameraAvoidanceConstraint()
    const params = createConstraintParams(query, {
      props: {
        minimumDistance: 3,
      },
    })

    const result = constraint.apply(params)

    expect(result.obstructed).toBe(true)
    expect(['raised', 'raised-shoulder-left', 'raised-shoulder-right'])
      .toContain(result.candidateId)
    expect(params.camera.position.y).toBeGreaterThan(params.position.y)
  })

  it('holds the safe pose through the return delay and then eases outward', () => {
    const constraint = new CameraAvoidanceConstraint()
    const blocked = createConstraintParams(() => createWallHit(2), {
      nowMs: 0,
      props: { returnDelaySeconds: 0.2, returnSpeed: 3 },
    })
    constraint.apply(blocked)
    const safePosition = blocked.camera.position.clone()

    const held = createConstraintParams(() => null, {
      nowMs: 50,
      deltaSeconds: 0.05,
      cameraPosition: blocked.position,
    })
    constraint.apply(held)
    expect(held.camera.position.distanceTo(safePosition)).toBeLessThan(1e-6)

    const returning = createConstraintParams(() => null, {
      nowMs: 300,
      deltaSeconds: 0.1,
      cameraPosition: blocked.position,
    })
    constraint.apply(returning)
    expect(returning.camera.position.distanceTo(safePosition)).toBeGreaterThan(0.01)
    expect(returning.camera.position.distanceTo(returning.position)).toBeGreaterThan(0.01)
  })

  it('accepts the shared CameraFollowPoseConstraint callback shape', () => {
    const constraint = new CameraAvoidanceConstraint()
    const params = createConstraintParams(() => null)
    const callback: CameraFollowPoseConstraint = (pose) => {
      constraint.apply({
        ...pose,
        props: DEFAULT_PROPS,
        query: () => null,
        ignoreNodeIds: [],
      })
    }

    callback(params)
    expect(params.camera.position.distanceTo(params.position)).toBeLessThan(1e-6)
  })
})

describe('shared scene camera avoidance runtime', () => {
  function resolveNodeIdFromObject(object: THREE.Object3D): string | null {
    let current: THREE.Object3D | null = object
    while (current) {
      if (typeof current.userData.nodeId === 'string') {
        return current.userData.nodeId
      }
      current = current.parent
    }
    return null
  }

  it('pulls a component-attached character camera in front of a visible wall', () => {
    const root = new THREE.Group()
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(8, 5, 0.4),
      new THREE.MeshBasicMaterial(),
    )
    wall.position.set(0, 1.2, -3)
    wall.userData.nodeId = 'wall'
    root.add(wall)
    root.updateMatrixWorld(true)

    const nodes = new Map<string, any>([
      ['player', {
        id: 'player',
        children: [],
        components: {
          cameraAvoidance: {
            id: 'avoidance',
            type: 'cameraAvoidance',
            enabled: true,
            props: DEFAULT_PROPS,
          },
        },
      }],
      ['wall', { id: 'wall', children: [] }],
    ])
    const runtime = new SceneCameraAvoidanceRuntime({
      resolveNodeById: (nodeId) => nodes.get(nodeId) ?? null,
      resolveNodeIdFromIntersection: (intersection) => resolveNodeIdFromObject(intersection.object),
      getBlockerRoots: () => [wall],
    })
    const constraint = runtime.createPoseConstraint('player')
    const params = createConstraintParams(() => null)

    expect(constraint).toBeTypeOf('function')
    constraint!(params)

    expect(params.camera.position.z).toBeGreaterThan(-3)
    expect(params.camera.position.distanceTo(params.position)).toBeGreaterThan(1)
  })

  it('ignores an unmarked wall when no Camera Blocker roots are registered', () => {
    const root = new THREE.Group()
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(8, 5, 0.4),
      new THREE.MeshBasicMaterial(),
    )
    wall.position.set(0, 1.2, -3)
    wall.userData.nodeId = 'wall'
    root.add(wall)
    root.updateMatrixWorld(true)
    const runtime = new SceneCameraAvoidanceRuntime({
      resolveNodeById: () => null,
      resolveNodeIdFromIntersection: (intersection) => resolveNodeIdFromObject(intersection.object),
      getBlockerRoots: () => [],
    })

    expect(runtime.query({
      from: new THREE.Vector3(0, 1.2, 0),
      to: new THREE.Vector3(0, 3.2, -7),
      radius: 0.3,
      ignoreNodeIds: [],
    })).toBeNull()
  })
})
