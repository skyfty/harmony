import { describe, expect, it } from 'vitest'
import {
  shouldApplyManualVehicleTransformDrive,
  shouldRestoreManualVehicleDriveOnArrival,
  type GuideVehicleDriveOwnership,
} from '../guideVehicleDrivePolicy'

function createOwnership(
  overrides: Partial<GuideVehicleDriveOwnership> = {},
): GuideVehicleDriveOwnership {
  return {
    manualDriveActive: true,
    manualDriveNodeId: 'vehicle',
    guideActive: true,
    guideControllerProxy: false,
    guideActorNodeId: 'vehicle',
    ...overrides,
  }
}

describe('Guide Route vehicle drive ownership', () => {
  it('suspends the manual transform integrator for the guided vehicle', () => {
    expect(shouldApplyManualVehicleTransformDrive(createOwnership())).toBe(false)
  })

  it('allows manual drive when no Guide Route is active', () => {
    expect(shouldApplyManualVehicleTransformDrive(createOwnership({
      guideActive: false,
      guideActorNodeId: null,
    }))).toBe(true)
  })

  it('does not suspend manual drive for a different vehicle', () => {
    expect(shouldApplyManualVehicleTransformDrive(createOwnership({
      manualDriveNodeId: 'other-vehicle',
    }))).toBe(true)
  })

  it('does not treat a preview proxy as the real manually driven vehicle', () => {
    expect(shouldApplyManualVehicleTransformDrive(createOwnership({
      guideControllerProxy: true,
    }))).toBe(true)
  })
})

describe('Guide Route vehicle arrival drive restoration', () => {
  const arrivedVehicle = {
    reason: 'arrived',
    traveler: 'vehicle',
    controllerProxy: false,
    hasVehicleComponent: true,
  }

  it('restores manual driving for a real vehicle that arrived', () => {
    expect(shouldRestoreManualVehicleDriveOnArrival(arrivedVehicle)).toBe(true)
  })

  it('does not restore driving for characters, proxies, failed travel, or missing components', () => {
    expect(shouldRestoreManualVehicleDriveOnArrival({
      ...arrivedVehicle,
      traveler: 'character',
    })).toBe(false)
    expect(shouldRestoreManualVehicleDriveOnArrival({
      ...arrivedVehicle,
      controllerProxy: true,
    })).toBe(false)
    expect(shouldRestoreManualVehicleDriveOnArrival({
      ...arrivedVehicle,
      reason: 'failed',
    })).toBe(false)
    expect(shouldRestoreManualVehicleDriveOnArrival({
      ...arrivedVehicle,
      hasVehicleComponent: false,
    })).toBe(false)
  })
})
