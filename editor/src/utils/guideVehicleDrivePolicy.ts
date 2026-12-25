export type GuideVehicleDriveOwnership = {
  manualDriveActive: boolean
  manualDriveNodeId: string | null
  guideActive: boolean
  guideControllerProxy: boolean
  guideActorNodeId: string | null
}

/**
 * Manual transform driving and kinematic Guide Route travel both integrate a
 * complete vehicle pose. A route owns that pose while it targets the same real
 * vehicle; otherwise the manual integrator restores its cached pre-route yaw.
 */
export function shouldApplyManualVehicleTransformDrive(
  ownership: GuideVehicleDriveOwnership,
): boolean {
  if (!ownership.manualDriveActive) {
    return false
  }
  const guideOwnsSameVehicle =
    ownership.guideActive
    && !ownership.guideControllerProxy
    && ownership.guideActorNodeId !== null
    && ownership.guideActorNodeId === ownership.manualDriveNodeId
  return !guideOwnsSameVehicle
}

export type GuideVehicleArrivalDrivePolicy = {
  reason: string
  traveler: string
  controllerProxy: boolean
  hasVehicleComponent: boolean
}

/**
 * After a real vehicle reaches its destination, hand the parked vehicle back
 * to manual driving. Guide travel paused manual mode to avoid two pose
 * integrators, so leaving it stopped would remove the driving controls.
 */
export function shouldRestoreManualVehicleDriveOnArrival(
  arrival: GuideVehicleArrivalDrivePolicy,
): boolean {
  return arrival.reason === 'arrived'
    && arrival.traveler === 'vehicle'
    && !arrival.controllerProxy
    && arrival.hasVehicleComponent
}
