import assert from 'node:assert/strict'
import test from 'node:test'

import {
  resolveSceneEntryVehicleDriveTarget,
  shouldSuppressVehicleDriveFeedback,
  type SceneVehicleDriveNode,
} from '../common/utils/sceneVehicleDriveAvailability.ts'

function createNode(params: {
  id: string
  vehicleEnabled?: boolean
  characterEnabled?: boolean
  children?: SceneVehicleDriveNode[]
}): SceneVehicleDriveNode {
  const components: SceneVehicleDriveNode['components'] = {}
  if (params.vehicleEnabled !== undefined) {
    components.vehicle = { enabled: params.vehicleEnabled }
  }
  if (params.characterEnabled !== undefined) {
    components.characterController = { enabled: params.characterEnabled }
  }
  return {
    id: params.id,
    components,
    children: params.children,
  }
}

test('character auto-entry does not become a vehicle drive target', () => {
  const nodes = [
    createNode({
      id: 'character',
      characterEnabled: true,
    }),
  ]

  assert.equal(
    resolveSceneEntryVehicleDriveTarget(nodes, 'character', 'character'),
    null,
  )
})

test('vehicle drive requires an enabled Vehicle component on the target', () => {
  const nodes = [
    createNode({ id: 'plain-node' }),
    createNode({ id: 'disabled-vehicle', vehicleEnabled: false }),
    createNode({ id: 'enabled-vehicle', vehicleEnabled: true }),
  ]

  assert.equal(
    resolveSceneEntryVehicleDriveTarget(nodes, 'plain-node', 'vehicle'),
    null,
  )
  assert.equal(
    resolveSceneEntryVehicleDriveTarget(nodes, 'disabled-vehicle', 'vehicle'),
    null,
  )
  assert.equal(
    resolveSceneEntryVehicleDriveTarget(nodes, 'enabled-vehicle', 'vehicle'),
    'enabled-vehicle',
  )
})

test('nested vehicle targets remain discoverable', () => {
  const nodes = [
    createNode({
      id: 'root',
      children: [
        createNode({ id: 'nested-vehicle', vehicleEnabled: true }),
      ],
    }),
  ]

  assert.equal(
    resolveSceneEntryVehicleDriveTarget(nodes, 'nested-vehicle', 'vehicle'),
    'nested-vehicle',
  )
})

test('missing and blank targets are ignored', () => {
  const nodes = [createNode({ id: 'enabled-vehicle', vehicleEnabled: true })]

  assert.equal(
    resolveSceneEntryVehicleDriveTarget(nodes, 'missing-vehicle', 'vehicle'),
    null,
  )
  assert.equal(
    resolveSceneEntryVehicleDriveTarget(nodes, '   ', 'vehicle'),
    null,
  )
})

test('vehicle drive feedback is suppressed only for vehicle-free scenes', () => {
  assert.equal(shouldSuppressVehicleDriveFeedback(false), true)
  assert.equal(shouldSuppressVehicleDriveFeedback(true), false)
})
