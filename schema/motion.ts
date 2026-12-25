export { resolveVehicleOrObjectWorldPosition, startTourAndFollow, stopTourAndUnfollow } from './autoTourHelpers'
export { createAutoTourRuntime } from './autoTourRuntime'
export type { AutoTourRuntime, AutoTourRuntimeDeps, AutoTourRouteSnapResult } from './autoTourRuntime'
export { buildGuideRouteTravelWindow } from './guideRouteTourTarget'
export type { GuideRouteTourTargetOptions, GuideRouteTravelWindow } from './guideRouteTourTarget'
export {
  GUIDE_ROUTE_HANDOFF_STOP_PREFIX,
  buildGuideRouteRecoveryCandidates,
  buildGuideRouteJourneySpanWindow,
  planGuideRouteJourney,
} from './guideRouteNetwork'
export type {
  GuideRouteJourneyActor,
  GuideRouteJourneyControlSpan,
  GuideRouteJourneyHandoff,
  GuideRouteJourneyPlan,
  GuideRouteJourneySegment,
  GuideRouteRecoveryCandidate,
  PlanGuideRouteJourneyOptions,
} from './guideRouteNetwork'
export {
  evaluateGuideRoute,
  sampleEvaluatedGuideRouteAtDistance,
  resolveCompiledGuideLegAtDistance,
  resolveGuideRoutePrimaryProviderNodeId,
} from './guideRouteRuntime'
export type {
  CompiledGuideLeg,
  CompiledGuideStop,
  CompiledGuideTransition,
  EvaluatedGuideRoute,
  EvaluatedGuideRouteStatus,
  GuideRouteStopEventContext,
} from './guideRouteRuntime'
export { AutoTourCameraAvoidanceController } from './autoTourCameraAvoidanceController'
export { CharacterAutoTourRuntimeManager } from './characterAutoTourRuntime'
export type {
  CharacterAutoTourInputState,
  CharacterAutoTourRouteSnapResult,
  CharacterAutoTourTargetProgress,
  CharacterAutoTourRuntimeEntry,
  CharacterAutoTourRuntimeHost,
} from './characterAutoTourRuntime'
export { syncAutoTourActiveNodesFromRuntime, resolveAutoTourFollowNodeId } from './autoTourSync'
export { createBridgeVehicleProxy } from './bridgeVehicleProxy'
export {
  applyCameraPoseTransition,
  beginCameraPoseTransition,
  FollowCameraController,
  VehicleFollowCameraRig,
  DEFAULT_BACK_FOLLOW_CAMERA_DISTANCE_SCALE,
  DEFAULT_BACK_FOLLOW_CAMERA_TUNING,
  DEFAULT_VEHICLE_FOLLOW_COMFORT_FREQUENCY_HZ,
  createAutoTourFollowCameraTuning,
  createBackFollowCameraTuning,
  createCameraPoseTransitionState,
  computeFollowLerpAlpha,
  computeFollowPlacement,
  createCameraFollowState,
  createFollowCameraMotionState,
  getApproxDimensions,
  resolveBackFollowCameraLocalOffset,
  resolveFollowCameraLocalOffset,
  resolveFollowForwardPitch,
  resolveGroundAlignedFollowForward,
  shouldHoldFollowHeadingForCameraRelativeInput,
  updateBackFollowCamera,
  resetCameraFollowState,
  resetFollowCameraMotionState,
  resetCameraPoseTransitionState,
  updateMotionAwareFollowCamera,
} from './followCameraController'
export type {
  CameraFollowPoseConstraint,
  CameraPoseTransitionState,
  FollowCameraMotionState,
  VehicleFollowCameraComfortPolicy,
  VehicleFollowCameraComfortState,
} from './followCameraController'
export type { VehicleFollowCameraRigUpdateOptions } from './followCameraController'
export {
  SUMMER_AFTERNOON_CAMERA_DISTANCE_LERP_PER_FRAME,
  SUMMER_AFTERNOON_CAMERA_FRAME_RATE,
  SUMMER_AFTERNOON_CAMERA_INACTIVE_ROTATION_MULTIPLIER,
  SUMMER_AFTERNOON_CAMERA_INACTIVE_ROTATION_RATE_PER_SECOND,
  SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_FORWARD,
  SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_LIFT,
  SUMMER_AFTERNOON_CAMERA_MIN_COLLIDER_SCALE,
  SUMMER_AFTERNOON_CAMERA_OBSTACLE_DISTANCE_RATIO,
  SUMMER_AFTERNOON_CAMERA_PAN_LERP_MOBILE_PER_FRAME,
  SUMMER_AFTERNOON_CAMERA_PAN_LERP_PER_FRAME,
  SUMMER_AFTERNOON_CAMERA_ROTATION_LERP_PER_FRAME,
  SUMMER_AFTERNOON_CAMERA_ROTATION_RATE_PER_SECOND,
  SUMMER_AFTERNOON_CAMERA_TARGET_DISTANCE,
  SUMMER_AFTERNOON_CAMERA_TARGET_HEIGHT,
  SUMMER_AFTERNOON_CAMERA_TARGET_LERP_MOBILE_RATE_PER_SECOND,
  SUMMER_AFTERNOON_CAMERA_TARGET_LERP_RATE_PER_SECOND,
  SUMMER_AFTERNOON_CHARACTER_CAMERA_DISTANCE,
  SUMMER_AFTERNOON_CHARACTER_CAMERA_HEIGHT,
  SummerAfternoonCameraBlockerQuery,
  SummerAfternoonCameraBlockerSource,
  SummerAfternoonCameraObstacleConstraint,
  resolveFrameRateAdjustedLerpAlpha,
  resolveSummerAfternoonCameraChaseHeadingRate,
} from './summerAfternoonFollowCamera'
export type {
  SummerAfternoonCameraBlockerRaycastHit,
  SummerAfternoonCameraObstacleConstraintOptions,
} from './summerAfternoonFollowCamera'
export {
  CameraFramingBoundsCache,
  CameraFramingConstraint,
  composeCameraFollowPoseConstraints,
  createCameraFramingConstraint,
  DEFAULT_CAMERA_FRAMING_SAFE_AREA,
} from './followCameraFraming'
export type {
  CameraFramingBoundsCacheOptions,
  CameraFramingConstraintOptions,
  CameraFramingSafeArea,
} from './followCameraFraming'
export { updateVehicleSpeedAndApplyParkingHoldSafe, VEHICLE_PARKED_SPEED_EPSILON, VEHICLE_PARKING_HOLD_SPEED_EPSILON } from './vehicleParkingHold'
export {
  createControlledNodeMotionRuntime,
  ControlledNodeMotionRuntime,
  isControlledNodeMotionPositionAligned,
} from './controlledNodeMotionRuntime'
export type { ControlledNodeMotionTelemetry, ControlledNodeMotionSampleInput } from './controlledNodeMotionRuntime'
export * from './physicsBridgeVehicleInputSync'
export * from './polylineProgress'
export * from './pathFollowCommon'
export { VehicleDriveController } from './VehicleDriveController'
export type {
  VehicleDriveCameraFollowState,
  VehicleDriveCameraOptions,
  VehicleDriveCameraRestoreState,
  VehicleDriveControlFlags,
  VehicleDriveControllerBindings,
  VehicleDriveControllerDeps,
  VehicleDriveInputState,
  VehicleDriveRuntimeState,
  VehicleDriveVehicle,
  VehicleInstance,
  RefLike,
} from './VehicleDriveController'
export * from './vehicleSurfaceSampler'
export * from './characterControlRuntime'
