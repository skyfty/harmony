<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRaw, watch, type ComponentPublicInstance } from 'vue'
import * as THREE from 'three'
import { resolveCharacterGuideSteeringInput } from '@schema/characterGuideLocomotion'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import Stats from 'three/examples/jsm/libs/stats.module.js'
import {
	DEFAULT_ENVIRONMENT_SETTINGS,
	DEFAULT_ENVIRONMENT_GRAVITY,
	cloneEnvironmentSettings,
	resolveSceneRuntimeEnvironment,
	isRuntimeEnvironmentSwitchEnabled,
	clampSceneNodeInstanceLayout,
	computeInstanceLayoutLocalBoundingBox,
	forEachInstanceWorldMatrix,
	getInstanceLayoutBindingId,
	getInstanceLayoutCount,
	rebuildSceneNodeIndex,
	resolveInstanceLayoutTemplateAssetId,
	resolveSceneNodeById,
	resolveSceneParentNodeId,
	resolveEnabledComponentState,
	computePlaySoundDistanceGain,
	resolvePlaySoundSourcePoint,
	cloneRuntimePrefabNode,
	createRuntimePrefabDocument,
	parseRuntimePrefabData,
	createSteerBindingIndex,
	isRuntimeHiddenInPreview,
	type ShowPurposeBehaviorButton,
	type InstancedLodTarget,
} from '@schema/core'
import {
	applyMoveToObjectWorldPose,
	applyMoveToPhysicsBodyWorldPose,
	buildMoveToCharacterTargetPose,
	buildMoveToCharacterTargetPoseOnSurface,
	buildMoveToGroundProbe,
	buildMoveToTargetPose,
	buildMoveToCameraPlacement,
	resolveMoveToAlignedQuaternionForLocalForwardAxis,
	resolveMoveToGroundSurfaceY,
	resolveBindingByNodeId as resolveMoveToBindingByNodeId,
	resolveMoveToSubjectType,
	shouldSyncMoveToCharacterCamera,
	createMoveToRuntimeSession,
	resetMoveToRuntimeSession,
	resolveMoveToTargetPoseFromObject,
	MOVE_TO_SNAP_DISTANCE,
	MOVE_TO_CHARACTER_SLOW_DISTANCE,
	MOVE_TO_CHARACTER_STOP_DISTANCE,
	MOVE_TO_VEHICLE_SLOW_DISTANCE,
	MOVE_TO_VEHICLE_STOP_DISTANCE,
	MOVE_TO_CAMERA_LERP_SPEED,
	resolveMoveToYawDeltaRadians,
	resolveMoveToYawRadiansFromForward,
	resolveMoveToWorldForwardFromQuaternion,
} from '@schema/behaviors/moveToRuntime'
import {
  createCameraShotTimeline,
  shouldCameraShotOwnCameraPose,
  type CameraShotPose,
  type CameraShotTimeline,
} from '@schema/behaviors/cameraShotRuntime'
import {
	resolveCameraNodeReferencePose,
	type CameraNodeReferencePose,
} from '@schema/behaviors/cameraNodeReferenceRuntime'
import {
	captureWatchRestoreFollowCameraContinuity,
	clearWatchRestorePoseStore,
	consumeWatchRestorePose,
	createWatchRestorePoseStore,
	recordWatchRestorePose,
	resolveWatchRestoreObstacleState,
	resolveWatchRestorePose,
	restoreWatchFollowCameraContinuity,
	shouldLockWatchSubjectControls,
} from '@schema/behaviors/watchRestoreRuntime'
import type {
	WatchRestoreCameraOffsetSnapshot,
	WatchRestoreCameraPoseSnapshot,
} from '@schema/behaviors/watchRestoreRuntime'
import type { WatchRestorePositionSource } from '@schema/core'
import {
	GUIDE_ROUTE_COMPONENT_TYPE,
	cameraBlockerComponentDefinition,
	cameraAvoidanceComponentDefinition,
	cameraZoneComponentDefinition,
	VIEW_POINT_COMPONENT_TYPE,
	applyViewPointCameraProjection,
	clampGuideRouteComponentProps,
	guideRouteModeSupportsActor,
	resolveViewPointComponentProps,
	resolveViewPointWorldCameraPose,
	COLLIDER_MESH_COMPONENT_TYPE,
	COLLIDER_METADATA_KEY,
	clampColliderComponentProps,
	type ColliderComponentProps,
	type ColliderPhysicsShape,
	type GuideRouteComponentProps,
	type ViewPointComponentProps,
} from '@schema/components'
import { createKtx2Loader, FAST_KTX2_TRANSCODER_PATH } from '@schema/ktx2Loader'
import { buildPolylineMetricData, buildPolylineVertexArcLengths } from '@schema/polylineProgress'
import { loadTextureFromSourceUrl } from '@schema/textureSourceLoader'
import type {
	EnvironmentSettings,
	GroundDynamicMesh,
	GroundRuntimeDynamicMesh,
	LanternSlideDefinition,
	SceneAssetRegistryEntry,
	SceneJsonExportDocument,
	SlowroadsEnvironmentSettings,
	CompiledGroundManifest,
	SceneNode,
	SceneNodeComponentState,
	SceneMaterialTextureRef,
	RuntimePrefabInitializationMode,
	RuntimePrefabPlacementOptions,
	Vector3Like,
} from '@schema/core'
import { createWaterRuntime } from '@schema/water'
import { isLightweightImportNode } from '@schema/core'
import { resolveCharacterCollisionSource } from '@schema/characterCollisionSourcePolicy'
import {
	createPhysicsBridgeVehicleInputSyncState,
	resetPhysicsBridgeVehicleInputSyncState,
	syncPhysicsBridgeVehicleInput,
} from '@schema/vehicleInput'
import { buildPhysicsSceneAsset } from '@schema/physicsSceneAsset'
import { resolveDeviceAdaptationPlatform, resolveDeviceAdaptationProfile } from '@schema/deviceAdaptation'
import {
	DEFAULT_PHYSICS_COLLISION_DEBUG_VISIBLE,
	PHYSICS_COLLISION_DEBUG_COLORS,
	ScenePreviewPhysicsCollisionDebugRuntime,
} from '@/physics/collisionDebugRuntime'
import {
	type PhysicsBackendPreference,
	type PhysicsBridge,
	type PhysicsCharacterGait,
	type PhysicsCharacterMotorFrameState,
	type PhysicsContactEvent,
	type PhysicsSceneAsset,
	type PhysicsStepFrame,
	type PhysicsTransform,
	resolvePhysicsCharacterMotorYawFromWorldQuaternion,
} from '@harmony/physics-core'
import { createScenePreviewPhysicsBridge } from '@/physics/createScenePreviewPhysicsBridge'
import { resolveEditorInstancedLodTarget } from '@/utils/instancedLodTarget'
import { resolveGroundCollisionVehicleOwnerNodeId } from '@/utils/groundCollisionVehicleOwner'
 
import {
	applyMaterialOverrides,
	disposeMaterialTextures,
	resetMaterialOverrides,
	type MaterialTextureAssignmentOptions,
} from '@schema/material'
import { resolvePreviewSurfaceMaterialOptions } from '@/utils/surfaceImageDecal'
import type { ScenePreviewSnapshot } from '@/utils/previewChannel'
import {
	registerScenePreviewCommandHandler,
	registerScenePreviewRuntimeStateProvider,
	subscribeToScenePreview,
	type ScenePreviewCommandMethod,
} from '@/utils/previewChannel'
import { hasGuideArrivalManualTakeoverInput as shouldReleaseGuideArrivalInput } from '@/utils/guideArrivalManualTakeover'
import {
	shouldApplyManualVehicleTransformDrive,
	shouldRestoreManualVehicleDriveOnArrival,
} from '@/utils/guideVehicleDrivePolicy'
import { NonPhysicsCollisionTraceBuffer } from '@/utils/nonPhysicsCollisionTrace'
import { PreviewPerformanceMonitor } from '@/utils/previewPerformanceMonitor'
import type {
	HarmonyPreviewControlRequest,
	HarmonyPreviewControlResult,
	HarmonyPreviewCameraDebugEntry,
	HarmonyPreviewDebugState,
	HarmonyPreviewPerformanceRequest,
	HarmonyPreviewPerformanceResult,
	HarmonyPreviewPerformanceSnapshot,
	HarmonyPreviewPhysicsRuntimeState,
	HarmonyPreviewRuntimeState,
	HarmonyPreviewScreenshotResult,
	HarmonyPreviewTestInput,
	HarmonyPreviewTestVehicleInput,
} from '@schema/editorAgentProtocol'
import type { SceneExportOptions } from '@/types/scene-export'
import type { StoredSceneDocument } from '@/types/stored-scene-document'
import RuntimeBudgetPanel from '@/components/common/RuntimeBudgetPanel.vue'
import { estimateEditorSceneRuntimeBudget } from '@/utils/runtimeResourceBudget'
import type {
	RuntimeResourceBudgetProfileId,
	RuntimeResourceBudgetReport,
	RuntimeTargetPlatform,
} from '@schema/core'
import { prepareStoredSceneJsonExportBundle } from '@/utils/sceneExport'
import { type SceneAssetDiagnosticsSummary } from '@/utils/sceneAssetDiagnostics'
import { collectRuntimeModelNodesByAssetId } from '@/utils/sceneAssetCollectors'
import { createGroundRuntimeMeshFromSidecar } from '@schema/groundHeightSidecar'
import { attachRoadCollisionCompiledExportToDocument } from '@/utils/roadCollisionCompiledExport'
import { useGroundHeightmapStore } from '@/stores/groundHeightmapStore'
import { useScenesStore } from '@/stores/scenesStore'
import { useSceneStore } from '@/stores/sceneStore'
import { shouldPreserveTextureWallNodeMaterials } from '@schema/wallRenderMode'
import { attachGroundScatterRuntimeToNode, useGroundScatterStore } from '@/stores/groundScatterStore'
import { buildSceneGraph, type SceneGraphBuildOptions } from '@schema/sceneGraph'
import {
	createNeutralPbrEnvironment,
	type NeutralPbrEnvironment,
} from '@schema/neutralPbrEnvironment'
import {
	instantiateRuntimePrefabControlSwitchInstance,
} from '@schema/runtimePrefabControlSwitch'
import { createTerrainScatterLodRuntime } from '@schema/scatter'

import ResourceCache from '@schema/ResourceCache'
import { AssetLoader } from '@schema/assetCache'
import { inferMimeTypeFromAssetId } from '@schema/assetTypeConversion'
import type { AssetCacheEntry } from '@schema/assetCache'
import { createEditorRuntimeAssetCache } from '@/utils/editorPersistentAssetStorage'
import {
	isGroundDynamicMesh,
} from '@schema/groundHeightfield'
import { resolveDocumentGroundNode as resolveSharedDocumentGroundNode } from '@schema/groundNode'
import { computeCompiledGroundManifestRevision } from '@schema/compiledGround'
import {
	clearCompiledGroundRenderTiles,
	collectLoadedCompiledGroundChunkKeys,
	getCompiledGroundRenderWorkState,
	syncCompiledGroundRenderTiles,
} from '@schema/compiledGroundRuntime'
import {
	clearGroundCollisionRuntimeHost,
	syncGroundCollisionRuntimeHost,
} from '@schema/groundCollisionRuntimeHost'
import { createGroundCollisionRuntimeBridgeDeps } from '@schema/groundCollisionRuntimeBridge'
import { syncGroundCollisionRuntimeLoadedTileKeys } from '@schema/groundCollisionRuntimeState'
import { collectGroundAnchorWorldTargets } from '@schema/groundAnchorRuntime'
import { VehicleMotionAuthorityController } from '@schema/vehicleMotionAuthority'
import {
	DEM_GROUND_COLLISION_READY_TIMEOUT_MS,
	collectGroundCollisionSourceNodeIds,
	collectDemGroundCollisionSourceNodeIds,
	isGroundCollisionCoverageReady,
	resolveGroundCollisionSurfaceSampler,
	resolveGroundedCharacterBodyCenterY,
	waitForGroundCollisionSourceTerrainReady,
} from '@schema/groundCollisionSourceRuntime'
import { createPhysicsInitializationGate } from '@schema/physicsInitializationGate'
import {
	MESH_COLLISION_ACTIVATION_RADIUS_METERS,
	clearAllMeshCollisionRuntimeHosts,
	clearMeshCollisionRuntimeHost,
	syncMeshCollisionRuntimeHost,
	type MeshCollisionRuntimeDeps,
} from '@schema/meshCollisionRuntimeHost'
import {
	sampleGroundHeight,
	setInfiniteGroundHiddenChunkKeys,
} from '@schema/groundMesh'
import { prepareRuntimeGroundSceneDocument } from '@schema/groundSplatRuntimeDocument'
import { setGroundTextureSourceResolver } from '@schema/groundTextureSourceResolver'
import {
	createSlowroadsEnvironmentRuntime,
	getSlowroadsSceneFogFar,
	setSlowroadsSceneViewDistanceScale,
	type SlowroadsEnvironmentRuntime,
} from '@schema/slowroads/render/environmentRuntime'
import {
	resolveCameraFarForFogDistance,
	resolveSceneViewDistanceScale,
	TIME_OF_DAY_LABELS,
	TIME_OF_DAY_ORDER,
	WEATHER_LABELS,
	WEATHER_ORDER,
} from '@schema/slowroads/core/environment'
import { SEASON_IDS, SEASON_LABELS } from '@schema/slowroads/core/seasonCatalog'
import { getSharedSlowroadsAssetStore } from '@schema/slowroads/assets/assetStore'
import {
	getProceduralLandscapeStats,
	sampleProceduralLandscapeGuideRouteSurface,
	setProceduralLandscapeEnvironment,
} from '@schema/proceduralLandscape/runtime'
import {
	indexProceduralLandscapeRoadBoundaryCollisionMeshes,
	isProceduralLandscapeRoadBoundaryVisual,
} from '@schema/proceduralLandscape/collisionMetadata'
import { setProceduralLandscapeDemOrthoResolver } from '@schema/proceduralLandscape/demOrthoResolver'
import { collectActiveProceduralLandscapeNodeIds } from '@schema/proceduralLandscape/preload'
import {
	PROCEDURAL_LANDSCAPE_SEASON_PRELOAD_TIMEOUT_MS,
	preloadProceduralLandscapeSeasonAssets,
	waitForProceduralLandscapeSeasonApplied,
	withProceduralLandscapeSeasonPreloadTimeout,
} from '@schema/proceduralLandscape/seasonSwitch'
import seasonSpringIcon from '@/assets/environment-icons/season-spring.png'
import seasonSummerIcon from '@/assets/environment-icons/season-summer.png'
import seasonAutumnIcon from '@/assets/environment-icons/season-autumn.png'
import seasonWinterIcon from '@/assets/environment-icons/season-winter.png'
import timeMorningIcon from '@/assets/environment-icons/time-morning.png'
import timeDayIcon from '@/assets/environment-icons/time-day.png'
import timeEveningIcon from '@/assets/environment-icons/time-evening.png'
import timeNightIcon from '@/assets/environment-icons/time-night.png'
import weatherClearIcon from '@/assets/environment-icons/weather-clear.png'
import weatherOvercastIcon from '@/assets/environment-icons/weather-overcast.png'
import {
	createSceneSunLightRuntime,
	type SceneSunLightRuntime,
} from '@schema/sceneSunLight'
import {
	type PhysicsBodyBindingEntry as RigidbodyInstance,
	type PhysicsOrientationAdjustment as RigidbodyOrientationAdjustment,
} from '@schema/physicsBodySync'
import { loadAssetObject, loadNodeObject } from '@schema/modelAssetLoader'
import { updateAttachedTerrainTextureStreams } from '@schema/terrainTextureStream'
import {
	getCachedModelObject,
	getOrLoadModelObject,
	subscribeInstancedMeshes,
	ensureInstancedMeshesRegistered,
	allocateModelInstance,
	allocateModelInstanceBinding,
	getModelInstanceBindingById,
	getModelInstanceBindingsForNode,
	releaseModelInstance,
	updateModelInstanceBindingMatrix,
	updateModelInstanceMatrix,
	findNodeIdForInstance,
	type ModelInstanceGroup,
	type ModelInstanceBinding,
} from '@schema/modelObjectCache'
import {
	allocateBillboardInstance,
	allocateBillboardInstanceBinding,
	ensureBillboardInstanceGroup,
	ensureBillboardInstancedMeshesRegistered,
	getBillboardAspectRatio,
	getBillboardInstanceBindingsForNode,
	releaseBillboardInstance,
	updateBillboardInstanceBindingMatrix,
	updateBillboardInstanceCameraWorldPosition,
	updateBillboardInstanceMatrix,
	subscribeBillboardInstancedMeshes,
} from '@schema/instancedBillboardCache'
import { addMesh as addInstancedBoundsMesh, flush as flushInstancedBounds, tick as tickInstancedBounds, clear as clearInstancedBounds, hasPending as instancedBoundsHasPending } from '@schema/instancedBoundsTracker'
import { syncContinuousInstancedModelCommitted } from '@schema/continuousInstancedModel'
import { hasWallInstancedBindings, syncWallInstancedBindingsForObject } from '@schema/wallInstancing'
import { applyMirroredScaleToObject, syncMirroredMeshMaterials } from '@schema/mirror'
import {
	createPunchCelebrationRuntime,
	type PunchCelebrationTarget,
} from '@schema/particles/punchCelebrationRuntime'
import { shouldPlayPunchCelebration } from '@schema/particles/punchCelebration'
import {
	resolvePunchSuccessPromptContent,
	shouldShowPunchSuccessPrompt,
} from '@schema/behaviors/punchSuccessPrompt'
import {
	AutoTourNoticeTracker,
	type AutoTourNotice,
} from '@schema/autoTourNotice'
import {
	resolveAutoTourMotionIndicator,
} from '@schema/autoTourMotionIndicator'
import { useAssetCacheStore } from '@/stores/assetCacheStore'
import { createProceduralLandscapeDemOrthoResolver } from '@/utils/demOrthoTextureLoader'
import { ComponentManager } from '@schema/components/componentManager'
import { onlineComponentDefinition } from '@schema/components/definitions/onlineComponent'
import { preloadableComponentDefinition } from '@schema/components/definitions/preloadableComponent'
import { PROCEDURAL_LANDSCAPE_UPDATE_TYPES } from '@schema/components/definitions/proceduralLandscapeComponent'
import { setActiveMultiuserSceneId } from '@schema/multiuserContext'
import {
	DEFAULT_REMOTE_MULTIUSER_VISIBLE_PEERS,
	resolveMultiuserVisiblePeerLimit,
} from '@schema/multiuserPeerVisibility'
import {
	behaviorComponentDefinition,
	ANIMATION_COMPONENT_TYPE,
	SKIN_COMPONENT_TYPE,
	type AnimationComponentProps,
	type SkinComponentProps,
	clampAnimationComponentProps,
	clampSkinComponentProps,
	billboardComponentDefinition,
	guideboardComponentDefinition,
	displayBoardComponentDefinition,
	floorComponentDefinition,
	terrainFlatteningComponentDefinition,
	proceduralCityComponentDefinition,
	cityGeneratorComponentDefinition,
	syncProceduralCityHostSnapshot,
	wallComponentDefinition,
	roadComponentDefinition,
	landformComponentDefinition,
	viewPointComponentDefinition,
	animationComponentDefinition,
	skinComponentDefinition,
	generalMeshComponentDefinition,
	houseRigComponentDefinition,
	proceduralLandscapeComponentDefinition,
	landscapeExclusionZoneComponentDefinition,
	particleSystemComponentDefinition,
	warpGateComponentDefinition,
	colliderMeshComponentDefinition,
	vehicleComponentDefinition,
	steerComponentDefinition,
	waterComponentDefinition,
	signboardComponentDefinition,
	lodComponentDefinition,
	CHARACTER_CONTROLLER_COMPONENT_TYPE,
	guideRouteComponentDefinition,
	autoTourComponentDefinition,
	sceneStateAnchorComponentDefinition,
	groundAnchorComponentDefinition,
	groundCollisionSourceComponentDefinition,
	nominateComponentDefinition,
	SIGNBOARD_COMPONENT_TYPE,
	applyNominateStateMapToRuntime,
	type NominateExternalStateMap,
	GUIDEBOARD_COMPONENT_TYPE,
	PARTICLE_SYSTEM_RUNTIME_REGISTRY_KEY,
	applyParticleRuntimeCommand,
	setParticleTextureResolver,
	VEHICLE_COMPONENT_TYPE,
	STEER_COMPONENT_TYPE,
	AUTO_TOUR_COMPONENT_TYPE,
	WALL_COMPONENT_TYPE,
	BOUNDARY_WALL_COMPONENT_TYPE,
	boundaryWallComponentDefinition,
	LOD_COMPONENT_TYPE,
	LOD_FACE_CAMERA_FORWARD_AXIS_X,
	LOD_FACE_CAMERA_FORWARD_AXIS_Y,
	LOD_FACE_CAMERA_FORWARD_AXIS_Z,
	clampCharacterControllerComponentProps,
	clampVehicleComponentProps,
	projectVehicleComponentPropsToWorldScale,
	resolveVehicleScaleFactors,
	clampLodComponentProps,
	clampSteerComponentProps,
	resolveLodRenderTarget,
	resolveModelCollisionComponentPropsFromNode,
	DEFAULT_AXLE,
	DEFAULT_CHARACTER_CAMERA_FOLLOW_DISTANCE,
	DEFAULT_CHARACTER_CAMERA_FOLLOW_HEIGHT,
	writeCharacterLocalForward,
	SCENE_STATE_ANCHOR_COMPONENT_TYPE,
} from '@schema/components'
import { characterControllerComponentDefinition } from '@schema/components/definitions/characterControllerComponent'
import { CharacterControllerAnimationRuntimeManager } from '@schema/characterControllerAnimationRuntime'
import type { CharacterControllerMotorGroundState } from '@schema/characterControllerAnimationRuntime'
import { CharacterPoseLockRuntime } from '@schema/behaviors/characterPoseLockRuntime'
import { InputBlockRuntime } from '@schema/inputBlockBehaviorRuntime'
import { CharacterControlLockRuntime } from '@schema/lockCharacterAndMoveRuntime'
import {
	resolveCharacterCameraRelativeInput,
	resolveCharacterControlMovementMagnitude,
	resolveKeyboardCharacterGait,
} from '@schema/characterControlRuntime'
import {
	collectCachedExternalAnimationClips,
	getOrLoadExternalAnimationObject,
	hasCachedExternalAnimationObject,
	resetExternalAnimationAssetCache,
} from '@schema/externalAnimationAssetCache'
import {
	cleanupInactiveSkinAttachments,
	getMissingSkinAssetIds,
	getOrLoadSkinAsset,
	resetSkinRuntime,
	syncSkinRuntimeForNode,
} from '@schema/skinRuntime'
import {
	createCapsuleCollisionWorld,
	type CapsuleCollisionWorld,
} from '@schema/capsuleCollision'
import {
	resolveSweptKinematicVehiclePose,
	type KinematicVehicleCollisionRequest,
} from '@schema/kinematicVehicleMotion'
import {
	createVehicleSurfaceSampler,
	shouldOverlayProceduralVehicleSurface,
} from '@schema/vehicleSurfaceSampler'
import {
	createColliderCollisionMeshProxyForNode,
	isCollidableRenderMesh,
	isColliderCollisionShapeSupported,
	type ColliderCollisionMeshProxy,
} from '@schema/rigidbodyCollisionMesh'
import {
	createBoundaryWallCollisionMeshProxyForNode,
	type BoundaryWallCollisionMeshProxy,
} from '@schema/boundaryWallCollisionMesh'
import {
	createImportedModelCollisionMeshProxyForNode,
	createModelCollisionMeshProxyForNode,
	disposeImportedModelCollisionMeshProxy,
	isThinCollisionGeometry,
	type ImportedModelCollisionMeshProxy,
} from '@schema/importedModelCollisionMesh'
import { shouldStepScenePreviewPhysics } from '@schema/physicsStepPolicy'
import {
	createNonPhysicsCharacterState,
	hasNonPhysicsCharacterWorldOrientationOverride,
	resetNonPhysicsCharacterState,
	setNonPhysicsCharacterWorldOrientationOverride,
	type NonPhysicsCharacterInput,
	type NonPhysicsCharacterState,
	updateNonPhysicsCharacter,
} from '@schema/nonPhysicsCharacterController'
import {
	createNonPhysicsCharacterFootIK,
	type NonPhysicsCharacterFootIK,
} from '@schema/nonPhysicsCharacterFootIK'
import {
	collectKinematicCharacterOwnedNodeIds,
	resolveCharacterMotionAuthority,
} from '@schema/kinematicCharacterAuthority'
import { SceneAnimationRuntimeManager } from '@schema/sceneAnimationRuntime'
import {
	buildInstancedLodCullingRequest,
	buildInstancedLodCullingCandidateSnapshot,
	buildInstancedLodTargetFromParallelSnapshot,
	dispatchInstancedLodCullingRequestWithCandidates,
	type InstancedLodCullingCandidateSnapshot,
	type InstancedLodCullingRequest,
} from '../utils/instancedLodCulling'
import type { InstancedLodBoundsSnapshot } from '@schema/core'
import {
	DEFAULT_BACK_FOLLOW_CAMERA_DISTANCE_SCALE,
	DEFAULT_VEHICLE_FOLLOW_COMFORT_FREQUENCY_HZ,
	applyCameraPoseTransition,
	beginCameraPoseTransition,
	createAutoTourFollowCameraTuning,
	createBackFollowCameraTuning,
	createCameraPoseTransitionState,
	resetCameraPoseTransitionState,
	SUMMER_AFTERNOON_CAMERA_INACTIVE_ROTATION_RATE_PER_SECOND,
	SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_FORWARD,
	SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_LIFT,
	SUMMER_AFTERNOON_CAMERA_TARGET_LERP_RATE_PER_SECOND,
	SummerAfternoonCameraBlockerQuery,
	SummerAfternoonCameraBlockerSource,
	SummerAfternoonCameraObstacleConstraint,
	VehicleFollowCameraRig,
	VehicleDriveController,
	CharacterAutoTourRuntimeManager,
	resolveGroundAlignedFollowForward,
	resolveSummerAfternoonCameraChaseHeadingRate,
	updateBackFollowCamera,
} from '@schema/motion'
import type { FollowCameraMotionState, VehicleDriveRuntimeState, VehicleDriveVehicle } from '@schema/motion'
import type { CameraFollowPlacement } from '@harmony/schema/followCameraController'
import {
	applyCameraZoneFastFollow,
	CameraZoneRuntime,
} from '@schema/cameraZoneRuntime'
import { createBridgeVehicleProxy } from '@schema/motion'
import { createBridgePhysicsBodyProxy } from '@schema/bridgePhysicsBodyProxy'
import type { AutoTourCameraRouteData } from '@harmony/schema/autoTourCameraAvoidanceController'
import {
	createCharacterNavigationControllerState,
	resetCharacterNavigationControllerState,
} from '@schema/characterNavigationController'
import {
  FollowCameraController,
  computeFollowLerpAlpha,
  computeFollowPlacement,
  createCameraFollowState,
  createFollowCameraMotionState,
  getApproxDimensions,
  resolveBackFollowCameraLocalOffset,
  resolveFollowCameraLocalOffset,
  resetCameraFollowState,
  resetFollowCameraMotionState,
} from '@schema/motion'
import {
  resolveVehicleOrObjectWorldPosition,
  startTourAndFollow,
  stopTourAndUnfollow,
} from '@schema/motion'
import { syncAutoTourActiveNodesFromRuntime, resolveAutoTourFollowNodeId } from '@schema/motion'
import {
	buildGuideRouteTravelWindow,
	type GuideRouteTourTargetOptions,
} from '@schema/guideRouteTourTarget'
import {
  createHorizontalTravelQuaternion,
  createVehicleTravelQuaternion,
} from '@schema/vehicleTravelOrientation'
import { resolveCharacterGroundOffsetY } from '@schema/characterAutoTourRuntime'
import {
  resolveGuideRouteControllerHandoffs,
  type GuideRouteControllerHandoff,
  type GuideRouteControllerKind,
} from '@schema/motion'
import { buildGuideRouteStopNetwork } from '@schema/guideRouteTopology'
import {
  collectPunchScenicDestinations,
  resolveNearestGuideRouteNavigationStop,
  type GuideRouteNavigationStop,
  type PunchScenicDestination,
} from '@schema/punchScenicDestinations'
import {
  selectNearestGuideRouteActorNodeId,
  type GuideRouteActorCandidate,
} from '@schema/guideRouteActorSelection'
import {
  ensureGuideRouteDebugActors,
  GUIDE_ROUTE_ACTOR_SOURCE_USER_DATA_KEY,
} from '@schema/guideRouteActorRoster'
import {
	ensureSceneActorAutoTourComponents,
	findFirstSceneActorNode,
	resolveAutoTourActorNodeId,
	resolveSceneActorKind,
	transferSceneActorAutoTourComponent,
} from '@schema/sceneActorAutoTour'
import {
	createControlledNodeMotionRuntime,
	updateVehicleSpeedAndApplyParkingHoldSafe,
	VEHICLE_PARKED_SPEED_EPSILON,
	VEHICLE_PARKING_HOLD_SPEED_EPSILON,
} from '@schema/motion'
import {
  SIGNBOARD_CLOSE_FADE_DISTANCE,
  SIGNBOARD_MIN_SCREEN_Y_PERCENT,
  createSignboardPlacementSmoothingState,
  createSignboardReferenceSmoothingState,
  DEFAULT_SIGNBOARD_PLACEMENT_SMOOTH_SPEED,
  DEFAULT_SIGNBOARD_REFERENCE_SMOOTH_SPEED,
  computeSignboardPlacement,
  resolveSignboardAnchorWorldPosition,
  computePurposeOverlayPlacement,
  resolvePurposeOverlayAnchorWorldPosition,
  resolvePurposeOverlayPlacements,
  resolveSignboardDirectionGuidanceMinDistance,
  resolveSignboardNearHideDistance,
  type PurposeOverlayPlacement,
  type SignboardGuidanceEntry,
  type SignboardPresentationOptions,
  smoothSignboardPlacement,
  smoothSignboardReference,
  type SignboardPlacementSmoothingState,
} from '@schema/overlay'
import {
	disposeSignboardBillboards,
	runWithProgrammaticCameraMutation,
	syncSignboardBillboards,
	type SignboardBillboardStyle,
	type SignboardRuntimeFrameMetrics,
} from '@schema/overlay'
import { ViewerRenderOptimizer } from '../../../scenery/common/utils/viewerRenderOptimizer'
import {
	resolveViewerRenderOptimizationBudget,
	type ViewerRenderOptimizationBudget,
} from '../../../scenery/common/utils/viewerRenderOptimization'
import type {
	GuideboardComponentProps,
	CharacterControllerComponentProps,
	LodFaceCameraForwardAxis,
	LodComponentProps,
	AutoTourComponentProps,
	SignboardComponentProps,
    
	VehicleComponentProps,
	VehicleWheelProps,
	SteerComponentProps,
} from '@schema/components'
import {
	couponComponentDefinition,
} from '@schema/components/definitions/couponComponent'
import { setBoundingBoxFromObject } from '@/components/editor/sceneUtils'
import {
	resolveAckermannWheelSteeringAngle,
	resolveVehicleVisualForwardWorld,
	resolveVehicleSteeringInputFromHeadingChange,
	resolveVehicleVisualMotionPose,
	resolveVehicleWheelRollDelta,
	resolveSignedVehicleTravel,
	resolveWheelSpinAxisInObjectSpace,
} from '@schema/autoTourVisualKinematics'
import {
	addBehaviorRuntimeListener,
	getBehaviorNodeVisible,
	hasRegisteredBehaviors,
	listRegisteredBehaviorActions,
	updateBehaviorVisibility,
	resetBehaviorRuntime,
	removeBehaviorRuntimeListener,
	triggerBehaviorAction,
	resolveBehaviorEvent,
	type BehaviorRuntimeEvent,
	type BehaviorEventResolution,
	type BehaviorRuntimeListener,
} from '@schema/behaviors/runtime'
import {
	createBehaviorProximityRuntime,
	resolveBehaviorObserverContext,
	type BehaviorObserverCandidate,
	type BehaviorObserverContext,
	type BehaviorProximityCandidate,
	type BehaviorProximityState,
} from '@schema/behaviors/proximity'
import {
	applyBehaviorVisibilityChange,
	handleBehaviorDelayEvent,
	handleBehaviorPlayAnimationEvent,
	handleBehaviorStopAnimationEvent,
	buildBehaviorAnimationPlaybackToken,
	dispatchPerformBehaviorEvent,
} from '@schema/behaviors/eventHelpers'
import { resolvePerformSequenceLabel } from '@schema/behaviors/sequenceOptions'
import { removePurposeControlButton } from '@schema/behaviors/purposeControls'
import {
	loadStoredPunchedNodeIds,
	mergeStoredPunchedNodeId,
	pruneStoredPunchedNodeIds,
} from '@schema/browserPunchProgress'
import type Viewer from 'viewerjs'
import type { ViewerOptions } from 'viewerjs'
import { readServerDownloadBaseUrl } from '@/api/serverApiConfig'
import { createAutoTourRuntime } from '@schema/motion'
import {
	evaluateGuideRoute,
	resolveGuideRoutePrimaryProviderNodeId,
} from '@schema/guideRouteRuntime'
import {
  evaluateGuideRouteStopNetwork,
  planGuideRouteStopNetworkJourney,
} from '@schema/guideRouteStopNetworkRuntime'
import type {
  GuideRouteNetworkJourneyPlan,
  GuideRouteStopRef,
} from '@schema/guideRouteTopology'
import { createScenePreviewPerfController } from '@schema/overlay'
import {
	canNodeUseRuntimeModelInstancing,
	hasEnabledHouseRigComponent,
} from '@schema/runtimeModelInstancing'

const SCENE_PREVIEW_EXPORT_OPTIONS: SceneExportOptions = {
	format: 'json',
	fileName: 'preview',
	embedAssets: false,
	includeLights: true,
	includeHiddenNodes: true,
	includeSkeletons: true,
	includeExtras: true,
	rotateCoordinateSystem: false,
	lazyLoadMeshes: true,
	budgetProfileId: 'mid-high',
	targetPlatform: 'both',
}


const terrainScatterRuntime = createTerrainScatterLodRuntime({
	lodUpdateIntervalMs: 200,
	visibilityUpdateIntervalMs: 33,
	cullGraceMs: 300,
	cullRadiusMultiplier: 1.2,
	maxBindingChangesPerUpdate: 200,
	chunkStreaming: {
		enabled: true,
	},
	
});

type RuntimePanelMode = 'vehicle' | 'character'
type RuntimePanelCameraMode = 'first-person' | 'follow'
const containerRef = ref<HTMLDivElement | null>(null)
const statsContainerRef = ref<HTMLDivElement | null>(null)
const statusMessage = ref('Waiting for scene data...')
const screenshotBusy = ref(false)
let screenshotStatusTimer: ReturnType<typeof setTimeout> | null = null

const liveUpdatesDisabledSourceUrl = ref<string | null>(null)
const isLiveUpdatesDisabled = computed(() => Boolean(liveUpdatesDisabledSourceUrl.value))

let pendingEnvironmentSettings: EnvironmentSettings | null = null
let currentScenePreviewEnvironmentSettings: EnvironmentSettings | null = null
let slowroadsEnvironment: SlowroadsEnvironmentRuntime | null = null
let slowroadsAmbientLight: THREE.AmbientLight | null = null
/** 官方三件套之一：半球光（sky = 预设 sun 色、ground = 黑）。 */
let slowroadsHemisphereLight: THREE.HemisphereLight | null = null
let currentSlowroadsEnvironmentState: { season: 'spring' | 'summer' | 'autumn' | 'winter'; timeOfDay: 'morning' | 'day' | 'evening' | 'night'; weather: 'clear' | 'overcast' } | null = null
const scenePreviewMultiuserVisiblePeerLimit = ref(DEFAULT_REMOTE_MULTIUSER_VISIBLE_PEERS)

// LOD debug helpers removed

function switchToLivePreviewMode(): void {
	if (typeof window === 'undefined') {
		return
	}
	try {
		const url = new URL(window.location.href)
		url.searchParams.delete('packageUrl')
		url.hash = '#/preview'
		window.location.href = url.toString()
	} catch {
		// ignore
	}
}

function refreshScenePreviewMultiuserContext(document: SceneJsonExportDocument | null | undefined): void {
	scenePreviewMultiuserVisiblePeerLimit.value = resolveMultiuserVisiblePeerLimit(document ?? null)
	setActiveMultiuserSceneId(document?.id ?? null)
}

type ScenePreviewProject = {
	id: string
	name: string
	defaultSceneId: string | null
	lastEditedSceneId: string | null
	sceneOrder: string[]
}

type ScenePreviewSceneEntry =
	| {
			kind: 'embedded'
			id: string
			name: string
			createdAt: string | null
			updatedAt: string | null
			document: SceneJsonExportDocument
			groundHeightSidecar: ArrayBuffer | null
			groundScatterSidecar: ArrayBuffer | null
	  }
	| {
			kind: 'external'
			id: string
			name: string
			createdAt: string | null
			updatedAt: string | null
			sceneJsonUrl: string
	  }

type ScenePreviewProjectPackage = {
	project: ScenePreviewProject
	scenes: ScenePreviewSceneEntry[]
}

const projectBundle = ref<ScenePreviewProjectPackage | null>(null)
const projectSceneIndex = new Map<string, ScenePreviewSceneEntry>()
const liveUpdatesDisabledLabel = computed(() => {
	if (projectBundle.value) {
		return 'Live updates disabled (bundle mode).'
	}
	if (liveUpdatesDisabledSourceUrl.value === 'manual-scene-navigation') {
		return 'Live updates disabled (manual navigation).'
	}
	return 'Live updates disabled.'
})
const isPlaying = ref(true)
let landscapeBuildPumpActive = false
const characterCameraMode = ref<RuntimePanelCameraMode>('first-person')
const volumePercent = ref(100)
const isFullscreen = ref(false)
const lastUpdateTime = ref<string | null>(null)
const warningMessages = ref<string[]>([])

type Vec3Tuple = [number, number, number]
type QuatTuple = [number, number, number, number]

type SceneNodeTransformSnapshot = {
	position: Vec3Tuple
	quaternion: QuatTuple
	scale: Vec3Tuple
}

type SceneViewControlSnapshot = {
	cameraViewState: { mode: CameraViewMode; watchTargetId: string | null }
	isCameraCaged: boolean
	camera: {
		position: Vec3Tuple
		quaternion: QuatTuple
		up: Vec3Tuple
		fov: number
		near: number
		far: number
		zoom: number
	}
	mapTarget: Vec3Tuple | null
	lastOrbit: { position: Vec3Tuple; target: Vec3Tuple }
	nodeTransforms: Record<string, SceneNodeTransformSnapshot>
}

const sceneStateById = new Map<string, SceneViewControlSnapshot>()
const previousSceneById = new Map<string, string>()
const physicsCollisionDebugRuntime = new ScenePreviewPhysicsCollisionDebugRuntime()

const isPhysicsCollisionDebugVisible = ref(DEFAULT_PHYSICS_COLLISION_DEBUG_VISIBLE)
const isMeshCollisionDebugVisible = ref(false)
const physicsCollisionDebugLegend = [
	{ label: '2 m Ground patch（近车）', color: PHYSICS_COLLISION_DEBUG_COLORS.groundPatch },
	{ label: '8 m Roadbed collision（路基）', color: PHYSICS_COLLISION_DEBUG_COLORS.roadbed },
	{ label: 'Road containment（公路隔离墙）', color: PHYSICS_COLLISION_DEBUG_COLORS.roadBoundary },
	{ label: 'Ground chunk / heightfield（通用地面）', color: PHYSICS_COLLISION_DEBUG_COLORS.baseGround },
	{ label: 'DEM terrain chunk（DEM 地形）', color: PHYSICS_COLLISION_DEBUG_COLORS.demTerrain },
	{ label: 'Other colliders（其他）', color: PHYSICS_COLLISION_DEBUG_COLORS.other },
] as const
const isInstancedCullingVisualizationVisible = ref(false)
const isRendererDebugVisible = ref(false)
const isGuideRouteDebugVisible = ref(false)
const isInstancingDebugVisible = ref(false)
const isGroundChunkStatsVisible = ref(false)
const isRuntimeBudgetPanelVisible = ref(false)
let previewTraceCaptureUntilMs = 0
const previewTestInput: HarmonyPreviewTestInput & {
	active: boolean
	expiresAtMs: number
	jumpPulse: boolean
} = reactive({
	active: false,
	expiresAtMs: 0,
	jumpPulse: false,
	moveX: 0,
	moveZ: 0,
	turn: 0,
	jump: false,
	run: false,
	crouch: false,
	interact: false,
})
const runtimeBudgetProfileId = ref<RuntimeResourceBudgetProfileId>('mid-high')
const runtimeBudgetTargetPlatform = ref<RuntimeTargetPlatform>('both')
const isDebugOverlayVisible = computed(
	() =>
		isRendererDebugVisible.value ||
		isInstancingDebugVisible.value ||
		isGroundChunkStatsVisible.value ||
		isMeshCollisionDebugVisible.value,
)

const runtimeBudgetReport = computed<RuntimeResourceBudgetReport | null>(() => {
	const sceneStore = useSceneStore()
	if (!sceneStore.currentSceneId) {
		return null
	}

	const snapshot = sceneStore.createSceneDocumentSnapshot()
	const pixelRatio = Number.isFinite(rendererDebug.pixelRatio) && rendererDebug.pixelRatio > 0
		? rendererDebug.pixelRatio
		: 1
	const width = rendererDebug.width > 0 ? Math.max(1, Math.round(rendererDebug.width / pixelRatio)) : 1
	const height = rendererDebug.height > 0 ? Math.max(1, Math.round(rendererDebug.height / pixelRatio)) : 1

	return estimateEditorSceneRuntimeBudget({
		scene: snapshot,
		viewport: {
			width,
			height,
			pixelRatio,
			hasPostProcessing: false,
		},
		sceneDocumentBytes: 0,
		profileId: runtimeBudgetProfileId.value,
		targetPlatform: runtimeBudgetTargetPlatform.value,
	})
})

const instancedLodVisibleCount = ref(0)
const instancedLodTotalCount = ref(0)
const terrainScatterVisibleCount = ref(0)
const terrainScatterTotalCount = ref(0)
const isDebugMenuOpen = ref(false)
let instancedLodCullingRequestId = 0

const rendererDebug = reactive({
	width: 0,
	height: 0,
	pixelRatio: 1,
	calls: 0,
	triangles: 0,
	renderTriangles: 0,
	groundChunkTriangles: 0,
	groundVisibleChunks: 0,
	geometries: 0,
	textures: 0,
	})

const meshCollisionDebug = reactive({
	sourceCount: 0,
	chunkCount: 0,
	indexing: false,
	pendingChunkCount: 0,
	groundSourceCount: 0,
	groundChunkCount: 0,
	roadBoundaryChunkTotal: 0,
	roadBoundaryChunkCount: 0,
	pendingRoadBoundaryChunkCount: 0,
	groundPatchCount: 0,
	uncoveredReferenceCount: 0,
	referenceCount: 0,
	referenceX: 0,
	referenceY: 0,
	referenceZ: 0,
	chunkKey: '',
	distanceMeters: 0,
	covered: false,
	groundPatchCoverageComplete: false,
})

function resetMeshCollisionDebug(): void {
	meshCollisionDebug.sourceCount = 0
	meshCollisionDebug.chunkCount = 0
	meshCollisionDebug.indexing = false
	meshCollisionDebug.pendingChunkCount = 0
	meshCollisionDebug.groundSourceCount = 0
	meshCollisionDebug.groundChunkCount = 0
	meshCollisionDebug.roadBoundaryChunkTotal = 0
	meshCollisionDebug.roadBoundaryChunkCount = 0
	meshCollisionDebug.pendingRoadBoundaryChunkCount = 0
	meshCollisionDebug.groundPatchCount = 0
	meshCollisionDebug.uncoveredReferenceCount = 0
	meshCollisionDebug.referenceCount = 0
	meshCollisionDebug.referenceX = 0
	meshCollisionDebug.referenceY = 0
	meshCollisionDebug.referenceZ = 0
	meshCollisionDebug.chunkKey = ''
	meshCollisionDebug.distanceMeters = 0
	meshCollisionDebug.covered = false
	meshCollisionDebug.groundPatchCoverageComplete = false
}

function shouldIgnoreDebugTriangleObject(object: THREE.Object3D): boolean {
	let current: THREE.Object3D | null = object
	while (current) {
		const currentName = typeof current.name === 'string' ? current.name : ''
		if (
			currentName === 'GroundChunkDebugHelpers'
			|| currentName === 'AirWallDebug'
			|| currentName.startsWith('GroundChunkDebug')
			|| currentName.startsWith('AirWallDebug')
		) {
			return true
		}
		current = current.parent
	}
	return false
}

function isRuntimeObjectEffectivelyVisible(object: THREE.Object3D | null | undefined): boolean {
	let current = object
	while (current) {
		if (current.visible === false) {
			return false
		}
		current = current.parent
	}
	return true
}

function resolveGeometryTriangleCount(geometry: THREE.BufferGeometry): number {
	const positionAttribute = geometry.getAttribute('position')
	const positionCount = positionAttribute?.count ?? 0
	if (positionCount <= 0) {
		return 0
	}

	const availableElementCount = geometry.index?.count ?? positionCount
	const drawRangeStart = Number.isFinite(geometry.drawRange.start)
		? Math.max(0, Math.trunc(geometry.drawRange.start))
		: 0
	const remainingElementCount = Math.max(0, availableElementCount - drawRangeStart)
	const drawRangeCount = Number.isFinite(geometry.drawRange.count)
		? Math.max(0, Math.trunc(geometry.drawRange.count))
		: remainingElementCount

	return Math.floor(Math.min(remainingElementCount, drawRangeCount) / 3)
}

function estimateSceneTriangleCount(root: THREE.Object3D): number {
	let total = 0
	root.traverseVisible((object) => {
		if (!(object instanceof THREE.Mesh) || shouldIgnoreDebugTriangleObject(object)) {
			return
		}
		const triangleCount = resolveGeometryTriangleCount(object.geometry)
		if (triangleCount <= 0) {
			return
		}
		if (object instanceof THREE.InstancedMesh) {
			total += triangleCount * Math.max(0, Math.trunc(object.count))
			return
		}
		total += triangleCount
	})
	return total
}

type GroundChunkRenderSnapshot = {
	visibleChunkCount: number
	estimatedTriangles: number
	chunkKeys: string[]
}

function collectGroundChunkRenderSnapshot(groundObject: THREE.Object3D | null | undefined): GroundChunkRenderSnapshot {
	if (!groundObject) {
		return {
			visibleChunkCount: 0,
			estimatedTriangles: 0,
			chunkKeys: [],
		}
	}

	let visibleChunkCount = 0
	let estimatedTriangles = 0
	const chunkKeys: string[] = []

	groundObject.traverseVisible((object: THREE.Object3D) => {
		const mesh = object as THREE.Mesh
		if (!mesh.isMesh) {
			return
		}
		const chunk = (mesh.userData?.groundChunk ?? null) as GroundChunkUserData | null
		if (!chunk) {
			return
		}
		visibleChunkCount += 1
		const key = `${chunk.chunkRow}:${chunk.chunkColumn}`
		chunkKeys.push(key)
		const triangleCount = resolveGeometryTriangleCount(mesh.geometry)
		if (triangleCount <= 0) {
			return
		}
		if (mesh instanceof THREE.InstancedMesh) {
			estimatedTriangles += triangleCount * Math.max(0, Math.trunc(mesh.count))
			return
		}
		estimatedTriangles += triangleCount
	})

	chunkKeys.sort()

	return {
		visibleChunkCount,
		estimatedTriangles,
		chunkKeys,
	}
}

const instancingDebug = reactive({
	instancedMesh: 0,
	instancedActive: 0,
	instancedInstanceCount: 0,
	instanceMatrixUploadKb: 0,
	lodVisible: 0,
	lodTotal: 0,
	scatterVisible: 0,
	scatterTotal: 0,
})
const rendererSizeHelper = new THREE.Vector2()
const instancedMatrixUploadMeshes = new Set<THREE.InstancedMesh>()
function appendWarningMessage(message: string): void {
	const trimmed = typeof message === 'string' ? message.trim() : ''
	if (!trimmed) {
		return
	}
	const existing = warningMessages.value
	if (existing.includes(trimmed)) {
		return
	}
	warningMessages.value = [...existing, trimmed]
}

const isVolumeMenuOpen = ref(false)
const isCameraCaged = ref(false)
const memoryFallbackLabel = ref<string | null>(null)

type CameraViewMode = 'level' | 'watching'
const cameraViewState = reactive<{ mode: CameraViewMode; watchTargetId: string | null }>({
	mode: 'level',
	watchTargetId: null,
})
const activeWatchRestoreSnapshot = ref<SceneViewControlSnapshot | null>(null)
// How the controlled character pose is restored when leaving the watch state.
const activeWatchRestorePositionSource = ref<WatchRestorePositionSource>('none')
const watchLeaveVisible = computed(() => shouldLockWatchSubjectControls({
	viewMode: cameraViewState.mode,
	hasRestoreSnapshot: activeWatchRestoreSnapshot.value !== null,
}))
const watchExclusiveUiActive = computed(() => watchLeaveVisible.value)

const resourceProgress = reactive({
	active: false,
	loaded: 0,
	total: 0,
	loadedBytes: 0,
	totalBytes: 0,
	label: '',
})

const sceneSwitching = ref(false)

type PreviewEnvironmentSeason = SlowroadsEnvironmentSettings['season']
type PreviewEnvironmentTimeOfDay = SlowroadsEnvironmentSettings['timeOfDay']
type PreviewEnvironmentWeather = SlowroadsEnvironmentSettings['weather']
type PreviewEnvironmentMenu = 'season' | 'time' | 'weather' | null
type PreviewEnvironmentSwitchPhase = 'idle' | 'covering' | 'loading' | 'revealing'

const previewEnvironmentControlMode = ref<SlowroadsEnvironmentSettings['controlMode']>('default')
const previewEnvironmentHasLandscape = ref(false)
const previewEnvironmentState = reactive<{
	season: PreviewEnvironmentSeason
	timeOfDay: PreviewEnvironmentTimeOfDay
	weather: SlowroadsEnvironmentSettings['weather']
}>({
	season: 'spring',
	timeOfDay: 'day',
	weather: 'clear',
})
const previewEnvironmentMenu = ref<PreviewEnvironmentMenu>(null)
const previewEnvironmentSwitchPhase = ref<PreviewEnvironmentSwitchPhase>('idle')
const previewEnvironmentSwitchProgress = ref(0)
const previewEnvironmentSwitchLoaded = ref(0)
const previewEnvironmentSwitchTotal = ref(0)
const previewEnvironmentSwitchMessage = ref('')
const previewEnvironmentSwitchNotice = ref('')
const previewEnvironmentSwitchTarget = reactive<{
	season: PreviewEnvironmentSeason
	timeOfDay: PreviewEnvironmentTimeOfDay
	weather: PreviewEnvironmentWeather
}>({
	season: 'spring',
	timeOfDay: 'day',
	weather: 'clear',
})
let previewEnvironmentSwitchToken = 0
let previewEnvironmentSessionOverride: {
	season: PreviewEnvironmentSeason
	timeOfDay: PreviewEnvironmentTimeOfDay
	weather: PreviewEnvironmentWeather
} | null = null
let previewEnvironmentSessionSceneId = ''

const previewSeasonIconMap: Record<PreviewEnvironmentSeason, string> = {
	spring: seasonSpringIcon,
	summer: seasonSummerIcon,
	autumn: seasonAutumnIcon,
	winter: seasonWinterIcon,
}
const previewTimeIconMap: Record<PreviewEnvironmentTimeOfDay, string> = {
	morning: timeMorningIcon,
	day: timeDayIcon,
	evening: timeEveningIcon,
	night: timeNightIcon,
}
const previewWeatherIconMap: Record<PreviewEnvironmentWeather, string> = {
	clear: weatherClearIcon,
	overcast: weatherOvercastIcon,
}
const previewSeasonOptions = SEASON_IDS.map((value) => ({
	value,
	label: SEASON_LABELS[value],
	icon: previewSeasonIconMap[value],
}))
const previewTimeOptions = TIME_OF_DAY_ORDER.map((value) => ({
	value,
	label: TIME_OF_DAY_LABELS[value],
	icon: previewTimeIconMap[value],
}))
const previewWeatherOptions = WEATHER_ORDER.map((value) => ({
	value,
	label: WEATHER_LABELS[value],
	icon: previewWeatherIconMap[value],
}))

const previewEnvironmentSwitchBusy = computed(() => (
	previewEnvironmentSwitchPhase.value !== 'idle'
))
const previewEnvironmentSwitchUiVisible = computed(() => (
	previewEnvironmentControlMode.value === 'manual'
	&& previewEnvironmentHasLandscape.value
	&& !previewEnvironmentSwitchBusy.value
	&& !sceneInit.active
	&& sceneInit.stage !== 'error'
	&& !sceneSwitching.value
	&& !isLiveUpdatesDisabled.value
	&& !watchExclusiveUiActive.value
))
const previewEnvironmentSwitchPercent = computed(() => Math.max(
	0,
	Math.min(100, Math.round(previewEnvironmentSwitchProgress.value)),
))

function waitPreviewEnvironmentDelay(milliseconds: number): Promise<void> {
	return new Promise((resolve) => {
		window.setTimeout(resolve, Math.max(0, milliseconds))
	})
}

function resolvePreviewRuntimeEnvironment(document: SceneJsonExportDocument): EnvironmentSettings {
	const sceneId = document.id?.trim() ?? ''
	if (sceneId !== previewEnvironmentSessionSceneId) {
		previewEnvironmentSessionSceneId = sceneId
		previewEnvironmentSessionOverride = null
	}
	const effective = resolveSceneRuntimeEnvironment(document)
	previewEnvironmentHasLandscape.value = collectActiveProceduralLandscapeNodeIds(document.nodes).length > 0
	if (!isRuntimeEnvironmentSwitchEnabled(effective)) {
		previewEnvironmentSessionOverride = null
		return effective
	}
	if (!previewEnvironmentSessionOverride) {
		return effective
	}
	return {
		...effective,
		slowroads: {
			...effective.slowroads,
			...previewEnvironmentSessionOverride,
		},
	}
}

function syncPreviewEnvironmentControlState(settings: EnvironmentSettings): void {
	previewEnvironmentControlMode.value = settings.slowroads.controlMode
	previewEnvironmentState.season = settings.slowroads.season
	previewEnvironmentState.timeOfDay = settings.slowroads.timeOfDay
	previewEnvironmentState.weather = settings.slowroads.weather
}

function syncPreviewLandscapeFrameState(): void {
	const activeCamera = camera
	previewComponentManager.setFrameState({
		cameraWorldPosition: activeCamera
			? {
				x: activeCamera.position.x,
				y: activeCamera.position.y,
				z: activeCamera.position.z,
			}
			: null,
		cameraWorldDirection: activeCamera
			? activeCamera.getWorldDirection(landscapeFrameCameraDirection)
			: null,
		environment: currentSlowroadsEnvironmentState,
	})
}

function togglePreviewEnvironmentMenu(menu: Exclude<PreviewEnvironmentMenu, null>): void {
	if (previewEnvironmentSwitchBusy.value) {
		return
	}
	previewEnvironmentMenu.value = previewEnvironmentMenu.value === menu ? null : menu
}

function closePreviewEnvironmentMenu(): void {
	previewEnvironmentMenu.value = null
}

function handlePreviewEnvironmentSelection(
	kind: PreviewEnvironmentMenu,
	value: PreviewEnvironmentSeason | PreviewEnvironmentTimeOfDay | PreviewEnvironmentWeather,
): void {
	if (!kind || previewEnvironmentSwitchBusy.value) {
		return
	}
	previewEnvironmentMenu.value = null
	const nextSeason = kind === 'season'
		? value as PreviewEnvironmentSeason
		: previewEnvironmentState.season
	const nextTimeOfDay = kind === 'time'
		? value as PreviewEnvironmentTimeOfDay
		: previewEnvironmentState.timeOfDay
	const nextWeather = kind === 'weather'
		? value as PreviewEnvironmentWeather
		: previewEnvironmentState.weather
	if (
		nextSeason === previewEnvironmentState.season
		&& nextTimeOfDay === previewEnvironmentState.timeOfDay
		&& nextWeather === previewEnvironmentState.weather
	) {
		return
	}
	void runPreviewEnvironmentSwitch(nextSeason, nextTimeOfDay, nextWeather)
}

async function runPreviewEnvironmentSwitch(
	nextSeason: PreviewEnvironmentSeason,
	nextTimeOfDay: PreviewEnvironmentTimeOfDay,
	nextWeather: PreviewEnvironmentWeather,
): Promise<void> {
	const targetDocument = currentDocument
	const currentSettings = currentScenePreviewEnvironmentSettings
	if (!targetDocument || !currentSettings || previewEnvironmentSwitchBusy.value) {
		return
	}
	const seasonChanged = nextSeason !== previewEnvironmentState.season
	const startedAt = performance.now()
	const token = ++previewEnvironmentSwitchToken
	previewEnvironmentSwitchTarget.season = nextSeason
	previewEnvironmentSwitchTarget.timeOfDay = nextTimeOfDay
	previewEnvironmentSwitchTarget.weather = nextWeather
	previewEnvironmentSwitchPhase.value = 'covering'
	previewEnvironmentSwitchProgress.value = 0
	previewEnvironmentSwitchLoaded.value = 0
	previewEnvironmentSwitchTotal.value = 0
	previewEnvironmentSwitchNotice.value = ''
	previewEnvironmentSwitchMessage.value = seasonChanged
		? `正在切换到${SEASON_LABELS[nextSeason]} · ${TIME_OF_DAY_LABELS[nextTimeOfDay]} · ${WEATHER_LABELS[nextWeather]}`
		: `正在调整到${TIME_OF_DAY_LABELS[nextTimeOfDay]} · ${WEATHER_LABELS[nextWeather]}`
	previewEnvironmentMenu.value = null

	try {
		await waitPreviewEnvironmentDelay(180)
		if (token !== previewEnvironmentSwitchToken) {
			return
		}
		previewEnvironmentSwitchPhase.value = 'loading'
		previewEnvironmentSwitchMessage.value = seasonChanged
			? `正在下载${SEASON_LABELS[nextSeason]}资源`
			: '正在调整光照与天空'

		if (seasonChanged) {
			const preload = await withProceduralLandscapeSeasonPreloadTimeout(
				preloadProceduralLandscapeSeasonAssets(
					targetDocument.nodes,
					nextSeason,
					{
						onProgress: ({ loaded, total }) => {
							if (token !== previewEnvironmentSwitchToken) {
								return
							}
							previewEnvironmentSwitchLoaded.value = loaded
							previewEnvironmentSwitchTotal.value = total
							previewEnvironmentSwitchProgress.value = total > 0
								? (loaded / total) * 100
								: 100
						},
					},
				),
				PROCEDURAL_LANDSCAPE_SEASON_PRELOAD_TIMEOUT_MS,
			)
			if (token !== previewEnvironmentSwitchToken) {
				return
			}
			if (preload.coreMissingIds.length) {
				throw new Error(`核心季节贴图缺失：${preload.coreMissingIds.slice(0, 3).join(', ')}`)
			}
			previewEnvironmentSwitchLoaded.value = preload.refs.length - preload.missingIds.length
			previewEnvironmentSwitchTotal.value = preload.refs.length
			previewEnvironmentSwitchProgress.value = 100
		} else {
			previewEnvironmentSwitchProgress.value = 100
		}

		const minimumDuration = seasonChanged ? 700 : 450
		const elapsed = performance.now() - startedAt
		if (elapsed < minimumDuration) {
			await waitPreviewEnvironmentDelay(minimumDuration - elapsed)
		}
		if (token !== previewEnvironmentSwitchToken) {
			return
		}

		const nextSettings: EnvironmentSettings = {
			...currentSettings,
			slowroads: {
				...currentSettings.slowroads,
				season: nextSeason,
				timeOfDay: nextTimeOfDay,
			weather: nextWeather,
			},
		}
		previewEnvironmentSessionOverride = {
			season: nextSeason,
			timeOfDay: nextTimeOfDay,
			weather: nextWeather,
		}
		applyEnvironmentSettingsToScene(nextSettings)
		previewEnvironmentState.season = nextSeason
		previewEnvironmentState.timeOfDay = nextTimeOfDay
		previewEnvironmentState.weather = nextWeather
		previewEnvironmentSwitchMessage.value = seasonChanged
			? '正在应用季节材质'
			: '正在应用环境光照'

		if (seasonChanged) {
			const landscapeNodeIds = collectActiveProceduralLandscapeNodeIds(targetDocument.nodes)
			syncPreviewLandscapeFrameState()
			const pump = isPlaying.value
				? null
				: window.setInterval(() => {
					if (token !== previewEnvironmentSwitchToken) {
						return
					}
					syncPreviewLandscapeFrameState()
					previewComponentManager.update(1 / 60, {
						types: PROCEDURAL_LANDSCAPE_UPDATE_TYPES,
					})
				}, 16)
			let application: Awaited<ReturnType<typeof waitForProceduralLandscapeSeasonApplied>>
			try {
				application = await waitForProceduralLandscapeSeasonApplied({
					nodeIds: landscapeNodeIds,
					season: nextSeason,
					getStats: getProceduralLandscapeStats,
					shouldAbort: () => token !== previewEnvironmentSwitchToken,
				})
			} finally {
				if (pump !== null) {
					window.clearInterval(pump)
				}
			}
			if (token !== previewEnvironmentSwitchToken) {
				return
			}
			if (application.status === 'timeout') {
				previewEnvironmentSwitchNotice.value = '季节材质应用超时，已继续显示当前场景。'
				appendWarningMessage(previewEnvironmentSwitchNotice.value)
			}
		}

		await nextTick()
		await yieldToMainThread()
		if (token !== previewEnvironmentSwitchToken) {
			return
		}
		previewEnvironmentSwitchPhase.value = 'revealing'
		previewEnvironmentSwitchMessage.value = '切换完成'
		await waitPreviewEnvironmentDelay(420)
		if (token === previewEnvironmentSwitchToken) {
			previewEnvironmentSwitchPhase.value = 'idle'
			previewEnvironmentSwitchProgress.value = 0
		}
	} catch (error) {
		if (token !== previewEnvironmentSwitchToken) {
			return
		}
		const detail = error instanceof Error ? error.message : String(error)
		previewEnvironmentSwitchNotice.value = `切换失败：${detail}`
		previewEnvironmentSwitchMessage.value = '已保留当前环境'
		previewEnvironmentSwitchPhase.value = 'revealing'
		setTransientStatusMessage(`季节/时间切换失败：${detail}`)
		appendWarningMessage(`季节/时间切换失败：${detail}`)
		await waitPreviewEnvironmentDelay(520)
		if (token === previewEnvironmentSwitchToken) {
			previewEnvironmentSwitchPhase.value = 'idle'
			previewEnvironmentSwitchProgress.value = 0
		}
	}
}
const sceneSwitchOverlayVisible = ref(false)
const sceneSwitchFlashActive = ref(false)

const SCENE_SWITCH_OVERLAY_DELAY_MS = 110
const SCENE_SWITCH_OVERLAY_MIN_VISIBLE_MS = 160
const SCENE_SWITCH_FLASH_FADE_OUT_MS = 180

let sceneSwitchToken = 0
let sceneSwitchShowHandle = 0
let sceneSwitchHideHandle = 0
let sceneSwitchShownAt = 0

const isPreloadOverlayVisible = computed(() => resourceProgress.active || sceneInit.active || sceneSwitchOverlayVisible.value)
const isPreloadFlashVisible = computed(() => sceneSwitchOverlayVisible.value)

function clearSceneSwitchTimers(): void {
	if (sceneSwitchShowHandle) {
		window.clearTimeout(sceneSwitchShowHandle)
		sceneSwitchShowHandle = 0
	}
	if (sceneSwitchHideHandle) {
		window.clearTimeout(sceneSwitchHideHandle)
		sceneSwitchHideHandle = 0
	}
}

function beginSceneSwitch(): number {
	const token = (sceneSwitchToken += 1)
	clearSceneSwitchTimers()
	sceneSwitching.value = true
	updateCameraControlActivation()
	updateCanvasCursor()

	sceneSwitchOverlayVisible.value = false
	sceneSwitchFlashActive.value = false
	sceneSwitchShownAt = 0

	sceneSwitchShowHandle = window.setTimeout(() => {
		if (sceneSwitchToken !== token) {
			return
		}
		sceneSwitchOverlayVisible.value = true
		sceneSwitchShownAt = performance.now()
		requestAnimationFrame(() => {
			if (sceneSwitchToken !== token) {
				return
			}
			sceneSwitchFlashActive.value = true
		})
	}, SCENE_SWITCH_OVERLAY_DELAY_MS)

	return token
}

async function endSceneSwitch(token: number): Promise<void> {
	if (sceneSwitchToken !== token) {
		return
	}
	clearSceneSwitchTimers()

	const finalize = () => {
		if (sceneSwitchToken !== token) {
			return
		}
		sceneSwitchFlashActive.value = false
		sceneSwitchHideHandle = window.setTimeout(() => {
			if (sceneSwitchToken !== token) {
				return
			}
			sceneSwitchOverlayVisible.value = false
			sceneSwitching.value = false
			updateCameraControlActivation()
			updateCanvasCursor()
		}, SCENE_SWITCH_FLASH_FADE_OUT_MS)
	}

	if (!sceneSwitchOverlayVisible.value) {
		sceneSwitching.value = false
		updateCameraControlActivation()
		updateCanvasCursor()
		return
	}

	const elapsed = sceneSwitchShownAt ? performance.now() - sceneSwitchShownAt : 0
	const remaining = Math.max(0, SCENE_SWITCH_OVERLAY_MIN_VISIBLE_MS - elapsed)
	if (remaining > 0) {
		sceneSwitchHideHandle = window.setTimeout(finalize, remaining)
		return
	}
	finalize()
}

function clearBehaviorDelayTimers(): void {
	activeBehaviorDelayTimers.forEach((handle) => window.clearTimeout(handle))
	activeBehaviorDelayTimers.clear()
}

function syncGameplayInputBlockState(nowMs = getVehicleSpeedDisplayNowMs()): void {
	const nextBlocked = gameplayInputBlockRuntime.isBlocked(nowMs)
	if (gameplayInputBlocked.value === nextBlocked) {
		return
	}
	gameplayInputBlocked.value = nextBlocked
	updateCameraControlActivation()
	updateCanvasCursor()
}

function beginGameplayInputBlock(durationSeconds: number): void {
	const nowMs = getVehicleSpeedDisplayNowMs()
	const wasBlocked = gameplayInputBlocked.value
	const deadlineMs = gameplayInputBlockRuntime.block(durationSeconds, nowMs)
	if (deadlineMs <= nowMs) {
		return
	}
	if (!wasBlocked) {
		resetCharacterControlInputs()
		resetVehicleDriveInputs()
	}
	gameplayInputBlocked.value = true
	updateCameraControlActivation()
	updateCanvasCursor()
}

function resetGameplayInputBlock(): void {
	gameplayInputBlockRuntime.reset()
	if (!gameplayInputBlocked.value) {
		return
	}
	gameplayInputBlocked.value = false
	updateCameraControlActivation()
	updateCanvasCursor()
}

function refreshCharacterControlLockState(nowMs = getVehicleSpeedDisplayNowMs()): void {
	const blocked = characterControlLockRuntime.isBlocked(nowMs)
	if (characterControlLocked.value === blocked) {
		return
	}
	characterControlLocked.value = blocked
	if (blocked) {
		resetCharacterControlInputs()
	}
}

function releaseCharacterControlLock(
	sequenceId: string,
	options: { releaseAnimation?: boolean } = {},
): void {
	const active = activeCharacterControlLocks.get(sequenceId)
	if (!active) {
		return
	}
	if (active.timeoutHandle !== null) {
		window.clearTimeout(active.timeoutHandle)
	}
	if (options.releaseAnimation && active.releaseAnimationTargetNodeId) {
		stopBehaviorAnimation(buildBehaviorAnimationPlaybackToken(active.releaseAnimationTargetNodeId))
	}
	activeCharacterControlLocks.delete(sequenceId)
	characterControlLockRuntime.release(sequenceId)
	refreshCharacterControlLockState()
}

function resetCharacterControlLocks(): void {
	activeCharacterControlLocks.forEach((active) => {
		if (active.timeoutHandle !== null) {
			window.clearTimeout(active.timeoutHandle)
		}
	})
	activeCharacterControlLocks.clear()
	characterControlLockRuntime.reset()
	characterControlLocked.value = false
}

function failCharacterControlMove(
	event: Extract<BehaviorRuntimeEvent, { type: 'lock-character-and-move' }>,
	message: string,
): void {
	console.warn('[ScenePreview] Lock character and move failed', {
		sequenceId: event.sequenceId,
		targetNodeId: event.targetNodeId,
		releaseAnimationTargetNodeId: event.releaseAnimationTargetNodeId,
		message,
	})
	releaseCharacterControlLock(event.sequenceId, { releaseAnimation: true })
	resolveBehaviorToken(event.token, { type: 'fail', message })
}

function completeCharacterControlMove(
	event: Extract<BehaviorRuntimeEvent, { type: 'lock-character-and-move' }>,
	controlledNodeId: string,
	targetPose: ReturnType<typeof buildMoveToTargetPose>,
): void {
	if (!activeCharacterControlLocks.has(event.sequenceId)) {
		return
	}
	const object = resolveMoveToSubjectObject(controlledNodeId)
	if (!object) {
		failCharacterControlMove(event, 'Controlled character object is unavailable.')
		return
	}
	applyMoveToSubjectTargetPose(controlledNodeId, targetPose)
	resetMoveToCharacterMotionTelemetry(controlledNodeId, object)
	releaseCharacterControlLock(event.sequenceId)
	syncMoveToControlledCharacterCamera('character', controlledNodeId)
	resolveBehaviorToken(event.token, { type: 'continue' })
}

function finishCharacterControlMove(
	event: Extract<BehaviorRuntimeEvent, { type: 'lock-character-and-move' }>,
): void {
	const active = activeCharacterControlLocks.get(event.sequenceId)
	if (!active) {
		return
	}
	const nowMs = getVehicleSpeedDisplayNowMs()
	if (characterControlLockRuntime.isSequenceActive(event.sequenceId, nowMs)) {
		const deadlineMs = characterControlLockRuntime.getDeadlineMs(event.sequenceId)
		const remainingMs = deadlineMs === null ? 0 : Math.max(1, Math.ceil(deadlineMs - nowMs))
		active.timeoutHandle = window.setTimeout(() => finishCharacterControlMove(event), remainingMs)
		return
	}

	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		failCharacterControlMove(event, 'No controlled character is available.')
		return
	}
	if (
		event.releaseAnimationTargetNodeId
		&& !nodeObjectMap.has(event.releaseAnimationTargetNodeId)
	) {
		failCharacterControlMove(event, 'Animation release target is unavailable.')
		return
	}
	if (event.releaseAnimationTargetNodeId) {
		stopBehaviorAnimation(buildBehaviorAnimationPlaybackToken(event.releaseAnimationTargetNodeId))
	}
	const targetObject = event.targetNodeId ? nodeObjectMap.get(event.targetNodeId) ?? null : null
	if (!targetObject) {
		failCharacterControlMove(event, 'Move target object is unavailable.')
		return
	}

	const targetPose = resolveMoveToTargetPoseFromObject(targetObject)
	void resolveMoveToCharacterTargetPoseForEvent(controlledNodeId, targetPose)
		.then((subjectTargetPose) => {
			completeCharacterControlMove(event, controlledNodeId, subjectTargetPose)
		})
		.catch((error) => {
			console.warn('[ScenePreview] Lock character target pose resolution failed', error)
			failCharacterControlMove(event, 'Unable to resolve the character move target.')
		})
}

function beginCharacterControlMove(
	event: Extract<BehaviorRuntimeEvent, { type: 'lock-character-and-move' }>,
): void {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		failCharacterControlMove(event, 'No controlled character is available.')
		return
	}
	if (!event.targetNodeId || !nodeObjectMap.has(event.targetNodeId)) {
		failCharacterControlMove(event, 'Move target object is unavailable.')
		return
	}
	if (
		event.releaseAnimationTargetNodeId
		&& !nodeObjectMap.has(event.releaseAnimationTargetNodeId)
	) {
		failCharacterControlMove(event, 'Animation release target is unavailable.')
		return
	}

	releaseCharacterControlLock(event.sequenceId, { releaseAnimation: true })
	const nowMs = getVehicleSpeedDisplayNowMs()
	characterControlLockRuntime.block(
		event.sequenceId,
		event.token,
		event.durationSeconds,
		nowMs,
	)
	refreshCharacterControlLockState(nowMs)
	const active: ActiveCharacterControlLock = {
		token: event.token,
		targetNodeId: event.targetNodeId,
		releaseAnimationTargetNodeId: event.releaseAnimationTargetNodeId,
		timeoutHandle: null,
	}
	activeCharacterControlLocks.set(event.sequenceId, active)
	const deadlineMs = characterControlLockRuntime.getDeadlineMs(event.sequenceId) ?? nowMs
	active.timeoutHandle = window.setTimeout(
		() => finishCharacterControlMove(event),
		Math.max(0, Math.ceil(deadlineMs - nowMs)),
	)
}

function clearBehaviorSoundTimers(instance: BehaviorSoundInstance): void {
	if (instance.startTimer !== null) {
		window.clearTimeout(instance.startTimer)
		instance.startTimer = null
	}
	if (instance.stopTimer !== null) {
		window.clearTimeout(instance.stopTimer)
		instance.stopTimer = null
	}
	if (instance.intervalTimer !== null) {
		window.clearTimeout(instance.intervalTimer)
		instance.intervalTimer = null
	}
}

function detachBehaviorSound(sound: THREE.Audio | THREE.PositionalAudio | null): void {
	if (!sound) {
		return
	}
	try {
		if (sound.isPlaying) {
			sound.stop()
		}
	} catch (error) {
		console.warn('[ScenePreview] Failed to stop audio instance', error)
	}
	try {
		sound.disconnect()
	} catch {
		// ignore disconnect errors for partially initialized nodes
	}
	if (sound.parent) {
		sound.parent.remove(sound)
	}
}

function detachBehaviorSoundDistanceGain(instance: BehaviorSoundInstance): void {
	if (!instance.distanceGainNode) {
		return
	}
	try {
		instance.distanceGainNode.disconnect()
	} catch {
		// ignore disconnect errors for partially initialized nodes
	}
	instance.distanceGainNode = null
}

function disposeBehaviorSoundInstance(
	key: string,
	resolution: BehaviorEventResolution | null = null,
): void {
	const instance = activeBehaviorSounds.get(key)
	if (!instance) {
		return
	}
	activeBehaviorSounds.delete(key)
	instance.stopped = true
	clearBehaviorSoundTimers(instance)
	detachBehaviorSoundDistanceGain(instance)
	detachBehaviorSound(instance.sound)
	instance.sound = null
	const finish = instance.onFinish
	instance.onFinish = null
	if (finish && resolution) {
		finish(resolution)
	}
}

function clearBehaviorSounds(): void {
	Array.from(activeBehaviorSounds.keys()).forEach((key) => {
		disposeBehaviorSoundInstance(key, null)
	})
}

function cleanupForUnrelatedSceneSwitch(): void {
	clearBehaviorDelayTimers()
	clearBehaviorSounds()
	resetAnimationControllers()
	waterRuntime.reset()
	clearRuntimePrefabPreviewRoots()
}

function nextSnapshotRevision(): number {
	return Math.max(Date.now(), lastSnapshotRevision + 1)
}

function waitForSnapshotApplied(expectedTimestamp: string, token: number, timeoutMs = 15000): Promise<void> {
	return new Promise((resolve) => {
		if (sceneSwitchToken !== token) {
			resolve()
			return
		}
		if (lastUpdateTime.value === expectedTimestamp) {
			resolve()
			return
		}
		let resolved = false
		let stopUpdateWatch: (() => void) | null = null
		let stopStatusWatch: (() => void) | null = null
		const resolveOnce = () => {
			if (resolved) {
				return
			}
			resolved = true
			stopUpdateWatch?.()
			stopStatusWatch?.()
			resolve()
		}
		stopStatusWatch = watch(statusMessage, (value) => {
			if (sceneSwitchToken !== token) {
				resolveOnce()
				return
			}
			if (typeof value === 'string' && value.startsWith('Failed to load scene')) {
				resolveOnce()
			}
		})
		stopUpdateWatch = watch(
			lastUpdateTime,
			(value) => {
				if (resolved) {
					return
				}
				if (sceneSwitchToken !== token) {
					resolveOnce()
					return
				}
				if (value === expectedTimestamp) {
					resolveOnce()
				}
			},
		)
		window.setTimeout(() => {
			resolveOnce()
		}, timeoutMs)
	})
}

type SceneGraphResourceProgressInfo = Parameters<NonNullable<SceneGraphBuildOptions['onProgress']>>[0]

type ResourceProgressItem = {
	id: string
	assetId: string
	label: string
	kind: SceneGraphResourceProgressInfo['kind']
	progress: number
	bytesTotal: number
	bytesLoaded: number
}

const resourceProgressItems = ref<ResourceProgressItem[]>([])
const resourceAssetInfoMap = new Map<string, { name: string; bytes: number }>()

const assetCacheStore = useAssetCacheStore()
const previewSceneStore = useSceneStore()
const proceduralLandscapeDemOrthoResolver = createProceduralLandscapeDemOrthoResolver({
	getAsset: (assetId) => previewSceneStore.getAsset(assetId),
	ensureAssetFile: (assetId, options) => assetCacheStore.ensureAssetFile(assetId, options),
	ensureCachedFile: (cacheId, url, name) => assetCacheStore.ensureAssetFile(cacheId, {
		downloadUrl: url,
		name,
	}),
})

const editorAssetCache = createEditorRuntimeAssetCache()
const editorAssetLoader = new AssetLoader(editorAssetCache)
let editorResourceCache: ResourceCache | null = null

let activeScenePackageAssetOverrides: SceneGraphBuildOptions['assetOverrides'] | null = null

type SceneInitStage =
	| 'idle'
	| 'preparing'
	| 'building'
	| 'mounting'
	| 'syncingPreviewIndex'
	| 'syncingPhysics'
	| 'syncingScatter'
	| 'finalizing'
	| 'ready'
	| 'cancelled'
	| 'error'

const sceneInitStageWeights: Record<Exclude<SceneInitStage, 'idle' | 'ready' | 'cancelled' | 'error'>, { start: number; span: number }> = {
	preparing: { start: 0, span: 6 },
	building: { start: 6, span: 42 },
	mounting: { start: 48, span: 10 },
	syncingPreviewIndex: { start: 58, span: 12 },
	syncingPhysics: { start: 70, span: 13 },
	syncingScatter: { start: 83, span: 12 },
	finalizing: { start: 95, span: 5 },
}

const sceneInit = reactive({
	active: false,
	stage: 'idle' as SceneInitStage,
	label: '',
	percent: 0,
	stagePercent: 0,
	currentIndex: 0,
	currentTotal: 0,
	indeterminate: false,
})

function resolveSceneInitPercent(stage: SceneInitStage, stagePercent = 0): number {
	if (stage === 'ready') {
		return 100
	}
	if (stage === 'cancelled' || stage === 'error' || stage === 'idle') {
		return Math.max(0, Math.min(100, Math.round(sceneInit.percent)))
	}
	const weight = sceneInitStageWeights[stage]
	if (!weight) {
		return Math.max(0, Math.min(100, Math.round(stagePercent)))
	}
	const normalizedStage = Math.max(0, Math.min(100, stagePercent))
	return Math.max(0, Math.min(100, Math.round(weight.start + ((weight.span * normalizedStage) / 100))))
}

function setSceneInitState(next: {
	stage: SceneInitStage
	label?: string
	stagePercent?: number
	currentIndex?: number
	currentTotal?: number
	indeterminate?: boolean
	active?: boolean
}): void {
	sceneInit.stage = next.stage
	sceneInit.active = next.active ?? (next.stage !== 'ready' && next.stage !== 'cancelled' && next.stage !== 'error')
	sceneInit.label = typeof next.label === 'string' ? next.label : sceneInit.label
	sceneInit.stagePercent = typeof next.stagePercent === 'number' && Number.isFinite(next.stagePercent) ? Math.max(0, Math.min(100, next.stagePercent)) : sceneInit.stagePercent
	sceneInit.percent = resolveSceneInitPercent(next.stage, sceneInit.stagePercent)
	if (typeof next.currentIndex === 'number' && Number.isFinite(next.currentIndex)) {
		sceneInit.currentIndex = Math.max(0, Math.floor(next.currentIndex))
	}
	if (typeof next.currentTotal === 'number' && Number.isFinite(next.currentTotal)) {
		sceneInit.currentTotal = Math.max(0, Math.floor(next.currentTotal))
	}
	if (typeof next.indeterminate === 'boolean') {
		sceneInit.indeterminate = next.indeterminate
	}
}

function clearSceneInitState(): void {
	sceneInit.active = false
	sceneInit.stage = 'idle'
	sceneInit.label = ''
	sceneInit.percent = 0
	sceneInit.stagePercent = 0
	sceneInit.currentIndex = 0
	sceneInit.currentTotal = 0
	sceneInit.indeterminate = false
}

async function yieldToMainThread(): Promise<void> {
	await new Promise<void>((resolve) => {
		const schedule = typeof requestAnimationFrame === 'function'
			? requestAnimationFrame
			: (callback: () => void) => setTimeout(callback, 16)
		schedule(() => resolve())
	})
}

const resourceProgressPercent = computed(() => {
	if (sceneInit.active) {
		return Math.max(0, Math.min(100, Math.round(sceneInit.percent)))
	}
	if (resourceProgress.totalBytes > 0) {
		if (!resourceProgress.totalBytes) {
			return resourceProgress.active ? 0 : 100
		}
		const ratio = resourceProgress.loadedBytes / resourceProgress.totalBytes
		return Math.min(100, Math.max(0, Math.round(ratio * 100)))
	}
	if (!resourceProgress.total) {
		return resourceProgress.active ? 0 : 100
	}
	return Math.min(100, Math.round((resourceProgress.loaded / resourceProgress.total) * 100))
})

const resourceProgressBytesLabel = computed(() => {
	if (sceneInit.active) {
		const countLabel = sceneInit.currentTotal > 0
			? `${Math.max(0, Math.min(sceneInit.currentTotal, Math.floor(sceneInit.currentIndex) + 1))} / ${Math.max(0, Math.floor(sceneInit.currentTotal))}`
			: ''
		return countLabel
	}
	if (resourceProgress.totalBytes > 0) {
		return `${formatByteSize(resourceProgress.loadedBytes)} / ${formatByteSize(resourceProgress.totalBytes)}`
	}
	if (resourceProgress.total > 0) {
		return `Loaded ${resourceProgress.loaded} / ${resourceProgress.total}`
	}
	return ''
})

const resourceProgressTitle = computed(() => {
	if (sceneInit.active) {
		switch (sceneInit.stage) {
			case 'preparing':
				return 'Preparing runtime resources...'
			case 'building':
				return 'Building scene graph...'
			case 'mounting':
				return 'Mounting scene...'
			case 'syncingPreviewIndex':
				return 'Rebuilding preview index...'
			case 'syncingPhysics':
				return 'Syncing physics...'
			case 'syncingScatter':
				return 'Syncing terrain scatter...'
			case 'finalizing':
				return 'Finalizing scene...'
			case 'ready':
				return 'Scene ready'
			case 'cancelled':
				return 'Initialization cancelled'
			case 'error':
				return 'Initialization failed'
			default:
				return 'Initializing scene...'
		}
	}
	return 'Loading resources...'
})

const resourceProgressDetail = computed(() => {
	if (sceneInit.active) {
		return sceneInit.label
	}
	return ''
})

function formatByteSize(value: number | null | undefined): string {
	if (!value || value <= 0) {
		return '0 B'
	}
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	let size = value
	let index = 0
	while (size >= 1024 && index < units.length - 1) {
		size /= 1024
		index += 1
	}
	const digits = index === 0 ? 0 : size >= 100 ? 0 : size >= 10 ? 1 : 2
	return `${size.toFixed(digits)} ${units[index]}`
}

function clampProgressPercent(value: number): number {
	if (!Number.isFinite(value)) {
		return 0
	}
	if (value <= 0) {
		return 0
	}
	if (value >= 100) {
		return 100
	}
	return Math.round(value)
}

function normalizeResourceProgressPercent(info: SceneGraphResourceProgressInfo, previous: number): number {
	if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
		return clampProgressPercent(info.progress)
	}
	if (info.kind !== 'asset') {
		return 100
	}
	if (typeof info.message === 'string' && info.message.trim().length) {
		const messageText = info.message.toLowerCase()
		if (
			messageText.includes('complete') ||
			messageText.includes('completed') ||
			messageText.includes('loaded') ||
			messageText.includes('finished') ||
			messageText.includes('done')
		) {
			return 100
		}
	}
	if (info.total > 0 && info.loaded >= info.total) {
		return 100
	}
	return previous
}

function updateResourceProgressDetails(info: SceneGraphResourceProgressInfo): void {
	const assetId = typeof info.assetId === 'string' ? info.assetId.trim() : ''
	if (!assetId) {
		return
	}
	const assetMeta = resourceAssetInfoMap.get(assetId)
	const fallbackLabel = info.message && info.message.trim().length ? info.message : assetId
	const label = assetMeta?.name ?? fallbackLabel
	const existingIndex = resourceProgressItems.value.findIndex((item) => item.id === assetId)
	const previousItem = existingIndex >= 0 ? resourceProgressItems.value[existingIndex] : null
	const previous = previousItem?.progress ?? 0
	const normalized = normalizeResourceProgressPercent(info, previous)
	const progress = Math.max(previous, normalized)
	const bytesTotal = assetMeta?.bytes ?? previousItem?.bytesTotal ?? 0
	let bytesLoaded = previousItem?.bytesLoaded ?? 0
	if (bytesTotal > 0) {
		const computedLoaded = Math.round((bytesTotal * progress) / 100)
		if (computedLoaded > bytesLoaded) {
			bytesLoaded = Math.min(bytesTotal, computedLoaded)
		}
	}
	const nextItem: ResourceProgressItem = {
		id: assetId,
		assetId,
		label,
		kind: info.kind,
		progress,
		bytesTotal,
		bytesLoaded,
	}
	if (existingIndex >= 0) {
		resourceProgressItems.value.splice(existingIndex, 1, nextItem)
	} else {
		resourceProgressItems.value.push(nextItem)
	}
}

function refreshResourceAssetInfo(document: SceneJsonExportDocument | null | undefined): void {
	resourceAssetInfoMap.clear()
	if (!document?.resourceSummary || !Array.isArray(document.resourceSummary.assets)) {
		return
	}
	document.resourceSummary.assets.forEach((entry) => {
		if (!entry || typeof entry.assetId !== 'string') {
			return
		}
		const assetId = entry.assetId.trim()
		if (!assetId) {
			return
		}
		const name = typeof entry.name === 'string' && entry.name.trim().length ? entry.name.trim() : assetId
		const bytes = Number.isFinite(entry.bytes) && entry.bytes > 0 ? entry.bytes : 0
		resourceAssetInfoMap.set(assetId, { name, bytes })
	})
}

const previewComponentManager = new ComponentManager()
previewComponentManager.registerDefinition(floorComponentDefinition)
previewComponentManager.registerDefinition(terrainFlatteningComponentDefinition)
previewComponentManager.registerDefinition(proceduralCityComponentDefinition)
previewComponentManager.registerDefinition(cityGeneratorComponentDefinition)
previewComponentManager.registerDefinition(wallComponentDefinition)
previewComponentManager.registerDefinition(boundaryWallComponentDefinition)
previewComponentManager.registerDefinition(roadComponentDefinition)
previewComponentManager.registerDefinition(landformComponentDefinition)
previewComponentManager.registerDefinition(guideboardComponentDefinition)
previewComponentManager.registerDefinition(displayBoardComponentDefinition)
previewComponentManager.registerDefinition(billboardComponentDefinition)
previewComponentManager.registerDefinition(signboardComponentDefinition)
previewComponentManager.registerDefinition(viewPointComponentDefinition)
previewComponentManager.registerDefinition(animationComponentDefinition)
previewComponentManager.registerDefinition(skinComponentDefinition)
previewComponentManager.registerDefinition(particleSystemComponentDefinition)
previewComponentManager.registerDefinition(warpGateComponentDefinition)
previewComponentManager.registerDefinition(couponComponentDefinition)
previewComponentManager.registerDefinition(colliderMeshComponentDefinition)
previewComponentManager.registerDefinition(vehicleComponentDefinition)
previewComponentManager.registerDefinition(steerComponentDefinition)
previewComponentManager.registerDefinition(waterComponentDefinition)
previewComponentManager.registerDefinition(behaviorComponentDefinition)
previewComponentManager.registerDefinition(characterControllerComponentDefinition)
previewComponentManager.registerDefinition(cameraBlockerComponentDefinition)
previewComponentManager.registerDefinition(cameraAvoidanceComponentDefinition)
previewComponentManager.registerDefinition(cameraZoneComponentDefinition)
previewComponentManager.registerDefinition(lodComponentDefinition)
previewComponentManager.registerDefinition(guideRouteComponentDefinition)
previewComponentManager.registerDefinition(autoTourComponentDefinition)
previewComponentManager.registerDefinition(sceneStateAnchorComponentDefinition)
previewComponentManager.registerDefinition(groundAnchorComponentDefinition)
previewComponentManager.registerDefinition(groundCollisionSourceComponentDefinition)
previewComponentManager.registerDefinition(nominateComponentDefinition)
previewComponentManager.registerDefinition(preloadableComponentDefinition)
previewComponentManager.registerDefinition(onlineComponentDefinition)
previewComponentManager.registerDefinition(generalMeshComponentDefinition)
previewComponentManager.registerDefinition(houseRigComponentDefinition)
previewComponentManager.registerDefinition(proceduralLandscapeComponentDefinition)
previewComponentManager.registerDefinition(landscapeExclusionZoneComponentDefinition)

const previewNodeMap = new Map<string, SceneNode>()
const previewParentMap = new Map<string, string | null>()

const behaviorRaycaster = new THREE.Raycaster()
const behaviorPointer = new THREE.Vector2()

const LAYER_BEHAVIOR_INTERACTIVE = 1
const LAYER_VEHICLE_INTERACTIVE = 2

function applyInteractionLayers(target: THREE.Object3D, behaviorInteractive: boolean, vehicleInteractive: boolean): void {
	if (behaviorInteractive) {
		target.layers.enable(LAYER_BEHAVIOR_INTERACTIVE)
	} else {
		target.layers.disable(LAYER_BEHAVIOR_INTERACTIVE)
	}

	if (vehicleInteractive) {
		target.layers.enable(LAYER_VEHICLE_INTERACTIVE)
	} else {
		target.layers.disable(LAYER_VEHICLE_INTERACTIVE)
	}
}

function syncInteractionLayersForNonNodeDescendants(root: THREE.Object3D, behaviorInteractive: boolean, vehicleInteractive: boolean): void {
	const stack = [...root.children]
	while (stack.length > 0) {
		const child = stack.pop()
		if (!child) {
			continue
		}

		const childNodeId = child.userData?.nodeId as string | undefined
		if (childNodeId) {
			continue
		}

		applyInteractionLayers(child, behaviorInteractive, vehicleInteractive)
		stack.push(...child.children)
	}
}

function syncInteractionLayersForNode(nodeId: string, object?: THREE.Object3D): void {
	const target = object ?? nodeObjectMap.get(nodeId)
	if (!target) {
		return
	}

	let behaviorInteractive = target.layers.isEnabled(LAYER_BEHAVIOR_INTERACTIVE)

	try {
		const directActions = listRegisteredBehaviorActions(nodeId)
		const hasClick = Array.isArray(directActions) && directActions.includes('click')
		const clickableAncestor = hasClick ? nodeId : resolveClickBehaviorAncestorNodeId(nodeId)
		behaviorInteractive = Boolean(clickableAncestor)
	} catch {
		// keep layer state unchanged if behavior registry is unavailable
	}

	const vehicleNodeId = resolveVehicleAncestorNodeId(nodeId)
	const vehicleInteractive = Boolean(vehicleNodeId)

	applyInteractionLayers(target, behaviorInteractive, vehicleInteractive)
	// Runtime component visuals (Warp Gate, Guideboard, etc.) are attached as non-node children.
	syncInteractionLayersForNonNodeDescendants(target, behaviorInteractive, vehicleInteractive)
}

function syncVehicleSubtreeInteractionLayers(): void {
	previewNodeMap.forEach((_node, nodeId) => {
		if (!resolveVehicleAncestorNodeId(nodeId)) {
			return
		}
		const object = nodeObjectMap.get(nodeId) ?? null
		object?.traverse((child) => {
			applyInteractionLayers(child, true, true)
		})
	})
}

const behaviorAlertVisible = ref(false)
const behaviorAlertTitle = ref('')
const behaviorAlertMessage = ref('')
const behaviorAlertToken = ref<string | null>(null)
const behaviorAlertShowConfirm = ref(true)
const behaviorAlertShowCancel = ref(false)
const behaviorAlertConfirmText = ref('Confirm')
const behaviorAlertCancelText = ref('Cancel')
const behaviorBubbleVisible = ref(false)
const behaviorBubbleTransient = ref(false)
const behaviorBubbleMessage = ref('')
const behaviorBubbleEyebrow = ref('')
const behaviorBubbleTitle = ref('')
const behaviorBubbleStatus = ref('')
const behaviorBubbleToken = ref<string | null>(null)
const behaviorBubbleVariant = ref<'info' | 'success' | 'warning' | 'danger'>('info')
const behaviorBubbleAnimation = ref<'fade' | 'float' | 'scale' | 'shake'>('float')
const behaviorBubbleAnchorMode = ref<'screenFixed' | 'nodeAnchored'>('screenFixed')
const behaviorBubbleAnchorXPercent = ref(50)
const behaviorBubbleAnchorYPercent = ref(12)
const behaviorBubbleOffsetX = ref(0)
const behaviorBubbleOffsetY = ref(-12)
let behaviorBubbleDelayTimer: number | null = null
let behaviorBubbleDismissTimer: number | null = null

const autoTourNoticeTracker = new AutoTourNoticeTracker()
const autoTourMotionSessionActive = ref(false)
const autoTourNoticeVisible = ref(false)
const autoTourNotice = ref<AutoTourNotice | null>(null)
let autoTourNoticeDismissTimer: number | null = null

function clearAutoTourNotice(): void {
	if (autoTourNoticeDismissTimer !== null) {
		window.clearTimeout(autoTourNoticeDismissTimer)
		autoTourNoticeDismissTimer = null
	}
	autoTourNoticeVisible.value = false
	autoTourNotice.value = null
}

function presentAutoTourNotice(notice: AutoTourNotice | null): void {
	if (!notice) {
		return
	}
	clearAutoTourNotice()
	autoTourNotice.value = notice
	autoTourNoticeVisible.value = true
	autoTourNoticeDismissTimer = window.setTimeout(() => {
		autoTourNoticeDismissTimer = null
		autoTourNoticeVisible.value = false
		autoTourNotice.value = null
	}, Math.max(0, notice.durationMs))
}

function beginAutoTourNotice(
	key: string,
	options: { replaceCurrent?: boolean } = {},
): AutoTourNotice {
	if (options.replaceCurrent) {
		autoTourNoticeTracker.clear()
	}
	const notice = autoTourNoticeTracker.begin(key)
	autoTourMotionSessionActive.value = true
	autoTourPaused.value = false
	presentAutoTourNotice(notice)
	return notice
}

function completeAutoTourNotice(key: string, sessionId?: number): void {
	const notice = autoTourNoticeTracker.complete(key, sessionId)
	if (notice) {
		autoTourMotionSessionActive.value = false
		presentAutoTourNotice(notice)
	}
}

function cancelAutoTourNotice(key: string, sessionId?: number): void {
	const activeSessionId = autoTourNoticeTracker.getSessionId(key)
	if (activeSessionId !== null && (sessionId === undefined || activeSessionId === sessionId)) {
		autoTourMotionSessionActive.value = false
	}
	autoTourNoticeTracker.cancel(key, sessionId)
}

type InfoBoardOverlayPlacement = {
	xPercent: number
	yPercent: number
	scale: number
	opacity: number
}

const infoBoardOverlayVisible = ref(false)
const infoBoardOverlayLoading = ref(false)
const infoBoardOverlayNodeId = ref<string | null>(null)
const infoBoardOverlayTitle = ref('展示板')
const infoBoardOverlayContent = ref('')
const infoBoardOverlayPlacement = reactive<InfoBoardOverlayPlacement>({
	xPercent: 78,
	yPercent: 18,
	scale: 1,
	opacity: 1,
})
let infoBoardOverlayGeneration = 0
let infoBoardAudioElement: HTMLAudioElement | null = null
let infoBoardAudioResolved: ResolvedAssetUrl | null = null

const behaviorBubbleStyle = computed(() => ({
	left: behaviorBubbleAnchorMode.value === 'nodeAnchored' ? `${behaviorBubbleAnchorXPercent.value}%` : undefined,
	top: behaviorBubbleAnchorMode.value === 'nodeAnchored' ? `${behaviorBubbleAnchorYPercent.value}%` : undefined,
	'--behavior-bubble-offset-x': `${behaviorBubbleOffsetX.value}px`,
	'--behavior-bubble-offset-y': `${behaviorBubbleOffsetY.value}px`,
}))

const infoBoardPanelStyle = computed(() => ({
	left: `${infoBoardOverlayPlacement.xPercent}%`,
	top: `${infoBoardOverlayPlacement.yPercent}%`,
	transform: `translate(-50%, -50%) scale(${infoBoardOverlayPlacement.scale})`,
	opacity: infoBoardOverlayPlacement.opacity,
	maxWidth: `${Math.round(Math.min(lanternViewportSize.width * 0.84, 560))}px`,
	maxHeight: `${Math.round(Math.min(lanternViewportSize.height * 0.58, lanternViewportSize.height - 128))}px`,
}))

const lanternOverlayVisible = ref(false)
const lanternSlides = ref<LanternSlideDefinition[]>([])
const lanternActiveSlideIndex = ref(0)
const lanternEventToken = ref<string | null>(null)

type PurposeControlRecord = {
	nodeId: string
	buttons: ShowPurposeBehaviorButton[]
	placement: PurposeOverlayPlacement
}

const purposeControlEntries = ref<PurposeControlRecord[]>([])
const purposeControlsVisible = computed(() => purposeControlEntries.value.length > 0)
type WatchUiRestoreState = {
	isDebugMenuOpen: boolean
	isVolumeMenuOpen: boolean
}
const watchUiRestoreState = ref<WatchUiRestoreState | null>(null)

type VehicleDriveControlFlags = {
	forward: boolean
	backward: boolean
	left: boolean
	right: boolean
	brake: boolean
}

type VehicleDriveInputState = {
	throttle: number
	steering: number
	brake: number
	analogThrottle?: number
	analogSteering?: number
	analogBrake?: number
}

const vehicleDriveState = reactive<VehicleDriveRuntimeState>({
	active: false,
	nodeId: null,
	token: null,
	vehicle: null,
	steerableWheelIndices: [],
	wheelCount: 0,
	seatNodeId: null,
	sourceEvent: null,
})

const vehicleDriveUiOverride = ref<'auto' | 'show' | 'hide'>('auto')
const pendingVehicleDriveEvent = ref<Extract<BehaviorRuntimeEvent, { type: 'vehicle-drive' }> | null>(null)
const pendingVehicleDriveRetryRequested = ref(false)
const pendingDefaultSteerDriveEvent = ref<Extract<BehaviorRuntimeEvent, { type: 'vehicle-drive' }> | null>(null)
const pendingDefaultCharacterControlNodeId = ref<string | null>(null)
const vehicleDrivePromptBusy = ref(false)
const vehicleDriveExitBusy = ref(false)
const scenePreviewDriveBindingsReady = ref(false)
const activeAutoTourNodeIds = reactive(new Set<string>())
const activeCharacterAutoTourNodeIds = reactive(new Set<string>())
const characterPlayerControlNodeIdOverride = ref<string | null>(null)
// Auto-tour pause only affects tour (not global playback), and does not change manual-drive behavior.
const autoTourPaused = ref(false)
const autoTourMotionIndicator = computed(() => resolveAutoTourMotionIndicator(
	autoTourMotionSessionActive.value,
	autoTourPaused.value,
))
const targetStopHeldVehicleNodeId = ref<string | null>(null)
const pendingAutoTourManualTakeoverNodeId = ref<string | null>(null)
const pendingAutoTourManualTakeoverParkAtTarget = ref(false)
const pendingAutoTourTargetTakeoverNodeId = ref<string | null>(null)
type AutoTourTargetPose = {
	position: THREE.Vector3
	quaternion: THREE.Quaternion
}
type ManualDrivePoseHandoff = {
	nodeId: string
	bridgeNodeId: string
	worldPosition: THREE.Vector3
	worldQuaternion: THREE.Quaternion
	bridgeTransformCommitted: boolean
}
let manualDrivePoseHandoff: ManualDrivePoseHandoff | null = null

const autoTourFollowNodeId = ref<string | null>(null)
type GuideWaypointMenuItem = PunchScenicDestination & {
	navigationStop: GuideRouteNavigationStop | null
}
const guideWaypointMenuOpen = ref(false)
const guideWaypointMenuItems = ref<GuideWaypointMenuItem[]>([])
const guideWaypointMenuContextRevision = ref(0)
type ActiveGuideRouteNetworkJourney = {
	plan: GuideRouteNetworkJourneyPlan
	actorNodeId: string
	traveler: GuideRouteControllerKind
	stepIndex: number
	handoffs: GuideRouteControllerHandoff[]
	nextHandoffIndex: number
	controllerProxy: boolean
	routeJourney?: GuideRouteJourneyPlan | null
	cancelStraightMovement: (() => void) | null
	noticeSessionId: number
}
let activeGuideRouteNetworkJourney: ActiveGuideRouteNetworkJourney | null = null
let activeNaturalGuideRouteNetworkStep: {
	journey: ActiveGuideRouteNetworkJourney
	nodeId: string
	nextStepIndex: number
} | null = null
// Inactive legacy multi-span branch. Node-level travel modes use the handoff
// list above; these local declarations only keep the old unreachable branch
// type-safe until it is removed from this large view module.
type GuideRouteJourneyPlan = any
type ActiveGuideRouteJourney = any
let activeGuideRouteJourney: GuideRouteJourneyPlan | null = null
const GUIDE_ROUTE_HANDOFF_STOP_PREFIX = '__guide_route_handoff__'
const buildGuideRouteRecoveryCandidates = (_plan: GuideRouteJourneyPlan): any[] => []
const buildGuideRouteJourneySpanWindow = (_plan: GuideRouteJourneyPlan, _index: number): any => null
const advanceGuideRouteRecoveryMonitor = (_state: any, _progress: any, _delta: number) => ({
	state: { anchorM: 0, stalledSeconds: 0 },
	triggered: false,
})
type GuideRoutePreviewProxy = {
	id: string
	kind: GuideRouteControllerKind
	object: THREE.Mesh<THREE.CapsuleGeometry, THREE.MeshStandardMaterial>
}
const guideRoutePreviewProxies = new Map<string, GuideRoutePreviewProxy>()
let guideRoutePreviewProxySequence = 0
let currentGuideRoutePreviewControllerId: string | null = null
const guideRouteVehicleGroundOffsets = new Map<string, number>()
let guideRouteArrivedCameraHold = false
let guideRouteArrivedCharacterCameraNodeId: string | null = null
let guideRouteKinematicVehicleNodeId: string | null = null

function resolveGuideRouteNetworkTravelSpeed(
	traveler: GuideRouteControllerKind,
	autoTourProps: Partial<{ speedMps?: unknown }> | null | undefined,
): number {
	const requestedSpeed = Number(autoTourProps?.speedMps)
	const legacyDefault = 40 / 3.6
	if (
		!Number.isFinite(requestedSpeed)
		|| requestedSpeed <= 0
		|| Math.abs(requestedSpeed - legacyDefault) <= 0.05
	) {
		return traveler === 'vehicle' ? 4 : 1.4
	}
	return requestedSpeed
}

function resolveGuideRouteNetworkTravelQuaternion(
	journey: ActiveGuideRouteNetworkJourney,
	forward: THREE.Vector3,
): THREE.Quaternion {
	const actorNode = resolveNodeById(journey.actorNodeId)
	const actorVehicle = actorNode ? resolveVehicleComponent(actorNode) : null
	const vehicleAxes = actorVehicle
		? clampVehicleComponentProps(actorVehicle.props)
		: journey.traveler === 'vehicle'
			? { indexRightAxis: 2, indexUpAxis: 1, indexForwardAxis: 0 }
			: null
	if (vehicleAxes && forward.x * forward.x + forward.z * forward.z > 1e-8) {
		return createVehicleTravelQuaternion(
			vehicleAxes,
			forward,
			new THREE.Vector3(0, 1, 0),
		)
	}
	const actorCharacter = actorNode ? resolveCharacterControllerComponent(actorNode) : null
	if (actorCharacter || (!actorNode && journey.traveler === 'character')) {
		const localForward = actorCharacter
			? resolveControlNodeLocalForwardAxis(actorNode, new THREE.Vector3())
			: new THREE.Vector3(1, 0, 0)
		return createHorizontalTravelQuaternion(localForward, forward)
	}
	if (forward.x * forward.x + forward.z * forward.z > 1e-8) {
		return new THREE.Quaternion().setFromAxisAngle(
			new THREE.Vector3(0, 1, 0),
			Math.atan2(forward.x, forward.z),
		)
	}
	const proxy = guideRoutePreviewProxies.get(journey.actorNodeId)
	return proxy?.object.quaternion.clone()
		?? nodeObjectMap.get(journey.actorNodeId)?.getWorldQuaternion(new THREE.Quaternion())
		?? new THREE.Quaternion()
}

function resolveGuideRouteNetworkForwardAfterTeleport(
	journey: ActiveGuideRouteNetworkJourney,
	origin: THREE.Vector3,
): THREE.Vector3 | null {
	let cursor = origin.clone()
	for (let index = journey.stepIndex + 1; index < journey.plan.steps.length; index += 1) {
		const step = journey.plan.steps[index]!
		if (step.kind === 'route') {
			const points = buildGuideRouteNetworkRoutePoints(
				step.routeNodeId,
				step.startDistanceM,
				step.endDistanceM,
				step.direction,
			)
			const next = points?.find((point) => {
				const dx = point.x - cursor.x
				const dz = point.z - cursor.z
				return dx * dx + dz * dz > 1e-6
			})
			if (next) {
				const direction = next.clone().sub(cursor)
				direction.y = 0
				if (direction.lengthSq() > 1e-8) {
					return direction.normalize()
				}
			}
			continue
		}
		const destination = resolveGuideRouteNetworkStopPosition(step.to)
		if (!destination) {
			continue
		}
		if (step.kind === 'physical-link') {
			const direction = destination.clone().sub(cursor)
			direction.y = 0
			if (direction.lengthSq() > 1e-8) {
				return direction.normalize()
			}
		}
		// Consecutive teleports: the final cursor is used to resolve the next
		// real travel segment, while retaining it as the fallback displacement.
		cursor = destination.clone()
	}
	return null
}
let guideCharacterDriveInput: {
	nodeId: string
	moveX: number
	moveZ: number
	turn: number
	gait: 'analog'
} | null = null
let guideKinematicCharacterAnimationInput: {
	nodeId: string
} | null = null
let guideCharacterDriveGroundY: number | null = null
let guideRouteJourneyActivationTimer: number | null = null
let guideRouteJourneyActivationRetryCount = 0
const guideWaypointMenuActorNodeId = computed<string | null>(() => (
	guideWaypointMenuContextRevision.value,
	resolveCurrentGuideWaypointActorNodeId()
))
const guideWaypointMenuRouteNodeId = computed<string | null>(() => {
	guideWaypointMenuContextRevision.value
	const actor = resolveAutoTourComponent(resolveNodeById(guideWaypointMenuActorNodeId.value ?? ''))
	return actor?.props?.routeNodeId?.trim() || null
})
const guideWaypointMenuVisible = computed(() => (
	guideWaypointMenuItems.value.length > 0
))
const autoTourVehicleFollowCamera = new VehicleFollowCameraRig()
const autoTourCameraFollowState = autoTourVehicleFollowCamera.follow
const autoTourCameraFollowAnchorScratch = new THREE.Vector3()
const autoTourCameraFollowForwardScratch = new THREE.Vector3()
const autoTourCameraSteeringLastAnchor = new THREE.Vector3()
const autoTourCameraSteeringLastForward = new THREE.Vector3()
const autoTourCameraSteeringPositionScratch = new THREE.Vector3()
const autoTourCameraSteeringTravelScratch = new THREE.Vector3()
const autoTourCameraFallbackForwardScratch = new THREE.Vector3()
const autoTourCameraObjectQuaternionScratch = new THREE.Quaternion()
const autoTourCameraFollowBox = new THREE.Box3()
const autoTourCameraFollowOffsetScratch = new THREE.Vector3()
const autoTourCameraObjectMetricsByNodeId = new Map<string, {
	anchorLocal: THREE.Vector3
	width: number
	height: number
	length: number
}>()
let autoTourCameraSteeringHasSample = false
let autoTourActiveSyncAccumSeconds = 0
const AUTO_TOUR_CAMERA_WORLD_UP = new THREE.Vector3(0, 1, 0)
const vehicleDriveCameraHandoff = createCameraPoseTransitionState()
const characterGuideArrivalCameraHandoff = createCameraPoseTransitionState(0.35)

const vehicleDrivePrompt = computed(() => {
	const event = pendingVehicleDriveEvent.value
	const eventTargetNodeId = event?.targetNodeId ?? event?.nodeId ?? null
	const targetNodeId = eventTargetNodeId
	const node = targetNodeId ? resolveNodeById(targetNodeId) : null
	if (!node) {
		return {
			visible: false,
			label: '',
			busy: false,
			targetNodeId: null,
			sourceEvent: null,
			showDrive: false,
			showClose: false,
		}
	}
	const label = node?.name?.trim() || targetNodeId || 'Vehicle'
	const canDrive = Boolean(event && resolveVehicleComponent(node))
	const isTouring = Boolean(
		targetNodeId
		&& (
			activeAutoTourNodeIds.has(targetNodeId)
			|| activeCharacterAutoTourNodeIds.has(targetNodeId)
		),
	)
	const showDrive = canDrive && !isTouring
	return {
		visible: showDrive,
		label,
		busy: vehicleDrivePromptBusy.value,
		targetNodeId,
		sourceEvent: event,
		showDrive,
		showClose: showDrive,
	}
})

type LanternTextState = { text: string; loading: boolean; error: string | null }
type LanternImageState = { url: string | null; loading: boolean; error: string | null }

const lanternTextState = reactive<Record<string, LanternTextState>>({})
const lanternTextPromises = new Map<string, Promise<void>>()
const lanternImageState = reactive<Record<string, LanternImageState>>({})
const lanternImagePromises = new Map<string, Promise<void>>()
const lanternImageNaturalSize = reactive({ width: 0, height: 0 })
const lanternViewportSize = reactive({
	width: typeof window !== 'undefined' ? window.innerWidth : 1280,
	height: typeof window !== 'undefined' ? window.innerHeight : 720,
})
const lanternViewerRoot = ref<HTMLElement | ComponentPublicInstance | null>(null)
let lanternViewerInstance: Viewer | null = null
const lanternViewerOptions: ViewerOptions = {
	inline: false,
	toolbar: true,
	navbar: false,
	title: false,
	tooltip: false,
	movable: true,
	zoomable: true,
	rotatable: false,
	scalable: false,
	transition: false,
	fullscreen: true,
	zIndex: 2300,
}

function ensureEditorResourceCache(
	document: SceneJsonExportDocument,
	options: SceneGraphBuildOptions,
): ResourceCache {
	if (!editorResourceCache) {
		editorResourceCache = new ResourceCache(document, options, editorAssetLoader)
	} else {
		editorResourceCache.setContext(document, options)
	}
	return editorResourceCache
}

const activeBehaviorDelayTimers = new Map<string, number>()
const activeBehaviorAnimations = new Map<string, () => void>()
type BehaviorSoundInstance = {
	key: string
	params: Extract<BehaviorRuntimeEvent, { type: 'play-sound' }>['params']
	targetNodeId: string | null
	sound: THREE.Audio | THREE.PositionalAudio | null
	distanceGainNode: GainNode | null
	startTimer: number | null
	stopTimer: number | null
	intervalTimer: number | null
	onFinish: ((resolution: BehaviorEventResolution) => void) | null
	stopped: boolean
	startedAt: number
}

const behaviorAudioLoader = new THREE.AudioLoader()
const behaviorAudioBufferCache = new Map<string, AudioBuffer>()
const pendingBehaviorAudioBufferRequests = new Map<string, Promise<AudioBuffer | null>>()
const activeBehaviorSounds = new Map<string, BehaviorSoundInstance>()
const behaviorSoundDistanceScratch = new THREE.Vector3()
const nodeAnimationRuntime = new SceneAnimationRuntimeManager()
const characterControllerAnimationRuntime = new CharacterControllerAnimationRuntimeManager()
const characterPoseLockRuntime = new CharacterPoseLockRuntime()
const gameplayInputBlockRuntime = new InputBlockRuntime()
const characterControlLockRuntime = new CharacterControlLockRuntime()
type ActiveCharacterControlLock = {
	token: string
	targetNodeId: string
	releaseAnimationTargetNodeId: string | null
	timeoutHandle: number | null
}
const activeCharacterControlLocks = new Map<string, ActiveCharacterControlLock>()
type CharacterBehaviorPoseExitState = {
	ownerNodeId: string
	bodyId: number | null
}
const characterBehaviorPoseExitStates = new Map<string, CharacterBehaviorPoseExitState>()
const characterBehaviorCollisionTokensByBodyId = new Map<number, Set<string>>()
const characterBehaviorCollisionQueues = new Map<number, Promise<void>>()
const characterAutoTourRuntime = new CharacterAutoTourRuntimeManager()
const behaviorProximityCandidates = new Map<string, BehaviorProximityCandidate>()
const behaviorProximityState = new Map<string, BehaviorProximityState>()
type BehaviorCollisionState = {
	subjectKey: string
	inside: boolean
}

type ScenePreviewCollisionSubject = {
	nodeId: string
	object: THREE.Object3D
	bodyId: number | null
}

const behaviorCollisionCandidates = new Set<string>()
const behaviorCollisionState = new Map<string, BehaviorCollisionState>()
const behaviorCollisionTargetBoxScratch = new THREE.Box3()
const behaviorCollisionSubjectBoxScratch = new THREE.Box3()
const behaviorCollisionPointScratch = new THREE.Vector3()
const rgbeLoader = new HDRLoader().setDataType(THREE.FloatType)
type ScenePreviewKtx2Loader = Awaited<ReturnType<typeof createKtx2Loader>>
const materialTextureCache = new Map<string, THREE.Texture>()
const pendingMaterialTextureRequests = new Map<string, Promise<THREE.Texture | null>>()


// Baked ground preview loader disabled — function removed.






const MAX_CONCURRENT_LAZY_LOADS = 2

type StatsInstance = {
	dom: HTMLDivElement
	showPanel: (id: number) => void
	begin: () => void
	end: () => number
	update: () => void
}

const StatsFactory = Stats as unknown as () => StatsInstance

let fpsStats: StatsInstance | null = null
let memoryStats: StatsInstance | null = null

type LazyPlaceholderState = {
	nodeId: string
	container: THREE.Object3D | null
	placeholder: THREE.Object3D
	assetId: string
	objectPath: number[] | null
	boundingSphere: THREE.Sphere | null
	loading: boolean
	loaded: boolean
	pending: Promise<void> | null
}

const lazyPlaceholderStates = new Map<string, LazyPlaceholderState>()
const deferredInstancingNodeIds = new Set<string>()
let lazyLoadMeshesEnabled = true
let activeLazyLoadCount = 0
const tempOutlineSphere = new THREE.Sphere()
const tempOutlineScale = new THREE.Vector3()

const CAMERA_HEIGHT = 1.7
const DEFAULT_SCENE_CAMERA_FAR = 2000
/**
 * 远裁剪面上限（米）：覆盖雾尺度上限 16×（场景雾 16km，天空 32km）仍有余量。
 * 远裁剪面只做「雾收满之后的兜底」，正常观测距离由雾决定。
 */
const SCENE_CAMERA_FAR_MAX = 30000
/**
 * 远裁剪面相对雾远端的余量：雾必须先收满、再轮到裁切，否则远端地形会被硬裁出
 * 一条生硬的边（42.7km DEM 对齐 lab 后雾尺度 ×14.22 → 雾远端 14.22km；
 * 固定 far=2000m 时只看到 2km 内的雾，地形轮廓直接切在天穹平面上）。
 */
const SCENE_CAMERA_FAR_FOG_MARGIN = 1.25
const sourceAssetViewDistanceBoundsScratch = new THREE.Box3()
const sourceAssetViewDistanceSizeScratch = new THREE.Vector3()
const tempDirection = new THREE.Vector3()
const landscapeFrameCameraDirection = new THREE.Vector3()
const tempTarget = new THREE.Vector3()
const tempQuaternion = new THREE.Quaternion()
const protagonistPosePosition = new THREE.Vector3()
const protagonistPoseDirection = new THREE.Vector3()
const protagonistPoseTarget = new THREE.Vector3()
const characterFollowAnchorPosition = new THREE.Vector3()
const characterFollowForwardScratch = new THREE.Vector3()
const characterFollowGroundNormalScratch = new THREE.Vector3(0, 1, 0)
const tempBox = new THREE.Box3()
const tempCameraMatrix = new THREE.Matrix4()
const cameraViewFrustum = new THREE.Frustum()
const instancedCullingBox = new THREE.Box3()
const instancedCullingSphere = new THREE.Sphere()
const instancedCullingWorldPosition = new THREE.Vector3()
const VEHICLE_CAMERA_DEFAULT_LOOK_DISTANCE = 6
const VEHICLE_FOLLOW_DISTANCE_MIN = 4
const VEHICLE_FOLLOW_DISTANCE_MAX = 26
const VEHICLE_FOLLOW_CAMERA_TUNING = createBackFollowCameraTuning({
	distanceMin: 4.0,
	distanceMax: 8.0,
	heightMin: 2.0,
	positionLerpSpeed: 14,
	targetLerpSpeed: 3.2,
	headingLerpSpeed: 2.4,
})
const VEHICLE_FOLLOW_CAMERA_VELOCITY_LERP_SPEED = 8
const VEHICLE_FOLLOW_CAMERA_STEERING_LOOK_SCALE = 0
const VEHICLE_FOLLOW_COMFORT_POLICY = Object.freeze({
	enabled: true,
	naturalFrequencyHz: DEFAULT_VEHICLE_FOLLOW_COMFORT_FREQUENCY_HZ,
})
const AUTO_TOUR_VEHICLE_FOLLOW_CAMERA_TUNING = createBackFollowCameraTuning({
	...VEHICLE_FOLLOW_CAMERA_TUNING,
	// Auto-tour anchors come from sampled visual terrain rather than a physics body.
	// Damp the resulting sub-frame position steps without changing manual driving.
	positionLerpSpeed: 12,
	targetLerpSpeed: 4.8,
	headingLerpSpeed: 2.8,
	motionSpeedThreshold: 0.1,
	motionSpeedFull: 3.5,
	motionBlendSpeed: 2.4,
	motionDistanceBoost: 0.12,
	motionHeightBoost: 0.08,
})
const SKY_ENVIRONMENT_INTENSITY = 0.35
const DEFAULT_BACKGROUND_COLOR = 0x0d0d12
const DEFAULT_TONE_MAPPING_EXPOSURE = 1
const CAMERA_WATCH_TWEEN_DURATION = 0.45
const CAMERA_LEVEL_TWEEN_DURATION = 0.35
type CameraLookTweenMode = 'orbit'
type CameraProjectionState = {
	fov: number
	near: number
	far: number
	zoom: number
}
type CameraLookTween = {
	mode: CameraLookTweenMode
	fromPosition: THREE.Vector3
	toPosition: THREE.Vector3
	fromTarget: THREE.Vector3
	toTarget: THREE.Vector3
	fromProjection: CameraProjectionState
	toProjection: CameraProjectionState
	duration: number
	elapsed: number
	onComplete?: (() => void) | null
}
let activeCameraLookTween: CameraLookTween | null = null

type ActiveCameraShotRuntime = {
	timeline: CameraShotTimeline
	elapsed: number
	token: string | null
	endPolicy: 'stayAtFinal' | 'restorePrevious'
	restoreState: CameraShotPose & {
		controlsEnabled: boolean
		viewMode: CameraViewMode
		viewTargetNodeId: string | null
	}
}

let activeCameraShotRuntime: ActiveCameraShotRuntime | null = null
let cameraShotFinalPoseHeld = false
let cameraNodeReferencePoseHeld = false
let cameraNodeReferencePose: CameraNodeReferencePose | null = null
let cameraNodeReferenceTargetNodeId: string | null = null
let cameraNodeReferenceRestoreControlsEnabled: boolean | null = null
const CAMERA_DEBUG_LOG_LIMIT = 500
const CAMERA_RECOVERY_TRACE_DURATION_MS = 8000
const CAMERA_RECOVERY_TRACE_INTERVAL_MS = 100
const cameraDebugLog: HarmonyPreviewCameraDebugEntry[] = []
let cameraDebugSequence = 0
let cameraRecoveryTraceUntilMs = 0
let nextCameraRecoveryTraceAtMs = 0
let lastCharacterFollowCameraUpdate = {
	timeMs: 0,
	deltaSeconds: 0,
	immediate: false,
	result: false,
	reason: 'not-called',
}
const cameraShotTargetScratch = new THREE.Vector3()
const cameraShotForwardScratch = new THREE.Vector3()
const cameraShotLookAtScratch = new THREE.Vector3()

function recordCameraDebug(event: string, data: Record<string, unknown> = {}): void {
	const now = performance.now()
	const entry: HarmonyPreviewCameraDebugEntry = {
		sequence: ++cameraDebugSequence,
		timeMs: Math.round(now * 10) / 10,
		timestamp: new Date().toISOString(),
		event,
		data,
	}
	cameraDebugLog.push(entry)
	if (cameraDebugLog.length > CAMERA_DEBUG_LOG_LIMIT) {
		cameraDebugLog.splice(0, cameraDebugLog.length - CAMERA_DEBUG_LOG_LIMIT)
	}
	console.info(`[CameraRecoveryDebug #${entry.sequence}] ${event}`, data)
}

function beginCameraRecoveryTrace(label: string): void {
	const now = performance.now()
	cameraRecoveryTraceUntilMs = Math.max(
		cameraRecoveryTraceUntilMs,
		now + CAMERA_RECOVERY_TRACE_DURATION_MS,
	)
	nextCameraRecoveryTraceAtMs = now
	recordCameraDebug('trace-begin', {
		label,
		untilMs: Math.round(cameraRecoveryTraceUntilMs),
		state: buildCameraRecoveryDebugState(),
	})
}

function sampleCameraRecoveryTraceIfDue(): void {
	if (!cameraRecoveryTraceUntilMs) {
		return
	}
	const now = performance.now()
	if (now >= cameraRecoveryTraceUntilMs) {
		cameraRecoveryTraceUntilMs = 0
		recordCameraDebug('trace-end', {
			state: buildCameraRecoveryDebugState(),
		})
		return
	}
	if (now < nextCameraRecoveryTraceAtMs) {
		return
	}
	nextCameraRecoveryTraceAtMs = now + CAMERA_RECOVERY_TRACE_INTERVAL_MS
	recordCameraDebug('trace-sample', {
		state: buildCameraRecoveryDebugState(),
	})
}

function setCharacterFollowCameraUpdateDebug(
	reason: string,
	result: boolean,
	deltaSeconds: number,
	immediate: boolean,
): void {
	lastCharacterFollowCameraUpdate = {
		timeMs: Math.round(performance.now() * 10) / 10,
		deltaSeconds,
		immediate,
		result,
		reason,
	}
}

function isCameraShotCameraPoseLocked(): boolean {
	return shouldCameraShotOwnCameraPose({
		active: Boolean(activeCameraShotRuntime),
		holdFinalPose: cameraShotFinalPoseHeld || cameraNodeReferencePoseHeld,
	})
}

function releaseCameraNodeReferencePoseHold(restoreControls = true, reason = 'unspecified'): boolean {
	if (!cameraNodeReferencePoseHeld) {
		return false
	}
	const previousTargetNodeId = cameraNodeReferenceTargetNodeId
	const stateBefore = buildCameraRecoveryDebugState()
	cameraNodeReferencePoseHeld = false
	cameraNodeReferencePose = null
	cameraNodeReferenceTargetNodeId = null
	const restoreEnabled = cameraNodeReferenceRestoreControlsEnabled
	cameraNodeReferenceRestoreControlsEnabled = null
	if (restoreControls && mapControls && restoreEnabled !== null) {
		mapControls.enabled = restoreEnabled
	}
	recordCameraDebug('node-reference-release', {
		reason,
		restoreControls,
		previousTargetNodeId,
		restoreControlsEnabled: restoreEnabled,
		stateBefore,
		stateAfter: buildCameraRecoveryDebugState(),
	})
	return true
}

function applyCameraNodeReferencePose(pose: CameraNodeReferencePose, targetNodeId: string | null = null): boolean {
	const activeCamera = camera
	if (!activeCamera) {
		return false
	}
	if (!cameraNodeReferencePoseHeld) {
		cameraNodeReferenceRestoreControlsEnabled = mapControls?.enabled ?? null
	}
	cameraNodeReferencePoseHeld = true
	cameraNodeReferencePose = {
		position: pose.position.clone(),
		quaternion: pose.quaternion.clone(),
		forward: pose.forward.clone(),
		up: pose.up.clone(),
	}
	cameraNodeReferenceTargetNodeId = targetNodeId
	activeCamera.position.copy(pose.position)
	activeCamera.quaternion.copy(pose.quaternion).normalize()
	if (mapControls) {
		mapControls.enabled = false
		mapControls.target.copy(pose.position).addScaledVector(pose.forward, 3)
	}
	lastOrbitState.position.copy(activeCamera.position)
	lastOrbitState.target.copy(mapControls?.target ?? cameraShotTargetScratch.copy(pose.position).addScaledVector(pose.forward, 3))
	scenePreviewPerf.markInstancedCullingDirty()
	recordCameraDebug('node-reference-apply', {
		targetNodeId,
		pose: {
			position: pose.position.toArray(),
			forward: pose.forward.toArray(),
			up: pose.up.toArray(),
		},
		state: buildCameraRecoveryDebugState(),
	})
	return true
}

function updateCameraNodeReferencePoseForFrame(activeCamera: THREE.PerspectiveCamera): void {
	const pose = cameraNodeReferencePose
	if (!pose) {
		return
	}
	activeCamera.position.copy(pose.position)
	activeCamera.quaternion.copy(pose.quaternion).normalize()
	if (mapControls) {
		mapControls.enabled = false
		mapControls.target.copy(pose.position).addScaledVector(pose.forward, 3)
	}
	lastOrbitState.position.copy(activeCamera.position)
	lastOrbitState.target.copy(mapControls?.target ?? cameraShotTargetScratch.copy(pose.position).addScaledVector(pose.forward, 3))
}
const assetObjectUrlCache = new Map<string, string>()
const DISPLAY_BOARD_RESOLVER_KEY = '__harmonyResolveDisplayBoardMedia'

type ResolvedAssetUrl = { url: string; mimeType?: string | null; dispose?: () => void }

let renderer: THREE.WebGLRenderer | null = null
let neutralHouseRigEnvironment: NeutralPbrEnvironment | null = null
let scene: THREE.Scene | null = null
let guideNetworkDebugOverlay: THREE.Group | null = null
let guideNetworkDebugActorMarker: THREE.Mesh | null = null
let guideRouteAllDebugOverlay: THREE.Group | null = null
let camera: THREE.PerspectiveCamera | null = null
let listener: THREE.AudioListener | null = null
let rootGroup: THREE.Group | null = null
let renderOptimizationRootGroup: THREE.Group | null = null
let sceneRenderOptimizer: ViewerRenderOptimizer | null = null
let sceneSunLightRuntime: SceneSunLightRuntime | null = null
const PREVIEW_SUN_POSITION = new THREE.Vector3(0, 1000, 0)

async function ensureKtx2Loader(): Promise<ScenePreviewKtx2Loader | null> {
	if (!renderer) {
		return null
	}
	return await createKtx2Loader(renderer, { transcoderPath: FAST_KTX2_TRANSCODER_PATH })
}

function disposeKtx2Loader() {
	// Shared KTX2 loader is cached globally and reused across preview lifetimes.
}

function ensureSceneSunLightRuntime(): SceneSunLightRuntime | null {
	if (!scene) {
		disposeSceneSunLightRuntime()
		return null
	}
	if (!sceneSunLightRuntime) {
		sceneSunLightRuntime = createSceneSunLightRuntime(scene)
		syncSceneSunPosition()
	}
	return sceneSunLightRuntime
}

function disposeSceneSunLightRuntime(): void {
	sceneSunLightRuntime?.dispose()
	sceneSunLightRuntime = null
}

function syncSceneSunPosition(color = '#ffffff', intensity = 3): void {
	sceneSunLightRuntime?.sync(PREVIEW_SUN_POSITION, intensity, color)
}

/**
 * Slow Roads 场景级环境运行时（天空/云/星空/降雪/三色雾 + 预设光照）。
 * preview 里雾始终生效。
 */
function ensureSlowroadsEnvironmentRuntime(): void {
	if (slowroadsEnvironment || !scene || !camera || !renderer) {
		return
	}
	const activeScene = scene
	const assetStore = getSharedSlowroadsAssetStore({
		maxTextureSize: renderer.capabilities.maxTextureSize,
		maxAnisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
	})
	slowroadsEnvironment = createSlowroadsEnvironmentRuntime({
		scene: activeScene,
		camera,
		renderer,
		assetStore,
		// preview 直出画布（无后处理）：雾色按输出色空间下发，与 lab 一致。
		applyLighting: (state) => {
			if (!slowroadsAmbientLight) {
				slowroadsAmbientLight = new THREE.AmbientLight('#ffffff', 1)
				slowroadsAmbientLight.name = 'slowroads-ambient-light'
				activeScene.add(slowroadsAmbientLight)
			}
			slowroadsAmbientLight.color.copy(state.ambientColor)
			slowroadsAmbientLight.intensity = state.ambientIntensity
			// 官方三件套的第三盏：半球光（sky = 预设 sun 色、ground = 黑）。
			if (!slowroadsHemisphereLight) {
				slowroadsHemisphereLight = new THREE.HemisphereLight('#ffffff', 0x000000, 1)
				slowroadsHemisphereLight.name = 'slowroads-hemisphere-light'
				activeScene.add(slowroadsHemisphereLight)
			}
			slowroadsHemisphereLight.color.copy(state.hemiColor)
			slowroadsHemisphereLight.groundColor.setRGB(0, 0, 0)
			slowroadsHemisphereLight.intensity = state.hemiIntensity
			// Keep preset sunlight without shadow-map rendering.
			ensureSceneSunLightRuntime()?.sync(
				PREVIEW_SUN_POSITION,
				state.sunIntensity,
				`#${state.sunColor.getHexString()}`,
			)
		},
	})
	if (currentScenePreviewEnvironmentSettings) {
		slowroadsEnvironment.setSettings(currentScenePreviewEnvironmentSettings.slowroads)
	}
}

function applyRendererShadowSetting(): void {
	if (!renderer) {
		return
	}
	ensureSceneSunLightRuntime()
}
let mapControls: MapControls | null = null
let followCameraControlActive = false
let followCameraControlDirty = false
let rendererInitialized = false
const MAP_CONTROL_DEFAULTS = {
	minDistance: 1,
	maxDistance: 200,
	enablePan: true,
}
let animationFrameHandle = 0
let currentDocument: SceneJsonExportDocument | null = null
let activeScenePreviewDeviceProfileId: string | null = null
const isCannonPhysicsDebuggerVisible = ref(false)
void isCannonPhysicsDebuggerVisible
const runtimePrefabPreviewRoots = new Set<THREE.Object3D>()
type PreviewWindowWithNominateState = Window & {
	__HARMONY_PREVIEW_NOMINATE_STATE__?: NominateExternalStateMap | null
}

function readPreviewNominateStateMap(): NominateExternalStateMap | null {
	if (typeof window === 'undefined') {
		return null
	}
	const raw = (window as PreviewWindowWithNominateState).__HARMONY_PREVIEW_NOMINATE_STATE__
	if (!raw || typeof raw !== 'object') {
		return null
	}
	return raw
}

const previewNominateStateMap = ref<NominateExternalStateMap | null>(readPreviewNominateStateMap())

function syncPreviewNominateStateMap(): void {
	previewNominateStateMap.value = readPreviewNominateStateMap()
}

function resolveCompiledGroundPackageSceneId(buildKey: string): string {
	return buildKey.split('|', 1)[0]?.trim() ?? ''
}

function resolveScenePreviewCompiledGroundPackage(): ScenePreviewCompiledGroundPackage | null {
	const sceneId = currentDocument?.id?.trim() ?? ''
	if (!sceneId) {
		return null
	}
	const sceneStore = useSceneStore()
	const buildKey = typeof sceneStore.compiledGroundBuildKey === 'string'
		? sceneStore.compiledGroundBuildKey.trim()
		: ''
	const manifestSource = sceneStore.compiledGroundManifest
	if (
		buildKey
		&& resolveCompiledGroundPackageSceneId(buildKey) === sceneId
		&& manifestSource
		&& sceneStore.compiledGroundFiles.size > 0
	) {
		const cacheState = scenePreviewCompiledGroundPackageCacheState
		if (
			cacheState
			&& cacheState.sceneId === sceneId
			&& cacheState.buildKey === buildKey
			&& cacheState.manifestSource === manifestSource
			&& cacheState.filesSource === sceneStore.compiledGroundFiles
		) {
			return scenePreviewCompiledGroundPackage
		}
		const normalizedManifest = toRaw(manifestSource) as CompiledGroundManifest
		scenePreviewCompiledGroundPackage = {
			sceneId,
			buildKey,
			manifest: normalizedManifest,
			files: new Map(sceneStore.compiledGroundFiles),
		}
		scenePreviewCompiledGroundPackageCacheState = {
			sceneId,
			buildKey,
			manifestSource: manifestSource as CompiledGroundManifest,
			filesSource: sceneStore.compiledGroundFiles,
		}
		return scenePreviewCompiledGroundPackage
	}
	if (scenePreviewCompiledGroundPackage?.sceneId === sceneId) {
		return scenePreviewCompiledGroundPackage
	}
	return null
}

async function hydrateScenePreviewCompiledGroundPackage(document: SceneJsonExportDocument): Promise<void> {
	const sceneId = typeof document.id === 'string' ? document.id.trim() : ''
	if (!sceneId) {
		scenePreviewCompiledGroundPackage = null
		scenePreviewCompiledGroundPackageCacheState = null
		return
	}

	const sceneStore = useSceneStore()
	const buildKey = typeof sceneStore.compiledGroundBuildKey === 'string'
		? sceneStore.compiledGroundBuildKey.trim()
		: ''
	const manifestSource = sceneStore.compiledGroundManifest
	const storeHasAnyCompiledGroundState = Boolean(
		buildKey
		|| manifestSource
		|| sceneStore.compiledGroundFiles.size > 0,
	)
	const storeHasCompiledGroundPackage = Boolean(
		buildKey
		&& resolveCompiledGroundPackageSceneId(buildKey) === sceneId
		&& manifestSource
		&& sceneStore.compiledGroundFiles.size > 0,
	)
	if (
		storeHasCompiledGroundPackage
	) {
		const compiledGroundManifest = toRaw(manifestSource) as CompiledGroundManifest
		scenePreviewCompiledGroundPackage = {
			sceneId,
			buildKey,
			manifest: compiledGroundManifest,
			files: new Map(sceneStore.compiledGroundFiles),
		}
		scenePreviewCompiledGroundPackageCacheState = {
			sceneId,
			buildKey,
			manifestSource: manifestSource as CompiledGroundManifest,
			filesSource: sceneStore.compiledGroundFiles,
		}
		return
	}

	const bundle = await useScenesStore().loadCompiledGroundBundle(sceneId)
	if (!bundle) {
		scenePreviewCompiledGroundPackage = null
		scenePreviewCompiledGroundPackageCacheState = null
		if (scenePreviewCompiledGroundInjected) {
			scenePreviewCompiledGroundInjected = false
			sceneStore.compiledGroundBuildKey = null
			sceneStore.compiledGroundManifest = null
			sceneStore.compiledGroundFiles = new Map<string, ArrayBuffer>()
		}
		return
	}
	const bundleManifest = bundle.manifest
	if (!bundleManifest) {
		scenePreviewCompiledGroundPackage = null
		scenePreviewCompiledGroundPackageCacheState = null
		if (scenePreviewCompiledGroundInjected) {
			scenePreviewCompiledGroundInjected = false
			sceneStore.compiledGroundBuildKey = null
			sceneStore.compiledGroundManifest = null
			sceneStore.compiledGroundFiles = new Map<string, ArrayBuffer>()
		}
		return
	}

	scenePreviewCompiledGroundPackage = {
		sceneId,
		buildKey: typeof bundle.buildKey === 'string' ? bundle.buildKey.trim() : '',
		manifest: bundleManifest,
		files: new Map<string, ArrayBuffer>(Object.entries(bundle.files)),
	}
	scenePreviewCompiledGroundPackageCacheState = null
	if (!storeHasAnyCompiledGroundState && !scenePreviewCompiledGroundInjected) {
		sceneStore.compiledGroundBuildKey = scenePreviewCompiledGroundPackage.buildKey || null
		sceneStore.compiledGroundManifest = scenePreviewCompiledGroundPackage.manifest
		sceneStore.compiledGroundFiles = new Map(scenePreviewCompiledGroundPackage.files)
		scenePreviewCompiledGroundInjected = true
	}
}

let cachedGroundNodeId: string | null = null
let cachedGroundDynamicMesh: GroundDynamicMesh | null = null
let cachedGroundNode: SceneNode | null = null
let lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion = -1
type ScenePreviewCompiledGroundPackage = {
	sceneId: string
	buildKey: string
	manifest: CompiledGroundManifest
	files: Map<string, ArrayBuffer>
}
let scenePreviewCompiledGroundPackage: ScenePreviewCompiledGroundPackage | null = null
type ScenePreviewCompiledGroundPackageCacheState = {
	sceneId: string
	buildKey: string
	manifestSource: CompiledGroundManifest
	filesSource: Map<string, ArrayBuffer>
}
let scenePreviewCompiledGroundPackageCacheState: ScenePreviewCompiledGroundPackageCacheState | null = null
let scenePreviewCompiledGroundInjected = false
let groundCacheLoadToken = 0
let unsubscribe: (() => void) | null = null
let unregisterPreviewRuntimeStateProvider: (() => void) | null = null
let unregisterPreviewCommandHandler: (() => void) | null = null
let livePreviewEnabled = true
let isApplyingSnapshot = false
let queuedSnapshot: ScenePreviewSnapshot | null = null
let lastSnapshotRevision = 0
let protagonistPoseSynced = false

function resolveGroundTextureSource(assetId: string): string | null {
	const trimmed = typeof assetId === 'string' ? assetId.trim() : ''
	if (!trimmed) {
		return null
	}
	if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
		return trimmed
	}
	const entry = editorAssetCache.peekEntry(trimmed) ?? assetCacheStore.entries?.[trimmed] ?? null
	return entry?.blobUrl ?? entry?.downloadUrl ?? null
}

const CAMERA_DEPENDENT_POSITION_EPSILON = 0.02
const CAMERA_DEPENDENT_POSITION_EPSILON_SQ = CAMERA_DEPENDENT_POSITION_EPSILON * CAMERA_DEPENDENT_POSITION_EPSILON
const CAMERA_DEPENDENT_ROTATION_EPSILON = 1e-4
const CAMERA_DEPENDENT_UPDATE_INTERVAL_SECONDS = 0.12

const cameraDependentUpdatePosition = new THREE.Vector3()
const cameraDependentUpdateQuaternion = new THREE.Quaternion()
const groundCollisionReferencePositions: THREE.Vector3[] = []
const groundPatchCollisionReferencePositions: THREE.Vector3[] = []
const forcedGroundCollisionReferenceNodeIds = new Set<string>()
const lastCameraDependentUpdatePosition = new THREE.Vector3()
const lastCameraDependentUpdateQuaternion = new THREE.Quaternion()
const lastGroundCollisionReferencePositions: THREE.Vector3[] = []
let cameraDependentUpdateInitialized = false
let cameraDependentUpdateElapsed = 0
let groundCollisionReferenceInitialized = false
let groundCollisionReferenceElapsed = 0
let scenePreviewGroundPatchCoverageComplete = false
let lastGroundCollisionDiagnosticLogAt = 0
let lastGroundCollisionDiagnosticSignature = ''
const GROUND_COLLISION_DIAGNOSTIC_LOG_INTERVAL_MS = 2000
const legacyGroundCollisionDiagnostics = [
	formatGroundCollisionDiagnosticPayload,
	lastGroundCollisionDiagnosticLogAt,
	lastGroundCollisionDiagnosticSignature,
	GROUND_COLLISION_DIAGNOSTIC_LOG_INTERVAL_MS,
]
void legacyGroundCollisionDiagnostics

function formatGroundCollisionDiagnosticPayload(payload: Record<string, unknown>): string {
	try {
		return JSON.stringify(payload)
	} catch (error) {
		return JSON.stringify({
			error: 'failed-to-stringify',
			message: error instanceof Error ? error.message : String(error),
		})
	}
}

const clock = new THREE.Timer()
const instancedMeshGroup = new THREE.Group()
instancedMeshGroup.name = 'InstancedMeshes'
const instancedMeshes: THREE.InstancedMesh[] = []
let stopInstancedMeshSubscription: (() => void) | null = null
let stopBillboardMeshSubscription: (() => void) | null = null

let instancedCullingVisualizationGroup: THREE.Group | null = null
let instancedCullingVisualizationMesh: THREE.InstancedMesh | null = null
let instancedCullingVisualizationGeometry: THREE.BoxGeometry | null = null
let instancedCullingVisualizationMaterial: THREE.MeshBasicMaterial | null = null
let instancedCullingVisualizationCapacity = 0
const instancedCullingVisualizationSizeHelper = new THREE.Vector3()
const instancedCullingVisualizationScaleHelper = new THREE.Vector3()
const instancedCullingVisualizationBoxScaleHelper = new THREE.Vector3()
const instancedCullingVisualizationCenterLocalHelper = new THREE.Vector3()
const instancedCullingVisualizationCenterWorldHelper = new THREE.Vector3()
const instancedCullingVisualizationVisibleColor = new THREE.Color(0x2ecc71)
const instancedCullingVisualizationCulledColor = new THREE.Color(0xe74c3c)
const instancedMatrixHelper = new THREE.Matrix4()
const instancedPositionHelper = new THREE.Vector3()
const instancedQuaternionHelper = new THREE.Quaternion()
const instancedScaleHelper = new THREE.Vector3()
const instancedFacingDirectionHelper = new THREE.Vector3()
const instancedFacingQuaternionHelper = new THREE.Quaternion()
const instancedFacingAxisXHelper = new THREE.Vector3(1, 0, 0)
const instancedFacingAxisYHelper = new THREE.Vector3(0, 1, 0)
const instancedFacingAxisZHelper = new THREE.Vector3(0, 0, 1)

type InstancedMatrixCacheEntry = {
	bindingKey: string
	elements: Float32Array
}

type InstancedTransformTargetCacheEntry = {
	revision: number
	targets: THREE.Object3D[]
}

const instancedMatrixCache = new Map<string, InstancedMatrixCacheEntry>()
const instancedTransformTargetCache = new WeakMap<THREE.Object3D, InstancedTransformTargetCacheEntry>()

function clearInstancedMatrixCacheForNode(nodeId: string): void {
	instancedMatrixCache.delete(nodeId)
	const prefix = `${nodeId}:instance:`
	for (const key of instancedMatrixCache.keys()) {
		if (key.startsWith(prefix)) {
			instancedMatrixCache.delete(key)
		}
	}
}

function buildModelInstanceBindingKey(binding: ModelInstanceBinding): string {
	// Slot count is typically small (LOD variants), so a compact string key is fine.
	return binding.slots.map((slot) => `${slot.mesh.uuid}:${slot.index}`).join('|')
}

function matrixElementsEqual(a: Float32Array, b: ArrayLike<number>, epsilon = 1e-7): boolean {
	for (let i = 0; i < 16; i += 1) {
		if (Math.abs(a[i]! - (b[i] ?? 0)) > epsilon) {
			return false
		}
	}
	return true
}

function copyMatrixElements(target: Float32Array, source: ArrayLike<number>): void {
	for (let i = 0; i < 16; i += 1) {
		target[i] = source[i] ?? 0
	}
}
const wheelAxisHelper = new THREE.Vector3()
const wheelChassisQuaternionHelper = new THREE.Quaternion()
const wheelVisualQuaternionHelper = new THREE.Quaternion()
const wheelParentWorldQuaternionHelper = new THREE.Quaternion()
const wheelParentWorldQuaternionInverseHelper = new THREE.Quaternion()
const wheelBaseQuaternionInverseHelper = new THREE.Quaternion()
const wheelSteeringQuaternionHelper = new THREE.Quaternion()
const wheelSpinQuaternionHelper = new THREE.Quaternion()
const wheelChassisPositionHelper = new THREE.Vector3()
const wheelChassisDisplacementHelper = new THREE.Vector3()
const defaultWheelAxisVector = new THREE.Vector3(DEFAULT_AXLE.x, DEFAULT_AXLE.y, DEFAULT_AXLE.z).normalize()
const VEHICLE_WHEEL_MIN_RADIUS = 0.01
const VEHICLE_WHEEL_SPIN_EPSILON = 1e-4
const VEHICLE_TRAVEL_EPSILON = 1e-5
const STEERING_KEYBOARD_RETURN_SPEED = 7
const STEERING_KEYBOARD_CATCH_SPEED = 18
const nodeObjectMap = new Map<string, THREE.Object3D>()
const punchCelebrationRuntime = createPunchCelebrationRuntime()
function resolvePunchCelebrationTarget(): PunchCelebrationTarget | null {
	if (vehicleDriveState.active && vehicleDriveState.nodeId) {
		const object = nodeObjectMap.get(vehicleDriveState.nodeId)
		if (object) {
			return {
				nodeId: vehicleDriveState.nodeId,
				object,
			}
		}
	}
	const characterNodeId = resolveDefaultControlledCharacterNodeId()
	if (!characterNodeId) {
		return null
	}
	const bindingNodeId = resolveCharacterControllerBindingNodeId(characterNodeId)
	const object = nodeObjectMap.get(bindingNodeId ?? characterNodeId) ?? nodeObjectMap.get(characterNodeId)
	return object
		? {
				nodeId: characterNodeId,
				object,
			}
		: null
}
const behaviorObserverContextScratch = new THREE.Vector3()
function resolveScenePreviewBehaviorObserverContext(): BehaviorObserverContext {
	const candidates: BehaviorObserverCandidate[] = []
	if (vehicleDriveState.active && vehicleDriveState.nodeId) {
		candidates.push({ nodeId: vehicleDriveState.nodeId, kind: 'vehicle' })
	}
	const characterNodeId = resolveDefaultControlledCharacterNodeId()
	if (characterNodeId) {
		candidates.push({ nodeId: characterNodeId, kind: 'character' })
	}
	if (activeAutoTourNodeIds.size > 0) {
		const autoTourNodeId = resolveAutoTourFollowNodeId(
			autoTourFollowNodeId.value,
			cameraViewState.watchTargetId,
			activeAutoTourNodeIds,
			previewNodeMap.keys(),
			autoTourRuntime,
		)
		if (autoTourNodeId) {
			candidates.push({ nodeId: autoTourNodeId, kind: 'other' })
		}
	}
	if (cameraViewState.mode === 'watching' && cameraViewState.watchTargetId) {
		candidates.push({ nodeId: cameraViewState.watchTargetId, kind: 'other' })
	}
	return resolveBehaviorObserverContext(
		{
			candidates,
			getCamera: () => camera,
			resolveNodePosition: (nodeId, scratch) =>
				resolveNodeFocusPoint(nodeId, scratch) ?? nodeObjectMap.get(nodeId)?.getWorldPosition(scratch) ?? null,
		},
		behaviorObserverContextScratch,
	)
}
const behaviorProximityRuntime = createBehaviorProximityRuntime({
	resolveObserverContext: () => resolveScenePreviewBehaviorObserverContext(),
	behaviorProximityCandidates,
	behaviorProximityState,
	nodeObjectMap,
	resolveRegionNode: (nodeId) => previewNodeMap.get(nodeId) ?? null,
	resolveNodeFocusPoint: (nodeId, fallback) => resolveNodeFocusPoint(nodeId, fallback),
	triggerBehaviorAction,
	processBehaviorEvents,
})
const signboardNodeIds = new Set<string>()
const signboardGuidanceEntries = ref<SignboardGuidanceEntry[]>([])
const SCENE_PREVIEW_SIGNBOARD_BILLBOARD_STYLE: SignboardBillboardStyle = {
	backgroundTopColor: 'rgba(14, 25, 42, 0.7)',
	backgroundMiddleColor: 'rgba(18, 33, 53, 0.4)',
	backgroundBottomColor: 'rgba(15, 29, 47, 0.14)',
	borderColor: 'rgba(159, 214, 255, 0.1)',
	glowColor: 'rgba(106, 207, 255, 0.3)',
	sheenColor: 'rgba(255, 255, 255, 0.13)',
	labelColor: '#f7fbff',
	distanceColor: 'rgba(231, 244, 255, 0.9)',
	dividerColor: 'rgba(255, 206, 112, 0.72)',
	textShadowColor: 'rgba(0, 0, 0, 0.72)',
	textStrokeColor: 'rgba(0, 0, 0, 0.96)',
	distanceStrokeColor: 'rgba(0, 0, 0, 0.92)',
	textStrokeWidth: 2,
	shadowColor: 'rgba(4, 31, 56, 0.22)',
	shadowBlur: 5,
	shadowOffsetY: 1,
	punchBadgeBackgroundTopColor: 'rgba(242, 255, 248, 0.98)',
	punchBadgeBackgroundBottomColor: 'rgba(226, 255, 239, 0.94)',
	punchBadgeBorderColor: 'rgba(115, 231, 170, 0.34)',
	punchBadgeTextColor: '#2f8f67',
	punchBadgeShadowColor: 'rgba(115, 231, 170, 0.26)',
	distanceTextAccentColor: '#ffd487',
}
const punchNodeIds = new Set<string>()
const punchBadgeOverlayEntries = ref<Array<{
	id: string
	xPercent: number
	yPercent: number
	scale: number
	opacity: number
	referenceKind: 'camera' | 'vehicle'
}>>([])
const punchedNodeIds = ref<Set<string>>(new Set())
const browserStoredPunchedNodeIds = ref<string[]>([])
const signboardReferenceSmoothingState = createSignboardReferenceSmoothingState()
const punchBadgePlacementSmoothingStates = new Map<string, SignboardPlacementSmoothingState>()
const signboardReferenceScratch = new THREE.Vector3()
const signboardAnchorScratch = new THREE.Vector3()
const purposeAnchorScratch = new THREE.Vector3()
const overlayDistanceReferenceScratch = new THREE.Vector3()
const overlayDistanceTargetAnchorScratch = new THREE.Vector3()
const overlayDistanceReferenceAnchorScratch = new THREE.Vector3()
const behaviorBubbleAnchorScratch = new THREE.Vector3()
const behaviorBubbleCameraScratch = new THREE.Vector3()
const behaviorBubbleSeenKeys = new Set<string>()
const OVERLAY_HORIZONTAL_DISTANCE_Y_EPSILON = 1.5

function resetPunchOverlaySmoothing(): void {
	punchBadgePlacementSmoothingStates.clear()
	punchBadgeOverlayEntries.value = []
}

function resolveActivePunchSceneId(preferredSceneId?: string | null): string {
	if (typeof preferredSceneId === 'string' && preferredSceneId.trim()) {
		return preferredSceneId.trim()
	}
	return currentDocument?.id?.trim() ?? ''
}

function applyMergedPunchedNodeIds(): void {
	punchedNodeIds.value = new Set(browserStoredPunchedNodeIds.value)
}

function syncStoredPunchedNodeIdsForScene(preferredSceneId?: string | null): void {
	const sceneId = resolveActivePunchSceneId(preferredSceneId)
	if (!sceneId) {
		browserStoredPunchedNodeIds.value = []
		applyMergedPunchedNodeIds()
		return
	}
	browserStoredPunchedNodeIds.value = punchNodeIds.size
		? pruneStoredPunchedNodeIds(sceneId, punchNodeIds)
		: loadStoredPunchedNodeIds(sceneId)
	applyMergedPunchedNodeIds()
}

function syncInstancedProxyVisibilityAfterNominate(): void {
	nodeObjectMap.forEach((object) => {
		if (!object?.userData?.instancedAssetId) {
			return
		}
		syncInstancedTransform(object)
	})
}

function applyPreviewNominateOverrides(): void {
	if (!currentDocument?.nodes?.length) {
		return
	}
	const externalStateMap =
		previewNominateStateMap.value && typeof previewNominateStateMap.value === 'object'
			? previewNominateStateMap.value
			: null
	applyNominateStateMapToRuntime(
		currentDocument.nodes,
		(nodeId) => nodeObjectMap.get(nodeId) ?? null,
		externalStateMap,
	)
	syncInstancedProxyVisibilityAfterNominate()
}

const scenePreviewPerf = createScenePreviewPerfController({
	isWeChatMiniProgram: false,
	nonInteractiveSleep: { visualSyncIntervalMs: 80 },
	wheelVisuals: { lowSpeedIntervalMs: 100 },
})

function hasEmbeddedGroundRuntimeHeightmaps(definition: GroundDynamicMesh | null | undefined): boolean {
	if (!definition || definition.type !== 'Ground') {
		return false
	}
	const runtime = definition as GroundDynamicMesh & { manualHeightMap?: unknown; planningHeightMap?: unknown }
	return runtime.manualHeightMap instanceof Float64Array && runtime.planningHeightMap instanceof Float64Array
}

async function resolvePreviewGroundHeightSidecar(
	documentId: string,
	groundNode: SceneNode | null,
	preferredSidecar?: ArrayBuffer | null,
): Promise<ArrayBuffer | null> {
	if (preferredSidecar) {
		return preferredSidecar
	}
	const storedSidecar = await useScenesStore().loadGroundHeightSidecar(documentId)
	if (storedSidecar) {
		return storedSidecar
	}
	if (!groundNode || !isGroundDynamicMesh(groundNode.dynamicMesh)) {
		return null
	}
	try {
		return useGroundHeightmapStore().buildSceneDocumentSidecar(groundNode)
	} catch (error) {
		console.warn('[ScenePreview] Failed to synthesize ground height sidecar', error)
		return null
	}
}

async function syncGroundCache(document: SceneJsonExportDocument | null): Promise<void> {
	const previousGroundObject = cachedGroundNodeId ? (nodeObjectMap.get(cachedGroundNodeId) ?? null) : null
	cachedGroundNodeId = null
	cachedGroundDynamicMesh = null
	cachedGroundNode = null
	cameraDependentUpdateInitialized = false
	groundCacheLoadToken += 1
	const loadToken = groundCacheLoadToken
	if (!document) {
		if (previousGroundObject) {
			setInfiniteGroundHiddenChunkKeys(previousGroundObject, [])
			clearCompiledGroundRenderTiles(previousGroundObject)
		}
		lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion = -1
		return
	}
	const groundNode = resolveSharedDocumentGroundNode(document)
	if (!groundNode || !isGroundDynamicMesh(groundNode.dynamicMesh)) {
		if (previousGroundObject) {
			setInfiniteGroundHiddenChunkKeys(previousGroundObject, [])
			clearCompiledGroundRenderTiles(previousGroundObject)
		}
		lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion = -1
		return
	}
	if (hasEmbeddedGroundRuntimeHeightmaps(groundNode.dynamicMesh)) {
	} else {
		const sidecar = await resolvePreviewGroundHeightSidecar(document.id, groundNode)
		if (groundCacheLoadToken !== loadToken) {
			return
		}
		if (sidecar) {
			groundNode.dynamicMesh = createGroundRuntimeMeshFromSidecar(groundNode.dynamicMesh, sidecar)
		}
	}
	if (groundCacheLoadToken !== loadToken) {
		return
	}
	attachGroundScatterRuntimeToNode(document.id, groundNode)
	cachedGroundNodeId = groundNode.id
	cachedGroundDynamicMesh = groundNode.dynamicMesh
	cachedGroundNode = groundNode
}


function shouldUpdateCameraDependentSystems(activeCamera: THREE.PerspectiveCamera, delta: number): boolean {
	cameraDependentUpdateElapsed += Math.max(0, delta)
	activeCamera.getWorldPosition(cameraDependentUpdatePosition)
	activeCamera.getWorldQuaternion(cameraDependentUpdateQuaternion)

	if (!cameraDependentUpdateInitialized) {
		cameraDependentUpdateInitialized = true
		cameraDependentUpdateElapsed = 0
		lastCameraDependentUpdatePosition.copy(cameraDependentUpdatePosition)
		lastCameraDependentUpdateQuaternion.copy(cameraDependentUpdateQuaternion)
		return true
	}

	const movedSq = cameraDependentUpdatePosition.distanceToSquared(lastCameraDependentUpdatePosition)
	const dot = Math.abs(cameraDependentUpdateQuaternion.dot(lastCameraDependentUpdateQuaternion))
	const rotated = 1 - dot > CAMERA_DEPENDENT_ROTATION_EPSILON
	const moved = movedSq > CAMERA_DEPENDENT_POSITION_EPSILON_SQ
	const due = isPlaying.value && cameraDependentUpdateElapsed >= CAMERA_DEPENDENT_UPDATE_INTERVAL_SECONDS

	if (!moved && !rotated && !due) {
		return false
	}

	cameraDependentUpdateElapsed = 0
	lastCameraDependentUpdatePosition.copy(cameraDependentUpdatePosition)
	lastCameraDependentUpdateQuaternion.copy(cameraDependentUpdateQuaternion)
	return true
}

let physicsBridge: PhysicsBridge | null = null
let physicsBridgeInitPromise: Promise<PhysicsBridge> | null = null
let physicsBridgeStepPromise: Promise<void> | null = null
let physicsBridgeBodySyncPromise: Promise<void> | null = null
const physicsBridgeVehicleInputSyncState = createPhysicsBridgeVehicleInputSyncState()
let physicsBridgeSceneLoaded = false
let physicsBridgeSceneReloading = false
// Dynamic bodies must not step while the mesh collision chunks covering the current
// ground anchors are still being indexed/created. A character would otherwise start
// falling during that window and tunnel through a thin terrain shell before the first
// collision chunks reach the physics world.
const physicsBridgeCollisionBootstrapGate = createPhysicsInitializationGate()
let physicsBridgeSceneRequestId = 0
const currentPhysicsBridgePreference = ref<PhysicsBackendPreference | undefined>()
const physicsBridgeBodyIdByNodeId = new Map<string, number>()
const physicsBridgeNodeIdByBodyId = new Map<number, string>()
const physicsBridgeVehicleIdByNodeId = new Map<string, number>()
const physicsBridgeCharacterIdByNodeId = new Map<string, number>()
const physicsBridgeCharacterBodyNodeIdByControllerNodeId = new Map<string, string>()
const physicsBridgeCharacterControllerNodeIdByBodyNodeId = new Map<string, string>()
const nonPhysicsCharacterStates = new Map<string, NonPhysicsCharacterState>()
const physicsCharacterWorldOrientationOverrides = new Map<string, THREE.Quaternion>()
const nonPhysicsCharacterFootIK = new Map<string, NonPhysicsCharacterFootIK>()
const nonPhysicsCollisionWorld: CapsuleCollisionWorld = createCapsuleCollisionWorld()
const nonPhysicsCollisionTrace = new NonPhysicsCollisionTraceBuffer()
const previewPerformanceMonitor = new PreviewPerformanceMonitor()
type PreviewPerformanceDebugMode =
	| 'full'
	| 'no-occlusion'
	| 'no-guidance'
	| 'no-dom'
	| 'no-signboards'
const previewPerformanceDebug = (() => {
	if (typeof window === 'undefined') {
		return { enabled: false, mode: 'full' as PreviewPerformanceDebugMode }
	}
	const search = new URLSearchParams(window.location.search)
	const requestedMode = search.get('perfMode')
	const mode: PreviewPerformanceDebugMode = requestedMode === 'no-occlusion'
		|| requestedMode === 'no-guidance'
		|| requestedMode === 'no-dom'
		|| requestedMode === 'no-signboards'
		? requestedMode
		: 'full'
	return {
		enabled: search.get('perfDebug') === 'signboard',
		mode,
	}
})()
const previewPerformanceDebugTotals = {
	frames: 0,
	signboardMs: 0,
	signboards: 0,
	visibleBillboards: 0,
	frustumChecks: 0,
	cacheHits: 0,
	occlusionChecks: 0,
	occlusionMs: 0,
	textureRedraws: 0,
	guidanceCandidates: 0,
	guidanceEntries: 0,
	domUpdates: 0,
	domCommitMs: 0,
	domCommitCount: 0,
}
let previewPerformanceDebugWindowStartedAt = 0
let previewPerformanceDebugLastLongFrameLogAt = 0
type PreviewRenderOptimizationMode = 'off' | 'batching' | 'balanced'
const previewRenderOptimizationMode: PreviewRenderOptimizationMode = (() => {
	if (typeof window === 'undefined') {
		return 'batching'
	}
	const requested = new URLSearchParams(window.location.search).get('renderOptimizer')
	return requested === 'off' || requested === 'balanced'
		? requested
		: 'batching'
})()
let previewRenderOptimizationBudget: ViewerRenderOptimizationBudget | null = null
const nonPhysicsCollisionProxies = new Map<string, ColliderCollisionMeshProxy>()
const nonPhysicsBoundaryWallCollisionProxies = new Map<string, BoundaryWallCollisionMeshProxy>()
const nonPhysicsImportedModelCollisionProxies = new Map<string, ImportedModelCollisionMeshProxy>()
const nonPhysicsCollisionProxyDiagnosticKeys = new Set<string>()
const nonPhysicsLandscapeCollisionRevisions = new Map<string, number>()
const nonPhysicsLandscapeCollisionMeshes = new Map<string, THREE.Mesh[]>()
const kinematicCharacterPhysicsCollisionSuppressedNodeIds = new Set<string>()
let lastNonPhysicsLandscapeCollisionCheckAt = Number.NEGATIVE_INFINITY
let lastNonPhysicsFootIKUpdateAt = Number.NEGATIVE_INFINITY
let lastNonPhysicsCollisionTraceAppendAt = Number.NEGATIVE_INFINITY
const physicsBridgeContactsByNodeId = new Map<string, PhysicsContactEvent[]>()
const physicsBridgeCharacterMotorStateByCharacterId = new Map<number, PhysicsCharacterMotorFrameState>()
const physicsBridgeBodyTypeCounts = {
	static: 0,
	dynamic: 0,
	kinematic: 0,
}
let lastPhysicsBridgeStepMs = 0
type PhysicsBridgeBodyFrameState = {
	position: THREE.Vector3
	quaternion: THREE.Quaternion
	motionState: number
	linearVelocity?: THREE.Vector3
}
type PhysicsBridgeTransformSyncEntry = {
	object: THREE.Object3D
	worldPosition: THREE.Vector3
	worldQuaternion: THREE.Quaternion
	orientationAdjustment: RigidbodyOrientationAdjustment | null
}
const physicsBridgeFrameBodiesByNodeId = new Map<string, PhysicsBridgeBodyFrameState>()
const physicsBridgeSyncPositionHelper = new THREE.Vector3()
const physicsBridgeSyncQuaternionHelper = new THREE.Quaternion()
const physicsBridgeSyncParentQuaternionHelper = new THREE.Quaternion()
const physicsBridgeSyncParentMatrixHelper = new THREE.Matrix4()
const physicsBridgeSyncWorldPositionHelper = new THREE.Vector3()
const physicsBridgeSyncWorldScaleHelper = new THREE.Vector3()
const physicsBridgeHeightfieldAdjustment = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0))
const physicsBridgeHeightfieldAdjustmentInverse = physicsBridgeHeightfieldAdjustment.clone().invert()
const physicsBridgeBodySyncPositionHelper = new THREE.Vector3()
const physicsBridgeBodySyncQuaternionHelper = new THREE.Quaternion()
// Legacy scene fields remain readable, but previews no longer start a solver.
const physicsEnvironmentEnabled = ref(false)
const rigidbodyInstances = new Map<string, RigidbodyInstance>()
const vehicleMotionAuthority = new VehicleMotionAuthorityController()
let activeManualAuthorityNodeId: string | null = null
let previewGroundCollisionNextRuntimeId = 0x70000000
let previewGroundCollisionBridgeMutationChain: Promise<void> = Promise.resolve()
let previewGroundCollisionBridgeMutationEpoch = 0
const previewGroundCollisionRuntimeBodyIds = new Set<number>()

type GroundChunkUserData = {
	startRow: number
	startColumn: number
	rows: number
	columns: number
	chunkRow: number
	chunkColumn: number
}

type VehicleWheelBinding = {
	nodeId: string | null
	object: THREE.Object3D | null
	instancedTargets: THREE.Object3D[]
	radius: number
	axleAxis: THREE.Vector3
	steeringLateralOffsetMeters: number
	isFrontWheel: boolean
	wheelIndex: number
	spinAngle: number
	lastSteeringAngle: number
	baseQuaternion: THREE.Quaternion
	pausedQuaternion: THREE.Quaternion | null
	basePosition: THREE.Vector3
	baseScale: THREE.Vector3
}
type VehicleInstance = {
	source: 'bridge'
	nodeId: string
	vehicle: VehicleDriveVehicle
	wheelCount: number
	steerableWheelIndices: number[]
	wheelBindings: VehicleWheelBinding[]
	forwardAxis: THREE.Vector3
	axisRight: THREE.Vector3
	axisUp: THREE.Vector3
	axisForward: THREE.Vector3
	axisRightIndex: 0 | 1 | 2
	axisUpIndex: 0 | 1 | 2
	axisForwardIndex: 0 | 1 | 2
	wheelbaseMeters: number
	trackWidthMeters: number
	lastWheelMotionPosition: THREE.Vector3
	hasWheelMotionSample: boolean
	wheelMotionSource: 'physics' | 'visual' | null
	initialChassisQuaternion: THREE.Quaternion
	bridgeBodyId?: number | null
	vehicleId?: number | null
	lastBridgeFramePosition?: THREE.Vector3
	hasBridgeFrameSample?: boolean
}
type HostPhysicsVec3 = VehicleDriveVehicle['chassisBody']['position']

function createHostPhysicsVec3(x = 0, y = 0, z = 0): HostPhysicsVec3 {
	return {
		x,
		y,
		z,
		set(nextX: number, nextY: number, nextZ: number) {
			this.x = nextX
			this.y = nextY
			this.z = nextZ
			return this
		},
		lengthSquared() {
			return this.x * this.x + this.y * this.y + this.z * this.z
		},
	}
}

const LEGACY_STATIC_BODY_TYPE = 2
const vehicleInstances = new Map<string, VehicleInstance>()
const physicsGravity = createHostPhysicsVec3(0, -DEFAULT_ENVIRONMENT_GRAVITY, 0)
const PHYSICS_FIXED_TIMESTEP = 1 / 60
const PHYSICS_MAX_SUB_STEPS = 5
const defaultProtagonistState = {
	position: new THREE.Vector3(0, CAMERA_HEIGHT, 0),
	// Match the editor's default character forward axis so preview fallback facing stays aligned.
	direction: new THREE.Vector3(1, 0, 0),
}
const defaultOrbitState = {
	position: new THREE.Vector3(8, 6, 8),
	target: new THREE.Vector3(0, 0, 0),
}
const lastProtagonistState = {
	position: defaultProtagonistState.position.clone(),
	direction: defaultProtagonistState.direction.clone(),
}
const lastOrbitState = {
	position: defaultOrbitState.position.clone(),
	target: defaultOrbitState.target.clone(),
}
const pendingParticleRuntimeCommands: Array<{ nodeId: string; command: { type: 'play' | 'stop' | 'burst'; componentId: string | null; emitterId?: string | null; count?: number; restart?: boolean; softStop?: boolean } }> = []

function rebuildPreviewNodeMap(document: SceneJsonExportDocument | null | undefined): void {
	disposeSignboardBillboards(scene)
	clearSteerBindingIndex()
	rebuildSceneNodeIndex(document?.nodes ?? null, previewNodeMap, previewParentMap)
	guideWaypointMenuContextRevision.value += 1
	signboardNodeIds.clear()
	signboardGuidanceEntries.value = []
	punchNodeIds.clear()
	resetPunchOverlaySmoothing()
	if (Array.isArray(document?.punchPoints)) {
		document.punchPoints.forEach((point) => {
			const nodeId = typeof point?.nodeId === 'string' ? point.nodeId.trim() : ''
			if (nodeId) {
				punchNodeIds.add(nodeId)
			}
		})
	}
	for (const [nodeId, node] of previewNodeMap.entries()) {
		syncSteerBindingIndexForNode(node)
		const signboardState = node.components?.[SIGNBOARD_COMPONENT_TYPE] as
			| SceneNodeComponentState<SignboardComponentProps>
			| undefined
		if (signboardState?.enabled) {
			signboardNodeIds.add(nodeId)
		}
		try {
			const behaviorActions = listRegisteredBehaviorActions(nodeId) as string[]
			if (Array.isArray(behaviorActions) && behaviorActions.includes('punch')) {
				punchNodeIds.add(nodeId)
			}
		} catch {
			// Keep scanning other nodes when the behavior registry is unavailable.
		}
	}
	syncStoredPunchedNodeIdsForScene(document?.id ?? null)
}

function resolveParentNodeId(nodeId: string): string | null {
	return resolveSceneParentNodeId(previewParentMap, nodeId)
}

function resolveNodeById(nodeId: string): SceneNode | null {
	return resolveSceneNodeById(previewNodeMap, nodeId)
}

function resolveCameraDistanceReferenceNodeId(): string | null {
	return resolveDefaultControlledCharacterNodeId()
}

function resolveNodePlaneAnchorPoint(nodeId: string | null, target: THREE.Vector3): THREE.Vector3 | null {
	return resolveNodeAnchorPoint(nodeId, target) ?? resolveNodeFocusPoint(nodeId, target)
}

function resolveOverlayDistanceReferenceNodeId(): string | null {
	if (vehicleDriveState.active && vehicleDriveState.nodeId) {
		return vehicleDriveState.nodeId
	}
	if (autoTourFollowNodeId.value) {
		return autoTourFollowNodeId.value
	}
	return resolveCameraDistanceReferenceNodeId()
}

function resolveOverlayDistanceReferenceWorld(
	targetNodeId: string | null,
	anchorWorld: THREE.Vector3,
	reference: { position: THREE.Vector3; nodeId: string | null },
): THREE.Vector3 {
	const targetPlaneAnchor = resolveNodePlaneAnchorPoint(targetNodeId, overlayDistanceTargetAnchorScratch)
	if (!targetPlaneAnchor) {
		return reference.position
	}
	const referencePlaneAnchor = reference.nodeId
		? resolveNodePlaneAnchorPoint(reference.nodeId, overlayDistanceReferenceAnchorScratch)
		: null
	const comparableReference = referencePlaneAnchor ?? overlayDistanceReferenceAnchorScratch.copy(reference.position)
	if (Math.abs(targetPlaneAnchor.y - comparableReference.y) > OVERLAY_HORIZONTAL_DISTANCE_Y_EPSILON) {
		return reference.position
	}
	overlayDistanceReferenceScratch.copy(reference.position)
	overlayDistanceReferenceScratch.y = anchorWorld.y
	return overlayDistanceReferenceScratch
}

function resolveSignboardReference(): { position: THREE.Vector3; kind: 'camera' | 'vehicle'; nodeId: string | null } | null {
	if (vehicleDriveState.active && vehicleDriveState.vehicle?.chassisBody?.position) {
		const bodyPosition = vehicleDriveState.vehicle.chassisBody.position
		signboardReferenceScratch.set(bodyPosition.x, bodyPosition.y, bodyPosition.z)
		return { position: signboardReferenceScratch, kind: 'vehicle', nodeId: vehicleDriveState.nodeId }
	}
	if (autoTourFollowNodeId.value) {
		if (resolveVehicleOrObjectWorldPosition({
			nodeId: autoTourFollowNodeId.value,
			vehicleInstances,
			nodeObjectMap,
			isPhysicsEnabled: () => false,
			target: signboardReferenceScratch,
		})) {
			return { position: signboardReferenceScratch, kind: 'vehicle', nodeId: autoTourFollowNodeId.value }
		}
	}
	if (!camera) {
		return null
	}
	camera.getWorldPosition(signboardReferenceScratch)
	return { position: signboardReferenceScratch, kind: 'camera', nodeId: resolveCameraDistanceReferenceNodeId() }
}

function resolveSceneSignboardLabel(nodeId: string): string {
	const node = resolveNodeById(nodeId)
	if (!node) {
		return nodeId
	}
	const signboardState = node.components?.[SIGNBOARD_COMPONENT_TYPE] as
		| SceneNodeComponentState<SignboardComponentProps>
		| undefined
	const label = typeof signboardState?.props?.label === 'string' ? signboardState.props.label.trim() : ''
	const nodeName = typeof node.name === 'string' ? node.name.trim() : ''
	return label || nodeName || nodeId
}

function resolveSceneSignboardPresentationOptions(nodeId: string): SignboardPresentationOptions {
	const node = resolveNodeById(nodeId)
	const signboardState = node?.components?.[SIGNBOARD_COMPONENT_TYPE] as
		| SceneNodeComponentState<SignboardComponentProps>
		| undefined
	return {
		showLabel: signboardState?.props?.showLabel !== false,
		showDistance: signboardState?.props?.showDistance !== false,
		showPunchBadge: signboardState?.props?.showPunchBadge !== false,
		showDirectionGuidance: signboardState?.props?.showDirectionGuidance !== false,
		hideWhenNotVisible: signboardState?.props?.hideWhenNotVisible !== false,
		nearHideDistance: resolveSignboardNearHideDistance(signboardState?.props?.nearHideDistance),
		directionGuidanceMinDistance: resolveSignboardDirectionGuidanceMinDistance(
			signboardState?.props?.directionGuidanceMinDistance,
		),
	}
}

function resolveSignboardGuidanceAriaLabel(entry: SignboardGuidanceEntry): string {
	const parts: string[] = []
	if (entry.showLabel) {
		parts.push(entry.label)
	}
	if (entry.showDistance) {
		parts.push(entry.distanceLabel)
	}
	return parts.join('，') || '景点方向提示'
}

function haveSignboardGuidanceStructure(
	left: SignboardGuidanceEntry[],
	right: SignboardGuidanceEntry[],
): boolean {
	if (left.length !== right.length) {
		return false
	}
	for (let index = 0; index < left.length; index += 1) {
		const a = left[index]!
		const b = right[index]!
		if (
			a.nodeId !== b.nodeId
			|| a.showLabel !== b.showLabel
			|| a.showDistance !== b.showDistance
			|| a.estimatedWidthPx !== b.estimatedWidthPx
			|| a.estimatedHeightPx !== b.estimatedHeightPx
		) {
			return false
		}
	}
	return true
}

function disposeSceneRenderOptimizer(): void {
	sceneRenderOptimizer?.dispose()
	sceneRenderOptimizer = null
	previewRenderOptimizationBudget = null
}

function ensureSceneRenderOptimizer(
	currentRenderer: THREE.WebGLRenderer,
): ViewerRenderOptimizer | null {
	if (previewRenderOptimizationMode === 'off') {
		return null
	}
	if (sceneRenderOptimizer) {
		return sceneRenderOptimizer
	}
	if (
		!renderOptimizationRootGroup
		|| currentRenderer.capabilities.isWebGL2 !== true
	) {
		return null
	}
	const budget = resolveViewerRenderOptimizationBudget({
		adaptiveMode: 'full',
		profileQuality: previewRenderOptimizationMode === 'balanced' ? 'balanced' : null,
		memoryState: 'normal',
		webgl2: true,
		enabled: true,
	})
	if (!budget.batchingEnabled) {
		return null
	}
	previewRenderOptimizationBudget = budget
	sceneRenderOptimizer = new ViewerRenderOptimizer(
		renderOptimizationRootGroup,
		currentRenderer,
		{ enableShadowTracking: previewRenderOptimizationMode === 'balanced' },
	)
	return sceneRenderOptimizer
}

function updateSceneRenderOptimizerForFrame(
	currentRenderer: THREE.WebGLRenderer,
	activeCamera: THREE.Camera,
	nowMs: number,
): void {
	try {
		const optimizer = ensureSceneRenderOptimizer(currentRenderer)
		if (!optimizer || !previewRenderOptimizationBudget) {
			return
		}
		optimizer.update({
			camera: activeCamera,
			budget: previewRenderOptimizationBudget,
			nowMs,
			shadowsEnabled: currentRenderer.shadowMap.enabled,
		})
	} catch (error) {
		disposeSceneRenderOptimizer()
		console.warn('[ScenePreview] Render optimizer disabled after an update failure', error)
	}
}

function recordPreviewSignboardDiagnostics(metrics: SignboardRuntimeFrameMetrics): void {
	if (!previewPerformanceDebug.enabled) {
		return
	}
	previewPerformanceDebugTotals.signboardMs += metrics.durationMs
	previewPerformanceDebugTotals.signboards += metrics.signboardCount
	previewPerformanceDebugTotals.visibleBillboards += metrics.visibleBillboardCount
	previewPerformanceDebugTotals.frustumChecks += metrics.frustumChecks
	previewPerformanceDebugTotals.cacheHits += metrics.visibilityCacheHits
	previewPerformanceDebugTotals.occlusionChecks += metrics.occlusionChecks
	previewPerformanceDebugTotals.occlusionMs += metrics.occlusionMs
	previewPerformanceDebugTotals.textureRedraws += metrics.textureRedraws
	previewPerformanceDebugTotals.guidanceCandidates += metrics.guidanceCandidateCount
	previewPerformanceDebugTotals.guidanceEntries += metrics.guidanceEntryCount
}

function emitPreviewPerformanceDiagnostics(
	frameWorkMs: number,
	currentRenderer: THREE.WebGLRenderer,
): void {
	if (!previewPerformanceDebug.enabled) {
		return
	}
	const nowMs = performance.now()
	if (previewPerformanceDebugWindowStartedAt <= 0) {
		previewPerformanceDebugWindowStartedAt = nowMs
	}
	const totals = previewPerformanceDebugTotals
	const frames = Math.max(1, totals.frames)
	const frame = previewPerformanceMonitor.getFrameSummary()
	const presentation = previewPerformanceMonitor.getPresentationSummary()
	const phases = previewPerformanceMonitor.getPhaseTimes()
	const rendererSize = new THREE.Vector2()
	currentRenderer.getSize(rendererSize)
	const signboardSnapshot = {
		frames,
		avgSyncMs: totals.signboardMs / frames,
		avgSignboards: totals.signboards / frames,
		avgVisibleBillboards: totals.visibleBillboards / frames,
		frustumChecks: totals.frustumChecks,
		visibilityCacheHits: totals.cacheHits,
		occlusionChecks: totals.occlusionChecks,
		occlusionMs: totals.occlusionMs,
		textureRedraws: totals.textureRedraws,
		avgGuidanceCandidates: totals.guidanceCandidates / frames,
		avgGuidanceEntries: totals.guidanceEntries / frames,
		domEntryUpdates: totals.domUpdates,
		structuralDomCommits: totals.domCommitCount,
		avgStructuralDomCommitMs: totals.domCommitCount > 0
			? totals.domCommitMs / totals.domCommitCount
			: 0,
	}
	if (
		frameWorkMs > 50
		&& nowMs - previewPerformanceDebugLastLongFrameLogAt >= 2000
	) {
		previewPerformanceDebugLastLongFrameLogAt = nowMs
		console.warn('[PreviewPerf:long-frame]', JSON.stringify({
			frameWorkMs: Number(frameWorkMs.toFixed(2)),
			lastPresentationIntervalMs: Number(presentation.interval.maxMs.toFixed(2)),
			phases,
			signboards: signboardSnapshot,
		}))
	}
	if (nowMs - previewPerformanceDebugWindowStartedAt < 2000) {
		return
	}
	const performanceReport = {
		mode: previewPerformanceDebug.mode,
		renderOptimizationMode: previewRenderOptimizationMode,
		actualFps: Number(presentation.fps.toFixed(1)),
		presentationIntervalMs: {
			p50: Number(presentation.interval.p50Ms.toFixed(2)),
			p95: Number(presentation.interval.p95Ms.toFixed(2)),
			max: Number(presentation.interval.maxMs.toFixed(2)),
		},
		mainThreadWorkMs: {
			avg: Number(frame.frame.avgMs.toFixed(2)),
			p95: Number(frame.frame.p95Ms.toFixed(2)),
			max: Number(frame.frame.maxMs.toFixed(2)),
			workOnlyFps: Number(frame.fps.toFixed(1)),
		},
		phasesMs: Object.fromEntries(
			Object.entries(phases).map(([phase, value]) => [phase, Number(value.toFixed(2))]),
		),
		renderer: {
			calls: currentRenderer.info.render.calls,
			triangles: currentRenderer.info.render.triangles,
			geometries: currentRenderer.info.memory.geometries,
			textures: currentRenderer.info.memory.textures,
			pixelRatio: currentRenderer.getPixelRatio(),
			width: Math.round(rendererSize.x * currentRenderer.getPixelRatio()),
			height: Math.round(rendererSize.y * currentRenderer.getPixelRatio()),
		},
		renderOptimization: sceneRenderOptimizer?.stats() ?? null,
	}
	;(window as typeof window & {
		__harmonyPreviewPerf?: {
			updatedAt: string
			performance: typeof performanceReport
			signboard: typeof signboardSnapshot
		}
	}).__harmonyPreviewPerf = {
		updatedAt: new Date().toISOString(),
		performance: performanceReport,
		signboard: signboardSnapshot,
	}
	console.info('[PreviewPerf]', JSON.stringify(performanceReport))
	console.info('[SignboardPerf]', JSON.stringify(signboardSnapshot))
	previewPerformanceDebugWindowStartedAt = nowMs
	for (const key of Object.keys(totals) as Array<keyof typeof totals>) {
		totals[key] = 0
	}
}

function resolveSignboardGuidanceTransform(entry: SignboardGuidanceEntry): string {
	const x = entry.xPercent * lanternViewportSize.width / 100
	const y = entry.yPercent * lanternViewportSize.height / 100
	return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -50%) scale(${entry.scale})`
}

const signboardGuidanceElements = new Map<string, {
	root: HTMLElement
	heading: HTMLElement | null
	labelElement: HTMLElement | null
	distanceElement: HTMLElement | null
	lastTransform?: string
	lastOpacity?: string
	lastArrowTransform?: string
	lastLabelText?: string
	lastDistanceText?: string
	lastAriaLabel?: string
}>()

function setSignboardGuidanceElement(
	nodeId: string,
	element: Element | ComponentPublicInstance | null,
): void {
	if (!element) {
		signboardGuidanceElements.delete(nodeId)
		return
	}
	const root = element instanceof HTMLElement
		? element
		: '$el' in element && element.$el instanceof HTMLElement
			? element.$el
			: null
	if (!root) {
		signboardGuidanceElements.delete(nodeId)
		return
	}
	const heading = root.querySelector<HTMLElement>('.scene-preview__signboard-guidance-heading')
	const labelElement = root.querySelector<HTMLElement>('.scene-preview__signboard-guidance-label')
	const distanceElement = root.querySelector<HTMLElement>('.scene-preview__signboard-guidance-distance')
	signboardGuidanceElements.set(nodeId, {
		root,
		heading,
		labelElement,
		distanceElement,
		lastTransform: root.style.transform,
		lastOpacity: root.style.opacity,
		lastArrowTransform: heading?.style.transform,
		lastLabelText: labelElement?.textContent ?? '',
		lastDistanceText: distanceElement?.textContent ?? '',
		lastAriaLabel: root.getAttribute('aria-label') ?? '',
	})
}

function applySignboardGuidanceVisuals(entries: readonly SignboardGuidanceEntry[]): number {
	let updatedElementCount = 0
	for (const entry of entries) {
		const elements = signboardGuidanceElements.get(entry.nodeId)
		if (!elements) {
			continue
		}
		let updated = false
		const transform = resolveSignboardGuidanceTransform(entry)
		if (elements.lastTransform !== transform) {
			elements.root.style.transform = transform
			elements.lastTransform = transform
			updated = true
		}
		const opacity = String(entry.opacity)
		if (elements.lastOpacity !== opacity) {
			elements.root.style.opacity = opacity
			elements.lastOpacity = opacity
			updated = true
		}
		if (elements.heading) {
			const arrowTransform = `rotate(${entry.arrowAngleDeg}deg)`
			if (elements.lastArrowTransform !== arrowTransform) {
				elements.heading.style.transform = arrowTransform
				elements.lastArrowTransform = arrowTransform
				updated = true
			}
		}
		if (elements.labelElement && elements.lastLabelText !== entry.label) {
			elements.labelElement.textContent = entry.label
			elements.lastLabelText = entry.label
			updated = true
		}
		if (elements.distanceElement && elements.lastDistanceText !== entry.distanceLabel) {
			elements.distanceElement.textContent = entry.distanceLabel
			elements.lastDistanceText = entry.distanceLabel
			updated = true
		}
		const ariaLabel = resolveSignboardGuidanceAriaLabel(entry)
		if (elements.lastAriaLabel !== ariaLabel) {
			elements.root.setAttribute('aria-label', ariaLabel)
			elements.lastAriaLabel = ariaLabel
			updated = true
		}
		if (updated) {
			updatedElementCount += 1
		}
	}
	return updatedElementCount
}

function syncSceneSignboards(activeScene: THREE.Scene | null, activeCamera: THREE.Camera | null): void {
	if (previewPerformanceDebug.enabled && previewPerformanceDebug.mode === 'no-signboards') {
		if (signboardGuidanceEntries.value.length) {
			signboardGuidanceEntries.value = []
		}
		return
	}
	const nextGuidanceEntries = syncSignboardBillboards({
		scene: activeScene,
		camera: activeCamera,
		nodeObjectMap,
		signboardNodeIds,
		resolveLabel: resolveSceneSignboardLabel,
		isPunched: (nodeId: string) => punchedNodeIds.value.has(nodeId),
		resolveDisplayOptions: resolveSceneSignboardPresentationOptions,
		appearance: SCENE_PREVIEW_SIGNBOARD_BILLBOARD_STYLE,
		occlusionRoots: [rootGroup, instancedMeshGroup],
		viewportWidth: lanternViewportSize.width,
		viewportHeight: lanternViewportSize.height,
		safeArea: {
			top: 72,
			right: 16,
			bottom: 88,
			left: 16,
		},
		diagnostics: previewPerformanceDebug.enabled
			? {
					skipOcclusionChecks: previewPerformanceDebug.mode === 'no-occlusion',
					skipGuidance: previewPerformanceDebug.mode === 'no-guidance',
					onMetrics: recordPreviewSignboardDiagnostics,
				}
			: undefined,
	})
	if (
		previewPerformanceDebug.enabled
		&& previewPerformanceDebug.mode === 'no-dom'
	) {
		if (signboardGuidanceEntries.value.length) {
			signboardGuidanceEntries.value = []
		}
		return
	}
	const updatedGuidanceElements = applySignboardGuidanceVisuals(nextGuidanceEntries)
	if (previewPerformanceDebug.enabled) {
		previewPerformanceDebugTotals.domUpdates += updatedGuidanceElements
	}
	if (!haveSignboardGuidanceStructure(nextGuidanceEntries, signboardGuidanceEntries.value)) {
		const domCommitStartedAt = previewPerformanceDebug.enabled ? performance.now() : 0
		signboardGuidanceEntries.value = nextGuidanceEntries
		if (previewPerformanceDebug.enabled) {
			void nextTick(() => {
				previewPerformanceDebugTotals.domCommitMs += Math.max(
					0,
					performance.now() - domCommitStartedAt,
				)
				previewPerformanceDebugTotals.domCommitCount += 1
			})
		}
	}
}

function updatePunchBadgeOverlayEntries(activeCamera: THREE.Camera, deltaSeconds: number): void {
	if (!punchNodeIds.size) {
		if (punchBadgeOverlayEntries.value.length) {
			punchBadgeOverlayEntries.value = []
		}
		resetPunchOverlaySmoothing()
		return
	}
	const reference = resolveSignboardReference()
	if (!reference) {
		punchBadgeOverlayEntries.value = []
		resetPunchOverlaySmoothing()
		return
	}
	const smoothedReferencePosition = smoothSignboardReference(signboardReferenceSmoothingState, {
		targetWorld: reference.position,
		deltaSeconds,
		kind: reference.kind,
		nodeId: reference.nodeId,
		speed: DEFAULT_SIGNBOARD_REFERENCE_SMOOTH_SPEED,
	})
	const smoothedReference = {
		position: smoothedReferencePosition,
		kind: reference.kind,
		nodeId: reference.nodeId,
	}
	const nextPunchBadgeEntries: Array<{
		id: string
		xPercent: number
		yPercent: number
		scale: number
		opacity: number
		referenceKind: 'camera' | 'vehicle'
	}> = []
	const activePunchBadgeNodeIds = new Set<string>()
	for (const nodeId of punchNodeIds) {
		if (signboardNodeIds.has(nodeId) || !punchedNodeIds.value.has(nodeId)) {
			continue
		}
		const node = resolveNodeById(nodeId)
		const object = nodeObjectMap.get(nodeId) ?? null
		if (!node || !object || !isRuntimeObjectEffectivelyVisible(object)) {
			continue
		}
		const signboardState = node.components?.[SIGNBOARD_COMPONENT_TYPE] as
			| SceneNodeComponentState<SignboardComponentProps>
			| undefined
		if (signboardState?.enabled) {
			continue
		}
		resolveSignboardAnchorWorldPosition(object, signboardAnchorScratch)
		const distanceReferenceWorld = resolveOverlayDistanceReferenceWorld(nodeId, signboardAnchorScratch, smoothedReference)
		const placement = computeSignboardPlacement({
			anchorWorld: signboardAnchorScratch,
			referenceWorld: distanceReferenceWorld,
			camera: activeCamera,
			closeFadeDistance: SIGNBOARD_CLOSE_FADE_DISTANCE,
			minScreenYPercent: SIGNBOARD_MIN_SCREEN_Y_PERCENT,
		})
		if (!placement) {
			punchBadgePlacementSmoothingStates.delete(nodeId)
			continue
		}
		const placementState = punchBadgePlacementSmoothingStates.get(nodeId) ?? createSignboardPlacementSmoothingState()
		punchBadgePlacementSmoothingStates.set(nodeId, placementState)
		const smoothedPlacement = smoothSignboardPlacement(placementState, {
			placement,
			deltaSeconds,
			speed: DEFAULT_SIGNBOARD_PLACEMENT_SMOOTH_SPEED,
		})
		activePunchBadgeNodeIds.add(nodeId)
		nextPunchBadgeEntries.push({
			id: nodeId,
			xPercent: smoothedPlacement.xPercent,
			yPercent: smoothedPlacement.yPercent,
			scale: smoothedPlacement.scale,
			opacity: smoothedPlacement.opacity,
			referenceKind: reference.kind,
		})
	}
	for (const nodeId of punchBadgePlacementSmoothingStates.keys()) {
		if (!activePunchBadgeNodeIds.has(nodeId)) {
			punchBadgePlacementSmoothingStates.delete(nodeId)
		}
	}
	punchBadgeOverlayEntries.value = nextPunchBadgeEntries
}

function handlePunchEvent(event: Extract<BehaviorRuntimeEvent, { type: 'punch' }>): void {
	if (!punchNodeIds.has(event.nodeId)) {
		return
	}
	const wasAlreadyPunched = punchedNodeIds.value.has(event.nodeId)
	if (shouldPlayPunchCelebration(event.celebrationEffectId, event.celebrationOnlyFirst, wasAlreadyPunched)) {
		if (!punchCelebrationRuntime.play(event.celebrationEffectId, scene, resolvePunchCelebrationTarget)) {
			console.warn('[ScenePreview] Punch celebration target is unavailable', {
				nodeId: event.nodeId,
				effectId: event.celebrationEffectId,
			})
		}
	}
	if (shouldShowPunchSuccessPrompt(event.showSuccessPrompt, event.repeatSuccessPrompt, wasAlreadyPunched)) {
		const displayName = resolveSceneSignboardLabel(event.nodeId)
		presentTransientBehaviorBubble({
			...resolvePunchSuccessPromptContent(displayName === event.nodeId ? '' : displayName),
			durationSeconds: event.successPromptDurationSeconds,
		})
	}
	const sceneId = resolveActivePunchSceneId()
	browserStoredPunchedNodeIds.value = sceneId
		? mergeStoredPunchedNodeId(sceneId, event.nodeId)
		: Array.from(new Set([...browserStoredPunchedNodeIds.value, event.nodeId.trim()]))
	const next = new Set(punchedNodeIds.value)
	next.add(event.nodeId)
	punchedNodeIds.value = next
}

async function handleCouponEvent(event: Extract<BehaviorRuntimeEvent, { type: 'coupon' }>): Promise<void> {
	// Preview is authoring-only: it reports the semantic Coupon event locally
	// and never talks to the reward server or selects a coupon.
	console.info('[ScenePreview] Coupon event', {
		eventId: event.eventId,
		eventName: event.eventName,
		nodeId: event.nodeId,
		behaviorId: event.behaviorId,
	})
}

function resolveVehicleAncestorNodeId(nodeId: string | null): string | null {
	let currentId: string | null = nodeId
	while (currentId) {
		const node = resolveNodeById(currentId)
		if (!node) {
			break
		}
		if (resolveVehicleComponent(node)) {
			return currentId
		}
		currentId = resolveParentNodeId(currentId)
	}
	return null
}

function resolveClickBehaviorAncestorNodeId(nodeId: string | null): string | null {
	let currentId: string | null = nodeId
	while (currentId) {
		try {
			const actions = listRegisteredBehaviorActions(currentId)
			if (actions.includes('click')) {
				return currentId
			}
		} catch {
			// keep searching if behavior registry is unavailable
		}
		currentId = resolveParentNodeId(currentId)
	}
	return null
}

const gameplayInputBlocked = ref(false)
const characterControlLocked = ref(false)

const runtimePanelUi = computed(() => {
	const characterNodeId = resolveDefaultControlledCharacterNodeId()
	const characterNode = characterNodeId ? resolveNodeById(characterNodeId) : null
	const activeVehicleTourNodeId = activeAutoTourNodeIds.values().next().value
	const characterControlActive =
		!vehicleDriveState.active
		&& !activeVehicleTourNodeId
		&& Boolean(characterNodeId && findDefaultControlledCharacterObject())
	const override = vehicleDriveUiOverride.value
	const vehicleVisible = Boolean(activeVehicleTourNodeId)
		|| (override === 'show' ? true : override === 'hide' ? false : vehicleDriveState.active)
	if (vehicleVisible) {
		const nodeId = vehicleDriveState.nodeId ?? activeVehicleTourNodeId ?? ''
		const node = nodeId ? resolveNodeById(nodeId) : null
		const label = node?.name?.trim() || nodeId || 'Vehicle'
		return {
			visible: true,
			mode: 'vehicle' as RuntimePanelMode,
			label,
			cameraLocked: vehicleDriveState.active,
			cameraMode: 'follow',
			forwardActive: vehicleDriveState.active && vehicleDriveInputFlags.forward,
			backwardActive: vehicleDriveState.active && vehicleDriveInputFlags.backward,
			leftActive: vehicleDriveState.active && vehicleDriveInputFlags.left,
			rightActive: vehicleDriveState.active && vehicleDriveInputFlags.right,
			brakeActive: vehicleDriveState.active && vehicleDriveInputFlags.brake,
			jumpActive: false,
			runActive: false,
			crouchActive: false,
			interactActive: false,
		}
	}
	if (!characterControlActive) {
		return {
			visible: false,
			mode: 'character' as RuntimePanelMode,
			label: '',
			cameraLocked: false,
			cameraMode: characterCameraMode.value,
			forwardActive: false,
			backwardActive: false,
			leftActive: false,
			rightActive: false,
			brakeActive: false,
			jumpActive: false,
			runActive: false,
			crouchActive: false,
			interactActive: false,
		}
	}
	return {
		visible: true,
		mode: 'character' as RuntimePanelMode,
		label: characterNode?.name?.trim() || characterNodeId || 'Character',
		cameraLocked: false,
		cameraMode: characterCameraMode.value,
		forwardActive: characterKeyState.forward,
		backwardActive: characterKeyState.backward,
		leftActive: characterKeyState.left,
		rightActive: characterKeyState.right,
		brakeActive: false,
		jumpActive: characterKeyState.jump,
		runActive: characterKeyState.run,
		crouchActive: characterKeyState.crouch,
		interactActive: characterKeyState.interact,
	}
})

const steeringKeyboardValue = ref(0)
const steeringKeyboardTarget = ref(0)

const vehicleDriveInputFlags = reactive<VehicleDriveControlFlags>({
	forward: false,
	backward: false,
	left: false,
	right: false,
	brake: false,
})

const vehicleDriveInput = reactive<VehicleDriveInputState>({
	throttle: 0,
	steering: 0,
	brake: 0,
})

const VEHICLE_SPEED_DISPLAY_UPDATE_INTERVAL_MS = 150
const VEHICLE_SPEED_DISPLAY_ZERO_DELAY_MS = 250

const vehicleSpeedDisplayMps = ref(0)
const vehicleSpeedKmh = computed(() => Math.round(vehicleSpeedDisplayMps.value * 3.6))
let vehicleSpeedDisplayLastCommitAtMs = 0
let vehicleSpeedDisplayLowSpeedSinceAtMs: number | null = null
const vehicleSpeedDisplayScratchPosition = new THREE.Vector3()
const vehicleMotionQuaternionScratch = new THREE.Quaternion()
const controlledNodeMotionForwardScratch = new THREE.Vector3()
const characterAuthorityInput = reactive({
	moveX: 0,
	moveZ: 0,
	turn: 0,
	jump: false,
	gait: 'analog' as PhysicsCharacterGait,
	crouch: false,
	interact: false,
})
const characterKeyState = reactive({
	forward: false,
	backward: false,
	left: false,
	right: false,
	jump: false,
	run: false,
	crouch: false,
	interact: false,
})
let characterInputJumpLatch = false
const characterPadInput = {
	active: false,
	pointerId: -1,
	baseX: 0,
	baseY: 0,
	rawX: 0,
	rawY: 0,
	startedAtMs: 0,
	moved: false,
}
function getVehicleSpeedDisplayNowMs(): number {
	if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
		return performance.now()
	}
	return Date.now()
}

function getCharacterAnimationNowMs(): number {
	return getVehicleSpeedDisplayNowMs()
}

function sampleControlledNodeMotionFromObject(
	nodeId: string,
	object: THREE.Object3D,
	deltaSeconds: number,
	nowMs: number,
	forwardAxis?: THREE.Vector3 | null,
	fallbackLinearVelocity?: { x: number; y: number; z: number } | null,
	fallbackAngularVelocity?: { x: number; y: number; z: number } | null,
): void {
	object.updateMatrixWorld(true)
	object.getWorldPosition(vehicleSpeedDisplayScratchPosition)
	object.getWorldQuaternion(vehicleMotionQuaternionScratch)
	controlledNodeMotionRuntime.recordSample(nodeId, {
		position: vehicleSpeedDisplayScratchPosition,
		quaternion: vehicleMotionQuaternionScratch,
		deltaSeconds,
		nowMs,
		forwardAxis,
		fallbackLinearVelocity,
		fallbackAngularVelocity,
	})
}

function resolveControlledCharacterMotionForwardAxis(target = controlledNodeMotionForwardScratch): THREE.Vector3 {
	const props = resolveDefaultControlledCharacterComponentProps()
	return writeCharacterLocalForward(target, props?.forwardAxis ?? '+x') as THREE.Vector3
}

function sampleControlledCharacterMotionFromObject(
	nodeId: string,
	object: THREE.Object3D,
	deltaSeconds: number,
	nowMs: number,
	fallbackLinearVelocity?: { x: number; y: number; z: number } | null,
	fallbackAngularVelocity?: { x: number; y: number; z: number } | null,
): void {
	sampleControlledNodeMotionFromObject(
		nodeId,
		object,
		deltaSeconds,
		nowMs,
		resolveControlledCharacterMotionForwardAxis(),
		fallbackLinearVelocity,
		fallbackAngularVelocity,
	)
}

function commitVehicleSpeedDisplay(speedMps: number, nowMs: number): void {
	const clampedSpeedMps = Number.isFinite(speedMps) && speedMps > 0 ? speedMps : 0
	const hasCommittedOnce = vehicleSpeedDisplayLastCommitAtMs > 0
	const isLeavingZero = clampedSpeedMps >= VEHICLE_PARKED_SPEED_EPSILON && vehicleSpeedDisplayMps.value === 0
	const canCommit =
		!hasCommittedOnce ||
		isLeavingZero ||
		nowMs - vehicleSpeedDisplayLastCommitAtMs >= VEHICLE_SPEED_DISPLAY_UPDATE_INTERVAL_MS

	if (clampedSpeedMps >= VEHICLE_PARKED_SPEED_EPSILON) {
		vehicleSpeedDisplayLowSpeedSinceAtMs = null
		if (canCommit) {
			vehicleSpeedDisplayMps.value = clampedSpeedMps
			vehicleSpeedDisplayLastCommitAtMs = nowMs
		}
		return
	}

	if (vehicleSpeedDisplayMps.value === 0) {
		vehicleSpeedDisplayLowSpeedSinceAtMs = null
		return
	}

	if (vehicleSpeedDisplayLowSpeedSinceAtMs === null) {
		vehicleSpeedDisplayLowSpeedSinceAtMs = nowMs
	}

	if (canCommit && nowMs - vehicleSpeedDisplayLowSpeedSinceAtMs >= VEHICLE_SPEED_DISPLAY_ZERO_DELAY_MS) {
		vehicleSpeedDisplayMps.value = 0
		vehicleSpeedDisplayLastCommitAtMs = nowMs
		vehicleSpeedDisplayLowSpeedSinceAtMs = null
	}
}

const vehicleDriveCameraRestoreState = {
	hasSnapshot: false,
	position: new THREE.Vector3(),
	target: new THREE.Vector3(),
	quaternion: new THREE.Quaternion(),
	up: new THREE.Vector3(),
	isCameraCaged: false,
	viewMode: cameraViewState.mode as CameraViewMode,
	viewTargetId: cameraViewState.watchTargetId as string | null,
}
const characterDriveCameraRestoreState = {
	hasSnapshot: false,
	position: new THREE.Vector3(),
	target: new THREE.Vector3(),
	quaternion: new THREE.Quaternion(),
	up: new THREE.Vector3(),
	isCameraCaged: false,
	viewMode: cameraViewState.mode as CameraViewMode,
	viewTargetId: cameraViewState.watchTargetId as string | null,
}

const vehicleDriveCameraFollowState = {
	desiredPosition: new THREE.Vector3(),
	desiredTarget: new THREE.Vector3(),
	currentPosition: new THREE.Vector3(),
	currentTarget: new THREE.Vector3(),
	desiredAnchor: new THREE.Vector3(),
	currentAnchor: new THREE.Vector3(),
	anchorHoldSeconds: 0,
	lastVelocityDirection: new THREE.Vector3(0, 0, 1),
	shouldHoldAnchorForReverse: false,
	heading: new THREE.Vector3(0, 0, 1),
	initialized: false,
	localOffset: new THREE.Vector3(),
	hasLocalOffset: false,
	motionDistanceBlend: 0,
	lookaheadOffset: new THREE.Vector3(),
}
const characterFollowCameraState = createCameraFollowState()
const characterFollowCameraController = new FollowCameraController()
const characterFollowCameraMotionState: FollowCameraMotionState = createFollowCameraMotionState()
const characterCameraZoneRuntime = new CameraZoneRuntime()
const characterCameraBlockerQuery = new SummerAfternoonCameraBlockerQuery()
const characterCameraBlockerSource = new SummerAfternoonCameraBlockerSource(characterCameraBlockerQuery)
const characterCameraObstacleConstraint = new SummerAfternoonCameraObstacleConstraint(characterCameraBlockerQuery)
const characterFollowCameraOffsetScratch = new THREE.Vector3()
let characterCameraFollowNodeId: string | null = null
const characterCameraFollowPlacementCache = {
	nodeId: null as string | null,
	objectUuid: null as string | null,
	placement: null as CameraFollowPlacement | null,
}
const CHARACTER_EFFECTIVE_MOVEMENT_THRESHOLD = 0.05
const CHARACTER_INPUT_MAX_DELTA_SECONDS = 0.05
const CHARACTER_RUNTIME_TURN_RATE_SCALE = 1
let characterInputYaw = Math.PI
let characterInputYawInitialized = false
let characterInputYawNodeId: string | null = null
let characterDesiredInputYaw: number | null = null
let characterResolvedInputYaw: number | null = null
const characterInputYawQuaternionScratch = new THREE.Quaternion()
const characterControlYawForwardScratch = new THREE.Vector3()
const characterNavigationControllerState = createCharacterNavigationControllerState(Math.PI)
const moveToRuntimeSession = createMoveToRuntimeSession()
// Poses captured before a Move To mutates its subject; consumed by Watch leave.
const watchRestorePoseStore = createWatchRestorePoseStore()
const PHYSICS_BRIDGE_CHARACTER_INPUT_EPSILON = 1e-4
type PhysicsBridgeCharacterInputSnapshot = {
	characterId: number
	moveX: number
	moveZ: number
	yaw: number | null
	turnRateRadiansPerSecond: number | null
	jump: boolean
	gait: PhysicsCharacterGait
	crouch: boolean
	interact: boolean
}
const physicsBridgeCharacterInputSnapshotByNodeId = new Map<string, PhysicsBridgeCharacterInputSnapshot>()

let kinematicVehicleSurfaceSamplerDocument: SceneJsonExportDocument | null = null
let kinematicVehicleSurfaceSampler: ReturnType<typeof createVehicleSurfaceSampler> | null = null
let kinematicVehicleProceduralLandscapeNodeIds: string[] = []
let kinematicGroundCollisionSurfaceSamplerDocument: SceneJsonExportDocument | null = null
let kinematicGroundCollisionSurfaceSampler: ReturnType<typeof resolveGroundCollisionSurfaceSampler> = null
const kinematicVehicleCollisionObject = new THREE.Object3D()
const kinematicVehicleCollisionSegment = new THREE.Line3()
const kinematicVehicleCollisionCapsule = {
	segment: kinematicVehicleCollisionSegment,
	radius: 0.5,
}
const lastKinematicVehicleCollisionDiagnostics = {
	sequence: 0,
	timeMs: Number.NEGATIVE_INFINITY,
	blocked: false,
	capsuleRadius: 0,
	capsuleHalfSegmentLength: 0,
	fromPosition: new THREE.Vector3(),
	proposedPosition: new THREE.Vector3(),
	resolvedPosition: new THREE.Vector3(),
	hits: [] as Array<{
		meshName: string
		meshUuid: string
		path: string[]
		normal: THREE.Vector3
		depth: number
	}>,
}

function resolveKinematicVehicleSurfaceSample(
	x: number,
	z: number,
	preferredHeight?: number | null,
	facingYaw?: number,
) {
	const document = currentDocument as SceneJsonExportDocument | null
	if (!document?.nodes?.length) {
		return null
	}
	if (kinematicVehicleSurfaceSamplerDocument !== document || !kinematicVehicleSurfaceSampler) {
		kinematicVehicleSurfaceSamplerDocument = document
		kinematicVehicleSurfaceSampler = createVehicleSurfaceSampler(document.nodes)
		kinematicVehicleProceduralLandscapeNodeIds = collectActiveProceduralLandscapeNodeIds(document.nodes)
	}
	if (kinematicGroundCollisionSurfaceSamplerDocument !== document) {
		kinematicGroundCollisionSurfaceSamplerDocument = document
		kinematicGroundCollisionSurfaceSampler = null
	}
	if (!kinematicGroundCollisionSurfaceSampler) {
		kinematicGroundCollisionSurfaceSampler = resolveGroundCollisionSurfaceSampler(
			document.nodes,
			(nodeId) => nodeObjectMap.get(nodeId) ?? null,
		)
	}
	let best = kinematicVehicleSurfaceSampler.sampleSurfaceAtWorld(x, z, preferredHeight)
	let resolvedProceduralSurface = false
	for (const nodeId of kinematicVehicleProceduralLandscapeNodeIds) {
		let sample = sampleProceduralLandscapeGuideRouteSurface(
			nodeId,
			x,
			z,
			facingYaw ?? 0,
		)
		if (!sample || !Number.isFinite(sample.point.y) || !Number.isFinite(sample.normal.y)) {
			continue
		}
		resolvedProceduralSurface = true
		if (sample.kind === 'terrain' && kinematicGroundCollisionSurfaceSampler) {
			const collisionHeight = kinematicGroundCollisionSurfaceSampler.sampleHeightAt(x, z)
			if (typeof collisionHeight === 'number' && Number.isFinite(collisionHeight)) {
				const delta = Math.max(0.5, kinematicGroundCollisionSurfaceSampler.cellSize * 0.5)
				const left = kinematicGroundCollisionSurfaceSampler.sampleHeightAt(x - delta, z)
				const right = kinematicGroundCollisionSurfaceSampler.sampleHeightAt(x + delta, z)
				const back = kinematicGroundCollisionSurfaceSampler.sampleHeightAt(x, z - delta)
				const front = kinematicGroundCollisionSurfaceSampler.sampleHeightAt(x, z + delta)
				const normal = new THREE.Vector3(0, 1, 0)
				if (
					typeof left === 'number'
					&& typeof right === 'number'
					&& typeof back === 'number'
					&& typeof front === 'number'
				) {
					normal.set(
						-(right - left) / (delta * 2),
						1,
						-(front - back) / (delta * 2),
					).normalize()
				}
				sample = {
					...sample,
					point: new THREE.Vector3(x, collisionHeight, z),
					normal,
				}
			}
		}
		// Authored floors are the traversable surface even when the raw DEM
		// (or a flattened terrain blend edge) pokes through them invisibly.
		// Otherwise the procedural road/terrain surface may override ground.
		if (shouldOverlayProceduralVehicleSurface(best, sample)) {
			best = {
				...sample,
				nodeId: `procedural-landscape:${nodeId}`,
				distance: sample.distanceToRoad ?? best?.distance ?? 0,
			}
		}
	}
	if (
		kinematicVehicleProceduralLandscapeNodeIds.length > 0
		&& !resolvedProceduralSurface
		&& best?.kind === 'ground'
	) {
		// The serialized dynamic Ground commonly sits at y=0. Never let that
		// placeholder become authoritative before the generated landscape or
		// its Ground Collision Source is ready.
		return null
	}
	return best
}

function resolveKinematicVehicleCollision(
	nodeId: string,
	request: KinematicVehicleCollisionRequest,
) {
	const vehicleObject = nodeObjectMap.get(nodeId) ?? null
	const radius = request.capsuleRadius
		?? Math.max(0.35, Math.min(request.width, request.height) * 0.38)
	const halfLength = request.capsuleHalfSegmentLength
		?? Math.max(0.5, request.length * 0.35)
	const diagnostics = lastKinematicVehicleCollisionDiagnostics
	diagnostics.blocked = false
	diagnostics.capsuleRadius = radius
	diagnostics.capsuleHalfSegmentLength = halfLength
	diagnostics.fromPosition.copy(request.fromPosition)
	diagnostics.proposedPosition.copy(request.toPosition)
	diagnostics.hits.length = 0
	kinematicVehicleCollisionCapsule.radius = radius
	kinematicVehicleCollisionSegment.set(
		new THREE.Vector3(-halfLength, Math.max(radius, request.height * 0.48), 0),
		new THREE.Vector3(halfLength, Math.max(radius, request.height * 0.48), 0),
	)
	const resolved = resolveSweptKinematicVehiclePose({
		request,
		queryPenetrations: (position, quaternion) => {
			kinematicVehicleCollisionObject.position.copy(position)
			kinematicVehicleCollisionObject.quaternion.copy(quaternion)
			kinematicVehicleCollisionObject.updateMatrixWorld(true)
			const externalHits = nonPhysicsCollisionWorld.resolveCapsule(
				kinematicVehicleCollisionObject,
				kinematicVehicleCollisionCapsule,
			).filter((hit) => {
				let owner: THREE.Object3D | null = hit.mesh
				while (owner) {
					if (owner === vehicleObject) {
						return false
					}
					owner = owner.parent
				}
				return true
			})
			if (externalHits.length) {
				diagnostics.hits = externalHits.map((hit) => {
					const path: string[] = []
					let owner: THREE.Object3D | null = hit.mesh
					while (owner && path.length < 8) {
						path.push(owner.name || owner.type)
						owner = owner.parent
					}
					path.reverse()
					return {
						meshName: hit.mesh.name || hit.mesh.type,
						meshUuid: hit.mesh.uuid,
						path,
						normal: hit.normal.clone(),
						depth: hit.depth,
					}
				})
				diagnostics.sequence += 1
				diagnostics.timeMs = performance.now()
			}
			return externalHits.map((hit) => ({ normal: hit.normal, depth: hit.depth }))
		},
	})
	diagnostics.blocked = resolved.blocked
	diagnostics.resolvedPosition.copy(resolved.position)
	return resolved
}

const vehicleDriveController = new VehicleDriveController(
	{
		vehicleInstances,
		nodeObjectMap,
		resolveNodeById,
	resolveVehicleComponent,
	isPhysicsEnabled: () => physicsEnvironmentEnabled.value,
	ensureVehicleBindingForNode,
	normalizeNodeId,
		setCameraViewState: (mode, targetId) => {
			const nextMode: CameraViewMode = mode === 'watching' ? 'watching' : 'level'
			setCameraViewState(nextMode, targetId ?? null)
		},
		setCameraCaging,
		updateOrbitLookTween: updateOrbitCameraLookTween,
		onResolveBehaviorToken: (token, resolution) => resolveBehaviorToken(token, resolution),
		resolveChassisWorldVelocity: (nodeId, chassisBody, target) => {
			const telemetry = controlledNodeMotionRuntime.get(nodeId)
			if (telemetry) {
				target.copy(telemetry.worldLinearVelocity)
				return true
			}
			const v = chassisBody?.velocity ?? null
			if (!v) {
				return false
			}
			target.set(v.x, v.y, v.z)
			return true
		},
		resolveCurrentSpeedMps: (nodeId) => controlledNodeMotionRuntime.resolveLinearSpeedMps(nodeId, null),
		resolveSurfaceSample: resolveKinematicVehicleSurfaceSample,
		resolveKinematicVehicleCollision,
		followCameraDistanceScale: () => DEFAULT_BACK_FOLLOW_CAMERA_DISTANCE_SCALE,
		followCameraVelocityLerpSpeed: () => VEHICLE_FOLLOW_CAMERA_VELOCITY_LERP_SPEED,
		followCameraSteeringLookScale: () => VEHICLE_FOLLOW_CAMERA_STEERING_LOOK_SCALE,
		followCameraTuning: () => VEHICLE_FOLLOW_CAMERA_TUNING,
		followCameraComfortPolicy: () => VEHICLE_FOLLOW_COMFORT_POLICY,
		onVehicleObjectTransformUpdated: (_nodeId, object) => {
			syncInstancedTransform(object)
		},
	},
	{
		state: vehicleDriveState,
		inputFlags: vehicleDriveInputFlags,
		input: vehicleDriveInput,
		uiOverride: vehicleDriveUiOverride,
		promptBusy: vehicleDrivePromptBusy,
		exitBusy: vehicleDriveExitBusy,
		cameraRestoreState: vehicleDriveCameraRestoreState,
		cameraFollowState: vehicleDriveCameraFollowState,
		steeringKeyboardValue,
	},
)

watch(
	() => vehicleDriveState.active,
	(active) => {
		if (!active) {
			releaseTargetStopVehicleHold()
			if (activeManualAuthorityNodeId) {
				vehicleMotionAuthority.endManualPhysics(activeManualAuthorityNodeId)
				activeManualAuthorityNodeId = null
			}
			vehicleSpeedDisplayMps.value = 0
			vehicleSpeedDisplayLastCommitAtMs = 0
			vehicleSpeedDisplayLowSpeedSinceAtMs = null
		}
	},
)

function clampSteeringScalar(value: number): number {
	return THREE.MathUtils.clamp(value, -1, 1)
}

function syncVehicleSteeringValue(): void {
	vehicleDriveInput.steering = clampSteeringScalar(steeringKeyboardValue.value)
}

function updateSteeringKeyboardValue(): void {
	let nextTarget = 0
	if (vehicleDriveInputFlags.left !== vehicleDriveInputFlags.right) {
		nextTarget = vehicleDriveInputFlags.left ? 1 : -1
	}
	steeringKeyboardTarget.value = nextTarget
	if (nextTarget !== 0) {
		steeringKeyboardValue.value = nextTarget
	}
}

function resetVehicleSteeringInput(): void {
	steeringKeyboardTarget.value = 0
	steeringKeyboardValue.value = 0
	syncVehicleSteeringValue()
}

function approachSteeringValue(current: number, target: number, rate: number, delta: number): number {
	if (!Number.isFinite(current) || !Number.isFinite(target) || !Number.isFinite(delta) || rate <= 0 || delta <= 0) {
		return target
	}
	const difference = target - current
	if (Math.abs(difference) <= 1e-4) {
		return target
	}
	const maxStep = rate * delta
	if (Math.abs(difference) <= maxStep) {
		return target
	}
	return current + Math.sign(difference) * maxStep
}

function updateSteeringAutoCenter(delta: number): void {
	if (!Number.isFinite(delta) || delta <= 0) {
		return
	}
	const target = steeringKeyboardTarget.value
	const keyboardRate = target === 0 ? STEERING_KEYBOARD_RETURN_SPEED : STEERING_KEYBOARD_CATCH_SPEED
	const nextKeyboard = approachSteeringValue(steeringKeyboardValue.value, target, keyboardRate, delta)
	if (nextKeyboard !== steeringKeyboardValue.value) {
		steeringKeyboardValue.value = clampSteeringScalar(nextKeyboard)
		syncVehicleSteeringValue()
	}
}

const runtimePanelCameraToggleConfig = computed(() => {
	if (runtimePanelUi.value.mode === 'character') {
		const followActive = characterCameraMode.value === 'follow'
		return followActive
			? { icon: 'mdi-crosshairs-off', label: 'Stop following' }
			: { icon: 'mdi-crosshairs-gps', label: 'Follow character' }
	}
	return { icon: 'mdi-crosshairs-gps', label: 'Reset driving camera' }
})

function setVehicleDriveUiOverride(mode: 'auto' | 'show' | 'hide'): void {
	vehicleDriveUiOverride.value = mode
}

function resolveGuideboardComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<GuideboardComponentProps> | null {
	const component = node?.components?.[GUIDEBOARD_COMPONENT_TYPE] as
		SceneNodeComponentState<GuideboardComponentProps> | undefined
	if (!component || !component.enabled) {
		return null
	}
	return component
}

function resolveGuideboardInitialVisibility(node: SceneNode | null | undefined): boolean | null {
	const component = resolveGuideboardComponent(node)
	if (!component) {
		return null
	}
	const props = component.props as GuideboardComponentProps | undefined
	return props?.initiallyVisible === true
}

function resolveRigidbodyComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<ColliderComponentProps> | null {
	return resolveEnabledComponentState<ColliderComponentProps>(node, COLLIDER_MESH_COMPONENT_TYPE)
}

function resolveColliderMeshComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<ColliderComponentProps> | null {
	return resolveEnabledComponentState<ColliderComponentProps>(node, COLLIDER_MESH_COMPONENT_TYPE)
}

function resolveBoundaryWallComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<Record<string, unknown>> | null {
	return resolveEnabledComponentState<Record<string, unknown>>(node, BOUNDARY_WALL_COMPONENT_TYPE)
}

function resolveModelCollisionStaticRigidbodyComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<ColliderComponentProps> | null {
	const props = resolveModelCollisionComponentPropsFromNode(node)
	if (!node || !props?.faces?.length) {
		return null
	}
	return {
		id: `__modelCollisionCollider:${node.id}`,
		type: COLLIDER_MESH_COMPONENT_TYPE,
		enabled: true,
		props: clampColliderComponentProps({
			targetNodeId: node.id ?? null,
		}),
	}
}

function resolvePhysicsRigidbodyComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<ColliderComponentProps> | null {
	const rigidbodyComponent = resolveRigidbodyComponent(node)
	if (rigidbodyComponent) {
		return rigidbodyComponent
	}
	const modelCollisionComponent = resolveModelCollisionStaticRigidbodyComponent(node)
	if (modelCollisionComponent) {
		return modelCollisionComponent
	}
	if (!resolveBoundaryWallComponent(node) || !node) {
		return null
	}
	return {
		id: `__boundaryWallCollider:${node.id}`,
		type: COLLIDER_MESH_COMPONENT_TYPE,
		enabled: true,
		props: clampColliderComponentProps({
			targetNodeId: node.id ?? null,
		}),
	}
}

function resolveVehicleComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<VehicleComponentProps> | null {
	return resolveEnabledComponentState<VehicleComponentProps>(node, VEHICLE_COMPONENT_TYPE)
}

function resolveSteerComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<SteerComponentProps> | null {
	return resolveEnabledComponentState<SteerComponentProps>(node, STEER_COMPONENT_TYPE)
}

function resolveCharacterControllerComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<CharacterControllerComponentProps> | null {
	return resolveEnabledComponentState<CharacterControllerComponentProps>(node, CHARACTER_CONTROLLER_COMPONENT_TYPE)
}

const steerBindingIndex = createSteerBindingIndex()
let runtimePrefabControlSwitchInFlight = false
const controlNodeSwitchBusy = ref(false)
const controlNodeSwitchTransitionPreset = ref<'none' | 'quantum' | 'scanline' | 'vortex' | 'glitch'>('quantum')
const controlNodeSwitchTransitionPhase = ref<'loading' | 'revealing'>('loading')
const controlNodeTransitionParticleSlots = Array.from({ length: 16 }, (_, index) => index)

function beginControlNodeTransition(preset: typeof controlNodeSwitchTransitionPreset.value): void {
	controlNodeSwitchTransitionPreset.value = preset
	controlNodeSwitchTransitionPhase.value = 'loading'
	controlNodeSwitchBusy.value = true
}

async function finishControlNodeTransition(success: boolean): Promise<void> {
	if (!success || controlNodeSwitchTransitionPreset.value === 'none') {
		controlNodeSwitchBusy.value = false
		return
	}
	controlNodeSwitchTransitionPhase.value = 'revealing'
	await new Promise<void>((resolve) => window.setTimeout(resolve, 760))
	controlNodeSwitchBusy.value = false
}
type ControlNodeRestoreSnapshot = {
	targetType: 'vehicle' | 'ship' | 'aircraft' | 'character'
	mainNodeId?: string
	temporaryNodeId?: string | null
	mainVisible?: boolean
	componentEnabled?: Record<string, boolean | undefined>
}
let latestControlNodeRestoreSnapshot: ControlNodeRestoreSnapshot | null = null

function clearSteerBindingIndex(): void {
	steerBindingIndex.clear()
}

function syncSteerBindingIndexForNode(node: SceneNode | null | undefined): void {
	steerBindingIndex.syncNode(node)
}

function resolveSteerBindingByTargetNodeId(
	_document: SceneJsonExportDocument | null,
	targetNodeId: string | null,
) {
	return steerBindingIndex.resolveByTargetNodeId(targetNodeId)
}

function resolveCharacterControllerBindingNodeId(nodeId: string | null): string | null {
	if (!nodeId) {
		return null
	}
	const props = clampCharacterControllerComponentProps(resolveCharacterControllerComponent(resolveNodeById(nodeId))?.props ?? null)
	return props.targetNodeId ?? nodeId
}

function findNodeById(nodes: SceneNode[] | null | undefined, targetId: string): SceneNode | null {
	if (!Array.isArray(nodes) || !targetId.trim().length) {
		return null
	}
	const stack = [...nodes]
	while (stack.length) {
		const node = stack.pop()
		if (!node) {
			continue
		}
		if (node.id === targetId) {
			return node
		}
		if (Array.isArray(node.children) && node.children.length) {
			stack.push(...node.children)
		}
	}
	return null
}

function resolveDefaultSteerBinding(document: SceneJsonExportDocument): string | null {
	const nodes = Array.isArray(document.nodes) ? document.nodes : []
	const stack = [...nodes]
	while (stack.length) {
		const node = stack.pop()
		if (!node) {
			continue
		}
		const steer = resolveSteerComponent(node)
		if (steer) {
			const props = clampSteerComponentProps(steer.props)
			if (!props.autoEnterOnSceneLoad || !props.targetNodeId) {
				continue
			}
			const targetNode = findNodeById(nodes, props.targetNodeId)
			if (resolveVehicleComponent(targetNode)) {
				return props.targetNodeId
			}
		}
		if (Array.isArray(node.children) && node.children.length) {
			stack.push(...node.children)
		}
	}
	return null
}

function resolveDefaultCharacterSteerNodeId(
	document: SceneJsonExportDocument | null | undefined,
): string | null {
	const nodes = Array.isArray(document?.nodes) ? document.nodes : []
	const stack = [...nodes]
	while (stack.length) {
		const node = stack.pop()
		if (!node) {
			continue
		}
		const steer = resolveSteerComponent(node)
		if (steer) {
			const props = clampSteerComponentProps(steer.props)
			if (
				props.autoEnterOnSceneLoad
				&& props.targetType === 'character'
				&& props.targetNodeId
				&& findNodeById(nodes, props.targetNodeId)
			) {
				return props.targetNodeId
			}
		}
		if (Array.isArray(node.children) && node.children.length) {
			stack.push(...node.children)
		}
	}
	return null
}

function buildDefaultSteerDriveEvent(nodeId: string): Extract<BehaviorRuntimeEvent, { type: 'vehicle-drive' }> {
	return {
		type: 'vehicle-drive',
		nodeId,
		action: 'click',
		sequenceId: '__manual_vehicle_drive__',
		behaviorSequenceId: '__scene-preview-default-steer__',
		behaviorId: '__scene-preview-default-steer__',
		targetNodeId: nodeId,
		seatNodeId: null,
		token: `scene-preview-default-steer:${nodeId}`,
	}
}

function buildGuideAutoTourDriveEvent(nodeId: string): Extract<BehaviorRuntimeEvent, { type: 'vehicle-drive' }> {
	return {
		type: 'vehicle-drive',
		nodeId,
		action: 'click',
		sequenceId: '__actor-auto-tour__',
		behaviorSequenceId: '__actor-auto-tour__',
		behaviorId: '__actor-auto-tour__',
		targetNodeId: nodeId,
		seatNodeId: null,
		token: '',
	}
}

function resolveAutoTourComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<AutoTourComponentProps> | null {
	return resolveEnabledComponentState<AutoTourComponentProps>(node, AUTO_TOUR_COMPONENT_TYPE)
}

function resolveCurrentGuideWaypointActorNodeId(): string | null {
	const proxy = currentGuideRoutePreviewControllerId
		? guideRoutePreviewProxies.get(currentGuideRoutePreviewControllerId) ?? null
		: null
	if (proxy) {
		return proxy.id
	}
	const pendingEvent = pendingVehicleDriveEvent.value
	return resolveAutoTourActorNodeId(previewNodeMap.values(), {
		preferredNodeIds: [
			autoTourFollowNodeId.value,
			activeAutoTourNodeIds.values().next().value ?? null,
			activeCharacterAutoTourNodeIds.values().next().value ?? null,
			vehicleDriveState.nodeId,
			pendingEvent?.targetNodeId ?? pendingEvent?.nodeId ?? null,
			resolveDefaultControlledCharacterNodeId(),
		],
		hasRuntimeObject: (nodeId) => nodeObjectMap.has(nodeId),
	})
}

let guideWaypointMenuRefreshSignature = ''
const guideWaypointRouteOverrideByNodeId = new Map<string, string>()

function closeGuideWaypointMenu(): void {
	guideWaypointMenuOpen.value = false
}

function refreshGuideWaypointMenuDestinations(force = false): void {
	const signature = `${currentDocument?.updatedAt ?? ''}|${previewNodeMap.size}`
	if (!force && signature === guideWaypointMenuRefreshSignature) {
		return
	}
	guideWaypointMenuRefreshSignature = signature
	closeGuideWaypointMenu()
	const evaluation = evaluateGuideRouteStopNetwork({
		iterNodes: () => previewNodeMap.values(),
		nodeObjectMap,
	})
	const items = collectPunchScenicDestinations(previewNodeMap.values(), punchNodeIds).map((destination) => {
		const node = previewNodeMap.get(destination.punchNodeId)
		const object = nodeObjectMap.get(destination.punchNodeId)
		const position = object
			? object.getWorldPosition(new THREE.Vector3())
			: node
				? new THREE.Vector3(node.position.x, node.position.y, node.position.z)
				: null
		const navigationStop = position
			? resolveNearestGuideRouteNavigationStop(evaluation.navigationStops, {
				x: position.x,
				y: position.y,
				z: position.z,
			})
			: null
		return {
			...destination,
			navigationStop,
		}
	}) satisfies GuideWaypointMenuItem[]
	guideWaypointMenuItems.value = items
}

function toggleGuideWaypointMenu(): void {
	if (!guideWaypointMenuVisible.value) {
		return
	}
	if (guideWaypointMenuOpen.value) {
		closeGuideWaypointMenu()
		return
	}
	// Procedural road providers become ready asynchronously after the initial
	// scene refresh. Re-evaluate whenever the user opens the menu so newly
	// usable vehicle/character Stops are not hidden behind an old empty result.
	refreshGuideWaypointMenuDestinations(true)
	if (!guideWaypointMenuVisible.value) {
		return
	}
	guideWaypointMenuOpen.value = true
	closePreviewEnvironmentMenu()
}

function isGuideWaypointMenuItemDisabled(item: GuideWaypointMenuItem): boolean {
	return (
		vehicleDrivePromptBusy.value
		|| !item.navigationStop
	)
}

function handleGuideWaypointSelect(item: GuideWaypointMenuItem): void {
	if (isGuideWaypointMenuItemDisabled(item)) {
		return
	}
	closeGuideWaypointMenu()
	void handleGuideWaypointAutoTourStart(item)
}

function resolveGuideWaypointActorForDestination(
	travelMode: GuideRouteNavigationStop['travelMode'],
): string | null {
	const currentActorId = guideWaypointMenuActorNodeId.value
	const referenceObject = currentActorId ? nodeObjectMap.get(currentActorId) ?? null : null
	const referencePosition = referenceObject
		? referenceObject.getWorldPosition(new THREE.Vector3())
		: camera?.position.clone() ?? new THREE.Vector3()
	const candidates: GuideRouteActorCandidate[] = []
	for (const node of previewNodeMap.values()) {
		const kind = resolveSceneActorKind(node)
		if (
			!kind
			|| !resolveAutoTourComponent(node)
			|| !nodeObjectMap.has(node.id)
		) {
			continue
		}
		const object = nodeObjectMap.get(node.id)
		const position = object?.getWorldPosition(new THREE.Vector3())
		if (position) {
			candidates.push({
				nodeId: node.id,
				kind,
				position: { x: position.x, y: position.y, z: position.z },
			})
		}
	}
	return selectNearestGuideRouteActorNodeId({
		candidates,
		requiredMode: travelMode,
		preferredNodeId: currentActorId,
		referencePosition: {
			x: referencePosition.x,
			y: referencePosition.y,
			z: referencePosition.z,
		},
	})
}

function resolveGuideRouteNetworkStopPosition(stop: GuideRouteStopRef): THREE.Vector3 | null {
	const evaluated = evaluateGuideRouteStopNetwork({
		iterNodes: () => previewNodeMap.values(),
		nodeObjectMap,
	})
	const route = evaluated.routes.find((entry) => entry.nodeId === stop.routeNodeId)
	const resolved = route?.stops.find((entry) => entry.stopId === stop.stopId)
	return resolved
		? new THREE.Vector3(resolved.position.x, resolved.position.y, resolved.position.z)
		: null
}

function syncGuideRouteNetworkActorPose(
	actorNodeId: string,
	position: THREE.Vector3,
	quaternion: THREE.Quaternion,
	linearVelocity: THREE.Vector3 | null = null,
): void {
	const proxy = guideRoutePreviewProxies.get(actorNodeId)
	if (proxy) {
		proxy.object.position.copy(position)
		// Proxy meshes are authored around their centre. Lift the capsule by
		// its half height (and a small surface clearance) instead of burying it.
		proxy.object.position.y += resolveGuideRouteNetworkGroundOffset(actorNodeId)
		proxy.object.quaternion.copy(quaternion)
		return
	}
	const node = resolveNodeById(actorNodeId)
	const object = nodeObjectMap.get(actorNodeId)
	let adjustedPosition = position
	const groundOffset = resolveGuideRouteNetworkGroundOffset(actorNodeId, node, object)
	if (groundOffset > 0) {
		adjustedPosition = position.clone()
		adjustedPosition.y += groundOffset
	}
	const localCharacter = nonPhysicsCharacterStates.get(actorNodeId)
	if (localCharacter && object) {
		// The regular non-physics controller integrates its own position, yaw,
		// gravity and landing transitions. Reset/simulate that state alongside a
		// kinematic route write would immediately overwrite the route heading,
		// clear the grounded flag every frame, and force an animation resync on
		// every frame. Keep the controller state coherent with the route pose
		// instead; updateNonPhysicsCharacters skips this actor while the network
		// journey owns it.
		clearCharacterExactWorldOrientationOverride(actorNodeId)
		applyMoveToObjectWorldPose(object, adjustedPosition, quaternion)
		const velocity = linearVelocity?.clone() ?? new THREE.Vector3()
		velocity.y = 0
		localCharacter.velocity.copy(velocity)
		if (velocity.lengthSq() > 1e-8) {
			localCharacter.moveDirection.copy(velocity).normalize()
			localCharacter.facingDirection.copy(localCharacter.moveDirection)
		} else {
			localCharacter.moveDirection.set(0, 0, 0)
			localCharacter.facingDirection.set(0, 0, 0)
		}
		const localForward = writeCharacterLocalForward(
			new THREE.Vector3(),
			localCharacter.props.forwardAxis,
		)
		const forwardWorld = localForward.applyQuaternion(quaternion)
		forwardWorld.y = 0
		if (forwardWorld.lengthSq() > 1e-8) {
			forwardWorld.normalize()
			localCharacter.yaw = Math.atan2(forwardWorld.x, forwardWorld.z)
		} else if (localCharacter.moveDirection.lengthSq() > 1e-8) {
			localCharacter.yaw = Math.atan2(
				localCharacter.moveDirection.x,
				localCharacter.moveDirection.z,
			)
		}
		localCharacter.worldOrientationOverride = quaternion.clone().normalize()
		localCharacter.grounded = true
		localCharacter.jumpConsumed = false
		if (!localCharacter.hasGroundNormal) {
			localCharacter.groundNormal.set(0, 1, 0)
			localCharacter.hasGroundNormal = true
		}
		localCharacter.lastCollisionCount = 0
		localCharacter.lastCollisionHits.length = 0
		localCharacter.lastGroundProbeDistance = 0
		localCharacter.lastGroundProbePointY = adjustedPosition.y - groundOffset
		localCharacter.lastGroundProbeNormalY = 1
		localCharacter.lastGroundProbeMeshName = 'guide-route-network'
		localCharacter.lastGroundProbeNodeId = null
		localCharacter.lastVerticalCorrection = 0
		localCharacter.thinContactGuardMesh = null
		localCharacter.thinContactGuardNormal.set(0, 0, 0)
		localCharacter.initialized = true
		object.updateMatrixWorld(true)
		syncMoveToCharacterControllerYaw(actorNodeId, quaternion)
		syncMoveToSubjectTargetToPhysicsBridge(actorNodeId, {
			position: adjustedPosition,
			quaternion,
		})
	} else {
		applyMoveToSubjectWorldPose(actorNodeId, adjustedPosition, quaternion)
	}
	if (node && object) {
		syncSceneNodeLocalTransformFromObject(node, object)
		syncInstancedTransform(object, true)
	}
}

function releaseGuideRouteNetworkCharacterKinematicState(actorNodeId: string): void {
	const localCharacter = nonPhysicsCharacterStates.get(actorNodeId)
	if (!localCharacter) {
		return
	}
	localCharacter.velocity.set(0, 0, 0)
	localCharacter.moveDirection.set(0, 0, 0)
	localCharacter.facingDirection.set(0, 0, 0)
	localCharacter.worldOrientationOverride = null
}

function beginGuideRouteNetworkVehicleKinematicState(
	journey: ActiveGuideRouteNetworkJourney,
): void {
	if (
		journey.controllerProxy
		|| journey.traveler !== 'vehicle'
		|| !resolveVehicleComponent(resolveNodeById(journey.actorNodeId))
	) {
		return
	}
	const nodeId = journey.actorNodeId
	if (vehicleMotionAuthority.getState(nodeId) === 'auto-surface') {
		return
	}
	// A Guide Route writes the complete kinematic pose every tick. Suspend the
	// physics-to-render bridge for that vehicle just as the AutoTour surface
	// follower does; otherwise the chassis simulation writes its old upright
	// rotation back between ticks and the configured Vehicle Forward Axis never
	// reaches the path tangent.
	vehicleMotionAuthority.beginAutoSurface(
		nodeId,
		rigidbodyInstances.get(nodeId) ?? null,
	)
	guideRouteKinematicVehicleNodeId = nodeId
	const bodyId = physicsBridgeBodyIdByNodeId.get(nodeId)
	if (physicsBridge && typeof bodyId === 'number') {
		void physicsBridge.setBodyCollisionEnabled({ bodyId, enabled: false })
	}
}

function releaseGuideRouteNetworkVehicleKinematicState(actorNodeId: string): void {
	if (guideRouteKinematicVehicleNodeId !== actorNodeId) {
		return
	}
	guideRouteKinematicVehicleNodeId = null
	vehicleMotionAuthority.endAutoSurface(actorNodeId)
	const bodyId = physicsBridgeBodyIdByNodeId.get(actorNodeId)
	if (physicsBridge && typeof bodyId === 'number') {
		void physicsBridge.setBodyCollisionEnabled({ bodyId, enabled: true })
	}
}

function resolveGuideRouteNetworkGroundOffset(
	actorNodeId: string,
	node: SceneNode | null | undefined = resolveNodeById(actorNodeId),
	object: THREE.Object3D | null | undefined = nodeObjectMap.get(actorNodeId),
): number {
	const proxy = guideRoutePreviewProxies.get(actorNodeId)
	if (proxy) {
		return 1.04
	}
	const cached = guideRouteVehicleGroundOffsets.get(actorNodeId)
	if (cached !== undefined) {
		return cached
	}
	if (!node || !object) {
		return 0
	}
	const character = resolveCharacterControllerComponent(node)
	if (character) {
		const offset = resolveCharacterGroundOffsetY(
			clampCharacterControllerComponentProps(character.props ?? null),
		)
		guideRouteVehicleGroundOffsets.set(actorNodeId, offset)
		return offset
	}
	if (!resolveVehicleComponent(node)) {
		return 0
	}
	object.updateMatrixWorld(true)
	const bounds = new THREE.Box3().setFromObject(object)
	if (bounds.isEmpty()) {
		return 0
	}
	const originY = object.getWorldPosition(new THREE.Vector3()).y
	const offset = Math.max(0, originY - bounds.min.y) + 0.05
	guideRouteVehicleGroundOffsets.set(actorNodeId, offset)
	return offset
}

function createGuideRoutePreviewProxy(
	kind: GuideRouteControllerKind,
	position: THREE.Vector3,
): GuideRoutePreviewProxy | null {
	if (!scene) {
		return null
	}
	const id = `__guide-route-proxy__:${kind}:${++guideRoutePreviewProxySequence}`
	const object = new THREE.Mesh(
		new THREE.CapsuleGeometry(0.38, 1.25, 6, 12),
		new THREE.MeshStandardMaterial({
			color: kind === 'vehicle' ? 0x4fb7ff : 0xffbf55,
			roughness: 0.55,
			metalness: 0.08,
		}),
	)
	object.name = kind === 'vehicle' ? 'Guide Route 车辆代理' : 'Guide Route 角色代理'
	object.position.copy(position)
	object.position.y += 1.0
	object.castShadow = true
	object.receiveShadow = true
	object.userData.isGuideRoutePreviewProxy = true
	object.userData.guideRouteControllerKind = kind
	scene.add(object)
	const proxy = { id, kind, object }
	guideRoutePreviewProxies.set(id, proxy)
	return proxy
}

function applyGuideRouteControllerHandoff(
	journey: ActiveGuideRouteNetworkJourney,
	handoff: GuideRouteControllerHandoff,
): boolean {
	const proxy = createGuideRoutePreviewProxy(
		handoff.toKind,
		new THREE.Vector3(handoff.position.x, handoff.position.y, handoff.position.z),
	)
	if (!proxy) {
		return false
	}
	journey.actorNodeId = proxy.id
	journey.traveler = proxy.kind
	journey.controllerProxy = true
	currentGuideRoutePreviewControllerId = proxy.id
	autoTourFollowNodeId.value = null
	return true
}

function isGuideRouteNetworkStraightPathBlocked(
	actorNodeId: string,
	start: THREE.Vector3,
	destination: THREE.Vector3,
	clearanceM: number,
): boolean {
	const direction = destination.clone().sub(start)
	const distanceM = direction.length()
	if (distanceM <= clearanceM * 2) {
		return false
	}
	// Probe a capsule-sized slice above the ground. This is a collision query,
	// not physics integration; a hit terminates the straight movement.
	const origin = start.clone()
	origin.y += clearanceM
	const target = destination.clone()
	target.y += clearanceM
	const probeDirection = target.sub(origin)
	const probeLength = probeDirection.length()
	probeDirection.normalize()
	const probe = new THREE.Raycaster(origin, probeDirection, clearanceM, Math.max(0, probeLength - clearanceM))
	for (const node of previewNodeMap.values()) {
		const components = node.components as Record<string, { enabled?: boolean } | undefined> | undefined
		const floorHasHeight = (
			node.dynamicMesh?.type === 'Floor'
			&& Math.abs(Number(node.dynamicMesh.thickness) || 0) > 1e-4
		)
		const hasCollisionObject = (
			components?.[COLLIDER_MESH_COMPONENT_TYPE]?.enabled !== false
			&& Boolean(components?.[COLLIDER_MESH_COMPONENT_TYPE])
		) || (
			components?.[COLLIDER_MESH_COMPONENT_TYPE]?.enabled !== false
			&& Boolean(components?.[COLLIDER_MESH_COMPONENT_TYPE])
		) || node.dynamicMesh?.type === 'Wall'
			|| floorHasHeight
		if (
			node.id === actorNodeId
			|| node.id === 'harmony:ground'
			|| node.editorFlags?.editorOnly
			|| node.dynamicMesh?.type === 'GuideRoute'
			|| node.dynamicMesh?.type === 'Ground'
			|| (node.dynamicMesh?.type === 'Floor' && !floorHasHeight)
			|| !hasCollisionObject
		) {
			continue
		}
		const targetObject = nodeObjectMap.get(node.id)
		if (!targetObject || !targetObject.visible) {
			continue
		}
		targetObject.updateWorldMatrix(true, true)
		if (probe.intersectObject(targetObject, true).length > 0) {
			return true
		}
	}
	return false
}

function driveGuideRouteNetworkNonPhysicsActor(
	journey: ActiveGuideRouteNetworkJourney,
	points: THREE.Vector3[],
	onComplete: () => void,
): void {
	const actorNodeId = journey.actorNodeId
	const cumulative = [0]
	for (let index = 1; index < points.length; index += 1) {
		cumulative.push(cumulative[cumulative.length - 1]! + points[index]!.distanceTo(points[index - 1]!))
	}
	const totalLength = cumulative[cumulative.length - 1] ?? 0
	if (totalLength <= 0.03) {
		onComplete()
		return
	}
	const sampleAt = (distance: number) => {
		const targetDistance = Math.max(0, Math.min(totalLength, distance))
		let index = 0
		while (index + 2 < cumulative.length && cumulative[index + 1]! < targetDistance) index += 1
		const span = Math.max(1e-6, cumulative[index + 1]! - cumulative[index]!)
		const alpha = Math.max(0, Math.min(1, (targetDistance - cumulative[index]!) / span))
		return points[index]!.clone().lerp(points[index + 1]!, alpha)
	}
	let progressM = 0
	let frameId = 0
	let cancelled = false
	let settleFrames = 0
	const settlePosition = new THREE.Vector3()
	const clear = () => {
		if (guideCharacterDriveInput?.nodeId === actorNodeId) {
			guideCharacterDriveInput = null
			guideCharacterDriveGroundY = null
		}
	}
	journey.cancelStraightMovement = () => {
		cancelled = true
		window.cancelAnimationFrame(frameId)
		clear()
	}
	const tick = () => {
		if (cancelled || activeGuideRouteNetworkJourney !== journey) return
		const pose = getMoveToSubjectCurrentPose(actorNodeId)
		if (!pose) {
			clear()
			finishGuideRouteNetworkJourney(journey, 'failed')
			return
		}
		// Project onto the authored polyline. Progress is monotonic so a sharp
		// turn cannot pull the follower back toward the previous segment.
		let projectedDistance = progressM
		let bestDistanceSq = Number.POSITIVE_INFINITY
		for (let index = 0; index + 1 < points.length; index += 1) {
			if (cumulative[index + 1]! < progressM - 0.35) continue
			const start = points[index]!
			const end = points[index + 1]!
			const sx = end.x - start.x
			const sz = end.z - start.z
			const lengthSq = sx * sx + sz * sz
			if (lengthSq <= 1e-8) continue
			const alpha = Math.max(0, Math.min(1, ((pose.position.x - start.x) * sx + (pose.position.z - start.z) * sz) / lengthSq))
			const px = start.x + sx * alpha
			const pz = start.z + sz * alpha
			const distanceSq = (pose.position.x - px) ** 2 + (pose.position.z - pz) ** 2
			if (distanceSq < bestDistanceSq) {
				bestDistanceSq = distanceSq
				projectedDistance = cumulative[index]! + Math.sqrt(lengthSq) * alpha
			}
		}
		progressM = Math.max(progressM, Math.min(totalLength, projectedDistance))
		const remainingM = Math.max(0, totalLength - progressM)
		const lookDistance = Math.min(totalLength, progressM + 0.9)
		const lookTarget = sampleAt(lookDistance)
		guideCharacterDriveGroundY = lookTarget.y
		guideNetworkDebugActorMarker?.position.copy(pose.position)
		if (remainingM <= 0.45) {
			guideCharacterDriveInput = {
				nodeId: actorNodeId,
				moveX: 0,
				moveZ: 0,
				turn: 0,
				gait: 'analog',
			}
			if (settleFrames === 0) settlePosition.copy(pose.position)
			const settled = pose.position.distanceToSquared(settlePosition) <= 0.0004
			settleFrames = settled ? settleFrames + 1 : 1
			if (!settled) settlePosition.copy(pose.position)
			if (settleFrames >= 8 && remainingM <= 0.35) {
				clear()
				journey.cancelStraightMovement = null
				onComplete()
				return
			}
		} else {
			settleFrames = 0
			const desiredX = lookTarget.x - pose.position.x
			const desiredZ = lookTarget.z - pose.position.z
			const magnitude = Math.max(1e-6, Math.hypot(desiredX, desiredZ))
			const cameraFrame = { forwardX: 0, forwardZ: 1, rightX: 1, rightZ: 0 }
			resolveCharacterCameraMoveFrame(cameraFrame)
			const worldX = desiredX / magnitude
			const worldZ = desiredZ / magnitude
			const moveX = worldX * cameraFrame.rightX + worldZ * cameraFrame.rightZ
			const moveZ = worldX * cameraFrame.forwardX + worldZ * cameraFrame.forwardZ
			const inputMagnitude = Math.max(1e-6, Math.hypot(moveX, moveZ))
			guideCharacterDriveInput = {
				nodeId: actorNodeId,
				moveX: moveX / inputMagnitude,
				moveZ: moveZ / inputMagnitude,
				turn: 0,
				gait: 'analog',
			}
		}
		frameId = window.requestAnimationFrame(tick)
	}
	frameId = window.requestAnimationFrame(tick)
}

function driveGuideRouteNetworkActorWithInputs(
	journey: ActiveGuideRouteNetworkJourney,
	points: THREE.Vector3[],
	onComplete: () => void,
): void {
	const proxy = guideRoutePreviewProxies.get(journey.actorNodeId)
	const currentPosition = proxy?.object.position.clone()
		?? getMoveToSubjectCurrentPose(journey.actorNodeId)?.position.clone()
		?? null
	if (!currentPosition) {
		finishGuideRouteNetworkJourney(journey, 'failed')
		return
	}
	// Route samples and physical-link endpoints are surface-reference points.
	// The controller pose is lifted by its cached ground offset, so convert it
	// back before joining steps. Otherwise every step boundary adds the offset
	// a second time for one frame and visibly bounces the vehicle/camera.
	currentPosition.y -= resolveGuideRouteNetworkGroundOffset(journey.actorNodeId)
	const kinematicPoints = points.map((point) => point.clone())
	if (!kinematicPoints.length || kinematicPoints[0]!.distanceToSquared(currentPosition) > 1e-6) {
		kinematicPoints.unshift(currentPosition)
	}
	moveGuideRouteNetworkActorAlongRouteLegacy(journey, kinematicPoints, onComplete)
	return
	if (nonPhysicsCharacterStates.has(journey.actorNodeId)) {
		driveGuideRouteNetworkNonPhysicsActor(journey, points, onComplete)
		return
	}
	void isGuideRouteNetworkStraightPathBlocked
	const waypoints = points.map((point) => point.clone())
	const actorNodeId = journey.actorNodeId
	let waypointIndex = 0
	let frameId = 0
	let cancelled = false
	let finalApproach = false
	let settleFrames = 0
	const settlePosition = new THREE.Vector3()
	const clearInput = () => {
		if (guideCharacterDriveInput?.nodeId === actorNodeId) {
			guideCharacterDriveInput = null
			guideCharacterDriveGroundY = null
		}
	}
	journey.cancelStraightMovement = () => {
		cancelled = true
		window.cancelAnimationFrame(frameId)
		clearInput()
	}
	const tick = () => {
		if (cancelled || activeGuideRouteNetworkJourney !== journey) {
			return
		}
		const pose = getMoveToSubjectCurrentPose(actorNodeId)
		const binding = resolveMoveToSubjectBinding(actorNodeId)
		const target = waypoints[waypointIndex]
		if (!pose || !target) {
			clearInput()
			journey.cancelStraightMovement = null
			finishGuideRouteNetworkJourney(journey, 'failed')
			return
		}
		guideNetworkDebugActorMarker?.position.copy(pose.position)
		guideCharacterDriveGroundY = target.y
		const dx = target.x - pose.position.x
		const dz = target.z - pose.position.z
		const planarDistance = Math.hypot(dx, dz)
		if (planarDistance <= 0.28 && waypointIndex + 1 < waypoints.length) {
			waypointIndex += 1
			finalApproach = false
			settleFrames = 0
			frameId = window.requestAnimationFrame(tick)
			return
		}
		if (waypointIndex + 1 >= waypoints.length && planarDistance <= 0.55) {
			finalApproach = true
		}
		const forwardAxis = resolveMoveToSubjectForwardAxis(actorNodeId, binding?.bindingKind ?? null)
		const forward = resolveMoveToWorldForwardFromQuaternion(
			pose.quaternion,
			forwardAxis,
			new THREE.Vector3(),
		)
		forward.y = 0
		if (forward.lengthSq() <= 1e-8) {
			forward.set(0, 0, 1)
		} else {
			forward.normalize()
		}
		characterDesiredInputYaw = null
		let intent
		if (nonPhysicsCharacterStates.has(actorNodeId)) {
			if (finalApproach) {
				intent = { moveX: 0, moveZ: 0, turn: 0, gait: 'analog' as const, jump: false, crouch: false, interact: false }
			} else {
				let lookX = target.x
				let lookZ = target.z
				let remainingLookahead = 1.2
				let previousX = pose.position.x
				let previousZ = pose.position.z
				for (let lookIndex = waypointIndex; lookIndex < waypoints.length; lookIndex += 1) {
					const lookPoint = waypoints[lookIndex]!
					const segmentX = lookPoint.x - previousX
					const segmentZ = lookPoint.z - previousZ
					const segmentLength = Math.hypot(segmentX, segmentZ)
					if (segmentLength >= remainingLookahead && segmentLength > 1e-6) {
						lookX = previousX + segmentX / segmentLength * remainingLookahead
						lookZ = previousZ + segmentZ / segmentLength * remainingLookahead
						break
					}
					remainingLookahead = Math.max(0, remainingLookahead - segmentLength)
					lookX = lookPoint.x
					lookZ = lookPoint.z
					previousX = lookPoint.x
					previousZ = lookPoint.z
				}
				const lookDx = lookX - pose.position.x
				const lookDz = lookZ - pose.position.z
				const lookDistance = Math.max(1e-6, Math.hypot(lookDx, lookDz))
				const desiredX = lookDx / lookDistance
				const desiredZ = lookDz / lookDistance
				const cameraFrame = { forwardX: 0, forwardZ: 1, rightX: 1, rightZ: 0 }
				resolveCharacterCameraMoveFrame(cameraFrame)
				const moveX = desiredX * cameraFrame.rightX + desiredZ * cameraFrame.rightZ
				const moveZ = desiredX * cameraFrame.forwardX + desiredZ * cameraFrame.forwardZ
				const magnitude = Math.hypot(moveX, moveZ)
				intent = {
					moveX: magnitude > 1e-6 ? moveX / magnitude : 0,
					moveZ: magnitude > 1e-6 ? moveZ / magnitude : 0,
					turn: 0,
					gait: 'analog' as const,
					jump: false,
					crouch: false,
					interact: false,
				}
			}
		} else {
			intent = resolveCharacterGuideSteeringInput({
				position: pose.position,
				forwardX: forward.x,
				forwardZ: forward.z,
				targetX: target.x,
				targetZ: target.z,
				stop: finalApproach,
			})
		}
		guideCharacterDriveInput = { nodeId: actorNodeId, ...intent }
		if (finalApproach) {
			if (settleFrames === 0) {
				settlePosition.copy(pose.position)
			}
			const settled = pose.position.distanceToSquared(settlePosition) <= 0.0004
			settleFrames = settled ? settleFrames + 1 : 1
			if (!settled) {
				settlePosition.copy(pose.position)
			}
			if (waypointIndex + 1 >= waypoints.length && settleFrames >= 8 && planarDistance <= 0.45) {
				clearInput()
				journey.cancelStraightMovement = null
				onComplete()
				return
			}
		}
		frameId = window.requestAnimationFrame(tick)
	}
	frameId = window.requestAnimationFrame(tick)
}

function clearGuideRouteNetworkDebugPath(): void {
	guideNetworkDebugActorMarker = null
	if (!guideNetworkDebugOverlay) {
		return
	}
	guideNetworkDebugOverlay.removeFromParent()
	guideNetworkDebugOverlay.traverse((entry) => {
		const drawable = entry as THREE.Mesh
		drawable.geometry?.dispose?.()
		const material = drawable.material as THREE.Material | THREE.Material[] | undefined
		if (Array.isArray(material)) material.forEach((item) => item.dispose())
		else material?.dispose?.()
	})
	guideNetworkDebugOverlay = null
}

function clearGuideRouteAllDebugOverlay(): void {
	if (!guideRouteAllDebugOverlay) return
	guideRouteAllDebugOverlay.removeFromParent()
	guideRouteAllDebugOverlay.traverse((entry) => {
		const drawable = entry as THREE.Mesh
		drawable.geometry?.dispose?.()
		const material = drawable.material as THREE.Material | THREE.Material[] | undefined
		if (Array.isArray(material)) material.forEach((item) => item.dispose())
		else material?.dispose?.()
	})
	guideRouteAllDebugOverlay = null
}

function rebuildGuideRouteAllDebugOverlay(): void {
	clearGuideRouteAllDebugOverlay()
	if (!isGuideRouteDebugVisible.value || !scene) return
	const evaluated = evaluateGuideRouteStopNetwork({
		iterNodes: () => previewNodeMap.values(),
		nodeObjectMap,
	})
	const group = new THREE.Group()
	group.name = '__AllGuideRoutesDebug'
	const addTube = (from: THREE.Vector3, to: THREE.Vector3, color: number, radius: number) => {
		const direction = to.clone().sub(from)
		const length = direction.length()
		if (length <= 1e-4) return
		const mesh = new THREE.Mesh(
			new THREE.CylinderGeometry(radius, radius, length, 6),
			new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, toneMapped: false }),
		)
		mesh.position.copy(from).add(to).multiplyScalar(0.5)
		mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
		mesh.renderOrder = 19000
		mesh.frustumCulled = false
		mesh.raycast = () => {}
		group.add(mesh)
	}
	const pointMap = new Map<string, THREE.Vector3>()
	for (const route of evaluated.routes) {
		const samples = route.samples.map((sample) => new THREE.Vector3(sample.position.x, sample.position.y, sample.position.z))
		for (let index = 0; index + 1 < samples.length; index += 1) {
			addTube(samples[index]!, samples[index + 1]!, 0x22b8ff, 0.055)
		}
		for (const point of route.stops) {
			const position = new THREE.Vector3(point.position.x, point.position.y, point.position.z)
			pointMap.set(`${route.nodeId}\0${point.stopId}`, position)
			const marker = new THREE.Mesh(
				new THREE.SphereGeometry(0.14, 8, 6),
				new THREE.MeshBasicMaterial({
					color: 0xffd54f,
					depthTest: false,
					depthWrite: false,
					toneMapped: false,
				}),
			)
			marker.position.copy(position)
			marker.renderOrder = 19001
			marker.frustumCulled = false
			marker.raycast = () => {}
			group.add(marker)
		}
	}
	for (const link of evaluated.links) {
		const from = pointMap.get(`${link.from.routeNodeId}\0${link.from.stopId}`)
		const to = pointMap.get(`${link.to.routeNodeId}\0${link.to.stopId}`)
		if (!from || !to) continue
		if (link.kind === 'physical') {
			addTube(from, to, 0x36ef9a, 0.07)
		} else {
			const direction = to.clone().sub(from)
			const length = direction.length()
			direction.normalize()
			for (let offset = 0; offset < length; offset += 1.2) {
				addTube(
					from.clone().addScaledVector(direction, offset),
					from.clone().addScaledVector(direction, Math.min(length, offset + 0.7)),
					0xffa726,
					0.07,
				)
			}
		}
	}
	guideRouteAllDebugOverlay = group
	scene.add(group)
}

watch(isGuideRouteDebugVisible, rebuildGuideRouteAllDebugOverlay)

function showGuideRouteNetworkDebugPath(
	plan: GuideRouteNetworkJourneyPlan,
	startPosition: THREE.Vector3,
): void {
	clearGuideRouteNetworkDebugPath()
	if (!scene) {
		return
	}
	const group = new THREE.Group()
	group.name = '__GuideNetworkDebugPath'
	const addTube = (from: THREE.Vector3, to: THREE.Vector3, color: number, radius = 0.07) => {
		const direction = to.clone().sub(from)
		const length = direction.length()
		if (length <= 1e-4) return
		const material = new THREE.MeshBasicMaterial({
			color,
			depthTest: true,
			depthWrite: false,
			transparent: true,
			opacity: 0.9,
			toneMapped: false,
		})
		const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 6), material)
		mesh.position.copy(from).add(to).multiplyScalar(0.5)
		mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
		mesh.renderOrder = 20000
		mesh.frustumCulled = false
		mesh.raycast = () => {}
		group.add(mesh)
	}
	const addPolyline = (points: THREE.Vector3[], color: number) => {
		for (let index = 0; index + 1 < points.length; index += 1) {
			addTube(points[index]!, points[index + 1]!, color)
		}
		for (const point of points) {
			const dot = new THREE.Mesh(
				new THREE.SphereGeometry(0.11, 8, 6),
				new THREE.MeshBasicMaterial({ color, depthTest: true, depthWrite: false, toneMapped: false }),
			)
			dot.position.copy(point)
			dot.renderOrder = 20001
			dot.frustumCulled = false
			dot.raycast = () => {}
			group.add(dot)
		}
	}
	let cursor = startPosition.clone()
	if (plan.entry.approachRequired) {
		const entry = new THREE.Vector3(plan.entry.position.x, plan.entry.position.y, plan.entry.position.z)
		addPolyline([cursor.clone(), entry], 0xffd54f)
		cursor = entry
	}
	for (const step of plan.steps) {
		if (step.kind === 'route') {
			const points = buildGuideRouteNetworkRoutePoints(step.routeNodeId, step.startDistanceM, step.endDistanceM, step.direction)
			if (points?.length) {
				addPolyline(points, 0x29c7ff)
				cursor = points[points.length - 1]!.clone()
			}
			continue
		}
		const target = resolveGuideRouteNetworkStopPosition(step.to)
		if (!target) continue
		if (step.kind === 'physical-link') {
			addPolyline([cursor.clone(), target], 0x38ef9a)
		} else {
			const direction = target.clone().sub(cursor)
			const length = direction.length()
			direction.normalize()
			for (let offset = 0; offset < length; offset += 1.2) {
				addTube(
					cursor.clone().addScaledVector(direction, offset),
					cursor.clone().addScaledVector(direction, Math.min(length, offset + 0.7)),
					0xffa726,
					0.09,
				)
			}
		}
		cursor = target.clone()
	}
	const marker = new THREE.Mesh(
		new THREE.SphereGeometry(0.045, 10, 6),
		new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: true, depthWrite: false, toneMapped: false }),
	)
	marker.renderOrder = 20002
	marker.frustumCulled = false
	marker.raycast = () => {}
	marker.position.copy(startPosition)
	group.add(marker)
	guideNetworkDebugActorMarker = marker
	guideNetworkDebugOverlay = group
	scene.add(group)
}

function moveGuideRouteNetworkActorStraight(
	journey: ActiveGuideRouteNetworkJourney,
	destination: THREE.Vector3,
	onComplete: () => void,
): void {
	driveGuideRouteNetworkActorWithInputs(journey, [destination], onComplete)
	return
	/*
	const object = nodeObjectMap.get(journey.actorNodeId)
	if (!object) {
		activeGuideRouteNetworkJourney = null
		appendWarningMessage('无法找到导览对象。')
		return
	}
	const start = object.getWorldPosition(new THREE.Vector3())
	const startQuaternion = object.getWorldQuaternion(new THREE.Quaternion())
	const direction = destination.clone().sub(start)
	const distance = direction.length()
	if (distance <= 0.01) {
		onComplete()
		return
	}
	if (isGuideRouteNetworkStraightPathBlocked(
		journey.actorNodeId,
		start,
		destination,
		journey.traveler === 'vehicle' ? 0.35 : 0.2,
	)) {
		finishGuideRouteNetworkJourney(journey, 'blocked')
		return
	}
	const yaw = Math.atan2(direction.x, direction.z)
	const endQuaternion = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
	const actorNode = resolveNodeById(journey.actorNodeId)
	const autoTourProps = actorNode ? resolveAutoTourComponent(actorNode)?.props : null
	const speedMps = resolveGuideRouteNetworkTravelSpeed(
		journey.traveler,
		autoTourProps as { speedMps?: unknown } | null,
	)
	const durationMs = Math.max(100, distance / speedMps * 1000)
	const startedAt = performance.now()
	let frameId = 0
	let cancelled = false
	journey.cancelStraightMovement = () => {
		cancelled = true
		window.cancelAnimationFrame(frameId)
		if (guideKinematicCharacterAnimationInput?.nodeId === journey.actorNodeId) {
			guideKinematicCharacterAnimationInput = null
		}
	}
	const tick = (now: number) => {
		if (cancelled || activeGuideRouteNetworkJourney !== journey) {
			return
		}
		const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs))
		const position = start.clone().lerp(destination, progress)
		const quaternion = startQuaternion.clone().slerp(endQuaternion, progress)
		syncGuideRouteNetworkActorPose(journey.actorNodeId, position, quaternion)
		if (progress >= 1) {
			journey.cancelStraightMovement = null
			onComplete()
			return
		}
		frameId = window.requestAnimationFrame(tick)
	}
	frameId = window.requestAnimationFrame(tick)
	*/
}

function buildGuideRouteNetworkRoutePoints(
	routeNodeId: string,
	startDistanceM: number,
	endDistanceM: number,
	direction: -1 | 1,
): THREE.Vector3[] | null {
	const route = evaluateGuideRouteStopNetwork({
		iterNodes: () => previewNodeMap.values(),
		nodeObjectMap,
	}).routes.find((entry) => entry.nodeId === routeNodeId)
	if (!route?.samples.length) {
		return null
	}
	const samples = route.samples.slice().sort((left, right) => left.routeDistanceM - right.routeDistanceM)
	const total = Math.max(0, route.totalLengthM)
	const at = (distance: number) => {
		const target = Math.max(0, Math.min(total, distance))
		let before = samples[0]!
		let after = samples[samples.length - 1]!
		for (let index = 0; index + 1 < samples.length; index += 1) {
			const current = samples[index]!
			const next = samples[index + 1]!
			if (target >= current.routeDistanceM && target <= next.routeDistanceM) {
				before = current
				after = next
				break
			}
		}
		const span = after.routeDistanceM - before.routeDistanceM
		const alpha = span > 1e-6 ? (target - before.routeDistanceM) / span : 0
		return new THREE.Vector3(
			before.position.x + (after.position.x - before.position.x) * alpha,
			before.position.y + (after.position.y - before.position.y) * alpha,
			before.position.z + (after.position.z - before.position.z) * alpha,
		)
	}
	const points: THREE.Vector3[] = [at(startDistanceM)]
	const appendRange = (from: number, to: number) => {
		const low = Math.min(from, to)
		const high = Math.max(from, to)
		let interior = samples.filter((sample) => sample.routeDistanceM > low + 1e-5 && sample.routeDistanceM < high - 1e-5)
		if (to < from) {
			interior = interior.reverse()
		}
		for (const sample of interior) {
			const point = new THREE.Vector3(sample.position.x, sample.position.y, sample.position.z)
			if (points[points.length - 1]!.distanceToSquared(point) > 1e-8) {
				points.push(point)
			}
		}
		const end = at(to)
		if (points[points.length - 1]!.distanceToSquared(end) > 1e-8) {
			points.push(end)
		}
	}
	if (direction > 0) {
		if (endDistanceM >= startDistanceM) {
			appendRange(startDistanceM, endDistanceM)
		} else {
			appendRange(startDistanceM, total)
			appendRange(0, endDistanceM)
		}
	} else if (endDistanceM <= startDistanceM) {
		appendRange(startDistanceM, endDistanceM)
	} else {
		appendRange(startDistanceM, 0)
		appendRange(total, endDistanceM)
	}
	// A Stop and a path anchor may intentionally describe the same physical
	// point while remaining distinct connection targets. The route edge between
	// them is a valid zero-length transition: keep its single-point polyline so
	// preflight accepts it and the executor switches nodes without moving.
	return points.length >= 1 ? points : null
}

function moveGuideRouteNetworkActorAlongRoute(
	journey: ActiveGuideRouteNetworkJourney,
	points: THREE.Vector3[],
	onComplete: () => void,
): void {
	void moveGuideRouteNetworkActorAlongRouteLegacy
	driveGuideRouteNetworkActorWithInputs(journey, points, onComplete)
}

function moveGuideRouteNetworkActorAlongRouteLegacy(
	journey: ActiveGuideRouteNetworkJourney,
	points: THREE.Vector3[],
	onComplete: () => void,
): void {
	const cumulative = [0]
	for (let index = 1; index < points.length; index += 1) {
		cumulative.push(cumulative[cumulative.length - 1]! + points[index]!.distanceTo(points[index - 1]!))
	}
	const total = cumulative[cumulative.length - 1] ?? 0
	if (total <= 0.01) {
		onComplete()
		return
	}
	const actorNode = resolveNodeById(journey.actorNodeId)
	const actorCharacter = actorNode ? resolveCharacterControllerComponent(actorNode) : null
	const autoTourProps = actorNode ? resolveAutoTourComponent(actorNode)?.props : null
	const speedMps = resolveGuideRouteNetworkTravelSpeed(
		journey.traveler,
		autoTourProps as { speedMps?: unknown } | null,
	)
	if (actorCharacter) {
		// Keep locomotion active for the whole network journey. Clearing it at
		// every completed segment makes the animation fall back to idle for a
		// frame at corners and route handoffs.
		guideKinematicCharacterAnimationInput = { nodeId: journey.actorNodeId }
	}
	const durationMs = Math.max(100, total / speedMps * 1000)
	const startedAt = performance.now()
	let previousFrameAtMs: number | null = null
	let frameId = 0
	let cancelled = false
	journey.cancelStraightMovement = () => {
		cancelled = true
		window.cancelAnimationFrame(frameId)
		if (guideKinematicCharacterAnimationInput?.nodeId === journey.actorNodeId) {
			guideKinematicCharacterAnimationInput = null
		}
	}
	const tick = (now: number) => {
		if (cancelled || activeGuideRouteNetworkJourney !== journey) {
			return
		}
		const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs))
		const distance = total * progress
		let index = 0
		while (index + 2 < cumulative.length && cumulative[index + 1]! < distance) {
			index += 1
		}
		const span = Math.max(1e-6, cumulative[index + 1]! - cumulative[index]!)
		const alpha = Math.max(0, Math.min(1, (distance - cumulative[index]!) / span))
		const position = points[index]!.clone().lerp(points[index + 1]!, alpha)
		const forward = points[index + 1]!.clone().sub(points[index]!)
		const desiredQuaternion = resolveGuideRouteNetworkTravelQuaternion(journey, forward)
		const proxy = guideRoutePreviewProxies.get(journey.actorNodeId)
		const currentQuaternion = proxy?.object.quaternion.clone()
			?? nodeObjectMap.get(journey.actorNodeId)?.getWorldQuaternion(new THREE.Quaternion())
			?? desiredQuaternion.clone()
		const deltaSeconds = previousFrameAtMs === null
			? 1 / 60
			: Math.min(0.1, Math.max(0, (now - previousFrameAtMs) / 1000))
		previousFrameAtMs = now
		const angle = currentQuaternion.angleTo(desiredQuaternion)
		const exponentialAlpha = 1 - Math.exp(-deltaSeconds * 6)
		const maxAngularStep = 3.2 * deltaSeconds
		const turnAlpha = angle > 1e-6
			? Math.min(exponentialAlpha, maxAngularStep / angle)
			: 1
		currentQuaternion.slerp(desiredQuaternion, Math.max(0, Math.min(1, turnAlpha)))
		const travelVelocity = forward.clone()
		travelVelocity.y = 0
		if (travelVelocity.lengthSq() > 1e-8) {
			travelVelocity.normalize().multiplyScalar(speedMps)
		} else {
			travelVelocity.set(0, 0, 0)
		}
		syncGuideRouteNetworkActorPose(
			journey.actorNodeId,
			position,
			currentQuaternion,
			travelVelocity,
		)
		if (progress >= 1) {
			journey.cancelStraightMovement = null
			onComplete()
			return
		}
		frameId = window.requestAnimationFrame(tick)
	}
	frameId = window.requestAnimationFrame(tick)
}

function finishGuideRouteNetworkJourney(
	journey: ActiveGuideRouteNetworkJourney,
	reason: 'arrived' | 'fallback' | 'blocked' | 'failed',
): void {
	if (activeGuideRouteNetworkJourney !== journey) {
		return
	}
	journey.cancelStraightMovement?.()
	activeGuideRouteNetworkJourney = null
	if (guideKinematicCharacterAnimationInput?.nodeId === journey.actorNodeId) {
		guideKinematicCharacterAnimationInput = null
	}
	releaseGuideRouteNetworkCharacterKinematicState(journey.actorNodeId)
	releaseGuideRouteNetworkVehicleKinematicState(journey.actorNodeId)
	if (activeNaturalGuideRouteNetworkStep?.journey === journey) {
		activeNaturalGuideRouteNetworkStep = null
	}
	// Release any steering/throttle residue from manual driving before holding
	// the arrival framing. Without this, a stale steering flag is mistaken for
	// fresh user input on the next frame and immediately restores the old
	// manual vehicle camera, which makes the camera drift after some targets.
	resetVehicleDriveInputs()
	guideRouteArrivedCameraHold = true
	guideRouteArrivedCharacterCameraNodeId =
		reason === 'arrived'
		&& journey.traveler === 'character'
		&& !journey.controllerProxy
			? journey.actorNodeId
			: null
	if (reason === 'arrived') {
		completeAutoTourNotice('primary', journey.noticeSessionId)
	} else {
		cancelAutoTourNotice('primary', journey.noticeSessionId)
	}
	Array.from(activeCharacterAutoTourNodeIds).forEach((nodeId) => {
		characterAutoTourRuntime.deactivate(nodeId)
	})
	activeCharacterAutoTourNodeIds.clear()
	Array.from(activeAutoTourNodeIds).forEach((activeNodeId) => {
		stopTourAndUnfollow(autoTourRuntime, activeNodeId, () => undefined)
	})
	activeAutoTourNodeIds.clear()
	if (shouldRestoreManualVehicleDriveOnArrival({
		reason,
		traveler: journey.traveler,
		controllerProxy: journey.controllerProxy,
		hasVehicleComponent: Boolean(resolveVehicleComponent(resolveNodeById(journey.actorNodeId))),
	})) {
		void completeVehicleAutoTourTargetTakeover(journey.actorNodeId)
	}
	if (reason === 'fallback') {
		appendWarningMessage('目标不可达，自动导览已停到可达范围内距离目标最近的 Stop。')
	} else if (reason === 'blocked') {
		appendWarningMessage('直线行进遇到实际碰撞障碍，自动导览已停止。')
	} else if (reason === 'failed') {
		appendWarningMessage('Guide Route 连接网络无法继续导览。')
	}
}

async function startNaturalCharacterNetworkRoute(
	journey: ActiveGuideRouteNetworkJourney,
	step: Extract<GuideRouteNetworkJourneyPlan['steps'][number], { kind: 'route' }>,
	endStepIndex: number,
	endDistanceM: number,
): Promise<void> {
	const node = resolveNodeById(journey.actorNodeId)
	const routeNode = resolveNodeById(step.routeNodeId)
	const routeObject = nodeObjectMap.get(step.routeNodeId) ?? null
	const providerNodeId = routeNode
		? resolveGuideRoutePrimaryProviderNodeId(
				routeNode.components?.[GUIDE_ROUTE_COMPONENT_TYPE]?.props as any,
			)
		: null
	const evaluation = routeNode
		? evaluateGuideRoute({
				routeNode,
				providerObject: providerNodeId ? nodeObjectMap.get(providerNodeId) ?? null : null,
				routeObject,
			})
		: null
	const destinationStopId = `__network_step_${endStepIndex + 1}`
	const endpoint = buildGuideRouteNetworkRoutePoints(
		step.routeNodeId,
		step.startDistanceM,
		endDistanceM,
		step.direction,
	)?.at(-1) ?? null
	const evaluationWithEndpoint = evaluation?.status === 'ready' && endpoint
		? {
				...evaluation,
				stops: [
					...evaluation.stops,
					{
						routeNodeId: step.routeNodeId,
						definition: {
							id: destinationStopId,
							anchor: { x: endpoint.x, y: endpoint.y, z: endpoint.z },
						},
						routeDistance: endDistanceM,
						projectedPoint: endpoint.clone(),
						projectionDistance: 0,
					},
				],
			}
		: null
	const travelWindow = evaluationWithEndpoint
		? buildGuideRouteTravelWindow(evaluationWithEndpoint, step.startDistanceM, {
				routeNodeId: step.routeNodeId,
				destinationStopId,
				direction: step.direction,
				startDistance: step.startDistanceM,
				endDistance: endDistanceM,
			}, evaluationWithEndpoint.loop)
		: null
	if (!node || !travelWindow) {
		finishGuideRouteNetworkJourney(journey, 'failed')
		return
	}
	const pending = { journey, nodeId: node.id, nextStepIndex: endStepIndex + 1 }
	activeNaturalGuideRouteNetworkStep = pending
	await startAutoTourForActor(node.id, {
		routeNodeId: step.routeNodeId,
		destinationStopId,
		travelWindow,
	}, 'continue')
	if (
		activeNaturalGuideRouteNetworkStep === pending
		&& !activeCharacterAutoTourNodeIds.has(node.id)
	) {
		activeNaturalGuideRouteNetworkStep = null
		finishGuideRouteNetworkJourney(journey, 'failed')
	}
}

async function startNaturalCharacterNetworkApproach(
	journey: ActiveGuideRouteNetworkJourney,
): Promise<void> {
	const node = resolveNodeById(journey.actorNodeId)
	const routeNode = resolveNodeById(journey.plan.entry.routeNodeId)
	const routeObject = nodeObjectMap.get(journey.plan.entry.routeNodeId) ?? null
	if (!node || !routeNode) {
		finishGuideRouteNetworkJourney(journey, 'failed')
		return
	}
	const providerNodeId = resolveGuideRoutePrimaryProviderNodeId(
		routeNode.components?.[GUIDE_ROUTE_COMPONENT_TYPE]?.props as any,
	)
	const evaluation = evaluateGuideRoute({
		routeNode,
		providerObject: providerNodeId ? nodeObjectMap.get(providerNodeId) ?? null : null,
		routeObject,
	})
	if (evaluation.status !== 'ready') {
		finishGuideRouteNetworkJourney(journey, 'failed')
		return
	}
	const object = nodeObjectMap.get(node.id) ?? null
	if (!object) {
		finishGuideRouteNetworkJourney(journey, 'failed')
		return
	}
	const start = object.getWorldPosition(new THREE.Vector3())
	start.y -= resolveGuideRouteNetworkGroundOffset(node.id, node, object)
	const end = new THREE.Vector3(
		journey.plan.entry.position.x,
		journey.plan.entry.position.y,
		journey.plan.entry.position.z,
	)
	const totalLength = start.distanceTo(end)
	if (totalLength <= 0.01) {
		journey.stepIndex = 0
		executeGuideRouteNetworkStep(journey)
		return
	}
	const destinationStopId = '__network_approach__'
	const syntheticRoute = {
		...evaluation,
		loop: false,
		points: [start.clone(), end.clone()],
		normals: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)],
		cumulativeLengths: [0, totalLength],
		totalLength,
		stops: [],
	}
	const travelWindow = {
		destinationStopId,
		direction: 1 as const,
		startDistance: 0,
		endDistance: totalLength,
		route: syntheticRoute,
		network: null,
	}
	const pending = { journey, nodeId: node.id, nextStepIndex: 0 }
	activeNaturalGuideRouteNetworkStep = pending
	await startAutoTourForActor(node.id, {
		routeNodeId: journey.plan.entry.routeNodeId,
		destinationStopId,
		travelWindow,
	}, 'continue')
	if (
		activeNaturalGuideRouteNetworkStep === pending
		&& !activeCharacterAutoTourNodeIds.has(node.id)
	) {
		activeNaturalGuideRouteNetworkStep = null
		finishGuideRouteNetworkJourney(journey, 'failed')
	}
}

function executeGuideRouteNetworkStep(journey: ActiveGuideRouteNetworkJourney): void {
	if (activeGuideRouteNetworkJourney !== journey) {
		return
	}
	const step = journey.plan.steps[journey.stepIndex]
	if (!step) {
		finishGuideRouteNetworkJourney(
			journey,
			journey.plan.outcome === 'reached-nearest-stop' ? 'fallback' : 'arrived',
		)
		return
	}
	while (
		journey.nextHandoffIndex < journey.handoffs.length
		&& journey.handoffs[journey.nextHandoffIndex]!.stepIndex === journey.stepIndex
	) {
		const handoff = journey.handoffs[journey.nextHandoffIndex]!
		if (!applyGuideRouteControllerHandoff(journey, handoff)) {
			finishGuideRouteNetworkJourney(journey, 'failed')
			return
		}
		journey.nextHandoffIndex += 1
	}
	if (step.kind === 'teleport-link') {
		const destination = resolveGuideRouteNetworkStopPosition(step.to)
		const proxy = guideRoutePreviewProxies.get(journey.actorNodeId)
		const object = proxy?.object ?? nodeObjectMap.get(journey.actorNodeId)
		if (!destination || !object) {
			finishGuideRouteNetworkJourney(journey, 'failed')
			return
		}
		const teleportState = nonPhysicsCharacterStates.get(journey.actorNodeId)
		const rootDestination = destination.clone()
		const previousPosition = object.getWorldPosition(new THREE.Vector3())
		const forwardAfterTeleport = resolveGuideRouteNetworkForwardAfterTeleport(
			journey,
			rootDestination,
		) ?? (() => {
			const displacement = rootDestination.clone().sub(previousPosition)
			displacement.y = 0
			return displacement.lengthSq() > 1e-8 ? displacement.normalize() : null
		})()
		const quaternion = forwardAfterTeleport
			? resolveGuideRouteNetworkTravelQuaternion(journey, forwardAfterTeleport)
			: object.getWorldQuaternion(new THREE.Quaternion())
		syncGuideRouteNetworkActorPose(journey.actorNodeId, rootDestination, quaternion)
		if (camera) {
			// Teleport is an intentional discontinuity. Move the follow rig to
			// the destination in this same frame; interpolating from the old
			// position would leave the camera behind and glide it across the map.
			updateGuideRouteProxyFollowCamera(0, camera, true)
		}
		if (teleportState) {
			teleportState.velocity.set(0, 0, 0)
			teleportState.moveDirection.set(0, 0, 0)
			teleportState.grounded = true
			teleportState.lastGroundProbePointY = destination.y
			const forwardAxis = resolveMoveToSubjectForwardAxis(journey.actorNodeId, resolveMoveToSubjectBinding(journey.actorNodeId)?.bindingKind ?? null)
			const forward = resolveMoveToWorldForwardFromQuaternion(quaternion, forwardAxis, new THREE.Vector3())
			if (forward.x * forward.x + forward.z * forward.z > 1e-8) {
				teleportState.yaw = Math.atan2(forward.x, forward.z)
			}
		}
		guideNetworkDebugActorMarker?.position.copy(rootDestination)
		// A teleport is a discontinuity, not locomotion. Drop pre-teleport
		// camera/motion history and snap the follow rig to the new pose in this
		// frame; letting the normal smoothing chase across the jump causes a
		// violent camera swing.
		resetMoveToCharacterMotionTelemetry(journey.actorNodeId, object)
		resetCharacterFollowCameraState()
		if (camera && characterCameraMode.value === 'follow') {
			updateCharacterFollowCamera(0, camera, true)
		}
		journey.stepIndex += 1
		queueMicrotask(() => executeGuideRouteNetworkStep(journey))
		return
	}
	if (step.kind === 'physical-link') {
		const destination = resolveGuideRouteNetworkStopPosition(step.to)
		if (!destination) {
			finishGuideRouteNetworkJourney(journey, 'failed')
			return
		}
		moveGuideRouteNetworkActorStraight(journey, destination, () => {
			if (activeGuideRouteNetworkJourney !== journey) {
				return
			}
			journey.stepIndex += 1
			executeGuideRouteNetworkStep(journey)
		})
		return
	}

	let endStepIndex = journey.stepIndex
	let endDistanceM = step.endDistanceM
	while (endStepIndex + 1 < journey.plan.steps.length) {
		const next = journey.plan.steps[endStepIndex + 1]
		if (
			next?.kind !== 'route'
			|| next.routeNodeId !== step.routeNodeId
			|| next.direction !== step.direction
			|| next.viaBranch !== step.viaBranch
			|| Math.abs(next.startDistanceM - endDistanceM) > 1e-4
		) {
			break
		}
		endStepIndex += 1
		endDistanceM = next.endDistanceM
	}
	const points = buildGuideRouteNetworkRoutePoints(
		step.routeNodeId,
		step.startDistanceM,
		endDistanceM,
		step.direction,
	)
	if (!points) {
		finishGuideRouteNetworkJourney(journey, 'failed')
		return
	}
	moveGuideRouteNetworkActorAlongRoute(journey, points, () => {
		if (activeGuideRouteNetworkJourney !== journey) {
			return
		}
		journey.stepIndex = endStepIndex + 1
		executeGuideRouteNetworkStep(journey)
	})
}

function beginGuideRouteNetworkJourney(
	plan: GuideRouteNetworkJourneyPlan,
	actorNodeId: string,
	traveler: GuideRouteControllerKind,
	handoffs: GuideRouteControllerHandoff[],
): void {
	for (const step of plan.steps) {
		if (step.kind === 'route') {
			const points = buildGuideRouteNetworkRoutePoints(
				step.routeNodeId,
				step.startDistanceM,
				step.endDistanceM,
				step.direction,
			)
			if (!points) {
				appendWarningMessage('导览计划不完整：路线段无法生成，未开始移动。')
				return
			}
		} else if (
			!resolveGuideRouteNetworkStopPosition(step.from)
			|| !resolveGuideRouteNetworkStopPosition(step.to)
		) {
			appendWarningMessage('导览计划不完整：连接端点不存在，未开始移动。')
			return
		}
	}
	const notice = beginAutoTourNotice('primary', { replaceCurrent: true })
	const journey: ActiveGuideRouteNetworkJourney = {
		plan,
		actorNodeId,
		traveler,
		stepIndex: 0,
		handoffs,
		nextHandoffIndex: 0,
		controllerProxy: guideRoutePreviewProxies.has(actorNodeId),
		cancelStraightMovement: null,
		noticeSessionId: notice.sessionId,
	}
	if (vehicleDriveState.active) {
		// Manual vehicle driving runs its own render-loop transform integrator.
		// Even with zero throttle it writes its cached yaw back over a kinematic
		// Guide Route pose between route ticks. Guide travel is mutually
		// exclusive with manual driving, so exit that mode before suspending the
		// physics writeback below.
		handleHideVehicleCockpitEvent()
		stopVehicleDriveMode({ resolution: { type: 'continue' } })
	}
	activeGuideRouteNetworkJourney = journey
	resetVehicleDriveInputs()
	beginGuideRouteNetworkVehicleKinematicState(journey)
	guideRouteArrivedCameraHold = false
	guideRouteArrivedCharacterCameraNodeId = null
	resetCameraPoseTransitionState(characterGuideArrivalCameraHandoff)
	const debugStart = nodeObjectMap.get(actorNodeId)?.getWorldPosition(new THREE.Vector3())
	if (debugStart) {
		showGuideRouteNetworkDebugPath(plan, debugStart)
	}
	if (traveler === 'character') {
		characterPlayerControlNodeIdOverride.value = actorNodeId
		characterDesiredInputYaw = null
		characterKeyState.run = false
		resetCharacterControlInputs()
	}
	if (!plan.entry.approachRequired) {
		executeGuideRouteNetworkStep(journey)
		return
	}
	moveGuideRouteNetworkActorStraight(
		journey,
		new THREE.Vector3(plan.entry.position.x, plan.entry.position.y, plan.entry.position.z),
		() => executeGuideRouteNetworkStep(journey),
	)
}

async function activateActiveGuideRouteJourneySpan(spanIndex: number): Promise<void> {
	const journey = activeGuideRouteJourney
	const span = journey?.plan.controlSpans[spanIndex]
	if (!journey || !span) {
		activeGuideRouteJourney = null
		appendWarningMessage('Guide Route 导览换乘段不可用。')
		return
	}
	if (vehicleDrivePromptBusy.value) {
		if (guideRouteJourneyActivationRetryCount >= 120) {
			activeGuideRouteJourney = null
			guideRouteJourneyActivationRetryCount = 0
			appendWarningMessage('等待控制节点切换超时，导览未能继续。')
			return
		}
		guideRouteJourneyActivationRetryCount += 1
		scheduleActiveGuideRouteJourneySpan(journey, spanIndex)
		return
	}
	guideRouteJourneyActivationRetryCount = 0
	const travelWindow = buildGuideRouteJourneySpanWindow(journey.plan, spanIndex)
	if (!travelWindow) {
		activeGuideRouteJourney = null
		appendWarningMessage('Guide Route 导览换乘段无法生成。')
		return
	}
	journey.spanIndex = spanIndex
	journey.monitorNodeId = span.actorKind === 'character' ? span.actorNodeId : null
	journey.monitorAnchorM = 0
	journey.monitorStalledSeconds = 0
	if (span.actorKind === 'vehicle') {
		characterPlayerControlNodeIdOverride.value = null
		resetCharacterControlInputs()
	}
	pendingVehicleDriveEvent.value = buildGuideAutoTourDriveEvent(span.actorNodeId)
	guideWaypointMenuContextRevision.value += 1
	await startAutoTourForActor(span.actorNodeId, {
		routeNodeId: journey.plan.targetRouteNodeId,
		destinationStopId: travelWindow.destinationStopId,
		travelWindow,
	}, 'continue')
}

function scheduleActiveGuideRouteJourneySpan(
	journey: ActiveGuideRouteJourney,
	spanIndex: number,
): void {
	if (guideRouteJourneyActivationTimer !== null) {
		window.clearTimeout(guideRouteJourneyActivationTimer)
	}
	guideRouteJourneyActivationTimer = window.setTimeout(() => {
		guideRouteJourneyActivationTimer = null
		if (activeGuideRouteJourney !== journey) {
			return
		}
		void activateActiveGuideRouteJourneySpan(spanIndex)
	}, 50)
}

function handleActiveGuideRouteJourneyTerminal(nodeId: string, reason: string): boolean {
	const journey = activeGuideRouteJourney
	const span = journey?.plan.controlSpans[journey.spanIndex]
	if (
		!journey
		|| reason !== 'guide-route-complete'
		|| !span
		|| span.actorNodeId !== nodeId
	) {
		return false
	}
	const nextSpanIndex = journey.spanIndex + 1
	if (nextSpanIndex >= journey.plan.controlSpans.length) {
		return false
	}
	guideRouteJourneyActivationRetryCount = 0
	scheduleActiveGuideRouteJourneySpan(journey, nextSpanIndex)
	return true
}

const GUIDE_ROUTE_RECOVERY_MAX_ATTEMPTS = 4

function failActiveGuideRouteJourneyRecovery(
	journey: ActiveGuideRouteJourney,
	message: string,
): void {
	if (activeGuideRouteJourney !== journey) {
		return
	}
	const span = journey.plan.controlSpans[journey.spanIndex]
	activeGuideRouteJourney = null
	if (span?.actorKind === 'character') {
		takeOverCharacterAutoTourForManualInput(span.actorNodeId, { resetInput: true })
	}
	appendWarningMessage(message)
}

function recoverActiveGuideRouteJourney(journey: ActiveGuideRouteJourney): void {
	if (activeGuideRouteJourney !== journey) {
		return
	}
	const candidates = buildGuideRouteRecoveryCandidates(journey.plan)
		.slice(0, GUIDE_ROUTE_RECOVERY_MAX_ATTEMPTS)
	const candidate = candidates[journey.recoveryAttempts]
	const finalSpanIndex = journey.plan.controlSpans.length - 1
	const finalSpan = journey.plan.controlSpans[finalSpanIndex]
	if (!candidate || !finalSpan || finalSpan.actorKind !== 'character') {
		failActiveGuideRouteJourneyRecovery(
			journey,
			'没有可用的步行导航路线，已恢复手动控制。',
		)
		return
	}
	journey.recoveryAttempts += 1
	journey.spanIndex = finalSpanIndex
	journey.monitorNodeId = finalSpan.actorNodeId
	journey.monitorAnchorM = 0
	journey.monitorStalledSeconds = 0
	if (guideRouteJourneyActivationTimer !== null) {
		window.clearTimeout(guideRouteJourneyActivationTimer)
		guideRouteJourneyActivationTimer = null
	}
	guideWaypointMenuContextRevision.value += 1
	pendingVehicleDriveEvent.value = buildGuideAutoTourDriveEvent(finalSpan.actorNodeId)
	void startAutoTourForActor(finalSpan.actorNodeId, {
		routeNodeId: journey.plan.targetRouteNodeId,
		destinationStopId: candidate.travelWindow.destinationStopId,
		travelWindow: candidate.travelWindow,
	}, 'continue')
	if (
		activeGuideRouteJourney === journey
		&& !activeCharacterAutoTourNodeIds.has(finalSpan.actorNodeId)
	) {
		failActiveGuideRouteJourneyRecovery(
			journey,
			'无法启动恢复后的步行导航，已恢复手动控制。',
		)
	}
}

function updateActiveGuideRouteJourneyRecovery(delta: number): void {
	const journey = activeGuideRouteJourney
	const span = journey?.plan.controlSpans[journey.spanIndex]
	// Stop-network phases are already fixed and explicitly composed. The
	// legacy recovery monitor can replace them with a different route and take
	// manual control, so it must not interfere with network journeys.
	if (journey && activeGuideRouteNetworkJourney) {
		return
	}
	if (
		!journey
		|| !span
		|| span.actorKind !== 'character'
		|| journey.monitorNodeId !== span.actorNodeId
		|| autoTourPaused.value
	) {
		if (journey) {
			journey.monitorStalledSeconds = 0
		}
		return
	}
	const progress = characterAutoTourRuntime.getTargetProgress(span.actorNodeId)
	if (!progress) {
		journey.monitorStalledSeconds = 0
		return
	}
	const next = advanceGuideRouteRecoveryMonitor({
		anchorM: journey.monitorAnchorM,
		stalledSeconds: journey.monitorStalledSeconds,
	}, progress, delta)
	journey.monitorAnchorM = next.state.anchorM
	journey.monitorStalledSeconds = next.state.stalledSeconds
	if (next.triggered) {
		recoverActiveGuideRouteJourney(journey)
	}
}
void updateActiveGuideRouteJourneyRecovery

function handleActiveGuideRouteJourneyStop(
	nodeId: string,
	stop: { definition: { id: string } },
	context: { isTourTarget: boolean },
): boolean {
	const journey = activeGuideRouteJourney
	if (!journey || !context.isTourTarget) {
		return false
	}
	const span = journey.plan.controlSpans[journey.spanIndex]
	if (!span || span.actorNodeId !== nodeId) {
		return false
	}
	const networkJourney = activeGuideRouteNetworkJourney
	if (
		networkJourney
		&& networkJourney.routeJourney === journey
		&& context.isTourTarget
		&& stop.definition.id === journey.plan.targetStopId
		&& journey.spanIndex === journey.plan.controlSpans.length - 1
	) {
		activeGuideRouteJourney = null
		networkJourney.routeJourney = null
		networkJourney.stepIndex += 1
		queueMicrotask(() => executeGuideRouteNetworkStep(networkJourney))
		return true
	}
	if (stop.definition.id === journey.plan.targetStopId && journey.spanIndex === journey.plan.controlSpans.length - 1) {
		activeGuideRouteJourney = null
		return false
	}
	if (!stop.definition.id.startsWith(GUIDE_ROUTE_HANDOFF_STOP_PREFIX)) {
		return false
	}
	const nextSpanIndex = journey.spanIndex + 1
	queueMicrotask(() => {
		if (activeGuideRouteJourney === journey) {
			void activateActiveGuideRouteJourneySpan(nextSpanIndex)
		}
	})
	return true
}

function guideWaypointTravelModeLabel(item: GuideWaypointMenuItem): string {
	void resolveGuideWaypointActorForDestination
	const stop = item.navigationStop
	if (!stop) {
		return '附近没有可用停靠点'
	}
	const currentActorId = guideWaypointMenuActorNodeId.value
	const currentProxy = currentActorId ? guideRoutePreviewProxies.get(currentActorId) ?? null : null
	const currentKind = currentProxy?.kind
		?? resolveSceneActorKind(resolveNodeById(currentActorId ?? ''))
	const requiredKind = stop.travelMode === 'both' ? currentKind : stop.travelMode
	if (!requiredKind) {
		return '没有可用的当前主控'
	}
	if (currentKind === requiredKind) {
		return requiredKind === 'vehicle' ? '驾驶车辆前往目标停靠点' : '步行前往目标停靠点'
	}
	return requiredKind === 'vehicle'
		? '将创建车辆代理并驾车前往目标停靠点'
		: '将创建角色代理并步行前往目标停靠点'
}

function resolveAutoTourGuideRouteWorldWaypoints(routeNodeId: string): {
	points: THREE.Vector3[]
	dock: boolean[]
	loop: boolean
} | null {
	const routeNode = resolveNodeById(routeNodeId)
	if (!routeNode) {
		return null
	}
	const props = clampGuideRouteComponentProps(
		(routeNode.components?.[GUIDE_ROUTE_COMPONENT_TYPE]?.props ?? null) as
			| Partial<GuideRouteComponentProps>
			| null,
	)
	const providerNodeId = resolveGuideRoutePrimaryProviderNodeId(props)
	const providerObject = providerNodeId
		? nodeObjectMap.get(providerNodeId) ?? null
		: null
	const routeObject = nodeObjectMap.get(routeNode.id) ?? null
	const evaluation = evaluateGuideRoute({ routeNode, providerObject, routeObject })
	if (evaluation.status !== 'ready') {
		return null
	}
	const dock = evaluation.points.map(() => false)
	for (const stop of evaluation.stops) {
		let nearestIndex = 0
		let nearestDistance = Number.POSITIVE_INFINITY
		for (let index = 0; index < evaluation.cumulativeLengths.length; index += 1) {
			const delta = Math.abs((evaluation.cumulativeLengths[index] ?? 0) - stop.routeDistance)
			if (delta < nearestDistance) {
				nearestDistance = delta
				nearestIndex = index
			}
		}
		dock[nearestIndex] = true
	}
	return { points: evaluation.points, dock, loop: evaluation.loop }
}

function resolveAutoTourCameraRouteData(nodeId: string): AutoTourCameraRouteData | null {
	const node = resolveNodeById(nodeId)
	const autoTour = resolveAutoTourComponent(node)
	const routeNodeId = guideWaypointRouteOverrideByNodeId.get(nodeId)
		?? autoTour?.props?.routeNodeId
	if (!routeNodeId) {
		return null
	}
	const routeData = resolveAutoTourGuideRouteWorldWaypoints(routeNodeId)
	if (!routeData) {
		return null
	}
	const polylineData3d = buildPolylineMetricData(routeData.points, {
		closed: routeData.loop,
		mode: '3d',
	})
	if (!polylineData3d) {
		return null
	}
	const waypointArcLengths3d = buildPolylineVertexArcLengths(routeData.points, polylineData3d)
	return {
		routeNodeId,
		points: routeData.points,
		dock: routeData.dock,
		polylineData3d,
		waypointArcLengths3d,
	}
}

const controlledNodeMotionRuntime = createControlledNodeMotionRuntime()

const autoTourRuntime = createAutoTourRuntime({
	iterNodes: () => previewNodeMap.values(),
	resolveNodeById,
	nodeObjectMap,
	resolveObjectBounds: (object) => setBoundingBoxFromObject(object, new THREE.Box3()),
	isManualDriveActive: () => vehicleDriveState.active,
	onTerminalStop: (nodeId, reason) => {
		if (handleActiveGuideRouteJourneyTerminal(nodeId, reason)) {
			return
		}
		completeAutoTourNotice('primary')
		const pendingEvent = pendingVehicleDriveEvent.value
		const shouldResumeManualDrive = guideWaypointRouteOverrideByNodeId.has(nodeId)
			|| (
				(pendingEvent?.targetNodeId ?? pendingEvent?.nodeId ?? null) === nodeId
				&& !vehicleDriveState.active
			)
		guideWaypointRouteOverrideByNodeId.delete(nodeId)
		activeAutoTourNodeIds.delete(nodeId)
		if (autoTourFollowNodeId.value === nodeId) {
			autoTourFollowNodeId.value = null
			resetAutoTourCameraFollowState()
			followCameraControlActive = false
			followCameraControlDirty = false
			setCameraViewState('level', null)
		}
		autoTourPaused.value = false
		applyAutoTourCameraInputPolicy()
		if (shouldResumeManualDrive) {
			void completeVehicleAutoTourTargetTakeover(nodeId)
		}
	},
	onGuideStop: (nodeId, stop, context) => {
		if (handleActiveGuideRouteJourneyStop(nodeId, stop, context)) {
			return
		}
		if (context.isTourTarget && activeAutoTourNodeIds.has(nodeId) && !vehicleDriveState.active) {
			completeAutoTourNotice('primary')
			void completeVehicleAutoTourTargetTakeover(nodeId)
		}
	},
	onNodeObjectTransformUpdated: (_nodeId, object) => {
		syncInstancedTransform(object)
	},
	onAutoSurfaceStart: (nodeId) => {
		vehicleMotionAuthority.beginAutoSurface(
			nodeId,
			rigidbodyInstances.get(nodeId) ?? null,
		)
		const bodyId = physicsBridgeBodyIdByNodeId.get(nodeId)
		if (physicsBridge && typeof bodyId === 'number') {
			void physicsBridge.setBodyCollisionEnabled({ bodyId, enabled: false })
		}
	},
	onAutoSurfaceEnd: (nodeId) => {
		vehicleMotionAuthority.endAutoSurface(nodeId)
		const bodyId = physicsBridgeBodyIdByNodeId.get(nodeId)
		if (physicsBridge && typeof bodyId === 'number') {
			void physicsBridge.setBodyCollisionEnabled({ bodyId, enabled: true })
		}
	},
})

const waterRuntime = createWaterRuntime()

function resolveLodComponent(
	node: SceneNode | null | undefined,
): SceneNodeComponentState<LodComponentProps> | null {
	const component = node?.components?.[LOD_COMPONENT_TYPE] as
		SceneNodeComponentState<LodComponentProps> | undefined
	if (!component || !component.enabled) {
		return null
	}
	return component
}

function resolveDesiredLodTarget(node: SceneNode, object: THREE.Object3D): InstancedLodTarget | null {
	resolveInstancedProxyWorldCenter(object, instancedCullingWorldPosition)
	return resolveEditorInstancedLodTarget({
		node,
		object,
		worldPosition: instancedCullingWorldPosition,
		cameraPosition: camera?.position ?? null,
	})
}

function resolveModelFaceCameraAxis(axis: LodFaceCameraForwardAxis): THREE.Vector3 {
	if (axis === LOD_FACE_CAMERA_FORWARD_AXIS_X) {
		return instancedFacingAxisXHelper
	}
	if (axis === LOD_FACE_CAMERA_FORWARD_AXIS_Y) {
		return instancedFacingAxisYHelper
	}
	return instancedFacingAxisZHelper
}

function applyModelFaceCameraMatrix(matrix: THREE.Matrix4, forwardAxis: LodFaceCameraForwardAxis): void {
	if (!camera) {
		return
	}
	matrix.decompose(instancedPositionHelper, instancedQuaternionHelper, instancedScaleHelper)
	instancedFacingDirectionHelper.copy(camera.position).sub(instancedPositionHelper)
	if (forwardAxis !== LOD_FACE_CAMERA_FORWARD_AXIS_Y) {
		instancedFacingDirectionHelper.y = 0
	}
	if (instancedFacingDirectionHelper.lengthSq() <= 1e-6) {
		return
	}
	instancedFacingDirectionHelper.normalize()
	instancedFacingQuaternionHelper.setFromUnitVectors(
		resolveModelFaceCameraAxis(forwardAxis),
		instancedFacingDirectionHelper,
	)
	matrix.compose(instancedPositionHelper, instancedFacingQuaternionHelper, instancedScaleHelper)
}

const pendingLodModelLoads = new Map<string, Promise<void>>()
const pendingLodBillboardLoads = new Map<string, Promise<void>>()

async function ensureModelObjectCached(assetId: string, sampleNode: SceneNode | null): Promise<void> {
	if (!assetId) {
		return
	}
	if (getCachedModelObject(assetId)) {
		ensureInstancedMeshesRegistered(assetId)
		scenePreviewPerf.markInstancedCullingDirty()
		return
	}
	if (pendingLodModelLoads.has(assetId)) {
		await pendingLodModelLoads.get(assetId)
		scenePreviewPerf.markInstancedCullingDirty()
		return
	}

	const task = (async () => {
		if (!editorResourceCache) {
			return
		}
		await ensureModelInstanceGroup(assetId, sampleNode, editorResourceCache)
		ensureInstancedMeshesRegistered(assetId)
		scenePreviewPerf.markInstancedCullingDirty()
	})()
		.catch((error) => {
			console.warn('[ScenePreview] Failed to preload LOD model asset', assetId, error)
		})
		.finally(() => {
			pendingLodModelLoads.delete(assetId)
		})

	pendingLodModelLoads.set(assetId, task)
	await task
}

async function ensureBillboardObjectCached(assetId: string): Promise<void> {
	if (!assetId) {
		return
	}
	if (pendingLodBillboardLoads.has(assetId)) {
		await pendingLodBillboardLoads.get(assetId)
		scenePreviewPerf.markInstancedCullingDirty()
		return
	}

	const task = (async () => {
		if (!editorResourceCache) {
			return
		}
		await ensureBillboardInstanceGroup(assetId, editorResourceCache)
		ensureBillboardInstancedMeshesRegistered(assetId)
		scenePreviewPerf.markInstancedCullingDirty()
	})()
		.catch((error) => {
			console.warn('[ScenePreview] Failed to preload LOD billboard asset', assetId, error)
		})
		.finally(() => {
			pendingLodBillboardLoads.delete(assetId)
		})

	pendingLodBillboardLoads.set(assetId, task)
	await task
}

function buildBillboardLayoutBoundingBox(target: InstancedLodTarget): THREE.Box3 {
	const aspectRatio = target.assetId ? (getBillboardAspectRatio(target.assetId) ?? 1) : 1
	const baseGroup = target.sourceModelAssetId ? getCachedModelObject(target.sourceModelAssetId) : null
	const size = baseGroup?.boundingBox.getSize(new THREE.Vector3()) ?? new THREE.Vector3(1, 1, 1)
	const height = Number.isFinite(size.y) && size.y > 0 ? size.y : Math.max(baseGroup?.radius ?? 0.5, 0.5) * 2
	const width = height * aspectRatio
	return new THREE.Box3(
		new THREE.Vector3(-width * 0.5, 0, -0.01),
		new THREE.Vector3(width * 0.5, height, 0.01),
	)
}

function applyInstancedLodSwitch(nodeId: string, object: THREE.Object3D, target: InstancedLodTarget): void {
	if (!target.assetId) {
		return
	}
	const node = resolveNodeById(nodeId)
	if (!canNodeUseRuntimeModelInstancing(node)) {
		releaseBillboardInstance(nodeId)
		releaseModelInstance(nodeId)
		object.userData.__harmonyCulled = false
		return
	}
	if (target.kind === 'model') {
		const cached = getCachedModelObject(target.assetId)
		if (!cached) {
			void ensureModelObjectCached(target.assetId, node)
			return
		}

		const rawLayout = (node as unknown as { instanceLayout?: unknown } | null)?.instanceLayout
		const layout = rawLayout ? clampSceneNodeInstanceLayout(rawLayout) : { mode: 'single' as const, templateAssetId: null }
		const desiredCount = getInstanceLayoutCount(layout)
		const erased = (() => {
		if (layout.mode !== 'grid') {
			return null
		}
		const erasedIndices = (layout as unknown as { erasedIndices?: unknown }).erasedIndices
		if (!Array.isArray(erasedIndices) || erasedIndices.length === 0) {
			return null
		}
		const result = new Set<number>()
		erasedIndices.forEach((value) => {
			if (typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value)) {
				result.add(value)
			}
		})
		return result.size > 0 ? result : null
		})()

		releaseBillboardInstance(nodeId)
		releaseModelInstance(nodeId)
		const baseBinding = allocateModelInstance(target.assetId, nodeId)
		if (!baseBinding) {
			return
		}
		for (let i = 1; i < desiredCount; i += 1) {
			if (erased?.has(i)) {
				continue
			}
			const bindingId = getInstanceLayoutBindingId(nodeId, i)
			const binding = allocateModelInstanceBinding(target.assetId, bindingId, nodeId)
			if (!binding) {
				releaseModelInstance(nodeId)
				return
			}
		}
		clearInstancedMatrixCacheForNode(nodeId)
		const layoutBounds = computeInstanceLayoutLocalBoundingBox(layout, cached.boundingBox) ?? cached.boundingBox
		const sphere = new THREE.Sphere()
		layoutBounds.getBoundingSphere(sphere)

		object.userData = {
			...(object.userData ?? {}),
			instancedAssetId: target.assetId,
			instancedRenderKind: 'model',
			__harmonyLodFaceCamera: target.faceCamera === true,
			__harmonyLodForwardAxis: target.forwardAxis,
			instancedBounds: serializeBoundingBox(layoutBounds),
		}
		object.userData.__harmonyInstancedRadius = sphere.radius
		object.userData.__harmonyCulled = false
		syncInstancedTransform(object)
		return
	}

	if (!target.sourceModelAssetId || !getCachedModelObject(target.sourceModelAssetId)) {
		if (target.sourceModelAssetId) {
			void ensureModelObjectCached(target.sourceModelAssetId, node)
		}
		void ensureBillboardObjectCached(target.assetId)
		return
	}

	const rawLayout = (node as unknown as { instanceLayout?: unknown } | null)?.instanceLayout
	const layout = rawLayout ? clampSceneNodeInstanceLayout(rawLayout) : { mode: 'single' as const, templateAssetId: null }
	const desiredCount = getInstanceLayoutCount(layout)
	const erased = (() => {
		if (layout.mode !== 'grid') {
			return null
		}
		const erasedIndices = (layout as unknown as { erasedIndices?: unknown }).erasedIndices
		if (!Array.isArray(erasedIndices) || erasedIndices.length === 0) {
			return null
		}
		const result = new Set<number>()
		erasedIndices.forEach((value) => {
			if (typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value)) {
				result.add(value)
			}
		})
		return result.size > 0 ? result : null
	})()

	releaseModelInstance(nodeId)
	releaseBillboardInstance(nodeId)
	const baseBinding = allocateBillboardInstance(target.assetId, nodeId)
	if (!baseBinding) {
		void ensureBillboardObjectCached(target.assetId)
		return
	}
	for (let i = 1; i < desiredCount; i += 1) {
		if (erased?.has(i)) {
			continue
		}
		const bindingId = getInstanceLayoutBindingId(nodeId, i)
		const binding = allocateBillboardInstanceBinding(target.assetId, bindingId, nodeId)
		if (!binding) {
			releaseModelInstance(nodeId)
			releaseBillboardInstance(nodeId)
			return
		}
	}
	clearInstancedMatrixCacheForNode(nodeId)
	const layoutBounds = computeInstanceLayoutLocalBoundingBox(layout, buildBillboardLayoutBoundingBox(target)) ?? buildBillboardLayoutBoundingBox(target)
	const sphere = new THREE.Sphere()
	layoutBounds.getBoundingSphere(sphere)

	object.userData = {
		...(object.userData ?? {}),
		instancedAssetId: target.assetId,
		instancedRenderKind: 'billboard',
		__harmonyLodFaceCamera: target.faceCamera === true,
		__harmonyLodForwardAxis: target.forwardAxis,
		__harmonyBillboardSourceAssetId: target.sourceModelAssetId,
		instancedBounds: serializeBoundingBox(layoutBounds),
	}
	object.userData.__harmonyInstancedRadius = sphere.radius
	object.userData.__harmonyCulled = false
	syncInstancedTransform(object)
}

function resolveInstancedProxyRadius(object: THREE.Object3D): number {
	const cached = object.userData?.__harmonyInstancedRadius as number | undefined
	if (Number.isFinite(cached) && (cached as number) > 0) {
		return cached as number
	}
	const bounds = object.userData?.instancedBounds as { min?: [number, number, number]; max?: [number, number, number] } | undefined
	if (bounds?.min && bounds?.max) {
		instancedCullingBox.min.set(bounds.min[0] ?? 0, bounds.min[1] ?? 0, bounds.min[2] ?? 0)
		instancedCullingBox.max.set(bounds.max[0] ?? 0, bounds.max[1] ?? 0, bounds.max[2] ?? 0)
		if (!instancedCullingBox.isEmpty()) {
			instancedCullingBox.getBoundingSphere(instancedCullingSphere)
			const radius = instancedCullingSphere.radius
			if (Number.isFinite(radius) && radius > 0) {
				object.userData.__harmonyInstancedRadius = radius
				return radius
			}
		}
	}
	setBoundingBoxFromObject(object, instancedCullingBox)
	instancedCullingBox.getBoundingSphere(instancedCullingSphere)
	const radius = instancedCullingSphere.radius
	object.userData.__harmonyInstancedRadius = radius
	return radius
}

function resolveInstancedProxyWorldCenter(object: THREE.Object3D, target: THREE.Vector3): THREE.Vector3 {
	const bounds = object.userData?.instancedBounds as { min?: [number, number, number]; max?: [number, number, number] } | undefined
	if (bounds?.min && bounds?.max) {
		instancedCullingBox.min.set(bounds.min[0] ?? 0, bounds.min[1] ?? 0, bounds.min[2] ?? 0)
		instancedCullingBox.max.set(bounds.max[0] ?? 0, bounds.max[1] ?? 0, bounds.max[2] ?? 0)
		instancedCullingBox.getCenter(target)
		return target.applyMatrix4(object.matrixWorld)
	}
	object.getWorldPosition(target)
	return target
}

function ensureInstancedCullingVisualizationResources(required: number): void {
	if (!scene) {
		return
	}
	if (!instancedCullingVisualizationGroup) {
		instancedCullingVisualizationGroup = new THREE.Group()
		instancedCullingVisualizationGroup.name = 'InstancedCullingVisualization'
		instancedCullingVisualizationGroup.renderOrder = 999
		scene.add(instancedCullingVisualizationGroup)
	}
	if (!instancedCullingVisualizationGeometry) {
		instancedCullingVisualizationGeometry = new THREE.BoxGeometry(1, 1, 1)
	}
	if (!instancedCullingVisualizationMaterial) {
		instancedCullingVisualizationMaterial = new THREE.MeshBasicMaterial({
			wireframe: true,
			transparent: true,
			opacity: 0.9,
			depthTest: false,
			depthWrite: false,
			vertexColors: true,
		})
	}

	const nextCapacity = Math.max(1, required)
	if (instancedCullingVisualizationMesh && instancedCullingVisualizationCapacity >= nextCapacity) {
		return
	}

	if (instancedCullingVisualizationMesh) {
		instancedCullingVisualizationGroup.remove(instancedCullingVisualizationMesh)
		instancedCullingVisualizationMesh.dispose()
		instancedCullingVisualizationMesh = null
	}

	instancedCullingVisualizationCapacity = nextCapacity
	instancedCullingVisualizationMesh = new THREE.InstancedMesh(
		instancedCullingVisualizationGeometry,
		instancedCullingVisualizationMaterial,
		instancedCullingVisualizationCapacity,
	)
	instancedCullingVisualizationMesh.name = 'InstancedCullingBoxes'
	instancedCullingVisualizationMesh.frustumCulled = false
	instancedCullingVisualizationMesh.count = 0
	instancedCullingVisualizationMesh.renderOrder = 999
	instancedCullingVisualizationGroup.add(instancedCullingVisualizationMesh)
}

function disposeInstancedCullingVisualization(): void {
	if (instancedCullingVisualizationMesh) {
		instancedCullingVisualizationMesh.parent?.remove(instancedCullingVisualizationMesh)
		instancedCullingVisualizationMesh.dispose()
		instancedCullingVisualizationMesh = null
	}
	instancedCullingVisualizationCapacity = 0
	if (instancedCullingVisualizationGroup) {
		instancedCullingVisualizationGroup.parent?.remove(instancedCullingVisualizationGroup)
		instancedCullingVisualizationGroup.clear()
		instancedCullingVisualizationGroup = null
	}
	instancedCullingVisualizationMaterial?.dispose?.()
	instancedCullingVisualizationMaterial = null
	instancedCullingVisualizationGeometry?.dispose?.()
	instancedCullingVisualizationGeometry = null
}

function updateInstancedCullingVisualization(
	candidateIds: string[],
	candidateObjects: Map<string, THREE.Object3D>,
	visibleIds: Set<string>,
): void {
	if (!isInstancedCullingVisualizationVisible.value) {
		return
	}
	ensureInstancedCullingVisualizationResources(candidateIds.length)
	const mesh = instancedCullingVisualizationMesh
	if (!mesh) {
		return
	}
	mesh.count = candidateIds.length

	for (let i = 0; i < candidateIds.length; i += 1) {
		const nodeId = candidateIds[i]!
		const object = candidateObjects.get(nodeId)
		if (!object) {
			continue
		}
		object.updateMatrixWorld(true)
		object.matrixWorld.decompose(instancedPositionHelper, instancedQuaternionHelper, instancedCullingVisualizationScaleHelper)

		const bounds = object.userData?.instancedBounds as
			| { min?: [number, number, number]; max?: [number, number, number] }
			| undefined

		if (bounds?.min && bounds?.max) {
			instancedCullingVisualizationCenterLocalHelper
				.set(
					(bounds.min[0] ?? 0) + (bounds.max[0] ?? 0),
					(bounds.min[1] ?? 0) + (bounds.max[1] ?? 0),
					(bounds.min[2] ?? 0) + (bounds.max[2] ?? 0),
				)
				.multiplyScalar(0.5)
			instancedCullingVisualizationSizeHelper.set(
				(bounds.max[0] ?? 0) - (bounds.min[0] ?? 0),
				(bounds.max[1] ?? 0) - (bounds.min[1] ?? 0),
				(bounds.max[2] ?? 0) - (bounds.min[2] ?? 0),
			)
		} else {
			const radius = resolveInstancedProxyRadius(object)
			const size = Math.max(0, radius * 2)
			instancedCullingVisualizationCenterLocalHelper.set(0, 0, 0)
			instancedCullingVisualizationSizeHelper.set(size, size, size)
		}

		instancedCullingVisualizationCenterWorldHelper
			.copy(instancedCullingVisualizationCenterLocalHelper)
			.applyMatrix4(object.matrixWorld)

		instancedCullingVisualizationBoxScaleHelper.set(
			instancedCullingVisualizationSizeHelper.x * instancedCullingVisualizationScaleHelper.x,
			instancedCullingVisualizationSizeHelper.y * instancedCullingVisualizationScaleHelper.y,
			instancedCullingVisualizationSizeHelper.z * instancedCullingVisualizationScaleHelper.z,
		)
		instancedMatrixHelper.compose(
			instancedCullingVisualizationCenterWorldHelper,
			instancedQuaternionHelper,
			instancedCullingVisualizationBoxScaleHelper,
		)
		mesh.setMatrixAt(i, instancedMatrixHelper)
		mesh.setColorAt(
			i,
			visibleIds.has(nodeId) ? instancedCullingVisualizationVisibleColor : instancedCullingVisualizationCulledColor,
		)
	}
	mesh.instanceMatrix.needsUpdate = true
	if (mesh.instanceColor) {
		mesh.instanceColor.needsUpdate = true
	}
}

type InstancedLodRuntimeEntry = {
	nodeId: string
	object: THREE.Object3D
	node: SceneNode
	transformRevision: number
	componentProps: LodComponentProps
	sourceAssetId: string | null
	instanceLayout: unknown
	instancedBounds: InstancedLodBoundsSnapshot
	radiusHint: number | null
	lastVisible: boolean | null
	appliedTargetKey: string | null
	appliedTransformRevision: number
	snapshot: InstancedLodCullingCandidateSnapshot
}

const instancedLodRuntimeEntryCache = new Map<string, InstancedLodRuntimeEntry>()
const instancedLodRuntimeEntriesCache: InstancedLodRuntimeEntry[] = []
let instancedLodRuntimeRevision = 0
let instancedLodRuntimeEntriesCacheRevision = -1
let instancedLodLastProcessedRevision = -1
const instancedLodLastCameraProjectionMatrix = new Float32Array(16)
const instancedLodLastCameraMatrixWorldInverse = new Float32Array(16)
let instancedLodLastCameraStateValid = false
let instancedLodUpdateInFlight = false
let instancedLodUpdateQueued = false

function clearInstancedLodRuntimeEntryCacheForNode(nodeId: string): void {
	if (instancedLodRuntimeEntryCache.delete(nodeId)) {
		instancedLodRuntimeRevision += 1
	}
}

function getInstancedTransformRevision(object: THREE.Object3D): number {
	const rawRevision = Number(object.userData?.__harmonyInstancedTransformRevision ?? 0)
	return Number.isFinite(rawRevision) ? Math.max(0, Math.trunc(rawRevision)) : 0
}

function updateInstancedLodRuntimeEntryCacheForObject(object: THREE.Object3D): void {
	const nodeId = object.userData?.nodeId as string | undefined
	if (!nodeId) {
		return
	}
	if (!object.userData?.instancedAssetId) {
		if (instancedLodRuntimeEntryCache.delete(nodeId)) {
			instancedLodRuntimeRevision += 1
		}
		return
	}

	const node = resolveNodeById(nodeId)
	if (!node) {
		instancedLodRuntimeEntryCache.delete(nodeId)
		return
	}
	const lodComponent = resolveLodComponent(node)
	if (!lodComponent) {
		instancedLodRuntimeEntryCache.delete(nodeId)
		return
	}

	const props = clampLodComponentProps(lodComponent.props)
	const sourceAssetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId : null
	const instanceLayout = (node as unknown as { instanceLayout?: unknown }).instanceLayout
	const instancedBounds = (object.userData?.instancedBounds as InstancedLodBoundsSnapshot | undefined) ?? null
	const radiusHint = typeof object.userData?.__harmonyInstancedRadius === 'number'
		&& Number.isFinite(object.userData.__harmonyInstancedRadius)
		&& object.userData.__harmonyInstancedRadius > 0
		? object.userData.__harmonyInstancedRadius
		: null
	const transformRevision = getInstancedTransformRevision(object)
	const existingEntry = instancedLodRuntimeEntryCache.get(nodeId) ?? null
	if (
		existingEntry
		&& existingEntry.object === object
		&& existingEntry.node === node
		&& existingEntry.transformRevision === transformRevision
		&& existingEntry.componentProps === lodComponent.props
		&& existingEntry.sourceAssetId === sourceAssetId
		&& existingEntry.instanceLayout === instanceLayout
		&& existingEntry.instancedBounds === instancedBounds
		&& existingEntry.radiusHint === radiusHint
	) {
		return
	}

	object.updateMatrixWorld(true)
	instancedLodRuntimeEntryCache.set(nodeId, {
		nodeId,
		object,
		node,
		transformRevision,
		componentProps: lodComponent.props,
		sourceAssetId,
		instanceLayout,
		instancedBounds,
		radiusHint,
		lastVisible: null,
		appliedTargetKey: null,
		appliedTransformRevision: -1,
		snapshot: buildInstancedLodCullingCandidateSnapshot({
			nodeId,
			enableCulling: props.enableCulling !== false,
			matrixWorld: object.matrixWorld.elements,
			bounds: instancedBounds,
			radiusHint,
			sourceAssetId,
			instanceLayout,
			lodProps: props,
		}),
	})
	instancedLodRuntimeRevision += 1
}

function collectInstancedLodRuntimeEntries(): InstancedLodRuntimeEntry[] {
	if (instancedLodRuntimeEntriesCacheRevision === instancedLodRuntimeRevision) {
		return instancedLodRuntimeEntriesCache
	}

	const entries: InstancedLodRuntimeEntry[] = []
	nodeObjectMap.forEach((object, nodeId) => {
		if (!object?.userData?.instancedAssetId) {
			return
		}
		updateInstancedLodRuntimeEntryCacheForObject(object)
		const entry = instancedLodRuntimeEntryCache.get(nodeId)
		if (entry) {
			entries.push(entry)
		}
	})
	entries.sort((a, b) => a.nodeId.localeCompare(b.nodeId))
	instancedLodRuntimeEntriesCache.length = 0
	instancedLodRuntimeEntriesCache.push(...entries)
	instancedLodRuntimeEntriesCacheRevision = instancedLodRuntimeRevision
	return instancedLodRuntimeEntriesCache
}

function areInstancedLodCameraMatricesUnchanged(camera: THREE.PerspectiveCamera): boolean {
	if (!instancedLodLastCameraStateValid) {
		return false
	}
	const projectionMatrix = camera.projectionMatrix.elements
	const matrixWorldInverse = camera.matrixWorldInverse.elements
	for (let i = 0; i < 16; i += 1) {
		if (projectionMatrix[i] !== instancedLodLastCameraProjectionMatrix[i]) {
			return false
		}
		if (matrixWorldInverse[i] !== instancedLodLastCameraMatrixWorldInverse[i]) {
			return false
		}
	}
	return true
}

function areInstancedLodCameraMatricesEqualToSnapshot(
	camera: THREE.PerspectiveCamera,
	projectionSnapshot: Float32Array,
	matrixWorldInverseSnapshot: Float32Array,
): boolean {
	const projectionMatrix = camera.projectionMatrix.elements
	const matrixWorldInverse = camera.matrixWorldInverse.elements
	for (let i = 0; i < 16; i += 1) {
		if (projectionMatrix[i] !== projectionSnapshot[i]) {
			return false
		}
		if (matrixWorldInverse[i] !== matrixWorldInverseSnapshot[i]) {
			return false
		}
	}
	return true
}

function rememberInstancedLodCameraMatrices(camera: THREE.PerspectiveCamera): void {
	instancedLodLastCameraProjectionMatrix.set(camera.projectionMatrix.elements)
	instancedLodLastCameraMatrixWorldInverse.set(camera.matrixWorldInverse.elements)
	instancedLodLastCameraStateValid = true
}

function buildInstancedLodCullingRequestForFrame(
	activeCamera: THREE.PerspectiveCamera,
	entries: InstancedLodRuntimeEntry[],
): InstancedLodCullingRequest {
	instancedLodCullingRequestId += 1
	return buildInstancedLodCullingRequest({
		requestId: instancedLodCullingRequestId,
		cameraProjectionMatrix: activeCamera.projectionMatrix.elements,
		cameraMatrixWorldInverse: activeCamera.matrixWorldInverse.elements,
		cameraPosition: {
			x: activeCamera.position.x,
			y: activeCamera.position.y,
			z: activeCamera.position.z,
		},
		candidates: entries.map((entry, index) => ({
			index,
			enableCulling: entry.snapshot.enableCulling,
			worldPosition: entry.snapshot.worldPosition,
			radius: entry.snapshot.radius,
		})),
	})
}

async function updateInstancedCullingAndLod(camera: THREE.PerspectiveCamera | null): Promise<void> {
	if (instancedLodUpdateInFlight) {
		instancedLodUpdateQueued = true
		return
	}
	instancedLodUpdateInFlight = true
	try {
		if (!camera) {
			return
		}
		if (
		instancedLodLastProcessedRevision === instancedLodRuntimeRevision
		&& areInstancedLodCameraMatricesUnchanged(camera)
		) {
			return
		}
	const cullingProjView = new THREE.Matrix4()
	const cullingFrustum = new THREE.Frustum()
	cullingProjView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
	cullingFrustum.setFromProjectionMatrix(cullingProjView)

	// Visualization (and counters) are driven by all instanced proxy nodes, even if they don't have an LOD component.
	// This makes the debug overlay useful in scenes that don't opt into LOD-based culling.
	if (isInstancedCullingVisualizationVisible.value) {
		const visualizationIds: string[] = []
		const visualizationObjects = new Map<string, THREE.Object3D>()
		nodeObjectMap.forEach((object, nodeId) => {
			if (!object?.userData?.instancedAssetId) {
				return
			}
			visualizationIds.push(nodeId)
			visualizationObjects.set(nodeId, object)
		})
		visualizationIds.sort()
		const visualizationVisibleIds = new Set<string>()

		for (let i = 0; i < visualizationIds.length; i += 1) {
			const nodeId = visualizationIds[i]!
			const object = visualizationObjects.get(nodeId)
			if (!object) {
				continue
			}
			object.updateMatrixWorld(true)

			resolveInstancedProxyWorldCenter(object, instancedCullingWorldPosition)

			object.matrixWorld.decompose(instancedPositionHelper, instancedQuaternionHelper, instancedScaleHelper)
			const scale = Math.max(instancedScaleHelper.x, instancedScaleHelper.y, instancedScaleHelper.z)
			const baseRadius = resolveInstancedProxyRadius(object)
			const radius = Number.isFinite(scale) && scale > 0 ? baseRadius * scale : baseRadius

			instancedCullingSphere.center.copy(instancedCullingWorldPosition)
			instancedCullingSphere.radius = radius
			if (cullingFrustum.intersectsSphere(instancedCullingSphere)) {
				visualizationVisibleIds.add(nodeId)
			}
		}

		updateInstancedCullingVisualization(visualizationIds, visualizationObjects, visualizationVisibleIds)
	}

	const lodEntries = collectInstancedLodRuntimeEntries()
	const plannedRevision = instancedLodRuntimeRevision
	const cullingRequest = buildInstancedLodCullingRequestForFrame(camera, lodEntries)
	const cullingRequestProjectionMatrix = new Float32Array(cullingRequest.cameraProjectionMatrix)
	const cullingRequestMatrixWorldInverse = new Float32Array(cullingRequest.cameraMatrixWorldInverse)
	const cullingResult = dispatchInstancedLodCullingRequestWithCandidates(cullingRequest, lodEntries, instancedLodRuntimeRevision)
	if (
		!areInstancedLodCameraMatricesEqualToSnapshot(camera, cullingRequestProjectionMatrix, cullingRequestMatrixWorldInverse)
		|| instancedLodRuntimeRevision !== plannedRevision
	) {
		return
	}
	const visibleIndices = cullingResult.visibleIndices
	const visibleCount = visibleIndices.length
	let visibleCursor = 0
	let targetCursor = 0

	instancedLodTotalCount.value = lodEntries.length
	const scatterStats = terrainScatterRuntime.getInstanceStats()
	terrainScatterTotalCount.value = scatterStats.total
	terrainScatterVisibleCount.value = scatterStats.visible
	if (isInstancingDebugVisible.value) {
		let totalMeshes = 0
		let activeMeshes = 0
		let instanceCount = 0
		for (let i = 0; i < instancedMeshes.length; i += 1) {
			const mesh = instancedMeshes[i]
			if (!mesh) {
				continue
			}
			totalMeshes += 1
			if (mesh.count > 0) {
				activeMeshes += 1
			}
			instanceCount += Math.max(0, Math.trunc(mesh.count))
		}
		instancingDebug.instancedMesh = totalMeshes
		instancingDebug.instancedActive = activeMeshes
		instancingDebug.instancedInstanceCount = instanceCount
		instancingDebug.lodTotal = instancedLodTotalCount.value
		instancingDebug.lodVisible = instancedLodVisibleCount.value
		instancingDebug.scatterTotal = terrainScatterTotalCount.value
		instancingDebug.scatterVisible = terrainScatterVisibleCount.value
	}

	let lodVisibleCount = 0
	lodEntries.forEach((entry, index) => {
		const { nodeId, object, node, snapshot } = entry
		const cullingEnabled = snapshot.enableCulling
		let isVisible = !cullingEnabled
		if (cullingEnabled) {
			if (visibleCursor < visibleCount && visibleIndices[visibleCursor] === index) {
				isVisible = true
				visibleCursor += 1
			} else {
				isVisible = false
			}
		}
		if (!isVisible && entry.lastVisible === false) {
			return
		}
		if (cullingEnabled && !isVisible) {
			if (object.userData.__harmonyCulled !== true) {
				object.userData.__harmonyCulled = true
			}
			clearInstancedMatrixCacheForNode(nodeId)
			releaseBillboardInstance(nodeId)
			releaseModelInstance(nodeId)
			entry.lastVisible = false
			entry.appliedTargetKey = null
			entry.appliedTransformRevision = -1
			return
		}

		lodVisibleCount += 1
		entry.lastVisible = true
		object.userData.__harmonyCulled = false
		const workerTarget = targetCursor < cullingResult.targetKeys.length
			? buildInstancedLodTargetFromParallelSnapshot({
				kind: cullingResult.targetKinds[targetCursor] ?? 0,
				assetId: cullingResult.targetAssetIds[targetCursor] ?? null,
				sourceModelAssetId: cullingResult.targetSourceModelAssetIds[targetCursor] ?? null,
				faceCamera: (cullingResult.targetFaceCameras[targetCursor] ?? 0) === 1,
				forwardAxis: cullingResult.targetForwardAxes[targetCursor] ?? null,
				key: cullingResult.targetKeys[targetCursor] ?? null,
			})
			: null
		targetCursor += 1
		const desiredTarget = workerTarget ?? resolveDesiredLodTarget(node, object)
		if (!desiredTarget || !desiredTarget.assetId || !desiredTarget.key) {
			return
		}
		if (entry.lastVisible === true && entry.appliedTargetKey === desiredTarget.key && entry.appliedTransformRevision === entry.transformRevision) {
			return
		}
		const currentAssetId = object.userData.instancedAssetId as string | undefined
		const currentRenderKind = object.userData.instancedRenderKind === 'billboard' ? 'billboard' : 'model'
		const currentKey = currentAssetId ? `${currentRenderKind}:${currentAssetId}` : null
		if (currentKey !== desiredTarget.key) {
			applyInstancedLodSwitch(nodeId, object, desiredTarget)
			return
		}
		object.userData.__harmonyLodFaceCamera = desiredTarget.faceCamera === true
		object.userData.__harmonyLodForwardAxis = desiredTarget.forwardAxis
		const rawLayout = (node as unknown as { instanceLayout?: unknown }).instanceLayout
		const layout = rawLayout ? clampSceneNodeInstanceLayout(rawLayout) : { mode: 'single' as const, templateAssetId: null }
		const desiredCount = getInstanceLayoutCount(layout)
		// Ensure bindings exist for this node/layout.
		const bindings = currentRenderKind === 'billboard' ? getBillboardInstanceBindingsForNode(nodeId) : getModelInstanceBindingsForNode(nodeId)
		if (bindings.length !== desiredCount) {
			if (!canNodeUseRuntimeModelInstancing(node)) {
				releaseBillboardInstance(nodeId)
				releaseModelInstance(nodeId)
				entry.appliedTargetKey = null
				entry.appliedTransformRevision = -1
				return
			}
			releaseBillboardInstance(nodeId)
			releaseModelInstance(nodeId)
			const baseBinding = currentRenderKind === 'billboard'
				? allocateBillboardInstance(desiredTarget.assetId, nodeId)
				: allocateModelInstance(desiredTarget.assetId, nodeId)
			if (!baseBinding) {
				if (currentRenderKind === 'billboard') {
					void ensureBillboardObjectCached(desiredTarget.assetId)
				} else {
					void ensureModelObjectCached(desiredTarget.assetId, node)
				}
				return
			}
			for (let i = 1; i < desiredCount; i += 1) {
				const bindingId = getInstanceLayoutBindingId(nodeId, i)
				const binding = currentRenderKind === 'billboard'
					? allocateBillboardInstanceBinding(desiredTarget.assetId, bindingId, nodeId)
					: allocateModelInstanceBinding(desiredTarget.assetId, bindingId, nodeId)
				if (!binding) {
					releaseBillboardInstance(nodeId)
					releaseModelInstance(nodeId)
					return
				}
			}
			clearInstancedMatrixCacheForNode(nodeId)
		}
		syncInstancedTransform(object)
		entry.appliedTargetKey = desiredTarget.key
		entry.appliedTransformRevision = entry.transformRevision
	})
		instancedLodVisibleCount.value = lodVisibleCount
		instancedLodLastProcessedRevision = instancedLodRuntimeRevision
		rememberInstancedLodCameraMatrices(camera)
	} finally {
		instancedLodUpdateInFlight = false
		if (instancedLodUpdateQueued) {
			instancedLodUpdateQueued = false
			void updateInstancedCullingAndLod(camera)
		}
	}
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
	const numeric = typeof value === 'number' ? value : Number(value)
	if (!Number.isFinite(numeric)) {
		return fallback
	}
	if (numeric < min) {
		return min
	}
	if (numeric > max) {
		return max
	}
	return numeric
}

function normalizeNodeId(value: unknown): string | null {
	if (typeof value !== 'string') {
		return null
	}
	const trimmed = value.trim()
	return trimmed.length ? trimmed : null
}


function serializeBoundingBox(box: THREE.Box3): { min: [number, number, number]; max: [number, number, number] } {
	return {
		min: [box.min.x, box.min.y, box.min.z],
		max: [box.max.x, box.max.y, box.max.z],
	}
}

async function ensureModelInstanceGroup(
	assetId: string,
	sampleNode: SceneNode | null,
	resourceCache: ResourceCache,
): Promise<ModelInstanceGroup | null> {
	if (!assetId) {
		return null
	}
	const cached = getCachedModelObject(assetId)
	if (cached) {
		return cached
	}
	try {
		const group = await getOrLoadModelObject(assetId, async () => {
			const object = await loadNodeObject(resourceCache, assetId, sampleNode?.importMetadata ?? null)
			if (!object) {
				throw new Error('Instanced mesh loader returned empty object')
			}
			return object
		})
		return group
	} catch (error) {
		console.warn('[ScenePreview] Failed to prepare instanced model', assetId, error)
		return null
	}
}

function createInstancedPreviewProxy(node: SceneNode, group: ModelInstanceGroup): THREE.Object3D | null {
	if (!canNodeUseRuntimeModelInstancing(node)) {
		releaseModelInstance(node.id)
		return null
	}
	const rawLayout = (node as unknown as { instanceLayout?: unknown }).instanceLayout
	const layout = rawLayout ? clampSceneNodeInstanceLayout(rawLayout) : { mode: 'single' as const, templateAssetId: null }
	const resolvedAssetId = resolveInstanceLayoutTemplateAssetId(layout, node.sourceAssetId ?? null)
	if (!resolvedAssetId || resolvedAssetId !== group.assetId) {
		return null
	}

	releaseModelInstance(node.id)
	const desiredCount = getInstanceLayoutCount(layout)
	const baseBinding = allocateModelInstance(group.assetId, node.id)
	if (!baseBinding) {
		return null
	}
	for (let i = 1; i < desiredCount; i += 1) {
		const bindingId = getInstanceLayoutBindingId(node.id, i)
		const binding = allocateModelInstanceBinding(group.assetId, bindingId, node.id)
		if (!binding) {
			releaseModelInstance(node.id)
			return null
		}
	}
	const proxy = new THREE.Object3D()
	proxy.name = node.name ?? group.object.name ?? 'Instanced Model'
	const layoutBounds = computeInstanceLayoutLocalBoundingBox(layout, group.boundingBox) ?? group.boundingBox
	proxy.userData = {
		...(proxy.userData ?? {}),
		nodeId: node.id,
		instanced: true,
		instancedAssetId: group.assetId,
		instancedBounds: serializeBoundingBox(layoutBounds),
		__harmonyInstanceLayoutSignature: null,
		__harmonyInstanceLayoutLocals: [] as THREE.Matrix4[],
	}
	updateNodeTransfrom(proxy, node)
	return proxy
}

async function prepareInstancedNodesForDocument(
	document: SceneJsonExportDocument,
	pending: Map<string, THREE.Object3D>,
	resourceCache: ResourceCache,
	options: { includeNodeIds?: Set<string>; skipNodeIds?: Set<string> } = {},
): Promise<void> {
	const includeNodeIds = options.includeNodeIds ?? null
	const skipNodeIds = options.skipNodeIds ?? null
	const grouped = collectRuntimeModelNodesByAssetId(document.nodes ?? [])
	if (!grouped.size) {
		return
	}
	const tasks: Promise<void>[] = []
	grouped.forEach((nodes, assetId) => {
		const filteredNodes = nodes.filter((node) => {
			if (!canNodeUseRuntimeModelInstancing(node)) {
				return false
			}
			if (includeNodeIds && !includeNodeIds.has(node.id)) {
				return false
			}
			if (skipNodeIds && skipNodeIds.has(node.id)) {
				return false
			}
			return true
		})
		if (!filteredNodes.length) {
			return
		}
		tasks.push((async () => {
			if (!filteredNodes.length) {
				return
			}
			const group = await ensureModelInstanceGroup(assetId, filteredNodes[0] ?? null, resourceCache)
			if (!group || !group.meshes.length) {
				return
			}
			ensureInstancedMeshesRegistered(assetId)
			filteredNodes.forEach((node) => {
				const pendingObject = pending.get(node.id)
				if (pendingObject) {
					pendingObject.parent?.remove(pendingObject)
					disposeObjectResources(pendingObject)
					pending.delete(node.id)
				}
				const existingRuntime = nodeObjectMap.get(node.id) ?? null
				if (existingRuntime) {
					const existingAsset = existingRuntime.userData?.instancedAssetId as string | undefined
					if (existingAsset === assetId) {
						syncInstancedTransform(existingRuntime)
						return
					}
					removeNodeSubtree(node.id)
				}
				const proxy = createInstancedPreviewProxy(node, group)
				if (proxy) {
					pending.set(node.id, proxy)
				}
			})
		})())
	})
	await Promise.all(tasks)
}


function resolveGroundMeshObject(nodeId: string): THREE.Mesh | null {
	const container = nodeObjectMap.get(nodeId)
	if (!container) {
		return null
	}
	const directMesh = container as THREE.Mesh
	if (directMesh.isMesh) {
		return directMesh
	}
	let found: THREE.Mesh | null = null
	container.traverse((child) => {
		if (found) {
			return
		}
		const mesh = child as THREE.Mesh
		if (mesh?.isMesh) {
			found = mesh
		}
	})
	return found
}

function releaseTerrainScatterInstances(): void {
	terrainScatterRuntime.dispose()
}

async function syncTerrainScatterInstances(
	document: SceneJsonExportDocument,
	resourceCache: ResourceCache | null,
	onProgress?: SceneSubsystemProgressReporter,
): Promise<void> {
	releaseTerrainScatterInstances()
	if (!resourceCache) {
		return
	}
	await terrainScatterRuntime.sync(document, resourceCache, resolveGroundMeshObject, {
		onProgress: (progress) => {
			onProgress?.(createSceneSubsystemProgress('syncingScatter', progress))
		},
	})
}

function attachInstancedMesh(mesh: THREE.InstancedMesh) {
	if (instancedMeshes.includes(mesh)) {
		return
	}
	mesh.layers.enable(LAYER_BEHAVIOR_INTERACTIVE)
	mesh.frustumCulled = true
	addInstancedBoundsMesh(mesh)
	instancedMeshes.push(mesh)
	instancedMeshGroup.add(mesh)
}

function clearInstancedMeshes() {
	instancedMeshes.splice(0, instancedMeshes.length).forEach((mesh) => {
		instancedMeshGroup.remove(mesh);
	});
	// Clear shared dirty tracking
	clearInstancedBounds();

}


function resolveNodeIdFromObject(object: THREE.Object3D | null | undefined): string | null {
	let candidate: THREE.Object3D | null | undefined = object ?? null
	while (candidate) {
		const nodeId = candidate.userData?.nodeId as string | undefined
		if (nodeId) {
			return nodeId
		}
		candidate = candidate.parent
	}
	return null
}

function resolveNodeIdFromIntersection(intersection: THREE.Intersection): string | null {
	if (typeof intersection.instanceId === 'number' && intersection.instanceId >= 0) {
		const mesh = intersection.object as THREE.InstancedMesh
		const instancedNodeId = findNodeIdForInstance(mesh, intersection.instanceId)
		if (instancedNodeId) {
			return instancedNodeId
		}
	}
	return resolveNodeIdFromObject(intersection.object)
}

function attachRuntimeForNode(nodeId: string, object: THREE.Object3D): void {
	const nodeState = resolveNodeById(nodeId)
	if (!nodeState) {
		return
	}
	syncProceduralCityHostSnapshot(object, nodeState)
	previewComponentManager.attachRuntime(nodeState, object)
}

function resetAssetResolutionCaches(): void {
	clearAssetObjectUrlCache()
}

function clearAssetObjectUrlCache(): void {
	assetObjectUrlCache.forEach((url) => {
		if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
			try {
				URL.revokeObjectURL(url)
			} catch (error) {
				console.warn('[ScenePreview] Failed to revoke object URL', error)
			}
		}
	})
	assetObjectUrlCache.clear()
}

const EXTERNAL_ASSET_PATTERN = /^(https?:)?\/\//i
const LOCAL_EMBEDDED_ASSET_PREFIX = 'local::'

function isExternalAssetReference(value: string): boolean {
	return EXTERNAL_ASSET_PATTERN.test(value)
}

function buildEffectivePreviewAssetRegistry(document: SceneJsonExportDocument): Record<string, SceneAssetRegistryEntry> {
	const effectiveRegistry: Record<string, SceneAssetRegistryEntry> = {}
	const applyEntries = (entries: Record<string, SceneAssetRegistryEntry> | null | undefined) => {
		if (!entries || typeof entries !== 'object') {
			return
		}
		Object.entries(entries).forEach(([assetId, entry]) => {
			if (!entry || typeof entry !== 'object') {
				return
			}
			effectiveRegistry[assetId] = entry
		})
	}
	applyEntries(document.assetRegistry)
	applyEntries(document.projectOverrideAssets)
	applyEntries(document.sceneOverrideAssets)
	return effectiveRegistry
}

function collectPreviewLocalAssetIds(document: SceneJsonExportDocument): string[] {
	const localAssetIds = new Set<string>()
	Object.entries(buildEffectivePreviewAssetRegistry(document)).forEach(([assetId, entry]) => {
		const normalizedAssetId = typeof assetId === 'string' ? assetId.trim() : ''
		if (!normalizedAssetId || entry.sourceType !== 'package') {
			return
		}
		const zipPath = typeof entry.zipPath === 'string' ? entry.zipPath.trim() : ''
		if (zipPath === `${LOCAL_EMBEDDED_ASSET_PREFIX}${normalizedAssetId}` || zipPath.startsWith(LOCAL_EMBEDDED_ASSET_PREFIX)) {
			localAssetIds.add(normalizedAssetId)
		}
	})
	return Array.from(localAssetIds)
}

async function buildPreviewLocalAssetOverrides(
	document: SceneJsonExportDocument,
): Promise<NonNullable<SceneGraphBuildOptions['assetOverrides']>> {
	const overrides: NonNullable<SceneGraphBuildOptions['assetOverrides']> = {}
	const localAssetIds = collectPreviewLocalAssetIds(document)
	if (!localAssetIds.length) {
		return overrides
	}

	await Promise.all(localAssetIds.map(async (assetId) => {
		const entry = await assetCacheStore.ensureAssetEntry(assetId, { contentHash: assetId })
		if (entry?.status !== 'cached' || !entry.blob) {
			return
		}
		const bytes = await entry.blob.arrayBuffer()
		overrides[assetId] = {
			bytes,
			mimeType: entry.mimeType,
			filename: entry.filename,
		}
	}))

	return overrides
}

function mergePreviewAssetOverrides(
	base: SceneGraphBuildOptions['assetOverrides'] | null | undefined,
	local: SceneGraphBuildOptions['assetOverrides'] | null | undefined,
): SceneGraphBuildOptions['assetOverrides'] {
	if (!base && !local) {
		return undefined
	}
	return {
		...(base ?? {}),
		...(local ?? {}),
	}
}

async function hydratePreviewAssetEntryFromLocalCache(assetId: string): Promise<AssetCacheEntry | null> {
	const localEntry = await assetCacheStore.ensureAssetEntry(assetId, { contentHash: assetId })
	if (localEntry?.status !== 'cached' || !localEntry.blob) {
		return null
	}
	try {
		return await editorAssetCache.storeBlob(assetId, localEntry.blob, {
			mimeType: localEntry.mimeType,
			filename: localEntry.filename,
			downloadUrl: localEntry.downloadUrl,
			contentHash: localEntry.contentHash ?? assetId,
			contentHashAlgorithm: localEntry.contentHashAlgorithm ?? null,
		})
	} catch (error) {
		console.warn('[ScenePreview] Failed to hydrate local asset into preview cache', assetId, error)
		return null
	}
}

async function acquirePreviewAssetEntry(assetId: string): Promise<AssetCacheEntry | null> {
	const trimmed = assetId.trim()
	if (!trimmed.length) {
		return null
	}
	const cache = editorResourceCache
	if (!cache) {
		return null
	}
	try {
		const resolved = await cache.acquireAssetEntry(trimmed)
		if (resolved) {
			return resolved
		}
		return await hydratePreviewAssetEntryFromLocalCache(trimmed)
	} catch (error) {
		console.warn('[ScenePreview] Failed to acquire asset entry', trimmed, error)
		return await hydratePreviewAssetEntryFromLocalCache(trimmed)
	}
}

function getOrCreateObjectUrl(assetId: string, data: ArrayBuffer | Blob, mimeHint?: string): string {
	const cached = assetObjectUrlCache.get(assetId)
	if (cached) {
		return cached
	}
	const mimeType = mimeHint ?? inferMimeTypeFromAssetId(assetId) ?? 'application/octet-stream'
	const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType })
	const url = URL.createObjectURL(blob)
	assetObjectUrlCache.set(assetId, url)
	return url
}

function buildResolvedAssetUrl(assetId: string, entry: AssetCacheEntry | null): ResolvedAssetUrl | null {
	if (!entry) {
		return null
	}
	const mimeType = entry.mimeType ?? inferMimeTypeFromAssetId(assetId)

	if (entry.blobUrl) {
		return { url: entry.blobUrl, mimeType }
	}	
	if (entry.downloadUrl) {
		return { url: entry.downloadUrl, mimeType }
	}
	if (entry.blob) {
		const url = getOrCreateObjectUrl(assetId, entry.blob, mimeType ?? undefined)
		return { url, mimeType }
	}
	return null
}

async function resolveAssetUrlFromCache(assetId: string): Promise<ResolvedAssetUrl | null> {
	const entry = await acquirePreviewAssetEntry(assetId)
	return buildResolvedAssetUrl(assetId, entry)
}

async function resolveAssetUrlReference(candidate: string): Promise<ResolvedAssetUrl | null> {
	const trimmed = candidate.trim()
	if (!trimmed.length) {
		return null
	}
	if (trimmed.startsWith('data:') || isExternalAssetReference(trimmed)) {
		return { url: trimmed, mimeType: inferMimeTypeFromUrl(trimmed) }
	}
	const assetId = trimmed.startsWith('asset://') ? trimmed.slice('asset://'.length) : trimmed
	return await resolveAssetUrlFromCache(assetId)
}

async function loadBehaviorAudioBuffer(assetId: string): Promise<AudioBuffer | null> {
	const normalizedAssetId = assetId.trim()
	if (!normalizedAssetId.length) {
		return null
	}
	const cached = behaviorAudioBufferCache.get(normalizedAssetId)
	if (cached) {
		return cached
	}
	const pending = pendingBehaviorAudioBufferRequests.get(normalizedAssetId)
	if (pending) {
		return await pending
	}
	const request = (async () => {
		const resolved = await resolveAssetUrlReference(normalizedAssetId)
		if (!resolved?.url) {
			return null
		}
		return await new Promise<AudioBuffer | null>((resolve) => {
			behaviorAudioLoader.load(
				resolved.url,
				(buffer) => resolve(buffer ?? null),
				undefined,
				(error) => {
					console.warn('[ScenePreview] Failed to load sound asset', normalizedAssetId, error)
					resolve(null)
				},
			)
		})
	})()
	pendingBehaviorAudioBufferRequests.set(normalizedAssetId, request)
	try {
		const buffer = await request
		if (buffer) {
			behaviorAudioBufferCache.set(normalizedAssetId, buffer)
		}
		return buffer
	} finally {
		pendingBehaviorAudioBufferRequests.delete(normalizedAssetId)
	}
}



function inferMimeTypeFromUrl(url: string): string | null {
	const cleaned = url.split('?')[0]?.split('#')[0] ?? url
	return inferMimeTypeFromAssetId(cleaned)
}

function normalizeDisplayBoardAssetId(candidate: string): string {
	const trimmed = candidate.trim()
	if (!trimmed.length) {
		return ''
	}
	const withoutScheme = trimmed.startsWith('asset://') ? trimmed.slice('asset://'.length) : trimmed
	return withoutScheme.trim()
}

async function resolveDisplayBoardMediaSource(candidate: string): Promise<ResolvedAssetUrl | null> {
	const trimmed = candidate.trim()
	if (!trimmed.length) {
		return null
	}
	if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
		return { url: trimmed, mimeType: inferMimeTypeFromUrl(trimmed) }
	}
	const assetId = normalizeDisplayBoardAssetId(trimmed)
	if (!assetId.length) {
		return null
	}
	return await resolveAssetUrlFromCache(assetId)
}

async function resolveParticleTextureAssetSource(assetId: string): Promise<THREE.Texture | null> {
	const trimmed = assetId.trim()
	if (!trimmed.length) {
		return null
	}
	try {
		if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
			const directTexture = await loadTextureFromSourceUrl(trimmed)
			if (!directTexture) {
				return null
			}
			directTexture.name = trimmed
			directTexture.colorSpace = THREE.SRGBColorSpace
			directTexture.needsUpdate = true
			return directTexture
		}
		const entry = await acquirePreviewAssetEntry(trimmed)
		if (!entry) {
			return null
		}
		const source = entry.blobUrl ?? entry.downloadUrl ?? ''
		if (!source) {
			return null
		}
		const texture = await loadTextureFromSourceUrl(source)
		if (!texture) {
			return null
		}
		texture.name = entry.filename ?? trimmed
		texture.colorSpace = THREE.SRGBColorSpace
		texture.needsUpdate = true
		return texture
	} catch (error) {
		console.warn('[ScenePreview] Failed to resolve particle texture', trimmed, error)
		return null
	}
}

;(globalThis as typeof globalThis & { [DISPLAY_BOARD_RESOLVER_KEY]?: typeof resolveDisplayBoardMediaSource })[
	DISPLAY_BOARD_RESOLVER_KEY
] = resolveDisplayBoardMediaSource
setParticleTextureResolver(resolveParticleTextureAssetSource)

const formattedLastUpdate = computed(() => {
	if (!lastUpdateTime.value) {
		return ''
	}
	try {
		const date = new Date(lastUpdateTime.value)
		return date.toLocaleString()
	} catch (_error) {
		return lastUpdateTime.value
	}
})

const lanternTotalSlides = computed(() => lanternSlides.value.length)
const lanternCurrentSlide = computed(() => {
	const index = lanternActiveSlideIndex.value
	if (index < 0 || index >= lanternSlides.value.length) {
		return null
	}
	return lanternSlides.value[index] ?? null
})
const lanternHasMultipleSlides = computed(() => lanternTotalSlides.value > 1)
const lanternCurrentSlideImage = computed(() => {
	const slide = lanternCurrentSlide.value
	if (!slide?.imageAssetId) {
		return null
	}
	const assetId = slide.imageAssetId.trim()
	if (!assetId.length) {
		return null
	}
	return lanternImageState[assetId]?.url ?? null
})
const lanternCurrentSlideTextState = computed(() => {
	const slide = lanternCurrentSlide.value
	if (!slide || !slide.descriptionAssetId) {
		return null
	}
	const assetId = slide.descriptionAssetId.trim()
	if (!assetId.length) {
		return null
	}
	return getLanternTextState(assetId)
})
const lanternCurrentSlideDescription = computed(() => {
	const slide = lanternCurrentSlide.value
	if (!slide) {
		return ''
	}
	if (slide.descriptionAssetId) {
		const state = lanternCurrentSlideTextState.value
		if (state && !state.loading && !state.error) {
			return state.text
		}
		return ''
	}
	return slide.description ?? ''
})

function resetLanternImageMetrics(): void {
	lanternImageNaturalSize.width = 0
	lanternImageNaturalSize.height = 0
}

function updateLanternViewportSize(): void {
	if (typeof window === 'undefined') {
		return
	}
	lanternViewportSize.width = window.innerWidth
	lanternViewportSize.height = window.innerHeight
}

function handleLanternViewportResize(): void {
	updateLanternViewportSize()
	syncLanternViewerLater()
}

function getLanternViewerElement(): HTMLElement | null {
	const target = lanternViewerRoot.value
	if (!target) {
		return null
	}
	if (typeof (target as ComponentPublicInstance).$el !== 'undefined') {
		const element = (target as ComponentPublicInstance & { $el?: HTMLElement }).$el
		if (element) {
			return element
		}
	}
	if (target instanceof HTMLElement) {
		return target
	}
	return null
}

function resolveLanternViewer(): Viewer | null {
	if (lanternViewerInstance) {
		return lanternViewerInstance
	}
	const element = getLanternViewerElement()
	if (!element) {
		return null
	}
	const instance = (element as unknown as { $viewer?: Viewer }).$viewer
	if (instance) {
		lanternViewerInstance = instance
		return instance
	}
	return null
}

function isLanternViewerOpen(): boolean {
	if (typeof window === 'undefined') {
		return false
	}
	const viewer = resolveLanternViewer()
	if (!viewer) {
		return false
	}
	const state = viewer as unknown as { isShown?: boolean }
	return Boolean(state?.isShown)
}

function syncLanternViewer(): void {
	if (typeof window === 'undefined') {
		return
	}
	const viewer = resolveLanternViewer()
	viewer?.update?.()
}

function syncLanternViewerLater(): void {
	if (typeof window === 'undefined') {
		return
	}
	nextTick(() => {
		syncLanternViewer()
	})
}

function handleLanternImageLoad(event: Event): void {
	const target = event?.target as HTMLImageElement | null
	if (!target) {
		return
	}
	const width = target.naturalWidth || target.width || 0
	const height = target.naturalHeight || target.height || 0
	if (width > 0 && height > 0) {
		lanternImageNaturalSize.width = width
		lanternImageNaturalSize.height = height
		syncLanternViewerLater()
	}
}

function openLanternImageFullscreen(): void {
	const imageUrl = lanternCurrentSlideImage.value
	if (!imageUrl) {
		return
	}
	const fallbackPreview = () => {
		if (typeof window !== 'undefined') {
			window.open(imageUrl, '_blank', 'noopener')
		}
	}
	if (typeof window === 'undefined') {
		fallbackPreview()
		return
	}
	syncLanternViewerLater()
	nextTick(() => {
		const viewer = resolveLanternViewer()
		if (viewer && typeof viewer.view === 'function') {
			viewer.update?.()
			viewer.view(0)
			return
		}
		fallbackPreview()
	})
}

function closeLanternImageFullscreen(): void {
	if (typeof window === 'undefined') {
		return
	}
	const viewer = resolveLanternViewer()
	viewer?.hide?.()
}


watch(
	lanternSlides,
	(slidesList) => {
		const list = Array.isArray(slidesList) ? slidesList : []
		const activeTextIds = new Set<string>()
		const activeImageIds = new Set<string>()
		for (const slide of list) {
			const candidate = slide?.descriptionAssetId?.trim()
			if (candidate) {
				activeTextIds.add(candidate)
				void ensureLanternText(candidate)
			}
			const imageCandidate = slide?.imageAssetId?.trim()
			if (imageCandidate) {
				activeImageIds.add(imageCandidate)
				void ensureLanternImage(imageCandidate)
			}
		}
		if (lanternActiveSlideIndex.value >= list.length) {
			lanternActiveSlideIndex.value = list.length ? list.length - 1 : 0
		}
		Object.keys(lanternTextState).forEach((existing) => {
			if (!activeTextIds.has(existing)) {
				delete lanternTextState[existing]
			}
		})
		Object.keys(lanternImageState).forEach((existing) => {
			if (!activeImageIds.has(existing)) {
				delete lanternImageState[existing]
			}
		})
		Array.from(lanternTextPromises.keys()).forEach((existing) => {
			if (!activeTextIds.has(existing)) {
				lanternTextPromises.delete(existing)
			}
		})
		Array.from(lanternImagePromises.keys()).forEach((existing) => {
			if (!activeImageIds.has(existing)) {
				lanternImagePromises.delete(existing)
			}
		})
	},
	{ deep: true },
)

watch(
	lanternCurrentSlide,
	(slide) => {
		const assetId = typeof slide?.descriptionAssetId === 'string' ? slide.descriptionAssetId.trim() : ''
		if (assetId) {
			void ensureLanternText(assetId)
		}
		const imageAssetId = typeof slide?.imageAssetId === 'string' ? slide.imageAssetId.trim() : ''
		if (imageAssetId) {
			void ensureLanternImage(imageAssetId)
		}
		resetLanternImageMetrics()
	},
	{ immediate: true },
)

watch(
	lanternCurrentSlideImage,
	() => {
		resetLanternImageMetrics()
		closeLanternImageFullscreen()
		syncLanternViewerLater()
	},
	{ immediate: true },
)

watch(lanternOverlayVisible, (visible) => {
	if (visible) {
		updateLanternViewportSize()
		syncLanternViewerLater()
	} else {
		resetLanternImageMetrics()
		closeLanternImageFullscreen()
	}
})

watch(
	() => [lanternImageNaturalSize.width, lanternImageNaturalSize.height],
	() => {
		syncLanternViewerLater()
	},
)

watch(
	() => [lanternViewportSize.width, lanternViewportSize.height],
	() => {
		syncLanternViewerLater()
	},
)

watch(volumePercent, (value) => {
	if (!listener) {
		return
	}
	listener.setMasterVolume(Math.max(0, Math.min(1, value / 100)))
})

watch(isRendererDebugVisible, (visible) => {
	if (visible) {
		return
	}
	rendererDebug.width = 0
	rendererDebug.height = 0
	rendererDebug.pixelRatio = 1
	rendererDebug.calls = 0
	rendererDebug.triangles = 0
	rendererDebug.renderTriangles = 0
	rendererDebug.groundChunkTriangles = 0
	rendererDebug.groundVisibleChunks = 0
	rendererDebug.geometries = 0
	rendererDebug.textures = 0
})

watch(isInstancingDebugVisible, (visible) => {
	if (visible) {
		return
	}
	instancedMatrixUploadMeshes.clear()
	instancingDebug.instancedMesh = 0
	instancingDebug.instancedActive = 0
	instancingDebug.instancedInstanceCount = 0
	instancingDebug.instanceMatrixUploadKb = 0
	instancingDebug.lodVisible = 0
	instancingDebug.lodTotal = 0
	instancingDebug.scatterVisible = 0
	instancingDebug.scatterTotal = 0
})

watch(characterCameraMode, (mode) => {
	cameraShotFinalPoseHeld = false
	releaseCameraNodeReferencePoseHold()
	if (mode === 'follow') {
		const activeCamera = camera
		if (activeCamera) {
			const target = mapControls?.target ?? tempTarget
			if (mapControls) {
				target.copy(mapControls.target)
			} else {
				activeCamera.getWorldDirection(tempDirection)
				tempDirection.y = 0
				if (tempDirection.lengthSq() <= 1e-8) {
					tempDirection.set(0, 0, -1)
				} else {
					tempDirection.normalize()
				}
				target.copy(activeCamera.position).add(tempDirection)
			}
			characterDriveCameraRestoreState.hasSnapshot = true
			characterDriveCameraRestoreState.position.copy(activeCamera.position)
			characterDriveCameraRestoreState.target.copy(target)
			characterDriveCameraRestoreState.quaternion.copy(activeCamera.quaternion)
			characterDriveCameraRestoreState.up.copy(activeCamera.up)
			characterDriveCameraRestoreState.isCameraCaged = isCameraCaged.value
			characterDriveCameraRestoreState.viewMode = cameraViewState.mode
			characterDriveCameraRestoreState.viewTargetId = cameraViewState.watchTargetId
		}
		if (activeCamera) {
			updateCharacterFollowCamera(0, activeCamera, true)
		}
	} else {
		restoreCharacterDriveCameraState()
	}
	updateCameraControlActivation()
})

watch(
	() => vehicleDriveState.active,
	(active) => {
		if (active && vehicleDriveUiOverride.value === 'auto') {
			setVehicleDriveUiOverride('show')
		}
	},
)

watch(
	() => resolveDefaultControlledCharacterNodeId(),
	(nodeId, previousNodeId) => {
		if (nodeId === previousNodeId) {
			return
		}
		resetCharacterFollowCameraState()
		resetCharacterNavigationControllerState(characterNavigationControllerState, characterInputYaw)
		if (currentDocument) {
			syncCharacterBindingsForDocument(currentDocument)
		}
	},
)

function isInputLikeElement(target: EventTarget | null): boolean {
	const element = target as HTMLElement | null
	if (!element) {
		return false
	}
	const tag = element.tagName
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
		return true
	}
	return element.isContentEditable
}

function updateCameraControlActivation(): void {
	const frozen = sceneSwitching.value || gameplayInputBlocked.value
	const caged = isCameraCaged.value
	if (mapControls) {
		mapControls.enabled = !frozen && !caged
	}
	updateCanvasCursor()
}

function applyAutoTourCameraInputPolicy(): void {
	if (vehicleDriveState.active) {
		return
	}
	const anyActive = activeAutoTourNodeIds.size > 0
	const shouldLock = anyActive && !autoTourPaused.value
	const shouldRotateOnly = anyActive && autoTourPaused.value

	if (shouldLock) {
		setCameraCaging(true, { force: true })
		if (mapControls) {
			mapControls.enablePan = false
			if ('enableRotate' in mapControls) {
				;(mapControls as unknown as { enableRotate: boolean }).enableRotate = false
			}
		}
		return
	}

	setCameraCaging(false, { force: true })
	if (mapControls) {
		if ('enableRotate' in mapControls) {
			;(mapControls as unknown as { enableRotate: boolean }).enableRotate = true
		}
		mapControls.enablePan = shouldRotateOnly ? false : MAP_CONTROL_DEFAULTS.enablePan
	}
}

function syncAutoTourCameraInputPolicyForFrame(delta: number): void {
	if (vehicleDriveState.active) {
		return
	}
	if (delta > 0) {
		autoTourActiveSyncAccumSeconds += delta
	}
	if (autoTourActiveSyncAccumSeconds >= 0.2) {
		autoTourActiveSyncAccumSeconds = 0
		syncAutoTourActiveNodesFromRuntime(activeAutoTourNodeIds, previewNodeMap.keys(), autoTourRuntime)
	}
	applyAutoTourCameraInputPolicy()
}

function updateCanvasCursor() {
	const canvas = renderer?.domElement
	if (!canvas) {
		return
	}
	if (sceneSwitching.value) {
		canvas.style.cursor = 'default'
		return
	}
	const canOrbit = !isCameraCaged.value && Boolean(mapControls?.enabled)
	canvas.style.cursor = canOrbit ? 'grab' : 'default'
}

function applyMapControlFollowSettings(active: boolean) {
	if (!mapControls) {
		return
	}
	if (active) {
		mapControls.enablePan = false
		mapControls.minDistance = VEHICLE_FOLLOW_DISTANCE_MIN
		mapControls.maxDistance = VEHICLE_FOLLOW_DISTANCE_MAX
		return
	}
	mapControls.enablePan = MAP_CONTROL_DEFAULTS.enablePan
	mapControls.minDistance = MAP_CONTROL_DEFAULTS.minDistance
	mapControls.maxDistance = MAP_CONTROL_DEFAULTS.maxDistance
}


function setCameraCaging(enabled: boolean, options: { force?: boolean } = {}) {
	if (!options.force && vehicleDriveState.active && !enabled) {
		return
	}
	if (isCameraCaged.value === enabled) {
		return
	}
	isCameraCaged.value = enabled
	updateCameraControlActivation()
}

function syncVehicleDriveCameraFollowState(options: { immediate?: boolean } = {}): void {
	if (!vehicleDriveState.active) {
		vehicleDriveCameraFollowState.initialized = false
		resetVehicleFollowLocalOffset()
		followCameraControlActive = false
		followCameraControlDirty = false
		applyMapControlFollowSettings(false)
		return
	}
	applyMapControlFollowSettings(true)
	setCameraCaging(false, { force: true })
	if (!camera || !renderer) {
		return
	}
	if (options.immediate !== false) {
		updateVehicleDriveCamera(0, {
			immediate: true,
			applyOrbitTween: true,
		})
	}
}

function clearBehaviorAlert() {
	behaviorAlertVisible.value = false
	behaviorAlertTitle.value = ''
	behaviorAlertMessage.value = ''
	behaviorAlertToken.value = null
	behaviorAlertShowConfirm.value = true
	behaviorAlertShowCancel.value = false
	behaviorAlertConfirmText.value = 'Confirm'
	behaviorAlertCancelText.value = 'Cancel'
}

function clearInfoBoardAudio(): void {
	if (infoBoardAudioElement) {
		try {
			infoBoardAudioElement.pause()
		} catch (error) {
			console.warn('[ScenePreview] Failed to pause info board audio', error)
		}
		try {
			infoBoardAudioElement.src = ''
			infoBoardAudioElement.load()
		} catch (error) {
			console.warn('[ScenePreview] Failed to reset info board audio element', error)
		}
		infoBoardAudioElement = null
	}
	if (infoBoardAudioResolved) {
		infoBoardAudioResolved.dispose?.()
		infoBoardAudioResolved = null
	}
}

function resetInfoBoardOverlay(): void {
	infoBoardOverlayGeneration += 1
	infoBoardOverlayVisible.value = false
	infoBoardOverlayLoading.value = false
	infoBoardOverlayNodeId.value = null
	infoBoardOverlayTitle.value = '展示板'
	infoBoardOverlayContent.value = ''
	infoBoardOverlayPlacement.xPercent = 78
	infoBoardOverlayPlacement.yPercent = 18
	infoBoardOverlayPlacement.scale = 1
	infoBoardOverlayPlacement.opacity = 1
	clearInfoBoardAudio()
}

function updateInfoBoardOverlayPlacement(activeCamera: THREE.Camera | null): void {
	if (!infoBoardOverlayVisible.value) {
		return
	}
	const nodeId = infoBoardOverlayNodeId.value
	const object = nodeId ? nodeObjectMap.get(nodeId) ?? null : null
	if (!activeCamera || !object) {
		infoBoardOverlayPlacement.xPercent = 78
		infoBoardOverlayPlacement.yPercent = 18
		infoBoardOverlayPlacement.scale = 1
		infoBoardOverlayPlacement.opacity = 1
		return
	}
	resolveSignboardAnchorWorldPosition(object, signboardAnchorScratch)
	const distanceReferenceWorld = resolveOverlayDistanceReferenceWorld(nodeId, signboardAnchorScratch, {
		position: activeCamera.position,
		nodeId: resolveOverlayDistanceReferenceNodeId(),
	})
	const placement = computeSignboardPlacement({
		anchorWorld: signboardAnchorScratch,
		referenceWorld: distanceReferenceWorld,
		camera: activeCamera,
		closeFadeDistance: SIGNBOARD_CLOSE_FADE_DISTANCE,
		minScreenYPercent: SIGNBOARD_MIN_SCREEN_Y_PERCENT,
	})
	if (!placement) {
		infoBoardOverlayPlacement.xPercent = 78
		infoBoardOverlayPlacement.yPercent = 18
		infoBoardOverlayPlacement.scale = 1
		infoBoardOverlayPlacement.opacity = 1
		return
	}
	infoBoardOverlayPlacement.xPercent = placement.xPercent
	infoBoardOverlayPlacement.yPercent = placement.yPercent
	infoBoardOverlayPlacement.scale = 1
	infoBoardOverlayPlacement.opacity = 1
}

async function playInfoBoardAudio(assetId: string, generation: number): Promise<void> {
	const resolved = await resolveAssetUrlReference(assetId)
	if (!resolved?.url || generation !== infoBoardOverlayGeneration || !infoBoardOverlayVisible.value) {
		resolved?.dispose?.()
		return
	}
	clearInfoBoardAudio()
	const audio = new Audio(resolved.url)
	audio.preload = 'auto'
	audio.loop = false
	infoBoardAudioElement = audio
	infoBoardAudioResolved = resolved
	audio.onended = () => {
		if (generation === infoBoardOverlayGeneration) {
			clearInfoBoardAudio()
		}
	}
	try {
		await audio.play()
	} catch (error) {
		console.warn('[ScenePreview] Failed to play info board audio', error)
		clearInfoBoardAudio()
	}
}

async function presentInfoBoard(event: Extract<BehaviorRuntimeEvent, { type: 'show-info-board' }>): Promise<void> {
	const generation = ++infoBoardOverlayGeneration
	clearInfoBoardAudio()
	infoBoardOverlayVisible.value = true
	infoBoardOverlayLoading.value = false
	infoBoardOverlayNodeId.value = event.nodeId
	{
		const title = typeof event.params.title === 'string' ? event.params.title.trim() : ''
		infoBoardOverlayTitle.value = title.length ? title : '展示板'
	}
	infoBoardOverlayContent.value = typeof event.params.content === 'string' ? event.params.content : ''
	updateInfoBoardOverlayPlacement(camera)

	const contentAssetId = event.params.contentAssetId?.trim() ?? ''
	if (contentAssetId.length) {
		infoBoardOverlayLoading.value = true
		try {
			const text = await loadTextAssetContent(contentAssetId)
			if (generation === infoBoardOverlayGeneration && infoBoardOverlayVisible.value && typeof text === 'string') {
				infoBoardOverlayContent.value = text
			}
		} catch (error) {
			console.warn('[ScenePreview] Failed to load info board text asset', error)
		} finally {
			if (generation === infoBoardOverlayGeneration) {
				infoBoardOverlayLoading.value = false
			}
		}
	}

	const audioAssetId = event.params.audioAssetId?.trim() ?? ''
	if (audioAssetId.length) {
		void playInfoBoardAudio(audioAssetId, generation)
	}
}

function hideInfoBoard(): void {
	resetInfoBoardOverlay()
}

function clearBehaviorBubbleTimers() {
	if (behaviorBubbleDelayTimer != null) {
		window.clearTimeout(behaviorBubbleDelayTimer)
		behaviorBubbleDelayTimer = null
	}
	if (behaviorBubbleDismissTimer != null) {
		window.clearTimeout(behaviorBubbleDismissTimer)
		behaviorBubbleDismissTimer = null
	}
}

function clearBehaviorBubbleState(): string | null {
	clearBehaviorBubbleTimers()
	const token = behaviorBubbleToken.value
	behaviorBubbleVisible.value = false
	behaviorBubbleTransient.value = false
	behaviorBubbleMessage.value = ''
	behaviorBubbleEyebrow.value = ''
	behaviorBubbleTitle.value = ''
	behaviorBubbleStatus.value = ''
	behaviorBubbleToken.value = null
	behaviorBubbleVariant.value = 'info'
	behaviorBubbleAnimation.value = 'float'
	behaviorBubbleAnchorMode.value = 'screenFixed'
	behaviorBubbleAnchorXPercent.value = 50
	behaviorBubbleAnchorYPercent.value = 12
	behaviorBubbleOffsetX.value = 0
	behaviorBubbleOffsetY.value = -12
	return token
}

function dismissBehaviorBubble(resolution?: BehaviorEventResolution) {
	const token = clearBehaviorBubbleState()
	if (resolution && token) {
		resolveBehaviorToken(token, resolution)
	}
}

function buildBehaviorBubbleSeenKey(event: Extract<BehaviorRuntimeEvent, { type: 'show-bubble' }>): string {
	return [event.nodeId, event.action, event.behaviorSequenceId, event.behaviorId].join(':')
}

function resolveBehaviorBubbleAnchorNodeId(event: Extract<BehaviorRuntimeEvent, { type: 'show-bubble' }>): string | null {
	const targetNodeId = event.params.targetNodeId?.trim()
	return targetNodeId || event.nodeId || null
}

function resolveBehaviorBubbleAnchorObject(event: Extract<BehaviorRuntimeEvent, { type: 'show-bubble' }>): THREE.Object3D | null {
	const targetNodeId = resolveBehaviorBubbleAnchorNodeId(event)
	if (targetNodeId) {
		return nodeObjectMap.get(targetNodeId) ?? null
	}
	return nodeObjectMap.get(event.nodeId) ?? null
}

function canPresentBehaviorBubble(event: Extract<BehaviorRuntimeEvent, { type: 'show-bubble' }>): boolean {
	const activeCamera = camera
	if (!activeCamera) {
		return false
	}
	const object = resolveBehaviorBubbleAnchorObject(event)
	if (!object) {
		return event.params.anchorMode !== 'nodeAnchored'
			&& event.params.requireVisibleInView === false
			&& (event.params.maxDistanceMeters ?? 0) <= 0
	}
	const anchor = resolveSignboardAnchorWorldPosition(
		object,
		behaviorBubbleAnchorScratch,
		event.params.worldOffsetY,
	)
	activeCamera.getWorldPosition(behaviorBubbleCameraScratch)
	const distanceReferenceWorld = resolveOverlayDistanceReferenceWorld(
		resolveBehaviorBubbleAnchorNodeId(event),
		anchor,
		{
			position: behaviorBubbleCameraScratch,
			nodeId: resolveOverlayDistanceReferenceNodeId(),
		},
	)
	const maxDistance = Math.max(0, event.params.maxDistanceMeters ?? 0)
	if (maxDistance > 0 && distanceReferenceWorld.distanceTo(anchor) > maxDistance) {
		return false
	}
	if (event.params.requireVisibleInView === false) {
		return true
	}
	if (!isRuntimeObjectEffectivelyVisible(object)) {
		return false
	}
	const placement = computeSignboardPlacement({
		anchorWorld: anchor,
		referenceWorld: distanceReferenceWorld,
		camera: activeCamera,
		maxDistance: maxDistance > 0 ? maxDistance : undefined,
	})
	if (!placement) {
		return false
	}
	if (event.params.anchorMode === 'nodeAnchored') {
		behaviorBubbleAnchorXPercent.value = placement.xPercent
		behaviorBubbleAnchorYPercent.value = placement.yPercent
	}
	return true
}

async function loadBehaviorBubbleContent(assetId: string, token: string, fallback: string): Promise<void> {
	try {
		const text = await loadTextAssetContent(assetId)
		if (behaviorBubbleToken.value !== token) {
			return
		}
		behaviorBubbleMessage.value = text ?? fallback
	} catch (error) {
		console.warn('[ScenePreview] Failed to load bubble text asset', error)
		if (behaviorBubbleToken.value === token) {
			behaviorBubbleMessage.value = fallback
		}
	}
}

function normalizeLanternLayout(layout: string | null | undefined): 'imageTop' | 'imageLeft' | 'imageRight' {
	switch (layout) {
		case 'imageLeft':
		case 'imageRight':
		case 'imageTop':
			return layout
		default:
			return 'imageTop'
	}
}

function normalizeLanternSlide(slide: Partial<LanternSlideDefinition> | null | undefined): LanternSlideDefinition {
	const id = typeof slide?.id === 'string' && slide.id.trim().length ? slide.id.trim() : `lantern_preview_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`
	const title = typeof slide?.title === 'string' ? slide.title.trim() : ''
	const description = typeof slide?.description === 'string' ? slide.description.trim() : ''
	const descriptionAssetId = typeof (slide as { descriptionAssetId?: unknown })?.descriptionAssetId === 'string'
		&& (slide as { descriptionAssetId: string }).descriptionAssetId.trim().length
		? (slide as { descriptionAssetId: string }).descriptionAssetId.trim()
		: null
	const imageAssetId = typeof slide?.imageAssetId === 'string' && slide.imageAssetId.trim().length ? slide.imageAssetId.trim() : null
	return {
		id,
		title,
		description,
		descriptionAssetId,
		imageAssetId,
		layout: normalizeLanternLayout(slide?.layout),
	}
}

function normalizeLanternSlides(slides: LanternSlideDefinition[] | null | undefined): LanternSlideDefinition[] {
	if (!Array.isArray(slides) || !slides.length) {
		return []
	}
	return slides.map((slide) => normalizeLanternSlide(slide))
}

function resetLanternOverlay(): void {
	lanternOverlayVisible.value = false
	lanternSlides.value = []
	lanternActiveSlideIndex.value = 0
	lanternEventToken.value = null
	closeLanternImageFullscreen()
	resetLanternImageMetrics()
}

function getLanternTextState(assetId: string): LanternTextState {
	if (!lanternTextState[assetId]) {
		lanternTextState[assetId] = {
			text: '',
			loading: false,
			error: null,
		}
	}
	return lanternTextState[assetId]!
}

function getLanternImageState(assetId: string): LanternImageState {
	if (!lanternImageState[assetId]) {
		lanternImageState[assetId] = {
			url: null,
			loading: false,
			error: null,
		}
	}
	return lanternImageState[assetId]!
}

function decodeDataUrlText(dataUrl: string): string | null {
	try {
		const commaIndex = dataUrl.indexOf(',')
		if (commaIndex === -1) {
			return null
		}
		const meta = dataUrl.slice(0, commaIndex)
		const payload = dataUrl.slice(commaIndex + 1)
		const isBase64 = /;base64/i.test(meta)
		if (isBase64 && typeof atob === 'function') {
			const binary = atob(payload)
			const length = binary.length
			const bytes = new Uint8Array(length)
			for (let index = 0; index < length; index += 1) {
				bytes[index] = binary.charCodeAt(index)
			}
			return new TextDecoder().decode(bytes)
		}
		return decodeURIComponent(payload.replace(/\+/g, ' '))
	} catch (error) {
		console.warn('Failed to decode text data URL', error)
		return null
	}
}

async function fetchTextFromUrl(source: string): Promise<string> {
	const response = await fetch(source)
	if (!response.ok) {
		throw new Error(`Failed to fetch text asset (${response.status})`)
	}
	return await response.text()
}

async function loadTextAssetContent(assetId: string): Promise<string | null> {
	const trimmed = assetId.trim()
	if (!trimmed.length) {
		return null
	}
	if (trimmed.startsWith('data:')) {
		return decodeDataUrlText(trimmed)
	}
	if (isExternalAssetReference(trimmed)) {
		return await fetchTextFromUrl(trimmed)
	}
	const entry = await acquirePreviewAssetEntry(trimmed)
	if (!entry) {
		return null
	}
	if (entry.blob) {
		return await entry.blob.text()
	}
	if (entry.downloadUrl) {
		return await fetchTextFromUrl(entry.downloadUrl)
	}
	return null
}

function normalizeRuntimePrefabMode(value: unknown): RuntimePrefabInitializationMode {
	return value === 'render-only' ? 'render-only' : 'full'
}

function cloneVectorLikeValue(value: Vector3Like | null | undefined): Vector3Like | null {
	if (!value) {
		return null
	}
	return {
		x: Number.isFinite(value.x) ? value.x : 0,
		y: Number.isFinite(value.y) ? value.y : 0,
		z: Number.isFinite(value.z) ? value.z : 0,
	}
}

function normalizeRuntimePrefabPlacement(value: unknown): RuntimePrefabPlacementOptions {
	const candidate = value && typeof value === 'object'
		? value as Partial<RuntimePrefabPlacementOptions>
		: null
	const alignment = candidate?.alignment === 'bottom-to-anchor' || candidate?.alignment === 'center-to-anchor' || candidate?.alignment === 'place-on-surface' || candidate?.alignment === 'custom-offset'
		? candidate.alignment
		: 'origin'
	return {
		alignment,
		offset: cloneVectorLikeValue(candidate?.offset),
	}
}

function mergeRuntimePrefabAssetRegistry(document: SceneJsonExportDocument, runtimeDocument: SceneJsonExportDocument): void {
	const incoming = runtimeDocument.assetRegistry
	if (!incoming || !Object.keys(incoming).length) {
		return
	}
	document.assetRegistry = {
		...(document.assetRegistry ?? {}),
		...incoming,
	}
}

function clearRuntimePrefabPreviewRoots(): void {
	runtimePrefabPreviewRoots.forEach((root) => {
		root.parent?.remove(root)
		disposeObjectResources(root)
	})
	runtimePrefabPreviewRoots.clear()
}

function findSceneNodeByName(nodes: SceneNode[] | undefined | null, name: string): SceneNode | null {
	if (!Array.isArray(nodes) || !name.trim().length) {
		return null
	}
	const targetName = name.trim()
	const stack = [...nodes]
	while (stack.length) {
		const node = stack.pop()
		if (!node) {
			continue
		}
		if ((node.name ?? '').trim() === targetName) {
			return node
		}
		if (Array.isArray(node.children) && node.children.length) {
			stack.push(...node.children)
		}
	}
	return null
}

function resolveRuntimePrefabAnchorNodeId(targetNodeId: string | null | undefined, targetNodeName?: string | null): string | null {
	const explicitNodeId = typeof targetNodeId === 'string' ? targetNodeId.trim() : ''
	if (explicitNodeId.length) {
		return explicitNodeId
	}
	const explicitNodeName = typeof targetNodeName === 'string' ? targetNodeName.trim() : ''
	if (explicitNodeName.length) {
		const byName = findSceneNodeByName(currentDocument?.nodes ?? null, explicitNodeName)
		if (byName?.id) {
			return byName.id
		}
	}
	return resolveCameraDistanceReferenceNodeId()
}

function resolveRuntimePrefabAnchorTransform(targetNodeId: string | null | undefined, targetNodeName?: string | null): {
	position: Vector3Like | null
	rotation: Vector3Like | null
} {
	const anchorNodeId = resolveRuntimePrefabAnchorNodeId(targetNodeId, targetNodeName)
	if (!anchorNodeId) {
		return { position: null, rotation: null }
	}
	const anchorObject = nodeObjectMap.get(anchorNodeId) ?? null
	if (!anchorObject) {
		return { position: null, rotation: null }
	}
	const worldPosition = new THREE.Vector3()
	const worldQuaternion = new THREE.Quaternion()
	const worldEuler = new THREE.Euler()
	anchorObject.getWorldPosition(worldPosition)
	anchorObject.getWorldQuaternion(worldQuaternion)
	worldEuler.setFromQuaternion(worldQuaternion, 'XYZ')
	return {
		position: { x: worldPosition.x, y: worldPosition.y, z: worldPosition.z },
		rotation: { x: worldEuler.x, y: worldEuler.y, z: worldEuler.z },
	}
}

function applyRuntimePrefabPlacement(
	root: THREE.Object3D,
	placementValue: RuntimePrefabPlacementOptions | null | undefined,
	anchorPosition: Vector3Like | null,
	supportRoot: THREE.Object3D | null,
): void {
	const placement = normalizeRuntimePrefabPlacement(placementValue)
	const offset = cloneVectorLikeValue(placement.offset)
	if (placement.alignment !== 'origin' && placement.alignment !== 'custom-offset') {
		root.updateWorldMatrix(true, true)
		const bounds = new THREE.Box3().setFromObject(root)
		if (!bounds.isEmpty()) {
			if (placement.alignment === 'bottom-to-anchor') {
				const anchorY = anchorPosition?.y ?? root.position.y
				root.position.y += anchorY - bounds.min.y
			} else if (placement.alignment === 'place-on-surface' && supportRoot) {
				const surfaceY = resolveRuntimePrefabSurfaceY(anchorPosition, root, supportRoot)
				if (surfaceY !== null) {
					root.position.y += surfaceY - bounds.min.y
				}
			} else if (placement.alignment === 'center-to-anchor' && anchorPosition) {
				const center = bounds.getCenter(new THREE.Vector3())
				root.position.x += anchorPosition.x - center.x
				root.position.y += anchorPosition.y - center.y
				root.position.z += anchorPosition.z - center.z
			}
		}
	}
	if (offset) {
		root.position.x += offset.x
		root.position.y += offset.y
		root.position.z += offset.z
	}
}

function resolveRuntimePrefabSurfaceY(
	anchorPosition: Vector3Like | null,
	root: THREE.Object3D,
	supportRoot: THREE.Object3D,
): number | null {
	const sampleX = anchorPosition?.x ?? root.position.x
	const sampleZ = anchorPosition?.z ?? root.position.z
	if (!Number.isFinite(sampleX) || !Number.isFinite(sampleZ)) {
		return null
	}
	const raycaster = new THREE.Raycaster()
	raycaster.set(new THREE.Vector3(sampleX, 100000, sampleZ), new THREE.Vector3(0, -1, 0))
	raycaster.far = 200000
	const intersections = raycaster.intersectObject(supportRoot, true)
	const hit = intersections.find((entry) => entry.object.visible && Number.isFinite(entry.point.y))
	return hit?.point.y ?? null
}

async function spawnBehaviorRuntimePrefab(event: Extract<BehaviorRuntimeEvent, { type: 'spawn-prefab' }>): Promise<void> {
	if (!event.assetId || !currentDocument || !rootGroup || !scene) {
		return
	}
	const raw = await loadTextAssetContent(event.assetId)
	if (!raw) {
		appendWarningMessage(`Failed to load prefab asset: ${event.assetId}`)
		return
	}
	const prefab = parseRuntimePrefabData(raw)
	const cloned = cloneRuntimePrefabNode(prefab)
	const donorNode = event.targetNodeId ? resolveNodeById(event.targetNodeId) : null
	const anchor = resolveRuntimePrefabAnchorTransform(event.targetNodeId, null)
	if (anchor.position) {
		cloned.root.position = anchor.position
	}
	if (anchor.rotation) {
		cloned.root.rotation = anchor.rotation
	}
	const runtimeDocument = createRuntimePrefabDocument(prefab, cloned.root)
	const localAssetOverrides = await buildPreviewLocalAssetOverrides(runtimeDocument)
	const buildOptions: SceneGraphBuildOptions = {
		serverAssetBaseUrl: readServerDownloadBaseUrl(),
		deviceProfileId: activeScenePreviewDeviceProfileId,
		renderGuideRouteVisuals: false,
		houseRigEnvironmentMap: resolveHouseRigEnvironmentMap(),
		materialFactoryOptions: {
			hdrLoader: rgbeLoader,
		},
	}
	const mergedAssetOverrides = mergePreviewAssetOverrides(
		activeScenePackageAssetOverrides,
		Object.keys(localAssetOverrides).length ? localAssetOverrides : undefined,
	)
	if (mergedAssetOverrides) {
		buildOptions.assetOverrides = mergedAssetOverrides
	}
	const resourceCache = ensureEditorResourceCache(runtimeDocument, buildOptions)
	const graph = await buildSceneGraph(runtimeDocument, resourceCache, buildOptions)
	graph.root.userData = {
		...(graph.root.userData ?? {}),
		nodeId: cloned.root.id ?? event.assetId,
	}
	applyRuntimePrefabPlacement(graph.root, event.placement, anchor.position, rootGroup)
	cloned.root.position = {
		x: graph.root.position.x,
		y: graph.root.position.y,
		z: graph.root.position.z,
	}
	rootGroup.add(graph.root)
	runtimePrefabPreviewRoots.add(graph.root)

	if (normalizeRuntimePrefabMode(event.initializationMode) === 'full') {
		const spawnedActor = findFirstSceneActorNode(cloned.root)
		if (donorNode && spawnedActor) {
			transferSceneActorAutoTourComponent(donorNode, spawnedActor)
		}
		mergeRuntimePrefabAssetRegistry(currentDocument, runtimeDocument)
		currentDocument.nodes = [...(currentDocument.nodes ?? []), cloned.root]
		currentDocument.updatedAt = new Date().toISOString()
		ensureSceneActorAutoTourComponents(currentDocument)
		rebuildPreviewNodeMap(currentDocument)
		registerSubtree(graph.root)
		await syncPhysicsBodiesForDocument(currentDocument)
		await syncTerrainScatterInstances(currentDocument, editorResourceCache)
		refreshBehaviorProximityCandidates()
	}
	warningMessages.value = [...warningMessages.value, ...graph.warnings]
}

function resolveControlNodeSwitchTargetNodeId(): string | null {
	if (vehicleDriveState.active && vehicleDriveState.nodeId) {
		return vehicleDriveState.nodeId
	}
	return pendingDefaultCharacterControlNodeId.value ?? resolveDefaultControlledCharacterNodeId()
}

function attachControlNodePrefabMetadata(node: SceneNode, prefabAssetId: string): void {
	node.userData = {
		...(node.userData && typeof node.userData === 'object' ? node.userData : {}),
		__prefabAssetId: prefabAssetId,
	}
}

function removeSceneNodeById(nodes: SceneNode[] | null | undefined, nodeId: string): boolean {
	if (!Array.isArray(nodes)) return false
	for (let index = 0; index < nodes.length; index += 1) {
		const node = nodes[index]
		if (!node) continue
		if (node.id === nodeId) { nodes.splice(index, 1); return true }
		if (removeSceneNodeById(node.children, nodeId)) return true
	}
	return false
}


function syncSceneNodeLocalTransformFromObject(node: SceneNode, object: THREE.Object3D): void {
	if (node.position) {
		node.position.x = object.position.x; node.position.y = object.position.y; node.position.z = object.position.z
	}
	const euler = new THREE.Euler().setFromQuaternion(object.quaternion, 'XYZ')
	if (node.rotation) { node.rotation.x = euler.x; node.rotation.y = euler.y; node.rotation.z = euler.z }
}

function setControlNodeComponentEnabled(node: SceneNode, enabled: boolean): Record<string, boolean | undefined> {
	const states: Record<string, boolean | undefined> = {}
	for (const type of [VEHICLE_COMPONENT_TYPE, CHARACTER_CONTROLLER_COMPONENT_TYPE]) {
		const component = node.components?.[type] as { enabled?: boolean } | undefined
		if (!component) continue
		states[type] = component.enabled
		component.enabled = enabled
	}
	return states
}

function restoreControlNodeComponentEnabled(node: SceneNode, states?: Record<string, boolean | undefined>): void {
	if (!states) return
	for (const [type, enabled] of Object.entries(states)) {
		const component = node.components?.[type] as { enabled?: boolean } | undefined
		if (component) component.enabled = enabled ?? true
	}
}

async function restoreControlNodeRuntime(transitionPreset: Extract<BehaviorRuntimeEvent, { type: 'control-node-restore' }>['transitionPreset'] = 'quantum'): Promise<boolean> {
	const snapshot = latestControlNodeRestoreSnapshot
	if (!snapshot?.mainNodeId || !currentDocument || !scene || !snapshot.temporaryNodeId) return false
	beginControlNodeTransition(transitionPreset)
	let succeeded = false
	try {
	const mainNode = resolveNodeById(snapshot.mainNodeId)
	const temporaryObject = nodeObjectMap.get(snapshot.temporaryNodeId) ?? null
	const mainObject = nodeObjectMap.get(snapshot.mainNodeId) ?? null
	const binding = resolveSteerBindingByTargetNodeId(currentDocument, snapshot.temporaryNodeId)
	if (!mainNode || !temporaryObject || !mainObject || !binding) return false
	const worldPosition = new THREE.Vector3(); const worldQuaternion = new THREE.Quaternion()
	temporaryObject.getWorldPosition(worldPosition); temporaryObject.getWorldQuaternion(worldQuaternion)
	if (vehicleDriveState.active) stopVehicleDriveMode({ resolution: { type: 'abort', message: 'Control node restored.' }, preserveCamera: true })
	applyMoveToObjectWorldPose(mainObject, worldPosition, worldQuaternion)
	syncSceneNodeLocalTransformFromObject(mainNode, mainObject)
	mainObject.visible = snapshot.mainVisible !== false
	restoreControlNodeComponentEnabled(mainNode, snapshot.componentEnabled)
	binding.steerComponent.props = clampSteerComponentProps({
		...binding.steerComponent.props,
		targetType: snapshot.targetType,
		targetNodeId: snapshot.mainNodeId,
	})
	syncSteerBindingIndexForNode(binding.steerNode)
	removeSceneNodeById(currentDocument.nodes, snapshot.temporaryNodeId)
	removeNodeSubtree(snapshot.temporaryNodeId)
	rebuildPreviewNodeMap(currentDocument)
	await syncPhysicsBodiesForDocument(currentDocument)
	refreshAnimations()
	refreshSkinRuntime()
	if (snapshot.targetType === 'character') {
		pendingDefaultCharacterControlNodeId.value = snapshot.mainNodeId
		if (characterCameraMode.value !== 'follow') characterCameraMode.value = 'follow'
		if (camera) updateCharacterFollowCamera(0, camera, true)
		refreshCharacterControllerAnimationRuntimeEntries(); refreshCharacterPathFollowRuntimeEntries()
	} else {
		const driveResult = startVehicleDriveMode(buildDefaultSteerDriveEvent(snapshot.mainNodeId))
		if (!driveResult.success) return false
	}
	latestControlNodeRestoreSnapshot = null
	succeeded = true
	return true
	} finally {
		await finishControlNodeTransition(succeeded)
	}
}

async function switchControlNodeRuntimePrefab(
	event: Extract<BehaviorRuntimeEvent, { type: 'control-node-switch' }>,
): Promise<boolean> {
	if (runtimePrefabControlSwitchInFlight || !currentDocument || !scene || !rootGroup) return false
	const assetId = event.prefabAssetId?.trim() ?? ''
	if (!assetId) return false
	runtimePrefabControlSwitchInFlight = true
	beginControlNodeTransition(event.transitionPreset)
	let succeeded = false
	resetCharacterControlInputs()
	resetVehicleDriveInputs()
	// stopVehicleDriveMode clears vehicleDriveState synchronously. Preserve the
	// currently driven node before stopping so it remains the switch's main node.
	const activeVehicleNodeId = vehicleDriveState.active ? vehicleDriveState.nodeId : null
	if (vehicleDriveState.active) stopVehicleDriveMode({ resolution: { type: 'abort', message: 'Control node is initializing.' }, preserveCamera: true })
	try {
		const existing = latestControlNodeRestoreSnapshot
		const mainNodeId = existing?.mainNodeId ?? activeVehicleNodeId ?? resolveControlNodeSwitchTargetNodeId()
		const currentNodeId = existing?.temporaryNodeId ?? activeVehicleNodeId ?? resolveControlNodeSwitchTargetNodeId()
		if (!mainNodeId || !currentNodeId) return false
		const mainNode = mainNodeId ? resolveNodeById(mainNodeId) : null
		const currentObject = currentNodeId ? nodeObjectMap.get(currentNodeId) ?? null : null
		if (!mainNode || !currentObject) return false
		const resolvedMainNodeId = mainNodeId
		const resolvedCurrentNodeId = currentNodeId
		const binding = resolveSteerBindingByTargetNodeId(currentDocument, resolvedCurrentNodeId)
		if (!binding) return false
		const raw = await loadTextAssetContent(assetId)
		if (!raw) return false
		const instanced = await instantiateRuntimePrefabControlSwitchInstance(raw, {
			buildOptions: async (runtimeDocument) => {
				const localOverrides = await buildPreviewLocalAssetOverrides(runtimeDocument)
				const options: SceneGraphBuildOptions = {
					serverAssetBaseUrl: readServerDownloadBaseUrl(),
					deviceProfileId: activeScenePreviewDeviceProfileId,
					houseRigEnvironmentMap: resolveHouseRigEnvironmentMap(),
					materialFactoryOptions: { hdrLoader: rgbeLoader },
				}
				const merged = mergePreviewAssetOverrides(activeScenePackageAssetOverrides, Object.keys(localOverrides).length ? localOverrides : undefined)
				if (merged) options.assetOverrides = merged
				return options
			},
			createResourceCache: ensureEditorResourceCache,
			buildSceneGraph,
			prepareClonedRoot: (root) => {
				const position = new THREE.Vector3(); const rotation = new THREE.Quaternion()
				currentObject.getWorldPosition(position); currentObject.getWorldQuaternion(rotation)
				const switchRotation = resolveControlNodeSwitchQuaternion(currentObject, resolveNodeById(resolvedCurrentNodeId), root)
				const euler = new THREE.Euler().setFromQuaternion(switchRotation, 'XYZ')
				root.position = { x: position.x, y: position.y, z: position.z }
				root.rotation = { x: euler.x, y: euler.y, z: euler.z }
			},
		})
	if (!instanced?.cloned.root.id) return false
		const effectiveNode = instanced.cloned.root; const effectiveNodeId = effectiveNode.id
		if (!effectiveNodeId) return false
		const resolvedEffectiveNodeId = effectiveNodeId
		const isCharacter = event.targetType === 'character'
		if (isCharacter ? !resolveCharacterControllerComponent(effectiveNode) : !resolveVehicleComponent(effectiveNode)) return false
		transferSceneActorAutoTourComponent(
			mainNode,
			findFirstSceneActorNode(effectiveNode, isCharacter ? 'character' : 'vehicle') ?? effectiveNode,
		)
		if (!existing) {
			latestControlNodeRestoreSnapshot = {
				targetType: binding.steerProps.targetType, mainNodeId: resolvedMainNodeId, temporaryNodeId: resolvedEffectiveNodeId,
				mainVisible: nodeObjectMap.get(resolvedMainNodeId)?.visible !== false,
				componentEnabled: setControlNodeComponentEnabled(mainNode, false),
			}
		} else if (existing.temporaryNodeId) {
			removeSceneNodeById(currentDocument.nodes, existing.temporaryNodeId)
			removeNodeSubtree(existing.temporaryNodeId)
		}
		const mainObject = nodeObjectMap.get(resolvedMainNodeId) ?? null
		if (mainObject) mainObject.visible = false
		currentDocument.nodes = [...(currentDocument.nodes ?? []), effectiveNode]
		ensureSceneActorAutoTourComponents(currentDocument)
		scene.add(instanced.sceneRootObject); registerSubtree(instanced.sceneRootObject); rebuildPreviewNodeMap(currentDocument)
		binding.steerComponent.props = clampSteerComponentProps({ ...binding.steerComponent.props, targetType: event.targetType, targetNodeId: resolvedEffectiveNodeId })
		syncSteerBindingIndexForNode(binding.steerNode); attachControlNodePrefabMetadata(effectiveNode, assetId)
		latestControlNodeRestoreSnapshot!.temporaryNodeId = effectiveNodeId
		await syncPhysicsBodiesForDocument(currentDocument)
		if (isCharacter) {
			pendingDefaultCharacterControlNodeId.value = effectiveNodeId; resetCharacterControlInputs(); resetProtagonistPoseState()
			refreshCharacterControllerAnimationRuntimeEntries(); refreshCharacterPathFollowRuntimeEntries()
		} else {
			const driveResult = startVehicleDriveMode(buildDefaultSteerDriveEvent(effectiveNodeId))
			if (!driveResult.success) return false
		}
		refreshAnimations()
		refreshSkinRuntime()
		succeeded = true
		return true
	} catch (error) {
		console.warn('[ScenePreview][RuntimePrefabSwitch] failed', error); return false
	} finally {
		await finishControlNodeTransition(succeeded)
		runtimePrefabControlSwitchInFlight = false
	}
}

async function ensureLanternText(assetId: string): Promise<void> {
	const trimmed = assetId.trim()
	if (!trimmed.length) {
		return
	}
	if (lanternTextPromises.has(trimmed)) {
		await lanternTextPromises.get(trimmed)
		return
	}
	const promise = (async () => {
		const state = getLanternTextState(trimmed)
		state.loading = true
		state.error = null
		try {
			const text = await loadTextAssetContent(trimmed)
			if (text == null) {
				throw new Error('Unable to load text asset content')
			}
			state.text = text
		} catch (error) {
			state.error = (error as Error).message ?? 'Failed to load text asset'
			state.text = ''
		} finally {
			state.loading = false
			lanternTextPromises.delete(trimmed)
		}
	})()
	lanternTextPromises.set(trimmed, promise)
	await promise
}

async function ensureLanternImage(assetId: string): Promise<void> {
	const trimmed = assetId.trim()
	if (!trimmed.length) {
		return
	}
	if (lanternImagePromises.has(trimmed)) {
		await lanternImagePromises.get(trimmed)
		return
	}
	const promise = (async () => {
		const state = getLanternImageState(trimmed)
		state.loading = true
		state.error = null
		try {
			const resolved = await resolveAssetUrlFromCache(trimmed)
			if (!resolved) {
				throw new Error('Unable to resolve image asset')
			}
			state.url = resolved.url
		} catch (error) {
			state.error = (error as Error).message ?? 'Failed to load image asset'
			state.url = null
		} finally {
			state.loading = false
			lanternImagePromises.delete(trimmed)
		}
	})()
	lanternImagePromises.set(trimmed, promise)
	await promise
}

function closeLanternOverlay(resolution?: BehaviorEventResolution): void {
	const token = lanternEventToken.value
	resetLanternOverlay()
	closeLanternImageFullscreen()
	if (token && resolution) {
		resolveBehaviorToken(token, resolution)
	}
}

function presentLanternSlides(event: Extract<BehaviorRuntimeEvent, { type: 'lantern' }>): void {
	const slides = normalizeLanternSlides(event.params?.slides)
	if (!slides.length) {
		resolveBehaviorToken(event.token, { type: 'continue' })
		return
	}
	if (lanternEventToken.value && lanternEventToken.value !== event.token) {
		closeLanternOverlay({ type: 'abort', message: 'Lantern event replaced' })
	}
	lanternSlides.value = slides
	lanternActiveSlideIndex.value = 0
	lanternEventToken.value = event.token
	lanternOverlayVisible.value = true
}

function showPreviousLanternSlide(): void {
	if (lanternActiveSlideIndex.value > 0) {
		lanternActiveSlideIndex.value -= 1
	}
}

function showNextLanternSlide(): void {
	if (lanternActiveSlideIndex.value < lanternSlides.value.length - 1) {
		lanternActiveSlideIndex.value += 1
	}
}

function confirmLanternOverlay(): void {
	closeLanternOverlay({ type: 'continue' })
}

function cancelLanternOverlay(): void {
	if (isLanternViewerOpen()) {
		closeLanternImageFullscreen()
		return
	}
	closeLanternOverlay({ type: 'abort', message: 'User dismissed lantern slides' })
}

function presentBehaviorBubble(event: Extract<BehaviorRuntimeEvent, { type: 'show-bubble' }>) {
	const repeatKey = buildBehaviorBubbleSeenKey(event)
	if (!event.params.repeat && behaviorBubbleSeenKeys.has(repeatKey)) {
		resolveBehaviorToken(event.token, { type: 'continue' })
		return
	}
	if (!canPresentBehaviorBubble(event)) {
		resolveBehaviorToken(event.token, { type: 'continue' })
		return
	}
	dismissBehaviorBubble({ type: 'continue' })
	const fallbackMessage = typeof event.params.content === 'string' ? event.params.content : ''
	behaviorBubbleToken.value = event.token
	behaviorBubbleTransient.value = false
	behaviorBubbleMessage.value = fallbackMessage
	behaviorBubbleEyebrow.value = ''
	behaviorBubbleTitle.value = ''
	behaviorBubbleStatus.value = ''
	behaviorBubbleVariant.value = event.params.styleVariant
	behaviorBubbleAnimation.value = event.params.animationPreset
	behaviorBubbleAnchorMode.value = event.params.anchorMode
	behaviorBubbleOffsetX.value = event.params.screenOffsetX
	behaviorBubbleOffsetY.value = event.params.screenOffsetY
	const contentAssetId = typeof event.params.contentAssetId === 'string' ? event.params.contentAssetId.trim() : ''
	if (contentAssetId) {
		void loadBehaviorBubbleContent(contentAssetId, event.token, fallbackMessage)
	}
	const showBubble = () => {
		if (behaviorBubbleToken.value !== event.token) {
			return
		}
		behaviorBubbleVisible.value = true
		if (!event.params.repeat) {
			behaviorBubbleSeenKeys.add(repeatKey)
		}
		const durationMs = Math.max(0, event.params.durationSeconds ?? 0) * 1000
		if (durationMs <= 0) {
			dismissBehaviorBubble({ type: 'continue' })
			return
		}
		behaviorBubbleDismissTimer = window.setTimeout(() => {
			if (behaviorBubbleToken.value === event.token) {
				dismissBehaviorBubble({ type: 'continue' })
			}
		}, durationMs)
	}
	const delayMs = Math.max(0, event.params.delaySeconds ?? 0) * 1000
	if (delayMs <= 0) {
		showBubble()
		return
	}
	behaviorBubbleDelayTimer = window.setTimeout(() => {
		behaviorBubbleDelayTimer = null
		showBubble()
	}, delayMs)
}

function presentTransientBehaviorBubble(options: {
	message: string
	eyebrow: string
	title: string
	status: string
	durationSeconds: number
}) {
	dismissBehaviorBubble({ type: 'continue' })
	const trimmedMessage = typeof options.message === 'string' ? options.message.trim() : ''
	const normalizedDuration = Number.isFinite(options.durationSeconds) ? Math.max(0, options.durationSeconds) : 0
	if (!trimmedMessage || normalizedDuration <= 0) {
		return
	}
	behaviorBubbleToken.value = null
	behaviorBubbleTransient.value = true
	behaviorBubbleMessage.value = trimmedMessage
	behaviorBubbleEyebrow.value = options.eyebrow.trim()
	behaviorBubbleTitle.value = options.title.trim()
	behaviorBubbleStatus.value = options.status.trim()
	behaviorBubbleVariant.value = 'success'
	behaviorBubbleAnimation.value = 'float'
	behaviorBubbleAnchorMode.value = 'screenFixed'
	behaviorBubbleOffsetX.value = 0
	behaviorBubbleOffsetY.value = 0
	behaviorBubbleVisible.value = true
	behaviorBubbleDismissTimer = window.setTimeout(() => {
		if (behaviorBubbleVisible.value && behaviorBubbleToken.value == null) {
			dismissBehaviorBubble()
		}
	}, normalizedDuration * 1000)
}

function presentBehaviorAlert(event: Extract<BehaviorRuntimeEvent, { type: 'show-alert' }>) {
	clearBehaviorAlert()
	behaviorAlertToken.value = event.token
	const legacyParams = event.params as typeof event.params & { title?: string; message?: string }
	const rawLegacyTitle = typeof legacyParams.title === 'string' ? legacyParams.title : ''
	const normalizedTitle = rawLegacyTitle ? rawLegacyTitle.trim() : ''
	behaviorAlertTitle.value = normalizedTitle || 'Notice'
	const legacyMessage = typeof legacyParams.message === 'string' ? legacyParams.message : ''
	const messageFallback = event.params.content ?? legacyMessage ?? ''
	behaviorAlertMessage.value = messageFallback
	const paramsWithAsset = event.params as typeof event.params & { contentAssetId?: string | null }
	const contentAssetId = typeof paramsWithAsset.contentAssetId === 'string' ? paramsWithAsset.contentAssetId.trim() : ''
	if (contentAssetId) {
		void loadBehaviorAlertContent(contentAssetId, event.token, messageFallback)
	}
	behaviorAlertShowConfirm.value = event.params.showConfirm ?? true
	behaviorAlertShowCancel.value = event.params.showCancel ?? false
	behaviorAlertConfirmText.value = (event.params.confirmText ?? 'Confirm') || 'Confirm'
	behaviorAlertCancelText.value = (event.params.cancelText ?? 'Cancel') || 'Cancel'
	if (!behaviorAlertShowConfirm.value && !behaviorAlertShowCancel.value) {
		resolveBehaviorToken(event.token, { type: 'continue' })
		return
	}
	behaviorAlertVisible.value = true
}

async function loadBehaviorAlertContent(assetId: string, token: string, fallback: string): Promise<void> {
	try {
		const text = await loadTextAssetContent(assetId)
		if (behaviorAlertToken.value !== token) {
			return
		}
		behaviorAlertMessage.value = text ?? fallback
	} catch (error) {
		console.warn('[ScenePreview] Failed to load alert text asset', error)
		if (behaviorAlertToken.value === token) {
			behaviorAlertMessage.value = fallback
		}
	}
}

function confirmBehaviorAlert() {
	const token = behaviorAlertToken.value
	clearBehaviorAlert()
	if (!token) {
		return
	}
	const followUps = resolveBehaviorEvent(token, { type: 'continue' })
	processBehaviorEvents(followUps)
}

function cancelBehaviorAlert() {
	const token = behaviorAlertToken.value
	clearBehaviorAlert()
	if (!token) {
		return
	}
	const followUps = resolveBehaviorEvent(token, { type: 'abort', message: 'User cancelled alert' })
	processBehaviorEvents(followUps)
}

function dismissBehaviorAlert() {
	clearBehaviorAlert()
}

function processBehaviorEvents(events: BehaviorRuntimeEvent[] | BehaviorRuntimeEvent | null | undefined) {
	if (!events) {
		return
	}
	const list = Array.isArray(events) ? events : [events]
	list.forEach((entry) => {
		if (
			entry.type.startsWith('camera')
			|| entry.type.startsWith('sequence-')
			|| entry.type === 'set-camera-from-node'
			|| entry.type === 'move-to'
			|| entry.type === 'play-animation'
			|| entry.type === 'stop-animation'
			|| entry.type === 'lock-character-and-move'
			|| entry.type === 'trigger-behavior'
		) {
			const eventDetails = entry as {
				nodeId?: string
				behaviorId?: string | null
				targetNodeId?: string
				action?: string
			}
			recordCameraDebug('behavior-event', {
				eventType: entry.type,
				nodeId: eventDetails.nodeId ?? null,
				behaviorId: eventDetails.behaviorId ?? null,
				targetNodeId: eventDetails.targetNodeId ?? null,
				action: eventDetails.action ?? null,
				state: buildCameraRecoveryDebugState(),
			})
		}
		handleBehaviorRuntimeEvent(entry)
	})
}

function resolveBehaviorToken(token: string, resolution: BehaviorEventResolution) {
	const followUps = resolveBehaviorEvent(token, resolution)
	processBehaviorEvents(followUps)
}

function clearDelayTimer(token: string) {
	const handle = activeBehaviorDelayTimers.get(token)
	if (handle != null) {
		window.clearTimeout(handle)
		activeBehaviorDelayTimers.delete(token)
	}
}

function stopBehaviorAnimation(token: string) {
	const cancel = activeBehaviorAnimations.get(token)
	if (!cancel) {
		releaseCharacterControllerBehaviorOverride(token)
		releaseCharacterBehaviorPoseLock(token)
		return
	}
	try {
		cancel()
	} finally {
		activeBehaviorAnimations.delete(token)
	}
}

function buildBehaviorSoundInstanceKey(event: Extract<BehaviorRuntimeEvent, { type: 'play-sound' }>): string {
	const explicitKey = event.params.instanceKey?.trim()
	if (explicitKey) {
		return `${event.nodeId}:${explicitKey}`
	}
	return `${event.nodeId}:${event.behaviorSequenceId}:${event.behaviorId}`
}

function randomBetween(min: number, max: number): number {
	if (max <= min) {
		return min
	}
	return min + Math.random() * (max - min)
}

function buildBehaviorSoundObject(
	event: Extract<BehaviorRuntimeEvent, { type: 'play-sound' }>,
	buffer: AudioBuffer,
): THREE.Audio | THREE.PositionalAudio | null {
	const activeListener = listener
	if (!activeListener) {
		return null
	}
	if (!event.params.spatial) {
		const sound = new THREE.Audio(activeListener)
		sound.setBuffer(buffer)
		return sound
	}
	const targetNodeId = event.targetNodeId ?? event.nodeId
	const targetObject = targetNodeId ? nodeObjectMap.get(targetNodeId) ?? null : null
	if (!targetObject) {
		return null
	}
	const sound = new THREE.PositionalAudio(activeListener)
	sound.setBuffer(buffer)
	sound.setDistanceModel('inverse')
	sound.setRefDistance(1)
	sound.setMaxDistance(100000)
	sound.setRolloffFactor(0)
	targetObject.add(sound)
	return sound
}

function createBehaviorSoundDistanceGainNode(
	sound: THREE.Audio | THREE.PositionalAudio,
	activeListener: THREE.AudioListener,
): GainNode | null {
	const listenerInput = typeof activeListener.getInput === 'function'
		? activeListener.getInput()
		: null
	if (!listenerInput) {
		return null
	}
	const distanceGainNode = sound.context.createGain()
	distanceGainNode.gain.value = 1
	try {
		sound.gain.disconnect()
	} catch {
		// ignore disconnect errors for partially initialized nodes
	}
	sound.gain.connect(distanceGainNode)
	distanceGainNode.connect(listenerInput)
	return distanceGainNode
}

function computeBehaviorSoundDistanceMeters(instance: BehaviorSoundInstance): number | null {
	if (!instance.params.spatial || !camera) {
		return instance.params.spatial ? null : 0
	}
	const targetObject = instance.targetNodeId ? nodeObjectMap.get(instance.targetNodeId) ?? null : null
	if (!targetObject) {
		return null
	}
	const targetPoint = resolvePlaySoundSourcePoint(targetObject, camera.position, behaviorSoundDistanceScratch)
	if (!targetPoint) {
		return null
	}
	return camera.position.distanceTo(targetPoint)
}

function updateBehaviorSoundDistanceGain(instance: BehaviorSoundInstance): void {
	if (!instance.distanceGainNode || !instance.sound || instance.stopped) {
		return
	}
	instance.distanceGainNode.gain.value = computePlaySoundDistanceGain(
		instance.params,
		computeBehaviorSoundDistanceMeters(instance),
	)
}

function applyBehaviorSoundEnvelope(
	sound: THREE.Audio | THREE.PositionalAudio,
	params: Extract<BehaviorRuntimeEvent, { type: 'play-sound' }>['params'],
): void {
	const desiredVolume = Math.min(1, Math.max(0, params.volume))
	const now = sound.context.currentTime
	const gain = sound.gain.gain
	gain.cancelScheduledValues(now)
	if (params.fadeInSeconds > 0) {
		gain.setValueAtTime(0, now)
		gain.linearRampToValueAtTime(desiredVolume, now + params.fadeInSeconds)
	} else {
		gain.setValueAtTime(desiredVolume, now)
	}
	sound.setPlaybackRate(params.playbackRate)
	if (typeof sound.setDetune === 'function') {
		sound.setDetune(params.detuneCents)
	}
}

function triggerBehaviorSoundFadeOut(instance: BehaviorSoundInstance): void {
	if (!instance.sound || instance.params.fadeOutSeconds <= 0) {
		return
	}
	const now = instance.sound.context.currentTime
	const gain = instance.sound.gain.gain
	gain.cancelScheduledValues(now)
	gain.setValueAtTime(gain.value, now)
	gain.linearRampToValueAtTime(0, now + instance.params.fadeOutSeconds)
}

function scheduleBehaviorSoundStop(key: string, instance: BehaviorSoundInstance): void {
	if (instance.params.durationSeconds <= 0) {
		return
	}
	const fadeOutDelayMs = Math.max(0, (instance.params.durationSeconds - instance.params.fadeOutSeconds) * 1000)
	const stopDelayMs = Math.max(0, instance.params.durationSeconds * 1000)
	if (instance.params.fadeOutSeconds > 0) {
		instance.intervalTimer = window.setTimeout(() => {
			const current = activeBehaviorSounds.get(key)
			if (!current || current.stopped) {
				return
			}
			triggerBehaviorSoundFadeOut(current)
		}, fadeOutDelayMs)
	}
	instance.stopTimer = window.setTimeout(() => {
		disposeBehaviorSoundInstance(key, instance.onFinish ? { type: 'continue' } : null)
	}, stopDelayMs)
}

function attachBehaviorSoundCompletion(
	key: string,
	instance: BehaviorSoundInstance,
	sound: THREE.Audio | THREE.PositionalAudio,
	onEnded?: () => void,
): void {
	const source = sound.source as AudioBufferSourceNode | null
	if (!source) {
		return
	}
	const previousOnEnded = source.onended
	source.onended = (endedEvent) => {
		if (typeof previousOnEnded === 'function') {
			previousOnEnded.call(source, endedEvent)
		}
		onEnded?.()
		if (instance.stopped) {
			return
		}
		disposeBehaviorSoundInstance(key, instance.onFinish ? { type: 'continue' } : null)
	}
}

async function playBehaviorSoundEvent(event: Extract<BehaviorRuntimeEvent, { type: 'play-sound' }>): Promise<void> {
	const assetId = event.params.assetId?.trim() ?? ''
	if (!assetId.length) {
		if (event.token) {
			resolveBehaviorToken(event.token, { type: 'fail', message: 'Sound asset not configured.' })
		}
		return
	}
	const activeListener = listener
	if (!activeListener) {
		if (event.token) {
			resolveBehaviorToken(event.token, { type: 'fail', message: 'Audio listener unavailable.' })
		}
		return
	}
	try {
		if (activeListener.context.state === 'suspended') {
			await activeListener.context.resume()
		}
	} catch (error) {
		console.warn('[ScenePreview] Failed to resume audio context', error)
	}
	const buffer = await loadBehaviorAudioBuffer(assetId)
	if (!buffer) {
		if (event.token) {
			resolveBehaviorToken(event.token, { type: 'fail', message: 'Unable to load sound asset.' })
		}
		return
	}
	const key = buildBehaviorSoundInstanceKey(event)
	disposeBehaviorSoundInstance(key, null)
	const instance: BehaviorSoundInstance = {
		key,
		params: event.params,
		targetNodeId: event.targetNodeId,
		sound: null,
		distanceGainNode: null,
		startTimer: null,
		stopTimer: null,
		intervalTimer: null,
		onFinish: event.token ? (resolution) => resolveBehaviorToken(event.token!, resolution) : null,
		stopped: false,
		startedAt: performance.now(),
	}
	activeBehaviorSounds.set(key, instance)
	const beginPlayback = () => {
		const current = activeBehaviorSounds.get(key)
		if (!current || current.stopped) {
			return
		}
		const sound = buildBehaviorSoundObject(event, buffer)
		if (!sound) {
			disposeBehaviorSoundInstance(key, current.onFinish ? { type: 'fail', message: 'Sound target node unavailable.' } : null)
			return
		}
		current.sound = sound
		current.distanceGainNode = event.params.spatial ? createBehaviorSoundDistanceGainNode(sound, activeListener) : null
		updateBehaviorSoundDistanceGain(current)
		sound.setLoop(event.params.playbackMode === 'loop')
		applyBehaviorSoundEnvelope(sound, event.params)
		if (event.params.playbackMode === 'interval') {
			attachBehaviorSoundCompletion(key, current, sound, () => {
				const latest = activeBehaviorSounds.get(key)
				if (!latest || latest.stopped) {
					return
				}
				detachBehaviorSoundDistanceGain(latest)
				detachBehaviorSound(latest.sound)
				latest.sound = null
				const delaySeconds = randomBetween(latest.params.minIntervalSeconds, latest.params.maxIntervalSeconds)
				latest.intervalTimer = window.setTimeout(() => {
					void playBehaviorSoundEvent({ ...event, token: undefined, params: latest.params })
				}, delaySeconds * 1000)
				activeBehaviorSounds.delete(key)
			})
		} else if (event.params.playbackMode === 'once') {
			attachBehaviorSoundCompletion(key, current, sound)
		}
		sound.play()
		scheduleBehaviorSoundStop(key, current)
		if (event.params.playbackMode === 'loop' && !current.onFinish) {
			return
		}
		if (event.params.playbackMode !== 'once' && current.onFinish) {
			const finish = current.onFinish
			current.onFinish = null
			finish({ type: 'continue' })
		}
	}
	if (event.params.startDelaySeconds > 0) {
		instance.startTimer = window.setTimeout(beginPlayback, event.params.startDelaySeconds * 1000)
		if (event.params.playbackMode !== 'once' && instance.onFinish) {
			const finish = instance.onFinish
			instance.onFinish = null
			finish({ type: 'continue' })
		}
		return
	}
	beginPlayback()
}

function handlePlaySoundEvent(event: Extract<BehaviorRuntimeEvent, { type: 'play-sound' }>) {
	const key = buildBehaviorSoundInstanceKey(event)
	if (event.params.command === 'stop') {
		disposeBehaviorSoundInstance(key, null)
		return
	}
	void playBehaviorSoundEvent(event)
}

function flushParticleRuntimeCommands(): void {
	if (!pendingParticleRuntimeCommands.length) {
		return
	}
	const pending = pendingParticleRuntimeCommands.splice(0, pendingParticleRuntimeCommands.length)
	pending.forEach(({ nodeId, command }) => {
		const object = nodeObjectMap.get(nodeId)
		if (!object) {
			return
		}
		const registry = object.userData?.[PARTICLE_SYSTEM_RUNTIME_REGISTRY_KEY] as Record<string, unknown> | undefined
		if (!registry || !Object.keys(registry).length) {
			return
		}
		applyParticleRuntimeCommand(registry as any, {
			type: command.type,
			componentId: command.componentId ?? null,
			emitterId: command.emitterId ?? null,
			count: command.count,
			restart: command.restart,
			softStop: command.softStop,
		} as any)
	})
}

function resetAnimationControllers(): void {
	Array.from(activeBehaviorAnimations.entries()).forEach(([token, cancel]) => {
		try {
			cancel()
		} catch (error) {
			console.warn('[ScenePreview] Failed to cancel behavior animation', error)
		} finally {
			activeBehaviorAnimations.delete(token)
		}
	})
	clearCharacterBehaviorPoseExitStates()
	characterPoseLockRuntime.clear()
	characterControllerAnimationRuntime.clear()
	characterAutoTourRuntime.clear()
	activeCharacterAutoTourNodeIds.clear()
	characterPlayerControlNodeIdOverride.value = null
	nodeAnimationRuntime.listMixers().forEach((mixer) => {
		try {
			mixer.stopAllAction()
			const root = mixer.getRoot()
			if (root) {
				mixer.uncacheRoot(root)
			}
		} catch (error) {
			console.warn('[ScenePreview] Failed to reset animation mixer', error)
		}
	})
	nodeAnimationRuntime.reset()
}

function restartDefaultAnimation(nodeId: string): void {
	nodeAnimationRuntime.restoreDefaultNodeAnimation(nodeId)
}

function resolveNodeFocusPoint(nodeId: string | null, fallback: THREE.Vector3): THREE.Vector3 | null {
	if (!nodeId) {
		return null
	}
	const object = nodeObjectMap.get(nodeId)
	if (!object) {
		return null
	}
	tempBox.setFromObject(object)
	if (!Number.isFinite(tempBox.min.x) || !Number.isFinite(tempBox.max.x)) {
		object.getWorldPosition(fallback)
		return fallback
	}
	tempBox.getCenter(fallback)
	return fallback
}

function resolveNodeAnchorPoint(nodeId: string | null, fallback: THREE.Vector3): THREE.Vector3 | null {
	if (!nodeId) {
		return null
	}
	const object = nodeObjectMap.get(nodeId)
	if (!object) {
		return null
	}
	object.getWorldPosition(fallback)
	return fallback
}

function resetProtagonistPoseState() {
	protagonistPoseSynced = false
}

function resetCharacterControlInputs(): void {
	characterAuthorityInput.moveX = 0
	characterAuthorityInput.moveZ = 0
	characterAuthorityInput.turn = 0
	characterAuthorityInput.jump = false
	characterAuthorityInput.gait = 'analog'
	characterAuthorityInput.crouch = false
	characterAuthorityInput.interact = false
	characterKeyState.forward = false
	characterKeyState.backward = false
	characterKeyState.left = false
	characterKeyState.right = false
	characterKeyState.jump = false
	characterKeyState.run = false
	characterKeyState.crouch = false
	characterKeyState.interact = false
	characterInputJumpLatch = false
	characterDesiredInputYaw = null
	characterResolvedInputYaw = null
	characterInputYawInitialized = false
	characterInputYawNodeId = null
	resetScenePreviewCharacterPad()
}

function resetScenePreviewCharacterPad(): void {
	characterPadInput.active = false
	characterPadInput.pointerId = -1
	characterPadInput.rawX = 0
	characterPadInput.rawY = 0
	characterPadInput.startedAtMs = 0
	characterPadInput.moved = false
}

function resetCharacterFollowCameraState(): void {
	if (characterCameraFollowNodeId) {
		cameraOffsetOverrides.delete(characterCameraFollowNodeId)
	}
	characterCameraFollowNodeId = null
	characterCameraFollowPlacementCache.nodeId = null
	characterCameraFollowPlacementCache.objectUuid = null
	characterCameraFollowPlacementCache.placement = null
	characterFollowGroundNormalScratch.set(0, 1, 0)
	resetCameraFollowState(characterFollowCameraState)
	resetFollowCameraMotionState(characterFollowCameraMotionState)
	characterCameraZoneRuntime.reset()
	characterCameraBlockerSource.reset()
	characterCameraObstacleConstraint.reset()
	resetCharacterNavigationControllerState(characterNavigationControllerState, characterInputYaw)
	resetCameraPoseTransitionState(characterGuideArrivalCameraHandoff)
}

function resolveDefaultControlledCharacterNodeId(): string | null {
	const overrideNodeId = characterPlayerControlNodeIdOverride.value
	if (overrideNodeId && resolveCharacterControllerComponent(resolveNodeById(overrideNodeId))) {
		return overrideNodeId
	}
	return resolveDefaultCharacterSteerNodeId(currentDocument)
}

function resolveDefaultControlledCharacterComponentProps(): CharacterControllerComponentProps | null {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		return null
	}
	return clampCharacterControllerComponentProps(resolveCharacterControllerComponent(resolveNodeById(controlledNodeId))?.props ?? null)
}

function resolveCameraOffsetTargetNodeId(): string | null {
	if (vehicleDriveState.active && vehicleDriveState.nodeId) {
		return vehicleDriveState.nodeId
	}
	return resolveDefaultControlledCharacterNodeId()
}

type CameraOffsetTransitionState = {
	distance: number
	height: number
	targetDistance: number
	targetHeight: number
	frontBlend: number
	targetFrontBlend: number
	kind: 'offset' | 'restore'
}

const CAMERA_OFFSET_TRANSITION_SPEED = 9
const cameraOffsetOverrides = new Map<string, CameraOffsetTransitionState>()

function resolveBaseCameraOffsetForNode(nodeId: string): { distance: number; height: number } | null {
	const node = resolveNodeById(nodeId)
	if (!node) {
		return null
	}
	const vehicleComponent = resolveVehicleComponent(node)
	if (vehicleComponent) {
		const props = clampVehicleComponentProps(vehicleComponent.props ?? null)
		return {
			distance: props.cameraFollowDistance,
			height: props.cameraFollowHeight,
		}
	}
	const characterComponent = resolveCharacterControllerComponent(node)
	if (characterComponent) {
		const props = clampCharacterControllerComponentProps(characterComponent.props ?? null)
		return {
			distance: props.cameraFollowDistance,
			height: props.cameraFollowHeight,
		}
	}
	return null
}

function resolveCameraOffsetOverride(nodeId: string) {
	const state = cameraOffsetOverrides.get(nodeId)
	if (!state) {
		return null
	}
	return {
		distance: state.distance,
		height: state.height,
		frontBlend: state.frontBlend,
	}
}

function resolveTransientCameraOffsetOverride(nodeId: string) {
	const state = cameraOffsetOverrides.get(nodeId)
	if (!state) {
		return null
	}
	return {
		distance: state.distance,
		height: state.height,
		frontBlend: state.frontBlend,
	}
}

function captureCameraOffsetSnapshot(nodeId: string): WatchRestoreCameraOffsetSnapshot | null {
	const state = cameraOffsetOverrides.get(nodeId)
	return state ? { ...state } : null
}

function restoreCameraOffsetSnapshot(
	nodeId: string,
	snapshot: WatchRestoreCameraOffsetSnapshot,
): void {
	cameraOffsetOverrides.set(nodeId, { ...snapshot })
}

function setCameraOffsetOverride(
	nodeId: string,
	distance: number,
	height: number,
	cameraFront = false,
	immediate = false,
): void {
	const targetNodeId = nodeId.trim()
	if (!targetNodeId) {
		return
	}
	const base = cameraOffsetOverrides.get(targetNodeId)
		?? resolveBaseCameraOffsetForNode(targetNodeId)
	if (!base) {
		return
	}
	const targetDistance = Math.max(0.1, distance)
	const targetHeight = Math.max(0, height)
	const targetFrontBlend = cameraFront ? 1 : 0
	const existing = cameraOffsetOverrides.get(targetNodeId)
	cameraOffsetOverrides.set(targetNodeId, {
		distance: immediate ? targetDistance : base.distance,
		height: immediate ? targetHeight : base.height,
		targetDistance,
		targetHeight,
		frontBlend: immediate ? targetFrontBlend : existing?.frontBlend ?? 0,
		targetFrontBlend,
		kind: 'offset',
	})
}

function clearCameraOffsetOverride(nodeId: string): void {
	const targetNodeId = nodeId.trim()
	if (!targetNodeId) {
		return
	}
	const base = resolveBaseCameraOffsetForNode(targetNodeId)
	if (!base) {
		cameraOffsetOverrides.delete(targetNodeId)
		return
	}
	const current = cameraOffsetOverrides.get(targetNodeId)
	cameraOffsetOverrides.set(targetNodeId, {
		distance: current?.distance ?? base.distance,
		height: current?.height ?? base.height,
		targetDistance: base.distance,
		targetHeight: base.height,
		frontBlend: current?.frontBlend ?? 0,
		targetFrontBlend: 0,
		kind: 'restore',
	})
}

function advanceCameraOffsetOverrides(deltaSeconds: number): void {
	if (deltaSeconds <= 0 || cameraOffsetOverrides.size === 0) {
		return
	}
	const alpha = computeFollowLerpAlpha(deltaSeconds, CAMERA_OFFSET_TRANSITION_SPEED)
	cameraOffsetOverrides.forEach((state, nodeId) => {
		state.distance = THREE.MathUtils.lerp(state.distance, state.targetDistance, alpha)
		state.height = THREE.MathUtils.lerp(state.height, state.targetHeight, alpha)
		state.frontBlend = THREE.MathUtils.lerp(state.frontBlend, state.targetFrontBlend, alpha)
		if (
			Math.abs(state.distance - state.targetDistance) <= 0.001 &&
			Math.abs(state.height - state.targetHeight) <= 0.001 &&
			Math.abs(state.frontBlend - state.targetFrontBlend) <= 0.001
		) {
			state.distance = state.targetDistance
			state.height = state.targetHeight
			state.frontBlend = state.targetFrontBlend
			if (state.kind === 'restore') {
				cameraOffsetOverrides.delete(nodeId)
			}
		}
	})
}

function resolveAutoTourFollowCameraOffset(nodeId: string): THREE.Vector3 | null {
	const node = resolveNodeById(nodeId)
	if (!node) {
		return null
	}
	const override = resolveTransientCameraOffsetOverride(nodeId)
	if (override) {
		return resolveFollowCameraLocalOffset(
			autoTourCameraFollowOffsetScratch,
			override.distance,
			override.height,
			override.frontBlend,
		)
	}
	const vehicleComponent = resolveVehicleComponent(node)
	if (vehicleComponent) {
		const props = clampVehicleComponentProps(vehicleComponent.props ?? null)
		return resolveBackFollowCameraLocalOffset(
			autoTourCameraFollowOffsetScratch,
			props.cameraFollowDistance,
			props.cameraFollowHeight,
		)
	}
	const characterComponent = resolveCharacterControllerComponent(node)
	if (characterComponent) {
		const props = clampCharacterControllerComponentProps(characterComponent.props ?? null)
		return resolveBackFollowCameraLocalOffset(
			autoTourCameraFollowOffsetScratch,
			props.cameraFollowDistance,
			props.cameraFollowHeight,
		)
	}
	return null
}

function resolveAutoTourVehicleForwardWorld(
	nodeId: string,
	object: THREE.Object3D,
	target: THREE.Vector3,
): boolean {
	const instance = vehicleInstances.get(nodeId) ?? null
	const axisForward = instance?.axisForward ?? null
	if (!axisForward || axisForward.lengthSq() < 1e-8) {
		return false
	}

	return resolveVehicleVisualForwardWorld(object, axisForward, target, true)
}

function resolveAutoTourVehicleFollowSteeringInput(
	nodeId: string,
	forwardWorld: THREE.Vector3,
	vehicleWorldPosition: THREE.Vector3,
	deltaSeconds: number,
): number {
	if (deltaSeconds <= 0) {
		return 0
	}
	if (!autoTourCameraSteeringHasSample) {
		autoTourCameraSteeringLastAnchor.copy(vehicleWorldPosition)
		autoTourCameraSteeringLastForward.copy(forwardWorld)
		autoTourCameraSteeringHasSample = true
		return 0
	}
	autoTourCameraSteeringTravelScratch
		.copy(vehicleWorldPosition)
		.sub(autoTourCameraSteeringLastAnchor)
	const signedTravelDistance =
		autoTourCameraSteeringTravelScratch.x * forwardWorld.x
		+ autoTourCameraSteeringTravelScratch.z * forwardWorld.z
	const node = resolveNodeById(nodeId)
	const vehicleProps = clampVehicleComponentProps(resolveVehicleComponent(node)?.props ?? null)
	const steeringInput = resolveVehicleSteeringInputFromHeadingChange({
		previousForwardWorld: autoTourCameraSteeringLastForward,
		currentForwardWorld: forwardWorld,
		signedTravelDistance,
		wheelbaseMeters: vehicleProps.wheelbaseMeters,
		maxSteerRadians: THREE.MathUtils.degToRad(vehicleProps.maxSteerDegrees),
	})
	autoTourCameraSteeringLastAnchor.copy(vehicleWorldPosition)
	autoTourCameraSteeringLastForward.copy(forwardWorld)
	return steeringInput
}

function ensureAutoTourCameraObjectMetrics(
	nodeId: string,
	object: THREE.Object3D,
): {
	anchorLocal: THREE.Vector3
	width: number
	height: number
	length: number
} {
	const cached = autoTourCameraObjectMetricsByNodeId.get(nodeId)
	if (cached) {
		return cached
	}
	object.updateMatrixWorld(true)
	autoTourCameraFollowBox.makeEmpty()
	setBoundingBoxFromObject(object, autoTourCameraFollowBox)
	const fallback = getApproxDimensions(null)
	let metrics: {
		anchorLocal: THREE.Vector3
		width: number
		height: number
		length: number
	}
	if (autoTourCameraFollowBox.isEmpty()) {
		metrics = {
			anchorLocal: new THREE.Vector3(),
			width: fallback.width,
			height: fallback.height,
			length: fallback.length,
		}
	} else {
		const centerWorld = autoTourCameraFollowBox.getCenter(new THREE.Vector3())
		const anchorLocal = object.worldToLocal(centerWorld)
		const size = autoTourCameraFollowBox.getSize(new THREE.Vector3())
		metrics = {
			anchorLocal,
			width: Math.max(size.x, fallback.width),
			height: Math.max(size.y, fallback.height),
			length: Math.max(size.z, fallback.length),
		}
	}
	autoTourCameraObjectMetricsByNodeId.set(nodeId, metrics)
	return metrics
}

function resolveAutoTourCameraFollowAnchor(nodeId: string, object: THREE.Object3D): THREE.Vector3 {
	const metrics = ensureAutoTourCameraObjectMetrics(nodeId, object)
	object.updateMatrixWorld(true)
	// Keep a rigid local anchor. Recomputing the world AABB each frame includes
	// wheel spin and body pitch changes, which makes a rigid follow camera jitter.
	autoTourCameraFollowAnchorScratch.copy(metrics.anchorLocal)
	object.localToWorld(autoTourCameraFollowAnchorScratch)
	return autoTourCameraFollowAnchorScratch
}

function resolveAutoTourCameraObjectDimensions(
	nodeId: string,
	object: THREE.Object3D,
): {
	width: number
	height: number
	length: number
} {
	const metrics = ensureAutoTourCameraObjectMetrics(nodeId, object)
	return {
		width: metrics.width,
		height: metrics.height,
		length: metrics.length,
	}
}

function clearAutoTourCameraObjectMetrics(nodeId: string | null | undefined): void {
	if (nodeId) {
		autoTourCameraObjectMetricsByNodeId.delete(nodeId)
	}
}

function resetAutoTourCameraFollowState(): void {
	autoTourVehicleFollowCamera.reset()
	autoTourCameraSteeringHasSample = false
	autoTourCameraSteeringLastAnchor.set(0, 0, 0)
	autoTourCameraSteeringLastForward.set(0, 0, 0)
	autoTourCameraSteeringTravelScratch.set(0, 0, 0)
}

function findDefaultControlledCharacterObject(): THREE.Object3D | null {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		return null
	}
	const bindingNodeId = resolveCharacterControllerBindingNodeId(controlledNodeId)
	return bindingNodeId ? (nodeObjectMap.get(bindingNodeId) ?? null) : null
}

function resolveControlledCharacterForwardVector(target: THREE.Vector3): THREE.Vector3 {
	return resolveControlledCharacterMotionForwardAxis(target)
}

function resolveCharacterFollowPlacement(
	nodeId: string,
	object: THREE.Object3D | null,
): CameraFollowPlacement {
	const objectUuid = object?.uuid ?? null
	if (
		characterCameraFollowPlacementCache.placement
		&& characterCameraFollowPlacementCache.nodeId === nodeId
		&& characterCameraFollowPlacementCache.objectUuid === objectUuid
	) {
		return {
			distance: characterCameraFollowPlacementCache.placement.distance,
			heightOffset: characterCameraFollowPlacementCache.placement.heightOffset,
			targetLift: characterCameraFollowPlacementCache.placement.targetLift,
			targetForward: characterCameraFollowPlacementCache.placement.targetForward,
		}
	}

	const props = resolveDefaultControlledCharacterComponentProps()
	const placement = {
		distance: props?.cameraFollowDistance ?? DEFAULT_CHARACTER_CAMERA_FOLLOW_DISTANCE,
		heightOffset: props?.cameraFollowHeight ?? DEFAULT_CHARACTER_CAMERA_FOLLOW_HEIGHT,
		targetLift: SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_LIFT,
		targetForward: SUMMER_AFTERNOON_CAMERA_LOOK_TARGET_FORWARD,
	}

	characterCameraFollowPlacementCache.nodeId = nodeId
	characterCameraFollowPlacementCache.objectUuid = objectUuid
	characterCameraFollowPlacementCache.placement = {
		distance: placement.distance,
		heightOffset: placement.heightOffset,
		targetLift: placement.targetLift,
		targetForward: placement.targetForward,
	}
	return {
		distance: placement.distance,
		heightOffset: placement.heightOffset,
		targetLift: placement.targetLift,
		targetForward: placement.targetForward,
	}
}

function resolveCharacterFollowGroundNormalWorld(
	nodeId: string,
	bindingNodeId: string | null,
	target: THREE.Vector3,
): boolean {
	const physicsNodeId = bindingNodeId ?? nodeId
	const localCharacter = nonPhysicsCharacterStates.get(physicsNodeId)
		?? nonPhysicsCharacterStates.get(nodeId)
		?? null
	if (localCharacter?.hasGroundNormal) {
		target.copy(localCharacter.groundNormal)
		return true
	}
	const motorState = resolveScenePreviewPhysicsBridgeCharacterMotorState(physicsNodeId)
		?? resolveScenePreviewPhysicsBridgeCharacterMotorState(nodeId)
	const normal = motorState?.groundNormal ?? null
	if (normal
		&& Number.isFinite(normal[0])
		&& Number.isFinite(normal[1])
		&& Number.isFinite(normal[2])
		&& normal[1] > 1e-4) {
		target.set(normal[0], normal[1], normal[2]).normalize()
		return true
	}
	return false
}

function resolveCharacterFollowForwardWorld(target: THREE.Vector3): THREE.Vector3 {
	const protagonistObject = findDefaultControlledCharacterObject()
	if (!protagonistObject) {
		target.set(0, 0, 1)
		return target
	}
	protagonistObject.getWorldQuaternion(tempQuaternion)
	resolveControlledCharacterForwardVector(target).applyQuaternion(tempQuaternion)
	target.y = 0
	if (target.lengthSq() <= 1e-8) {
		target.set(0, 0, 1)
	} else {
		target.normalize()
	}
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (controlledNodeId) {
		resolveCharacterFollowGroundNormalWorld(
			controlledNodeId,
			resolveCharacterControllerBindingNodeId(controlledNodeId),
			characterFollowGroundNormalScratch,
		)
	}
	return resolveGroundAlignedFollowForward(
		target,
		characterFollowGroundNormalScratch,
		characterFollowCameraState.heading,
		target,
	)
}

function resolveCharacterFollowCameraOffset(target: THREE.Vector3): THREE.Vector3 {
	const props = resolveDefaultControlledCharacterComponentProps()
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (controlledNodeId) {
		const override = resolveCameraOffsetOverride(controlledNodeId)
		if (override) {
			return resolveFollowCameraLocalOffset(
				target,
				override.distance,
				override.height,
				override.frontBlend,
			)
		}
	}
	return resolveBackFollowCameraLocalOffset(
		target,
		props?.cameraFollowDistance ?? DEFAULT_CHARACTER_CAMERA_FOLLOW_DISTANCE,
		props?.cameraFollowHeight ?? DEFAULT_CHARACTER_CAMERA_FOLLOW_HEIGHT,
	)
}

function resolveCharacterRootWorldPosition(
	nodeId: string,
	bindingNodeId: string | null,
	protagonistObject: THREE.Object3D,
	target: THREE.Vector3,
): THREE.Vector3 {
	const physicsNodeId = bindingNodeId ?? nodeId
	const localCharacter = nonPhysicsCharacterStates.get(physicsNodeId)
		?? nonPhysicsCharacterStates.get(nodeId)
		?? null
	if (localCharacter) {
		protagonistObject.getWorldPosition(target)
		return target
	}
	const motionTelemetry = controlledNodeMotionRuntime.get(physicsNodeId)
	if (motionTelemetry?.hasSample
		&& Number.isFinite(motionTelemetry.worldPosition.x)
		&& Number.isFinite(motionTelemetry.worldPosition.y)
		&& Number.isFinite(motionTelemetry.worldPosition.z)) {
		target.copy(motionTelemetry.worldPosition)
		return target
	}
	const physicsFrameState = physicsBridgeFrameBodiesByNodeId.get(physicsNodeId)
	if (physicsFrameState && Number.isFinite(physicsFrameState.position.x)
		&& Number.isFinite(physicsFrameState.position.y)
		&& Number.isFinite(physicsFrameState.position.z)) {
		target.copy(physicsFrameState.position)
		return target
	}
	const rigidbodyEntry = rigidbodyInstances.get(physicsNodeId) ?? rigidbodyInstances.get(nodeId) ?? null
	const rigidbodyBody = rigidbodyEntry?.body ?? null
	if (rigidbodyBody && Number.isFinite(rigidbodyBody.position.x)
		&& Number.isFinite(rigidbodyBody.position.y)
		&& Number.isFinite(rigidbodyBody.position.z)) {
		target.set(rigidbodyBody.position.x, rigidbodyBody.position.y, rigidbodyBody.position.z)
		return target
	}
	protagonistObject.getWorldPosition(target)
	return target
}

function resolveCharacterFollowAnchorWorld(
	nodeId: string,
	bindingNodeId: string | null,
	protagonistObject: THREE.Object3D,
	target: THREE.Vector3,
): THREE.Vector3 {
	return resolveCharacterRootWorldPosition(nodeId, bindingNodeId, protagonistObject, target)
}

type ProtagonistPoseOptions = {
	force?: boolean
	applyToCamera?: boolean
	object?: THREE.Object3D | null
}

function syncProtagonistCameraPose(options: ProtagonistPoseOptions = {}): boolean {
	if (!options.force && protagonistPoseSynced) {
		return false
	}
	const protagonistObject = options.object ?? findDefaultControlledCharacterObject()
	if (!protagonistObject) {
		return false
	}
	protagonistObject.getWorldPosition(protagonistPosePosition)
	protagonistObject.getWorldQuaternion(tempQuaternion)
	resolveControlledCharacterForwardVector(protagonistPoseDirection).applyQuaternion(tempQuaternion)
	if (protagonistPoseDirection.lengthSq() < 1e-8) {
		resolveControlledCharacterForwardVector(protagonistPoseDirection)
	} else {
	protagonistPoseDirection.normalize()
	}
	protagonistPosePosition.y = CAMERA_HEIGHT
	lastProtagonistState.position.copy(protagonistPosePosition)
	lastProtagonistState.direction.copy(protagonistPoseDirection)
	protagonistPoseSynced = true
	if (options.applyToCamera && !vehicleDriveState.active && camera) {
		if (mapControls) {
			// Align orbit/map controls to protagonist pose: position the camera at the protagonist
			// and set the controls' target to look in the protagonist's forward direction.
			camera.position.copy(protagonistPosePosition)
			camera.position.y = CAMERA_HEIGHT
			protagonistPoseTarget.copy(protagonistPosePosition).addScaledVector(protagonistPoseDirection, VEHICLE_CAMERA_DEFAULT_LOOK_DISTANCE)
			camera.lookAt(protagonistPoseTarget)
			mapControls.target.copy(protagonistPoseTarget)
			mapControls.update()
		}
	}
	return true
}

function hasGuideArrivalManualTakeoverInput(): boolean {
	const vehicleDriveInputActive =
		vehicleDriveInputFlags.forward
		|| vehicleDriveInputFlags.backward
		|| vehicleDriveInputFlags.left
		|| vehicleDriveInputFlags.right
		|| vehicleDriveInputFlags.brake
	const gamepad = resolveGamepadCharacterInput()
	const pad = resolveCharacterPadInput()
	return shouldReleaseGuideArrivalInput({
		vehicleDriveInputActive,
		vehicleSteering: Number(vehicleDriveInput.steering) || 0,
		characterKeysActive: Object.values(characterKeyState).some(Boolean),
		characterMoveX: characterAuthorityInput.moveX,
		characterMoveZ: characterAuthorityInput.moveZ,
		characterTurn: characterAuthorityInput.turn,
		characterJump: characterAuthorityInput.jump,
		gamepadX: gamepad.x,
		gamepadY: gamepad.y,
		gamepadJump: gamepad.jump,
		pointerPadX: pad.x,
		pointerPadY: pad.y,
	})
}

function beginGuideRouteArrivalCharacterCameraHandoff(
	activeCamera: THREE.PerspectiveCamera,
	nodeId: string | null,
): void {
	if (
		!nodeId
		|| vehicleDriveState.active
		|| characterCameraMode.value !== 'follow'
		|| resolveDefaultControlledCharacterNodeId() !== nodeId
	) {
		return
	}
	const sourcePosition = activeCamera.position.clone()
	const sourceTarget = autoTourCameraFollowState.initialized
		? autoTourCameraFollowState.currentTarget.clone()
		: activeCamera.position.clone().addScaledVector(
				activeCamera.getWorldDirection(new THREE.Vector3()),
				6,
			)

	// The guide camera owns the viewport directly and never advances the manual
	// follow rig. Rebuild that rig from the character's actual route-facing pose
	// at handoff so neither the stale pre-tour target nor heading can pull the
	// camera around behind the character on the first manual frame.
	resetCharacterFollowCameraState()
	if (!updateCharacterFollowCamera(0, activeCamera, true)) {
		return
	}
	beginCameraPoseTransition(
		characterGuideArrivalCameraHandoff,
		sourcePosition,
		sourceTarget,
	)
	runWithProgrammaticCameraMutation(() => {
		applyCameraPoseTransition(
			characterGuideArrivalCameraHandoff,
			activeCamera,
			characterFollowCameraState.currentTarget,
			0,
			mapControls ?? undefined,
		)
	})
	lastOrbitState.position.copy(activeCamera.position)
	lastOrbitState.target.copy(mapControls?.target ?? characterFollowCameraState.currentTarget)
}

function applyGuideRouteArrivalCharacterCameraHandoff(
	delta: number,
	activeCamera: THREE.PerspectiveCamera,
): void {
	if (!characterGuideArrivalCameraHandoff.active) {
		return
	}
	if (!characterFollowCameraState.initialized) {
		resetCameraPoseTransitionState(characterGuideArrivalCameraHandoff)
		return
	}
	const applied = runWithProgrammaticCameraMutation(() =>
		applyCameraPoseTransition(
			characterGuideArrivalCameraHandoff,
			activeCamera,
			characterFollowCameraState.currentTarget,
			delta,
			mapControls ?? undefined,
		),
	)
	if (applied) {
		lastOrbitState.position.copy(activeCamera.position)
		lastOrbitState.target.copy(mapControls?.target ?? characterFollowCameraState.currentTarget)
	}
}

function updateCharacterFollowCamera(
	delta: number,
	activeCamera: THREE.PerspectiveCamera,
	immediate = false,
): boolean {
	if (isCameraShotCameraPoseLocked()) {
		setCharacterFollowCameraUpdateDebug('camera-pose-locked', false, delta, immediate)
		return false
	}
	if (isWatchCameraLocked() || activeCameraLookTween) {
		setCharacterFollowCameraUpdateDebug('watch-or-look-tween', false, delta, immediate)
		return false
	}
	if (vehicleDriveState.active || characterCameraMode.value !== 'follow') {
		setCharacterFollowCameraUpdateDebug('vehicle-or-non-follow-mode', false, delta, immediate)
		return false
	}
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		resetCharacterFollowCameraState()
		setCharacterFollowCameraUpdateDebug('no-controlled-character', false, delta, immediate)
		return false
	}
	if (characterPoseLockRuntime.isNodeLocked(controlledNodeId) && !immediate) {
		setCharacterFollowCameraUpdateDebug('character-pose-locked', false, delta, immediate)
		return false
	}
	const protagonistObject = findDefaultControlledCharacterObject()
	if (!protagonistObject) {
		resetCharacterFollowCameraState()
		setCharacterFollowCameraUpdateDebug('no-protagonist-object', false, delta, immediate)
		return false
	}
	protagonistObject.updateMatrixWorld(true)
	const bindingNodeId = resolveCharacterControllerBindingNodeId(controlledNodeId)
	const motionTelemetry = controlledNodeMotionRuntime.get(bindingNodeId ?? controlledNodeId)

	if (characterCameraFollowNodeId !== controlledNodeId) {
		resetCharacterFollowCameraState()
		characterCameraFollowNodeId = controlledNodeId
	}

	advanceCameraOffsetOverrides(delta)

	const placement = resolveCharacterFollowPlacement(controlledNodeId, protagonistObject)
	const cameraOffsetOverride = resolveCameraOffsetOverride(controlledNodeId)
	const frontCameraBlend = cameraOffsetOverride?.frontBlend ?? 0
	const followPlacement = frontCameraBlend > 1e-4
		? {
				...placement,
				targetForward: placement.targetForward * (1 - frontCameraBlend),
			}
		: placement

	const characterSteeringActive = characterDesiredInputYaw !== null
		|| Math.abs(characterAuthorityInput.moveZ) > 1e-3
		|| Math.abs(characterAuthorityInput.turn) > 1e-4
	let characterCameraChaseHeadingSpeed = 0
	const desiredForwardWorld = tempDirection
	if (!characterFollowCameraState.initialized) {
		// First frame after (re)initialization: frame the camera behind the
		// character's current facing once.
		resolveCharacterFollowForwardWorld(characterFollowForwardScratch)
		desiredForwardWorld.copy(characterFollowForwardScratch)
	} else if (characterSteeringActive) {
		// While steering, the camera slowly chases the character's facing. The
		// keyboard direction is re-expressed in the camera frame every frame, so
		// a held off-axis push keeps the target yaw advancing and the character
		// walks an arc. When the character turns to face the camera (e.g. a held
		// backward push), hold the current view direction instead of swinging
		// around and flipping the input.
		resolveCharacterFollowForwardWorld(characterFollowForwardScratch)
		characterCameraChaseHeadingSpeed = resolveCharacterCameraChaseHeadingSpeed(activeCamera)
		if (characterCameraChaseHeadingSpeed <= 1e-4) {
			activeCamera.getWorldDirection(desiredForwardWorld)
			resolveGroundAlignedFollowForward(
				desiredForwardWorld,
				characterFollowGroundNormalScratch,
				characterFollowCameraState.heading,
				desiredForwardWorld,
			)
		} else {
			desiredForwardWorld.copy(characterFollowForwardScratch)
		}
	} else {
		// Idle: smoothly re-center the camera behind the character's facing.
		resolveCharacterFollowForwardWorld(characterFollowForwardScratch)
		desiredForwardWorld.copy(characterFollowForwardScratch)
	}
	if (frontCameraBlend > 1e-4) {
		characterFollowCameraState.heading.copy(desiredForwardWorld)
	}
	const anchorWorld = resolveCharacterFollowAnchorWorld(
		controlledNodeId,
		bindingNodeId,
		protagonistObject,
		characterFollowAnchorPosition,
	)
	const characterAutoTourActive = activeCharacterAutoTourNodeIds.has(controlledNodeId)
	const activeCameraZone = characterAutoTourActive
		? null
		: characterCameraZoneRuntime.resolve(currentDocument?.nodes ?? null, anchorWorld)
	const characterFollowCameraOffset = activeCameraZone
		? resolveBackFollowCameraLocalOffset(
				characterFollowCameraOffsetScratch,
				activeCameraZone.props.cameraDistance,
				activeCameraZone.props.cameraHeight,
			)
		: resolveCharacterFollowCameraOffset(characterFollowCameraOffsetScratch)
	const effectiveFollowPlacement = activeCameraZone
		? {
				...followPlacement,
				distance: activeCameraZone.props.cameraDistance,
				heightOffset: activeCameraZone.props.cameraHeight,
				targetLift: activeCameraZone.props.targetLift,
				targetForward: activeCameraZone.props.targetForward,
			}
		: followPlacement
	characterCameraBlockerSource.sync(
		currentDocument,
		(nodeId) => nodeObjectMap.get(nodeId) ?? null,
	)
	let characterFollowTuning = characterAutoTourActive
		? createAutoTourFollowCameraTuning({
				headingLerpSpeed: characterSteeringActive
					? Math.max(characterCameraChaseHeadingSpeed, 1e-4)
					: 0.4,
				targetLerpSpeed: 8,
			})
		: {
				...createBackFollowCameraTuning(),
				// While steering the camera slowly chases the facing so diagonal
				// pushes arc; when the character stops it very slowly drifts back
				// to the behind-the-character follow position.
				headingLerpSpeed: characterSteeringActive
					? Math.max(characterCameraChaseHeadingSpeed, 1e-4)
					: SUMMER_AFTERNOON_CAMERA_INACTIVE_ROTATION_RATE_PER_SECOND,
				targetLerpSpeed: SUMMER_AFTERNOON_CAMERA_TARGET_LERP_RATE_PER_SECOND,
				positionLerpSpeed: 0,
			}
	if (activeCameraZone) {
		characterFollowTuning = applyCameraZoneFastFollow(
			characterFollowTuning,
			activeCameraZone.props.fastFollowEnabled,
		)
	}
	const updated = updateBackFollowCamera({
		controller: characterFollowCameraController,
		motion: characterFollowCameraMotionState,
		follow: characterFollowCameraState,
		placement: effectiveFollowPlacement,
		anchorWorld,
		desiredForwardWorld,
		velocityWorld: motionTelemetry?.hasSample ? motionTelemetry.worldLinearVelocity : null,
		deltaSeconds: delta,
		ctx: { camera: activeCamera, mapControls: mapControls ?? undefined },
		worldUp: AUTO_TOUR_CAMERA_WORLD_UP,
		distanceScale: DEFAULT_BACK_FOLLOW_CAMERA_DISTANCE_SCALE,
		localOffsetOverride: characterFollowCameraOffset,
		lockLocalOffset: true,
		applyOrbitTween: false,
		followControlsDirty: false,
		followForwardPitch: true,
		immediate,
		tuning: characterFollowTuning,
		poseConstraint: characterAutoTourActive
			? undefined
			: characterCameraObstacleConstraint.createPoseConstraint(
					resolveDefaultControlledCharacterComponentProps()?.colliderRadius ?? 0.35,
					immediate,
					activeCameraZone?.props.obstaclePullInRatio ?? 1,
				),
	})
	if (updated) {
		lastOrbitState.position.copy(activeCamera.position)
		if (mapControls) {
			lastOrbitState.target.copy(mapControls.target)
		} else {
			lastOrbitState.target.copy(characterFollowCameraState.currentTarget)
		}
	}
	setCharacterFollowCameraUpdateDebug(updated ? 'updated' : 'follow-controller-returned-false', updated, delta, immediate)
	return updated
}

function isCharacterControllerAnimationNode(nodeId: string): boolean {
	return characterControllerAnimationRuntime.has(nodeId)
}

function scheduleCharacterControllerAnimationResync(nodeId: string): void {
	characterControllerAnimationRuntime.scheduleResync(nodeId)
}

function acquireCharacterControllerBehaviorOverride(
	nodeId: string,
	token: string | null | undefined,
	options?: { deferMovementInterruptUntilNeutral?: boolean },
): void {
	characterControllerAnimationRuntime.acquireBehaviorOverride(nodeId, token, options)
}

function releaseCharacterControllerBehaviorOverride(token: string | null | undefined): void {
	characterControllerAnimationRuntime.releaseBehaviorOverride(token)
}

function resolveScenePreviewCharacterAnimationInput(nodeId: string): {
	moveX: number
	moveZ: number
	turn: number
	jump: boolean
	crouch: boolean
	interact: boolean
	yaw?: number | null
	locallyControlled: boolean
	gait: PhysicsCharacterGait
} {
	const isLocallyControlled = resolveDefaultControlledCharacterNodeId() === nodeId
	if (isLocallyControlled && characterControlLocked.value) {
		return {
			moveX: 0,
			moveZ: 0,
			turn: 0,
			jump: false,
			crouch: false,
			interact: false,
			locallyControlled: true,
			gait: 'analog',
		}
	}
	if (guideCharacterDriveInput?.nodeId === nodeId) {
		return {
			moveX: guideCharacterDriveInput.moveX,
			moveZ: guideCharacterDriveInput.moveZ,
			turn: guideCharacterDriveInput.turn,
			jump: false,
			crouch: false,
			interact: false,
			yaw: null,
			locallyControlled: true,
			gait: 'analog',
		}
	}
	const pathFollowInput = characterAutoTourRuntime.getInput(nodeId)
	if (
		pathFollowInput
		&& (
			Math.abs(pathFollowInput.moveX) > 0.001
			|| Math.abs(pathFollowInput.moveZ) > 0.001
			|| Math.abs(pathFollowInput.turn) > 0.001
			|| pathFollowInput.jump
			|| pathFollowInput.crouch
			|| pathFollowInput.interact
		)
	) {
		const character = resolveCharacterControllerComponent(resolveNodeById(nodeId))
		const forwardAxis = clampCharacterControllerComponentProps(character?.props ?? null).forwardAxis
		const localForward = writeCharacterLocalForward(new THREE.Vector3(), forwardAxis)
		const forwardMagnitude = Math.abs(pathFollowInput.moveZ) > 0.001
			? pathFollowInput.moveZ
			: pathFollowInput.moveX
		const signedMagnitude = pathFollowInput.moveZ < -0.001 ? -Math.abs(forwardMagnitude) : forwardMagnitude
		return {
			...pathFollowInput,
			// CharacterAutoTour produces forward travel as moveZ. Convert that
			// intent into the controller's authored forward-axis basis so models
			// configured with +X/-X/+Z/-Z all walk forward instead of strafing or
			// appearing to reverse while the root is rotated.
			moveX: localForward.x * signedMagnitude,
			moveZ: localForward.z * signedMagnitude,
			locallyControlled: false,
			gait: 'analog',
		}
	}
	return {
		moveX: isLocallyControlled ? characterAuthorityInput.moveX : 0,
		moveZ: isLocallyControlled ? characterAuthorityInput.moveZ : 0,
		turn: isLocallyControlled ? characterAuthorityInput.turn : 0,
		jump: isLocallyControlled ? characterAuthorityInput.jump : false,
		crouch: isLocallyControlled ? characterAuthorityInput.crouch : false,
		interact: isLocallyControlled ? characterAuthorityInput.interact : false,
		locallyControlled: isLocallyControlled,
		gait: characterAuthorityInput.gait,
	}
}

function resolveScenePreviewCharacterKinematicAnimationInput(nodeId: string) {
	if (guideKinematicCharacterAnimationInput?.nodeId === nodeId) {
		const character = resolveCharacterControllerComponent(resolveNodeById(nodeId))
		const forwardAxis = clampCharacterControllerComponentProps(character?.props ?? null).forwardAxis
		const localForward = writeCharacterLocalForward(new THREE.Vector3(), forwardAxis)
		return {
			// Animation clips are authored in the Character Controller's axis
			// basis. Driving every model with moveZ=1 makes +X/-X/-Z characters
			// strafe or reverse instead of entering their forward walk clip.
			moveX: localForward.x,
			moveZ: localForward.z,
			turn: 0,
			jump: false,
			crouch: false,
			interact: false,
			yaw: null,
			locallyControlled: true,
			// Prefer the authored walk slot for automatic travel. Characters may
			// bind the same clip to both slots (for example when only one
			// locomotion clip is available); the runtime falls back correctly.
			gait: 'walk' as const,
		}
	}
	return resolveScenePreviewCharacterAnimationInput(nodeId)
}

function handleCharacterAutoTourComplete(
	nodeId: string,
	reason: 'completed' | 'route-unavailable' | 'route-unsupported',
): void {
	const networkStep = activeNaturalGuideRouteNetworkStep
	if (networkStep?.nodeId === nodeId) {
		activeNaturalGuideRouteNetworkStep = null
		activeCharacterAutoTourNodeIds.delete(nodeId)
		autoTourPaused.value = false
		if (
			reason === 'completed'
			&& activeGuideRouteNetworkJourney === networkStep.journey
		) {
			networkStep.journey.stepIndex = networkStep.nextStepIndex
			queueMicrotask(() => executeGuideRouteNetworkStep(networkStep.journey))
		} else if (activeGuideRouteNetworkJourney === networkStep.journey) {
			finishGuideRouteNetworkJourney(networkStep.journey, 'failed')
		}
		return
	}
	if (reason === 'completed') {
		completeAutoTourNotice('primary')
	} else {
		cancelAutoTourNotice('primary')
	}
	const reachedGuideTarget = guideWaypointRouteOverrideByNodeId.has(nodeId)
	guideWaypointRouteOverrideByNodeId.delete(nodeId)
	activeCharacterAutoTourNodeIds.delete(nodeId)
	autoTourPaused.value = false
	if (reachedGuideTarget) {
		void completeCharacterAutoTourTargetTakeover(nodeId)
		return
	}
	characterPlayerControlNodeIdOverride.value = nodeId
	resetCharacterControlInputs()
	if (characterCameraMode.value !== 'follow') {
		characterCameraMode.value = 'follow'
	}
	applyAutoTourCameraInputPolicy()
}

function refreshCharacterPathFollowRuntimeEntries(): void {
	characterAutoTourRuntime.refresh({
		iterNodes: () => previewNodeMap.entries(),
		resolveNode: (nodeId) => resolveNodeById(nodeId),
		nodeObjectMap,
		shouldApplyWorldTransform: (nodeId) => !physicsBridgeCharacterIdByNodeId.has(nodeId),
		onNodeObjectTransformUpdated: (_nodeId, object) => {
			syncInstancedTransform(object)
		},
		onTourComplete: handleCharacterAutoTourComplete,
		onGuideStop: (nodeId, stop, context) => {
			if (handleActiveGuideRouteJourneyStop(nodeId, stop, context)) {
				return
			}
			if (context.isTourTarget) {
				completeAutoTourNotice('primary')
				void completeCharacterAutoTourTargetTakeover(nodeId)
			}
		},
	})
}

function refreshCharacterControllerAnimationRuntimeEntries(): void {
	characterControllerAnimationRuntime.refresh({
		nodeAnimationRuntime,
		iterNodes: () => previewNodeMap.entries(),
		resolveNode: (nodeId) => resolveNodeById(nodeId),
		resolveInput: (nodeId) => resolveScenePreviewCharacterKinematicAnimationInput(nodeId),
		resolveGroundContacts: (nodeId) => physicsBridgeContactsByNodeId.get(nodeId) ?? null,
	})
}

function resolveScenePreviewPhysicsBridgeCharacterMotorState(
	nodeId: string,
): PhysicsCharacterMotorFrameState | null {
	if (isLocalKinematicCharacterNode(nodeId)) {
		return null
	}
	const characterId = physicsBridgeCharacterIdByNodeId.get(nodeId)
	return typeof characterId === 'number'
		? physicsBridgeCharacterMotorStateByCharacterId.get(characterId) ?? null
		: null
}

function resolveScenePreviewCharacterAnimationMotorState(
	nodeId: string,
): CharacterControllerMotorGroundState | null {
	const localState = nonPhysicsCharacterStates.get(nodeId)
	if (localState) {
		return {
			grounded: localState.grounded,
			groundNormal: localState.hasGroundNormal
				? [
						localState.groundNormal.x,
						localState.groundNormal.y,
						localState.groundNormal.z,
					]
				: null,
			linearVelocity: [
				localState.velocity.x,
				localState.velocity.y,
				localState.velocity.z,
			],
		}
	}
	return resolveScenePreviewPhysicsBridgeCharacterMotorState(nodeId)
}

type CharacterCameraMoveFrame = {
	forwardX: number
	forwardZ: number
	rightX: number
	rightZ: number
}

function resolveCharacterCameraMoveFrame(frame: CharacterCameraMoveFrame): boolean {
	const activeCamera = camera
	if (!activeCamera) {
		frame.forwardX = 0
		frame.forwardZ = 1
		frame.rightX = 1
		frame.rightZ = 0
		return false
	}
	activeCamera.getWorldDirection(characterControlYawForwardScratch)
	const forwardLength = Math.hypot(characterControlYawForwardScratch.x, characterControlYawForwardScratch.z)
	if (forwardLength <= 1e-6) {
		frame.forwardX = 0
		frame.forwardZ = 1
		frame.rightX = 1
		frame.rightZ = 0
		return false
	}
	const forwardX = characterControlYawForwardScratch.x / forwardLength
	const forwardZ = characterControlYawForwardScratch.z / forwardLength
	frame.forwardX = forwardX
	frame.forwardZ = forwardZ
	// right = forward × up, with world up = +Y.
	frame.rightX = -forwardZ
	frame.rightZ = forwardX
	return true
}

function resolveCharacterCameraChaseHeadingSpeed(activeCamera: THREE.PerspectiveCamera): number {
	activeCamera.getWorldDirection(characterControlYawForwardScratch)
	return resolveSummerAfternoonCameraChaseHeadingRate(
		characterControlYawForwardScratch,
		characterFollowForwardScratch,
	)
}

function resolveGamepadCharacterInput(): { x: number; y: number; jump: boolean } {
	if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
		return { x: 0, y: 0, jump: false }
	}
	const gamepad = navigator.getGamepads()[0] ?? null
	if (!gamepad) {
		return { x: 0, y: 0, jump: false }
	}
	const rawX = Number.isFinite(gamepad.axes[0]) ? gamepad.axes[0] ?? 0 : 0
	const rawY = Number.isFinite(gamepad.axes[1]) ? -(gamepad.axes[1] ?? 0) : 0
	const length = Math.hypot(rawX, rawY)
	const deadzone = 0.15
	const normalizedLength = length <= deadzone ? 0 : Math.min(1, (length - deadzone) / (1 - deadzone))
	const scale = length > 1e-6 ? normalizedLength / length : 0
	return {
		x: rawX * scale,
		y: rawY * scale,
		jump: Boolean(gamepad.buttons[0]?.pressed),
	}
}

function resolveCharacterPadInput(): { x: number; y: number } {
	const length = Math.hypot(characterPadInput.rawX, characterPadInput.rawY)
	const deadzone = 0.15
	if (length <= deadzone) {
		return { x: 0, y: 0 }
	}
	const normalizedLength = Math.min(1, (length - deadzone) / (1 - deadzone))
	const scale = normalizedLength / length
	return {
		x: characterPadInput.rawX * scale,
		y: characterPadInput.rawY * scale,
	}
}

function updateCharacterAuthorityInputFromKeys(): void {
	if (watchExclusiveUiActive.value) {
		characterDesiredInputYaw = null
		characterAuthorityInput.moveX = 0
		characterAuthorityInput.moveZ = 0
		characterAuthorityInput.turn = 0
		characterAuthorityInput.jump = false
		characterAuthorityInput.gait = 'analog'
		characterAuthorityInput.crouch = false
		characterAuthorityInput.interact = false
		characterInputJumpLatch = false
		return
	}
	if (previewTestInput.active) {
		if (previewTestInput.expiresAtMs > 0 && Date.now() >= previewTestInput.expiresAtMs) {
			clearPreviewTestInput()
		} else {
			const moving = Math.hypot(previewTestInput.moveX, previewTestInput.moveZ) > 0.001
			characterAuthorityInput.moveX = previewTestInput.moveX
			characterAuthorityInput.moveZ = previewTestInput.moveZ
			characterAuthorityInput.turn = previewTestInput.turn
			characterAuthorityInput.jump = previewTestInput.jump || previewTestInput.jumpPulse
			characterAuthorityInput.gait = previewTestInput.run && moving
				? 'run'
				: moving
					? 'walk'
					: 'analog'
			characterAuthorityInput.crouch = previewTestInput.crouch
			characterAuthorityInput.interact = previewTestInput.interact
			characterDesiredInputYaw = null
			previewTestInput.jumpPulse = false
			return
		}
	}
	// Keyboard maps W/A/S/D to camera-relative directions, matching the mobile
	// joystick so the character never walks backward.
	const keyboardX = (characterKeyState.right ? 1 : 0) - (characterKeyState.left ? 1 : 0)
	const keyboardY = (characterKeyState.forward ? 1 : 0) - (characterKeyState.backward ? 1 : 0)
	const gamepadInput = resolveGamepadCharacterInput()
	const pointerPadInput = resolveCharacterPadInput()
	const frame: CharacterCameraMoveFrame = { forwardX: 0, forwardZ: 1, rightX: 1, rightZ: 0 }
	resolveCharacterCameraMoveFrame(frame)
	const inputX = keyboardX + gamepadInput.x + pointerPadInput.x
	const inputY = keyboardY + gamepadInput.y + pointerPadInput.y
	const resolvedInput = resolveCharacterCameraRelativeInput(inputX, inputY, frame)
	const hasMovement = resolvedInput.magnitude > CHARACTER_EFFECTIVE_MOVEMENT_THRESHOLD
	if (hasMovement && guideCharacterDriveInput) {
		const cancelledJourney = activeGuideRouteNetworkJourney
		activeGuideRouteNetworkJourney?.cancelStraightMovement?.()
		activeGuideRouteNetworkJourney = null
		guideCharacterDriveInput = null
		guideKinematicCharacterAnimationInput = null
		if (cancelledJourney) {
			releaseGuideRouteNetworkCharacterKinematicState(cancelledJourney.actorNodeId)
			releaseGuideRouteNetworkVehicleKinematicState(cancelledJourney.actorNodeId)
			cancelAutoTourNotice('primary', cancelledJourney.noticeSessionId)
		}
	}
	if (guideCharacterDriveInput && !hasMovement) {
		characterDesiredInputYaw = null
		characterAuthorityInput.moveX = guideCharacterDriveInput.moveX
		characterAuthorityInput.moveZ = guideCharacterDriveInput.moveZ
		characterAuthorityInput.turn = guideCharacterDriveInput.turn
		characterAuthorityInput.jump = false
		characterAuthorityInput.crouch = false
		characterAuthorityInput.interact = false
		characterAuthorityInput.gait = 'analog'
		return
	}
	if (hasMovement) {
		characterDesiredInputYaw = Math.atan2(resolvedInput.worldX, resolvedInput.worldZ)
		characterAuthorityInput.moveX = resolvedInput.moveX
		const keyboardOnly = (keyboardX !== 0 || keyboardY !== 0)
			&& Math.hypot(gamepadInput.x, gamepadInput.y, pointerPadInput.x, pointerPadInput.y) <= 1e-4
		characterAuthorityInput.moveZ = resolvedInput.moveZ
		characterAuthorityInput.gait = keyboardOnly
			? resolveKeyboardCharacterGait({
				moving: true,
				runHeld: characterKeyState.run,
			})
			: (characterKeyState.run ? 'run' : 'analog')
	} else {
		characterDesiredInputYaw = null
		characterAuthorityInput.moveX = 0
		characterAuthorityInput.moveZ = 0
		characterAuthorityInput.gait = 'analog'
	}
	characterAuthorityInput.turn = 0
	characterAuthorityInput.crouch = characterKeyState.crouch
	characterAuthorityInput.interact = characterKeyState.interact
	if (characterKeyState.jump || gamepadInput.jump) {
		if (!characterInputJumpLatch) {
			characterAuthorityInput.jump = true
			characterInputJumpLatch = true
			return
		}
		characterAuthorityInput.jump = false
		return
	}
	characterInputJumpLatch = false
	characterAuthorityInput.jump = false
}

function clearPreviewTestInput(): void {
	previewTestInput.active = false
	previewTestInput.expiresAtMs = 0
	previewTestInput.jumpPulse = false
	previewTestInput.moveX = 0
	previewTestInput.moveZ = 0
	previewTestInput.turn = 0
	previewTestInput.jump = false
	previewTestInput.run = false
	previewTestInput.crouch = false
	previewTestInput.interact = false
}

function resolveCharacterYawShortestDelta(current: number, target: number): number {
	return THREE.MathUtils.euclideanModulo(target - current + Math.PI, Math.PI * 2) - Math.PI
}

function resolveControlledCharacterMotionNodeId(): string | null {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		return null
	}
	return resolveCharacterControllerBindingNodeId(controlledNodeId) ?? controlledNodeId
}

function resolveScenePreviewCharacterInputYaw(deltaSeconds: number): number | null {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	const motionNodeId = resolveControlledCharacterMotionNodeId()
	const props = resolveDefaultControlledCharacterComponentProps()
	if (!controlledNodeId || !motionNodeId || !props) {
		characterInputYawInitialized = false
		characterInputYawNodeId = null
		return null
	}
	if (!characterInputYawInitialized || characterInputYawNodeId !== controlledNodeId) {
		const object = nodeObjectMap.get(motionNodeId) ?? null
		if (!object) {
			return null
		}
		object.updateWorldMatrix(true, false)
		object.getWorldQuaternion(characterInputYawQuaternionScratch)
		characterInputYaw = resolvePhysicsCharacterMotorYawFromWorldQuaternion(
			characterInputYawQuaternionScratch,
			props.forwardAxis,
		)
		characterInputYawInitialized = true
		characterInputYawNodeId = controlledNodeId
	}
	const delta = Number.isFinite(deltaSeconds)
		? THREE.MathUtils.clamp(deltaSeconds, 0, CHARACTER_INPUT_MAX_DELTA_SECONDS)
		: 0
	if (vehicleDriveState.active) {
		// While driving a vehicle the character is not locally controlled.
		return characterInputYaw
	}
	const turnRateRadiansPerSecond = THREE.MathUtils.degToRad(props.turnRateDegreesPerSecond)
		* CHARACTER_RUNTIME_TURN_RATE_SCALE
	if (typeof characterDesiredInputYaw === 'number' && Number.isFinite(characterDesiredInputYaw)) {
		// Camera-relative keyboard: rotate toward the pushed direction at the
		// configured turn rate; movement always follows the facing (no reverse).
		const yawDelta = resolveCharacterYawShortestDelta(characterInputYaw, characterDesiredInputYaw)
		const turnAmount = Math.min(Math.abs(yawDelta), turnRateRadiansPerSecond * delta)
		characterInputYaw += Math.sign(yawDelta) * turnAmount
	} else if (Math.abs(characterAuthorityInput.turn) > 1e-4 && delta > 0) {
		// Relative turn integration used by the move-to runtime.
		characterInputYaw += characterAuthorityInput.turn * turnRateRadiansPerSecond * delta
	}
	characterInputYaw = THREE.MathUtils.euclideanModulo(characterInputYaw + Math.PI, Math.PI * 2) - Math.PI
	return characterInputYaw
}

function updateCharacterControllerAnimations(delta: number): void {
	if (delta < 0) {
		return
	}
	characterPoseLockRuntime.update()
	characterControllerAnimationRuntime.update({
		nodeAnimationRuntime,
		iterNodes: () => previewNodeMap.entries(),
		resolveNode: (nodeId) => resolveNodeById(nodeId),
		resolveInput: (nodeId) => resolveScenePreviewCharacterKinematicAnimationInput(nodeId),
		resolveGroundContacts: (nodeId) => physicsBridgeContactsByNodeId.get(nodeId) ?? null,
		resolveCharacterMotorState: resolveScenePreviewCharacterAnimationMotorState,
		interruptBehaviorAnimations: (_nodeId, tokens) => {
			tokens.forEach(stopBehaviorAnimation)
		},
	}, getCharacterAnimationNowMs())
}

function updateCharacterPathFollow(delta: number): void {
	if (delta <= 0) {
		return
	}
	characterAutoTourRuntime.update({
		iterNodes: () => previewNodeMap.entries(),
		resolveNode: (nodeId) => resolveNodeById(nodeId),
		nodeObjectMap,
		shouldApplyWorldTransform: (nodeId) => !physicsBridgeCharacterIdByNodeId.has(nodeId),
		onNodeObjectTransformUpdated: (_nodeId, object) => {
			syncInstancedTransform(object)
		},
		onTourComplete: handleCharacterAutoTourComplete,
		onGuideStop: (nodeId, stop, context) => {
			if (handleActiveGuideRouteJourneyStop(nodeId, stop, context)) {
				return
			}
			if (context.isTourTarget) {
				completeAutoTourNotice('primary')
				void completeCharacterAutoTourTargetTakeover(nodeId)
			}
		},
	}, delta)
}

function resetBehaviorProximity(): void {
	behaviorProximityCandidates.clear()
	behaviorProximityState.clear()
	behaviorCollisionCandidates.clear()
	behaviorCollisionState.clear()
	behaviorProximityRuntime.reset()
}

function removeBehaviorProximityCandidate(nodeId: string): void {
	behaviorProximityCandidates.delete(nodeId)
	behaviorProximityState.delete(nodeId)
	behaviorProximityRuntime.removeNode(nodeId)
}

function ensureBehaviorProximityState(nodeId: string): void {
	if (!behaviorProximityState.has(nodeId)) {
		behaviorProximityState.set(nodeId, { inside: false, lastDistance: null })
	}
}

// Keep the proximity candidate list aligned with the behavior runtime registry.
function syncBehaviorProximityCandidate(nodeId: string): void {
	if (!previewNodeMap.has(nodeId)) {
		removeBehaviorProximityCandidate(nodeId)
		return
	}
	const actions = listRegisteredBehaviorActions(nodeId)
	const hasApproach = actions.includes('approach')
	const hasDepart = actions.includes('depart')
	if (!hasApproach && !hasDepart) {
		removeBehaviorProximityCandidate(nodeId)
		return
	}
	behaviorProximityCandidates.set(nodeId, { hasApproach, hasDepart })
	ensureBehaviorProximityState(nodeId)
}

function refreshBehaviorProximityCandidates(): void {
	resetBehaviorProximity()
	previewNodeMap.forEach((_node, nodeId) => {
		syncBehaviorProximityCandidate(nodeId)
		syncBehaviorCollisionCandidate(nodeId)
	})
}

function syncBehaviorCollisionCandidate(nodeId: string): void {
	if (!previewNodeMap.has(nodeId) || !listRegisteredBehaviorActions(nodeId).includes('collision')) {
		behaviorCollisionCandidates.delete(nodeId)
		behaviorCollisionState.delete(nodeId)
		return
	}
	behaviorCollisionCandidates.add(nodeId)
}

const behaviorRuntimeListener: BehaviorRuntimeListener = {
	onRegistryChanged(nodeId) {
		syncBehaviorProximityCandidate(nodeId)
		syncBehaviorCollisionCandidate(nodeId)
		syncInteractionLayersForNode(nodeId)
	},
	onSequenceFinished(event) {
		releaseCharacterControlLock(event.sequenceId, {
			releaseAnimation: event.status !== 'success',
		})
		behaviorProximityRuntime.handleSequenceFinished(event.sequenceId)
	},
}

type PendingGuideTransition = {
	nodeId: string
	routeNodeId: string | null
	afterLegId: string
	source: 'vehicle' | 'character'
	arrival: any
	timeoutMs: number | null
	timeoutHandle: ReturnType<typeof setTimeout> | null
}

const pendingGuideTransitionAutoTourNodes = new Map<string, PendingGuideTransition>()
const pendingGuideTransitionCharacterNodes = new Map<string, PendingGuideTransition>()
void pendingGuideTransitionAutoTourNodes
void pendingGuideTransitionCharacterNodes
void clearPendingGuideTransitionTimer
void registerPendingGuideTransition
void resolvePendingTransitionFinishStatus

function clearPendingGuideTransitionTimer(pending: PendingGuideTransition): void {
	if (pending.timeoutHandle !== null) {
		clearTimeout(pending.timeoutHandle)
		pending.timeoutHandle = null
	}
}

function registerPendingGuideTransition(
	pendingMap: Map<string, PendingGuideTransition>,
	sequenceId: string,
	pending: PendingGuideTransition,
): void {
	pendingMap.set(sequenceId, pending)
	if (!pending.timeoutMs) {
		return
	}
	pending.timeoutHandle = setTimeout(() => {
		pending.timeoutHandle = null
		if (pendingMap.get(sequenceId) !== pending) {
			return
		}
		pendingMap.delete(sequenceId)
		appendWarningMessage('GuideRoute 换乘超时，导览已停在出发层。')
		void finishGuideTransition(pending, 'failure')
	}, pending.timeoutMs)
}

function resolvePendingTransitionFinishStatus(
	pending: PendingGuideTransition,
	status: 'success' | 'failure' | 'aborted',
): 'success' | 'failure' | 'aborted' {
	if (status !== 'success' || !pending.arrival) {
		return status
	}
	const object = nodeObjectMap.get(pending.nodeId) ?? null
	const actorPosition = object
		? object.getWorldPosition(new THREE.Vector3())
		: null
	if (actorPosition && pending.source === 'character') {
		const node = resolveNodeById(pending.nodeId)
		const controller = node
			? resolveEnabledComponentState<CharacterControllerComponentProps>(
				node,
				CHARACTER_CONTROLLER_COMPONENT_TYPE,
			)
			: null
		actorPosition.y -= resolveCharacterGroundOffsetY(
			clampCharacterControllerComponentProps(controller?.props ?? null),
		)
	}
	return ((_options: any) => 'reached')({
		arrival: pending.arrival,
		actorPosition,
	}) === 'reached'
		? 'success'
		: 'failure'
}

async function finishGuideTransition(
	pending: PendingGuideTransition,
	status: 'success' | 'failure' | 'aborted',
): Promise<void> {
	const success = status === 'success'
	if (pending.source === 'vehicle') {
		(autoTourRuntime as any).completeGuideTransition(
			pending.nodeId,
			success,
			success ? undefined : `guide-route-transition-${status}`,
		)
	} else {
		(characterAutoTourRuntime as any).completeGuideTransition(
			pending.nodeId,
			success,
			success ? undefined : `guide-route-transition-${status}`,
		)
	}
	if (!success || !pending.routeNodeId) {
		if (
			activeGuideRouteJourney
			&& activeGuideRouteJourney.plan.controlSpans[activeGuideRouteJourney.spanIndex]?.actorNodeId === pending.nodeId
		) {
			activeGuideRouteJourney = null
		}
		return
	}
	if (
		activeGuideRouteJourney
		&& activeGuideRouteJourney.plan.controlSpans[activeGuideRouteJourney.spanIndex]?.actorNodeId === pending.nodeId
	) {
		return
	}
	const routeNode = resolveNodeById(pending.routeNodeId)
	const props = clampGuideRouteComponentProps(
		(routeNode?.components?.[GUIDE_ROUTE_COMPONENT_TYPE]?.props ?? null) as
			| Partial<GuideRouteComponentProps>
			| null,
	) as any
	const legIndex = props.legs.findIndex((leg: any) => leg.id === pending.afterLegId)
	const nextLeg = legIndex >= 0 ? props.legs[legIndex + 1] : null
	if (!nextLeg) {
		return
	}
	const nextNodeId = nextLeg.travelMode === 'character'
		&& pending.source !== 'character'
		? resolveDefaultControlledCharacterNodeId()
		: guideRouteModeSupportsActor(nextLeg.travelMode, pending.source)
			? pending.nodeId
			: pending.source === 'character'
				? vehicleDriveState.active
					? vehicleDriveState.nodeId
					: null
				: resolveDefaultControlledCharacterNodeId()
	if (!nextNodeId) {
		appendWarningMessage(`导览换乘已完成，但没有活动的${nextLeg.travelMode === 'character' ? '角色' : '车辆'}。`)
		return
	}
	await startAutoTourForActor(nextNodeId, undefined, 'continue')
}

function updateBehaviorProximity(): void {
	behaviorProximityRuntime.updateBehaviorProximity()
}

function resolveScenePreviewCollisionSubject(): ScenePreviewCollisionSubject | null {
	const nodeId = vehicleDriveState.active && vehicleDriveState.nodeId
		? vehicleDriveState.nodeId
		: resolveDefaultControlledCharacterNodeId()
	if (!nodeId) {
		return null
	}
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!object) {
		return null
	}
	const bodyNodeId = physicsBridgeCharacterBodyNodeIdByControllerNodeId.get(nodeId) ?? nodeId
	return {
		nodeId,
		object,
		bodyId: physicsBridgeBodyIdByNodeId.get(bodyNodeId) ?? null,
	}
}

function resolveScenePreviewCollisionContact(
	targetBodyId: number,
	subjectBodyId: number,
): PhysicsContactEvent | null {
	const targetNodeId = physicsBridgeNodeIdByBodyId.get(targetBodyId) ?? ''
	const contacts = physicsBridgeContactsByNodeId.get(targetNodeId) ?? []
	return contacts.find((contact) => (
		(contact.bodyIdA === targetBodyId && contact.bodyIdB === subjectBodyId)
		|| (contact.bodyIdA === subjectBodyId && contact.bodyIdB === targetBodyId)
	)) ?? null
}

function updateBehaviorCollisions(
	detectionModeFilter: 'all' | 'bounds' | 'physics' = 'all',
): void {
	if (!behaviorCollisionCandidates.size) {
		return
	}
	const subject = resolveScenePreviewCollisionSubject()
	if (!subject) {
		behaviorCollisionState.clear()
		return
	}

	const subjectKey = `${subject.nodeId}:${subject.bodyId ?? 'bounds'}`
	behaviorCollisionCandidates.forEach((nodeId) => {
		const node = previewNodeMap.get(nodeId) ?? null
		const targetObject = nodeObjectMap.get(nodeId) ?? null
		if (!node || !targetObject || !getBehaviorNodeVisible(nodeId)) {
			behaviorCollisionState.delete(nodeId)
			return
		}

		const targetBodyId = physicsBridgeBodyIdByNodeId.get(nodeId) ?? null
		if (
			(detectionModeFilter === 'bounds' && typeof targetBodyId === 'number')
			|| (detectionModeFilter === 'physics' && typeof targetBodyId !== 'number')
		) {
			return
		}
		let inside = false
		let detectionMode: 'physics' | 'bounds' = 'physics'
		let collisionPoint: THREE.Vector3 | null = null

		if (typeof targetBodyId === 'number') {
			if (typeof subject.bodyId === 'number') {
				const contact = resolveScenePreviewCollisionContact(targetBodyId, subject.bodyId)
				inside = Boolean(contact)
				collisionPoint = contact
					? new THREE.Vector3(contact.point[0], contact.point[1], contact.point[2])
					: null
			}
		} else {
			detectionMode = 'bounds'
			targetObject.updateWorldMatrix(true, true)
			subject.object.updateWorldMatrix(true, true)
			behaviorCollisionTargetBoxScratch.setFromObject(targetObject)
			behaviorCollisionSubjectBoxScratch.setFromObject(subject.object)
			const hasFiniteBounds = [
				behaviorCollisionTargetBoxScratch.min.x,
				behaviorCollisionTargetBoxScratch.min.y,
				behaviorCollisionTargetBoxScratch.min.z,
				behaviorCollisionTargetBoxScratch.max.x,
				behaviorCollisionTargetBoxScratch.max.y,
				behaviorCollisionTargetBoxScratch.max.z,
				behaviorCollisionSubjectBoxScratch.min.x,
				behaviorCollisionSubjectBoxScratch.min.y,
				behaviorCollisionSubjectBoxScratch.min.z,
				behaviorCollisionSubjectBoxScratch.max.x,
				behaviorCollisionSubjectBoxScratch.max.y,
				behaviorCollisionSubjectBoxScratch.max.z,
			].every((value) => Number.isFinite(value))
			if (hasFiniteBounds) {
				inside = behaviorCollisionTargetBoxScratch.intersectsBox(behaviorCollisionSubjectBoxScratch)
				if (inside) {
					behaviorCollisionTargetBoxScratch.getCenter(behaviorCollisionPointScratch)
					collisionPoint = behaviorCollisionPointScratch.clone()
				}
			}
		}

		const state = behaviorCollisionState.get(nodeId)
		const wasInside = state?.subjectKey === subjectKey && state.inside
		// Do not let a guided actor consume gameplay collision scripts. Keep
		// the pending overlap out of the inside state so it can fire on the
		// first frame after the Guide Route releases control, but only if the
		// actor is still overlapping then.
		if (activeGuideRouteNetworkJourney?.actorNodeId === subject.nodeId) {
			behaviorCollisionState.set(nodeId, { subjectKey, inside: false })
			return
		}
		behaviorCollisionState.set(nodeId, { subjectKey, inside })
		if (!inside || wasInside) {
			return
		}

		const results = triggerBehaviorAction(nodeId, 'collision', {
			payload: {
				otherNodeId: subject.nodeId,
				detectionMode,
				point: collisionPoint
					? { x: collisionPoint.x, y: collisionPoint.y, z: collisionPoint.z }
					: null,
			},
		})
		processBehaviorEvents(results)
	})
}

function handleDelayEvent(event: Extract<BehaviorRuntimeEvent, { type: 'delay' }>) {
	handleBehaviorDelayEvent(event, {
		activeBehaviorDelayTimers,
		clearDelayTimer,
		resolveBehaviorToken,
		scheduleTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
	})
}

const moveToTransitionStartPosition = new THREE.Vector3()
const moveToTransitionStartQuaternion = new THREE.Quaternion()
const moveToSubjectForwardAxisScratch = new THREE.Vector3()
const moveToTransitionCurrentForward = new THREE.Vector3()
let moveToTransitionFrameHandle: number | null = null
let moveToTargetResolutionVersion = 0

function cancelMoveToTransition(): void {
	if (moveToTransitionFrameHandle !== null) {
		cancelAnimationFrame(moveToTransitionFrameHandle)
		moveToTransitionFrameHandle = null
	}
}

function resolveMoveToSubjectNodeId(): string | null {
	if (vehicleDriveState.active && vehicleDriveState.nodeId) {
		return vehicleDriveState.nodeId
	}
	return resolveDefaultControlledCharacterNodeId()
}

function syncMoveToControlledCharacterCamera(
	subjectType: ReturnType<typeof resolveMoveToSubjectType> | null,
	subjectNodeId: string | null,
): boolean {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	recordCameraDebug('move-to-camera-sync-enter', {
		subjectType,
		subjectNodeId,
		controlledNodeId,
		state: buildCameraRecoveryDebugState(),
	})
	if (
		!shouldSyncMoveToCharacterCamera({
			subjectType,
			subjectNodeId,
			controlledCharacterNodeId: controlledNodeId,
			cameraShotActive: Boolean(activeCameraShotRuntime),
			cameraShotFinalPoseHeld,
			cameraNodeReferencePoseHeld,
		})
		|| !camera
	) {
		recordCameraDebug('move-to-camera-sync-skip', {
			reason: 'ownership-denied',
			subjectType,
			subjectNodeId,
			controlledNodeId,
			cameraAvailable: Boolean(camera),
		})
		return false
	}
	if (!activeCameraShotRuntime) {
		cameraShotFinalPoseHeld = false
	}
	if (isCameraShotCameraPoseLocked()) {
		recordCameraDebug('move-to-camera-sync-skip', {
			reason: 'camera-pose-still-locked',
			subjectType,
			subjectNodeId,
		})
		return false
	}
	refreshCharacterControlLockState()
	resetProtagonistPoseState()
	const result = updateCharacterFollowCamera(0, camera, true)
	recordCameraDebug('move-to-camera-sync-complete', {
		subjectType,
		subjectNodeId,
		result,
		state: buildCameraRecoveryDebugState(),
	})
	return result
}

function resolveMoveToSubjectBinding(subjectNodeId: string) {
	return resolveMoveToBindingByNodeId(subjectNodeId, rigidbodyInstances)
}

function resolveMoveToSubjectObject(subjectNodeId: string): THREE.Object3D | null {
	const binding = resolveMoveToSubjectBinding(subjectNodeId)
	return binding?.object ?? nodeObjectMap.get(subjectNodeId) ?? null
}

function acquireCharacterBehaviorPoseLock(
	animationNodeId: string,
	token: string,
	anchorNodeId: string | null,
	poseOffset: { x: number; y: number; z: number },
	exitAnchorNodeId: string | null,
): boolean {
	const ownerNodeId = characterControllerAnimationRuntime
		.getControllerNodeIdsForAnimationNode(animationNodeId)[0] ?? null
	if (!ownerNodeId) {
		return false
	}
	const object = resolveMoveToSubjectObject(ownerNodeId)
	if (!object) {
		return false
	}
	const anchorObject = anchorNodeId ? nodeObjectMap.get(anchorNodeId) ?? null : null
	if (anchorNodeId && !anchorObject) {
		return false
	}
	const exitAnchorObject = exitAnchorNodeId ? nodeObjectMap.get(exitAnchorNodeId) ?? null : null
	if (exitAnchorNodeId && !exitAnchorObject) {
		console.warn('[ScenePreview] Character pose exit anchor is unavailable; using safe automatic exit.', {
			exitAnchorNodeId,
		})
	}
	object.updateWorldMatrix(true, false)
	const fallbackPosition = object.getWorldPosition(new THREE.Vector3())
	const fallbackQuaternion = object.getWorldQuaternion(new THREE.Quaternion()).normalize()
	const acquired = characterPoseLockRuntime.acquire({
		token,
		nodeId: ownerNodeId,
		anchorObject,
		exitAnchorObject,
		fallbackPosition,
		fallbackQuaternion,
		poseOffset,
		applyWorldPose: (position, quaternion) => {
			applyMoveToSubjectWorldPose(ownerNodeId, position, quaternion)
		},
	})
	if (!acquired) {
		return false
	}

	const bridgeNodeId = resolveMoveToSubjectBridgeNodeId(ownerNodeId)
	const bodyId = bridgeNodeId ? physicsBridgeBodyIdByNodeId.get(bridgeNodeId) ?? null : null
	const state: CharacterBehaviorPoseExitState = {
		ownerNodeId,
		bodyId,
	}
	characterBehaviorPoseExitStates.set(token, state)
	if (typeof bodyId === 'number') {
		acquireCharacterBehaviorCollisionLock(token, bodyId)
	}
	return true
}

function enqueueCharacterBehaviorCollisionState(bodyId: number, enabled: boolean): void {
	const bridge = physicsBridge
	if (!bridge) {
		return
	}
	const previous = characterBehaviorCollisionQueues.get(bodyId) ?? Promise.resolve()
	const next = previous
		.catch(() => undefined)
		.then(() => bridge.setBodyCollisionEnabled({ bodyId, enabled }))
		.then(() => undefined)
		.catch((error) => {
			console.warn('[ScenePreview] Failed to update seated character collision', error)
		})
	characterBehaviorCollisionQueues.set(bodyId, next)
	void next.finally(() => {
		if (characterBehaviorCollisionQueues.get(bodyId) === next) {
			characterBehaviorCollisionQueues.delete(bodyId)
		}
	})
}

function acquireCharacterBehaviorCollisionLock(token: string, bodyId: number): void {
	let tokens = characterBehaviorCollisionTokensByBodyId.get(bodyId)
	if (!tokens) {
		tokens = new Set<string>()
		characterBehaviorCollisionTokensByBodyId.set(bodyId, tokens)
	}
	tokens.add(token)
	enqueueCharacterBehaviorCollisionState(bodyId, false)
}

function releaseCharacterBehaviorCollisionLock(token: string, bodyId: number): void {
	const tokens = characterBehaviorCollisionTokensByBodyId.get(bodyId)
	if (!tokens) {
		return
	}
	tokens.delete(token)
	if (tokens.size > 0) {
		return
	}
	characterBehaviorCollisionTokensByBodyId.delete(bodyId)
	enqueueCharacterBehaviorCollisionState(bodyId, true)
}

function releaseCharacterBehaviorPoseLock(token: string, restorePosition = true): void {
	const exitState = characterBehaviorPoseExitStates.get(token)
	if (exitState) {
		if (restorePosition) {
			const controller = resolveCharacterControllerComponent(resolveNodeById(exitState.ownerNodeId))
			const collider = clampCharacterControllerComponentProps(controller?.props ?? null)
			const desiredDirection = typeof characterDesiredInputYaw === 'number'
				&& Number.isFinite(characterDesiredInputYaw)
				? {
					x: Math.sin(characterDesiredInputYaw),
					y: 0,
					z: Math.cos(characterDesiredInputYaw),
				}
				: null
			const exitPose = characterPoseLockRuntime.resolveExitPose(token, {
				colliderRadius: collider.colliderRadius,
				colliderHeight: collider.colliderHeight,
				desiredDirection,
			})
			if (exitPose) {
				const bindingKind = resolveMoveToSubjectBinding(exitState.ownerNodeId)?.bindingKind ?? null
				const forwardAxis = resolveMoveToSubjectForwardAxis(exitState.ownerNodeId, bindingKind)
				const alignedQuaternion = resolveMoveToAlignedQuaternionForLocalForwardAxis(
					exitPose.quaternion,
					forwardAxis,
				)
				applyMoveToSubjectWorldPose(
					exitState.ownerNodeId,
					exitPose.position,
					alignedQuaternion,
				)
			} else {
				console.warn('[ScenePreview] Character pose exit could not resolve a safe standing pose.', {
					token,
					ownerNodeId: exitState.ownerNodeId,
				})
			}
		}
		const cameraState = cameraOffsetOverrides.get(exitState.ownerNodeId)
		if (
			restorePosition
			&& cameraState?.kind === 'offset'
			&& cameraState.targetFrontBlend > 0
		) {
			clearCameraOffsetOverride(exitState.ownerNodeId)
		}
		characterBehaviorPoseExitStates.delete(token)
		if (typeof exitState.bodyId === 'number') {
			releaseCharacterBehaviorCollisionLock(token, exitState.bodyId)
		}
	}
	characterPoseLockRuntime.release(token)
}

function clearCharacterBehaviorPoseExitStates(): void {
	Array.from(characterBehaviorPoseExitStates.keys()).forEach((token) => {
		releaseCharacterBehaviorPoseLock(token, false)
	})
}

function resolveMoveToSubjectForwardAxis(subjectNodeId: string, bindingKind: string | null): THREE.Vector3 {
	if (bindingKind === 'vehicle') {
		const vehicle = resolveVehicleComponent(resolveNodeById(subjectNodeId))
		const props = clampVehicleComponentProps(vehicle?.props ?? null)
		return resolveVehicleAxisVector(clampVehicleAxisIndex(props.indexForwardAxis))
	}
	if (bindingKind === 'character' || resolveCharacterControllerComponent(resolveNodeById(subjectNodeId))) {
		const controller = resolveCharacterControllerComponent(resolveNodeById(subjectNodeId))
		const forwardAxis = clampCharacterControllerComponentProps(controller?.props ?? null).forwardAxis
		return writeCharacterLocalForward(moveToSubjectForwardAxisScratch, forwardAxis) as THREE.Vector3
	}
	return moveToSubjectForwardAxisScratch.set(1, 0, 0)
}

function resolveMoveToSubjectBridgeNodeId(subjectNodeId: string): string | null {
	if (physicsBridgeBodyIdByNodeId.has(subjectNodeId)) {
		return subjectNodeId
	}
	const characterBodyNodeId = physicsBridgeCharacterBodyNodeIdByControllerNodeId.get(subjectNodeId) ?? null
	if (characterBodyNodeId && physicsBridgeBodyIdByNodeId.has(characterBodyNodeId)) {
		return characterBodyNodeId
	}
	return null
}

function syncMoveToSubjectTargetToPhysicsBridge(
	subjectNodeId: string,
	targetPose: { position: THREE.Vector3; quaternion: THREE.Quaternion },
): void {
	if (!physicsBridge || !physicsBridgeSceneLoaded) {
		return
	}
	const bridgeNodeId = resolveMoveToSubjectBridgeNodeId(subjectNodeId)
	if (!bridgeNodeId) {
		return
	}
	const bodyId = physicsBridgeBodyIdByNodeId.get(bridgeNodeId)
	if (typeof bodyId !== 'number') {
		return
	}
	physicsBridgeFrameBodiesByNodeId.set(bridgeNodeId, {
		position: targetPose.position.clone(),
		quaternion: targetPose.quaternion.clone(),
		motionState: 0,
	})
	void physicsBridge.setBodyTransform({
		bodyId,
		transform: {
			position: [targetPose.position.x, targetPose.position.y, targetPose.position.z],
			rotation: [
				targetPose.quaternion.x,
				targetPose.quaternion.y,
				targetPose.quaternion.z,
				targetPose.quaternion.w,
			],
		},
		resetVelocity: true,
	})
}

function resolveMoveToCharacterTargetYaw(subjectNodeId: string, targetQuaternion: THREE.Quaternion): number {
	const controller = resolveCharacterControllerComponent(resolveNodeById(subjectNodeId))
	const forwardAxis = clampCharacterControllerComponentProps(controller?.props ?? null).forwardAxis
	return resolvePhysicsCharacterMotorYawFromWorldQuaternion(targetQuaternion, forwardAxis)
}

function syncMoveToCharacterControllerYaw(subjectNodeId: string, targetQuaternion: THREE.Quaternion): void {
	const nextYaw = resolveMoveToCharacterTargetYaw(subjectNodeId, targetQuaternion)
	characterInputYaw = nextYaw
	characterInputYawInitialized = true
	characterInputYawNodeId = subjectNodeId
	characterDesiredInputYaw = null
	resetCharacterNavigationControllerState(characterNavigationControllerState, nextYaw)
	characterAuthorityInput.turn = 0
	// Force the next character input sync to re-send with resetState so the
	// motor adopts the snapped pose instead of drifting back to its old yaw.
	physicsBridgeCharacterInputSnapshotByNodeId.delete(subjectNodeId)
	const bodyNodeId = physicsBridgeCharacterBodyNodeIdByControllerNodeId.get(subjectNodeId) ?? null
	if (bodyNodeId) {
		physicsBridgeCharacterInputSnapshotByNodeId.delete(bodyNodeId)
	}
}

function getMoveToSubjectCurrentPose(subjectNodeId: string): { position: THREE.Vector3; quaternion: THREE.Quaternion } | null {
	const object = resolveMoveToSubjectObject(subjectNodeId)
	if (!object) {
		return null
	}
	object.updateWorldMatrix(true, false)
	object.getWorldPosition(moveToTransitionStartPosition)
	object.getWorldQuaternion(moveToTransitionStartQuaternion)
	return {
		position: moveToTransitionStartPosition.clone(),
		quaternion: moveToTransitionStartQuaternion.clone(),
	}
}

function setCharacterExactWorldOrientationOverride(
	subjectNodeId: string,
	worldQuaternion: THREE.Quaternion,
): void {
	const localCharacter = nonPhysicsCharacterStates.get(subjectNodeId)
	if (localCharacter) {
		physicsCharacterWorldOrientationOverrides.delete(subjectNodeId)
		setNonPhysicsCharacterWorldOrientationOverride(localCharacter, worldQuaternion)
		return
	}
	physicsCharacterWorldOrientationOverrides.set(
		subjectNodeId,
		worldQuaternion.clone().normalize(),
	)
}

function clearCharacterExactWorldOrientationOverride(subjectNodeId: string): void {
	physicsCharacterWorldOrientationOverrides.delete(subjectNodeId)
	const localCharacter = nonPhysicsCharacterStates.get(subjectNodeId)
	if (localCharacter) {
		setNonPhysicsCharacterWorldOrientationOverride(localCharacter, null)
	}
}

function hasCharacterExactWorldOrientationOverride(subjectNodeId: string): boolean {
	const localCharacter = nonPhysicsCharacterStates.get(subjectNodeId)
	return Boolean(
		physicsCharacterWorldOrientationOverrides.has(subjectNodeId)
		|| (localCharacter && hasNonPhysicsCharacterWorldOrientationOverride(localCharacter)),
	)
}

function applyMoveToSubjectTargetPose(
	subjectNodeId: string,
	targetPose: ReturnType<typeof buildMoveToTargetPose>,
): void {
	const binding = resolveMoveToSubjectBinding(subjectNodeId)
	const bindingKind = binding?.bindingKind ?? 'none'
	const subjectForwardAxis = resolveMoveToSubjectForwardAxis(subjectNodeId, bindingKind)
	const isCharacterSubject = bindingKind === 'character'
		|| Boolean(resolveCharacterControllerComponent(resolveNodeById(subjectNodeId)))
	const targetQuaternion = isCharacterSubject
		? targetPose.quaternion.clone().normalize()
		: resolveMoveToAlignedQuaternionForLocalForwardAxis(
				targetPose.quaternion,
				subjectForwardAxis,
			)
	applyMoveToSubjectWorldPose(subjectNodeId, targetPose.position, targetQuaternion)
	if (isCharacterSubject) {
		setCharacterExactWorldOrientationOverride(subjectNodeId, targetQuaternion)
	}
}

function resetMoveToCharacterMotionTelemetry(
	subjectNodeId: string,
	object: THREE.Object3D,
): void {
	const bindingNodeId = resolveCharacterControllerBindingNodeId(subjectNodeId)
	controlledNodeMotionRuntime.clear(subjectNodeId)
	if (bindingNodeId && bindingNodeId !== subjectNodeId) {
		controlledNodeMotionRuntime.clear(bindingNodeId)
	}
	// Start a fresh telemetry window at the teleport destination so the follow
	// camera cannot anchor to the character's pre-teleport position or velocity.
	sampleControlledCharacterMotionFromObject(
		bindingNodeId ?? subjectNodeId,
		object,
		0,
		getVehicleSpeedDisplayNowMs(),
	)
}

/**
 * Places a subject at an exact world pose without re-aligning the local forward
 * axis. Used by paths that must restore a previously captured pose verbatim.
 */
function applyMoveToSubjectWorldPose(
	subjectNodeId: string,
	worldPosition: THREE.Vector3,
	worldQuaternion: THREE.Quaternion,
): void {
	clearCharacterExactWorldOrientationOverride(subjectNodeId)
	const binding = resolveMoveToSubjectBinding(subjectNodeId)
	const bindingKind = binding?.bindingKind ?? 'none'
	if (binding?.body) {
		applyMoveToPhysicsBodyWorldPose({
			body: binding.body,
			worldPosition,
			worldQuaternion,
			orientationAdjustment: binding.orientationAdjustment,
		})
		if (binding.object) {
			applyMoveToObjectWorldPose(binding.object, worldPosition, worldQuaternion)
		}
		syncMoveToSubjectTargetToPhysicsBridge(subjectNodeId, {
			position: worldPosition,
			quaternion: worldQuaternion,
		})
		if (bindingKind === 'character') {
			syncMoveToCharacterControllerYaw(subjectNodeId, worldQuaternion)
		}
		return
	}
	const object = resolveMoveToSubjectObject(subjectNodeId)
	if (!object) {
		return
	}
	applyMoveToObjectWorldPose(object, worldPosition, worldQuaternion)
	const localCharacter = nonPhysicsCharacterStates.get(subjectNodeId)
	if (localCharacter) {
		resetNonPhysicsCharacterState(localCharacter, worldPosition, worldQuaternion)
		syncMoveToCharacterControllerYaw(subjectNodeId, worldQuaternion)
	}
	syncMoveToSubjectTargetToPhysicsBridge(subjectNodeId, {
		position: worldPosition,
		quaternion: worldQuaternion,
	})
	if (bindingKind === 'character') {
		syncMoveToCharacterControllerYaw(subjectNodeId, worldQuaternion)
	}
}

function applyMoveToCameraTargetPose(targetPose: ReturnType<typeof buildMoveToTargetPose>): void {
	const activeCamera = camera
	if (!activeCamera || isCameraShotCameraPoseLocked()) {
		return
	}
	const placement = buildMoveToCameraPlacement(targetPose)
	activeCamera.position.copy(placement.position)
	if (mapControls) {
		mapControls.target.copy(placement.lookAt)
		mapControls.update()
	}
}

function captureActiveWatchRestoreCameraPose(): WatchRestoreCameraPoseSnapshot | null {
	const activeCamera = camera
	if (!activeCamera) {
		return null
	}
	return {
		position: activeCamera.position.clone(),
		quaternion: activeCamera.quaternion.clone(),
		up: activeCamera.up.clone(),
		target: (mapControls?.target ?? lastOrbitState.target).clone(),
		projection: {
			fov: activeCamera.fov,
			near: activeCamera.near,
			far: activeCamera.far,
			zoom: activeCamera.zoom,
		},
	}
}

function applyActiveWatchRestoreCameraPose(pose: WatchRestoreCameraPoseSnapshot): boolean {
	const activeCamera = camera
	if (!activeCamera) {
		return false
	}
	activeCameraLookTween = null
	activeCamera.position.copy(pose.position)
	activeCamera.quaternion.copy(pose.quaternion)
	activeCamera.up.copy(pose.up)
	activeCamera.fov = pose.projection.fov
	activeCamera.near = pose.projection.near
	activeCamera.far = Math.max(pose.projection.near + 1e-3, pose.projection.far)
	activeCamera.zoom = pose.projection.zoom
	activeCamera.updateProjectionMatrix()
	if (mapControls) {
		mapControls.target.copy(pose.target)
		activeCamera.lookAt(pose.target)
		mapControls.update()
	}
	lastOrbitState.position.copy(activeCamera.position)
	lastOrbitState.target.copy(pose.target)
	activeCamera.updateMatrixWorld(true)
	return true
}

function resolveActiveWatchRestoreCameraPose(): WatchRestoreCameraPoseSnapshot | null {
	if (activeWatchRestorePositionSource.value !== 'moveToPreviousPose' || vehicleDriveState.active) {
		return null
	}
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		return null
	}
	return resolveWatchRestorePose(watchRestorePoseStore, 'character', controlledNodeId)?.camera ?? null
}

/**
 * Captures the subject pose before a Move To mutates it. Watch can consume the
 * snapshot when the viewer leaves the watch state.
 */
function captureMoveToSubjectRestorePose(
	subjectType: ReturnType<typeof resolveMoveToSubjectType>,
	subjectNodeId: string | null,
): void {
	if (subjectType === 'camera') {
		const activeCamera = camera
		if (!activeCamera) {
			return
		}
		recordWatchRestorePose(watchRestorePoseStore, {
			subjectType,
			subjectNodeId: null,
			position: activeCamera.position,
			quaternion: activeCamera.quaternion,
		})
		return
	}
	if (!subjectNodeId) {
		return
	}
	const pose = getMoveToSubjectCurrentPose(subjectNodeId)
	if (!pose) {
		return
	}
	const cameraPose = captureActiveWatchRestoreCameraPose()
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	const capturesFollowSession = subjectType === 'character' && subjectNodeId === controlledNodeId
	const followCamera = capturesFollowSession
		? captureWatchRestoreFollowCameraContinuity(
				characterFollowCameraState,
				characterCameraObstacleConstraint.captureState(),
			)
		: null
	const cameraOffset = capturesFollowSession
		? captureCameraOffsetSnapshot(subjectNodeId)
		: null
	recordWatchRestorePose(watchRestorePoseStore, {
		subjectType,
		subjectNodeId,
		position: pose.position,
		quaternion: pose.quaternion,
		...(cameraPose ? { camera: cameraPose } : {}),
		...(followCamera ? { followCamera } : {}),
		...(cameraOffset ? { cameraOffset } : {}),
	})
}

/**
 * Restores the controlled character pose configured by the active watch
 * session. Only character snapshots are consumed, and the snapshot is dropped
 * after use so a later leave cannot teleport the character again.
 *
 * `restorePositionSource` must be read before `clearActiveWatchState()`, which
 * resets the recorded source back to 'none'.
 */
function restoreControlledSubjectPoseAfterWatch(
	restorePositionSource: WatchRestorePositionSource,
	restoreCameraPose: WatchRestoreCameraPoseSnapshot | null = null,
): boolean {
	if (restorePositionSource !== 'moveToPreviousPose') {
		return false
	}
	if (vehicleDriveState.active) {
		return false
	}
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		return false
	}
	const snapshot = consumeWatchRestorePose(watchRestorePoseStore, 'character', controlledNodeId)
	if (!snapshot) {
		return false
	}
	applyMoveToSubjectWorldPose(controlledNodeId, snapshot.position, snapshot.quaternion)

	const followCamera = snapshot.followCamera
	const obstacleState = followCamera
		? resolveWatchRestoreObstacleState(followCamera)
		: null
	resetCharacterFollowCameraState()
	if (
		followCamera
		&& obstacleState
		&& restoreCameraPose
		&& characterCameraObstacleConstraint.restoreState(obstacleState, true)
		&& restoreWatchFollowCameraContinuity(
			followCamera,
			characterFollowCameraState,
			characterFollowCameraMotionState,
		)
	) {
		// Resume from the pre-photo pose and follow session. The ordinary
		// per-frame update will take over without a cold initialization snap.
		if (snapshot.cameraOffset) {
			restoreCameraOffsetSnapshot(controlledNodeId, snapshot.cameraOffset)
		}
		applyActiveWatchRestoreCameraPose(restoreCameraPose)
		return true
	}

	// Legacy or invalid snapshots retain the previous cold-start fallback.
	const followCameraUpdated = camera ? updateCharacterFollowCamera(0, camera, true) : false
	return followCameraUpdated
}

function resetMoveToSubjectInputs(): void {
	vehicleDriveInput.throttle = 0
	vehicleDriveInput.steering = 0
	vehicleDriveInput.brake = 0
	vehicleDriveInputFlags.forward = false
	vehicleDriveInputFlags.backward = false
	vehicleDriveInputFlags.left = false
	vehicleDriveInputFlags.right = false
	vehicleDriveInputFlags.brake = false
	characterAuthorityInput.moveX = 0
	characterAuthorityInput.moveZ = 0
	characterAuthorityInput.turn = 0
	characterAuthorityInput.jump = false
	characterAuthorityInput.gait = 'analog'
	characterAuthorityInput.crouch = false
	characterAuthorityInput.interact = false
}

function finalizeMoveToSession(resolution: { type: 'continue' | 'fail'; message?: string } = { type: 'continue' }): void {
	const token = moveToRuntimeSession.token
	resetMoveToRuntimeSession(moveToRuntimeSession)
	cancelMoveToTransition()
	resetMoveToSubjectInputs()
	if (token) {
		resolveBehaviorToken(token, resolution)
	}
}

function resolveMoveToFacingYaw(subjectNodeId: string, targetPose: ReturnType<typeof buildMoveToTargetPose>): number {
	void subjectNodeId
	return resolveMoveToYawRadiansFromForward(targetPose.forward)
}

function updateMoveToSessionForFrame(deltaSeconds: number): void {
	if (!moveToRuntimeSession.active || !moveToRuntimeSession.token || !moveToRuntimeSession.subjectNodeId || !moveToRuntimeSession.targetNodeId) {
		return
	}
	const subjectNodeId = moveToRuntimeSession.subjectNodeId
	const binding = resolveMoveToSubjectBinding(subjectNodeId)
	const bindingKind = binding?.bindingKind ?? null
	const object = binding?.object ?? nodeObjectMap.get(subjectNodeId) ?? null
	if (!object) {
		finalizeMoveToSession({ type: 'fail', message: 'Move To subject object not found.' })
		return
	}
	const currentPose = getMoveToSubjectCurrentPose(subjectNodeId)
	if (!currentPose) {
		finalizeMoveToSession({ type: 'fail', message: 'Move To subject pose unavailable.' })
		return
	}
	const currentPosition = currentPose.position
	const currentQuaternion = currentPose.quaternion
	const subjectForwardAxis = resolveMoveToSubjectForwardAxis(subjectNodeId, bindingKind)
	const currentForward = resolveMoveToWorldForwardFromQuaternion(
		currentQuaternion,
		subjectForwardAxis,
		moveToTransitionCurrentForward,
	)
	currentForward.y = 0
	if (currentForward.lengthSq() <= 1e-8) {
		currentForward.set(1, 0, 0)
	} else {
		currentForward.normalize()
	}
	const currentYaw = Math.atan2(currentForward.x, currentForward.z)
	const targetPose = {
		position: moveToRuntimeSession.targetPosition.clone(),
		forward: moveToRuntimeSession.targetForward.clone(),
		up: moveToRuntimeSession.targetUp.clone(),
		quaternion: moveToRuntimeSession.targetQuaternion.clone(),
	} satisfies ReturnType<typeof buildMoveToTargetPose>
	const targetYaw = resolveMoveToFacingYaw(subjectNodeId, targetPose)
	const targetPosition = moveToRuntimeSession.targetPosition
	const positionDelta = targetPosition.clone().sub(currentPosition)
	positionDelta.y = 0
	const planarDistance = positionDelta.length()
	if (moveToRuntimeSession.subjectType === 'camera') {
		const activeCamera = camera
		if (!activeCamera) {
			finalizeMoveToSession({ type: 'fail', message: 'Camera unavailable.' })
			return
		}
		const placement = buildMoveToCameraPlacement(targetPose)
		const cameraDelta = placement.position.clone().sub(activeCamera.position)
		const cameraDistance = cameraDelta.length()
		if (cameraDistance <= MOVE_TO_SNAP_DISTANCE) {
			applyMoveToCameraTargetPose(targetPose)
			finalizeMoveToSession({ type: 'continue' })
			return
		}
		activeCamera.position.lerp(placement.position, Math.min(1, deltaSeconds * MOVE_TO_CAMERA_LERP_SPEED))
		mapControls?.target.lerp(placement.lookAt, Math.min(1, deltaSeconds * MOVE_TO_CAMERA_LERP_SPEED))
		mapControls?.update()
		return
	}
	if (moveToRuntimeSession.subjectType === 'vehicle') {
		const stopDistance = MOVE_TO_VEHICLE_STOP_DISTANCE
		const slowDistance = MOVE_TO_VEHICLE_SLOW_DISTANCE
		const yawError = resolveMoveToYawDeltaRadians(currentYaw, targetYaw)
		const shouldSnap = planarDistance <= MOVE_TO_SNAP_DISTANCE && Math.abs(yawError) <= THREE.MathUtils.degToRad(12)
		if (shouldSnap) {
			applyMoveToSubjectTargetPose(subjectNodeId, targetPose)
			finalizeMoveToSession({ type: 'continue' })
			return
		}
		const distanceBlend = THREE.MathUtils.clamp((planarDistance - stopDistance) / Math.max(1e-6, slowDistance - stopDistance), 0, 1)
		vehicleDriveInput.throttle = distanceBlend
		vehicleDriveInput.brake = planarDistance <= stopDistance ? 1 : 0
		vehicleDriveInput.steering = THREE.MathUtils.clamp(yawError / (Math.PI * 0.65), -1, 1)
		vehicleDriveInputFlags.forward = vehicleDriveInput.throttle > 0.05
		vehicleDriveInputFlags.backward = false
		vehicleDriveInputFlags.left = vehicleDriveInput.steering < -0.05
		vehicleDriveInputFlags.right = vehicleDriveInput.steering > 0.05
		vehicleDriveInputFlags.brake = vehicleDriveInput.brake > 0.5
		return
	}
	const stopDistance = MOVE_TO_CHARACTER_STOP_DISTANCE
	const slowDistance = MOVE_TO_CHARACTER_SLOW_DISTANCE
	const yawError = resolveMoveToYawDeltaRadians(currentYaw, targetYaw)
	const shouldSnap = planarDistance <= MOVE_TO_SNAP_DISTANCE && Math.abs(yawError) <= THREE.MathUtils.degToRad(10)
	if (shouldSnap) {
		applyMoveToSubjectTargetPose(subjectNodeId, targetPose)
		syncMoveToControlledCharacterCamera(moveToRuntimeSession.subjectType, subjectNodeId)
		finalizeMoveToSession({ type: 'continue' })
		return
	}
	const distanceBlend = THREE.MathUtils.clamp((planarDistance - stopDistance) / Math.max(1e-6, slowDistance - stopDistance), 0, 1)
	// The move-to runtime drives the character through relative turn input;
	// clear any keyboard intent so the two never fight for yaw control.
	characterDesiredInputYaw = null
	characterAuthorityInput.moveX = 0
	characterAuthorityInput.moveZ = planarDistance <= stopDistance ? 0 : distanceBlend
	characterAuthorityInput.turn = THREE.MathUtils.clamp(yawError / (Math.PI * 0.55), -1, 1)
	characterAuthorityInput.jump = false
	characterAuthorityInput.gait = 'analog'
	characterAuthorityInput.crouch = false
	characterAuthorityInput.interact = false
}

function resolveMoveToCharacterTargetPoseForEvent(
	subjectNodeId: string,
	targetPose: ReturnType<typeof buildMoveToTargetPose>,
): Promise<ReturnType<typeof buildMoveToCharacterTargetPose>> {
	const collider = clampCharacterControllerComponentProps(
		resolveCharacterControllerComponent(resolveNodeById(subjectNodeId))?.props ?? null,
	)
	const fallbackPose = buildMoveToCharacterTargetPose(targetPose, collider)
	const bridge = physicsBridge
	if (!bridge || !physicsBridgeSceneLoaded) {
		return Promise.resolve(fallbackPose)
	}
	const bodyNodeId = physicsBridgeCharacterBodyNodeIdByControllerNodeId.get(subjectNodeId) ?? subjectNodeId
	const subjectBodyId = physicsBridgeBodyIdByNodeId.get(bodyNodeId) ?? null
	const probe = buildMoveToGroundProbe(targetPose.position)
	return bridge.raycast({
		origin: [probe.origin.x, probe.origin.y, probe.origin.z],
		target: [probe.target.x, probe.target.y, probe.target.z],
	}).then((hit) => {
		const surfaceY = resolveMoveToGroundSurfaceY(hit, targetPose.position.y, subjectBodyId)
		return surfaceY === null
			? fallbackPose
			: buildMoveToCharacterTargetPoseOnSurface(targetPose, collider, surfaceY)
	}).catch(() => fallbackPose)
}

function beginMoveToEvent(
	event: Extract<BehaviorRuntimeEvent, { type: 'move-to' }>,
	targetNodeId: string,
	targetPose: ReturnType<typeof buildMoveToTargetPose>,
	subjectType: ReturnType<typeof resolveMoveToSubjectType>,
	subjectNodeId: string | null,
	subjectTargetPose: ReturnType<typeof buildMoveToTargetPose>,
): void {
	const resolvedSubjectNodeId = subjectNodeId ?? ''
	resetMoveToRuntimeSession(moveToRuntimeSession)
	moveToRuntimeSession.active = true
	moveToRuntimeSession.token = event.token
	moveToRuntimeSession.subjectType = subjectType
	moveToRuntimeSession.subjectNodeId = subjectNodeId
	moveToRuntimeSession.kinetics = Boolean(event.kinetics)
	moveToRuntimeSession.targetNodeId = targetNodeId
	moveToRuntimeSession.targetPosition.copy(subjectTargetPose.position)
	moveToRuntimeSession.targetForward.copy(subjectTargetPose.forward)
	moveToRuntimeSession.targetUp.copy(subjectTargetPose.up)
	moveToRuntimeSession.targetQuaternion.copy(subjectTargetPose.quaternion)
	moveToRuntimeSession.cameraTargetPosition.copy(buildMoveToCameraPlacement(targetPose).position)
	moveToRuntimeSession.cameraTargetLookAt.copy(buildMoveToCameraPlacement(targetPose).lookAt)
	if (subjectType === 'camera') {
		applyMoveToCameraTargetPose(targetPose)
		finalizeMoveToSession({ type: 'continue' })
		return
	}
	if (!event.kinetics) {
		applyMoveToSubjectTargetPose(resolvedSubjectNodeId, subjectTargetPose)
		if (subjectType === 'character') {
			const subjectObject = resolveMoveToSubjectObject(resolvedSubjectNodeId)
			if (subjectObject) {
				resetMoveToCharacterMotionTelemetry(resolvedSubjectNodeId, subjectObject)
			}
		}
		// A non-kinetic move commits the complete target pose in one frame, so the
		// controlled camera must land on that pose in the same frame as well.
		if (subjectType === 'vehicle') {
			updateVehicleDriveCamera(0, { immediate: true })
		} else {
			syncMoveToControlledCharacterCamera(subjectType, subjectNodeId)
		}
		finalizeMoveToSession({ type: 'continue' })
		return
	}
}

function handleMoveToEvent(event: Extract<BehaviorRuntimeEvent, { type: 'move-to' }>): void {
	const targetNodeId = event.targetNodeId || event.nodeId
	const targetObject = targetNodeId ? nodeObjectMap.get(targetNodeId) ?? null : null
	if (!targetObject) {
		resolveBehaviorToken(event.token, { type: 'fail', message: 'Behavior target object not found.' })
		return
	}
	const targetPose = resolveMoveToTargetPoseFromObject(targetObject)
	const subjectType = resolveMoveToSubjectType({
		vehicleActive: vehicleDriveState.active,
		hasControlledCharacter: Boolean(resolveDefaultControlledCharacterNodeId()),
	})
	const subjectNodeId = subjectType === 'camera' ? null : resolveMoveToSubjectNodeId()
	if (subjectType !== 'camera' && !subjectNodeId) {
		resolveBehaviorToken(event.token, { type: 'fail', message: 'No movable subject available.' })
		return
	}
	// Capture the pre-move pose before asynchronous surface resolution.
	captureMoveToSubjectRestorePose(subjectType, subjectNodeId)
	const resolutionVersion = ++moveToTargetResolutionVersion
	if (subjectType !== 'character' || !subjectNodeId) {
		beginMoveToEvent(event, targetNodeId, targetPose, subjectType, subjectNodeId, targetPose)
		return
	}
	void resolveMoveToCharacterTargetPoseForEvent(subjectNodeId, targetPose).then((subjectTargetPose) => {
		if (resolutionVersion !== moveToTargetResolutionVersion) {
			return
		}
		beginMoveToEvent(event, targetNodeId, targetPose, subjectType, subjectNodeId, subjectTargetPose)
	})
}

function handleSetVisibilityEvent(event: Extract<BehaviorRuntimeEvent, { type: 'set-visibility' }>) {
	applyBehaviorVisibilityChange(event.targetNodeId, event.visible, {
		getObject: (nodeId) => nodeObjectMap.get(nodeId) ?? null,
		getNode: (nodeId) => resolveNodeById(nodeId),
		syncObject: (object) => syncInstancedTransform(object),
		updateBehaviorVisibility,
	})
}

function handlePlayAnimationEvent(event: Extract<BehaviorRuntimeEvent, { type: 'play-animation' }>) {
	handleBehaviorPlayAnimationEvent(event, {
		getController: (nodeId) => nodeAnimationRuntime.get(nodeId),
		resolveClip: (nodeId, clipName) => nodeAnimationRuntime.resolveClip(nodeId, clipName),
		rebindAnimationController: rebindAnimationControllerForNode,
		playNodeAnimation: (nodeId, clipName, options) => nodeAnimationRuntime.playNodeAnimation(nodeId, clipName, options),
		stopBehaviorAnimation,
		isCharacterControllerAnimationNode,
		acquireCharacterControllerBehaviorOverride,
		releaseCharacterControllerBehaviorOverride,
		acquireCharacterPoseLock: acquireCharacterBehaviorPoseLock,
		releaseCharacterPoseLock: releaseCharacterBehaviorPoseLock,
		restartDefaultAnimation,
		resolveBehaviorToken,
		activeBehaviorAnimations,
		warnNoTarget: () => console.warn('[ScenePreview] Play animation skipped: no target node'),
		warnTargetUnavailable: (nodeId) => console.warn('[ScenePreview] Play animation skipped: target node does not expose animations', {
			nodeId,
		}),
		warnClipNotFound: (nodeId, clipName) => console.warn('[ScenePreview] Play animation skipped: clip not found', {
			targetNodeId: nodeId,
			requestedName: clipName,
		}),
		warnFailedToStart: () => console.warn('[ScenePreview] Play animation skipped: unable to start animation.'),
		warnFailedToStop: (error) => console.warn('[ScenePreview] Failed to stop animation action', error),
		warnFailedToLockPose: () => console.warn('[ScenePreview] Play animation skipped: unable to lock character pose.'),
		scheduleAnimationRetry: (callback, delayMs) => setTimeout(callback, delayMs),
		cancelAnimationRetry: (handle) => clearTimeout(handle),
	})
}

function handleTriggerBehaviorEvent(event: Extract<BehaviorRuntimeEvent, { type: 'trigger-behavior' }>) {
	dispatchPerformBehaviorEvent(event, {
		warnMissingTarget: (message) => console.warn(`[ScenePreview] Trigger behavior skipped: ${message}`),
		triggerBehaviorAction,
		processBehaviorEvents,
	})
}

function handleStopAnimationEvent(event: Extract<BehaviorRuntimeEvent, { type: 'stop-animation' }>) {
	handleBehaviorStopAnimationEvent(event, {
		isCharacterControllerAnimationNode,
		getBehaviorOverrideTokens: (nodeId) => characterControllerAnimationRuntime.getBehaviorOverrideTokens(nodeId),
		stopBehaviorAnimation,
		scheduleCharacterControllerAnimationResync,
		stopNodeAnimation: (nodeId, options) => nodeAnimationRuntime.stopNodeAnimation(nodeId, options),
	})
}

function setCameraViewState(mode: CameraViewMode, targetNodeId: string | null = null): void {
	cameraViewState.mode = mode
	cameraViewState.watchTargetId = mode === 'watching' ? targetNodeId : null
}

function isCameraWatchRedundant(targetNodeId: string | null): boolean {
	if (!targetNodeId) {
		return false
	}
	return cameraViewState.mode === 'watching' && cameraViewState.watchTargetId === targetNodeId
}

function isWatchCameraLocked(): boolean {
	return cameraViewState.mode === 'watching' && activeWatchRestoreSnapshot.value !== null
}

function resolveViewPointPropsForNodeId(nodeId: string | null): ViewPointComponentProps | null {
	if (!nodeId) {
		return null
	}
	const node = resolveNodeById(nodeId)
	if (!node) {
		return null
	}
	return resolveViewPointComponentProps(
		(node.components?.[VIEW_POINT_COMPONENT_TYPE] as SceneNodeComponentState<ViewPointComponentProps> | undefined) ?? null,
	)
}

function captureCameraProjectionState(activeCamera: THREE.PerspectiveCamera): CameraProjectionState {
	return {
		fov: activeCamera.fov,
		near: activeCamera.near,
		far: activeCamera.far,
		zoom: activeCamera.zoom,
	}
}

function applyCameraProjectionState(activeCamera: THREE.PerspectiveCamera, projection: CameraProjectionState): void {
	activeCamera.fov = projection.fov
	activeCamera.near = projection.near
	activeCamera.far = Math.max(projection.near + 1e-3, projection.far)
	activeCamera.zoom = projection.zoom
	activeCamera.updateProjectionMatrix()
}

function resolveCameraTweenTarget(activeCamera: THREE.PerspectiveCamera): THREE.Vector3 {
	if (mapControls) {
		return mapControls.target.clone()
	}
	return activeCamera.position.clone().add(activeCamera.getWorldDirection(new THREE.Vector3()))
}

function captureWatchRestoreSnapshotIfNeeded(targetNodeId: string | null): void {
	if (activeWatchRestoreSnapshot.value && isCameraWatchRedundant(targetNodeId)) {
		return
	}
	activeWatchRestoreSnapshot.value = captureViewControlSnapshot()
	watchUiRestoreState.value = {
		isDebugMenuOpen: isDebugMenuOpen.value,
		isVolumeMenuOpen: isVolumeMenuOpen.value,
	}
}

function clearActiveWatchState(): void {
	activeWatchRestoreSnapshot.value = null
	activeWatchRestorePositionSource.value = 'none'
	watchUiRestoreState.value = null
}

function restoreWatchUiState(): void {
	const snapshot = watchUiRestoreState.value
	if (!snapshot) {
		return
	}
	isDebugMenuOpen.value = snapshot.isDebugMenuOpen
	isVolumeMenuOpen.value = snapshot.isVolumeMenuOpen
}

function startCameraLookTween(params: {
	toPosition: THREE.Vector3
	toTarget: THREE.Vector3
	toProjection?: CameraProjectionState | null
	duration: number
	onComplete?: (() => void) | null
}): void {
	const activeCamera = camera
	if (!activeCamera) {
		params.onComplete?.()
		return
	}
	const fromPosition = activeCamera.position.clone()
	const fromTarget = resolveCameraTweenTarget(activeCamera)
	const fromProjection = captureCameraProjectionState(activeCamera)
	const toProjection = params.toProjection
		? {
			fov: params.toProjection.fov,
			near: params.toProjection.near,
			far: Math.max(params.toProjection.near + 1e-3, params.toProjection.far),
			zoom: params.toProjection.zoom,
		}
		: fromProjection
	activeCameraLookTween = {
		mode: 'orbit',
		fromPosition,
		toPosition: params.toPosition.clone(),
		fromTarget,
		toTarget: params.toTarget.clone(),
		fromProjection,
		toProjection,
		duration: Math.max(0, params.duration),
		elapsed: 0,
		onComplete: params.onComplete ?? null,
	}
	scenePreviewPerf.markInstancedCullingDirty()
}

function leaveActiveWatchView(): void {
	const snapshot = activeWatchRestoreSnapshot.value
	const activeCamera = camera
	const restoreCameraPose = resolveActiveWatchRestoreCameraPose()
	if (!snapshot || !activeCamera) {
		return
	}
	// Commit the exit synchronously; leaving watch never creates a camera tween.
	activeCameraLookTween = null
	// Read before clearActiveWatchState(): clearing resets the source to 'none'.
	const restorePositionSource = activeWatchRestorePositionSource.value
	applyViewControlSnapshot(snapshot)
	restoreWatchUiState()
	clearActiveWatchState()
	const followCameraSynced = restoreControlledSubjectPoseAfterWatch(
		restorePositionSource,
		restoreCameraPose,
	)
	if (restoreCameraPose && !followCameraSynced) {
		applyActiveWatchRestoreCameraPose(restoreCameraPose)
	}
	scenePreviewPerf.markInstancedCullingDirty()
}

function performWatchFocus(targetNodeId: string | null, caging = false): { success: boolean; message?: string } {
	const activeCamera = camera
	if (!activeCamera) {
		return { success: false, message: 'Camera unavailable' }
	}
	const resolvedTarget = targetNodeId ?? null
	if (!resolvedTarget) {
		return { success: false, message: 'Target node not provided' }
	}
	if (isCameraWatchRedundant(resolvedTarget)) {
		setCameraCaging(Boolean(caging))
		return { success: true }
	}
	activeCameraLookTween = null
	captureWatchRestoreSnapshotIfNeeded(resolvedTarget)
	const viewPointProps = resolveViewPointPropsForNodeId(resolvedTarget)
	const targetObject = nodeObjectMap.get(resolvedTarget) ?? null
	if (viewPointProps && targetObject) {
		targetObject.updateWorldMatrix(true, false)
		const pose = resolveViewPointWorldCameraPose(targetObject.matrixWorld, viewPointProps)
		startCameraLookTween({
			toPosition: pose.position.clone(),
			toTarget: pose.target.clone(),
			toProjection: {
				fov: pose.fov,
				near: pose.near,
				far: pose.far,
				zoom: pose.zoom,
			},
			duration: CAMERA_WATCH_TWEEN_DURATION,
			onComplete: () => {
				if (camera) {
					applyViewPointCameraProjection(camera, viewPointProps)
				}
				scenePreviewPerf.markInstancedCullingDirty()
			},
		})
		setCameraCaging(Boolean(caging))
		setCameraViewState('watching', resolvedTarget)
		return { success: true }
	}
	const focus = resolveNodeAnchorPoint(resolvedTarget, tempTarget) ?? resolveNodeFocusPoint(resolvedTarget, tempTarget)
	if (!focus) {
		clearActiveWatchState()
		return { success: false, message: 'Target node not found' }
	}
	const focusPoint = focus.clone()
	if (focusPoint.distanceToSquared(activeCamera.position) < 1e-8) {
		focusPoint.copy(activeCamera.position).add(activeCamera.getWorldDirection(tempDirection).normalize())
	}
	startCameraLookTween({
		toPosition: activeCamera.position.clone(),
		toTarget: focusPoint,
		toProjection: captureCameraProjectionState(activeCamera),
		duration: CAMERA_WATCH_TWEEN_DURATION,
	})
	setCameraCaging(Boolean(caging))
	setCameraViewState('watching', resolvedTarget)
	scenePreviewPerf.markInstancedCullingDirty()
	return { success: true }
}

function handleWatchNodeEvent(event: Extract<BehaviorRuntimeEvent, { type: 'watch-node' }>) {
	const targetId = event.targetNodeId ?? event.nodeId ?? null
	const result = performWatchFocus(targetId, event.caging)
	if (!result.success) {
		resolveBehaviorToken(event.token, { type: 'fail', message: result.message })
		return
	}
	// A successful Watch becomes the active camera owner after a camera shot.
	cameraShotFinalPoseHeld = false
	releaseCameraNodeReferencePoseHold()
	// Remember the configured leave-restore source for this watch session.
	activeWatchRestorePositionSource.value = event.restorePositionSource
	resolveBehaviorToken(event.token, { type: 'continue' })
}

function handleCameraNodeReferenceEvent(event: Extract<BehaviorRuntimeEvent, { type: 'set-camera-from-node' }>) {
	const activeCamera = camera
	const targetObject = nodeObjectMap.get(event.targetNodeId) ?? null
	recordCameraDebug('node-reference-enter', {
		behaviorId: event.behaviorId,
		targetNodeId: event.targetNodeId,
		targetAvailable: Boolean(targetObject),
		cameraAvailable: Boolean(activeCamera),
		state: buildCameraRecoveryDebugState(),
	})
	if (!activeCamera) {
		recordCameraDebug('node-reference-fail', { reason: 'camera-unavailable', targetNodeId: event.targetNodeId })
		resolveBehaviorToken(event.token, { type: 'fail', message: 'Camera unavailable' })
		return
	}
	if (!targetObject) {
		recordCameraDebug('node-reference-fail', { reason: 'target-node-missing', targetNodeId: event.targetNodeId })
		resolveBehaviorToken(event.token, {
			type: 'fail',
			message: `Camera reference node ${event.targetNodeId} was not found`,
		})
		return
	}
	targetObject.updateWorldMatrix(true, false)
	const pose = resolveCameraNodeReferencePose(
		targetObject.getWorldPosition(new THREE.Vector3()),
		targetObject.getWorldQuaternion(new THREE.Quaternion()),
	)
	if (!pose) {
		recordCameraDebug('node-reference-fail', { reason: 'invalid-world-transform', targetNodeId: event.targetNodeId })
		resolveBehaviorToken(event.token, {
			type: 'fail',
			message: `Camera reference node ${event.targetNodeId} has an invalid world transform`,
		})
		return
	}
	cancelCameraShotRuntime('Superseded by a node-reference camera pose.', true)
	activeCameraLookTween = null
	setCameraCaging(false)
	if (activeWatchRestoreSnapshot.value) {
		clearActiveWatchState()
	}
	if (!applyCameraNodeReferencePose(pose, event.targetNodeId)) {
		resolveBehaviorToken(event.token, { type: 'fail', message: 'Camera unavailable' })
		return
	}
	setCameraViewState('level')
	resolveBehaviorToken(event.token, { type: 'continue' })
}

function handleCameraShotEvent(event: Extract<BehaviorRuntimeEvent, { type: 'camera-shot' }>) {
	if (!camera) {
		if (event.token) {
			resolveBehaviorToken(event.token, { type: 'fail', message: 'Camera unavailable' })
		}
		return
	}
	cancelCameraShotRuntime('Superseded by a newer camera shot.', true)
	releaseCameraNodeReferencePoseHold()
	activeCameraLookTween = null
	setCameraCaging(false)
	const startPose: CameraShotPose = {
		position: camera.position.clone(),
		quaternion: camera.quaternion.clone(),
		target: mapControls?.target.clone() ?? camera.position.clone(),
		fov: camera.fov,
		near: camera.near,
		far: camera.far,
		zoom: camera.zoom,
	}
	const timeline = createCameraShotTimeline(event.params, {
		startPose,
		resolveViewPoint: resolveCameraShotViewPoint,
		resolveLookAtNode: resolveCameraShotLookAt,
	})
	if (!timeline.hasValidGeometry) {
		if (event.token) {
			resolveBehaviorToken(event.token, {
				type: 'fail',
				message: 'Camera Shot requires at least two valid View Point keyframes.',
			})
		}
		return
	}
	const runtime: ActiveCameraShotRuntime = {
		timeline,
		elapsed: 0,
		token: event.token ?? null,
		endPolicy: event.params.endPolicy,
		restoreState: {
			...startPose,
			position: startPose.position.clone(),
			quaternion: startPose.quaternion.clone(),
			target: startPose.target.clone(),
			controlsEnabled: mapControls?.enabled ?? false,
			viewMode: cameraViewState.mode,
			viewTargetNodeId: cameraViewState.watchTargetId,
		},
	}
	activeCameraShotRuntime = runtime
	if (mapControls) {
		mapControls.enabled = false
	}
	applyCameraShotRuntimeSample(camera, timeline.sampleAt(0))
	if (timeline.totalDurationSeconds <= 0) {
		finishCameraShotRuntime(runtime)
	}
}

function truncatePurposeButtonLabel(label: string, maxVisibleChars = 6): string {
	const trimmed = label.trim()
	if (!trimmed) {
		return ''
	}
	const chars = Array.from(trimmed)
	if (chars.length <= maxVisibleChars) {
		return trimmed
	}
	return `${chars.slice(0, maxVisibleChars).join('')}…`
}

function resolvePurposeButtonLabel(button: ShowPurposeBehaviorButton): string {
	const explicit = button.label?.trim()
	if (explicit) {
		return explicit
	}
	const sequenceLabel = resolvePerformSequenceLabel(currentDocument?.nodes ?? [], button.targetNodeId, button.targetSequenceId)
	if (sequenceLabel) {
		return sequenceLabel
	}
	return button.targetSequenceId ?? '未命名按钮'
}

function resolvePurposeButtonDisplayLabel(button: ShowPurposeBehaviorButton): string {
	return truncatePurposeButtonLabel(resolvePurposeButtonLabel(button), 6)
}

function estimatePurposeControlGroupSize(buttons: ShowPurposeBehaviorButton[]): { widthPx: number; heightPx: number } {
	const longestLabelLength = buttons.reduce((max, button) => {
		const length = Array.from(resolvePurposeButtonDisplayLabel(button)).length
		return Math.max(max, length)
	}, 0)
	const buttonCount = Math.max(buttons.length, 1)
	return {
		widthPx: Math.min(180, Math.max(104, 58 + (longestLabelLength * 10))),
		heightPx: Math.min(180, Math.max(34, (buttonCount * 31) + ((buttonCount - 1) * 6) + 8)),
	}
}

function showPurposeControls(buttons: ShowPurposeBehaviorButton[], sourceNodeId: string | null): void {
	const nodeId = sourceNodeId?.trim() ?? ''
	if (!nodeId) {
		return
	}
	const normalizedButtons = Array.isArray(buttons) ? buttons.slice() : []
	if (!normalizedButtons.length) {
		hidePurposeControls(nodeId)
		return
	}
	const existingIndex = purposeControlEntries.value.findIndex((entry) => entry.nodeId === nodeId)
	const existingPlacement = existingIndex >= 0 ? purposeControlEntries.value[existingIndex]?.placement : null
	const nextEntry: PurposeControlRecord = {
		nodeId,
		buttons: normalizedButtons,
		placement: existingPlacement ?? {
			xPercent: 50,
			yPercent: 50,
			scale: 1,
			opacity: 1,
			distanceMeters: 0,
			distanceLabel: '--',
		},
	}
	if (existingIndex >= 0) {
		purposeControlEntries.value.splice(existingIndex, 1, nextEntry)
	} else {
		purposeControlEntries.value = [...purposeControlEntries.value, nextEntry]
	}
}

function hidePurposeControls(nodeId: string | null = null): void {
	if (!nodeId) {
		purposeControlEntries.value = []
		return
	}
	const normalizedNodeId = nodeId.trim()
	if (!normalizedNodeId) {
		return
	}
	purposeControlEntries.value = purposeControlEntries.value.filter((entry) => entry.nodeId !== normalizedNodeId)
}

function handleShowPurposeControlsEvent(
	event: Extract<BehaviorRuntimeEvent, { type: 'show-purpose-controls' }>,
): void {
	showPurposeControls(event.buttons ?? [], event.nodeId ?? null)
}

function handleHidePurposeControlsEvent(event: Extract<BehaviorRuntimeEvent, { type: 'hide-purpose-controls' }>): void {
	hidePurposeControls(event.nodeId ?? null)
}

function handlePurposeButtonClick(entry: PurposeControlRecord, button: ShowPurposeBehaviorButton): void {
	const targetNodeId = button.targetNodeId?.trim() ?? ''
	const targetSequenceId = button.targetSequenceId?.trim() ?? ''
	if (!targetNodeId || !targetSequenceId) {
		console.warn('[ScenePreview] Purpose button ignored: incomplete target configuration')
		return
	}
	const results = triggerBehaviorAction(
		targetNodeId,
		'perform',
		{
			payload: {
				sourceNodeId: entry.nodeId,
			},
		},
		{ sequenceId: targetSequenceId },
	)
	if (!results.length) {
		console.warn('[ScenePreview] Purpose button target sequence produced no events')
		return
	}
	purposeControlEntries.value = removePurposeControlButton(
		purposeControlEntries.value,
		entry.nodeId,
		button.id,
	)
	processBehaviorEvents(results)
}

function updatePurposeControlsPlacement(activeCamera: THREE.Camera | null, delta: number): void {
	const entries = purposeControlEntries.value
	if (!entries.length || !activeCamera) {
		return
	}
	const viewportWidth = Math.max(1, lanternViewportSize.width || 375)
	const viewportHeight = Math.max(1, lanternViewportSize.height || 667)
	const candidates = entries.flatMap((entry) => {
		const object = nodeObjectMap.get(entry.nodeId) ?? null
		if (!object) {
			return []
		}
		object.updateWorldMatrix(true, false)
		resolvePurposeOverlayAnchorWorldPosition(object, purposeAnchorScratch)
		advanceCameraOffsetOverrides(delta)
		const size = estimatePurposeControlGroupSize(entry.buttons)
		const placement = computePurposeOverlayPlacement({
			anchorWorld: purposeAnchorScratch,
			referenceWorld: activeCamera.position,
			camera: activeCamera,
			viewportWidth,
			viewportHeight,
			closeFadeDistance: SIGNBOARD_CLOSE_FADE_DISTANCE,
			minScreenYPercent: SIGNBOARD_MIN_SCREEN_Y_PERCENT,
			estimatedWidthPx: size.widthPx,
			estimatedHeightPx: size.heightPx,
		})
		if (!placement) {
			return []
		}
		return [{
			id: entry.nodeId,
			placement,
			estimatedWidthPx: size.widthPx,
			estimatedHeightPx: size.heightPx,
		}]
	})
	if (!candidates.length) {
		purposeControlEntries.value = []
		return
	}
	const resolvedPlacements = resolvePurposeOverlayPlacements({
		placements: candidates,
		viewportWidth,
		viewportHeight,
		screenMarginPx: 12,
	})
	const placementByNodeId = new Map(resolvedPlacements.map((entry) => [entry.id, entry.placement] as const))
	purposeControlEntries.value = entries
		.map((entry) => {
			const placement = placementByNodeId.get(entry.nodeId)
			if (!placement) {
				return null
			}
			return {
				...entry,
				placement,
			}
		})
		.filter((entry): entry is PurposeControlRecord => entry !== null)
}

function resolvePurposeControlStyle(entry: PurposeControlRecord): Record<string, string> {
	return {
		left: `${entry.placement.xPercent}%`,
		top: `${entry.placement.yPercent}%`,
		transform: `translate(-50%, -100%) scale(${Math.max(0.75, Math.min(1.1, entry.placement.scale))})`,
		opacity: `${Math.max(0.35, Math.min(1, entry.placement.opacity))}`,
	}
}

function handleLookLevelEvent(event: Extract<BehaviorRuntimeEvent, { type: 'look-level' }>) {
	const activeCamera = camera
	if (!activeCamera) {
		resolveBehaviorToken(event.token, { type: 'fail', message: 'Camera unavailable' })
		return
	}
	releaseCameraNodeReferencePoseHold()
	resetCameraToLevelView()
	resolveBehaviorToken(event.token, { type: 'continue' })
}

function handleCameraOffsetEvent(event: Extract<BehaviorRuntimeEvent, { type: 'camera-offset' }>) {
	const targetNodeId = resolveCameraOffsetTargetNodeId() ?? event.targetNodeId ?? event.nodeId ?? null
	if (!targetNodeId) {
		resolveBehaviorToken(event.token, { type: 'fail', message: 'No node provided to offset.' })
		return
	}
	releaseCameraNodeReferencePoseHold()
	setCameraOffsetOverride(
		targetNodeId,
		event.cameraFollowDistance,
		event.cameraFollowHeight,
		event.cameraFront,
		true,
	)
	if (camera) {
		updateCharacterFollowCamera(0, camera, true)
	}
	resolveBehaviorToken(event.token, { type: 'continue' })
}

function handleCameraRestoreEvent(event: Extract<BehaviorRuntimeEvent, { type: 'camera-restore' }>) {
	recordCameraDebug('restore-camera-enter', {
		behaviorId: event.behaviorId,
		eventTargetNodeId: event.targetNodeId,
		state: buildCameraRecoveryDebugState(),
	})
	beginCameraRecoveryTrace('restoreCamera')
	const releasedNodeReferencePose = releaseCameraNodeReferencePoseHold(true, 'restoreCamera')
	const targetNodeId = resolveCameraOffsetTargetNodeId() ?? event.targetNodeId ?? event.nodeId ?? null
	if (!targetNodeId) {
		recordCameraDebug('restore-camera-fail', {
			reason: 'missing-target-node',
			releasedNodeReferencePose,
			state: buildCameraRecoveryDebugState(),
		})
		resolveBehaviorToken(event.token, { type: 'fail', message: 'No node provided to restore.' })
		return
	}
	const cameraState = cameraOffsetOverrides.get(targetNodeId)
	if (
		characterPoseLockRuntime.isNodeLocked(targetNodeId)
		&& cameraState?.kind === 'offset'
		&& cameraState.targetFrontBlend > 0
	) {
		recordCameraDebug('restore-camera-deferred', {
			reason: 'character-pose-locked-with-front-offset',
			targetNodeId,
			releasedNodeReferencePose,
			state: buildCameraRecoveryDebugState(),
		})
		resolveBehaviorToken(event.token, { type: 'continue' })
		return
	}
	clearCameraOffsetOverride(targetNodeId)
	let immediateFollowAttempted = false
	let immediateFollowResult: boolean | null = null
	if (releasedNodeReferencePose && camera && characterCameraMode.value === 'follow' && !vehicleDriveState.active) {
		const controlledNodeId = resolveDefaultControlledCharacterNodeId()
		if (controlledNodeId && !characterPoseLockRuntime.isNodeLocked(controlledNodeId)) {
			immediateFollowAttempted = true
			resetCharacterFollowCameraState()
			immediateFollowResult = updateCharacterFollowCamera(0, camera, true)
		}
	}
	recordCameraDebug('restore-camera-complete', {
		targetNodeId,
		releasedNodeReferencePose,
		hadOffsetOverride: Boolean(cameraState),
		immediateFollowAttempted,
		immediateFollowResult,
		state: buildCameraRecoveryDebugState(),
	})
	resolveBehaviorToken(event.token, { type: 'continue' })
}

async function ensureScenePreviewExportDocument(document: StoredSceneDocument) {
	const bundle = await prepareStoredSceneJsonExportBundle(document, SCENE_PREVIEW_EXPORT_OPTIONS)
	return bundle.document
}

function logPreviewDiagnosticsSummary(summary: SceneAssetDiagnosticsSummary | undefined): void {
	if (!summary || summary.totalIssueCount <= 0) {
		return
	}
	console.groupCollapsed(
		`[ScenePreview] asset diagnostics summary: ${summary.blockingIssueCount} blocking, ${summary.warningIssueCount} warning`,
	)
	summary.items.forEach((item) => {
		const payload = {
			severity: item.severity,
			code: item.code,
			assetId: item.assetId ?? null,
			locations: item.locations,
		}
		const payloadText = formatDebugJson(payload)
		if (item.severity === 'error') {
			console.error(item.message, payloadText)
		} else {
			console.warn(item.message, payloadText)
		}
	})
	console.groupEnd()
}

function isSceneJsonExportDocument(raw: unknown): raw is SceneJsonExportDocument {
	if (!raw || typeof raw !== 'object') {
		return false
	}
	const candidate = raw as Partial<SceneJsonExportDocument>
	return typeof candidate.id === 'string' && Array.isArray(candidate.nodes)
}
async function buildPreviewRuntimeDocument(
	document: SceneJsonExportDocument,
	options: {
		groundHeightSidecar?: ArrayBuffer | null
		groundScatterSidecar?: ArrayBuffer | null
		sourceDocument?: StoredSceneDocument | SceneJsonExportDocument | null
	} = {},
): Promise<SceneJsonExportDocument> {
	const preparedRuntime = await prepareRuntimeGroundSceneDocument(document)
	const runtimeDocument = preparedRuntime.document
	const defaultSteerNodeId = resolveDefaultSteerBinding(document)
	pendingDefaultSteerDriveEvent.value = defaultSteerNodeId ? buildDefaultSteerDriveEvent(defaultSteerNodeId) : null
	pendingDefaultCharacterControlNodeId.value = resolveDefaultCharacterSteerNodeId(document)
	const groundNode = resolveSharedDocumentGroundNode(runtimeDocument)
	const sidecar = await resolvePreviewGroundHeightSidecar(runtimeDocument.id, groundNode, options.groundHeightSidecar)
	const scatterSidecar = options.groundScatterSidecar ?? await useScenesStore().loadGroundScatterSidecar(runtimeDocument.id)
	const scatterStore = useGroundScatterStore()
	if (groundNode && groundNode.dynamicMesh && sidecar && isGroundDynamicMesh(groundNode.dynamicMesh)) {
		groundNode.dynamicMesh = createGroundRuntimeMeshFromSidecar(groundNode.dynamicMesh, sidecar)
	}
	if (groundNode) {
		const dynamicGround = isGroundDynamicMesh(groundNode.dynamicMesh)
			? (groundNode.dynamicMesh as GroundDynamicMesh & {
				terrainScatter?: unknown
			})
			: null
		const embeddedScatter = dynamicGround?.terrainScatter
		const hasEmbeddedScatter = Boolean(
			embeddedScatter
			&& typeof embeddedScatter === 'object'
			&& Array.isArray((embeddedScatter as { layers?: unknown[] }).layers)
			&& (embeddedScatter as { layers: unknown[] }).layers.length > 0,
		)
		if (scatterSidecar) {
			await scatterStore.hydrateSceneDocument(runtimeDocument.id, groundNode, scatterSidecar)
		} else if (hasEmbeddedScatter) {
			scatterStore.replaceTerrainScatter(
				runtimeDocument.id,
				groundNode.id,
				JSON.parse(JSON.stringify(embeddedScatter)),
				{ bumpRuntimeVersion: false, reason: 'preview-embedded-document' },
			)
		} else {
			await scatterStore.hydrateSceneDocument(runtimeDocument.id, groundNode, null)
		}

		attachGroundScatterRuntimeToNode(runtimeDocument.id, groundNode)
	}
	attachRoadCollisionCompiledExportToDocument(runtimeDocument)
	const actorRuntimeDocument = typeof structuredClone === 'function'
		? structuredClone(runtimeDocument)
		: JSON.parse(JSON.stringify(runtimeDocument)) as SceneJsonExportDocument
	ensureGuideRouteDebugActors(actorRuntimeDocument)
	ensureSceneActorAutoTourComponents(actorRuntimeDocument)
	return actorRuntimeDocument
}

async function switchToProjectScene(sceneId: string): Promise<void> {
	const trimmed = sceneId.trim()
	if (!trimmed) {
		appendWarningMessage('No scene provided to load.')
		return
	}
	const entry = projectSceneIndex.get(trimmed) ?? null
	if (!entry) {
		appendWarningMessage('Failed to locate scene in project bundle.')
		return
	}
	const token = beginSceneSwitch()
	try {
		statusMessage.value = 'Loading scene...'
		const timestamp = new Date().toISOString()
		if (entry.kind === 'embedded') {
			cleanupForUnrelatedSceneSwitch()
			const waitApplied = waitForSnapshotApplied(timestamp, token)
			const runtimeDocument = await buildPreviewRuntimeDocument(entry.document, {
				sourceDocument: entry.document,
				groundHeightSidecar: entry.groundHeightSidecar,
				groundScatterSidecar: entry.groundScatterSidecar,
			})
			applySnapshot({
				revision: nextSnapshotRevision(),
				document: runtimeDocument,
				timestamp,
			})
			await waitApplied
			statusMessage.value = ''
			return
		}
		if (entry.kind === 'external') {
			const text = await fetchTextFromUrl(entry.sceneJsonUrl)
			const parsed = JSON.parse(text) as unknown
			if (!isSceneJsonExportDocument(parsed)) {
				throw new Error('Invalid scene document')
			}
			if (sceneSwitchToken !== token) {
				return
			}
			cleanupForUnrelatedSceneSwitch()
			const waitApplied = waitForSnapshotApplied(timestamp, token)
			const runtimeDocument = await buildPreviewRuntimeDocument(parsed)
			applySnapshot({
				revision: nextSnapshotRevision(),
				document: runtimeDocument,
				timestamp,
			})
			await waitApplied
			statusMessage.value = ''
			return
		}
	} catch (error) {
		console.error('[ScenePreview] Failed to switch scene', error)
		appendWarningMessage('Failed to load scene. Please try again later.')
		statusMessage.value = 'Failed to load scene. Please try again later.'
	} finally {
		await endSceneSwitch(token)
	}
}

async function handleLoadSceneEvent(event: Extract<BehaviorRuntimeEvent, { type: 'load-scene' }>) {
	const sceneId = typeof event.sceneId === 'string' ? event.sceneId.trim() : ''
	if (!sceneId) {
		appendWarningMessage('No scene provided to load.')
		return
	}

	const shouldPushToStack = event.pushToStack === true
	if (shouldPushToStack) {
		saveCurrentSceneStateForMap(sceneId)
	}

	if (projectBundle.value) {
		await switchToProjectScene(sceneId)
		return
	}

	if (shouldPushToStack) {
		// Manual navigation should disable live preview snapshots; otherwise BroadcastChannel
		// updates can overwrite the newly loaded scene.
		ensureManualSceneNavigationMode()
	}

	const token = beginSceneSwitch()
	try {
		statusMessage.value = 'Loading scene...'
		const scenesStore = useScenesStore()
		const document = await scenesStore.loadSceneDocument(sceneId)
		if (!document) {
			appendWarningMessage('Failed to load scene document.')
			statusMessage.value = ''
			return
		}
		const exportDocument = await ensureScenePreviewExportDocument(document)
		const runtimeDocument = await buildPreviewRuntimeDocument(exportDocument, {
			sourceDocument: document,
		})
		if (sceneSwitchToken !== token) {
			return
		}
		cleanupForUnrelatedSceneSwitch()
		const timestamp = new Date().toISOString()
		const waitApplied = waitForSnapshotApplied(timestamp, token)
		applySnapshot({
			revision: nextSnapshotRevision(),
			document: runtimeDocument,
			timestamp,
		})
		await waitApplied
	} catch (error) {
		console.error('[ScenePreview] Failed to load scene', error)
		appendWarningMessage('Failed to load scene. Please try again later.')
		statusMessage.value = 'Failed to load scene. Please try again later.'
	} finally {
		await endSceneSwitch(token)
	}
}

const sceneStackVec3ToTuple = (value: THREE.Vector3): Vec3Tuple => [value.x, value.y, value.z]

const sceneStackApplyVec3Tuple = (target: THREE.Vector3, value: Vec3Tuple): void => {
	target.set(value[0], value[1], value[2])
}

const sceneStackQuatToTuple = (value: THREE.Quaternion): QuatTuple => [value.x, value.y, value.z, value.w]

const sceneStackApplyQuatTuple = (target: THREE.Quaternion, value: QuatTuple): void => {
	target.set(value[0], value[1], value[2], value[3])
}

function captureSceneNodeTransformSnapshot(): Record<string, SceneNodeTransformSnapshot> {
	const snapshot: Record<string, SceneNodeTransformSnapshot> = {}
	for (const [nodeId, node] of previewNodeMap.entries()) {
		const component = resolveEnabledComponentState(node, SCENE_STATE_ANCHOR_COMPONENT_TYPE)
		if (!component) {
			continue
		}
		const object = nodeObjectMap.get(nodeId)
		if (!object) {
			continue
		}
		snapshot[nodeId] = {
			position: sceneStackVec3ToTuple(object.position),
			quaternion: sceneStackQuatToTuple(object.quaternion),
			scale: sceneStackVec3ToTuple(object.scale),
		}
	}
	return snapshot
}

function applySceneNodeTransformSnapshot(snapshot: Record<string, SceneNodeTransformSnapshot>): void {
	Object.entries(snapshot).forEach(([nodeId, transform]) => {
		const object = nodeObjectMap.get(nodeId)
		if (!object) {
			return
		}
		sceneStackApplyVec3Tuple(object.position, transform.position)
		sceneStackApplyQuatTuple(object.quaternion, transform.quaternion)
		sceneStackApplyVec3Tuple(object.scale, transform.scale)
		object.updateMatrixWorld(true)
	})
}

function captureViewControlSnapshot(): SceneViewControlSnapshot | null {
	if (!camera) {
		return null
	}
	const mapTarget = mapControls ? sceneStackVec3ToTuple(mapControls.target) : null
	return {
		cameraViewState: {
			mode: cameraViewState.mode,
			watchTargetId: cameraViewState.watchTargetId,
		},
		isCameraCaged: isCameraCaged.value,
		camera: {
			position: sceneStackVec3ToTuple(camera.position),
			quaternion: sceneStackQuatToTuple(camera.quaternion),
			up: sceneStackVec3ToTuple(camera.up),
			fov: camera.fov,
			near: camera.near,
			far: camera.far,
			zoom: camera.zoom,
		},
		mapTarget,
		lastOrbit: {
			position: sceneStackVec3ToTuple(lastOrbitState.position),
			target: sceneStackVec3ToTuple(lastOrbitState.target),
		},
		nodeTransforms: captureSceneNodeTransformSnapshot(),
	}
}

function applyViewControlSnapshot(snapshot: SceneViewControlSnapshot): void {
	if (!camera) {
		return
	}
	activeCameraLookTween = null
	cameraViewState.mode = snapshot.cameraViewState.mode
	cameraViewState.watchTargetId = snapshot.cameraViewState.watchTargetId

	setCameraCaging(snapshot.isCameraCaged, { force: true })

	sceneStackApplyVec3Tuple(camera.position, snapshot.camera.position)
	sceneStackApplyQuatTuple(camera.quaternion, snapshot.camera.quaternion)
	sceneStackApplyVec3Tuple(camera.up, snapshot.camera.up)
	camera.fov = snapshot.camera.fov
	camera.near = snapshot.camera.near
	camera.far = snapshot.camera.far
	camera.zoom = snapshot.camera.zoom
	camera.updateProjectionMatrix()
	camera.updateMatrixWorld(true)

	// Restore view caches used by the preview camera state.
	sceneStackApplyVec3Tuple(lastOrbitState.position, snapshot.lastOrbit.position)
	sceneStackApplyVec3Tuple(lastOrbitState.target, snapshot.lastOrbit.target)

	if (mapControls && snapshot.mapTarget) {
		sceneStackApplyVec3Tuple(mapControls.target, snapshot.mapTarget)
		mapControls.update()
	}

	updateCameraControlActivation()
	updateCanvasCursor()
}

function saveCurrentSceneStateForMap(nextSceneId: string | null = null): void {
	const currentId = currentDocument?.id?.trim() ?? ''
	if (!currentId) {
		return
	}
	const trimmedNextId = nextSceneId?.trim() ?? ''
	if (trimmedNextId && currentId === trimmedNextId) {
		return
	}
	const view = captureViewControlSnapshot()
	if (!view) {
		return
	}
	sceneStateById.set(currentId, view)
	if (trimmedNextId) {
		previousSceneById.set(trimmedNextId, currentId)
	}
}

function ensureManualSceneNavigationMode(): void {
	if (!unsubscribe) {
		return
	}
	// Stop applying incoming live preview snapshots immediately.
	livePreviewEnabled = false
	try {
		unsubscribe?.()
	} finally {
		unsubscribe = null
	}
	if (!liveUpdatesDisabledSourceUrl.value) {
		liveUpdatesDisabledSourceUrl.value = 'manual-scene-navigation'
	}
}

async function restoreSceneFromSnapshot(sceneId: string, view: SceneViewControlSnapshot): Promise<void> {
	if (projectBundle.value) {
		await switchToProjectScene(sceneId)
		applyViewControlSnapshot(view)
		applySceneNodeTransformSnapshot(view.nodeTransforms)
		return
	}
	const token = beginSceneSwitch()
	try {
		statusMessage.value = 'Loading scene...'
		const scenesStore = useScenesStore()
		const document = await scenesStore.loadSceneDocument(sceneId)
		if (!document) {
			appendWarningMessage('Failed to load scene document.')
			statusMessage.value = ''
			return
		}
		const exportDocument = await ensureScenePreviewExportDocument(document)
		const runtimeDocument = await buildPreviewRuntimeDocument(exportDocument)
		if (sceneSwitchToken !== token) {
			return
		}
		cleanupForUnrelatedSceneSwitch()
		const timestamp = new Date().toISOString()
		const waitApplied = waitForSnapshotApplied(timestamp, token)
		applySnapshot({
			revision: nextSnapshotRevision(),
			document: runtimeDocument,
			timestamp,
		})
		await waitApplied
		if (sceneSwitchToken !== token) {
			return
		}
		applyViewControlSnapshot(view)
		applySceneNodeTransformSnapshot(view.nodeTransforms)
	} catch (error) {
		console.error('[ScenePreview] Failed to restore scene', error)
		appendWarningMessage('Failed to restore scene. Please try again later.')
		statusMessage.value = 'Failed to load scene. Please try again later.'
	} finally {
		await endSceneSwitch(token)
	}
}

async function handleExitSceneEvent(): Promise<void> {
	if (sceneSwitching.value) {
		return
	}
	const currentId = currentDocument?.id?.trim() ?? ''
	if (!currentId) {
		return
	}
	const previousId = previousSceneById.get(currentId) ?? ''
	if (!previousId) {
		return
	}
	const snapshot = sceneStateById.get(previousId)
	if (!snapshot) {
		return
	}
	ensureManualSceneNavigationMode()
	await restoreSceneFromSnapshot(previousId, snapshot)
}

type DriveControlAction = keyof VehicleDriveControlFlags
type CharacterControlAction = 'forward' | 'backward' | 'left' | 'right' | 'jump' | 'run' | 'crouch' | 'interact'

const previewTestVehicleInput: HarmonyPreviewTestVehicleInput & {
	active: boolean
	expiresAtMs: number
	appliedActions: DriveControlAction[]
} = reactive({
	active: false,
	expiresAtMs: 0,
	appliedActions: [],
	throttle: 0,
	steering: 0,
	brake: 0,
})

const vehicleDriveKeyboardMap: Record<string, DriveControlAction> = {
	KeyW: 'forward',
	KeyS: 'backward',
	KeyA: 'left',
	KeyD: 'right',
	Space: 'brake',
}

const characterControlKeyboardMap: Record<string, CharacterControlAction> = {
	KeyW: 'forward',
	ArrowUp: 'forward',
	KeyS: 'backward',
	ArrowDown: 'backward',
	KeyA: 'left',
	ArrowLeft: 'left',
	KeyD: 'right',
	ArrowRight: 'right',
	Space: 'jump',
	ShiftLeft: 'run',
	ShiftRight: 'run',
	ControlLeft: 'crouch',
	ControlRight: 'crouch',
	KeyE: 'interact',
	Enter: 'interact',
}

function updateVehicleDriveInputFromFlags(): void {
	vehicleDriveInput.analogThrottle = 0
	vehicleDriveInput.analogSteering = 0
	vehicleDriveInput.analogBrake = 0
	vehicleDriveInput.throttle = vehicleDriveInputFlags.forward === vehicleDriveInputFlags.backward
		? 0
		: vehicleDriveInputFlags.forward
			? 1
			: -1
	vehicleDriveInput.brake = vehicleDriveInputFlags.brake ? 1 : 0
	updateSteeringKeyboardValue()
	syncVehicleSteeringValue()
}

function resetVehicleDriveInputs(): void {
	vehicleDriveController.resetInputs()
	resetVehicleSteeringInput()
	updateVehicleDriveInputFromFlags()
}

function setVehicleDriveControlFlag(action: DriveControlAction, pressed: boolean): void {
	if (watchExclusiveUiActive.value || gameplayInputBlocked.value || !vehicleDriveState.active) {
		return
	}
	if (
		pressed
		&& (action === 'forward' || action === 'backward')
		&& targetStopHeldVehicleNodeId.value
		&& targetStopHeldVehicleNodeId.value === vehicleDriveState.nodeId
	) {
		releaseTargetStopVehicleHold()
	}
	if (vehicleDriveInputFlags[action] === pressed) {
		return
	}
	vehicleDriveController.setControlFlag(action, pressed)
	updateVehicleDriveInputFromFlags()
}

function clearPreviewTestVehicleInput(): void {
	for (const action of previewTestVehicleInput.appliedActions) {
		if (vehicleDriveInputFlags[action]) {
			setVehicleDriveControlFlag(action, false)
		}
	}
	previewTestVehicleInput.active = false
	previewTestVehicleInput.expiresAtMs = 0
	previewTestVehicleInput.appliedActions = []
	previewTestVehicleInput.throttle = 0
	previewTestVehicleInput.steering = 0
	previewTestVehicleInput.brake = 0
}

function setPreviewTestVehicleInput(
	input: Partial<HarmonyPreviewTestVehicleInput> | undefined,
	durationMs: number,
): boolean {
	if (!vehicleDriveState.active) {
		return false
	}
	clearPreviewTestVehicleInput()
	const throttle = THREE.MathUtils.clamp(Number(input?.throttle) || 0, -1, 1)
	const steering = THREE.MathUtils.clamp(Number(input?.steering) || 0, -1, 1)
	const brake = THREE.MathUtils.clamp(Number(input?.brake) || 0, 0, 1)
	const actions: DriveControlAction[] = []
	if (throttle > 0) actions.push('forward')
	if (throttle < 0) actions.push('backward')
	if (steering < 0) actions.push('left')
	if (steering > 0) actions.push('right')
	if (brake > 0.5) actions.push('brake')
	for (const action of actions) {
		if (vehicleDriveInputFlags[action]) continue
		setVehicleDriveControlFlag(action, true)
		if (vehicleDriveInputFlags[action]) {
			previewTestVehicleInput.appliedActions.push(action)
		}
	}
	previewTestVehicleInput.active = previewTestVehicleInput.appliedActions.length > 0
	previewTestVehicleInput.expiresAtMs = previewTestVehicleInput.active
		? Date.now() + THREE.MathUtils.clamp(durationMs, 100, 60000)
		: 0
	previewTestVehicleInput.throttle = throttle
	previewTestVehicleInput.steering = steering
	previewTestVehicleInput.brake = brake
	return previewTestVehicleInput.active
}

function expirePreviewTestVehicleInputIfNeeded(): void {
	if (
		previewTestVehicleInput.active
		&& previewTestVehicleInput.expiresAtMs > 0
		&& Date.now() >= previewTestVehicleInput.expiresAtMs
	) {
		clearPreviewTestVehicleInput()
	}
}

function handleVehicleDriveControlPointer(
	action: DriveControlAction,
	pressed: boolean,
	event?: PointerEvent | MouseEvent | TouchEvent,
): void {
	if (event) {
		event.preventDefault()
	}
	if (watchExclusiveUiActive.value || gameplayInputBlocked.value) {
		return
	}
	if (pressed && !vehicleDriveState.active) {
		const activeTourNodeId = activeAutoTourNodeIds.values().next().value
		if (!activeTourNodeId || !takeOverVehicleAutoTourForManualInput(activeTourNodeId)) {
			return
		}
	}
	setVehicleDriveControlFlag(action, pressed)
}

function handleVehicleDriveKeyboardInput(event: KeyboardEvent, pressed: boolean): boolean {
	if (watchExclusiveUiActive.value || gameplayInputBlocked.value || !vehicleDriveState.active) {
		return false
	}
	const action = vehicleDriveKeyboardMap[event.code]
	if (!action) {
		return false
	}
	event.preventDefault()
	setVehicleDriveControlFlag(action, pressed)
	return true
}

function setCharacterControlFlag(action: CharacterControlAction, pressed: boolean): void {
	if (watchExclusiveUiActive.value || gameplayInputBlocked.value || characterControlLocked.value) {
		return
	}
	if (pressed) {
		const activeTourNodeId = activeCharacterAutoTourNodeIds.values().next().value
		if (activeTourNodeId) {
			if (pendingAutoTourTargetTakeoverNodeId.value !== activeTourNodeId) {
				takeOverCharacterAutoTourForManualInput(activeTourNodeId)
			}
		}
	}
	if (vehicleDriveState.active || !runtimePanelUi.value.visible || runtimePanelUi.value.mode !== 'character') {
		return
	}
	if (characterKeyState[action] === pressed) {
		return
	}
	characterKeyState[action] = pressed
	updateCharacterAuthorityInputFromKeys()
}

function handleScenePreviewContextMenu(event: MouseEvent): void {
	if (
		vehicleDriveState.active
		|| runtimePanelUi.value.mode !== 'character'
		|| !runtimePanelUi.value.visible
		|| watchExclusiveUiActive.value
		|| gameplayInputBlocked.value
		|| characterControlLocked.value
	) {
		return
	}
	event.preventDefault()
	triggerScenePreviewCharacterJump()
}

function triggerScenePreviewCharacterJump(): void {
	setCharacterControlFlag('jump', true)
	window.setTimeout(() => {
		if (runtimePanelUi.value.mode === 'character') {
			setCharacterControlFlag('jump', false)
		}
	}, 80)
}

function handleScenePreviewPointerDown(event: PointerEvent): void {
	const container = containerRef.value
	if (container && typeof container.focus === 'function') {
		container.focus({ preventScroll: true })
	}
	if (
		event.button !== 0
		|| characterPadInput.active
		|| vehicleDriveState.active
		|| runtimePanelUi.value.mode !== 'character'
		|| !runtimePanelUi.value.visible
		|| watchExclusiveUiActive.value
		|| gameplayInputBlocked.value
		|| characterControlLocked.value
	) {
		return
	}
	characterPadInput.active = true
	characterPadInput.pointerId = event.pointerId
	characterPadInput.baseX = event.clientX
	characterPadInput.baseY = event.clientY
	characterPadInput.rawX = 0
	characterPadInput.rawY = 0
	characterPadInput.startedAtMs = getVehicleSpeedDisplayNowMs()
	characterPadInput.moved = false
	const captureTarget = event.currentTarget as Element | null
	if (captureTarget && typeof captureTarget.setPointerCapture === 'function') {
		try {
			captureTarget.setPointerCapture(event.pointerId)
		} catch {
			// Pointer capture is best-effort across embedded browsers.
		}
	}
	event.preventDefault()
	event.stopPropagation()
}

function handleScenePreviewPointerMove(event: PointerEvent): void {
	if (!characterPadInput.active || event.pointerId !== characterPadInput.pointerId) {
		return
	}
	const dx = event.clientX - characterPadInput.baseX
	const dy = event.clientY - characterPadInput.baseY
	if (Math.hypot(dx, dy) > 6) {
		characterPadInput.moved = true
	}
	const radius = 75
	let rawX = THREE.MathUtils.clamp(dx / radius, -1, 1)
	let rawY = THREE.MathUtils.clamp(-dy / radius, -1, 1)
	const length = Math.hypot(rawX, rawY)
	if (length > 1) {
		rawX /= length
		rawY /= length
	}
	characterPadInput.rawX = rawX
	characterPadInput.rawY = rawY
	updateCharacterAuthorityInputFromKeys()
	event.preventDefault()
	event.stopPropagation()
}

function handleScenePreviewPointerUp(event: PointerEvent): void {
	if (!characterPadInput.active || event.pointerId !== characterPadInput.pointerId) {
		return
	}
	const shouldJump = !characterPadInput.moved
		&& getVehicleSpeedDisplayNowMs() - characterPadInput.startedAtMs <= 220
	const captureTarget = event.currentTarget as Element | null
	if (captureTarget && typeof captureTarget.releasePointerCapture === 'function') {
		try {
			captureTarget.releasePointerCapture(event.pointerId)
		} catch {
			// The browser may already have released capture.
		}
	}
	characterPadInput.active = false
	characterPadInput.pointerId = -1
	characterPadInput.rawX = 0
	characterPadInput.rawY = 0
	characterPadInput.startedAtMs = 0
	characterPadInput.moved = false
	updateCharacterAuthorityInputFromKeys()
	if (shouldJump) {
		triggerScenePreviewCharacterJump()
	}
	event.preventDefault()
	event.stopPropagation()
}

function handleCharacterControlPointer(
	action: CharacterControlAction,
	pressed: boolean,
	event?: PointerEvent | MouseEvent | TouchEvent,
): void {
	if (event) {
		event.preventDefault()
	}
	setCharacterControlFlag(action, pressed)
}

function restoreVehicleDriveCameraState(): void {
	const activeCamera = camera
	if (!activeCamera) {
		vehicleDriveCameraRestoreState.hasSnapshot = false
		setCameraCaging(false, { force: true })
		return
	}
	if (vehicleDriveCameraRestoreState.hasSnapshot) {
		lastOrbitState.position.copy(vehicleDriveCameraRestoreState.position)
		lastOrbitState.target.copy(vehicleDriveCameraRestoreState.target)
		setCameraViewState(
			vehicleDriveCameraRestoreState.viewMode,
			vehicleDriveCameraRestoreState.viewMode === 'watching'
				? vehicleDriveCameraRestoreState.viewTargetId ?? null
				: null,
		)
		setCameraCaging(vehicleDriveCameraRestoreState.isCameraCaged, { force: true })
		activeCamera.up.copy(vehicleDriveCameraRestoreState.up)
		activeCamera.position.copy(vehicleDriveCameraRestoreState.position)
		activeCamera.quaternion.copy(vehicleDriveCameraRestoreState.quaternion)
		activeCamera.updateMatrixWorld(true)
		if (mapControls) {
			mapControls.target.copy(vehicleDriveCameraRestoreState.target)
			mapControls.update()
		}
	}
	vehicleDriveCameraFollowState.currentPosition.copy(activeCamera.position)
	vehicleDriveCameraFollowState.currentTarget.copy(vehicleDriveCameraRestoreState.target)
	vehicleDriveCameraFollowState.desiredPosition.copy(activeCamera.position)
	vehicleDriveCameraFollowState.desiredTarget.copy(vehicleDriveCameraRestoreState.target)
	vehicleDriveCameraFollowState.currentAnchor.copy(activeCamera.position)
	vehicleDriveCameraFollowState.desiredAnchor.copy(activeCamera.position)
	vehicleDriveCameraRestoreState.hasSnapshot = false
}

function restoreCharacterDriveCameraState(): void {
	const activeCamera = camera
	if (!activeCamera) {
		characterDriveCameraRestoreState.hasSnapshot = false
		setCameraCaging(false, { force: true })
		return
	}
	if (characterDriveCameraRestoreState.hasSnapshot) {
		lastOrbitState.position.copy(characterDriveCameraRestoreState.position)
		lastOrbitState.target.copy(characterDriveCameraRestoreState.target)
		setCameraViewState(
			characterDriveCameraRestoreState.viewMode,
			characterDriveCameraRestoreState.viewMode === 'watching'
				? characterDriveCameraRestoreState.viewTargetId ?? null
				: null,
		)
		setCameraCaging(characterDriveCameraRestoreState.isCameraCaged, { force: true })
		activeCamera.up.copy(characterDriveCameraRestoreState.up)
		activeCamera.position.copy(characterDriveCameraRestoreState.position)
		activeCamera.quaternion.copy(characterDriveCameraRestoreState.quaternion)
		activeCamera.updateMatrixWorld(true)
		if (mapControls) {
			mapControls.target.copy(characterDriveCameraRestoreState.target)
			mapControls.update()
		}
	}
	characterDriveCameraRestoreState.hasSnapshot = false
}

type VehicleDriveStartOptions = {
	preserveCamera?: boolean
}

type VehicleDriveCameraHandoffSource = {
	position: THREE.Vector3
	target: THREE.Vector3
}

function clearVehicleDriveCameraHandoff(): void {
	resetCameraPoseTransitionState(vehicleDriveCameraHandoff)
}

function captureVehicleDriveCameraHandoffSource(): VehicleDriveCameraHandoffSource | null {
	if (!camera) {
		return null
	}
	const target = autoTourCameraFollowState.initialized
		? autoTourCameraFollowState.currentTarget.clone()
		: camera.position.clone().addScaledVector(
				camera.getWorldDirection(new THREE.Vector3()),
				6,
			)
	return {
		position: camera.position.clone(),
		target,
	}
}

function beginVehicleDriveCameraHandoff(source: VehicleDriveCameraHandoffSource | null): void {
	if (!source) {
		clearVehicleDriveCameraHandoff()
		return
	}
	beginCameraPoseTransition(vehicleDriveCameraHandoff, source.position, source.target)
}

function applyVehicleDriveCameraHandoff(delta: number): void {
	if (!camera || !vehicleDriveState.active) {
		clearVehicleDriveCameraHandoff()
		return
	}
	if (!vehicleDriveCameraFollowState.initialized) {
		return
	}
	if (isWatchCameraLocked() || activeCameraLookTween) {
		return
	}
	const applied = runWithProgrammaticCameraMutation(() => {
		if (!vehicleDriveCameraHandoff.active) {
			return false
		}
		applyCameraPoseTransition(
			vehicleDriveCameraHandoff,
			camera,
			vehicleDriveCameraFollowState.currentTarget,
			delta,
			mapControls ?? undefined,
		)
		return true
	})
	if (applied && mapControls) {
		lastOrbitState.position.copy(camera.position)
		lastOrbitState.target.copy(mapControls.target)
	}
}

function startVehicleDriveMode(
	event: Extract<BehaviorRuntimeEvent, { type: 'vehicle-drive' }>,
	options: VehicleDriveStartOptions = {},
): { success: boolean; message?: string } {
	const targetNodeId = event.targetNodeId ?? event.nodeId ?? null
	if (!targetNodeId) {
		return { success: false, message: 'No node provided to drive.' }
	}
	if (!options.preserveCamera) {
		clearVehicleDriveCameraHandoff()
	}
	if (vehicleDriveState.active) {
		stopVehicleDriveMode({ resolution: { type: 'abort', message: 'Driving state was replaced by a new script.' } })
	}
	Array.from(activeCharacterAutoTourNodeIds).forEach((nodeId) => {
		characterAutoTourRuntime.deactivate(nodeId)
	})
	activeCharacterAutoTourNodeIds.clear()
	autoTourPaused.value = false
	// Capture camera settings before drive mutates controls/caging/view.
	const ctx = camera && renderer
		? { camera, mapControls: mapControls ?? undefined }
		: { camera: null as THREE.PerspectiveCamera | null }
	const result = vehicleDriveController.startDrive(event, ctx)
	if (!result.success) {
		clearVehicleDriveCameraHandoff()
		return result
	}
	vehicleMotionAuthority.beginManualPhysics(targetNodeId)
	activeManualAuthorityNodeId = targetNodeId
	resetVehicleFollowLocalOffset()
	vehicleDriveExitBusy.value = false
	resetVehicleDriveInputs()
	activeCameraLookTween = null
	setCameraViewState('watching', targetNodeId)
	setVehicleDriveUiOverride('show')
	syncVehicleDriveCameraFollowState({ immediate: !options.preserveCamera })
	return { success: true }
}

function stopVehicleDriveMode(options: { resolution?: BehaviorEventResolution; preserveCamera?: boolean } = {}): void {
	if (!vehicleDriveState.active) {
		return
	}
	const ctx = camera && renderer
		? { camera, mapControls: mapControls ?? undefined }
		: { camera: null as THREE.PerspectiveCamera | null }

	// Use the shared controller stop to ensure vehicle physics is fully frozen and debug logs are emitted.
	vehicleDriveController.stopDrive({
		resolution: options.resolution ?? { type: 'continue' },
		preserveCamera: options.preserveCamera,
	}, ctx)

	// Keep view-local UI input state consistent.
	resetVehicleDriveInputs()
	vehicleDriveCameraFollowState.initialized = false
	resetVehicleFollowLocalOffset()
	followCameraControlActive = false
	followCameraControlDirty = false
	applyMapControlFollowSettings(false)
	vehicleDriveExitBusy.value = false
	if (options.preserveCamera) {
		if (vehicleDriveCameraRestoreState.hasSnapshot) {
			setCameraCaging(vehicleDriveCameraRestoreState.isCameraCaged, { force: true })
		} else {
			setCameraCaging(false, { force: true })
		}
		vehicleDriveCameraRestoreState.hasSnapshot = false
	} else {
		restoreVehicleDriveCameraState()
	}
	setVehicleDriveUiOverride('hide')
}

function applyVehicleDriveForces(deltaSeconds: number): void {
	const guideJourney = activeGuideRouteNetworkJourney
	if (!shouldApplyManualVehicleTransformDrive({
		manualDriveActive: vehicleDriveState.active,
		manualDriveNodeId: vehicleDriveState.nodeId,
		guideActive: Boolean(guideJourney),
		guideControllerProxy: Boolean(guideJourney?.controllerProxy),
		guideActorNodeId: guideJourney?.actorNodeId ?? null,
	})) {
		// Manual transform driving and a kinematic Guide Route both write the
		// complete vehicle pose. The route owns that pose while it targets the
		// same real vehicle; otherwise the manual integrator restores its
		// cached pre-route yaw.
		return
	}
	vehicleDriveController.applyForces(deltaSeconds)
}

function updateVehicleSpeedFromVehicle(): void {
	const vehicle = vehicleDriveState.vehicle
	const chassisBody = vehicle?.chassisBody ?? null
	const vehicleNodeId = normalizeNodeId(vehicleDriveState.nodeId)
	const vehicleInstance = vehicleNodeId ? vehicleInstances.get(vehicleNodeId) ?? null : null
	const nowMs = getVehicleSpeedDisplayNowMs()
	const driveObject = vehicleNodeId ? nodeObjectMap.get(vehicleNodeId) ?? null : null
	let telemetry = vehicleNodeId ? controlledNodeMotionRuntime.get(vehicleNodeId) : null
	if (vehicleNodeId && driveObject) {
		sampleControlledNodeMotionFromObject(
			vehicleNodeId,
			driveObject,
			0,
			nowMs,
			vehicleInstance?.axisForward ?? null,
			chassisBody?.velocity ?? null,
			chassisBody?.angularVelocity ?? null,
		)
		telemetry = controlledNodeMotionRuntime.get(vehicleNodeId)
	}

	if (!telemetry) {
		vehicleSpeedDisplayMps.value = vehicleDriveController.getCurrentSpeed()
		vehicleSpeedDisplayLastCommitAtMs = nowMs
		vehicleSpeedDisplayLowSpeedSinceAtMs = null
		return
	}
	if (vehicleInstance && chassisBody) {
		updateVehicleSpeedAndApplyParkingHoldSafe({
			vehicleInstance,
			chassisBody,
			throttle: vehicleDriveInput.throttle,
			brake: vehicleDriveInput.brake,
			resolvedForwardSpeedMps: telemetry.forwardSpeedMps,
			parkedSpeedEpsilon: VEHICLE_PARKED_SPEED_EPSILON,
			parkingHoldSpeedEpsilon: VEHICLE_PARKING_HOLD_SPEED_EPSILON,
			engageParkingHold: false,
			resolveBrakeForce: () => clampVehicleComponentProps(
				resolveVehicleComponent(resolveNodeById(vehicleNodeId!))?.props ?? null,
			).brakeForceMax * 6,
		})
	}

	commitVehicleSpeedDisplay(telemetry.linearSpeedMps, nowMs)
}

function updateControlledCharacterMotionTelemetry(nowMs: number): void {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	if (!controlledNodeId) {
		return
	}
	const controlledObject = findDefaultControlledCharacterObject()
	if (!controlledObject) {
		return
	}
	const bindingNodeId = resolveCharacterControllerBindingNodeId(controlledNodeId)
	const motionNodeId = bindingNodeId ?? controlledNodeId
	sampleControlledCharacterMotionFromObject(
		motionNodeId,
		controlledObject,
		0,
		nowMs,
	)
}

function resetActiveVehiclePose(): boolean {
	const success = vehicleDriveController.resetPose()
	if (success) {
		vehicleDriveCameraFollowState.initialized = false
		followCameraControlDirty = true
	}
	return success
}


type VehicleDriveCameraOptions = { immediate?: boolean; applyOrbitTween?: boolean }

function updateVehicleDriveCamera(delta: number, options: VehicleDriveCameraOptions = {}): boolean {
	if (isCameraShotCameraPoseLocked()) {
		return false
	}
	if (isWatchCameraLocked() || activeCameraLookTween) {
		return false
	}
	if (!vehicleDriveState.active || !camera) {
		return false
	}
	const followControlsDirty = followCameraControlDirty
	followCameraControlDirty = false
	const ctx = camera && renderer
		? { camera, mapControls: mapControls ?? undefined }
		: { camera: null as THREE.PerspectiveCamera | null }
	return vehicleDriveController.updateCamera(delta, ctx, {
		...options,
		followControlsDirty,
	})
}

function resetVehicleFollowLocalOffset(): void {
	vehicleDriveController.resetFollowCameraOffset()
}

function alignCameraToVehicleExit(): boolean {
	const ctx = camera && renderer
		? { camera, mapControls: mapControls ?? undefined }
		: { camera: null as THREE.PerspectiveCamera | null }
	const success = vehicleDriveController.alignExitCamera(ctx)
	if (success && camera) {
		lastOrbitState.position.copy(camera.position)
		if (mapControls) {
			lastOrbitState.target.copy(mapControls.target)
		} else {
			tempDirection.set(0, 0, -1)
			camera.getWorldDirection(tempDirection)
			tempTarget.copy(camera.position).addScaledVector(tempDirection, VEHICLE_CAMERA_DEFAULT_LOOK_DISTANCE)
			lastOrbitState.target.copy(tempTarget)
		}
	}
	return success
}

function handleVehicleDriveEvent(event: Extract<BehaviorRuntimeEvent, { type: 'vehicle-drive' }>): void {
	const targetNodeId = event.targetNodeId ?? event.nodeId ?? null
	if (!targetNodeId) {
		appendWarningMessage('No node provided to drive.')
		resolveBehaviorToken(event.token, { type: 'fail', message: 'No node provided to drive.' })
		return
	}
	const targetNode = resolveNodeById(targetNodeId)
	const canDrive = Boolean(resolveVehicleComponent(targetNode))
	const isTouring = activeAutoTourNodeIds.has(targetNodeId)
	if (!isTouring && !canDrive) {
		appendWarningMessage('Target node cannot be driven (missing enabled Vehicle component).')
		resolveBehaviorToken(event.token, {
			type: 'fail',
			message: 'Target node cannot be driven (missing enabled Vehicle component).',
		})
		return
	}
	if (vehicleDriveState.active) {
		stopVehicleDriveMode({ resolution: { type: 'abort', message: 'Driving state was replaced by a new script.' } })
	}
	if (pendingVehicleDriveEvent.value) {
		resolveBehaviorToken(pendingVehicleDriveEvent.value.token, {
			type: 'abort',
			message: 'A new drive script was triggered; the previous request was cancelled.',
		})
	}
	pendingVehicleDriveEvent.value = event
	pendingVehicleDriveRetryRequested.value = false
	vehicleDrivePromptBusy.value = false
	setVehicleDriveUiOverride('hide')
	resetVehicleDriveInputs()
}

function handleVehicleDebusEvent(): void {
	if (pendingVehicleDriveEvent.value) {
		resolveBehaviorToken(pendingVehicleDriveEvent.value.token, {
			type: 'abort',
			message: 'Drive request was terminated.',
		})
		pendingVehicleDriveEvent.value = null
		pendingVehicleDriveRetryRequested.value = false
		vehicleDrivePromptBusy.value = false
		setVehicleDriveUiOverride('hide')
	}
	if (!vehicleDriveState.active) {
		return
	}
	stopVehicleDriveMode({ resolution: { type: 'continue' } })
}

function activatePendingDefaultSteerDriveIfNeeded(): void {
	const event = pendingDefaultSteerDriveEvent.value
	if (!scenePreviewDriveBindingsReady.value || !event || vehicleDriveState.active || vehicleDrivePromptBusy.value) {
		return
	}
	vehicleDrivePromptBusy.value = true
	try {
		const result = startVehicleDriveMode(event)
		if (!result.success) {
			if (isVehicleDrivePendingReadinessMessage(result.message)) {
				return
			}
			pendingDefaultSteerDriveEvent.value = null
			appendWarningMessage(result.message ?? 'Failed to start default steer drive.')
			return
		}
		// Entering preview seats the player but must not let gravity roll the
		// vehicle away from its authored spawn. Player input releases the hold.
		vehicleDriveController.parkAtCurrentPose()
		pendingDefaultSteerDriveEvent.value = null
		handleShowVehicleCockpitEvent()
	} finally {
		vehicleDrivePromptBusy.value = false
	}
}

function activatePendingDefaultCharacterControlIfNeeded(): void {
	const targetNodeId = pendingDefaultCharacterControlNodeId.value
	if (!scenePreviewDriveBindingsReady.value || !targetNodeId || vehicleDriveState.active) {
		return
	}
	if (!findDefaultControlledCharacterObject()) {
		return
	}
	if (characterCameraMode.value !== 'follow') {
		characterCameraMode.value = 'follow'
	}
	pendingDefaultCharacterControlNodeId.value = null
}

function isVehicleDrivePendingReadinessMessage(message?: string): boolean {
	return typeof message === 'string' && message.includes('车辆尚未准备就绪')
}

function handleShowVehicleCockpitEvent(): void {
	setVehicleDriveUiOverride('show')
}

function handleHideVehicleCockpitEvent(): void {
	setVehicleDriveUiOverride('hide')
}

async function startAutoTourForActor(
	targetNodeId: string,
	target?: GuideRouteTourTargetOptions,
	noticeMode: 'begin' | 'continue' = 'begin',
): Promise<void> {
	if (vehicleDrivePromptBusy.value) {
		return
	}
	clearVehicleDriveCameraHandoff()
	releaseTargetStopVehicleHold()
	pendingAutoTourManualTakeoverNodeId.value = null
	pendingAutoTourManualTakeoverParkAtTarget.value = false
	pendingAutoTourTargetTakeoverNodeId.value = null
	const event = pendingVehicleDriveEvent.value ?? buildGuideAutoTourDriveEvent(targetNodeId)
	const node = resolveNodeById(targetNodeId)
	if (!node) {
		appendWarningMessage('无法找到目标角色或车辆。')
		return
	}
	const autoTourComponent = resolveAutoTourComponent(node)
	if (!autoTourComponent) {
		appendWarningMessage('AutoTour component is not enabled on the target node.')
		return
	}
	if (!target?.routeNodeId) {
		guideWaypointRouteOverrideByNodeId.delete(targetNodeId)
	}
	const isCharacterTour = Boolean(resolveCharacterControllerComponent(node))

	vehicleDrivePromptBusy.value = true
	try {
		// Capture camera settings before auto-tour mutates controls/caging/view.
		autoTourPaused.value = false
		// Auto tour and manual drive must be mutually exclusive.
		if (vehicleDriveState.active) {
			handleHideVehicleCockpitEvent()
			stopVehicleDriveMode({ resolution: { type: 'continue' } })
		}
		Array.from(activeCharacterAutoTourNodeIds).forEach((nodeId) => {
			characterAutoTourRuntime.deactivate(nodeId)
		})
		activeCharacterAutoTourNodeIds.clear()
		Array.from(activeAutoTourNodeIds).forEach((activeNodeId) => {
			stopTourAndUnfollow(autoTourRuntime, activeNodeId, () => undefined)
		})
		activeAutoTourNodeIds.clear()
		autoTourFollowNodeId.value = null
		resetAutoTourCameraFollowState()
		if (noticeMode === 'begin') {
			cancelAutoTourNotice('primary')
		}
		if (isCharacterTour) {
			const snap = characterAutoTourRuntime.resolveRouteSnap({
				iterNodes: () => previewNodeMap.entries(),
				resolveNode: (nodeId) => resolveNodeById(nodeId),
				nodeObjectMap,
			}, targetNodeId, target)
			if (!snap) {
				appendWarningMessage('Character auto-tour route is not ready.')
				return
			}
			applyMoveToSubjectWorldPose(targetNodeId, snap.worldPosition, snap.worldQuaternion)
			const targetObject = nodeObjectMap.get(targetNodeId) ?? null
			if (targetObject) {
				syncSceneNodeLocalTransformFromObject(node, targetObject)
				syncInstancedTransform(targetObject, true)
			}
			if (snap.targetReached) {
				appendWarningMessage('角色已经在目标导航点。')
				return
			}
			resetCharacterFollowCameraState()
			characterPlayerControlNodeIdOverride.value = targetNodeId
			if (target?.routeNodeId) {
				guideWaypointRouteOverrideByNodeId.set(targetNodeId, target.routeNodeId)
			}
			characterAutoTourRuntime.activate(targetNodeId, target)
			refreshCharacterPathFollowRuntimeEntries()
			activeCharacterAutoTourNodeIds.add(targetNodeId)
			if (noticeMode === 'begin') {
				beginAutoTourNotice('primary')
			}
			resetCharacterControlInputs()
			if (characterCameraMode.value !== 'follow') {
				characterCameraMode.value = 'follow'
			}
			setCameraCaging(false)
			if (event.token) {
				resolveBehaviorToken(event.token, { type: 'continue' })
				pendingVehicleDriveEvent.value = { ...event, token: '' }
			}
			applyAutoTourCameraInputPolicy()
			return
		}

		resetVehicleDriveInputs()
		setVehicleDriveUiOverride('hide')
		const snap = autoTourRuntime.resolveRouteSnap(targetNodeId, target)
		if (!snap) {
			appendWarningMessage('Auto-tour route is not ready.')
			return
		}
		applyMoveToSubjectWorldPose(targetNodeId, snap.worldPosition, snap.worldQuaternion)
		const snappedObject = nodeObjectMap.get(targetNodeId) ?? null
		if (snappedObject) {
			syncSceneNodeLocalTransformFromObject(node, snappedObject)
			syncInstancedTransform(snappedObject, true)
		}
		if (snap.targetReached) {
			appendWarningMessage('车辆已经在目标导航点。')
			return
		}
		clearAutoTourCameraObjectMetrics(targetNodeId)
		const targetObject = nodeObjectMap.get(targetNodeId) ?? null
		if (targetObject) {
			ensureAutoTourCameraObjectMetrics(targetNodeId, targetObject)
		}
		if (target?.routeNodeId) {
			guideWaypointRouteOverrideByNodeId.set(targetNodeId, target.routeNodeId)
		}
		startTourAndFollow(autoTourRuntime, targetNodeId, (n) => {
			activeAutoTourNodeIds.add(n)
			autoTourFollowNodeId.value = n
			resetAutoTourCameraFollowState()
			followCameraControlActive = false
			followCameraControlDirty = false
			setCameraViewState('watching', n)
			setCameraCaging(true, { force: true })
			applyAutoTourCameraInputPolicy()
		}, target)
		autoTourRuntime.seedTourPlaybackState(targetNodeId, snap)
		if (noticeMode === 'begin') {
			beginAutoTourNotice('primary')
		}

		// Behavior script tokens should not hang: auto-tour starts immediately.
		if (event?.token) {
			resolveBehaviorToken(event.token, { type: 'continue' })
			pendingVehicleDriveEvent.value = { ...event, token: '' }
		}
	} finally {
		vehicleDrivePromptBusy.value = false
		applyAutoTourCameraInputPolicy()
	}
}

async function handleGuideWaypointAutoTourStart(item: GuideWaypointMenuItem): Promise<void> {
	const replacedJourney = activeGuideRouteNetworkJourney
	activeGuideRouteNetworkJourney?.cancelStraightMovement?.()
	activeGuideRouteNetworkJourney = null
	guideKinematicCharacterAnimationInput = null
	if (replacedJourney) {
		releaseGuideRouteNetworkCharacterKinematicState(replacedJourney.actorNodeId)
		releaseGuideRouteNetworkVehicleKinematicState(replacedJourney.actorNodeId)
	}
	cancelAutoTourNotice('primary')
	activeGuideRouteJourney = null
	guideRouteJourneyActivationRetryCount = 0
	const navigationStop = item.navigationStop
	if (!navigationStop) {
		appendWarningMessage('该 Punch 节点附近没有可用的 Guide Route Stop。')
		return
	}
	const actorNodeId = resolveCurrentGuideWaypointActorNodeId()
	if (!actorNodeId) {
		appendWarningMessage('当前没有可用于自动导览的主控。')
		return
	}
	let proxy = guideRoutePreviewProxies.get(actorNodeId) ?? null
	const actorObject = nodeObjectMap.get(actorNodeId) ?? null
	const startPosition = proxy?.object.position.clone()
		?? actorObject?.getWorldPosition(new THREE.Vector3())
		?? null
	const startKind = proxy?.kind ?? resolveSceneActorKind(resolveNodeById(actorNodeId))
	if (!startPosition || !startKind) {
		appendWarningMessage('当前控制节点没有可用的世界坐标。')
		return
	}
	const controllerNodeId = proxy?.id ?? actorNodeId
	const evaluatedNetwork = evaluateGuideRouteStopNetwork({
		iterNodes: () => previewNodeMap.values(),
		nodeObjectMap,
	})
	const network = buildGuideRouteStopNetwork(evaluatedNetwork.routes, evaluatedNetwork.links)
	const plan = planGuideRouteStopNetworkJourney({
		iterNodes: () => previewNodeMap.values(),
		nodeObjectMap,
	}, {
		target: { routeNodeId: navigationStop.routeNodeId, stopId: navigationStop.stopId },
		traveler: startKind,
		position: startPosition,
	})
	if (!plan) {
		appendWarningMessage('无法规划到目标停靠点。')
		return
	}
	const handoffs = resolveGuideRouteControllerHandoffs({
		network,
		plan,
		initialKind: startKind,
	})
	if (!handoffs) {
		appendWarningMessage('导航目标缺少可用的主控切换信息。')
		return
	}
	if (
		plan.outcome === 'reached-target'
		&& !plan.entry.approachRequired
		&& plan.entry.distanceToRouteM <= 0.05
		&& plan.steps.length === 0
	) {
		appendWarningMessage('控制节点已经在目标导航点。')
		return
	}
	Array.from(activeCharacterAutoTourNodeIds).forEach((nodeId) => {
		characterAutoTourRuntime.deactivate(nodeId)
	})
	activeCharacterAutoTourNodeIds.clear()
	Array.from(activeAutoTourNodeIds).forEach((activeNodeId) => {
		stopTourAndUnfollow(autoTourRuntime, activeNodeId, () => undefined)
	})
	activeAutoTourNodeIds.clear()
	beginGuideRouteNetworkJourney(plan, controllerNodeId, startKind, handoffs)
}

function pauseAutoTourForManualHandoffRetry(): void {
	clearVehicleDriveCameraHandoff()
	autoTourPaused.value = true
	applyAutoTourCameraInputPolicy()
}

function releaseTargetStopVehicleHold(): void {
	const nodeId = targetStopHeldVehicleNodeId.value
	if (!nodeId) {
		return
	}
	targetStopHeldVehicleNodeId.value = null
	vehicleDriveController.releaseParkingHold()
	const instance = vehicleInstances.get(nodeId) ?? null
	if (instance) {
		instance.hasWheelMotionSample = false
		instance.wheelMotionSource = null
	}
}

function clearManualDrivePoseHandoff(nodeId?: string | null): void {
	if (!manualDrivePoseHandoff) {
		return
	}
	if (nodeId && manualDrivePoseHandoff.nodeId !== nodeId) {
		return
	}
	manualDrivePoseHandoff = null
}

function hasManualDrivePoseHandoff(nodeId: string): boolean {
	return Boolean(
		manualDrivePoseHandoff
		&& (
			manualDrivePoseHandoff.nodeId === nodeId
			|| manualDrivePoseHandoff.bridgeNodeId === nodeId
		)
	)
}

function isManualDrivePoseHandoffFrameReached(
	handoff: ManualDrivePoseHandoff,
	frameState: PhysicsBridgeBodyFrameState,
): boolean {
	const positionDeltaSq = frameState.position.distanceToSquared(handoff.worldPosition)
	return positionDeltaSq <= 2.5e-3
		&& Math.abs(frameState.quaternion.dot(handoff.worldQuaternion)) >= 1 - 1e-5
}

function captureManualDrivePoseHandoff(
	nodeId: string,
	targetPose?: AutoTourTargetPose | null,
): ManualDrivePoseHandoff | null {
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!object && !targetPose) {
		clearManualDrivePoseHandoff(nodeId)
		return null
	}
	if (object) {
		object.updateMatrixWorld(true)
	}
	const handoff: ManualDrivePoseHandoff = {
		nodeId,
		bridgeNodeId: resolveMoveToSubjectBridgeNodeId(nodeId) ?? nodeId,
		worldPosition: targetPose?.position.clone()
			?? object!.getWorldPosition(new THREE.Vector3()),
		worldQuaternion: targetPose?.quaternion.clone()
			?? object!.getWorldQuaternion(new THREE.Quaternion()).normalize(),
		bridgeTransformCommitted: false,
	}
	manualDrivePoseHandoff = handoff
	return handoff
}

function commitManualDrivePoseHandoffToPhysics(
	handoff: ManualDrivePoseHandoff | null,
): void {
	if (!handoff) {
		return
	}
	const bridge = physicsBridge
	const bodyId = physicsBridgeBodyIdByNodeId.get(handoff.bridgeNodeId)
	if (!bridge || !physicsBridgeSceneLoaded || typeof bodyId !== 'number') {
		clearManualDrivePoseHandoff(handoff.nodeId)
		return
	}
	physicsBridgeFrameBodiesByNodeId.set(handoff.bridgeNodeId, {
		position: handoff.worldPosition.clone(),
		quaternion: handoff.worldQuaternion.clone(),
		motionState: 0,
	})
	void bridge.setBodyTransform({
		bodyId,
		transform: {
			position: [
				handoff.worldPosition.x,
				handoff.worldPosition.y,
				handoff.worldPosition.z,
			],
			rotation: [
				handoff.worldQuaternion.x,
				handoff.worldQuaternion.y,
				handoff.worldQuaternion.z,
				handoff.worldQuaternion.w,
			],
		},
		resetVelocity: true,
	}).then(() => {
		if (manualDrivePoseHandoff !== handoff) {
			return
		}
		const chassisBody = vehicleInstances.get(handoff.nodeId)?.vehicle.chassisBody ?? null
		if (chassisBody) {
			chassisBody.position.set(
				handoff.worldPosition.x,
				handoff.worldPosition.y,
				handoff.worldPosition.z,
			)
			chassisBody.quaternion.set(
				handoff.worldQuaternion.x,
				handoff.worldQuaternion.y,
				handoff.worldQuaternion.z,
				handoff.worldQuaternion.w,
			)
			chassisBody.velocity.set(0, 0, 0)
			chassisBody.angularVelocity.set(0, 0, 0)
		}
		const rigidbody = rigidbodyInstances.get(handoff.bridgeNodeId)?.body
			?? rigidbodyInstances.get(handoff.nodeId)?.body
			?? null
		if (rigidbody) {
			rigidbody.position.set(
				handoff.worldPosition.x,
				handoff.worldPosition.y,
				handoff.worldPosition.z,
			)
			rigidbody.quaternion.x = handoff.worldQuaternion.x
			rigidbody.quaternion.y = handoff.worldQuaternion.y
			rigidbody.quaternion.z = handoff.worldQuaternion.z
			rigidbody.quaternion.w = handoff.worldQuaternion.w
		}
		handoff.bridgeTransformCommitted = true
	}).catch((error) => {
		console.warn('[ScenePreview] Failed to commit manual drive handoff pose', error)
		clearManualDrivePoseHandoff(handoff.nodeId)
	})
}

function captureAutoTourTargetPose(nodeId: string): AutoTourTargetPose | null {
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!object) {
		return null
	}
	object.updateMatrixWorld(true)
	return {
		position: object.getWorldPosition(new THREE.Vector3()),
		quaternion: object.getWorldQuaternion(new THREE.Quaternion()).normalize(),
	}
}

function applyAutoTourTargetPose(nodeId: string, pose: AutoTourTargetPose): void {
	applyMoveToSubjectWorldPose(nodeId, pose.position, pose.quaternion)
	const node = resolveNodeById(nodeId)
	const object = nodeObjectMap.get(nodeId) ?? null
	if (node && object) {
		syncSceneNodeLocalTransformFromObject(node, object)
		syncInstancedTransform(object, true)
	}
}

async function completeVehicleAutoTourTargetTakeover(nodeId: string): Promise<void> {
	if (
		pendingAutoTourTargetTakeoverNodeId.value === nodeId
		|| vehicleDriveState.active
	) {
		return
	}
	pendingAutoTourTargetTakeoverNodeId.value = nodeId
	targetStopHeldVehicleNodeId.value = nodeId
	const pendingEvent = pendingVehicleDriveEvent.value
	if ((pendingEvent?.targetNodeId ?? pendingEvent?.nodeId ?? null) === nodeId) {
		pendingVehicleDriveEvent.value = null
	}
	pendingVehicleDriveRetryRequested.value = false
	const targetPose = captureAutoTourTargetPose(nodeId)
	let switchedToManual = false
	try {
		await ensureGroundCollisionCoverageForNodes([nodeId])
		if (
			pendingAutoTourTargetTakeoverNodeId.value !== nodeId
			|| vehicleDriveState.active
		) {
			return
		}
		pendingAutoTourTargetTakeoverNodeId.value = null
		switchedToManual = takeOverVehicleAutoTourForManualInput(nodeId, {
			parkAtTarget: true,
			targetPose,
		})
		if (switchedToManual && targetPose) {
			applyAutoTourTargetPose(nodeId, targetPose)
			commitManualDrivePoseHandoffToPhysics(
				captureManualDrivePoseHandoff(nodeId, targetPose),
			)
			vehicleDriveController.parkAtCurrentPose()
		}
	} finally {
		if (pendingAutoTourTargetTakeoverNodeId.value === nodeId) {
			pendingAutoTourTargetTakeoverNodeId.value = null
		}
		if (!switchedToManual && !vehicleDriveState.active) {
			releaseTargetStopVehicleHold()
		}
	}
}

function takeOverVehicleAutoTourForManualInput(
	nodeId: string,
	options: { parkAtTarget?: boolean; targetPose?: AutoTourTargetPose | null } = {},
): boolean {
	if (vehicleDriveState.active) {
		return false
	}
	if (pendingAutoTourTargetTakeoverNodeId.value === nodeId) {
		return false
	}
	const pendingEvent = pendingVehicleDriveEvent.value
	if ((pendingEvent?.targetNodeId ?? pendingEvent?.nodeId ?? null) === nodeId) {
		pendingVehicleDriveEvent.value = null
	}
	const parkAtTarget = options.parkAtTarget === true
	if (parkAtTarget) {
		targetStopHeldVehicleNodeId.value = nodeId
	}
	const queueRetry = () => {
		pendingAutoTourManualTakeoverNodeId.value = nodeId
		pendingAutoTourManualTakeoverParkAtTarget.value = parkAtTarget
		autoTourRuntime.setPaused(nodeId, true)
		pauseAutoTourForManualHandoffRetry()
	}
	if (vehicleDrivePromptBusy.value) {
		queueRetry()
		return false
	}
	if (!scenePreviewDriveBindingsReady.value) {
		queueRetry()
		return false
	}
	vehicleDrivePromptBusy.value = true
	try {
		const vehicleObject = nodeObjectMap.get(nodeId) ?? null
		const worldPosition = options.targetPose?.position.clone() ?? new THREE.Vector3()
		const worldQuaternion = options.targetPose?.quaternion.clone() ?? new THREE.Quaternion()
		if (!options.targetPose && vehicleObject) {
			vehicleObject.updateMatrixWorld(true)
			vehicleObject.getWorldPosition(worldPosition)
			vehicleObject.getWorldQuaternion(worldQuaternion).normalize()
		}
		const handoff = captureManualDrivePoseHandoff(nodeId, {
			position: worldPosition,
			quaternion: worldQuaternion,
		})
		const cameraHandoffSource = captureVehicleDriveCameraHandoffSource()
		beginVehicleDriveCameraHandoff(cameraHandoffSource)
		clearAutoTourCameraObjectMetrics(nodeId)
		stopTourAndUnfollow(autoTourRuntime, nodeId, (activeNodeId) => {
			activeAutoTourNodeIds.delete(activeNodeId)
			if (autoTourFollowNodeId.value === activeNodeId) {
				autoTourFollowNodeId.value = null
				resetAutoTourCameraFollowState()
				followCameraControlActive = false
				followCameraControlDirty = false
			}
		})
		autoTourPaused.value = false
		if (vehicleObject) {
			applyAutoTourTargetPose(nodeId, {
				position: worldPosition,
				quaternion: worldQuaternion,
			})
		}
		commitManualDrivePoseHandoffToPhysics(handoff)
		const result = startVehicleDriveMode(
			buildDefaultSteerDriveEvent(nodeId),
			{ preserveCamera: true },
		)
		if (!result.success) {
			clearVehicleDriveCameraHandoff()
			if (isVehicleDrivePendingReadinessMessage(result.message)) {
				queueRetry()
			} else {
				pendingAutoTourManualTakeoverNodeId.value = null
				pendingAutoTourManualTakeoverParkAtTarget.value = false
				releaseTargetStopVehicleHold()
				appendWarningMessage(result.message ?? '无法切换到手动驾驶。')
			}
			return false
		}
		pendingAutoTourManualTakeoverNodeId.value = null
		pendingAutoTourManualTakeoverParkAtTarget.value = false
		if (parkAtTarget) {
			vehicleDriveController.parkAtCurrentPose()
			vehicleSpeedDisplayMps.value = 0
			vehicleSpeedDisplayLastCommitAtMs = 0
			vehicleSpeedDisplayLowSpeedSinceAtMs = null
			controlledNodeMotionRuntime.clear(nodeId)
			const instance = vehicleInstances.get(nodeId) ?? null
			if (instance) {
				instance.hasWheelMotionSample = false
				instance.wheelMotionSource = null
			}
		}
		if (options.targetPose) {
			applyAutoTourTargetPose(nodeId, options.targetPose)
		}
		handleShowVehicleCockpitEvent()
		return true
	} finally {
		vehicleDrivePromptBusy.value = false
		applyAutoTourCameraInputPolicy()
	}
}

function retryPendingAutoTourManualTakeover(): void {
	const nodeId = pendingAutoTourManualTakeoverNodeId.value
	if (
		!nodeId
		|| !scenePreviewDriveBindingsReady.value
		|| vehicleDrivePromptBusy.value
		|| vehicleDriveState.active
	) {
		return
	}
	const parkAtTarget = pendingAutoTourManualTakeoverParkAtTarget.value
	pendingAutoTourManualTakeoverNodeId.value = null
	pendingAutoTourManualTakeoverParkAtTarget.value = false
	pendingAutoTourTargetTakeoverNodeId.value = null
	takeOverVehicleAutoTourForManualInput(nodeId, { parkAtTarget })
}

function takeOverCharacterAutoTourForManualInput(
	nodeId: string,
	options: { resetInput?: boolean; targetPose?: AutoTourTargetPose | null } = {},
): void {
	characterAutoTourRuntime.deactivate(nodeId)
	activeCharacterAutoTourNodeIds.delete(nodeId)
	autoTourPaused.value = false
	characterPlayerControlNodeIdOverride.value = nodeId
	if (options.targetPose) {
		applyAutoTourTargetPose(nodeId, options.targetPose)
	}
	if (options.resetInput) {
		resetCharacterControlInputs()
	} else {
		characterInputYawInitialized = false
		characterInputYawNodeId = null
		characterDesiredInputYaw = null
	}
	resetProtagonistPoseState()
	setCameraCaging(false)
	if (characterCameraMode.value !== 'follow') {
		characterCameraMode.value = 'follow'
	}
	applyAutoTourCameraInputPolicy()
}

async function completeCharacterAutoTourTargetTakeover(nodeId: string): Promise<void> {
	if (pendingAutoTourTargetTakeoverNodeId.value === nodeId) {
		return
	}
	pendingAutoTourTargetTakeoverNodeId.value = nodeId
	const targetPose = captureAutoTourTargetPose(nodeId)
	const pendingEvent = pendingVehicleDriveEvent.value
	if ((pendingEvent?.targetNodeId ?? pendingEvent?.nodeId ?? null) === nodeId) {
		pendingVehicleDriveEvent.value = null
	}
	try {
		await ensureGroundCollisionCoverageForNodes([nodeId])
		if (pendingAutoTourTargetTakeoverNodeId.value !== nodeId) {
			return
		}
		pendingAutoTourTargetTakeoverNodeId.value = null
		takeOverCharacterAutoTourForManualInput(nodeId, {
			resetInput: true,
			targetPose,
		})
		if (targetPose) {
			applyAutoTourTargetPose(nodeId, targetPose)
			commitManualDrivePoseHandoffToPhysics(
				captureManualDrivePoseHandoff(nodeId, targetPose),
			)
		}
	} finally {
		if (pendingAutoTourTargetTakeoverNodeId.value === nodeId) {
			pendingAutoTourTargetTakeoverNodeId.value = null
		}
	}
}

async function handleVehicleDrivePromptConfirm(): Promise<void> {
	const event = pendingVehicleDriveEvent.value
	if (!event || vehicleDrivePromptBusy.value) {
		return
	}
	if (!scenePreviewDriveBindingsReady.value) {
		pendingVehicleDriveRetryRequested.value = true
		return
	}
	const targetNodeId = event.targetNodeId ?? event.nodeId ?? null
	if (targetNodeId && activeAutoTourNodeIds.has(targetNodeId)) {
		stopTourAndUnfollow(autoTourRuntime, targetNodeId, (n) => {
			activeAutoTourNodeIds.delete(n)
			if (autoTourFollowNodeId.value === n) {
				autoTourFollowNodeId.value = null
				resetAutoTourCameraFollowState()
			}
		})
	}
	vehicleDrivePromptBusy.value = true
	try {
		const result = startVehicleDriveMode(event)
		if (!result.success) {
			if (isVehicleDrivePendingReadinessMessage(result.message)) {
				pendingVehicleDriveRetryRequested.value = true
				return
			}
			appendWarningMessage(result.message ?? 'Failed to start drive script.')
			resolveBehaviorToken(event.token, {
				type: 'fail',
				message: result.message ?? 'Failed to start drive script.',
			})
			pendingVehicleDriveEvent.value = null
			pendingVehicleDriveRetryRequested.value = false
			return
		}
		handleShowVehicleCockpitEvent()
		pendingVehicleDriveEvent.value = null
		pendingVehicleDriveRetryRequested.value = false
	} finally {
		vehicleDrivePromptBusy.value = false
	}
}

function handleVehicleDrivePromptClose(): void {
	const event = pendingVehicleDriveEvent.value
 	if (!event) {
 		return
 	}
	// Resolve token as an abort so scripts know the request was cancelled
	try {
		resolveBehaviorToken(event.token, { type: 'abort', message: 'User cancelled drive request' })
	} catch (_e) {
		// ignore
	}
	pendingVehicleDriveEvent.value = null
	pendingVehicleDriveRetryRequested.value = false
	vehicleDrivePromptBusy.value = false
	setVehicleDriveUiOverride('hide')
}

function handleVehicleDriveExitClick(): void {
	if (!vehicleDriveState.active || vehicleDriveExitBusy.value) {
		return
	}
	vehicleDriveExitBusy.value = true
	try {
		const aligned = alignCameraToVehicleExit()
		if (!aligned) {
			appendWarningMessage('Could not find the default exit position; restoring the previous view.')
		}
		handleHideVehicleCockpitEvent()
		pendingVehicleDriveEvent.value = null
		stopVehicleDriveMode({ resolution: { type: 'continue' }, preserveCamera: true })
	} finally {
		vehicleDriveExitBusy.value = false
	}
}

function retryPendingVehicleDriveIfNeeded(): void {
	if (
		!scenePreviewDriveBindingsReady.value
		|| !pendingVehicleDriveRetryRequested.value
		|| vehicleDriveState.active
		|| vehicleDrivePromptBusy.value
	) {
		return
	}
	const event = pendingVehicleDriveEvent.value
	if (!event) {
		pendingVehicleDriveRetryRequested.value = false
		return
	}
	const result = startVehicleDriveMode(event)
	if (!result.success) {
		if (isVehicleDrivePendingReadinessMessage(result.message)) {
			return
		}
		appendWarningMessage(result.message ?? 'Failed to start drive script.')
		resolveBehaviorToken(event.token, {
			type: 'fail',
			message: result.message ?? 'Failed to start drive script.',
		})
		pendingVehicleDriveEvent.value = null
		pendingVehicleDriveRetryRequested.value = false
		return
	}
	handleShowVehicleCockpitEvent()
	pendingVehicleDriveEvent.value = null
	pendingVehicleDriveRetryRequested.value = false
}

function handleVehicleDriveCameraReset(): void {
	if (!vehicleDriveState.active) {
		return
	}
	syncVehicleDriveCameraFollowState()
}

function handleCharacterCameraToggle(): void {
	if (vehicleDriveState.active) {
		return
	}
	if (characterCameraMode.value === 'follow') {
		characterCameraMode.value = 'first-person'
		return
	}
	characterCameraMode.value = 'follow'
}

function handleRuntimePanelCameraToggle(): void {
	if (runtimePanelUi.value.visible && runtimePanelUi.value.mode === 'character') {
		handleCharacterCameraToggle()
		return
	}
	handleVehicleDriveCameraReset()
}

function handleCharacterControlExitClick(): void {
	if (vehicleDriveState.active) {
		return
	}
	characterCameraMode.value = 'first-person'
}

function handleRuntimePanelExitClick(): void {
	if (runtimePanelUi.value.mode === 'character') {
		handleCharacterControlExitClick()
		return
	}
	handleVehicleDriveExitClick()
}

function handleVehicleDriveResetClick(): void {
	if (!vehicleDriveState.active) {
		return
	}
	const resetSuccess = resetActiveVehiclePose()
	if (!resetSuccess) {
		appendWarningMessage('Failed to reset vehicle. Please try again later.')
		return
	}
	vehicleDriveController.parkAtCurrentPose()
	updateVehicleDriveCamera(0, { immediate: true })
}

function handleBehaviorRuntimeEvent(event: BehaviorRuntimeEvent) {
	switch (event.type) {
		case 'delay':
			handleDelayEvent(event)
			break
		case 'move-to':
			handleMoveToEvent(event)
			break
		case 'spawn-prefab':
			void spawnBehaviorRuntimePrefab(event)
			break
		case 'play-particle-effect':
			pendingParticleRuntimeCommands.push({
				nodeId: event.targetNodeId,
				command: {
					type: 'play',
					componentId: event.componentId,
					restart: event.restart,
				},
			})
			break
		case 'stop-particle-effect':
			pendingParticleRuntimeCommands.push({
				nodeId: event.targetNodeId,
				command: {
					type: 'stop',
					componentId: event.componentId,
					softStop: event.softStop,
				},
			})
			break
		case 'burst-particle-effect':
			pendingParticleRuntimeCommands.push({
				nodeId: event.targetNodeId,
				command: {
					type: 'burst',
					componentId: event.componentId,
					emitterId: event.emitterId,
					count: event.count ?? undefined,
				},
			})
			break
		case 'show-bubble':
			presentBehaviorBubble(event)
			break
		case 'play-sound':
			handlePlaySoundEvent(event)
			break
		case 'show-alert':
			presentBehaviorAlert(event)
			break
		case 'show-info-board':
			void presentInfoBoard(event)
			break
		case 'hide-info-board':
			hideInfoBoard()
			break
		case 'lantern':
			presentLanternSlides(event)
			break
		case 'play-animation':
			handlePlayAnimationEvent(event)
			break
		case 'stop-animation':
			handleStopAnimationEvent(event)
			break
		case 'trigger-behavior':
			handleTriggerBehaviorEvent(event)
			break
		case 'watch-node':
			handleWatchNodeEvent(event)
			break
		case 'camera-shot':
			handleCameraShotEvent(event)
			break
		case 'set-camera-from-node':
			handleCameraNodeReferenceEvent(event)
			break
		case 'show-purpose-controls':
			handleShowPurposeControlsEvent(event)
			break
		case 'hide-purpose-controls':
			handleHidePurposeControlsEvent(event)
			break
		case 'set-visibility':
			handleSetVisibilityEvent(event)
			break
		case 'look-level':
			handleLookLevelEvent(event)
			break
		case 'camera-offset':
			handleCameraOffsetEvent(event)
			break
		case 'camera-restore':
			handleCameraRestoreEvent(event)
			break
		case 'vehicle-drive':
			handleVehicleDriveEvent(event)
			break
		case 'vehicle-debus':
			handleVehicleDebusEvent()
			break
		case 'vehicle-show-cockpit':
			handleShowVehicleCockpitEvent()
			break
		case 'vehicle-hide-cockpit':
			handleHideVehicleCockpitEvent()
			break
		case 'control-node-switch':
			void switchControlNodeRuntimePrefab(event).then((success) => resolveBehaviorToken(event.token, success ? { type: 'continue' } : { type: 'fail', message: 'Failed to switch control node.' }))
			break
		case 'control-node-restore':
			void restoreControlNodeRuntime(event.transitionPreset).then((success) => resolveBehaviorToken(event.token, success ? { type: 'continue' } : { type: 'fail', message: 'Failed to restore control node.' }))
			break
		case 'load-scene':
			void handleLoadSceneEvent(event)
			break
		case 'punch':
			handlePunchEvent(event)
			break
		case 'coupon':
			void handleCouponEvent(event)
			break
		case 'block-input':
			beginGameplayInputBlock(event.durationSeconds)
			break
		case 'lock-character-and-move':
			beginCharacterControlMove(event)
			break
		case 'exit-scene':
			void handleExitSceneEvent()
			break
		case 'sequence-complete':
			clearBehaviorAlert()
			resetLanternOverlay()
			break
		case 'sequence-error':
			clearBehaviorAlert()
			resetLanternOverlay()
			console.error('[ScenePreview] Behavior sequence error', event.message)
			break
		default:
			break
	}
}

function handleCanvasClick(event: MouseEvent) {
	if (sceneSwitching.value || gameplayInputBlocked.value) {
		return
	}
	const currentRenderer = renderer
	const activeCamera = camera
	const currentScene = scene
	if (!currentRenderer || !activeCamera || !currentScene) {
		return
	}
	if (event.button !== 0) {
		return
	}
	if (event.target !== currentRenderer.domElement) {
		return
	}

	const bounds = currentRenderer.domElement.getBoundingClientRect()
	const width = bounds.width
	const height = bounds.height
	if (width <= 0 || height <= 0) {
		return
	}

	behaviorPointer.x = ((event.clientX - bounds.left) / width) * 2 - 1
	behaviorPointer.y = -((event.clientY - bounds.top) / height) * 2 + 1
	behaviorRaycaster.setFromCamera(behaviorPointer, activeCamera)
	behaviorRaycaster.layers.set(LAYER_BEHAVIOR_INTERACTIVE)
	behaviorRaycaster.layers.enable(LAYER_VEHICLE_INTERACTIVE)

	// Keep InstancedMesh bounds in sync before raycasting so recently moved instances remain pickable.
	if (instancedBoundsHasPending()) {
		flushInstancedBounds()
	}

	const raycastRoots: THREE.Object3D[] = [];
	if (rootGroup) {
		raycastRoots.push(rootGroup);
	}
	if (instancedMeshGroup) {
		raycastRoots.push(instancedMeshGroup);
	}
	if (!raycastRoots.length) {
		return;
	}
	raycastRoots.forEach((root) => root.updateMatrixWorld(true));
	
	const intersections = behaviorRaycaster.intersectObjects(raycastRoots, true)
	if (!intersections.length) {
		return
	}

	for (const intersection of intersections) {
		const resolvedId = resolveNodeIdFromIntersection(intersection)
		if (!resolvedId) {
			continue
		}
		if (!getBehaviorNodeVisible(resolvedId)) {
			continue
		}

		// 1) Behavior click has priority.
		if (hasRegisteredBehaviors()) {
			const directActions = listRegisteredBehaviorActions(resolvedId)
			const behaviorTargetId = directActions.includes('click')
				? resolvedId
				: resolveClickBehaviorAncestorNodeId(resolvedId)
			if (behaviorTargetId) {
				const hitObject = nodeObjectMap.get(behaviorTargetId) ?? intersection.object
				const hitPoint = intersection.point
				const results = triggerBehaviorAction(behaviorTargetId, 'click', {
					pointerEvent: event,
					intersection: {
						object: hitObject,
						point: { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z },
					},
				})
				processBehaviorEvents(results)
				return
			}
		}

		const actorNodeId = resolveVehicleAncestorNodeId(resolvedId)
		if (!actorNodeId) {
			continue
		}
		const actorNode = resolveNodeById(actorNodeId)
		const canDrive = Boolean(resolveVehicleComponent(actorNode))
		if (!actorNode || !canDrive) {
			continue
		}
		handleVehicleDriveEvent(buildDefaultSteerDriveEvent(actorNodeId))
		return
	}
}

// Reset the active camera to a level (horizontal) view without changing yaw
function resetCameraToLevelView() {
	if (!camera) {
		return
	}
	if (cameraViewState.mode === 'level') {
		setCameraCaging(false)
		return
	}
	activeCameraLookTween = null
	setCameraCaging(false)
	const levelTarget = resolveCameraTweenTarget(camera)
	levelTarget.y = camera.position.y
	if (levelTarget.distanceToSquared(camera.position) < 1e-8) {
		levelTarget.copy(camera.position).add(camera.getWorldDirection(tempDirection).setY(0).normalize())
	}
	startCameraLookTween({
		toPosition: camera.position.clone(),
		toTarget: levelTarget,
		toProjection: captureCameraProjectionState(camera),
		duration: CAMERA_LEVEL_TWEEN_DURATION,
	})
	setCameraViewState('level')
	scenePreviewPerf.markInstancedCullingDirty()
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function easeInOutCubic(t: number): number {
	if (t <= 0) {
		return 0
	}
	if (t >= 1) {
		return 1
	}
	return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function resolveCameraShotViewPoint(nodeId: string): CameraShotPose | null {
	const node = resolveNodeById(nodeId)
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!node || !object) {
		return null
	}
	const props = resolveViewPointPropsForNodeId(nodeId)
	if (!props) {
		return null
	}
	object.updateWorldMatrix(true, false)
	const pose = resolveViewPointWorldCameraPose(object.matrixWorld, props)
	return {
		position: pose.position,
		quaternion: pose.quaternion,
		target: pose.target,
		fov: pose.fov,
		near: pose.near,
		far: pose.far,
		zoom: pose.zoom,
	}
}

function resolveCameraShotLookAt(nodeId: string): THREE.Vector3 | null {
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!object) {
		return null
	}
	object.updateWorldMatrix(true, false)
	object.getWorldPosition(cameraShotLookAtScratch)
	return cameraShotLookAtScratch
}

function applyCameraShotRuntimeSample(
	activeCamera: THREE.PerspectiveCamera,
	sample: ReturnType<CameraShotTimeline['sampleAt']>,
): void {
	activeCamera.position.copy(sample.position)
	activeCamera.quaternion.copy(sample.quaternion).normalize()
	applyCameraProjectionState(activeCamera, {
		fov: sample.fov,
		near: sample.near,
		far: Math.max(sample.near + 1e-3, sample.far),
		zoom: sample.zoom,
	})
	cameraShotTargetScratch.copy(sample.target)
	if (cameraShotTargetScratch.distanceToSquared(sample.position) < 0.25) {
		cameraShotForwardScratch.set(0, 0, -1)
			.applyQuaternion(sample.quaternion)
			.normalize()
		cameraShotTargetScratch.copy(sample.position)
			.addScaledVector(cameraShotForwardScratch, 3)
	}
	if (mapControls) {
		mapControls.target.copy(cameraShotTargetScratch)
		mapControls.update()
		lastOrbitState.position.copy(activeCamera.position)
		lastOrbitState.target.copy(cameraShotTargetScratch)
	} else {
		activeCamera.lookAt(cameraShotTargetScratch)
	}
	scenePreviewPerf.markInstancedCullingDirty()
}

function finishCameraShotRuntime(runtime: ActiveCameraShotRuntime): void {
	if (activeCameraShotRuntime !== runtime || !camera) {
		return
	}
	cameraShotFinalPoseHeld = runtime.endPolicy === 'stayAtFinal'
	activeCameraShotRuntime = null
	if (runtime.endPolicy === 'restorePrevious') {
		const restore = runtime.restoreState
		camera.position.copy(restore.position)
		camera.quaternion.copy(restore.quaternion)
		applyCameraProjectionState(camera, restore)
		if (mapControls) {
			mapControls.target.copy(restore.target)
			mapControls.enabled = restore.controlsEnabled
			mapControls.update()
		}
		lastOrbitState.position.copy(camera.position)
		lastOrbitState.target.copy(restore.target)
		setCameraViewState(restore.viewMode, restore.viewTargetNodeId)
	} else {
		if (mapControls) {
			mapControls.enabled = true
			mapControls.update()
		}
		setCameraViewState('level')
	}
	if (runtime.token) {
		resolveBehaviorToken(runtime.token, { type: 'continue' })
	}
	scenePreviewPerf.markInstancedCullingDirty()
}

function cancelCameraShotRuntime(reason: string, useNewShot = false): void {
	const runtime = activeCameraShotRuntime
	if (!runtime) {
		cameraShotFinalPoseHeld = false
		return
	}
	cameraShotFinalPoseHeld = false
	activeCameraShotRuntime = null
	if (useNewShot && mapControls) {
		mapControls.enabled = runtime.restoreState.controlsEnabled
	}
	if (!useNewShot && camera) {
		const restore = runtime.restoreState
		camera.position.copy(restore.position)
		camera.quaternion.copy(restore.quaternion)
		applyCameraProjectionState(camera, restore)
		if (mapControls) {
			mapControls.target.copy(restore.target)
			mapControls.enabled = restore.controlsEnabled
			mapControls.update()
		}
		setCameraViewState(restore.viewMode, restore.viewTargetNodeId)
	}
	if (runtime.token) {
		resolveBehaviorToken(runtime.token, { type: 'fail', message: reason })
	}
}

function updateCameraShotRuntime(delta: number): boolean {
	const runtime = activeCameraShotRuntime
	if (!runtime || !camera) {
		return false
	}
	runtime.elapsed = Math.min(
		runtime.timeline.totalDurationSeconds,
		runtime.elapsed + Math.max(0, delta),
	)
	const sample = runtime.timeline.sampleAt(runtime.elapsed)
	applyCameraShotRuntimeSample(camera, sample)
	if (sample.finished || runtime.elapsed >= runtime.timeline.totalDurationSeconds) {
		finishCameraShotRuntime(runtime)
	}
	return true
}

function updateOrbitCameraLookTween(delta: number): void {
	if (!activeCameraLookTween || activeCameraLookTween.mode !== 'orbit' || !camera) {
		return
	}
	const tween = activeCameraLookTween
	const duration = tween.duration > 0 ? tween.duration : 0.0001
	tween.elapsed = Math.min(tween.elapsed + delta, tween.duration)
	const progress = easeInOutCubic(Math.min(1, tween.elapsed / duration))
	camera.position.lerpVectors(tween.fromPosition, tween.toPosition, progress)
	tempTarget.copy(tween.fromTarget).lerp(tween.toTarget, progress)
	applyCameraProjectionState(camera, {
		fov: THREE.MathUtils.lerp(tween.fromProjection.fov, tween.toProjection.fov, progress),
		near: THREE.MathUtils.lerp(tween.fromProjection.near, tween.toProjection.near, progress),
		far: THREE.MathUtils.lerp(tween.fromProjection.far, tween.toProjection.far, progress),
		zoom: THREE.MathUtils.lerp(tween.fromProjection.zoom, tween.toProjection.zoom, progress),
	})
	if (mapControls) {
		mapControls.target.copy(tempTarget)
		camera.lookAt(mapControls.target)
		mapControls.update()
	} else {
		camera.lookAt(tempTarget)
	}
	lastOrbitState.position.copy(camera.position)
	lastOrbitState.target.copy(tempTarget)
	if (tween.elapsed >= tween.duration) {
		camera.position.copy(tween.toPosition)
		applyCameraProjectionState(camera, tween.toProjection)
		if (mapControls) {
			mapControls.target.copy(tween.toTarget)
			camera.lookAt(mapControls.target)
			mapControls.update()
		} else {
			camera.lookAt(tween.toTarget)
		}
		lastOrbitState.position.copy(camera.position)
		lastOrbitState.target.copy(tween.toTarget)
		const onComplete = tween.onComplete ?? null
		activeCameraLookTween = null
		onComplete?.()
		scenePreviewPerf.markInstancedCullingDirty()
	}
}

watch(isPlaying, (playing) => {
	nodeAnimationRuntime.listMixers().forEach((mixer) => {
		mixer.timeScale = playing ? 1 : 0
	})
})

watch(() => statsContainerRef.value, (value) => {
	if (value) {
		setupStatsPanels()
	}
})

function prepareStatsDom(element: HTMLDivElement, extraClass: string): void {
	element.classList.add('scene-preview__stats-panel', extraClass)
	element.style.position = 'relative'
	element.style.top = '0'
	element.style.left = '0'
	element.style.cursor = 'default'
	element.style.opacity = '1'
	element.style.zIndex = 'auto'
	element.style.pointerEvents = 'none'
	element.style.background = 'rgba(10, 12, 24, 0.88)'
	element.style.borderRadius = '8px'
	element.style.padding = '4px'
	element.style.margin = '0'
	const canvas = element.querySelector('canvas')
	if (canvas instanceof HTMLCanvasElement) {
		canvas.style.display = 'block'
		canvas.style.borderRadius = '6px'
		canvas.style.pointerEvents = 'none'
	}
}

function setupStatsPanels(): void {
	if (typeof window === 'undefined') {
		return
	}
	const container = statsContainerRef.value
	if (!container) {
		return
	}
	if (!memoryStats) {
		const instance = StatsFactory()
		const hasMemoryPanel = instance.dom.children.length > 2
		if (hasMemoryPanel) {
			instance.showPanel(2)
			prepareStatsDom(instance.dom, 'scene-preview__stats-panel--memory')
			container.appendChild(instance.dom)
			memoryStats = instance
			if (memoryFallbackLabel.value !== null) {
				memoryFallbackLabel.value = null
			}
		} else {
			memoryStats = null
			updateMemoryFallback()
		}
	}
	if (memoryStats?.dom.parentElement !== container) {
		container.appendChild(memoryStats!.dom)
	}
}

function teardownStatsPanels(): void {
	if (fpsStats) {
		const dom = fpsStats.dom
		dom.parentElement?.removeChild(dom)
		fpsStats = null
	}
	if (memoryStats) {
		const dom = memoryStats.dom
		dom.parentElement?.removeChild(dom)
		memoryStats = null
	}
	memoryFallbackLabel.value = null
}

function updateMemoryFallback(): void {
	if (typeof performance === 'undefined') {
		memoryFallbackLabel.value = 'Memory monitoring unavailable'
		return
	}
	const perfWithMemory = performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }
	const memory = perfWithMemory.memory
	if (!memory) {
		memoryFallbackLabel.value = 'Memory monitoring unavailable'
		return
	}
	const used = formatByteSize(memory.usedJSHeapSize)
	const limit = formatByteSize(memory.jsHeapSizeLimit)
	const nextLabel = `Memory: ${used} / ${limit}`
	if (memoryFallbackLabel.value !== nextLabel) {
		memoryFallbackLabel.value = nextLabel
	}
}

function updateMemoryStats(): void {
	if (memoryStats) {
		memoryStats.update()
		if (memoryFallbackLabel.value !== null) {
			memoryFallbackLabel.value = null
		}
		return
	}
	updateMemoryFallback()
}

function initRenderer() {
	if (rendererInitialized) {
		console.warn('[ScenePreview] Renderer already initialized; skipping initRenderer()')
		return
	}
	const host = containerRef.value
	if (!host) {
		return
	}
	hidePurposeControls()
	setupStatsPanels()
	renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: false,powerPreference: 'high-performance' })
	renderer.outputColorSpace = THREE.SRGBColorSpace
	// 官方 slowroads.io 使用 Cineon 色调映射（曝光 1）。
	renderer.toneMapping = THREE.CineonToneMapping
	renderer.toneMappingExposure = 1
	renderer.shadowMap.enabled = true
	renderer.shadowMap.type = THREE.PCFShadowMap
	// Transmission is one of the most expensive extra passes in scenes with physical materials.
	// Lowering this buffer keeps the preview responsive while preserving the main render target.
	;(renderer as THREE.WebGLRenderer & { transmissionResolutionScale?: number }).transmissionResolutionScale = 0.5
	renderer.setPixelRatio(Math.min(window.devicePixelRatio ?? 1, 2))
	host.appendChild(renderer.domElement)

	scene = new THREE.Scene()
	scene.background = new THREE.Color(DEFAULT_BACKGROUND_COLOR)
	scene.environmentIntensity = SKY_ENVIRONMENT_INTENSITY

	camera = new THREE.PerspectiveCamera(60, 1, 0.1, DEFAULT_SCENE_CAMERA_FAR)
  	camera.position.set(0, CAMERA_HEIGHT, 0)
	listener = new THREE.AudioListener()
	camera.add(listener)
  	listener.setMasterVolume(volumePercent.value / 100)
	scene.add(camera)

	rootGroup = new THREE.Group()
	rootGroup.name = 'ScenePreviewRoot'
	renderOptimizationRootGroup = new THREE.Group()
	renderOptimizationRootGroup.name = 'ScenePreviewRenderOptimizationRoot'
	renderOptimizationRootGroup.add(rootGroup, instancedMeshGroup)
	scene.add(renderOptimizationRootGroup)
	physicsCollisionDebugRuntime.attachScene(scene)
	physicsCollisionDebugRuntime.setVisible(isPhysicsCollisionDebugVisible.value)
	ensureSceneSunLightRuntime()
	applyRendererShadowSetting()
	clearInstancedMeshes()
	stopInstancedMeshSubscription?.()
	stopBillboardMeshSubscription?.()
	stopInstancedMeshSubscription = subscribeInstancedMeshes((mesh) => {
		attachInstancedMesh(mesh)
	})
	stopBillboardMeshSubscription = subscribeBillboardInstancedMeshes((mesh) => {
		attachInstancedMesh(mesh)
	})
	initControls()
	updateCanvasCursor()
	renderer.domElement.addEventListener('click', handleCanvasClick)
	handleResize()

	window.addEventListener('resize', handleResize)
	document.addEventListener('fullscreenchange', handleFullscreenChange)
	window.addEventListener('blur', handleWindowBlur)
	window.addEventListener('keydown', handleKeyDown)
	window.addEventListener('keyup', handleKeyUp)

	// Environment settings may arrive before renderer/scene initialization.
	if (pendingEnvironmentSettings) {
		void applyEnvironmentSettingsToScene(pendingEnvironmentSettings)
	}

	startAnimationLoop()
	rendererInitialized = true
}

function initControls() {
	if (!camera || !renderer) {
		return
	}
	mapControls = new MapControls(camera, renderer.domElement)
	mapControls.enableDamping = false
	mapControls.dampingFactor = 0.08
	mapControls.maxPolarAngle = Math.PI / 2 - 0.05
	mapControls.minDistance = MAP_CONTROL_DEFAULTS.minDistance
	mapControls.maxDistance = MAP_CONTROL_DEFAULTS.maxDistance
	mapControls.enablePan = MAP_CONTROL_DEFAULTS.enablePan
	mapControls.target.copy(lastOrbitState.target)
	mapControls.addEventListener('start', () => {
		activeCameraLookTween = null
		if (vehicleDriveState.active) {
			followCameraControlActive = true
		}
	})
	mapControls.addEventListener('end', () => {
		followCameraControlActive = false
	})
	mapControls.addEventListener('change', () => {
		if (followCameraControlActive) {
			followCameraControlDirty = true
		}
	})
	updateCameraControlActivation()
}

function handleResize() {
	if (!renderer || !camera || !containerRef.value) {
		return
	}
	const bounds = containerRef.value.getBoundingClientRect()
	const width = Math.max(1, bounds.width)
	const height = Math.max(1, bounds.height)
	renderer.setSize(width, height, false)
	camera.aspect = width / height
	camera.updateProjectionMatrix()
	scenePreviewPerf.markInstancedCullingDirty()
}

function handleFullscreenChange() {
	isFullscreen.value = Boolean(document.fullscreenElement)
}

function handleWindowBlur() {
	characterAuthorityInput.moveX = 0
	characterAuthorityInput.moveZ = 0
	characterAuthorityInput.turn = 0
	characterAuthorityInput.jump = false
	characterAuthorityInput.gait = 'analog'
	characterAuthorityInput.crouch = false
	characterAuthorityInput.interact = false
	characterKeyState.forward = false
	characterKeyState.backward = false
	characterKeyState.left = false
	characterKeyState.right = false
	characterKeyState.jump = false
	characterKeyState.run = false
	characterKeyState.crouch = false
	characterKeyState.interact = false
	characterInputJumpLatch = false
	resetScenePreviewCharacterPad()
	resetCharacterNavigationControllerState(characterNavigationControllerState, characterInputYaw)
}

function handleKeyDown(event: KeyboardEvent) {
	if (sceneSwitching.value || controlNodeSwitchBusy.value) {
		return
	}
	if (isInputLikeElement(event.target)) {
		return
	}
	if (
		gameplayInputBlocked.value
		&& (vehicleDriveKeyboardMap[event.code] || characterControlKeyboardMap[event.code])
	) {
		event.preventDefault()
		return
	}
	if (characterControlLocked.value && characterControlKeyboardMap[event.code]) {
		event.preventDefault()
		return
	}
	if (
		watchExclusiveUiActive.value
		&& (vehicleDriveKeyboardMap[event.code] || characterControlKeyboardMap[event.code])
	) {
		event.preventDefault()
		return
	}
	if (!event.repeat) {
		const activeVehicleTourNodeId = activeAutoTourNodeIds.values().next().value
		const vehicleAction = vehicleDriveKeyboardMap[event.code]
		if (activeVehicleTourNodeId && vehicleAction) {
			event.preventDefault()
			if (takeOverVehicleAutoTourForManualInput(activeVehicleTourNodeId)) {
				setVehicleDriveControlFlag(vehicleAction, true)
			}
			return
		}
		const activeCharacterTourNodeId = activeCharacterAutoTourNodeIds.values().next().value
		const characterAction = characterControlKeyboardMap[event.code]
		if (activeCharacterTourNodeId && characterAction) {
			event.preventDefault()
			takeOverCharacterAutoTourForManualInput(activeCharacterTourNodeId)
			characterKeyState[characterAction] = true
			updateCharacterAuthorityInputFromKeys()
			return
		}
	}
	if (handleVehicleDriveKeyboardInput(event, true)) {
		return
	}
	if (runtimePanelUi.value.mode === 'character') {
		const characterAction = characterControlKeyboardMap[event.code]
		if (characterAction) {
			characterKeyState[characterAction] = true
			updateCharacterAuthorityInputFromKeys()
		}
	}
	if (event.repeat) {
		return
	}
	if (event.code === 'KeyP') {
		event.preventDefault()
		captureScreenshot()
	}
}

function handleKeyUp(event: KeyboardEvent) {
	if (sceneSwitching.value || controlNodeSwitchBusy.value) {
		return
	}
	if (isInputLikeElement(event.target)) {
		return
	}
	if (handleVehicleDriveKeyboardInput(event, false)) {
		return
	}
	if (!runtimePanelUi.value.visible || runtimePanelUi.value.mode !== 'character') {
		return
	}
	if (event.code === 'KeyW' || event.code === 'ArrowUp') {
		characterKeyState.forward = false
		updateCharacterAuthorityInputFromKeys()
		return
	}
	if (event.code === 'KeyS' || event.code === 'ArrowDown') {
		characterKeyState.backward = false
		updateCharacterAuthorityInputFromKeys()
		return
	}
	if (event.code === 'KeyA' || event.code === 'ArrowLeft') {
		characterKeyState.left = false
		updateCharacterAuthorityInputFromKeys()
		return
	}
	if (event.code === 'KeyD' || event.code === 'ArrowRight') {
		characterKeyState.right = false
		updateCharacterAuthorityInputFromKeys()
		return
	}
	if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
		characterKeyState.run = false
		updateCharacterAuthorityInputFromKeys()
		return
	}
	if (event.code === 'ControlLeft' || event.code === 'ControlRight') {
		characterKeyState.crouch = false
		updateCharacterAuthorityInputFromKeys()
		return
	}
	if (event.code === 'Space') {
		characterKeyState.jump = false
		updateCharacterAuthorityInputFromKeys()
		return
	}
	if (event.code === 'KeyE' || event.code === 'Enter') {
		characterKeyState.interact = false
		updateCharacterAuthorityInputFromKeys()
	}
}

/**
 * Per-frame camera input and control updates.
 *
 * Workflow:
 * - First-person: apply keyboard yaw (Q/E), update controls, apply look tween, clamp pitch.
 * - Orbit: update orbit look tween, update controls, persist last orbit camera+target.
 */
function updateCameraControlsForFrame(
	delta: number,
	activeCamera: THREE.PerspectiveCamera,
	followCameraActive: boolean,
): void {
	if (updateCameraShotRuntime(delta)) {
		mapControls?.update()
		lastOrbitState.position.copy(activeCamera.position)
		lastOrbitState.target.copy(mapControls?.target ?? cameraShotTargetScratch)
		return
	}
	if (cameraNodeReferencePoseHeld) {
		updateCameraNodeReferencePoseForFrame(activeCamera)
		return
	}
	if (mapControls && !followCameraActive) {
		updateOrbitCameraLookTween(delta)
		mapControls.update()
		lastOrbitState.position.copy(activeCamera.position)
		lastOrbitState.target.copy(mapControls.target)
	}
}

function clearPhysicsCharacterOrientationOverridesForManualInput(): void {
	if (
		physicsCharacterWorldOrientationOverrides.size === 0
		|| (
			Math.hypot(characterAuthorityInput.moveX, characterAuthorityInput.moveZ) <= 0.05
			&& Math.abs(characterAuthorityInput.turn) <= 1e-3
			&& !characterAuthorityInput.jump
		)
	) {
		return
	}
	physicsCharacterWorldOrientationOverrides.clear()
}

function enforcePhysicsCharacterOrientationOverrides(): void {
	if (!physicsCharacterWorldOrientationOverrides.size) return
	physicsCharacterWorldOrientationOverrides.forEach((worldQuaternion, nodeId) => {
		const object = resolveMoveToSubjectObject(nodeId)
		if (!object) {
			physicsCharacterWorldOrientationOverrides.delete(nodeId)
			return
		}
		object.updateWorldMatrix(true, false)
		const worldPosition = object.getWorldPosition(new THREE.Vector3())
		applyMoveToObjectWorldPose(object, worldPosition, worldQuaternion)
		syncMoveToCharacterControllerYaw(nodeId, worldQuaternion)
		syncInstancedTransform(object)
	})
}

/**
 * Per-frame simulation updates when playback is active.
 *
 * Workflow:
 * - Components/animations/effects
 * - Vehicle forces and physics step
 * - Derived state (speed)
 */
function updatePlaybackSystemsForFrame(delta: number): boolean {
	if (!camera) {
		return false
	}
	let transformDriveUpdated = false
	previewComponentManager.setFrameState({
		cameraWorldPosition: {
			x: camera.position.x,
			y: camera.position.y,
			z: camera.position.z,
		},
		cameraWorldDirection: camera.getWorldDirection(landscapeFrameCameraDirection),
		environment: currentSlowroadsEnvironmentState,
	})
	const componentStartedAt = performance.now()
	if (!landscapeBuildPumpActive) {
		previewComponentManager.update(delta)
	}
	ensureSlowroadsEnvironmentRuntime()
	slowroadsEnvironment?.update(delta)
	updateCharacterPathFollow(delta)
	previewPerformanceMonitor.setPhase('component', performance.now() - componentStartedAt)
	flushParticleRuntimeCommands()
	updateCharacterAuthorityInputFromKeys()
	clearPhysicsCharacterOrientationOverridesForManualInput()
	updateMoveToSessionForFrame(delta)
	const characterStartedAt = performance.now()
	updateNonPhysicsCharacters(delta)
	restoreNonPhysicsCharacterFootIK()
	previewPerformanceMonitor.setPhase('character', performance.now() - characterStartedAt)
	const animationStartedAt = performance.now()
	updateCharacterControllerAnimations(delta)
	nodeAnimationRuntime.update(delta)
	previewPerformanceMonitor.setPhase('animation', performance.now() - animationStartedAt)
	const footIKStartedAt = performance.now()
	updateNonPhysicsCharacterFootIK(delta)
	previewPerformanceMonitor.setPhase('footIK', performance.now() - footIKStartedAt)
	activeBehaviorSounds.forEach((instance) => {
		if (!instance.params.spatial || instance.stopped) {
			return
		}
		updateBehaviorSoundDistanceGain(instance)
	})
	autoTourRuntime.update(delta)
	if (vehicleDriveState.active) {
		applyVehicleDriveForces(delta)
		transformDriveUpdated = !physicsEnvironmentEnabled.value
	}
	stepPhysicsWorld(delta)
	syncScenePreviewPhysicsBridgeVehicleInput(delta)
	// Integrate the current keyboard turn before sending the character input,
	// otherwise physics receives the previous frame's yaw.
	characterResolvedInputYaw = resolveScenePreviewCharacterInputYaw(delta)
	syncScenePreviewPhysicsBridgeCharacterInput()
	syncScenePreviewPhysicsBridgeBodyTransforms()
	stepScenePreviewPhysicsBridge(delta)
	enforcePhysicsCharacterOrientationOverrides()
	updateVehicleSpeedFromVehicle()
	updateControlledCharacterMotionTelemetry(getVehicleSpeedDisplayNowMs())
	updateVehicleWheelVisuals(delta)
	return transformDriveUpdated
}

function updateAutoTourCameraForFrame(
	delta: number,
	activeCamera: THREE.PerspectiveCamera,
): void {
	if (isCameraShotCameraPoseLocked() || isWatchCameraLocked() || activeCameraLookTween) {
		return
	}
	if (vehicleDriveState.active) {
		return
	}
	// Keep in sync with runtime for script-triggered starts/stops.
	// (active tour syncing + camera input policy are handled by syncAutoTourCameraInputPolicyForFrame)
	const nodeId = resolveAutoTourFollowNodeId(
		autoTourFollowNodeId.value,
		cameraViewState.watchTargetId,
		activeAutoTourNodeIds,
		previewNodeMap.keys(),
		autoTourRuntime,
	)
	if (!nodeId) {
		if (autoTourFollowNodeId.value) {
			autoTourFollowNodeId.value = null
			resetAutoTourCameraFollowState()
		}
		return
	}
	if (autoTourFollowNodeId.value !== nodeId) {
		autoTourFollowNodeId.value = nodeId
		resetAutoTourCameraFollowState()
	}
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!object) {
		return
	}
	resolveAutoTourCameraFollowAnchor(nodeId, object)
	const routeData = resolveAutoTourCameraRouteData(nodeId)
	if (!routeData) {
		return
	}
	if (autoTourPaused.value) {
		autoTourVehicleFollowCamera.resetMotion()
		autoTourCameraSteeringHasSample = false
		return
	}
	if (!resolveAutoTourVehicleForwardWorld(nodeId, object, autoTourCameraFollowForwardScratch)) {
		autoTourCameraObjectQuaternionScratch.copy(
			object.getWorldQuaternion(autoTourCameraObjectQuaternionScratch),
		)
		autoTourCameraFallbackForwardScratch
			.set(1, 0, 0)
			.applyQuaternion(autoTourCameraObjectQuaternionScratch)
		autoTourCameraFollowForwardScratch.copy(autoTourCameraFallbackForwardScratch)
	}
	if (autoTourCameraFollowForwardScratch.lengthSq() < 1e-8) {
		autoTourCameraFollowForwardScratch.set(0, 0, 1)
	} else {
		autoTourCameraFollowForwardScratch.normalize()
	}
	const placement = computeFollowPlacement(resolveAutoTourCameraObjectDimensions(nodeId, object))
	object.getWorldPosition(autoTourCameraSteeringPositionScratch)
	const steeringInput = resolveAutoTourVehicleFollowSteeringInput(
		nodeId,
		autoTourCameraFollowForwardScratch,
		autoTourCameraSteeringPositionScratch,
		delta,
	)
	const localOffsetOverride = resolveAutoTourFollowCameraOffset(nodeId)
	autoTourVehicleFollowCamera.update({
		placement,
		anchorWorld: autoTourCameraFollowAnchorScratch,
		vehicleForwardWorld: autoTourCameraFollowForwardScratch,
		steeringInput,
		deltaSeconds: delta,
		ctx: { camera: activeCamera, mapControls: mapControls ?? undefined },
		worldUp: AUTO_TOUR_CAMERA_WORLD_UP,
		immediate: false,
		...(localOffsetOverride ? { localOffsetOverride } : {}),
		tuning: AUTO_TOUR_VEHICLE_FOLLOW_CAMERA_TUNING,
		comfortPolicy: VEHICLE_FOLLOW_COMFORT_POLICY,
		distanceScale: DEFAULT_BACK_FOLLOW_CAMERA_DISTANCE_SCALE,
		velocityLerpSpeed: VEHICLE_FOLLOW_CAMERA_VELOCITY_LERP_SPEED,
		smoothTargetForProgrammaticFollow: true,
	})
	if (mapControls) {
		lastOrbitState.position.copy(activeCamera.position)
		lastOrbitState.target.copy(mapControls.target)
	}
}

function updateGuideRouteProxyFollowCamera(
	delta: number,
	camera: THREE.Camera,
	immediate = false,
): boolean {
	const journey = activeGuideRouteNetworkJourney
	if (!journey) {
		return false
	}
	const proxy = guideRoutePreviewProxies.get(journey.actorNodeId) ?? null
	const object = proxy?.object ?? nodeObjectMap.get(journey.actorNodeId) ?? null
	if (!object) {
		return false
	}
	const anchor = proxy
		? proxy.object.position
		: object.getWorldPosition(new THREE.Vector3())
	const worldQuaternion = proxy
		? proxy.object.quaternion
		: object.getWorldQuaternion(new THREE.Quaternion())
	const forward = autoTourCameraFollowForwardScratch
	if (proxy) {
		forward.set(1, 0, 0).applyQuaternion(worldQuaternion)
	} else {
		const actorNode = resolveNodeById(journey.actorNodeId)
		const resolvedVehicleForward = actorNode && resolveVehicleComponent(actorNode)
			? resolveAutoTourVehicleForwardWorld(journey.actorNodeId, object, forward)
			: false
		if (!resolvedVehicleForward) {
			forward.copy(resolveControlNodeLocalForwardAxis(actorNode, new THREE.Vector3()))
				.applyQuaternion(worldQuaternion)
		}
	}
	forward.y = 0
	if (forward.lengthSq() <= 1e-8) {
		forward.set(0, 0, 1)
	} else {
		forward.normalize()
	}
	const desired = new THREE.Vector3()
		.copy(anchor)
		.addScaledVector(forward, -7.5)
		.addScaledVector(AUTO_TOUR_CAMERA_WORLD_UP, 3.4)
	const lookTarget = new THREE.Vector3().copy(anchor)
	lookTarget.y += 0.85
	const alpha = immediate ? 1 : 1 - Math.exp(-Math.max(0, delta) * 5.5)
	if (immediate) {
		camera.position.copy(desired)
	} else {
		camera.position.lerp(desired, alpha)
	}
	camera.lookAt(lookTarget)
	camera.updateMatrixWorld(true)
	if (mapControls) {
		if (immediate) {
			mapControls.target.copy(lookTarget)
		} else {
			mapControls.target.lerp(lookTarget, alpha)
		}
		lastOrbitState.position.copy(camera.position)
		lastOrbitState.target.copy(mapControls.target)
	}
	autoTourCameraFollowState.initialized = true
	autoTourCameraFollowState.currentTarget.copy(lookTarget)
	return true
}

/**
 * Updates the vehicle drive camera and keeps orbit-state cache in sync.
 */
function updateVehicleCameraForFrame(
	delta: number,
	followCameraActive: boolean,
	activeCamera: THREE.PerspectiveCamera,
): void {
	const cameraUpdated = updateVehicleDriveCamera(delta, {
		applyOrbitTween: followCameraActive,
	})
	if (followCameraActive && cameraUpdated && mapControls) {
		lastOrbitState.position.copy(activeCamera.position)
		lastOrbitState.target.copy(mapControls.target)
	}
}

/**
 * Updates systems that depend on camera pose.
 * Throttled internally by `shouldUpdateCameraDependentSystems`.
 */
function updateCameraDependentSystemsForFrame(activeCamera: THREE.PerspectiveCamera, delta: number): void {
	activeCamera.updateMatrixWorld(true)
	const environmentSettings = currentScenePreviewEnvironmentSettings
	if (environmentSettings) {
		applyFogSettings(environmentSettings)
	}
	// Proximity is driven by the controlled node/vehicle position, not by the
	// camera pose. Keep it on the frame path so On Approach/On Depart still
	// fire when a first-person camera barely moves or while physics reloads.
	updateBehaviorProximity()
	if (physicsBridgeSceneReloading) {
		return
	}
	const shouldUpdateCameraSystems = shouldUpdateCameraDependentSystems(activeCamera, delta)
	const hasGroundCollisionReference = resolveGroundCollisionReferenceWorld(groundCollisionReferencePositions)
	if (!hasGroundCollisionReference) {
		groundCollisionReferenceInitialized = false
		groundCollisionReferenceElapsed = 0
		if (cachedGroundNodeId) {
			const groundObject = nodeObjectMap.get(cachedGroundNodeId) ?? null
			if (groundObject) {
				clearGroundCollisionRuntimeHost(groundObject)
			}
		}
		releaseScenePreviewMeshCollisionRuntime()
	}
	const shouldUpdateGroundCollisionSystems = hasGroundCollisionReference
		? shouldUpdateGroundCollisionForFrame(delta, groundCollisionReferencePositions)
		: false
	const landscapeCollisionRevisionChanged = hasGroundCollisionReference
		&& hasScenePreviewLandscapeCollisionRevisionChanged()
	// Mesh collision chunks are created with a per tick budget, so a pending fill keeps
	// running even while the probes stand still.
	const shouldUpdateMeshCollisionSystems = hasGroundCollisionReference
		&& (
			shouldUpdateGroundCollisionSystems
			|| scenePreviewMeshCollisionWorkPending
			|| landscapeCollisionRevisionChanged
		)
	if (!shouldUpdateCameraSystems && !shouldUpdateGroundCollisionSystems && !shouldUpdateMeshCollisionSystems) {
		return
	}
	if (shouldUpdateCameraSystems) {
		terrainScatterRuntime.update(activeCamera, resolveGroundMeshObject)
		const nowMs = Date.now()
		if (scenePreviewPerf.shouldRunInstancedCulling(activeCamera, nowMs)) {
			void updateInstancedCullingAndLod(activeCamera)
		}
	}
	// Keep ground chunk meshes in sync with camera position.
	if (shouldUpdateCameraSystems && cachedGroundNodeId && cachedGroundDynamicMesh && cachedGroundNode) {
		const groundObject = nodeObjectMap.get(cachedGroundNodeId) ?? null
		if (groundObject) {
			syncScenePreviewCompiledGroundRenderTiles(activeCamera)
		}
	}
	let meshCollisionUpdated = false
	if (shouldUpdateMeshCollisionSystems && currentDocument) {
		syncScenePreviewMeshCollisionRuntime(currentDocument, groundCollisionReferencePositions)
		meshCollisionUpdated = true
	}
	if ((shouldUpdateGroundCollisionSystems || meshCollisionUpdated) && currentDocument) {
		syncScenePreviewGroundCollisionRuntimeHost(currentDocument, groundCollisionReferencePositions)
	}
}

/**
 * Updates miscellaneous lightweight systems that are safe to run every frame.
 */
function updatePerFrameDiagnostics(delta: number): void {
	updateLazyPlaceholders(delta)
	void delta
}

function syncRendererDebugForFrame(currentRenderer: THREE.WebGLRenderer, currentScene: THREE.Scene): void {
	if (!isRendererDebugVisible.value) {
		return
	}
	const pixelRatio = Math.max(0, currentRenderer.getPixelRatio?.() ?? 1)
	currentRenderer.getSize(rendererSizeHelper)
	rendererDebug.pixelRatio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1
	rendererDebug.width = Math.max(0, Math.round(rendererSizeHelper.x * rendererDebug.pixelRatio))
	rendererDebug.height = Math.max(0, Math.round(rendererSizeHelper.y * rendererDebug.pixelRatio))
	rendererDebug.calls = currentRenderer.info?.render?.calls ?? 0
	rendererDebug.renderTriangles = currentRenderer.info?.render?.triangles ?? 0
	const sceneTriangles = estimateSceneTriangleCount(currentScene)
	rendererDebug.triangles = sceneTriangles > 0 ? sceneTriangles : rendererDebug.renderTriangles
	const groundObject = cachedGroundNodeId ? (nodeObjectMap.get(cachedGroundNodeId) ?? null) : null
	const groundRenderSnapshot = collectGroundChunkRenderSnapshot(groundObject)
	rendererDebug.groundChunkTriangles = groundRenderSnapshot.estimatedTriangles
	rendererDebug.groundVisibleChunks = groundRenderSnapshot.visibleChunkCount
	rendererDebug.geometries = currentRenderer.info?.memory?.geometries ?? 0
	rendererDebug.textures = currentRenderer.info?.memory?.textures ?? 0

}

function syncInstancedMatrixUploadEstimateForFrame(): void {
	if (!isInstancingDebugVisible.value) {
		return
	}
	let bytes = 0
	instancedMatrixUploadMeshes.forEach((mesh) => {
		const array = mesh.instanceMatrix?.array as ArrayBufferView | undefined
		if (!array) {
			return
		}
		bytes += array.byteLength
	})
	instancingDebug.instanceMatrixUploadKb = Math.max(0, Math.round(bytes / 1024))
}

/**
 * 相机远裁剪面跟随场景雾距（每帧一次，只在变化时更新投影）。
 *
 * 预览相机原本是固定 far = 2000m，而雾尺度按地形放大（本场景 ×10.66 → 雾远端
 * 10.66km、2km 处仅 16% 雾）：远端地形被远裁剪面直接切断，既看不到雾的渐变、
 * 又是一条生硬的边。改为 `far = clamp(雾远端 × 1.25, 2000, 30000)` 后，雾在
 * 10.66km 处已收满 99.3%，裁切面落在全雾区，硬边消失；天穹平面/云层会自动跟随
 * （环境运行时按 `min(官方距离, cameraFar × 0.95)` + 深度等效换算重推）。
 */
function syncCameraFarToSceneFog(activeCamera: THREE.PerspectiveCamera): void {
	const far = resolveCameraFarForFogDistance({
		fogFar: getSlowroadsSceneFogFar(),
		fallbackFar: resolveCameraFarBase(),
		maxFar: SCENE_CAMERA_FAR_MAX,
		marginFactor: SCENE_CAMERA_FAR_FOG_MARGIN,
	})
	if (activeCamera.far === far) {
		return
	}
	activeCamera.far = far
	activeCamera.updateProjectionMatrix()
}

/**
 * 视点保存了自己的远裁剪设置；它作为下限参与雾距计算，不能被普通预览基准覆盖。
 */
function resolveCameraFarBase(): number {
	const targetId = cameraViewState.mode === 'watching' ? cameraViewState.watchTargetId : null
	const viewPointProps = resolveViewPointPropsForNodeId(targetId)
	return viewPointProps?.cameraFar ?? DEFAULT_SCENE_CAMERA_FAR
}

function startAnimationLoop() {
	if (animationFrameHandle) {
		return
	}
	const currentRenderer = renderer
	const currentScene = scene
	const activeCamera = camera
	if (!currentRenderer || !currentScene || !activeCamera) {
		return
	}
	clock.reset()
	const renderLoop = (presentationTimestampMs = performance.now()) => {
		animationFrameHandle = requestAnimationFrame(renderLoop)
		previewPerformanceMonitor.beginFrame(performance.now(), presentationTimestampMs)
		if (previewPerformanceDebug.enabled) {
			previewPerformanceDebugTotals.frames += 1
		}
		fpsStats?.begin()
		clock.update()
		const delta = clock.getDelta()
		if (isInstancingDebugVisible.value) {
			instancedMatrixUploadMeshes.clear()
		}
		// Tick shared instanced-bounds tracker (handles throttled flush)
		tickInstancedBounds(delta)

		// 1) Input / camera controls
		expirePreviewTestVehicleInputIfNeeded()
		syncGameplayInputBlockState()
		updateSteeringAutoCenter(delta)
		syncAutoTourCameraInputPolicyForFrame(delta)
		const watchCameraLocked = isWatchCameraLocked()
		const guideProxyFollowCameraActive = Boolean(
			activeGuideRouteNetworkJourney
			&& (
				guideRoutePreviewProxies.has(activeGuideRouteNetworkJourney.actorNodeId)
				|| nodeObjectMap.has(activeGuideRouteNetworkJourney.actorNodeId)
			),
		)
		if (
			guideRouteArrivedCameraHold
			&& hasGuideArrivalManualTakeoverInput()
		) {
			// Keep the arrival framing untouched until manual driving actually
			// resumes. At that point normal vehicle-follow camera ownership takes
			// over again.
			guideRouteArrivedCameraHold = false
			const characterHandoffNodeId = guideRouteArrivedCharacterCameraNodeId
			guideRouteArrivedCharacterCameraNodeId = null
			beginGuideRouteArrivalCharacterCameraHandoff(
				activeCamera,
				characterHandoffNodeId,
			)
		}
		// Arrival hold is independent of vehicleDriveState.active: some previews
		// leave manual vehicle mode as soon as the tour completes, which used to
		// let character-follow/orbit camera damping take over and drift away.
		const arrivedCameraHoldActive = guideRouteArrivedCameraHold
		const vehicleFollowCameraActive = !watchCameraLocked
			&& vehicleDriveState.active
			&& !guideProxyFollowCameraActive
			&& !arrivedCameraHoldActive
		const characterFollowCameraActive =
			!watchCameraLocked &&
			!arrivedCameraHoldActive &&
			!vehicleDriveState.active
			&& !guideProxyFollowCameraActive
			&& characterCameraMode.value === 'follow'
		const autoTourFollowCameraActive = !watchCameraLocked
			&& !arrivedCameraHoldActive
			&& Boolean(autoTourFollowNodeId.value)
			&& !vehicleDriveState.active
		const followCameraActive = !isCameraShotCameraPoseLocked()
			&& (
				vehicleFollowCameraActive
				|| characterFollowCameraActive
				|| autoTourFollowCameraActive
				|| guideProxyFollowCameraActive
				|| arrivedCameraHoldActive
			)
		if (!arrivedCameraHoldActive) {
			updateCameraControlsForFrame(delta, activeCamera, followCameraActive)
		}

		// 2) Simulation (only when playing)
		if (isPlaying.value) {
			const simulationStartedAt = performance.now()
			updatePlaybackSystemsForFrame(delta)
			previewPerformanceMonitor.setPhase('simulation', performance.now() - simulationStartedAt)
		} else {
			previewPerformanceMonitor.setPhase('simulation', 0)
			previewPerformanceMonitor.setPhase('component', 0)
			previewPerformanceMonitor.setPhase('character', 0)
			previewPerformanceMonitor.setPhase('animation', 0)
			previewPerformanceMonitor.setPhase('footIK', 0)
			previewPerformanceMonitor.setPhase('physicsStep', 0)
		}
		retryPendingAutoTourManualTakeover()
		retryPendingVehicleDriveIfNeeded()
		activatePendingDefaultSteerDriveIfNeeded()
		activatePendingDefaultCharacterControlIfNeeded()
		if (!isPlaying.value && vehicleDriveState.active && !physicsEnvironmentEnabled.value) {
			applyVehicleDriveForces(delta)
		}
		waterRuntime.update(delta, {
			renderer: currentRenderer,
			scene: currentScene,
			camera: activeCamera,
		})

		// 3) Vehicle camera and camera-dependent systems
		updateAutoTourCameraForFrame(delta, activeCamera)
		updateGuideRouteProxyFollowCamera(delta, activeCamera)
		if (!guideProxyFollowCameraActive && !arrivedCameraHoldActive) {
			updateVehicleCameraForFrame(delta, vehicleFollowCameraActive, activeCamera)
		}
		if (!arrivedCameraHoldActive) {
			applyVehicleDriveCameraHandoff(delta)
		}
		if (!watchCameraLocked && characterFollowCameraActive && !autoTourFollowCameraActive) {
			updateCharacterFollowCamera(delta, activeCamera, false)
			applyGuideRouteArrivalCharacterCameraHandoff(delta, activeCamera)
		} else if (characterGuideArrivalCameraHandoff.active) {
			resetCameraPoseTransitionState(characterGuideArrivalCameraHandoff)
		}
		const cameraSystemsStartedAt = performance.now()
		updateCameraDependentSystemsForFrame(activeCamera, delta)
		previewPerformanceMonitor.setPhase('cameraSystems', performance.now() - cameraSystemsStartedAt)
		syncCameraFarToSceneFog(activeCamera)
		updateBillboardInstanceCameraWorldPosition(activeCamera.position)
		updatePunchBadgeOverlayEntries(activeCamera, delta)
		punchCelebrationRuntime.tick(delta, { cameraWorldPosition: activeCamera.position })
		const signboardSyncStartedAt = performance.now()
		syncSceneSignboards(currentScene, activeCamera)
		previewPerformanceMonitor.setPhase('signboardSync', performance.now() - signboardSyncStartedAt)
		updateInfoBoardOverlayPlacement(activeCamera)
		updatePurposeControlsPlacement(activeCamera,delta)
		updatePerFrameDiagnostics(delta)
		physicsCollisionDebugRuntime.update()
		if (cameraNodeReferencePoseHeld) {
			updateCameraNodeReferencePoseForFrame(activeCamera)
		}
		sampleCameraRecoveryTraceIfDue()

		// 4) Render + stats
		const renderOptimizationStartedAt = performance.now()
		updateSceneRenderOptimizerForFrame(
			currentRenderer,
			activeCamera,
			renderOptimizationStartedAt,
		)
		previewPerformanceMonitor.setPhase(
			'renderOptimization',
			performance.now() - renderOptimizationStartedAt,
		)
		const renderStartedAt = performance.now()
		updateAttachedTerrainTextureStreams(currentScene, activeCamera)
		currentRenderer.render(currentScene, activeCamera)
		previewPerformanceMonitor.setPhase('render', performance.now() - renderStartedAt)
		syncRendererDebugForFrame(currentRenderer, currentScene)
		syncInstancedMatrixUploadEstimateForFrame()
		fpsStats?.end()
		updateMemoryStats()
		const frameWorkMs = previewPerformanceMonitor.endFrame()
		emitPreviewPerformanceDiagnostics(frameWorkMs, currentRenderer)
	}
	renderLoop()
}

function stopAnimationLoop() {
	if (animationFrameHandle) {
		cancelAnimationFrame(animationFrameHandle)
		animationFrameHandle = 0
	}
}

function disposeScene(options: { preservePreviewNodeMap?: boolean } = {}) {
	disposeSceneRenderOptimizer()
	punchCelebrationRuntime.clear()
	resetExternalAnimationAssetCache()
	resetSkinRuntime()
	clearBehaviorDelayTimers()
	resetGameplayInputBlock()
	resetCharacterControlLocks()
	clearBehaviorSounds()
	setSlowroadsSceneViewDistanceScale(1)
	currentScenePreviewEnvironmentSettings = null
	const groundCollisionHostObject = cachedGroundNodeId ? (nodeObjectMap.get(cachedGroundNodeId) ?? null) : null
	void syncGroundCache(null)
	scenePreviewDriveBindingsReady.value = false
	instancedMatrixCache.clear()
	cameraDependentUpdateInitialized = false
	cameraDependentUpdateElapsed = 0
	lastCameraDependentUpdatePosition.set(0, 0, 0)
	lastCameraDependentUpdateQuaternion.identity()
	releaseTerrainScatterInstances()
	resetProtagonistPoseState()
	resetCharacterFollowCameraState()
	clearWatchRestorePoseStore(watchRestorePoseStore)
	characterAuthorityInput.moveX = 0
	characterAuthorityInput.moveZ = 0
	characterAuthorityInput.turn = 0
	characterAuthorityInput.jump = false
	characterAuthorityInput.gait = 'analog'
	characterAuthorityInput.crouch = false
	characterAuthorityInput.interact = false
	characterKeyState.forward = false
	characterKeyState.backward = false
	characterKeyState.left = false
	characterKeyState.right = false
	characterKeyState.jump = false
	characterKeyState.run = false
	characterKeyState.crouch = false
	characterKeyState.interact = false
	characterInputJumpLatch = false
	nodeObjectMap.forEach((_object, nodeId) => {
		releaseModelInstance(nodeId)
	})
	nodeObjectMap.clear()
	instancedLodRuntimeEntryCache.clear()
	instancedLodRuntimeRevision += 1
	instancedLodLastProcessedRevision = -1
	instancedLodLastCameraStateValid = false
	if (vehicleDriveState.active) {
		stopVehicleDriveMode({ resolution: { type: 'abort', message: 'Scene reset; driving ended.' } })
	}
	vehicleMotionAuthority.clear()
	guideRouteKinematicVehicleNodeId = null
	activeManualAuthorityNodeId = null
	autoTourRuntime.reset()
	autoTourNoticeTracker.clear()
	autoTourMotionSessionActive.value = false
	clearAutoTourNotice()
	autoTourCameraObjectMetricsByNodeId.clear()
	waterRuntime.reset()
	activeAutoTourNodeIds.clear()
	targetStopHeldVehicleNodeId.value = null
	clearVehicleDriveCameraHandoff()
	pendingAutoTourManualTakeoverNodeId.value = null
	pendingAutoTourManualTakeoverParkAtTarget.value = false
	pendingAutoTourTargetTakeoverNodeId.value = null
	forcedGroundCollisionReferenceNodeIds.clear()
	clearManualDrivePoseHandoff()
	autoTourFollowNodeId.value = null
	resetAutoTourCameraFollowState()
	followCameraControlActive = false
	followCameraControlDirty = false
	physicsBridgeContactsByNodeId.clear()
	physicsBridgeCharacterMotorStateByCharacterId.clear()
	resetPhysicsWorld()
	clearGroundCollisionRuntimeHost(groundCollisionHostObject)
	releaseScenePreviewMeshCollisionRuntime()
	scenePreviewCollisionSourceNodeIdSetDocument = null
	scenePreviewCollisionSourceNodeIdSet = new Set()
	if (groundCollisionHostObject) {
		setInfiniteGroundHiddenChunkKeys(groundCollisionHostObject, [])
		clearCompiledGroundRenderTiles(groundCollisionHostObject)
	}
	lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion = -1
	if (!options.preservePreviewNodeMap) {
		previewNodeMap.clear()
		clearSteerBindingIndex()
	}
	previewComponentManager.reset()
	resetBehaviorRuntime()
	resetBehaviorProximity()
	resetAnimationControllers()
	hidePurposeControls()
	activeCameraLookTween = null
	setCameraCaging(false)
	setCameraViewState('level', null)
	dismissBehaviorAlert()
	resetLanternOverlay()
	resetAssetResolutionCaches()
	lazyPlaceholderStates.clear()
	activeLazyLoadCount = 0
	disposeInstancedCullingVisualization()
	if (!rootGroup) {
		return
	}
	const disposables: THREE.Object3D[] = []
	rootGroup.traverse((object) => {
		disposables.push(object)
	})
	disposables.forEach((object) => disposeObjectResources(object))
	rootGroup.clear()
	clearInstancedMeshes()
}

function disposeSkyResources() {
	neutralHouseRigEnvironment?.dispose()
	neutralHouseRigEnvironment = null
	if (scene) {
		scene.environment = null
		scene.environmentIntensity = 1
	}
}

function resolveHouseRigEnvironmentMap(): THREE.Texture | null {
	if (scene?.environment) {
		return scene.environment
	}
	if (!renderer) {
		return null
	}
	if (!neutralHouseRigEnvironment) {
		neutralHouseRigEnvironment = createNeutralPbrEnvironment(renderer)
	}
	return neutralHouseRigEnvironment.texture
}

/**
 * Slow Roads 三色雾是场景唯一雾系统：preview 里雾始终生效（无编辑预览开关）。
 */
function applyFogSettings(_settings: EnvironmentSettings) {
	if (!scene) {
		return
	}
	scene.fog = null
}

function applyPhysicsEnvironmentSettings(settings: EnvironmentSettings) {
	const gravity = clampNumber(settings.gravityStrength, 0, 100, DEFAULT_ENVIRONMENT_GRAVITY)
	physicsEnvironmentEnabled.value = false
	currentPhysicsBridgePreference.value = resolveScenePreviewPhysicsBridgePreference(settings)
	physicsCollisionDebugRuntime.setEngine(
		physicsEnvironmentEnabled.value
			? resolveScenePreviewPhysicsCollisionDebugEngine(currentPhysicsBridgePreference.value)
			: null,
	)
	physicsGravity.set(0, -gravity, 0)
}

function applyEnvironmentSettingsToScene(settings: EnvironmentSettings) {
	const snapshot = cloneEnvironmentSettings(settings)
	currentScenePreviewEnvironmentSettings = snapshot
	syncPreviewEnvironmentControlState(snapshot)
	if (!scene) {
		pendingEnvironmentSettings = snapshot
		return
	}
	applyFogSettings(snapshot)
	applyRendererShadowSetting()
	currentSlowroadsEnvironmentState = {
		season: snapshot.slowroads.season,
		timeOfDay: snapshot.slowroads.timeOfDay,
		weather: snapshot.slowroads.weather,
	}
	// SR 环境最后应用：由预设接管太阳方向、颜色和强度。
	slowroadsEnvironment?.setSettings(snapshot.slowroads)
	pendingEnvironmentSettings = null
}

function disposeEnvironmentResources() {
	disposeKtx2Loader()
}

function resolveTextureExtension(entry: AssetCacheEntry | null, ref: SceneMaterialTextureRef): string {
	const candidates = [entry?.filename, entry?.downloadUrl, ref.assetId]
	for (const candidate of candidates) {
		if (!candidate) {
			continue
		}
		const match = /\.([a-z0-9]+)(?:\?.*)?$/i.exec(candidate)
		if (match && match[1]) {
			return match[1].toLowerCase()
		}
	}
	return ''
}

async function resolveMaterialTexture(ref: SceneMaterialTextureRef): Promise<THREE.Texture | null> {
	const cacheKey = ref.assetId?.trim()
	if (!cacheKey) {
		return null
	}
	if (materialTextureCache.has(cacheKey)) {
		return materialTextureCache.get(cacheKey) ?? null
	}
	if (pendingMaterialTextureRequests.has(cacheKey)) {
		return pendingMaterialTextureRequests.get(cacheKey) ?? null
	}

	const pending = (async (): Promise<THREE.Texture | null> => {
		if (!editorResourceCache) {
			return null
		}
		const entry = await editorResourceCache.acquireAssetEntry(cacheKey)
		if (!entry) {
			return null
		}
		const source = entry.blobUrl ?? entry.downloadUrl ?? ''
		if (!source) {
			return null
		}

		const extension = resolveTextureExtension(entry, ref)
		try {
			let texture: THREE.Texture
			if (extension === 'hdr' || extension === 'hdri' || extension === 'rgbe') {
				texture = await rgbeLoader.loadAsync(source)
			} else if (extension === 'ktx2') {
				const ktx2Loader = await ensureKtx2Loader()
				if (!ktx2Loader) {
					return null
				}
				texture = await ktx2Loader.loadAsync(source)
			} else {
				// EXR is not supported in all module runtimes; fall back to the image loader.
				texture = await loadTextureFromSourceUrl(source)
			}
			texture.name = ref.name ?? entry.filename ?? cacheKey
			texture.colorSpace = THREE.LinearSRGBColorSpace
			texture.needsUpdate = true
			materialTextureCache.set(cacheKey, texture)
			return texture
		} catch (error) {
			console.warn('[ScenePreview] Failed to load texture', cacheKey, error)
			return null
		}
	})()

	pendingMaterialTextureRequests.set(cacheKey, pending)
	try {
		const texture = await pending
		if (!texture) {
			materialTextureCache.delete(cacheKey)
		}
		return texture
	} finally {
		pendingMaterialTextureRequests.delete(cacheKey)
	}
}

const materialOverrideOptions: MaterialTextureAssignmentOptions = {
	resolveTexture: resolveMaterialTexture,
	hideTransparentMaterials: true,
	warn: (message) => {
		if (message) {
			console.warn('[ScenePreview] %s', message)
		}
	},
}

function disposeMaterialTextureCache() {
	materialTextureCache.forEach((texture) => texture.dispose?.())
	materialTextureCache.clear()
	pendingMaterialTextureRequests.clear()
}

function disposeObjectResources(object: THREE.Object3D) {
	const skipDispose = (object.userData as Record<string, unknown> | undefined)?.__harmonySkipDispose === true
	if (skipDispose) {
		return
	}

	if (!(object instanceof THREE.Mesh)) {
		return
	}
	// Instanced meshes (especially those backed by shared asset cache geometry/materials)
	// must not dispose shared resources here, otherwise later scene rebuilds will render nothing.
	if (object instanceof THREE.InstancedMesh) {
		return
	}
	object.geometry?.dispose?.()
	const materials = Array.isArray(object.material) ? object.material : [object.material]
	materials.forEach((material) => {
		if (!material) {
			return
		}
		disposeMaterialTextures(material)
		material.dispose?.()
	})
}

function removeNodeSubtree(nodeId: string) {
	const target = nodeObjectMap.get(nodeId)
	if (!target) {
		return
	}
	const ancestors: THREE.Object3D[] = []
	target.traverse((child) => {
		const id = child.userData?.nodeId as string | undefined
		if (id) {
			steerBindingIndex.removeNode(id)
			releaseModelInstance(id)
			nodeObjectMap.delete(id)
			clearInstancedLodRuntimeEntryCacheForNode(id)
			removeRigidbodyInstance(id)
			previewComponentManager.removeNode(id)
			nodeAnimationRuntime.unregister(id)
		}
		ancestors.push(child)
	})
	target.parent?.remove(target)
	ancestors.forEach((object) => disposeObjectResources(object))
}

function registerSubtree(object: THREE.Object3D, pending?: Map<string, THREE.Object3D>) {
	object.traverse((child) => {
		if (child instanceof THREE.InstancedMesh) {
			child.layers.enable(LAYER_BEHAVIOR_INTERACTIVE)
			;(child as THREE.Object3D & { frustumCulled?: boolean }).frustumCulled = true
			addInstancedBoundsMesh(child)
		}

		const nodeId = child.userData?.nodeId as string | undefined
		if (nodeId) {
			const existing = nodeObjectMap.get(nodeId)
			const isPlaceholder = child.userData?.lazyAsset?.placeholder === true
			const existingIsPreferred = existing && existing !== child && isPlaceholder && existing.userData?.lazyAsset?.placeholder !== true
			if (existingIsPreferred) {
				return
			}
			nodeObjectMap.set(nodeId, child)
			pending?.delete(nodeId)
			attachRuntimeForNode(nodeId, child)
			syncInteractionLayersForNode(nodeId, child)
			const nodeState = resolveNodeById(nodeId)
			syncSteerBindingIndexForNode(nodeState)
			const instancedAssetId = child.userData?.instancedAssetId as string | undefined
			if (instancedAssetId) {
				ensureInstancedMeshesRegistered(instancedAssetId)
				syncInstancedTransform(child)
			}
			if (!nodeState) {
				console.warn(
					'[ScenePreview] Runtime object has nodeId missing from preview node state; runtime bindings may be incomplete',
					nodeId,
				)
			}
			const wallState = nodeState?.components?.[WALL_COMPONENT_TYPE] as SceneNodeComponentState<unknown> | undefined
			const wallProps = wallState?.props as { isAirWall?: unknown } | undefined
			const isAirWall = Boolean(wallState?.enabled !== false && wallProps?.isAirWall === true)
			const initialVisibility = resolveGuideboardInitialVisibility(nodeState)
			let nextVisible = child.visible
			if (initialVisibility !== null) {
				nextVisible = initialVisibility
			}

			// Ensure air walls remain invisible even in preview.
			// Collision is handled by physics bodies and is unaffected by render visibility.
			if (isAirWall) {
				nextVisible = false
			}

			if (nextVisible !== child.visible) {
				child.visible = nextVisible
				updateBehaviorVisibility(nodeId, nextVisible)
			}

			if (nodeState) {
				applyNodeMaterialOverrides(child, nodeState)
			}
			if (instancedAssetId) {
				syncInstancedTransform(child)
			}
			if (resolveDefaultControlledCharacterNodeId() === nodeId) {
				const protagonistCameraActive = !vehicleDriveState.active && cameraViewState.mode === 'level'
				syncProtagonistCameraPose({
					object: child,
					applyToCamera: protagonistCameraActive,
				})
			}
		}
	})
}

function syncInstancedTransform(object: THREE.Object3D | null, skipMatrixWorldUpdate = false) {
	if (!object) {
		return
	}
	if (!skipMatrixWorldUpdate) {
		object.updateMatrixWorld(true)
	}
	object.userData.__harmonyInstancedTransformRevision = getInstancedTransformRevision(object) + 1
	const targets: THREE.Object3D[] = []
	object.traverse((child) => {
		if (child.userData?.instancedAssetId) {
			targets.push(child)
		}
	})
	if (!targets.length) {
		return
	}
	targets.forEach((target) => {
		if (hasWallInstancedBindings(target)) {
			const nodeId = typeof target.userData?.nodeId === 'string' ? target.userData.nodeId : ''
			if (nodeId) {
				removeVehicleInstance(nodeId)
			}
			syncWallInstancedBindingsForObject(target)
			return
		}
		const nodeId = target.userData?.nodeId as string | undefined
		if (!nodeId) {
			return
		}
		const assetIdRaw = target.userData?.instancedAssetId as string | undefined
		const assetId = typeof assetIdRaw === 'string' ? assetIdRaw.trim() : ''
		if (!assetId) {
			return
		}
		const renderKind = target.userData?.instancedRenderKind === 'billboard' ? 'billboard' : 'model'
		const node = resolveNodeById(nodeId)
		if (!node) {
			return
		}
		const rawLayout = (node as unknown as { instanceLayout?: unknown }).instanceLayout
		const layout = rawLayout ? clampSceneNodeInstanceLayout(rawLayout) : { mode: 'single' as const, templateAssetId: null }
		const resolvedAssetId = resolveInstanceLayoutTemplateAssetId(layout, node.sourceAssetId ?? null)
			if (resolvedAssetId && resolvedAssetId !== assetId) {
				// Asset changed; normally allow the document sync pipeline to rebuild this proxy.
				// Exception: LOD switches intentionally swap instancedAssetId at runtime; still need to apply matrices.
				const lodComponent = resolveLodComponent(node)
				if (!lodComponent) {
					return
				}
				const props = clampLodComponentProps(lodComponent.props)
				const isKnownLodAsset = props.levels.some((level) => {
					const levelTarget = resolveLodRenderTarget(level)
					const levelAssetId = typeof levelTarget.assetId === 'string' ? levelTarget.assetId.trim() : ''
					return Boolean(levelAssetId) && levelAssetId === assetId
				})
				if (!isKnownLodAsset) {
					return
				}
			}
		const modelGroup = renderKind === 'model' ? getCachedModelObject(assetId) : null
		if (renderKind === 'model' && !modelGroup) {
			return
		}

		const desiredCount = getInstanceLayoutCount(layout)
		const existingBindings = renderKind === 'billboard' ? getBillboardInstanceBindingsForNode(nodeId) : getModelInstanceBindingsForNode(nodeId)
		if (existingBindings.length !== desiredCount) {
			releaseBillboardInstance(nodeId)
			releaseModelInstance(nodeId)
			const baseBinding = renderKind === 'billboard'
				? allocateBillboardInstance(assetId, nodeId)
				: allocateModelInstance(assetId, nodeId)
			if (!baseBinding) {
				return
			}
			for (let i = 1; i < desiredCount; i += 1) {
				const bindingId = getInstanceLayoutBindingId(nodeId, i)
				const binding = renderKind === 'billboard'
					? allocateBillboardInstanceBinding(assetId, bindingId, nodeId)
					: allocateModelInstanceBinding(assetId, bindingId, nodeId)
				if (!binding) {
					releaseBillboardInstance(nodeId)
					releaseModelInstance(nodeId)
					return
				}
			}
			clearInstancedMatrixCacheForNode(nodeId)
		}

		removeVehicleInstance(nodeId)
		const isCulled = target.userData?.__harmonyCulled === true
		const isVisible = isRuntimeObjectEffectivelyVisible(target) && !isCulled
		if (isVisible) {
			instancedMatrixHelper.copy(target.matrixWorld)
			if (renderKind === 'model' && target.userData?.__harmonyLodFaceCamera === true) {
				applyModelFaceCameraMatrix(
					instancedMatrixHelper,
					(target.userData?.__harmonyLodForwardAxis as LodFaceCameraForwardAxis | undefined)
						?? LOD_FACE_CAMERA_FORWARD_AXIS_X,
				)
			}
		} else {
			target.matrixWorld.decompose(instancedPositionHelper, instancedQuaternionHelper, instancedScaleHelper)
			instancedScaleHelper.setScalar(0)
			instancedMatrixHelper.compose(instancedPositionHelper, instancedQuaternionHelper, instancedScaleHelper)
		}

		const billboardBounds = buildBillboardLayoutBoundingBox({
			kind: 'billboard',
			assetId,
			sourceModelAssetId: typeof target.userData?.__harmonyBillboardSourceAssetId === 'string' ? target.userData.__harmonyBillboardSourceAssetId : null,
			faceCamera: target.userData?.__harmonyLodFaceCamera === true,
			forwardAxis: (target.userData?.__harmonyLodForwardAxis as LodFaceCameraForwardAxis | undefined)
				?? LOD_FACE_CAMERA_FORWARD_AXIS_Z,
			key: null,
		})
		const layoutBounds = renderKind === 'billboard'
			? (computeInstanceLayoutLocalBoundingBox(layout, billboardBounds) ?? billboardBounds)
			: (computeInstanceLayoutLocalBoundingBox(layout, modelGroup!.boundingBox) ?? modelGroup!.boundingBox)
		target.userData.instancedBounds = serializeBoundingBox(layoutBounds)
		const sphere = new THREE.Sphere()
		layoutBounds.getBoundingSphere(sphere)
		target.userData.__harmonyInstancedRadius = sphere.radius

		const cache = {
			signature: (target.userData.__harmonyInstanceLayoutSignature as string | null | undefined) ?? null,
			locals: (target.userData.__harmonyInstanceLayoutLocals as THREE.Matrix4[] | undefined) ?? [],
		}

		const result = forEachInstanceWorldMatrix({
			nodeId,
			baseMatrixWorld: instancedMatrixHelper,
			layout,
			templateBoundingBox: renderKind === 'billboard' ? billboardBounds : modelGroup!.boundingBox,
			cache,
			onMatrix: (bindingId, worldMatrix) => {
				const binding = renderKind === 'billboard' ? null : getModelInstanceBindingById(bindingId)
				const bindingKey = binding ? buildModelInstanceBindingKey(binding) : `${bindingId}:billboard`
				const cached = instancedMatrixCache.get(bindingId)
				if (cached && cached.bindingKey === bindingKey && matrixElementsEqual(cached.elements, worldMatrix.elements)) {
					return
				}
				const nextEntry = cached ?? { bindingKey, elements: new Float32Array(16) }
				nextEntry.bindingKey = bindingKey
				copyMatrixElements(nextEntry.elements, worldMatrix.elements)
				instancedMatrixCache.set(bindingId, nextEntry)
				if (isInstancingDebugVisible.value) {
					(binding?.slots ?? []).forEach((slot) => {
						instancedMatrixUploadMeshes.add(slot.mesh)
					})
				}
				(binding?.slots ?? []).forEach((slot) => {
					addInstancedBoundsMesh(slot.mesh)
				})
				if (bindingId === nodeId) {
					if (renderKind === 'billboard') {
						updateBillboardInstanceMatrix(nodeId, worldMatrix)
					} else {
						updateModelInstanceMatrix(nodeId, worldMatrix)
					}
				} else {
					if (renderKind === 'billboard') {
						updateBillboardInstanceBindingMatrix(bindingId, worldMatrix)
					} else {
						updateModelInstanceBindingMatrix(bindingId, worldMatrix)
					}
				}
			},
		})

		target.userData.__harmonyInstanceLayoutSignature = result.signature
		target.userData.__harmonyInstanceLayoutLocals = result.locals
	})
}


function resetPhysicsWorld(): void {
	void disposeScenePreviewPhysicsBridgeScene()
	clearLegacyPhysicsWorld()
}

function resolveScenePreviewPhysicsBridgePreference(
	settings: Pick<EnvironmentSettings, 'physicsEngine'> | null | undefined,
): PhysicsBackendPreference | undefined {
	const preference = settings?.physicsEngine
	return preference === 'ammo' || preference === 'cannon'
		? preference
		: undefined
}

function resolveScenePreviewPhysicsCollisionDebugEngine(
	preference: PhysicsBackendPreference | undefined,
): 'ammo' | 'cannon' {
	return preference === 'ammo' ? 'ammo' : 'cannon'
}

function handleScenePreviewCannonWorldReady(world: unknown | null): void {
	physicsCollisionDebugRuntime.setCannonWorld(world)
}

function resolveScenePreviewCompiledGroundTileLoader(): ((record: { path: string }) => Promise<ArrayBuffer | null>) | undefined {
	const compiledGroundPackage = resolveScenePreviewCompiledGroundPackage()
	if (!compiledGroundPackage) {
		return undefined
	}
	return loadScenePreviewCompiledGroundTileData
}

async function loadScenePreviewCompiledGroundTileData(record: { path: string }): Promise<ArrayBuffer | null> {
	const compiledGroundPackage = resolveScenePreviewCompiledGroundPackage()
	return compiledGroundPackage?.files.get(record.path) ?? null
}

function resolveScenePreviewCompiledGroundRuntime(): {
	groundObject: THREE.Object3D
	groundDefinition: GroundDynamicMesh
} | null {
	if (!currentDocument) {
		return null
	}
	const groundNode = cachedGroundNode ?? resolveSharedDocumentGroundNode(currentDocument)
	const groundDefinition = cachedGroundDynamicMesh ?? groundNode?.dynamicMesh
	if (!groundNode || !isGroundDynamicMesh(groundDefinition)) {
		return null
	}
	const groundObject = cachedGroundNodeId ? (nodeObjectMap.get(cachedGroundNodeId) ?? null) : null
	if (!groundObject) {
		return null
	}
	return {
		groundObject,
		groundDefinition,
	}
}

function syncScenePreviewCompiledGroundRenderTiles(activeCamera: THREE.PerspectiveCamera): void {
	const runtime = resolveScenePreviewCompiledGroundRuntime()
	if (!runtime) {
		return
	}
	if (runtime.groundDefinition.renderGroundTerrain === false) {
		setInfiniteGroundHiddenChunkKeys(runtime.groundObject, [])
		clearCompiledGroundRenderTiles(runtime.groundObject)
		lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion = -1
		return
	}
	const compiledGroundPackage = resolveScenePreviewCompiledGroundPackage()
	if (!compiledGroundPackage) {
		setInfiniteGroundHiddenChunkKeys(runtime.groundObject, [])
		clearCompiledGroundRenderTiles(runtime.groundObject)
		lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion = -1
		return
	}

	const { manifest, buildKey } = compiledGroundPackage
	const revision = Number.isFinite(manifest.revision)
		? Math.max(0, Math.trunc(manifest.revision))
		: computeCompiledGroundManifestRevision(manifest)
	const workState = getCompiledGroundRenderWorkState(runtime.groundObject)
	syncCompiledGroundRenderTiles({
		groundObject: runtime.groundObject,
		groundDefinition: runtime.groundDefinition,
		camera: activeCamera,
		sourceId: buildKey,
		revision,
		manifest,
		loadTileData: loadScenePreviewCompiledGroundTileData,
		streamingMode: 'runtime-camera',
		groundSplatRuntimeProfile: {
			maxLayers: 4,
			enableLayerNormalMap: true,
		},
	})
	const nextWorkState = getCompiledGroundRenderWorkState(runtime.groundObject)
	if (!nextWorkState || nextWorkState.loadedChunkKeysVersion !== lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion) {
		setInfiniteGroundHiddenChunkKeys(
			runtime.groundObject,
			collectLoadedCompiledGroundChunkKeys(runtime.groundObject, manifest),
		)
		lastScenePreviewCompiledGroundRenderLoadedChunkKeysVersion = nextWorkState?.loadedChunkKeysVersion ?? -1
	} else if (workState?.pendingLoads !== nextWorkState.pendingLoads) {
		setInfiniteGroundHiddenChunkKeys(
			runtime.groundObject,
			collectLoadedCompiledGroundChunkKeys(runtime.groundObject, manifest),
		)
	}
}

function nextPreviewGroundCollisionRuntimeId(): number {
	previewGroundCollisionNextRuntimeId += 1
	return previewGroundCollisionNextRuntimeId
}

function enqueuePreviewGroundCollisionBridgeMutation(task: () => Promise<void>): void {
	const taskEpoch = previewGroundCollisionBridgeMutationEpoch
	previewGroundCollisionBridgeMutationChain = previewGroundCollisionBridgeMutationChain
		.then(async () => {
			if (taskEpoch !== previewGroundCollisionBridgeMutationEpoch) {
				return
			}
			await task()
		})
		.catch((error) => {
			console.warn('[ScenePreview] Ground collision bridge mutation failed', error)
		})
}

function resolveScenePreviewGroundCollisionRuntimeDeps(): NonNullable<
	Parameters<typeof syncGroundCollisionRuntimeHost>[0]['runtimeDeps']
> | null {
	return createGroundCollisionRuntimeBridgeDeps({
		enabled: physicsEnvironmentEnabled.value,
		sceneLoaded: physicsBridgeSceneLoaded && !physicsBridgeSceneReloading,
		getPhysicsBridge: () => physicsBridge,
		runtimeBodyIds: previewGroundCollisionRuntimeBodyIds,
		nextRuntimeId: nextPreviewGroundCollisionRuntimeId,
		enqueueMutation: enqueuePreviewGroundCollisionBridgeMutation,
		loggerTag: 'ScenePreviewGroundCollision',
	})
}

function resolveScenePreviewMeshCollisionRuntimeDeps(): MeshCollisionRuntimeDeps | null {
	const bridgeDeps = createGroundCollisionRuntimeBridgeDeps({
		enabled: physicsEnvironmentEnabled.value,
		sceneLoaded: physicsBridgeSceneLoaded && !physicsBridgeSceneReloading,
		getPhysicsBridge: () => physicsBridge,
		runtimeBodyIds: previewGroundCollisionRuntimeBodyIds,
		nextRuntimeId: nextPreviewGroundCollisionRuntimeId,
		enqueueMutation: enqueuePreviewGroundCollisionBridgeMutation,
		loggerTag: 'ScenePreviewMeshCollision',
	})
	if (!bridgeDeps) {
		return null
	}
	return {
		getPhysicsWorld: () => bridgeDeps.getPhysicsWorld(),
		ensurePhysicsWorld: () => bridgeDeps.ensurePhysicsWorld(),
		createBody: (shapeDefinition, object, name) => bridgeDeps.createBody(null, null, shapeDefinition, object, name),
	}
}

const scenePreviewMeshCollisionSourceObjects = new Set<THREE.Object3D>()
const scenePreviewLandscapeCollisionRevisions = new Map<string, number>()
let lastScenePreviewLandscapeCollisionRevisionCheckAt = Number.NEGATIVE_INFINITY
let scenePreviewMeshCollisionWorkPending = false
type ScenePreviewMeshCollisionSyncResult = {
	workPending: boolean
	coverageReady: boolean
}

function releaseScenePreviewMeshCollisionRuntime(): void {
	clearAllMeshCollisionRuntimeHosts()
	scenePreviewMeshCollisionSourceObjects.clear()
	scenePreviewLandscapeCollisionRevisions.clear()
	lastScenePreviewLandscapeCollisionRevisionCheckAt = Number.NEGATIVE_INFINITY
	scenePreviewMeshCollisionWorkPending = false
	groundPatchCollisionReferencePositions.length = 0
	scenePreviewGroundPatchCoverageComplete = false
	resetMeshCollisionDebug()
}

function hasScenePreviewLandscapeCollisionRevisionChanged(): boolean {
	const now = performance.now()
	if (now - lastScenePreviewLandscapeCollisionRevisionCheckAt < 250) {
		return false
	}
	lastScenePreviewLandscapeCollisionRevisionCheckAt = now
	let changed = false
	const activeNodeIds = new Set<string>()
	const activeSourceNodeIds = new Set(collectGroundCollisionSourceNodeIds(currentDocument?.nodes))
	nodeObjectMap.forEach((_root, nodeId) => {
		const stats = getProceduralLandscapeStats(nodeId)
		if (!stats) {
			return
		}
		activeNodeIds.add(nodeId)
		const revision = stats.roadBoundaryCollisionRevision
		const previous = scenePreviewLandscapeCollisionRevisions.get(nodeId)
		if (previous === undefined ? activeSourceNodeIds.has(nodeId) : previous !== revision) {
			changed = true
		}
		scenePreviewLandscapeCollisionRevisions.set(nodeId, revision)
	})
	Array.from(scenePreviewLandscapeCollisionRevisions.keys()).forEach((nodeId) => {
		if (activeNodeIds.has(nodeId)) {
			return
		}
		scenePreviewLandscapeCollisionRevisions.delete(nodeId)
		changed = true
	})
	return changed
}

/**
 * Drives mesh generated collisions for explicit Ground Collision Sources and implicit
 * DEM road-boundary sources, using the Ground Anchor positions of the current frame.
 */
function syncScenePreviewMeshCollisionRuntime(
	document: SceneJsonExportDocument | null,
	referenceWorldPositions: readonly THREE.Vector3[] | null | undefined,
	options: { patchAllReferences?: boolean } = { patchAllReferences: true },
): ScenePreviewMeshCollisionSyncResult {
	const sourceNodeIds = collectGroundCollisionSourceNodeIds(document?.nodes)
	const references = Array.isArray(referenceWorldPositions) ? referenceWorldPositions : []
	if (sourceNodeIds.length === 0 || references.length === 0) {
		releaseScenePreviewMeshCollisionRuntime()
		return { workPending: false, coverageReady: false }
	}
	const runtimeDeps = resolveScenePreviewMeshCollisionRuntimeDeps()
	if (!runtimeDeps) {
		releaseScenePreviewMeshCollisionRuntime()
		return { workPending: false, coverageReady: false }
	}
	const activeObjects = new Set<THREE.Object3D>()
	if (options.patchAllReferences === true) {
		syncGroundCollisionReferencePositions(references, groundPatchCollisionReferencePositions)
	} else {
		resolveCurrentGroundPatchReferenceWorld(groundPatchCollisionReferencePositions, document)
	}
	const groundPatchedReferenceIndexes = new Set<number>()
	let workPending = false
	let processedSourceCount = 0
	let allDemCoverageReady = true
	let bestSnapshot: ReturnType<typeof syncMeshCollisionRuntimeHost> | null = null
	resetMeshCollisionDebug()
	sourceNodeIds.forEach((nodeId) => {
		const object = nodeObjectMap.get(nodeId) ?? null
		if (!object) {
			return
		}
		activeObjects.add(object)
		processedSourceCount += 1
		const snapshot = syncMeshCollisionRuntimeHost({
			enabled: true,
			sourceId: nodeId,
			sourceObject: object,
			referenceWorldPositions: references,
			groundPatchReferenceWorldPositions: groundPatchCollisionReferencePositions,
			runtimeDeps,
			loggerTag: 'ScenePreviewMeshCollision',
		})
		snapshot.referenceGroundCoverage.forEach((entry) => {
			if (entry.groundPatched) {
				groundPatchedReferenceIndexes.add(entry.referenceIndex)
			}
		})
		meshCollisionDebug.sourceCount += 1
		meshCollisionDebug.chunkCount += snapshot.chunkCount
		meshCollisionDebug.indexing = meshCollisionDebug.indexing || snapshot.indexing
		meshCollisionDebug.pendingChunkCount += snapshot.pendingChunkCount
		meshCollisionDebug.groundSourceCount += snapshot.groundSourceCount
		meshCollisionDebug.groundChunkCount += snapshot.groundChunkCount
		meshCollisionDebug.roadBoundaryChunkTotal += snapshot.roadBoundaryChunkTotal
		meshCollisionDebug.roadBoundaryChunkCount += snapshot.roadBoundaryChunkCount
		meshCollisionDebug.pendingRoadBoundaryChunkCount += snapshot.pendingRoadBoundaryChunkCount
		meshCollisionDebug.groundPatchCount += snapshot.groundPatchCount
		meshCollisionDebug.uncoveredReferenceCount += snapshot.uncoveredReferenceCount
		if (!bestSnapshot || snapshot.groundSourceCount > bestSnapshot.groundSourceCount) {
			bestSnapshot = snapshot
		}
		if (snapshot.indexing || snapshot.pendingChunkCount > 0) {
			workPending = true
		}
		if (snapshot.groundSourceCount > 0) {
			allDemCoverageReady = allDemCoverageReady && isGroundCollisionCoverageReady(
				snapshot,
				groundPatchCollisionReferencePositions.length || references.length,
			)
		}
	})
	const resolvedBestSnapshot = bestSnapshot as ReturnType<typeof syncMeshCollisionRuntimeHost> | null
	const coverage = resolvedBestSnapshot?.referenceGroundCoverage[0] ?? null
	if (coverage) {
		meshCollisionDebug.referenceCount = resolvedBestSnapshot?.referenceGroundCoverage.length ?? 0
		meshCollisionDebug.referenceX = coverage.referenceWorldPosition[0]
		meshCollisionDebug.referenceY = coverage.referenceWorldPosition[1]
		meshCollisionDebug.referenceZ = coverage.referenceWorldPosition[2]
		meshCollisionDebug.chunkKey = coverage.chunkKey ?? ''
		meshCollisionDebug.distanceMeters = coverage.distanceMeters ?? 0
		meshCollisionDebug.covered = coverage.covered
	}
	Array.from(scenePreviewMeshCollisionSourceObjects).forEach((object) => {
		if (activeObjects.has(object)) {
			return
		}
		clearMeshCollisionRuntimeHost(object)
		scenePreviewMeshCollisionSourceObjects.delete(object)
	})
	activeObjects.forEach((object) => {
		scenePreviewMeshCollisionSourceObjects.add(object)
	})
	scenePreviewMeshCollisionWorkPending = workPending
	scenePreviewGroundPatchCoverageComplete = groundPatchCollisionReferencePositions.length > 0
		&& groundPatchedReferenceIndexes.size >= groundPatchCollisionReferencePositions.length
	meshCollisionDebug.groundPatchCoverageComplete = scenePreviewGroundPatchCoverageComplete
	const hasDemCollisionSource = collectDemGroundCollisionSourceNodeIds(document?.nodes).length > 0
	return {
		workPending,
		coverageReady: !hasDemCollisionSource
			|| (processedSourceCount === sourceNodeIds.length && allDemCoverageReady),
	}
}

async function flushScenePreviewGroundCollisionBridgeMutations(): Promise<void> {
	await previewGroundCollisionBridgeMutationChain.catch(() => {
		// Failures are already reported by the enqueue helper.
	})
}

/**
 * Runs the budgeted mesh collision streamer to completion for the current Ground Anchor
 * positions. Physics stepping is suspended while this runs, so dynamic bodies start their
 * first step with the collision chunks covering the anchors already registered.
 */
async function bootstrapScenePreviewMeshCollisionRuntime(
	document: SceneJsonExportDocument | null,
	referenceWorldPositions: readonly THREE.Vector3[] | null | undefined,
	shouldAbort: () => boolean,
): Promise<boolean> {
	const stallTimeoutMs = DEM_GROUND_COLLISION_READY_TIMEOUT_MS
	let lastActivityAt = Date.now()
	let lastProgressSignature = ''
	let result: ScenePreviewMeshCollisionSyncResult = {
		workPending: false,
		coverageReady: false,
	}
	while (!shouldAbort()) {
		result = syncScenePreviewMeshCollisionRuntime(document, referenceWorldPositions, {
			patchAllReferences: true,
		})
		const progressSignature = [
			meshCollisionDebug.sourceCount,
			meshCollisionDebug.chunkCount,
			meshCollisionDebug.groundSourceCount,
			meshCollisionDebug.groundPatchCount,
			meshCollisionDebug.uncoveredReferenceCount,
			result.workPending ? 1 : 0,
			result.coverageReady ? 1 : 0,
		].join(':')
		if (progressSignature !== lastProgressSignature) {
			lastProgressSignature = progressSignature
			lastActivityAt = Date.now()
		}
		if (!result.workPending && result.coverageReady) {
			break
		}
		if (Date.now() - lastActivityAt >= stallTimeoutMs) {
			break
		}
		// Yield so scene loading UI keeps painting while the streamer drains its budget.
		await new Promise<void>((resolve) => {
			window.setTimeout(resolve, 0)
		})
	}
	await flushScenePreviewGroundCollisionBridgeMutations()
	if (shouldAbort()) {
		return false
	}
	if (result.workPending || !result.coverageReady) {
		appendWarningMessage(
			`地形碰撞初始化停滞（${Math.round(stallTimeoutMs / 1000)}s 无进展），动态角色保持初始姿态。`,
		)
		return false
	}
	return true
}

async function ensureGroundCollisionCoverageForNodes(
	nodeIds: readonly (string | null | undefined)[],
): Promise<boolean> {
	const document = currentDocument
	if (!document || !physicsBridgeSceneLoaded || !physicsEnvironmentEnabled.value) {
		return false
	}
	const normalizedNodeIds = nodeIds
		.map((nodeId) => normalizeNodeId(nodeId))
		.filter((nodeId): nodeId is string => Boolean(nodeId))
	if (!normalizedNodeIds.length) {
		return false
	}
	normalizedNodeIds.forEach((nodeId) => {
		forcedGroundCollisionReferenceNodeIds.add(nodeId)
	})
	const references: THREE.Vector3[] = []
	try {
		if (!resolveGroundCollisionReferenceWorld(references)) {
			return false
		}
		syncGroundCollisionReferencePositions(references, groundCollisionReferencePositions)
		groundCollisionReferenceInitialized = false

		const collisionBootstrapLease = physicsBridgeCollisionBootstrapGate.begin()
		try {
			const groundNode = resolveSharedDocumentGroundNode(document)
			const groundObject = groundNode ? nodeObjectMap.get(groundNode.id) ?? null : null
			clearGroundCollisionRuntimeHost(groundObject)
			const collisionReady = await bootstrapScenePreviewMeshCollisionRuntime(
				document,
				references,
				() => currentDocument !== document,
			)
			if (!collisionReady) {
				return false
			}
			syncScenePreviewGroundCollisionRuntimeHost(document, references)
			await flushScenePreviewGroundCollisionBridgeMutations()
			const bridge = physicsBridge
			if (bridge) {
				await Promise.all(normalizedNodeIds.map(async (nodeId) => {
					const bridgeNodeId = resolveMoveToSubjectBridgeNodeId(nodeId) ?? nodeId
					const bodyId = physicsBridgeBodyIdByNodeId.get(bridgeNodeId)
					const object = nodeObjectMap.get(nodeId) ?? null
					if (typeof bodyId !== 'number' || !object) {
						return
					}
					object.updateMatrixWorld(true)
					const worldPosition = object.getWorldPosition(new THREE.Vector3())
					const worldQuaternion = object.getWorldQuaternion(new THREE.Quaternion()).normalize()
					await bridge.setBodyTransform({
						bodyId,
						transform: {
							position: [worldPosition.x, worldPosition.y, worldPosition.z],
							rotation: [
								worldQuaternion.x,
								worldQuaternion.y,
								worldQuaternion.z,
								worldQuaternion.w,
							],
						},
						resetVelocity: true,
					})
					await bridge.setBodyVelocity({
						bodyId,
						linearVelocity: [0, 0, 0],
						angularVelocity: [0, 0, 0],
						wakeUp: true,
					})
				}))
			}
		} finally {
			physicsBridgeCollisionBootstrapGate.finish(collisionBootstrapLease)
		}
		return true
	} finally {
		normalizedNodeIds.forEach((nodeId) => {
			forcedGroundCollisionReferenceNodeIds.delete(nodeId)
		})
	}
}

async function syncScenePreviewGroundChunkManifest(document: SceneJsonExportDocument | null): Promise<void> {
	void document
}

function appendGroundCollisionReferencePosition(
	targetPositions: THREE.Vector3[],
	position: THREE.Vector3,
): void {
	if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) {
		return
	}
	const alreadyCovered = targetPositions.some((candidate) => (
		(candidate.x - position.x) ** 2 + (candidate.z - position.z) ** 2 <= 0.25
	))
	if (!alreadyCovered) {
		targetPositions.push(position.clone())
	}
}

function appendGroundCollisionReferencePositionForNode(
	targetPositions: THREE.Vector3[],
	nodeId: string | null | undefined,
): void {
	const normalizedNodeId = normalizeNodeId(nodeId)
	if (!normalizedNodeId) {
		return
	}
	const object = nodeObjectMap.get(normalizedNodeId) ?? null
	if (!object) {
		return
	}
	object.updateMatrixWorld(true)
	appendGroundCollisionReferencePosition(
		targetPositions,
		object.getWorldPosition(new THREE.Vector3()),
	)
}

function resolveCurrentGroundCollisionVehicleNodeId(
	document: SceneJsonExportDocument | null | undefined,
): string | null {
	const vehicleNodeIds = new Set(collectVehicleNodes(document?.nodes).map((node) => node.id))
	vehicleInstances.forEach((_instance, nodeId) => {
		vehicleNodeIds.add(nodeId)
	})
	return resolveGroundCollisionVehicleOwnerNodeId({
		activeVehicleNodeId: vehicleDriveState.active ? vehicleDriveState.nodeId : null,
		autoTourNodeIds: activeAutoTourNodeIds,
		pendingDefaultVehicleNodeId: pendingDefaultSteerDriveEvent.value?.nodeId,
		vehicleNodeIds,
	})
}

function resolveCurrentGroundPatchReferenceWorld(
	targetPositions: THREE.Vector3[],
	document: SceneJsonExportDocument | null | undefined,
): boolean {
	targetPositions.length = 0
	const vehicleNodeId = resolveCurrentGroundCollisionVehicleNodeId(document)
	if (!vehicleNodeId) {
		return false
	}
	appendGroundCollisionReferencePositionForNode(targetPositions, vehicleNodeId)
	return targetPositions.length > 0
}

function resolveGroundCollisionReferenceWorld(targetPositions: THREE.Vector3[]): boolean {
	targetPositions.length = 0
	const actorNodeIds = new Set<string>(forcedGroundCollisionReferenceNodeIds)
	if (vehicleDriveState.active) {
		if (vehicleDriveState.nodeId) {
			actorNodeIds.add(vehicleDriveState.nodeId)
		}
	} else if (activeAutoTourNodeIds.size > 0) {
		activeAutoTourNodeIds.forEach((nodeId) => {
			actorNodeIds.add(nodeId)
		})
	} else if (activeCharacterAutoTourNodeIds.size > 0) {
		activeCharacterAutoTourNodeIds.forEach((nodeId) => {
			actorNodeIds.add(nodeId)
		})
	} else {
		const characterNodeId = characterPlayerControlNodeIdOverride.value
			?? resolveDefaultControlledCharacterNodeId()
		if (characterNodeId) {
			actorNodeIds.add(characterNodeId)
		}
	}
	const currentVehicleNodeId = resolveCurrentGroundCollisionVehicleNodeId(currentDocument)
	if (currentVehicleNodeId) {
		actorNodeIds.add(currentVehicleNodeId)
	}
	actorNodeIds.forEach((nodeId) => {
		appendGroundCollisionReferencePositionForNode(targetPositions, nodeId)
	})
	const targets = collectGroundAnchorWorldTargets({
		document: currentDocument,
		resolveObjectByNodeId: (nodeId) => nodeObjectMap.get(nodeId) ?? null,
		runtimeRoots: rootGroup,
	})
	targets
		.filter((target) => !target.nodeId || vehicleMotionAuthority.shouldIncludeGroundAnchor(target.nodeId))
		.forEach((target) => appendGroundCollisionReferencePosition(targetPositions, target.position))
	return targetPositions.length > 0
}

function syncGroundCollisionReferencePositions(source: readonly THREE.Vector3[], target: THREE.Vector3[]): void {
	target.length = 0
	source.forEach((position) => {
		target.push(position.clone())
	})
}

function shouldUpdateGroundCollisionForFrame(delta: number, referenceWorldPositions: readonly THREE.Vector3[]): boolean {
	groundCollisionReferenceElapsed += Math.max(0, delta)
	if (!groundCollisionReferenceInitialized) {
		groundCollisionReferenceInitialized = true
		groundCollisionReferenceElapsed = 0
		syncGroundCollisionReferencePositions(referenceWorldPositions, lastGroundCollisionReferencePositions)
		return true
	}

	const moved = referenceWorldPositions.length !== lastGroundCollisionReferencePositions.length
		|| referenceWorldPositions.some((position, index) => {
			const previous = lastGroundCollisionReferencePositions[index]
			return !previous || position.distanceToSquared(previous) > CAMERA_DEPENDENT_POSITION_EPSILON_SQ
		})
	const due = isPlaying.value && groundCollisionReferenceElapsed >= CAMERA_DEPENDENT_UPDATE_INTERVAL_SECONDS
	if (!moved && !due) {
		return false
	}

	groundCollisionReferenceElapsed = 0
	syncGroundCollisionReferencePositions(referenceWorldPositions, lastGroundCollisionReferencePositions)
	return true
}

function syncScenePreviewGroundCollisionRuntimeHost(
	document: SceneJsonExportDocument | null,
	referenceWorldPositions: readonly THREE.Vector3[] | null,
): boolean {
	if (!document) {
		return false
	}
	const groundNode = resolveSharedDocumentGroundNode(document)
	const groundMesh = groundNode?.dynamicMesh as GroundRuntimeDynamicMesh | null | undefined
	if (!groundNode || !isGroundDynamicMesh(groundMesh)) {
		return false
	}
	const groundObject = nodeObjectMap.get(groundNode.id) ?? null
	if (!groundObject) {
		return false
	}
	if (scenePreviewGroundPatchCoverageComplete) {
		clearGroundCollisionRuntimeHost(groundObject)
		syncGroundCollisionRuntimeLoadedTileKeys(groundObject, groundMesh, {
			compiledKeys: [],
			infiniteKeys: [],
		})
		return false
	}
	if (groundMesh?.terrainCollisionEnabled === false) {
		clearGroundCollisionRuntimeHost(groundObject)
		return false
	}
	if (!referenceWorldPositions?.length || !physicsEnvironmentEnabled.value) {
		clearGroundCollisionRuntimeHost(groundObject)
		return false
	}

	const groundUserData = groundNode.userData && typeof groundNode.userData === 'object'
		? (groundNode.userData as Record<string, unknown>)
		: {}
	const compiledManifest = groundUserData.compiledGroundManifest as { revision?: unknown } | null | undefined
	const snapshot = syncGroundCollisionRuntimeHost({
		enabled: true,
		sourceId: groundNode.id,
		groundObject,
		groundMesh,
		referenceWorldPositions,
		compiledManifest: compiledManifest as any,
		loadCompiledTileData: resolveScenePreviewCompiledGroundTileLoader(),
		runtimeDeps: resolveScenePreviewGroundCollisionRuntimeDeps(),
	})
	return syncGroundCollisionRuntimeLoadedTileKeys(groundObject, groundMesh, {
		compiledKeys: snapshot.compiledTileKeys,
		infiniteKeys: snapshot.infiniteChunkKeys,
	})
}

async function ensureScenePreviewPhysicsBridgeReady(): Promise<PhysicsBridge> {
	if (physicsBridgeInitPromise) {
		return physicsBridgeInitPromise
	}
	if (!physicsBridge) {
		physicsBridge = createScenePreviewPhysicsBridge({
			engine: currentPhysicsBridgePreference.value,
			onCannonWorldReady: handleScenePreviewCannonWorldReady,
		})
	}
	physicsCollisionDebugRuntime.setEngine(
		physicsEnvironmentEnabled.value
			? resolveScenePreviewPhysicsCollisionDebugEngine(currentPhysicsBridgePreference.value)
			: null,
	)
	physicsBridgeInitPromise = physicsBridge.init({
		world: {
			gravity: [physicsGravity.x, physicsGravity.y, physicsGravity.z],
			fixedTimeStepMs: PHYSICS_FIXED_TIMESTEP * 1000,
			maxSubSteps: PHYSICS_MAX_SUB_STEPS,
		},
	}).then(() => physicsBridge!)
		.catch((error) => {
			physicsBridgeInitPromise = null
			console.warn(`[ScenePreview] Failed to initialize physics bridge ${currentPhysicsBridgePreference.value}`, error)
			throw error
		})
	return physicsBridgeInitPromise
}

function updateScenePreviewPhysicsBridgeIndex(document: SceneJsonExportDocument, asset: PhysicsSceneAsset): void {
	physicsBridgeBodyIdByNodeId.clear()
	physicsBridgeNodeIdByBodyId.clear()
	physicsBridgeVehicleIdByNodeId.clear()
	physicsBridgeCharacterIdByNodeId.clear()
	physicsBridgeCharacterInputSnapshotByNodeId.clear()
	physicsBridgeCharacterBodyNodeIdByControllerNodeId.clear()
	physicsBridgeCharacterControllerNodeIdByBodyNodeId.clear()
	nonPhysicsCharacterStates.clear()
	physicsCharacterWorldOrientationOverrides.clear()
	nonPhysicsCharacterFootIK.forEach((ik) => ik.dispose())
	nonPhysicsCharacterFootIK.clear()
	nonPhysicsCollisionWorld.clear()
	clearNonPhysicsCollisionProxies()
	nonPhysicsCollisionProxyDiagnosticKeys.clear()
	nonPhysicsCollisionTrace.reset()
	lastNonPhysicsCollisionTraceAppendAt = Number.NEGATIVE_INFINITY
	nonPhysicsLandscapeCollisionRevisions.clear()
	kinematicCharacterPhysicsCollisionSuppressedNodeIds.clear()
	lastNonPhysicsLandscapeCollisionCheckAt = Number.NEGATIVE_INFINITY
	lastNonPhysicsFootIKUpdateAt = Number.NEGATIVE_INFINITY
	physicsBridgeFrameBodiesByNodeId.clear()
	clearManualDrivePoseHandoff()
	physicsBridgeContactsByNodeId.clear()
	physicsBridgeCharacterMotorStateByCharacterId.clear()
	behaviorCollisionState.clear()
	physicsBridgeBodyTypeCounts.static = 0
	physicsBridgeBodyTypeCounts.dynamic = 0
	physicsBridgeBodyTypeCounts.kinematic = 0
	lastPhysicsBridgeStepMs = 0
	asset.bodies.forEach((body) => {
		if (body.type === 'dynamic') {
			physicsBridgeBodyTypeCounts.dynamic += 1
		} else if (body.type === 'kinematic') {
			physicsBridgeBodyTypeCounts.kinematic += 1
		} else {
			physicsBridgeBodyTypeCounts.static += 1
		}
		if (!body.userDataKey) {
			return
		}
		physicsBridgeBodyIdByNodeId.set(body.userDataKey, body.id)
		physicsBridgeNodeIdByBodyId.set(body.id, body.userDataKey)
	})
	asset.vehicles.forEach((vehicle) => {
		const nodeId = physicsBridgeNodeIdByBodyId.get(vehicle.bodyId)
		if (!nodeId) {
			return
		}
		physicsBridgeVehicleIdByNodeId.set(nodeId, vehicle.id)
	})
	asset.characters.forEach((character) => {
		const bodyNodeId = physicsBridgeNodeIdByBodyId.get(character.bodyId)
		if (!bodyNodeId) {
			return
		}
		physicsBridgeCharacterControllerNodeIdByBodyNodeId.set(bodyNodeId, bodyNodeId)
		physicsBridgeCharacterBodyNodeIdByControllerNodeId.set(bodyNodeId, bodyNodeId)
		physicsBridgeCharacterIdByNodeId.set(bodyNodeId, character.characterId)
	})
	const stack: SceneNode[] = Array.isArray(document.nodes) ? [...document.nodes] : []
	while (stack.length) {
		const node = stack.pop()
		if (!node) {
			continue
		}
		const component = resolveCharacterControllerComponent(node)
		if (component) {
			const bodyNodeId = node.id
			const characterId = physicsBridgeCharacterIdByNodeId.get(bodyNodeId)
			if (typeof characterId === 'number') {
				physicsBridgeCharacterIdByNodeId.set(node.id, characterId)
				physicsBridgeCharacterBodyNodeIdByControllerNodeId.set(node.id, bodyNodeId)
				physicsBridgeCharacterControllerNodeIdByBodyNodeId.set(bodyNodeId, node.id)
			}
		}
		if (Array.isArray(node.children) && node.children.length) {
			stack.push(...node.children)
		}
	}
	vehicleInstances.forEach((instance, nodeId) => {
		if (instance.source !== 'bridge') {
			return
		}
		instance.bridgeBodyId = physicsBridgeBodyIdByNodeId.get(nodeId) ?? null
		instance.vehicleId = physicsBridgeVehicleIdByNodeId.get(nodeId) ?? null
	})
}

async function initializeGroundedCharactersAtSpawn(
	document: SceneJsonExportDocument,
): Promise<number> {
	const bridge = physicsBridge
	if (!bridge) {
		return 0
	}
	const sampler = resolveGroundCollisionSurfaceSampler(
		document.nodes,
		(nodeId) => nodeObjectMap.get(nodeId) ?? null,
	)
	if (!sampler) {
		return 0
	}

	let correctedCount = 0
	for (const node of collectCharacterNodes(document.nodes)) {
		const controller = resolveCharacterControllerComponent(node)
		const object = nodeObjectMap.get(node.id) ?? null
		if (!controller || !object) {
			continue
		}
		if (shouldUseLocalCharacterController(node)) {
			continue
		}
		const props = clampCharacterControllerComponentProps(controller.props)
		object.updateMatrixWorld(true)
		const worldPosition = object.getWorldPosition(new THREE.Vector3())
		const surfaceY = sampler.sampleHeightAt(worldPosition.x, worldPosition.z)
		if (surfaceY == null) {
			continue
		}
		const correctedY = resolveGroundedCharacterBodyCenterY(
			surfaceY,
			worldPosition.y,
			props.colliderHeight,
		)
		if (Math.abs(correctedY - worldPosition.y) <= 1e-4) {
			continue
		}
		const bodyNodeId = physicsBridgeCharacterBodyNodeIdByControllerNodeId.get(node.id) ?? node.id
		const bodyId = physicsBridgeBodyIdByNodeId.get(bodyNodeId)
		if (typeof bodyId !== 'number') {
			continue
		}
		const worldQuaternion = object
			.getWorldQuaternion(new THREE.Quaternion())
			.normalize()
		const correctedPosition = worldPosition.clone()
		correctedPosition.y = correctedY
		physicsBridgeFrameBodiesByNodeId.set(bodyNodeId, {
			position: correctedPosition.clone(),
			quaternion: worldQuaternion.clone(),
			motionState: 0,
		})
		applyScenePreviewPhysicsBridgeTransformToObject(
			object,
			correctedPosition,
			worldQuaternion,
			null,
			object.parent?.matrixWorld ?? null,
		)
		await bridge.setBodyTransform({
			bodyId,
			transform: {
				position: [correctedPosition.x, correctedPosition.y, correctedPosition.z],
				rotation: [worldQuaternion.x, worldQuaternion.y, worldQuaternion.z, worldQuaternion.w],
			},
			resetVelocity: true,
		})
		await bridge.setBodyVelocity({
			bodyId,
			linearVelocity: [0, 0, 0],
			angularVelocity: [0, 0, 0],
			wakeUp: true,
		})
		correctedCount += 1
	}
	return correctedCount
}

async function loadScenePreviewPhysicsBridgeScene(
	document: SceneJsonExportDocument | null,
	onProgress?: SceneSubsystemProgressReporter,
): Promise<void> {
	if (!document) {
		await disposeScenePreviewPhysicsBridgeScene()
		return
	}
	await ensureScenePreviewPhysicsBridgeReady()
	await syncScenePreviewGroundChunkManifest(document)
	const groundNode = resolveSharedDocumentGroundNode(document)
	const groundMesh = groundNode?.dynamicMesh as GroundRuntimeDynamicMesh | null | undefined
	const groundObject = groundNode ? (nodeObjectMap.get(groundNode.id) ?? null) : null
	const hasDemGroundCollisionSources = collectDemGroundCollisionSourceNodeIds(document.nodes).length > 0
	const hasGroundCollisionSources = collectGroundCollisionSourceNodeIds(document.nodes).length > 0
	physicsBridgeSceneReloading = true
	const requestId = ++physicsBridgeSceneRequestId
	const collisionBootstrapLease = physicsBridgeCollisionBootstrapGate.begin()
	let collisionBootstrapReady = !hasGroundCollisionSources

	try {
		const asset = await buildPhysicsSceneAsset(document, {
			onProgress: (progress) => {
				onProgress?.(createSceneSubsystemProgress('syncingPhysics', progress))
			},
		})
		previewGroundCollisionRuntimeBodyIds.clear()
		releaseScenePreviewMeshCollisionRuntime()
		const activePhysicsBridge = physicsBridge
		if (!activePhysicsBridge) {
			return
		}
		physicsCollisionDebugRuntime.setSceneAsset(asset)
		await activePhysicsBridge.loadScene(asset)
		if (requestId !== physicsBridgeSceneRequestId) {
			return
		}
		physicsBridgeSceneLoaded = true
		updateScenePreviewPhysicsBridgeIndex(document, asset)
		physicsBridgeSceneReloading = false
		if (hasGroundCollisionSources && groundObject && isGroundDynamicMesh(groundMesh)) {
			previewGroundCollisionBridgeMutationEpoch += 1
			clearGroundCollisionRuntimeHost(groundObject)
		}
		if (hasDemGroundCollisionSources) {
			// DEM terrain meshes are built asynchronously after the scene graph is attached.
			// Keep the bridge's bootstrap gate closed until the source mesh can be indexed.
			const terrainReadiness = await waitForGroundCollisionSourceTerrainReady({
				nodes: document.nodes,
				resolveSourceObject: (nodeId) => nodeObjectMap.get(nodeId) ?? null,
				shouldAbort: () => requestId !== physicsBridgeSceneRequestId,
				onPending: (pendingNodeIds) => {
					const averageProgress = pendingNodeIds.length > 0
						? pendingNodeIds.reduce(
							(sum, nodeId) => sum + (getProceduralLandscapeStats(nodeId)?.progress ?? 0),
							0,
						) / pendingNodeIds.length
						: 1
					onProgress?.({
						phase: 'syncingPhysics',
						percent: 80 + Math.max(0, Math.min(1, averageProgress)) * 19,
						detail: '等待 DEM 地形碰撞…',
						currentIndex: 0,
						currentTotal: pendingNodeIds.length,
						currentLabel: pendingNodeIds.join(', '),
					})
				},
			})
			if (terrainReadiness.status === 'aborted') {
				return
			}
			if (terrainReadiness.status === 'timeout') {
				const details = terrainReadiness.pendingNodeIds
					.map((nodeId) => `${nodeId} (${terrainReadiness.statuses[nodeId] ?? 'missing'})`)
					.join(', ')
				appendWarningMessage(
					`DEM 地形构建停滞（${Math.round(DEM_GROUND_COLLISION_READY_TIMEOUT_MS / 1000)}s 无进展）：${details || 'unknown node'}。动态角色保持初始姿态。`,
				)
				return
			}
			if (terrainReadiness.skippedNodeIds.length > 0) {
				const details = terrainReadiness.skippedNodeIds
					.map((nodeId) => `${nodeId} (${terrainReadiness.statuses[nodeId] ?? 'error'})`)
					.join(', ')
				appendWarningMessage(
					`DEM 地形碰撞初始化失败：${details}。动态角色保持初始姿态。`,
				)
				return
			}
		}
		if (hasGroundCollisionSources) {
			if (!resolveGroundCollisionReferenceWorld(groundCollisionReferencePositions)) {
				appendWarningMessage('地面碰撞源缺少可用的 Ground Anchor，动态角色保持初始姿态。')
				return
			}
			groundCollisionReferenceInitialized = false
			collisionBootstrapReady = await bootstrapScenePreviewMeshCollisionRuntime(
				document,
				groundCollisionReferencePositions,
				() => requestId !== physicsBridgeSceneRequestId || currentDocument !== document,
			)
			if (!collisionBootstrapReady) {
				return
			}
			await initializeGroundedCharactersAtSpawn(document)
		}
		if (
			hasGroundCollisionSources
			&& currentDocument === document
			&& requestId === physicsBridgeSceneRequestId
		) {
			syncScenePreviewGroundCollisionRuntimeHost(document, groundCollisionReferencePositions)
			await flushScenePreviewGroundCollisionBridgeMutations()
		}
		const missingCharacterControllers: string[] = []
		const stack: SceneNode[] = Array.isArray(document.nodes) ? [...document.nodes] : []
		while (stack.length) {
			const node = stack.pop()
			if (!node) {
				continue
			}
			if (
				resolveCharacterControllerComponent(node)
				&& !shouldUseLocalCharacterController(node)
				&& !physicsBridgeCharacterIdByNodeId.has(node.id)
				&& node.userData?.[GUIDE_ROUTE_ACTOR_SOURCE_USER_DATA_KEY] !== 'debug-proxy'
			) {
				missingCharacterControllers.push(node.name?.trim() || node.id)
			}
			if (Array.isArray(node.children) && node.children.length) {
				stack.push(...node.children)
			}
		}
		if (missingCharacterControllers.length > 0) {
			appendWarningMessage(
				`Physics-driven CharacterController nodes need a compatible bridge body to move in preview: ${missingCharacterControllers.join(', ')}`,
			)
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Scene preview physics load failed'
		statusMessage.value = message
		warningMessages.value = [message]
		console.warn('[ScenePreview] Failed to load physics bridge scene', error)
	} finally {
		physicsBridgeSceneReloading = false
		if (collisionBootstrapReady || requestId !== physicsBridgeSceneRequestId) {
			physicsBridgeCollisionBootstrapGate.finish(collisionBootstrapLease)
		}
	}
}

function syncScenePreviewBridgeVehicleFromFrame(nodeId: string, state: PhysicsBridgeBodyFrameState): void {
	const instance = vehicleInstances.get(nodeId)
	if (!instance || instance.source !== 'bridge') {
		return
	}
	const chassisBody = instance.vehicle.chassisBody
	const bridgeVelocity = state.linearVelocity ?? null
	const lastPosition = instance.lastBridgeFramePosition ?? new THREE.Vector3()
	if (bridgeVelocity) {
		chassisBody.velocity.set(bridgeVelocity.x, bridgeVelocity.y, bridgeVelocity.z)
	} else if (instance.hasBridgeFrameSample) {
		const dx = state.position.x - lastPosition.x
		const dy = state.position.y - lastPosition.y
		const dz = state.position.z - lastPosition.z
		const displacementSq = (dx * dx) + (dy * dy) + (dz * dz)
		if (displacementSq > VEHICLE_BRIDGE_SYNC_POSITION_EPSILON_SQ) {
			const invStep = PHYSICS_FIXED_TIMESTEP > 1e-6 ? 1 / PHYSICS_FIXED_TIMESTEP : 0
			chassisBody.velocity.set(
				dx * invStep,
				dy * invStep,
				dz * invStep,
			)
		}
	}
	chassisBody.angularVelocity.set(0, 0, 0)
	chassisBody.position.set(state.position.x, state.position.y, state.position.z)
	chassisBody.quaternion.x = state.quaternion.x
	chassisBody.quaternion.y = state.quaternion.y
	chassisBody.quaternion.z = state.quaternion.z
	chassisBody.quaternion.w = state.quaternion.w
	lastPosition.copy(state.position)
	instance.lastBridgeFramePosition = lastPosition
	instance.hasBridgeFrameSample = true
}

function consumeScenePreviewPhysicsBridgeStepFrame(frame: PhysicsStepFrame): void {
	physicsBridgeCharacterMotorStateByCharacterId.clear()
	frame.characterMotorStates?.forEach((state) => {
		physicsBridgeCharacterMotorStateByCharacterId.set(state.characterId, state)
	})
	const nextContactsByNodeId = new Map<string, PhysicsContactEvent[]>()
	if (frame.bodyCount > 0 && frame.bodyMeta?.length) {
		for (let index = 0; index < frame.bodyCount; index += 1) {
			const bodyId = frame.bodyMeta[index]
			if (typeof bodyId !== 'number') {
				continue
			}
			const nodeId = physicsBridgeNodeIdByBodyId.get(bodyId)
			if (!nodeId) {
				continue
			}
			nextContactsByNodeId.set(nodeId, [])
		}
	}
	if (Array.isArray(frame.contacts) && frame.contacts.length) {
		frame.contacts.forEach((contact) => {
			const nodeIdA = physicsBridgeNodeIdByBodyId.get(contact.bodyIdA)
			if (nodeIdA) {
				const contacts = nextContactsByNodeId.get(nodeIdA) ?? []
				contacts.push(contact)
				nextContactsByNodeId.set(nodeIdA, contacts)
			}
			const nodeIdB = physicsBridgeNodeIdByBodyId.get(contact.bodyIdB)
			if (nodeIdB) {
				const contacts = nextContactsByNodeId.get(nodeIdB) ?? []
				contacts.push(contact)
				nextContactsByNodeId.set(nodeIdB, contacts)
			}
		})
	}
	physicsBridgeContactsByNodeId.clear()
	nextContactsByNodeId.forEach((contacts, nodeId) => {
		physicsBridgeContactsByNodeId.set(nodeId, contacts)
	})
	if (
		frame.bodyCount <= 0
		|| frame.bodyTransforms.length === 0
		|| frame.bodyTransforms.length < frame.bodyCount * 8
	) {
		return
	}
	for (let index = 0; index < frame.bodyCount; index += 1) {
		const bodyId = frame.bodyMeta?.[index]
		if (typeof bodyId !== 'number') {
			continue
		}
		const nodeId = physicsBridgeNodeIdByBodyId.get(bodyId)
		if (!nodeId) {
			continue
		}
		const base = index * 8
		const nextPosition = new THREE.Vector3(
			frame.bodyTransforms[base] ?? 0,
			frame.bodyTransforms[base + 1] ?? 0,
			frame.bodyTransforms[base + 2] ?? 0,
		)
		const nextQuaternion = new THREE.Quaternion(
			frame.bodyTransforms[base + 3] ?? 0,
			frame.bodyTransforms[base + 4] ?? 0,
			frame.bodyTransforms[base + 5] ?? 0,
			frame.bodyTransforms[base + 6] ?? 1,
		).normalize()
		const pendingHandoff = manualDrivePoseHandoff
		if (pendingHandoff && hasManualDrivePoseHandoff(nodeId)) {
			const reachedHandoff = pendingHandoff.bridgeTransformCommitted
				&& isManualDrivePoseHandoffFrameReached(pendingHandoff, {
					position: nextPosition,
					quaternion: nextQuaternion,
					motionState: frame.bodyTransforms[base + 7] ?? 0,
				})
			if (reachedHandoff) {
				clearManualDrivePoseHandoff(pendingHandoff.nodeId)
			} else {
				continue
			}
		}
		const existing = physicsBridgeFrameBodiesByNodeId.get(nodeId)
		if (existing) {
			existing.position.copy(nextPosition)
			existing.quaternion.copy(nextQuaternion)
			existing.motionState = frame.bodyTransforms[base + 7] ?? 0
			if (frame.bodyLinearVelocities && frame.bodyLinearVelocities.length >= base + 3) {
				existing.linearVelocity ??= new THREE.Vector3()
				existing.linearVelocity.set(
					frame.bodyLinearVelocities[base] ?? 0,
					frame.bodyLinearVelocities[base + 1] ?? 0,
					frame.bodyLinearVelocities[base + 2] ?? 0,
				)
			} else {
				existing.linearVelocity = undefined
			}
			syncScenePreviewBridgeVehicleFromFrame(nodeId, existing)
			continue
		}
		const createdState: PhysicsBridgeBodyFrameState = {
			position: nextPosition,
			quaternion: nextQuaternion,
			motionState: frame.bodyTransforms[base + 7] ?? 0,
		}
		physicsBridgeFrameBodiesByNodeId.set(nodeId, createdState)
		syncScenePreviewBridgeVehicleFromFrame(nodeId, createdState)
	if (frame.bodyLinearVelocities && frame.bodyLinearVelocities.length >= base + 3) {
		createdState.linearVelocity = new THREE.Vector3(
			frame.bodyLinearVelocities[base] ?? 0,
			frame.bodyLinearVelocities[base + 1] ?? 0,
			frame.bodyLinearVelocities[base + 2] ?? 0,
		)
	}
	}
	applyScenePreviewPhysicsBridgeFrameToObjects()
}

const VEHICLE_BRIDGE_SYNC_POSITION_EPSILON_SQ = 1e-8
const VEHICLE_BRIDGE_SYNC_QUATERNION_DOT_THRESHOLD = 1 - 1e-6

function isPhysicsTransformClose(
	currentPosition: { x: number; y: number; z: number },
	currentQuaternion: { x: number; y: number; z: number; w: number },
	frameState: PhysicsBridgeBodyFrameState | null | undefined,
): boolean {
	if (!frameState) {
		return false
	}
	const dx = currentPosition.x - frameState.position.x
	const dy = currentPosition.y - frameState.position.y
	const dz = currentPosition.z - frameState.position.z
	if ((dx * dx) + (dy * dy) + (dz * dz) > VEHICLE_BRIDGE_SYNC_POSITION_EPSILON_SQ) {
		return false
	}

	const currentQuaternionLengthSq =
		(currentQuaternion.x * currentQuaternion.x)
		+ (currentQuaternion.y * currentQuaternion.y)
		+ (currentQuaternion.z * currentQuaternion.z)
		+ (currentQuaternion.w * currentQuaternion.w)
	const frameQuaternionLengthSq =
		(frameState.quaternion.x * frameState.quaternion.x)
		+ (frameState.quaternion.y * frameState.quaternion.y)
		+ (frameState.quaternion.z * frameState.quaternion.z)
		+ (frameState.quaternion.w * frameState.quaternion.w)
	if (currentQuaternionLengthSq <= 0 || frameQuaternionLengthSq <= 0) {
		return false
	}

	const normalizedDot =
		Math.abs(
			(
				(currentQuaternion.x * frameState.quaternion.x)
				+ (currentQuaternion.y * frameState.quaternion.y)
				+ (currentQuaternion.z * frameState.quaternion.z)
				+ (currentQuaternion.w * frameState.quaternion.w)
			) / Math.sqrt(currentQuaternionLengthSq * frameQuaternionLengthSq),
		)
	return normalizedDot >= VEHICLE_BRIDGE_SYNC_QUATERNION_DOT_THRESHOLD
}

function applyScenePreviewPhysicsBridgeFrameToObjects(): void {
	if (!physicsBridgeFrameBodiesByNodeId.size) {
		return
	}
	const transformSyncEntries: PhysicsBridgeTransformSyncEntry[] = []
	physicsBridgeFrameBodiesByNodeId.forEach((state, nodeId) => {
		if (isScenePreviewCharacterPoseLocked(nodeId)) {
			return
		}
		if (hasManualDrivePoseHandoff(nodeId)) {
			return
		}
		if (!vehicleMotionAuthority.shouldWritePhysicsToObject(nodeId)) {
			return
		}
		const entry = resolveScenePreviewPhysicsBridgeTransformSyncEntry(nodeId, state)
		if (entry) {
			transformSyncEntries.push(entry)
		}
	})
	applyScenePreviewPhysicsBridgeTransformSyncBatch(transformSyncEntries)
}

function isScenePreviewCharacterPoseLocked(nodeId: string): boolean {
	if (isLocalKinematicCharacterNode(nodeId)) {
		return true
	}
	if (characterPoseLockRuntime.isNodeLocked(nodeId)) {
		return true
	}
	const controllerNodeId = physicsBridgeCharacterControllerNodeIdByBodyNodeId.get(nodeId) ?? null
	return Boolean(controllerNodeId && characterPoseLockRuntime.isNodeLocked(controllerNodeId))
}

function resolveScenePreviewPhysicsBridgeTransformSyncEntry(
	nodeId: string,
	state: PhysicsBridgeBodyFrameState,
): PhysicsBridgeTransformSyncEntry | null {
	const rigidbodyEntry = rigidbodyInstances.get(nodeId)
	if (rigidbodyEntry) {
		if (moveToRuntimeSession.active && moveToRuntimeSession.subjectNodeId === nodeId && rigidbodyEntry.object) {
		}
		if (rigidbodyEntry.bindingKind === 'character') {
			if (rigidbodyEntry.syncObjectFromBody === false || !rigidbodyEntry.object) {
				return null
			}
			return {
				object: rigidbodyEntry.object,
				worldPosition: state.position,
				worldQuaternion: state.quaternion,
				orientationAdjustment: rigidbodyEntry.orientationAdjustment,
			}
		}
		if (rigidbodyEntry.syncObjectFromBody === false || !rigidbodyEntry.object) {
			return null
		}
		return {
			object: rigidbodyEntry.object,
			worldPosition: state.position,
			worldQuaternion: state.quaternion,
			orientationAdjustment: rigidbodyEntry.orientationAdjustment,
		}
	}

	const node = resolveNodeById(nodeId)
	const component = resolvePhysicsRigidbodyComponent(node)
	const bindingObject = resolveScenePreviewPhysicsBridgeBindingObject(nodeId, node, component)
	if (!bindingObject) {
		return null
	}
	if (moveToRuntimeSession.active && moveToRuntimeSession.subjectNodeId === nodeId) {
	}
	const orientationAdjustment = node && isGroundDynamicMesh(node.dynamicMesh)
		? {
			three: physicsBridgeHeightfieldAdjustment,
			threeInverse: physicsBridgeHeightfieldAdjustmentInverse,
		}
		: null
	return {
		object: bindingObject,
		worldPosition: state.position,
		worldQuaternion: state.quaternion,
		orientationAdjustment,
	}
}

function resolveScenePreviewPhysicsBridgeBindingObject(
	nodeId: string,
	node: SceneNode | null,
	component: SceneNodeComponentState<ColliderComponentProps> | null,
): THREE.Object3D | null {
	if (node && component) {
		return resolveRigidbodyBindingObject(component, nodeObjectMap.get(nodeId) ?? null)
	}
	const characterControllerNodeId = physicsBridgeCharacterControllerNodeIdByBodyNodeId.get(nodeId) ?? null
	if (characterControllerNodeId) {
		return nodeObjectMap.get(characterControllerNodeId) ?? null
	}
	if (physicsBridgeCharacterIdByNodeId.has(nodeId)) {
		return nodeObjectMap.get(nodeId) ?? null
	}
	return null
}

function applyScenePreviewPhysicsBridgeTransformToObject(
	object: THREE.Object3D,
	worldPosition: THREE.Vector3,
	worldQuaternion: THREE.Quaternion,
	orientationAdjustment: RigidbodyOrientationAdjustment | null,
	parentMatrixWorld: THREE.Matrix4 | null,
): void {
	physicsBridgeSyncPositionHelper.copy(worldPosition)
	physicsBridgeSyncQuaternionHelper.copy(worldQuaternion)
	if (orientationAdjustment) {
		physicsBridgeSyncQuaternionHelper.multiply(orientationAdjustment.threeInverse)
	}
	if (parentMatrixWorld) {
		physicsBridgeSyncParentMatrixHelper.copy(parentMatrixWorld).invert()
		physicsBridgeSyncPositionHelper.applyMatrix4(physicsBridgeSyncParentMatrixHelper)
		parentMatrixWorld.decompose(
			physicsBridgeSyncWorldPositionHelper,
			physicsBridgeSyncParentQuaternionHelper,
			physicsBridgeSyncWorldScaleHelper,
		)
		physicsBridgeSyncParentQuaternionHelper.invert()
		object.position.copy(physicsBridgeSyncPositionHelper)
		object.quaternion.copy(physicsBridgeSyncParentQuaternionHelper).multiply(physicsBridgeSyncQuaternionHelper)
	} else {
		object.position.copy(physicsBridgeSyncPositionHelper)
		object.quaternion.copy(physicsBridgeSyncQuaternionHelper)
	}
	object.updateMatrix()
}

function applyScenePreviewPhysicsBridgeTransformSyncBatch(
	transformSyncEntries: PhysicsBridgeTransformSyncEntry[],
): void {
	if (!transformSyncEntries.length) {
		return
	}
	const dirtyEntriesByObject = new Map<THREE.Object3D, PhysicsBridgeTransformSyncEntry>()
	transformSyncEntries.forEach((entry) => {
		dirtyEntriesByObject.set(entry.object, entry)
	})
	const dirtyEntries: Array<{ depth: number; object: THREE.Object3D; entry: PhysicsBridgeTransformSyncEntry }> = []
	const syncRoots: THREE.Object3D[] = []
	dirtyEntriesByObject.forEach((_entry, object) => {
		let depth = 0
		let parent = object.parent
		let isRoot = true
		while (parent) {
			depth += 1
			if (dirtyEntriesByObject.has(parent)) {
				isRoot = false
				break
			}
			parent = parent.parent
		}
		dirtyEntries.push({ depth, object, entry: _entry })
		if (isRoot) {
			syncRoots.push(object)
		}
	})
	dirtyEntries.sort((left, right) => left.depth - right.depth)
	dirtyEntries.forEach(({ object, entry }) => {
		applyScenePreviewPhysicsBridgeTransformToObject(
			object,
			entry.worldPosition,
			entry.worldQuaternion,
			entry.orientationAdjustment,
			object.parent?.matrixWorld ?? null,
		)
	})
	syncRoots.forEach((root) => {
		root.updateMatrixWorld(true)
		syncInstancedTransform(root, true)
	})
}

function stepScenePreviewPhysicsBridge(delta: number): void {
	// Bounds-based scripts are independent of the physics bridge. Evaluate them
	// every frame so scenes without a physics environment still run collisions.
	if (delta > 0) {
		updateBehaviorCollisions('bounds')
	}
	const needsStep = physicsBridgeNeedsStep()
	if (
		delta <= 0
		|| !physicsEnvironmentEnabled.value
		|| !physicsBridge
		|| !physicsBridgeSceneLoaded
		|| physicsBridgeCollisionBootstrapGate.hasPending()
		|| physicsBridgeStepPromise
		|| !needsStep
	) {
		if (
			delta > 0
			&& physicsEnvironmentEnabled.value
			&& physicsBridgeSceneLoaded
			&& !physicsBridgeCollisionBootstrapGate.hasPending()
			&& !needsStep
		) {
			updateBehaviorCollisions('physics')
		}
		return
	}
	const bridge = physicsBridge
	const startedAtMs = performance.now()
	physicsBridgeStepPromise = bridge.step(delta * 1000)
		.then((frame) => {
			if (bridge !== physicsBridge) {
				return
			}
			lastPhysicsBridgeStepMs = performance.now() - startedAtMs
			previewPerformanceMonitor.setPhase('physicsStep', lastPhysicsBridgeStepMs)
			consumeScenePreviewPhysicsBridgeStepFrame(frame)
			updateBehaviorCollisions('physics')
		})
		.catch((error) => {
			console.warn('[ScenePreview] Failed to step physics bridge', error)
		})
		.finally(() => {
			physicsBridgeStepPromise = null
		})
}

function physicsBridgeNeedsStep(): boolean {
	return shouldStepScenePreviewPhysics({
		dynamicBodyCount: physicsBridgeBodyTypeCounts.dynamic,
		kinematicBodyCount: physicsBridgeBodyTypeCounts.kinematic,
		vehicleCount: physicsBridgeVehicleIdByNodeId.size,
		physicsCharacterNodeIds: physicsBridgeCharacterIdByNodeId.keys(),
		locallyControlledCharacterNodeIds: nonPhysicsCharacterStates,
	})
}

function syncScenePreviewPhysicsBridgeBodyTransforms(): void {
	if (
		!physicsBridge
		|| !physicsBridgeSceneLoaded
		|| physicsBridgeBodySyncPromise
		|| !physicsBridgeBodyIdByNodeId.size
		|| !physicsBridgeNeedsStep()
	) {
		return
	}
	const bridge = physicsBridge
	const commands: Array<Promise<void>> = []
	const syncedNodeIds = new Set<string>()
	rigidbodyInstances.forEach((entry, nodeId) => {
		if (!vehicleMotionAuthority.shouldWritePhysicsToObject(nodeId)) {
			return
		}
		if (entry.bindingKind === 'character') {
			if (moveToRuntimeSession.active && moveToRuntimeSession.subjectNodeId === nodeId && entry.body) {
			}
			return
		}
		if (!entry.body || entry.body.type === LEGACY_STATIC_BODY_TYPE) {
			return
		}
		const bodyId = physicsBridgeBodyIdByNodeId.get(nodeId)
		if (typeof bodyId !== 'number') {
			return
		}
		const frameState = physicsBridgeFrameBodiesByNodeId.get(nodeId)
		if (moveToRuntimeSession.active && moveToRuntimeSession.subjectNodeId === nodeId) {
		}
		if (isPhysicsTransformClose(entry.body.position, entry.body.quaternion, frameState)) {
			return
		}
		syncedNodeIds.add(nodeId)
		commands.push(
			bridge.setBodyTransform({
				bodyId,
				transform: {
					position: [entry.body.position.x, entry.body.position.y, entry.body.position.z],
					rotation: [entry.body.quaternion.x, entry.body.quaternion.y, entry.body.quaternion.z, entry.body.quaternion.w],
				},
			}),
		)
	})
	physicsBridgeBodyIdByNodeId.forEach((bodyId, nodeId) => {
		if (!vehicleMotionAuthority.shouldWritePhysicsToObject(nodeId)) {
			return
		}
		if (syncedNodeIds.has(nodeId)) {
			return
		}
		if (physicsBridgeCharacterControllerNodeIdByBodyNodeId.has(nodeId)) {
			return
		}
		const node = resolveNodeById(nodeId)
		const component = resolvePhysicsRigidbodyComponent(node)
		if (!node || !component) {
			return
		}
		const object = resolveRigidbodyBindingObject(component, nodeObjectMap.get(nodeId) ?? null)
		if (!object) {
			return
		}
		object.updateMatrixWorld(true)
		object.getWorldPosition(physicsBridgeBodySyncPositionHelper)
		object.getWorldQuaternion(physicsBridgeBodySyncQuaternionHelper).normalize()
		const frameState = physicsBridgeFrameBodiesByNodeId.get(nodeId)
		if (moveToRuntimeSession.active && moveToRuntimeSession.subjectNodeId === nodeId) {
		}
		if (isPhysicsTransformClose(physicsBridgeBodySyncPositionHelper, physicsBridgeBodySyncQuaternionHelper, frameState)) {
			return
		}
		commands.push(
			bridge.setBodyTransform({
				bodyId,
				transform: {
					position: [
						physicsBridgeBodySyncPositionHelper.x,
						physicsBridgeBodySyncPositionHelper.y,
						physicsBridgeBodySyncPositionHelper.z,
					],
					rotation: [
						physicsBridgeBodySyncQuaternionHelper.x,
						physicsBridgeBodySyncQuaternionHelper.y,
						physicsBridgeBodySyncQuaternionHelper.z,
						physicsBridgeBodySyncQuaternionHelper.w,
					],
				},
			}),
		)
	})
	if (!commands.length) {
		return
	}
	physicsBridgeBodySyncPromise = Promise.allSettled(commands)
		.catch(() => {
			// Promise.allSettled should not reject, keep a guard anyway.
		})
		.then(() => undefined)
		.finally(() => {
			physicsBridgeBodySyncPromise = null
		})
}

function resolveScenePreviewPhysicsBridgeVehicleStopTransform(
	nodeId: string,
): PhysicsTransform | null {
	const frameState = physicsBridgeFrameBodiesByNodeId.get(nodeId)
	if (frameState) {
		return {
			position: [frameState.position.x, frameState.position.y, frameState.position.z],
			rotation: [frameState.quaternion.x, frameState.quaternion.y, frameState.quaternion.z, frameState.quaternion.w],
		}
	}
	const instance = vehicleInstances.get(nodeId)
	const chassisBody = instance?.vehicle.chassisBody ?? null
	if (chassisBody) {
		return {
			position: [chassisBody.position.x, chassisBody.position.y, chassisBody.position.z],
			rotation: [
				chassisBody.quaternion.x,
				chassisBody.quaternion.y,
				chassisBody.quaternion.z,
				chassisBody.quaternion.w,
			],
		}
	}
	const node = resolveNodeById(nodeId)
	const component = resolvePhysicsRigidbodyComponent(node)
	const object = node
		? component
			? resolveRigidbodyBindingObject(component, nodeObjectMap.get(nodeId) ?? null)
			: nodeObjectMap.get(nodeId) ?? null
		: null
	if (!object) {
		return null
	}
	object.updateMatrixWorld(true)
	object.getWorldPosition(physicsBridgeBodySyncPositionHelper)
	object.getWorldQuaternion(physicsBridgeBodySyncQuaternionHelper).normalize()
	return {
		position: [
			physicsBridgeBodySyncPositionHelper.x,
			physicsBridgeBodySyncPositionHelper.y,
			physicsBridgeBodySyncPositionHelper.z,
		],
		rotation: [
			physicsBridgeBodySyncQuaternionHelper.x,
			physicsBridgeBodySyncQuaternionHelper.y,
			physicsBridgeBodySyncQuaternionHelper.z,
			physicsBridgeBodySyncQuaternionHelper.w,
		],
	}
}

function resetScenePreviewPhysicsBridgeVehicleLocalState(nodeId: string, transform: PhysicsTransform): void {
	const instance = vehicleInstances.get(nodeId)
	if (!instance) {
		return
	}
	const chassisBody = instance.vehicle.chassisBody
	if (!chassisBody) {
		return
	}
	chassisBody.velocity.set(0, 0, 0)
	chassisBody.angularVelocity.set(0, 0, 0)
	instance.lastBridgeFramePosition = new THREE.Vector3(...transform.position)
	instance.hasBridgeFrameSample = false
	instance.lastWheelMotionPosition.set(...transform.position)
	instance.hasWheelMotionSample = false
	instance.wheelMotionSource = null
}

function syncScenePreviewPhysicsBridgeVehicleInput(deltaSeconds: number): void {
	void deltaSeconds;
	syncPhysicsBridgeVehicleInput({
		state: physicsBridgeVehicleInputSyncState,
		bridge: physicsBridge,
		sceneLoaded: physicsBridgeSceneLoaded,
		activeNodeId: vehicleDriveState.active ? vehicleDriveState.nodeId : null,
		vehicleIdByNodeId: physicsBridgeVehicleIdByNodeId,
		input: {
			steering: vehicleDriveInput.steering,
			throttle: vehicleDriveInput.throttle,
			brake: vehicleDriveInput.brake,
		},
		resolveBodyId: (nodeId) => physicsBridgeBodyIdByNodeId.get(nodeId),
		resolveStopTransform: resolveScenePreviewPhysicsBridgeVehicleStopTransform,
		resetLocalVehicleState: resetScenePreviewPhysicsBridgeVehicleLocalState,
		warningPrefix: '[ScenePreview]',
	})
}
function isScenePreviewCharacterBridgeInputSnapshotClose(
	current: PhysicsBridgeCharacterInputSnapshot,
	next: PhysicsBridgeCharacterInputSnapshot,
): boolean {
	if (current.characterId !== next.characterId) {
		return false
	}
	if (
		Math.abs(current.moveX - next.moveX) > PHYSICS_BRIDGE_CHARACTER_INPUT_EPSILON
		|| Math.abs(current.moveZ - next.moveZ) > PHYSICS_BRIDGE_CHARACTER_INPUT_EPSILON
	) {
		return false
	}
	if (current.yaw === null || next.yaw === null) {
		if (current.yaw !== next.yaw) {
			return false
		}
	} else if (Math.abs(current.yaw - next.yaw) > PHYSICS_BRIDGE_CHARACTER_INPUT_EPSILON) {
		return false
	}
	if (current.turnRateRadiansPerSecond === null || next.turnRateRadiansPerSecond === null) {
		if (current.turnRateRadiansPerSecond !== next.turnRateRadiansPerSecond) {
			return false
		}
	} else if (
		Math.abs(current.turnRateRadiansPerSecond - next.turnRateRadiansPerSecond)
		> PHYSICS_BRIDGE_CHARACTER_INPUT_EPSILON
	) {
		return false
	}
	return (
		current.jump === next.jump
		&& current.gait === next.gait
		&& current.crouch === next.crouch
		&& current.interact === next.interact
	)
}

function syncScenePreviewPhysicsBridgeCharacterInput(): void {
	if (!physicsBridge || !physicsBridgeSceneLoaded || !physicsBridgeCharacterIdByNodeId.size) {
		return
	}
	const bridge = physicsBridge
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	const nextSnapshotNodeIds = new Set<string>()
	physicsBridgeCharacterBodyNodeIdByControllerNodeId.forEach((bodyNodeId, controllerNodeId) => {
		if (!controllerNodeId || !bodyNodeId) {
			return
		}
		const characterId = physicsBridgeCharacterIdByNodeId.get(bodyNodeId)
		if (typeof characterId !== 'number') {
			return
		}
		const input = resolveScenePreviewCharacterAnimationInput(controllerNodeId)
		let yaw: number | null = null
		let moveX = input.moveX
		let moveZ = input.moveZ
		let jump = input.jump
		let gait = input.gait
		let crouch = input.crouch
		let interact = input.interact
		const localKinematicOwnership = isLocalKinematicCharacterNode(controllerNodeId)
			|| isLocalKinematicCharacterNode(bodyNodeId)
		if (localKinematicOwnership) {
			moveX = 0
			moveZ = 0
			yaw = null
			jump = false
			gait = 'analog'
			crouch = false
			interact = false
		} else if (characterPoseLockRuntime.isNodeLocked(controllerNodeId)) {
			// Keep the physics body at the authored pose while a behavior (for
			// example SitDown) owns the character. The behavior override still
			// observes raw input and releases the pose on the next deliberate move.
			moveX = 0
			moveZ = 0
			jump = false
			gait = 'analog'
			crouch = false
			interact = false
		} else if (controllerNodeId === controlledNodeId) {
			if (vehicleDriveState.active) {
				// The player is driving a vehicle; the controlled character must
				// stay put instead of walking along with the keyboard.
				moveX = 0
				moveZ = 0
				jump = false
				gait = 'analog'
				crouch = false
				interact = false
			} else if (input.locallyControlled) {
				yaw = characterResolvedInputYaw
			} else if (typeof input.yaw === 'number' && Number.isFinite(input.yaw)) {
				// An auto-tour path is currently driving the controlled
				// character; follow the path's smoothed yaw.
				yaw = input.yaw
			}
		} else if (typeof input.yaw === 'number' && Number.isFinite(input.yaw)) {
			yaw = input.yaw
		}
		const snapshot: PhysicsBridgeCharacterInputSnapshot = {
			characterId,
			moveX,
			moveZ,
			yaw,
			turnRateRadiansPerSecond: null,
			jump,
			gait,
			crouch,
			interact,
		}
		nextSnapshotNodeIds.add(controllerNodeId)
		const previous = physicsBridgeCharacterInputSnapshotByNodeId.get(controllerNodeId) ?? null
		if (previous && isScenePreviewCharacterBridgeInputSnapshotClose(previous, snapshot)) {
			return
		}
		physicsBridgeCharacterInputSnapshotByNodeId.set(controllerNodeId, snapshot)
		void bridge.setCharacterInput({
			characterId: snapshot.characterId,
			moveX: snapshot.moveX,
			moveZ: snapshot.moveZ,
			yaw: snapshot.yaw,
			turnRateRadiansPerSecond: snapshot.turnRateRadiansPerSecond,
			jump: snapshot.jump,
			gait: snapshot.gait,
			crouch: snapshot.crouch,
			interact: snapshot.interact,
			resetState: !previous,
		})
	})
	// Drop snapshots for nodes that are no longer physics characters so the
	// next drive of a re-added node always starts from a clean motor state.
	physicsBridgeCharacterInputSnapshotByNodeId.forEach((_snapshot, nodeId) => {
		if (!nextSnapshotNodeIds.has(nodeId)) {
			physicsBridgeCharacterInputSnapshotByNodeId.delete(nodeId)
		}
	})
}

async function disposeScenePreviewPhysicsBridgeScene(): Promise<void> {
	physicsBridgeSceneRequestId += 1
	physicsBridgeCollisionBootstrapGate.clear()
	physicsBridgeBodyIdByNodeId.clear()
	physicsBridgeNodeIdByBodyId.clear()
	physicsBridgeVehicleIdByNodeId.clear()
	physicsBridgeCharacterIdByNodeId.clear()
	physicsBridgeCharacterInputSnapshotByNodeId.clear()
	physicsBridgeCharacterBodyNodeIdByControllerNodeId.clear()
	physicsBridgeCharacterControllerNodeIdByBodyNodeId.clear()
	physicsBridgeFrameBodiesByNodeId.clear()
	clearManualDrivePoseHandoff()
	resetPhysicsBridgeVehicleInputSyncState(physicsBridgeVehicleInputSyncState)
	if (!physicsBridge || !physicsBridgeSceneLoaded) {
		physicsBridgeStepPromise = null
		physicsBridgeBodySyncPromise = null
		resetPhysicsBridgeVehicleInputSyncState(physicsBridgeVehicleInputSyncState)
		return
	}
	try {
		previewGroundCollisionRuntimeBodyIds.clear()
		await physicsBridge.disposeScene()
	} catch (error) {
		console.warn('[ScenePreview] Failed to dispose physics bridge scene', error)
	} finally {
		physicsBridgeSceneLoaded = false
		physicsBridgeStepPromise = null
		physicsBridgeBodySyncPromise = null
		resetPhysicsBridgeVehicleInputSyncState(physicsBridgeVehicleInputSyncState)
		physicsBridgeFrameBodiesByNodeId.clear()
		physicsCollisionDebugRuntime.setSceneAsset(null)
	}
}

async function destroyScenePreviewPhysicsBridge(): Promise<void> {
	if (!physicsBridge) {
		return
	}
	const bridge = physicsBridge
	previewGroundCollisionBridgeMutationEpoch += 1
	physicsBridge = null
	physicsBridgeInitPromise = null
	physicsBridgeStepPromise = null
	physicsBridgeBodySyncPromise = null
	try {
		previewGroundCollisionRuntimeBodyIds.clear()
		await bridge.destroy()
	} catch (error) {
		console.warn('[ScenePreview] Failed to destroy physics bridge', error)
	} finally {
		physicsBridgeSceneRequestId += 1
		physicsBridgeCollisionBootstrapGate.clear()
		physicsBridgeBodyIdByNodeId.clear()
		physicsBridgeNodeIdByBodyId.clear()
		physicsBridgeVehicleIdByNodeId.clear()
		physicsBridgeCharacterIdByNodeId.clear()
		physicsBridgeCharacterInputSnapshotByNodeId.clear()
		physicsBridgeCharacterBodyNodeIdByControllerNodeId.clear()
		physicsBridgeCharacterControllerNodeIdByBodyNodeId.clear()
		physicsBridgeFrameBodiesByNodeId.clear()
		resetPhysicsBridgeVehicleInputSyncState(physicsBridgeVehicleInputSyncState)
		physicsBridgeSceneLoaded = false
		physicsCollisionDebugRuntime.resetBackend()
	}
}

function clearLegacyPhysicsWorld(): void {
	if (vehicleDriveState.active) {
		stopVehicleDriveMode({ resolution: { type: 'abort', message: 'Physics environment reset.' } })
	}
	vehicleInstances.clear()
	rigidbodyInstances.clear()
	scenePreviewPerf.reset()
}

function removeRigidbodyInstance(nodeId: string): void {
	rigidbodyInstances.delete(nodeId)
	scenePreviewPerf.notifyRemovedNode(nodeId)
	removeVehicleInstance(nodeId)
}

function clampVehicleAxisIndex(value: number): 0 | 1 | 2 {
	if (value === 1) {
		return 1
	}
	if (value === 2) {
		return 2
	}
	return 0
}

function resolveVehicleAxisVector(index: number): THREE.Vector3 {
	switch (index) {
		case 1:
			return new THREE.Vector3(0, 1, 0)
		case 2:
			return new THREE.Vector3(0, 0, 1)
		default:
			return new THREE.Vector3(1, 0, 0)
	}
}

function resolveControlNodeLocalForwardAxis(node: SceneNode | null | undefined, target: THREE.Vector3): THREE.Vector3 {
	const vehicle = resolveVehicleComponent(node)
	if (vehicle) {
		return target.copy(resolveVehicleAxisVector(clampVehicleAxisIndex(clampVehicleComponentProps(vehicle.props).indexForwardAxis)))
	}
	const character = resolveCharacterControllerComponent(node)
	if (character) {
		return writeCharacterLocalForward(target, clampCharacterControllerComponentProps(character.props).forwardAxis) as THREE.Vector3
	}
	return target.set(1, 0, 0)
}

function resolveControlNodeSwitchQuaternion(
	sourceObject: THREE.Object3D,
	sourceNode: SceneNode | null | undefined,
	targetNode: SceneNode | null | undefined,
): THREE.Quaternion {
	sourceObject.getWorldQuaternion(controlNodeSwitchSourceQuaternionScratch)
	resolveControlNodeLocalForwardAxis(sourceNode, controlNodeSwitchSourceForwardScratch).normalize()
	resolveControlNodeLocalForwardAxis(targetNode, controlNodeSwitchTargetForwardScratch).normalize()
	controlNodeSwitchAxisCorrectionQuaternionScratch.setFromUnitVectors(
		controlNodeSwitchTargetForwardScratch,
		controlNodeSwitchSourceForwardScratch,
	)
	return controlNodeSwitchTargetQuaternionScratch
		.copy(controlNodeSwitchSourceQuaternionScratch)
		.multiply(controlNodeSwitchAxisCorrectionQuaternionScratch)
}

const controlNodeSwitchSourceQuaternionScratch = new THREE.Quaternion()
const controlNodeSwitchTargetQuaternionScratch = new THREE.Quaternion()
const controlNodeSwitchAxisCorrectionQuaternionScratch = new THREE.Quaternion()
const controlNodeSwitchSourceForwardScratch = new THREE.Vector3()
const controlNodeSwitchTargetForwardScratch = new THREE.Vector3()

type VehicleVectorValue = Vector3Like | number[] | null | undefined

function toFiniteVectorComponent(value: unknown): number | null {
	const numeric = typeof value === 'number' ? value : Number(value)
	return Number.isFinite(numeric) ? numeric : null
}

function normalizeVehicleVector(value: VehicleVectorValue): [number, number, number] | null {
	if (Array.isArray(value) && value.length === 3) {
		const [xRaw, yRaw, zRaw] = value
		const x = toFiniteVectorComponent(xRaw)
		const y = toFiniteVectorComponent(yRaw)
		const z = toFiniteVectorComponent(zRaw)
		if (x === null || y === null || z === null) {
			return null
		}
		return [x, y, z]
	}
	if (value && typeof value === 'object') {
		const record = value as Partial<Vector3Like>
		const x = toFiniteVectorComponent(record.x)
		const y = toFiniteVectorComponent(record.y)
		const z = toFiniteVectorComponent(record.z)
		if (x === null || y === null || z === null) {
			return null
		}
		return [x, y, z]
	}
	return null
}

function tupleToVec3(tuple: VehicleVectorValue, fallback?: Vector3Like): HostPhysicsVec3 | null {
	const normalized = normalizeVehicleVector(tuple) ?? (fallback ? normalizeVehicleVector(fallback) : null)
	if (!normalized) {
		return null
	}
	const [x, y, z] = normalized
	return createHostPhysicsVec3(x, y, z)
}

function formatDebugJson(value: unknown): string {
	try {
		const json = JSON.stringify(value)
		return json ?? 'null'
	} catch (_error) {
		return '[unserializable]'
	}
}
function createBridgeVehicleInstance(
	node: SceneNode,
	component: SceneNodeComponentState<VehicleComponentProps>,
	object: THREE.Object3D,
): VehicleInstance | null {
	const props = clampVehicleComponentProps(component.props)
	const worldProps = projectVehicleComponentPropsToWorldScale(props, resolveVehicleScaleFactors(node))
	const rightAxis = clampVehicleAxisIndex(props.indexRightAxis)
	const upAxis = clampVehicleAxisIndex(props.indexUpAxis)
	const forwardAxis = clampVehicleAxisIndex(props.indexForwardAxis)
	const axisRightVector = resolveVehicleAxisVector(rightAxis)
	const axisUpVector = resolveVehicleAxisVector(upAxis)
	const axisForwardVector = resolveVehicleAxisVector(forwardAxis)
	const wheelEntries = (worldProps.wheels ?? [])
		.map((wheel) => {
			const axle = tupleToVec3(wheel.axleLocal, DEFAULT_AXLE)
			if (!axle) {
				return null
			}
			return { config: wheel, axle }
		})
		.filter((entry): entry is { config: VehicleWheelProps; axle: HostPhysicsVec3 } => Boolean(entry))
	if (!wheelEntries.length) {
		return null
	}
	let steerableWheelIndices = wheelEntries.reduce<number[]>((indices, entry, index) => {
		if (entry.config.isFrontWheel) {
			indices.push(index)
		}
		return indices
	}, [])
	if (!steerableWheelIndices.length) {
		steerableWheelIndices = wheelEntries.length >= 2
			? [0, 1].filter((index) => index < wheelEntries.length)
			: Array.from({ length: wheelEntries.length }, (_unused, index) => index)
	}
	const wheelForwardPositions = wheelEntries.map(({ config }) => (
		config.chassisConnectionPointLocal
			? config.chassisConnectionPointLocal.x * axisForwardVector.x
				+ config.chassisConnectionPointLocal.y * axisForwardVector.y
				+ config.chassisConnectionPointLocal.z * axisForwardVector.z
			: 0
	))
	const wheelRightPositions = wheelEntries.map(({ config }) => (
		config.chassisConnectionPointLocal
			? config.chassisConnectionPointLocal.x * axisRightVector.x
				+ config.chassisConnectionPointLocal.y * axisRightVector.y
				+ config.chassisConnectionPointLocal.z * axisRightVector.z
			: 0
	))
	const wheelbaseMeters = Math.max(...wheelForwardPositions) - Math.min(...wheelForwardPositions)
	const trackWidthMeters = Math.max(...wheelRightPositions) - Math.min(...wheelRightPositions)
	object.updateMatrixWorld(true)
	object.getWorldPosition(physicsBridgeSyncPositionHelper)
	object.getWorldQuaternion(physicsBridgeSyncQuaternionHelper).normalize()
	const vehicle = createBridgeVehicleProxy(
		physicsBridgeSyncPositionHelper,
		physicsBridgeSyncQuaternionHelper,
		wheelEntries.length,
	)
	const wheelBindings: VehicleWheelBinding[] = wheelEntries.map(({ config, axle }, index) => {
		const axis = new THREE.Vector3(axle.x, axle.y, axle.z)
		if (axis.lengthSq() < 1e-6) {
			axis.copy(defaultWheelAxisVector)
		}
		axis.normalize()
		const wheelObject = config.nodeId ? nodeObjectMap.get(config.nodeId) ?? null : null
		return {
			nodeId: config.nodeId ?? null,
			object: wheelObject,
			radius: Math.max(config.radius, VEHICLE_WHEEL_MIN_RADIUS),
			axleAxis: axis,
			steeringLateralOffsetMeters: wheelRightPositions[index] ?? 0,
			isFrontWheel: config.isFrontWheel === true,
			wheelIndex: index,
			spinAngle: 0,
			lastSteeringAngle: 0,
			instancedTargets: wheelObject ? collectInstancedTransformTargets(wheelObject) : [],
			baseQuaternion: wheelObject ? wheelObject.quaternion.clone() : new THREE.Quaternion(),
			pausedQuaternion: null,
			basePosition: wheelObject ? wheelObject.position.clone() : new THREE.Vector3(),
			baseScale: wheelObject ? wheelObject.scale.clone() : new THREE.Vector3(1, 1, 1),
		}
	})
	return {
		source: 'bridge',
		nodeId: node.id,
		vehicle,
		wheelCount: wheelEntries.length,
		steerableWheelIndices,
		wheelBindings,
		forwardAxis: axisForwardVector.clone(),
		axisRight: axisRightVector,
		axisUp: axisUpVector,
		axisForward: axisForwardVector,
		axisRightIndex: rightAxis,
		axisUpIndex: upAxis,
		axisForwardIndex: forwardAxis,
		wheelbaseMeters: Math.max(worldProps.wheelbaseMeters, wheelbaseMeters),
		trackWidthMeters,
		lastWheelMotionPosition: physicsBridgeSyncPositionHelper.clone(),
		hasWheelMotionSample: false,
		wheelMotionSource: null,
		initialChassisQuaternion: physicsBridgeSyncQuaternionHelper.clone(),
		bridgeBodyId: physicsBridgeBodyIdByNodeId.get(node.id) ?? null,
		vehicleId: physicsBridgeVehicleIdByNodeId.get(node.id) ?? null,
		lastBridgeFramePosition: physicsBridgeSyncPositionHelper.clone(),
		hasBridgeFrameSample: false,
	}
}

function syncVehicleRigidbodyInstance(nodeId: string, instance: VehicleInstance, object: THREE.Object3D): void {
	const chassisBody = instance.vehicle.chassisBody
	if (!chassisBody) {
		rigidbodyInstances.delete(nodeId)
		return
	}
	// Reuse the vehicle chassis body as the authoritative rigidbody binding.
	// Vehicle-drive code expects rigidbodyInstances to be keyed by the vehicle node id.
	rigidbodyInstances.set(nodeId, {
		nodeId,
		body: chassisBody,
		bodies: [chassisBody],
		object,
		orientationAdjustment: null,
		bindingKind: 'vehicle',
	})
}

function removeVehicleInstance(nodeId: string): void {
	const entry = vehicleInstances.get(nodeId)
	if (!entry) {
		return
	}
	if (vehicleDriveState.active && vehicleDriveState.nodeId === nodeId) {
		stopVehicleDriveMode({ resolution: { type: 'abort', message: 'Vehicle instance was removed.' } })
	}
	vehicleInstances.delete(nodeId)
	rigidbodyInstances.delete(nodeId)
	scenePreviewPerf.notifyRemovedNode(nodeId)
}

function ensureVehicleBindingForNode(nodeId: string): void {
	const node = resolveNodeById(nodeId)
	const component = resolveVehicleComponent(node)
	if (!node || !component) {
		removeVehicleInstance(nodeId)
		return
	}
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!object) {
		return
	}
	removeVehicleInstance(nodeId)
	const instance = createBridgeVehicleInstance(node, component, object)
	if (instance) {
		vehicleInstances.set(nodeId, instance)
		syncVehicleRigidbodyInstance(nodeId, instance, object)
	}
}

function removeCharacterBinding(nodeId: string): void {
	const entry = rigidbodyInstances.get(nodeId) ?? null
	if (entry?.bindingKind === 'character') {
		rigidbodyInstances.delete(nodeId)
	}
	nonPhysicsCharacterStates.delete(nodeId)
	physicsCharacterWorldOrientationOverrides.delete(nodeId)
	nonPhysicsCharacterFootIK.get(nodeId)?.dispose()
	nonPhysicsCharacterFootIK.delete(nodeId)
	setKinematicCharacterPhysicsCollisionSuppressed(nodeId, false)
}

function shouldUseLocalCharacterController(node: SceneNode | null): boolean {
	if (!node) {
		return false
	}
	return resolveCharacterMotionAuthority({
		nodeId: node.id,
		controlledNodeId: resolveDefaultControlledCharacterNodeId(),
		hasCharacterController: Boolean(resolveCharacterControllerComponent(node)),
	}) === 'kinematic-player'
}

function isLocalKinematicCharacterNode(nodeId: string): boolean {
  if (nonPhysicsCharacterStates.has(nodeId)) {
    return true
  }
  const controllerNodeId = physicsBridgeCharacterControllerNodeIdByBodyNodeId.get(nodeId) ?? null
  return Boolean(controllerNodeId && nonPhysicsCharacterStates.has(controllerNodeId))
}

function setKinematicCharacterPhysicsCollisionSuppressed(nodeId: string, suppressed: boolean): void {
  const bodyId = physicsBridgeBodyIdByNodeId.get(nodeId)
  if (typeof bodyId !== 'number') {
    return
  }
  if (suppressed) {
    if (kinematicCharacterPhysicsCollisionSuppressedNodeIds.has(nodeId)) {
      return
    }
    kinematicCharacterPhysicsCollisionSuppressedNodeIds.add(nodeId)
  } else if (!kinematicCharacterPhysicsCollisionSuppressedNodeIds.delete(nodeId)) {
    return
  }
  const bridge = physicsBridge
  if (!bridge || !physicsBridgeSceneLoaded) {
    return
  }
  void bridge.setBodyCollisionEnabled({ bodyId, enabled: !suppressed }).catch((error) => {
    console.warn('[ScenePreview] Failed to update kinematic character collision ownership', error)
  })
}

function syncKinematicCharacterPhysicsCollisionSuppression(): void {
  nonPhysicsCharacterStates.forEach((_state, nodeId) => {
    setKinematicCharacterPhysicsCollisionSuppressed(nodeId, true)
  })
}

function clearNonPhysicsCollisionProxies(): void {
	nonPhysicsCollisionProxies.forEach((proxy) => proxy.geometry.dispose())
	nonPhysicsCollisionProxies.clear()
	nonPhysicsBoundaryWallCollisionProxies.forEach((proxy) => {
		proxy.geometries.forEach((geometry) => geometry.dispose())
	})
	nonPhysicsBoundaryWallCollisionProxies.clear()
	nonPhysicsImportedModelCollisionProxies.forEach(disposeImportedModelCollisionMeshProxy)
	nonPhysicsImportedModelCollisionProxies.clear()
	nonPhysicsLandscapeCollisionMeshes.clear()
}

function reportNonPhysicsCollisionProxyDiagnostic(
	node: SceneNode,
	status: 'missing-shape' | 'invalid-shape' | 'unsupported-shape' | 'no-collision-segments',
	shapeKind: string | null,
): void {
	const key = `${node.id}:${status}:${shapeKind ?? 'none'}`
	if (nonPhysicsCollisionProxyDiagnosticKeys.has(key)) {
		return
	}
	nonPhysicsCollisionProxyDiagnosticKeys.add(key)
	console.warn(
		`[ScenePreview] Character collision proxy unavailable ${JSON.stringify({
			nodeId: node.id,
			nodeName: node.name,
			status,
			shapeKind,
		})}`,
	)
}

function hasSupportedColliderCollisionAncestor(nodeId: string): boolean {
	let parentId = resolveParentNodeId(nodeId)
	while (parentId) {
		const parent = resolveNodeById(parentId)
		const colliderMesh = resolveColliderMeshComponent(parent)
		if (colliderMesh) {
			const metadata = colliderMesh.metadata?.[COLLIDER_METADATA_KEY] as
				| { shape?: ColliderPhysicsShape | null }
				| undefined
			if (isColliderCollisionShapeSupported(metadata?.shape)) {
				return true
			}
		}
		parentId = resolveParentNodeId(parentId)
	}
	return false
}

function rebuildNonPhysicsCharacterCollisionWorld(): void {
	nonPhysicsCollisionWorld.clear()
	clearNonPhysicsCollisionProxies()
	syncNonPhysicsGroundHeightSampler()
	const characterOwnedNodeIds = collectKinematicCharacterOwnedNodeIds(currentDocument?.nodes)
	const indexedCollisionMeshes = new Set<THREE.Mesh>()
	nodeObjectMap.forEach((root, nodeId) => {
		if (characterOwnedNodeIds.has(nodeId)) return
		const node = resolveNodeById(nodeId)
		if (!node) return
		const sourceAssetId = typeof node.sourceAssetId === 'string'
			? node.sourceAssetId.trim()
			: ''
		if (resolveCharacterControllerComponent(node)) return
		if (isGroundDynamicMesh(node.dynamicMesh)) return
		if (getProceduralLandscapeStats(nodeId)) return
		const collisionSource = resolveCharacterCollisionSource(node)
		if (collisionSource === 'none' || collisionSource === 'groundSampler') return
		if (collisionSource === 'boundaryWall') {
			const boundaryProxyResult = createBoundaryWallCollisionMeshProxyForNode({
				node,
				runtimeObject: root,
			})
			if (boundaryProxyResult.status === 'created') {
				let addedMeshCount = 0
				boundaryProxyResult.proxy.meshes.forEach((mesh) => {
					const meshCountBefore = nonPhysicsCollisionWorld.meshCount()
					nonPhysicsCollisionWorld.addMesh(mesh)
					if (nonPhysicsCollisionWorld.meshCount() > meshCountBefore) {
						addedMeshCount += 1
					}
				})
				if (addedMeshCount > 0) {
					nonPhysicsBoundaryWallCollisionProxies.set(nodeId, boundaryProxyResult.proxy)
					// Boundary Wall is the node's character-collision authority.
					// Do not also index the ordinary render meshes on this node.
					return
				} else {
					boundaryProxyResult.proxy.geometries.forEach((geometry) => geometry.dispose())
				}
			} else if (boundaryProxyResult.status === 'no-collision-segments') {
				reportNonPhysicsCollisionProxyDiagnostic(node, 'no-collision-segments', 'boundaryWall')
			}
		}
		const colliderMesh = resolveColliderMeshComponent(node)
		if (!colliderMesh && hasSupportedColliderCollisionAncestor(nodeId)) return
		if (collisionSource === 'colliderMesh') {
			const proxyResult = createColliderCollisionMeshProxyForNode({
				node,
				runtimeObject: root,
			})
			if (proxyResult.status === 'created') {
				const meshCountBefore = nonPhysicsCollisionWorld.meshCount()
				nonPhysicsCollisionWorld.addMesh(proxyResult.proxy.mesh)
				if (nonPhysicsCollisionWorld.meshCount() > meshCountBefore) {
					nonPhysicsCollisionProxies.set(nodeId, proxyResult.proxy)
					return
				}
				proxyResult.proxy.geometry.dispose()
				reportNonPhysicsCollisionProxyDiagnostic(node, 'invalid-shape', proxyResult.proxy.shapeKind)
			} else if (proxyResult.status !== 'not-collider' && proxyResult.status !== 'not-static-collider') {
				reportNonPhysicsCollisionProxyDiagnostic(
					node,
					proxyResult.status,
					proxyResult.shapeKind,
				)
			}
		}

		if (collisionSource === 'modelCollision') {
			const modelCollisionProxyResult = createModelCollisionMeshProxyForNode({
				node,
				runtimeObject: root,
			})
			if (modelCollisionProxyResult.status === 'created') {
				const proxy = modelCollisionProxyResult.proxy
				const meshCountBefore = nonPhysicsCollisionWorld.meshCount()
				proxy.meshes.forEach((mesh) => nonPhysicsCollisionWorld.addMesh(mesh))
				if (nonPhysicsCollisionWorld.meshCount() > meshCountBefore) {
					nonPhysicsImportedModelCollisionProxies.set(nodeId, proxy)
					return
				}
				disposeImportedModelCollisionMeshProxy(proxy)
			}
		}

		let hasRealCollisionMesh = false
		root.traverse((child) => {
			if (!(child instanceof THREE.Mesh)) return
			if (child.userData?.characterController || child.userData?.nonPhysicsCharacter) return
			if (isProceduralLandscapeRoadBoundaryVisual(child)) return
			if (!isCollidableRenderMesh(child)) return
			if (sourceAssetId && isThinCollisionGeometry(child.geometry)) {
				child.userData.thinCollisionSurface = true
			}
			if (indexedCollisionMeshes.has(child)) {
				hasRealCollisionMesh = true
				return
			}
			const meshCountBefore = nonPhysicsCollisionWorld.meshCount()
			nonPhysicsCollisionWorld.addMesh(child)
			if (nonPhysicsCollisionWorld.meshCount() > meshCountBefore) {
				indexedCollisionMeshes.add(child)
				hasRealCollisionMesh = true
			}
		})
		if (hasRealCollisionMesh) {
			const modelGroup = sourceAssetId ? getCachedModelObject(sourceAssetId) : null
			if (
				sourceAssetId
				&& !node.importMetadata?.objectPath?.length
				&& node.userData?.collisionExcluded !== true
				&& root.userData?.collisionExcluded !== true
				&& modelGroup?.staticInstancingEligible
			) {
				const thinProxyResult = createImportedModelCollisionMeshProxyForNode({
					node,
					runtimeObject: root,
					modelObject: modelGroup.object,
					templateBoundingBox: modelGroup.boundingBox,
					solidifyThinMeshes: true,
					thinMeshesOnly: true,
				})
				if (thinProxyResult.status === 'created') {
					const proxy = thinProxyResult.proxy
					const meshCountBefore = nonPhysicsCollisionWorld.meshCount()
					proxy.meshes.forEach((mesh) => nonPhysicsCollisionWorld.addMesh(mesh))
					if (nonPhysicsCollisionWorld.meshCount() > meshCountBefore) {
						nonPhysicsImportedModelCollisionProxies.set(nodeId, proxy)
					} else {
						disposeImportedModelCollisionMeshProxy(proxy)
					}
				}
			}
			return
		}

		if (
			!sourceAssetId
			|| node.importMetadata?.objectPath?.length
			|| node.userData?.collisionExcluded === true
			|| root.userData?.collisionExcluded === true
		) {
			return
		}
		const modelGroup = getCachedModelObject(sourceAssetId)
		if (!modelGroup || !modelGroup.staticInstancingEligible) {
			return
		}
		const importedProxyResult = createImportedModelCollisionMeshProxyForNode({
			node,
			runtimeObject: root,
			modelObject: modelGroup.object,
			templateBoundingBox: modelGroup.boundingBox,
			solidifyThinMeshes: true,
		})
		if (importedProxyResult.status === 'created') {
			const proxy = importedProxyResult.proxy
			const meshCountBefore = nonPhysicsCollisionWorld.meshCount()
			proxy.meshes.forEach((mesh) => nonPhysicsCollisionWorld.addMesh(mesh))
			if (nonPhysicsCollisionWorld.meshCount() <= meshCountBefore) {
				disposeImportedModelCollisionMeshProxy(proxy)
				return
			}
			nonPhysicsImportedModelCollisionProxies.set(nodeId, proxy)
		}
	})
}

function syncNonPhysicsGroundHeightSampler(): void {
	const document = currentDocument
	if (!document) {
		nonPhysicsCollisionWorld.setGroundHeightSampler(null)
		return
	}
	const proceduralSampler = resolveGroundCollisionSurfaceSampler(
		document.nodes,
		(nodeId) => nodeObjectMap.get(nodeId) ?? null,
	)
	if (proceduralSampler) {
		nonPhysicsCollisionWorld.setGroundHeightSampler(
			(x, z) => proceduralSampler.sampleHeightAt(x, z),
		)
		return
	}
	const groundNode = resolveSharedDocumentGroundNode(document)
	const groundMesh = groundNode?.dynamicMesh
	if (!groundNode || groundMesh?.type !== 'Ground') {
		nonPhysicsCollisionWorld.setGroundHeightSampler(null)
		return
	}
	const groundObject = nodeObjectMap.get(groundNode.id) ?? null
	nonPhysicsCollisionWorld.setGroundHeightSampler((worldX, worldZ) => {
		const localPoint = new THREE.Vector3(worldX, 0, worldZ)
		if (groundObject) {
			groundObject.worldToLocal(localPoint)
		}
		const localHeight = sampleGroundHeight(groundMesh, localPoint.x, localPoint.z)
		if (!Number.isFinite(localHeight)) {
			return null
		}
		const worldPoint = new THREE.Vector3(localPoint.x, localHeight, localPoint.z)
		if (groundObject) {
			groundObject.localToWorld(worldPoint)
		}
		return worldPoint.y
	})
}

function syncNonPhysicsLandscapeCollisionWorld(): void {
	const now = performance.now()
	if (now - lastNonPhysicsLandscapeCollisionCheckAt < 250) return
	lastNonPhysicsLandscapeCollisionCheckAt = now
	let changed = false
	nodeObjectMap.forEach((root, nodeId) => {
		const stats = getProceduralLandscapeStats(nodeId)
		if (!stats) return
		const previous = nonPhysicsLandscapeCollisionRevisions.get(nodeId)
		if (previous === stats.roadBoundaryCollisionRevision) return
		nonPhysicsLandscapeCollisionRevisions.set(nodeId, stats.roadBoundaryCollisionRevision)
		for (const mesh of nonPhysicsLandscapeCollisionMeshes.get(nodeId) ?? []) {
			nonPhysicsCollisionWorld.removeMesh(mesh)
		}
		const indexedMeshes = indexProceduralLandscapeRoadBoundaryCollisionMeshes(
			root,
			nonPhysicsCollisionWorld,
		)
		if (indexedMeshes.length) {
			nonPhysicsLandscapeCollisionMeshes.set(nodeId, indexedMeshes)
		} else {
			nonPhysicsLandscapeCollisionMeshes.delete(nodeId)
		}
		changed = true
	})
	if (changed) {
		syncNonPhysicsGroundHeightSampler()
	}
}

function ensureCharacterBindingForNode(nodeId: string): void {
	const node = resolveNodeById(nodeId)
	const component = resolveCharacterControllerComponent(node)
	if (!node || !component) {
		removeCharacterBinding(nodeId)
		return
	}
	const object = nodeObjectMap.get(nodeId) ?? null
	if (!object) {
		return
	}
	if (shouldUseLocalCharacterController(node)) {
		rigidbodyInstances.delete(nodeId)
		const props = clampCharacterControllerComponentProps(component.props)
		const existing = nonPhysicsCharacterStates.get(nodeId)
		if (existing && existing.object === object) {
			existing.props = props
			setKinematicCharacterPhysicsCollisionSuppressed(nodeId, true)
			return
		}
		object.userData.nonPhysicsCharacter = true
		nonPhysicsCharacterStates.set(nodeId, createNonPhysicsCharacterState({ nodeId, object, props }))
		nonPhysicsCharacterFootIK.set(nodeId, createNonPhysicsCharacterFootIK(object, nonPhysicsCollisionWorld))
		setKinematicCharacterPhysicsCollisionSuppressed(nodeId, true)
		return
	}
	nonPhysicsCharacterStates.delete(nodeId)
	nonPhysicsCharacterFootIK.get(nodeId)?.dispose()
	nonPhysicsCharacterFootIK.delete(nodeId)
	setKinematicCharacterPhysicsCollisionSuppressed(nodeId, false)
	object.updateWorldMatrix(true, false)
	const worldPosition = new THREE.Vector3()
	const worldQuaternion = new THREE.Quaternion()
	object.getWorldPosition(worldPosition)
	object.getWorldQuaternion(worldQuaternion).normalize()
	const body = createBridgePhysicsBodyProxy(worldPosition, worldQuaternion)
	rigidbodyInstances.set(nodeId, {
		nodeId,
		body,
		bodies: [body],
		object,
		orientationAdjustment: null,
		bindingKind: 'character',
	})
}

function resolveRigidbodyBindingObject(
	component: SceneNodeComponentState<ColliderComponentProps>,
	fallbackObject: THREE.Object3D | null,
): THREE.Object3D | null {
	const targetNodeId = typeof component.props?.targetNodeId === 'string' ? component.props.targetNodeId.trim() : ''
	if (targetNodeId) {
		return nodeObjectMap.get(targetNodeId) ?? null
	}
	return fallbackObject
}

function collectVehicleNodes(nodes: SceneNode[] | undefined | null): SceneNode[] {
	const collected: SceneNode[] = []
	if (!Array.isArray(nodes)) {
		return collected
	}
	const stack: SceneNode[] = [...nodes]
	while (stack.length) {
		const node = stack.pop()
		if (!node) {
			continue
		}
		if (resolveVehicleComponent(node)) {
			collected.push(node)
		}
		if (Array.isArray(node.children) && node.children.length) {
			stack.push(...node.children)
		}
	}
	return collected
}

function syncVehicleBindingsForDocument(document: SceneJsonExportDocument | null): void {
	if (!document) {
		if (!vehicleInstances.size) {
			return
		}
		Array.from(vehicleInstances.keys()).forEach((nodeId) => removeVehicleInstance(nodeId))
		return
	}
	const vehicleNodes = collectVehicleNodes(document.nodes)
	const desiredIds = new Set<string>()
	vehicleNodes.forEach((node) => desiredIds.add(node.id))
	vehicleInstances.forEach((_entry, nodeId) => {
		if (!desiredIds.has(nodeId)) {
			removeVehicleInstance(nodeId)
		}
	})
	vehicleNodes.forEach((node) => {
		if (!vehicleInstances.has(node.id)) {
			ensureVehicleBindingForNode(node.id)
		}
	})
}

function collectCharacterNodes(nodes: SceneNode[] | undefined | null): SceneNode[] {
	const collected: SceneNode[] = []
	if (!Array.isArray(nodes)) {
		return collected
	}
	const stack: SceneNode[] = [...nodes]
	while (stack.length) {
		const node = stack.pop()
		if (!node) {
			continue
		}
		if (resolveCharacterControllerComponent(node)) {
			collected.push(node)
		}
		if (Array.isArray(node.children) && node.children.length) {
			stack.push(...node.children)
		}
	}
	return collected
}

function syncCharacterBindingsForDocument(document: SceneJsonExportDocument | null): void {
	if (!document) {
		Array.from(rigidbodyInstances.entries()).forEach(([nodeId, entry]) => {
			if (entry.bindingKind === 'character') {
				rigidbodyInstances.delete(nodeId)
			}
		})
		nonPhysicsCharacterStates.clear()
		physicsCharacterWorldOrientationOverrides.clear()
		nonPhysicsCharacterFootIK.forEach((ik) => ik.dispose())
		nonPhysicsCharacterFootIK.clear()
		nonPhysicsCollisionWorld.clear()
		clearNonPhysicsCollisionProxies()
		nonPhysicsCollisionProxyDiagnosticKeys.clear()
		nonPhysicsCollisionTrace.reset()
		lastNonPhysicsCollisionTraceAppendAt = Number.NEGATIVE_INFINITY
		nonPhysicsLandscapeCollisionRevisions.clear()
		kinematicCharacterPhysicsCollisionSuppressedNodeIds.clear()
		lastNonPhysicsLandscapeCollisionCheckAt = Number.NEGATIVE_INFINITY
		lastNonPhysicsFootIKUpdateAt = Number.NEGATIVE_INFINITY
		return
	}
	const characterNodes = collectCharacterNodes(document.nodes)
	const desiredIds = new Set<string>()
	characterNodes.forEach((node) => desiredIds.add(node.id))
	Array.from(rigidbodyInstances.entries()).forEach(([nodeId, entry]) => {
		if (entry.bindingKind === 'character' && !desiredIds.has(nodeId)) {
			rigidbodyInstances.delete(nodeId)
		}
	})
	characterNodes.forEach((node) => {
		ensureCharacterBindingForNode(node.id)
	})
	rebuildNonPhysicsCharacterCollisionWorld()
	syncKinematicCharacterPhysicsCollisionSuppression()
	refreshCharacterControllerAnimationRuntimeEntries()
}

function resolveNonPhysicsCharacterInput(nodeId: string): NonPhysicsCharacterInput | null {
	const activeCamera = camera
	if (!activeCamera) return null
	const animationInput = resolveScenePreviewCharacterAnimationInput(nodeId)
	return {
		moveX: animationInput.moveX,
		moveZ: animationInput.moveZ,
		turn: animationInput.turn,
		jump: animationInput.jump,
		gait: animationInput.gait,
		crouch: animationInput.crouch,
		interact: animationInput.interact,
		camera: activeCamera,
		steeringProfile: resolveDefaultControlledCharacterNodeId() === nodeId
			? 'summer-afternoon'
			: 'configured-turn-rate',
	}
}

function updateNonPhysicsCharacters(deltaSeconds: number): void {
	if (!camera || !nonPhysicsCharacterStates.size) return
	syncNonPhysicsLandscapeCollisionWorld()
	nonPhysicsCharacterStates.forEach((state, nodeId) => {
		if (characterPoseLockRuntime.isNodeLocked(nodeId)) return
		const guideJourney = activeGuideRouteNetworkJourney
		if (
			guideJourney
			&& !guideJourney.controllerProxy
			&& guideJourney.actorNodeId === nodeId
			&& guideJourney.traveler === 'character'
		) {
			// Route interpolation owns this actor's position, facing, grounding
			// and velocity until the journey completes or is cancelled. Running
			// the manual motor here would fight the authored route pose and
			// repeatedly mark the actor as freshly landed, restarting its clip.
			state.object.updateMatrixWorld(true)
			syncInstancedTransform(state.object)
			return
		}
		const input = resolveNonPhysicsCharacterInput(nodeId)
		if (!input) return
		const traceTimestampMs = performance.now()
		const captureTrace = previewTraceCaptureUntilMs > traceTimestampMs
		const beforePosition = captureTrace
			? state.object.getWorldPosition(new THREE.Vector3())
			: null
		const result = updateNonPhysicsCharacter(
			state,
			input,
			nonPhysicsCollisionWorld,
			deltaSeconds,
		)
		if (
			guideCharacterDriveInput?.nodeId === nodeId
			&& guideCharacterDriveGroundY !== null
		) {
			// Automatic walking keeps the exact controller capsule clearance
			// above the route surface. It never lets the non-physics gravity
			// correction sink the actor into a floor when a support mesh is
			// temporarily unavailable.
			const halfHeight = state.capsule.segment.distance() * 0.5 + state.capsule.radius
			const worldPosition = state.object.getWorldPosition(new THREE.Vector3())
			worldPosition.y = guideCharacterDriveGroundY + halfHeight
			if (state.object.parent) {
				state.object.position.copy(state.object.parent.worldToLocal(worldPosition))
			} else {
				state.object.position.copy(worldPosition)
			}
			state.velocity.y = 0
			state.grounded = true
		}
		state.object.updateMatrixWorld(true)
		syncInstancedTransform(state.object)
		if (captureTrace && beforePosition) {
			const traceEntry: Parameters<NonPhysicsCollisionTraceBuffer['append']>[0] = {
				nodeId,
				timestampMs: traceTimestampMs,
				input: {
					moveX: input.moveX,
					moveZ: input.moveZ,
					jump: input.jump,
					gait: input.gait ?? 'analog',
				},
				cameraForward: {
					x: state.cameraForward.x,
					y: state.cameraForward.y,
					z: state.cameraForward.z,
				},
				moveDirection: {
					x: state.moveDirection.x,
					y: state.moveDirection.y,
					z: state.moveDirection.z,
				},
				beforePosition: {
					x: beforePosition.x,
					y: beforePosition.y,
					z: beforePosition.z,
				},
				afterPosition: {
					x: result.position.x,
					y: result.position.y,
					z: result.position.z,
				},
				positionDelta: {
					x: result.position.x - beforePosition.x,
					y: result.position.y - beforePosition.y,
					z: result.position.z - beforePosition.z,
				},
				velocity: {
					x: result.velocity.x,
					y: result.velocity.y,
					z: result.velocity.z,
				},
				grounded: result.grounded,
				support: state.lastGroundProbeMeshName === null
					? null
					: {
							nodeId: state.lastGroundProbeNodeId,
							meshName: state.lastGroundProbeMeshName,
							pointY: state.lastGroundProbePointY,
							normalY: state.lastGroundProbeNormalY,
							distance: state.lastGroundProbeDistance,
						},
				collisionCount: state.lastCollisionCount,
				collisions: state.lastCollisionHits.map((hit) => ({
					nodeId: hit.nodeId,
					meshName: hit.meshName,
					normal: {
						x: hit.normal.x,
						y: hit.normal.y,
						z: hit.normal.z,
					},
					depth: hit.depth,
				})),
				verticalCorrection: state.lastVerticalCorrection,
			}
			const hasMoveInput = Math.hypot(input.moveX, input.moveZ) > 0.05
			if (
				hasMoveInput
				|| traceTimestampMs - lastNonPhysicsCollisionTraceAppendAt >= 500
			) {
				nonPhysicsCollisionTrace.append(traceEntry)
				lastNonPhysicsCollisionTraceAppendAt = traceTimestampMs
			}
		}
		if (result.justLanded) {
			scheduleCharacterControllerAnimationResync(nodeId)
		}
	})
}

function restoreNonPhysicsCharacterFootIK(): void {
	nonPhysicsCharacterFootIK.forEach((ik) => ik.restore())
}

function updateNonPhysicsCharacterFootIK(deltaSeconds: number): void {
	const now = performance.now()
	if (now - lastNonPhysicsFootIKUpdateAt < 1000 / 30) return
	const elapsedSeconds = Math.min(0.1, Math.max(0.001, (now - lastNonPhysicsFootIKUpdateAt) / 1000))
	lastNonPhysicsFootIKUpdateAt = now
	nonPhysicsCharacterStates.forEach((state, nodeId) => {
		if (characterPoseLockRuntime.isNodeLocked(nodeId)) return
		if (state.worldOrientationOverride) return
		if (state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z > 0.01) return
		nonPhysicsCharacterFootIK.get(nodeId)?.update(
			Math.max(deltaSeconds, elapsedSeconds),
			state.grounded,
			state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z > 0.01,
		)
	})
}

type SceneSubsystemProgressReporter = (progress: {
	phase: SceneInitStage
	percent: number
	detail: string
	currentIndex?: number
	currentTotal?: number
	currentLabel?: string
}) => void

function createSceneSubsystemProgress(
	phase: SceneInitStage,
	progress: {
		loaded: number
		total: number
		detail?: string | null
		label?: string | null
	},
): Parameters<SceneSubsystemProgressReporter>[0] {
	return {
		phase,
		percent: progress.total > 0 ? (progress.loaded / progress.total) * 100 : 0,
		detail: progress.detail || progress.label || '',
		currentIndex: progress.loaded,
		currentTotal: progress.total,
		currentLabel: progress.label || undefined,
	}
}

async function syncPhysicsBodiesForDocument(
	document: SceneJsonExportDocument | null,
	onProgress?: SceneSubsystemProgressReporter,
): Promise<void> {
	if (!document) {
		resetPhysicsWorld()
		syncVehicleBindingsForDocument(null)
		syncCharacterBindingsForDocument(null)
		return
	}
	if (!physicsEnvironmentEnabled.value) {
		// The editor no longer owns a physics world. In particular, do not enter
		// the legacy bridge's collision-bootstrap/flush pipeline: without a
		// solver there is nothing to advance those mutations and scene loading
		// would remain pending forever. Vehicle wheel visuals and local
		// character bindings are still created from the scene graph.
		physicsBridgeSceneRequestId += 1
		physicsBridgeSceneReloading = false
		physicsBridgeSceneLoaded = false
		clearLegacyPhysicsWorld()
		syncVehicleBindingsForDocument(document)
		syncCharacterBindingsForDocument(document)
		return
	}
	await loadScenePreviewPhysicsBridgeScene(document, onProgress)
	clearLegacyPhysicsWorld()
	syncVehicleBindingsForDocument(document)
	syncCharacterBindingsForDocument(document)
}

function stepPhysicsWorld(delta: number): void {
	void delta
}

function updateVehicleWheelVisuals(delta: number): void {
	// Only update when time advances and vehicle instances exist.
	if (delta <= 0 || !vehicleInstances.size) {
		return
	}

	const nowMs = Date.now()
	vehicleInstances.forEach((instance) => {
		const nodeId = instance.nodeId ?? null
		const manualActive = vehicleDriveState.active && vehicleDriveState.nodeId === nodeId
		const tourActive = Boolean(nodeId) && activeAutoTourNodeIds.has(nodeId)
		const tourPaused = tourActive && autoTourPaused.value
		const targetStopHeld = Boolean(nodeId) && targetStopHeldVehicleNodeId.value === nodeId
		const wheelVisualHeld = tourPaused || targetStopHeld
		const visualMotionActive = tourActive || targetStopHeld
		const { vehicle, wheelBindings } = instance
		// No wheel bindings, nothing to update.
		if (!wheelBindings.length) {
			return
		}
		const chassisBody = vehicle.chassisBody
		if (!chassisBody) {
			return
		}
		if (!scenePreviewPerf.shouldUpdateWheelVisuals({
			nodeId,
			body: chassisBody,
			manualActive,
			tourActive: visualMotionActive,
			nowMs,
		})) {
			return
		}

		const vehicleObject = nodeId ? nodeObjectMap.get(nodeId) ?? null : null
		const motionSource = resolveVehicleVisualMotionPose({
			tourActive: visualMotionActive,
			useVisualObject: visualMotionActive || (manualActive && !physicsEnvironmentEnabled.value),
			object: vehicleObject,
			chassisPosition: chassisBody.position,
			chassisQuaternion: chassisBody.quaternion,
			positionOut: wheelChassisPositionHelper,
			quaternionOut: wheelChassisQuaternionHelper,
		})
		if (instance.wheelMotionSource !== motionSource) {
			instance.wheelMotionSource = motionSource
			instance.hasWheelMotionSample = false
		}

		// Signed travel along the vehicle forward axis (supports reverse).
		let signedTravel = 0
		if (wheelVisualHeld) {
			instance.hasWheelMotionSample = false
		} else if (instance.hasWheelMotionSample) {
			wheelChassisDisplacementHelper.copy(wheelChassisPositionHelper).sub(instance.lastWheelMotionPosition)
			signedTravel = resolveSignedVehicleTravel(
				wheelChassisDisplacementHelper,
				instance.axisForward,
				wheelChassisQuaternionHelper,
			)
			if (!Number.isFinite(signedTravel) || Math.abs(signedTravel) < VEHICLE_TRAVEL_EPSILON) {
				signedTravel = 0
			}
			// Avoid huge jumps on teleports/resets.
			if (Math.abs(signedTravel) > 50) {
				signedTravel = 0
			}
		}
		instance.lastWheelMotionPosition.copy(wheelChassisPositionHelper)
		if (!wheelVisualHeld) {
			instance.hasWheelMotionSample = true
		}

		const wheelInfos = vehicle.wheelInfos as Array<{ steering?: number }>

		wheelBindings.forEach((binding) => {
			if (!binding.nodeId) {
				return
			}
			const wheelObject = nodeObjectMap.get(binding.nodeId) ?? null
			if (!wheelObject) {
				binding.object = null
				binding.instancedTargets = []
				return
			}

			// Capture base transform if the wheel object becomes available after the vehicle instance was created
			// or if the object reference changed (e.g. asset reloaded).
			if (binding.object !== wheelObject) {
				binding.object = wheelObject
				binding.basePosition.copy(wheelObject.position)
				binding.baseScale.copy(wheelObject.scale)
				binding.baseQuaternion.copy(wheelObject.quaternion)
				binding.pausedQuaternion = null
				binding.spinAngle = 0
				binding.lastSteeringAngle = 0
				binding.instancedTargets = collectInstancedTransformTargets(wheelObject)
			}

			// Keep wheel translation/scale stable; only rotate for steer + spin.
			wheelObject.position.copy(binding.basePosition)
			wheelObject.scale.copy(binding.baseScale)
			if (tourPaused && binding.pausedQuaternion) {
				wheelObject.quaternion.copy(binding.pausedQuaternion)
				if (binding.instancedTargets.length) {
					wheelObject.updateMatrixWorld(true)
					binding.instancedTargets.forEach((target) => {
						syncInstancedTransformTarget(target)
					})
				}
				return
			}

			// Wheel roll based on chassis travel.
			if (signedTravel !== 0) {
				const radius = Math.max(binding.radius, VEHICLE_WHEEL_MIN_RADIUS)
				const rollDelta = resolveVehicleWheelRollDelta({
					signedTravel,
					radius,
					frozen: wheelVisualHeld,
				})
				if (Number.isFinite(rollDelta) && Math.abs(rollDelta) > VEHICLE_WHEEL_SPIN_EPSILON) {
					binding.spinAngle += rollDelta
					// Keep angles bounded to avoid float growth.
					binding.spinAngle =
						THREE.MathUtils.euclideanModulo(binding.spinAngle + Math.PI, Math.PI * 2) - Math.PI
				}
			}

			// Steering (front/steerable wheels).
			let steeringAngle = 0
			if (binding.isFrontWheel) {
				const info = wheelInfos?.[binding.wheelIndex]
				const raw = info?.steering
				const manualAngle = vehicleDriveState.active && vehicleDriveState.nodeId === nodeId
					? vehicleDriveController.getCurrentFrontWheelSteeringAngle()
					: null
				if (typeof raw === 'number' && Number.isFinite(raw) && Math.abs(raw) > 1e-5) {
					steeringAngle = raw
				} else if (manualAngle !== null) {
					// Non-physics bridge proxies always expose steering=0. Use the
					// exact damped, speed-adjusted angle consumed by the integrator.
					steeringAngle = manualAngle
				}
			}
			if (binding.isFrontWheel && steeringAngle !== 0) {
				steeringAngle = resolveAckermannWheelSteeringAngle({
					centerSteeringAngle: steeringAngle,
					wheelbaseMeters: instance.wheelbaseMeters,
					trackWidthMeters: instance.trackWidthMeters,
					lateralOffsetMeters: binding.steeringLateralOffsetMeters,
				})
			}
			binding.lastSteeringAngle = steeringAngle

			// Build parent-space steering quaternion (around vehicle up axis).
			const wheelParent = wheelObject.parent
			if (wheelParent) {
				wheelParent.getWorldQuaternion(wheelParentWorldQuaternionHelper)
				wheelParentWorldQuaternionInverseHelper.copy(wheelParentWorldQuaternionHelper).invert()
			}
			wheelAxisHelper.copy(instance.axisUp).applyQuaternion(wheelChassisQuaternionHelper)
			if (wheelParent) {
				wheelAxisHelper.applyQuaternion(wheelParentWorldQuaternionInverseHelper)
			}
			normalizeVectorOrFallback(wheelAxisHelper, 0, 1, 0)
			wheelSteeringQuaternionHelper.setFromAxisAngle(wheelAxisHelper, steeringAngle)

			// Build local-space spin quaternion (around wheel axle).
			wheelBaseQuaternionInverseHelper.copy(binding.baseQuaternion).invert()
			resolveWheelSpinAxisInObjectSpace({
				axleAxis: instance.axisRight,
				vehicleWorldQuaternion: wheelChassisQuaternionHelper,
				parentWorldQuaternionInverse: wheelParentWorldQuaternionInverseHelper,
				baseQuaternionInverse: wheelBaseQuaternionInverseHelper,
				target: wheelAxisHelper,
			})
			wheelSpinQuaternionHelper.setFromAxisAngle(wheelAxisHelper, binding.spinAngle)

			// Compose: base -> (parent-space steer) -> (local-space spin).
			wheelVisualQuaternionHelper.copy(binding.baseQuaternion)
			if (steeringAngle !== 0) {
				wheelVisualQuaternionHelper.premultiply(wheelSteeringQuaternionHelper)
			}
			if (binding.spinAngle !== 0) {
				wheelVisualQuaternionHelper.multiply(wheelSpinQuaternionHelper)
			}
			wheelObject.quaternion.copy(wheelVisualQuaternionHelper)
			binding.pausedQuaternion = tourPaused
				? wheelVisualQuaternionHelper.clone()
				: null

			if (binding.instancedTargets.length) {
				wheelObject.updateMatrixWorld(true)
				binding.instancedTargets.forEach((target) => {
					syncInstancedTransformTarget(target)
				})
			}
		})
	})
}

function normalizeVectorOrFallback(vector: THREE.Vector3, x: number, y: number, z: number): void {
	if (vector.lengthSq() < 1e-10) {
		vector.set(x, y, z)
	} else {
		vector.normalize()
	}
}

function collectInstancedTransformTargets(object: THREE.Object3D): THREE.Object3D[] {
	const revision = getInstancedTransformRevision(object)
	const cached = instancedTransformTargetCache.get(object)
	if (cached && cached.revision === revision) {
		return cached.targets
	}
	const targets: THREE.Object3D[] = []
	object.traverse((child) => {
		if (child.userData?.instancedAssetId) {
			targets.push(child)
		}
	})
	instancedTransformTargetCache.set(object, {
		revision,
		targets,
	})
	return targets
}

function syncInstancedTransformTarget(target: THREE.Object3D): void {
	const plan = resolveScenePreviewInstancedTransformTargetPlan(target)
	if (!plan) {
		return
	}
	const { nodeId, assetId, renderKind, layout, desiredCount, bindingObject } = plan
	const modelGroup = renderKind === 'model' ? getCachedModelObject(assetId) : null
	if (renderKind === 'model' && !modelGroup) {
		return
	}
	const existingBindings = renderKind === 'billboard' ? getBillboardInstanceBindingsForNode(nodeId) : getModelInstanceBindingsForNode(nodeId)
	if (existingBindings.length !== desiredCount) {
		releaseBillboardInstance(nodeId)
		releaseModelInstance(nodeId)
		const baseBinding = renderKind === 'billboard'
			? allocateBillboardInstance(assetId, nodeId)
			: allocateModelInstance(assetId, nodeId)
		if (!baseBinding) {
			return
		}
		for (let i = 1; i < desiredCount; i += 1) {
			const bindingId = getInstanceLayoutBindingId(nodeId, i)
			const binding = renderKind === 'billboard'
				? allocateBillboardInstanceBinding(assetId, bindingId, nodeId)
				: allocateModelInstanceBinding(assetId, bindingId, nodeId)
			if (!binding) {
				releaseBillboardInstance(nodeId)
				releaseModelInstance(nodeId)
				return
			}
		}
		clearInstancedMatrixCacheForNode(nodeId)
	}

	removeVehicleInstance(nodeId)
	const targetObject = bindingObject
	const isCulled = targetObject.userData?.__harmonyCulled === true
	const isVisible = isRuntimeObjectEffectivelyVisible(targetObject) && !isCulled
	if (isVisible) {
		instancedMatrixHelper.copy(targetObject.matrixWorld)
		if (renderKind === 'model' && targetObject.userData?.__harmonyLodFaceCamera === true) {
			applyModelFaceCameraMatrix(
				instancedMatrixHelper,
				(targetObject.userData?.__harmonyLodForwardAxis as LodFaceCameraForwardAxis | undefined)
					?? LOD_FACE_CAMERA_FORWARD_AXIS_X,
			)
		}
	} else {
		targetObject.matrixWorld.decompose(instancedPositionHelper, instancedQuaternionHelper, instancedScaleHelper)
		instancedScaleHelper.setScalar(0)
		instancedMatrixHelper.compose(instancedPositionHelper, instancedQuaternionHelper, instancedScaleHelper)
	}

	const billboardBounds = buildBillboardLayoutBoundingBox({
		kind: 'billboard',
		assetId,
		sourceModelAssetId: typeof target.userData?.__harmonyBillboardSourceAssetId === 'string' ? target.userData.__harmonyBillboardSourceAssetId : null,
		faceCamera: targetObject.userData?.__harmonyLodFaceCamera === true,
		forwardAxis: (targetObject.userData?.__harmonyLodForwardAxis as LodFaceCameraForwardAxis | undefined)
			?? LOD_FACE_CAMERA_FORWARD_AXIS_Z,
		key: null,
	})
	const layoutBounds = renderKind === 'billboard'
		? (computeInstanceLayoutLocalBoundingBox(layout, billboardBounds) ?? billboardBounds)
		: (computeInstanceLayoutLocalBoundingBox(layout, modelGroup!.boundingBox) ?? modelGroup!.boundingBox)
	target.userData.instancedBounds = serializeBoundingBox(layoutBounds)
	const sphere = new THREE.Sphere()
	layoutBounds.getBoundingSphere(sphere)
	target.userData.__harmonyInstancedRadius = sphere.radius

	const cache = {
		signature: (target.userData.__harmonyInstanceLayoutSignature as string | null | undefined) ?? null,
		locals: (target.userData.__harmonyInstanceLayoutLocals as THREE.Matrix4[] | undefined) ?? [],
	}

	const result = forEachInstanceWorldMatrix({
		nodeId,
		baseMatrixWorld: instancedMatrixHelper,
		layout,
		templateBoundingBox: renderKind === 'billboard' ? billboardBounds : modelGroup!.boundingBox,
		cache,
		onMatrix: (bindingId, worldMatrix) => {
			const binding = renderKind === 'billboard' ? null : getModelInstanceBindingById(bindingId)
			const bindingKey = binding ? buildModelInstanceBindingKey(binding) : `${bindingId}:billboard`
			const cached = instancedMatrixCache.get(bindingId)
			if (cached && cached.bindingKey === bindingKey && matrixElementsEqual(cached.elements, worldMatrix.elements)) {
				return
			}
			const nextEntry = cached ?? { bindingKey, elements: new Float32Array(16) }
			nextEntry.bindingKey = bindingKey
			copyMatrixElements(nextEntry.elements, worldMatrix.elements)
			instancedMatrixCache.set(bindingId, nextEntry)
			if (isInstancingDebugVisible.value) {
				(binding?.slots ?? []).forEach((slot) => {
					instancedMatrixUploadMeshes.add(slot.mesh)
				})
			}
			(binding?.slots ?? []).forEach((slot) => {
				addInstancedBoundsMesh(slot.mesh)
			})
			if (bindingId === nodeId) {
				if (renderKind === 'billboard') {
					updateBillboardInstanceMatrix(nodeId, worldMatrix)
				} else {
					updateModelInstanceMatrix(nodeId, worldMatrix)
				}
			} else {
				if (renderKind === 'billboard') {
					updateBillboardInstanceBindingMatrix(bindingId, worldMatrix)
				} else {
					updateModelInstanceBindingMatrix(bindingId, worldMatrix)
				}
			}
		},
	})

	target.userData.__harmonyInstanceLayoutSignature = result.signature
	target.userData.__harmonyInstanceLayoutLocals = result.locals
}

function collectScenePreviewLodAssetIds(node: SceneNode): string[] {
	const lodComponent = resolveLodComponent(node)
	if (!lodComponent) {
		return []
	}
	const props = clampLodComponentProps(lodComponent.props)
	const assetIds: string[] = []
	props.levels.forEach((level) => {
		const levelTarget = resolveLodRenderTarget(level)
		const levelAssetId = typeof levelTarget.assetId === 'string' ? levelTarget.assetId.trim() : ''
		if (levelAssetId) {
			assetIds.push(levelAssetId)
		}
	})
	return assetIds
}

function resolveScenePreviewInstancedTransformTargetPlan(target: THREE.Object3D): {
	nodeId: string
	assetId: string
	renderKind: 'billboard' | 'model'
	layout: ReturnType<typeof clampSceneNodeInstanceLayout>
	desiredCount: number
	bindingObject: THREE.Object3D
} | null {
	if (!target.userData?.instancedAssetId) {
		return null
	}
	const nodeId = target.userData.nodeId as string | undefined
	if (!nodeId) {
		return null
	}
	const assetIdRaw = target.userData.instancedAssetId as string | undefined
	const assetId = typeof assetIdRaw === 'string' ? assetIdRaw.trim() : ''
	if (!assetId) {
		return null
	}
	const renderKind = target.userData?.instancedRenderKind === 'billboard' ? 'billboard' : 'model'
	const node = resolveNodeById(nodeId)
	if (!node) {
		return null
	}
	const rawLayout = (node as unknown as { instanceLayout?: unknown }).instanceLayout
	const layout = rawLayout ? clampSceneNodeInstanceLayout(rawLayout) : { mode: 'single' as const, templateAssetId: null }
	const resolvedAssetId = resolveInstanceLayoutTemplateAssetId(layout, node.sourceAssetId ?? null)
	const lodAssetIds = collectScenePreviewLodAssetIds(node)
	if (resolvedAssetId && resolvedAssetId !== assetId) {
		if (!lodAssetIds.includes(assetId)) {
			return null
		}
	}

	const bindingObject = resolveScenePreviewPhysicsBridgeBindingObject(nodeId, node, resolvePhysicsRigidbodyComponent(node))
	if (!bindingObject) {
		return null
	}
	const desiredCount = getInstanceLayoutCount(layout)
	return {
		nodeId,
		assetId,
		renderKind,
		layout,
		desiredCount,
		bindingObject,
	}
}

function updateNodeTransfrom(object: THREE.Object3D, node: SceneNode) {
	const skipTransformSync = activeAutoTourNodeIds.has(node.id) && !vehicleInstances.has(node.id)
	if (node.position) {
		if (!skipTransformSync) {
			object.position.set(node.position.x, node.position.y, node.position.z)
		}
	}
	if (node.rotation) {
		if (!skipTransformSync) {
			object.rotation.set(node.rotation.x, node.rotation.y, node.rotation.z)
		}
	}
	applyMirroredScaleToObject(object, node.scale ?? null, node.mirror)
	// Mirror uses negative scale sign which flips triangle winding; ensure mirrored nodes
	// render correctly by flipping material.side (Front<->Back) on a cloned variant.
	syncMirroredMeshMaterials(object, node.mirror === 'horizontal' || node.mirror === 'vertical', node.mirror)
	if (object.userData?.instancedAssetId) {
		syncContinuousInstancedModelCommitted({
			node,
			object,
			assetId: object.userData.instancedAssetId as string,
		})
		return
	}
	syncInstancedTransform(object)
}


function updateNodeProperties(object: THREE.Object3D, node: SceneNode) {
	if (node.name) {
		object.name = node.name
	}
	const guideboardVisibility = resolveGuideboardInitialVisibility(node)
	if (guideboardVisibility !== null) {
		object.visible = guideboardVisibility
	} else if (isRuntimeHiddenInPreview(node) || node.editorFlags?.editorOnly || object.userData?.hidden === true) {
		object.visible = false
	} else if (typeof node.visible === 'boolean') {
		object.visible = node.visible
	} else {
		object.visible = true
	}
	updateNodeTransfrom(object, node)
	updateBehaviorVisibility(node.id, object.visible)
	applyNodeMaterialOverrides(object, node)
	// Material overrides may replace materials; re-apply mirror fix after overrides.
	syncMirroredMeshMaterials(object, node.mirror === 'horizontal' || node.mirror === 'vertical', node.mirror)
}

type LazyAssetMetadata = {
	placeholder?: boolean
	assetId?: string | null
	objectPath?: number[] | null
	boundingSphere?: { center: { x: number; y: number; z: number }; radius: number } | null
	ownerNodeId?: string | null
} | undefined

function isImportedModelOverrideNode(node: SceneNode | null | undefined): boolean {
	return Boolean(
		node
		&& node.nodeType === 'Group'
		&& typeof node.sourceAssetId === 'string'
		&& node.sourceAssetId.trim().length > 0
		&& !node.dynamicMesh,
	)
}

function applyNodeMaterialOverrides(targetObject: THREE.Object3D, node: SceneNode): void {
	if (hasEnabledHouseRigComponent(node)) {
		// House Rig owns per-part runtime materials. Generic imported-model
		// synchronization would reset those overrides to the GLB baseline.
		return
	}
	if (shouldPreserveTextureWallNodeMaterials(node)) {
		// Texture walls own alpha-tested image materials. Generic node materials
		// must not replace them after the wall graph has been built.
		return
	}
	if (isLightweightImportNode(node)) {
		// Lightweight import nodes already render with their own override or the
		// one inherited from the imported model root when the graph was built.
		return
	}
	const instancedAssetId = typeof targetObject.userData?.instancedAssetId === 'string'
		? targetObject.userData.instancedAssetId
		: null
	const overrideOptions = resolvePreviewSurfaceMaterialOptions(
		node,
		materialOverrideOptions,
		isImportedModelOverrideNode(node),
	)
	if (instancedAssetId && isImportedModelOverrideNode(node)) {
		// Imported model overrides must never mutate the shared cached
		// InstancedMesh materials. The runtime instancing predicate keeps these
		// nodes on the regular Object3D path; this guard protects against a
		// stale proxy during a scene transition.
		return
	}

	if (node.materials && node.materials.length) {
		applyMaterialOverrides(targetObject, node.materials, overrideOptions)
	} else if (isImportedModelOverrideNode(node)) {
		resetMaterialOverrides(targetObject)
	} else {
		applyMaterialOverrides(targetObject, node.materials, overrideOptions)
	}
}

function findLazyPlaceholderForNode(root: THREE.Object3D | null | undefined, nodeId: string): THREE.Object3D | null {
	if (!root) {
		return null
	}
	const stack: THREE.Object3D[] = [root]
	while (stack.length) {
		const current = stack.pop()
		if (!current) {
			continue
		}
		const lazyData = current.userData?.lazyAsset as LazyAssetMetadata
		if (lazyData?.placeholder) {
			const ownerId = lazyData.ownerNodeId ?? (current.userData?.nodeId as string | undefined) ?? null
			if (ownerId ? ownerId === nodeId : current === root) {
				return current
			}
		}
		if (current.children.length) {
			stack.push(...current.children)
		}
	}
	return null
}

function initializeLazyPlaceholders(document: SceneJsonExportDocument | null | undefined): void {
	lazyPlaceholderStates.clear()
	activeLazyLoadCount = 0
	if (!document || !lazyLoadMeshesEnabled) {
		return
	}
	nodeObjectMap.forEach((object, nodeId) => {
		const placeholderObject = findLazyPlaceholderForNode(object, nodeId)
		if (!placeholderObject) {
			return
		}
		const lazyData = placeholderObject.userData?.lazyAsset as LazyAssetMetadata
		if (!lazyData || !lazyData.placeholder || !lazyData.assetId) {
			return
		}
		const sphere = lazyData.boundingSphere
			? new THREE.Sphere(
				new THREE.Vector3(
					lazyData.boundingSphere.center.x,
					lazyData.boundingSphere.center.y,
					lazyData.boundingSphere.center.z,
				),
				lazyData.boundingSphere.radius,
			)
			: null
		lazyPlaceholderStates.set(nodeId, {
			nodeId,
			container: object,
			placeholder: placeholderObject,
			assetId: lazyData.assetId,
			objectPath: Array.isArray(lazyData.objectPath) ? [...lazyData.objectPath] : null,
			boundingSphere: sphere,
			loading: false,
			loaded: false,
			pending: null,
		})
	})
}

function updateLazyPlaceholders(_delta: number): void {
	if (!lazyLoadMeshesEnabled || !camera || lazyPlaceholderStates.size === 0) {
		return
	}
	camera.updateMatrixWorld(true)
	tempCameraMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
	cameraViewFrustum.setFromProjectionMatrix(tempCameraMatrix)
	lazyPlaceholderStates.forEach((state, nodeId) => {
		const container = nodeObjectMap.get(nodeId) ?? null
		if (!container) {
			lazyPlaceholderStates.delete(nodeId)
			return
		}
		state.container = container
		const placeholderObject = findLazyPlaceholderForNode(container, nodeId)
		if (!placeholderObject) {
			lazyPlaceholderStates.delete(nodeId)
			return
		}
		state.placeholder = placeholderObject
		const lazyData = placeholderObject.userData?.lazyAsset as LazyAssetMetadata
		if (!lazyData || !lazyData.placeholder || !lazyData.assetId) {
			lazyPlaceholderStates.delete(nodeId)
			return
		}
		state.assetId = lazyData.assetId
		state.objectPath = Array.isArray(lazyData.objectPath) ? [...lazyData.objectPath] : null
		if (lazyData.boundingSphere) {
			if (!state.boundingSphere) {
				state.boundingSphere = new THREE.Sphere()
			}
			state.boundingSphere.center.set(
				lazyData.boundingSphere.center.x,
				lazyData.boundingSphere.center.y,
				lazyData.boundingSphere.center.z,
			)
			state.boundingSphere.radius = lazyData.boundingSphere.radius
		} else {
			state.boundingSphere = null
		}
		if (state.loaded) {
			lazyPlaceholderStates.delete(nodeId)
			return
		}
		if (state.loading || state.pending) {
			return
		}
		if (activeLazyLoadCount >= MAX_CONCURRENT_LAZY_LOADS) {
			return
		}
		if (!shouldLoadLazyPlaceholder(state, cameraViewFrustum)) {
			if (!shouldLoadLazyPlaceholderForCollisionSource(state)) {
				return
			}
		}
		state.loading = true
		activeLazyLoadCount += 1
		const pending = loadActualAssetForPlaceholder(state)
			.catch((error) => {
				console.warn('[ScenePreview] Failed to load detailed mesh', error)
			})
			.finally(() => {
				state.loading = false
				activeLazyLoadCount = Math.max(0, activeLazyLoadCount - 1)
				state.pending = null
			})
		state.pending = pending
	})
}

function shouldLoadLazyPlaceholder(state: LazyPlaceholderState, frustum: THREE.Frustum): boolean {
	if (!camera) {
		return false
	}
	const object = state.placeholder
	if (!object.visible) {
		return false
	}
	const worldSphere = resolveWorldBoundingSphereForPlaceholder(state, object)
	if (!worldSphere) {
		return false
	}
	return frustum.intersectsSphere(worldSphere)
}

let scenePreviewCollisionSourceNodeIdSetDocument: SceneJsonExportDocument | null = null
let scenePreviewCollisionSourceNodeIdSet = new Set<string>()

function resolveScenePreviewCollisionSourceNodeIdSet(): Set<string> {
	const document = currentDocument
	if (document !== scenePreviewCollisionSourceNodeIdSetDocument) {
		scenePreviewCollisionSourceNodeIdSetDocument = document
		scenePreviewCollisionSourceNodeIdSet = new Set(collectGroundCollisionSourceNodeIds(document?.nodes))
	}
	return scenePreviewCollisionSourceNodeIdSet
}

/**
 * Nodes carrying a Ground Collision Source also load on Ground Anchor proximity, so a
 * distant preview camera cannot keep their collision meshes in the placeholder state.
 */
function shouldLoadLazyPlaceholderForCollisionSource(state: LazyPlaceholderState): boolean {
	if (!resolveScenePreviewCollisionSourceNodeIdSet().has(state.nodeId)) {
		return false
	}
	if (groundCollisionReferencePositions.length === 0) {
		return false
	}
	const worldSphere = resolveWorldBoundingSphereForPlaceholder(state, state.placeholder)
	if (!worldSphere) {
		return false
	}
	const radius = worldSphere.radius + MESH_COLLISION_ACTIVATION_RADIUS_METERS
	const radiusSq = radius * radius
	const centerX = worldSphere.center.x
	const centerZ = worldSphere.center.z
	return groundCollisionReferencePositions.some((position) => {
		const dx = position.x - centerX
		const dz = position.z - centerZ
		return dx * dx + dz * dz <= radiusSq
	})
}

function resolveWorldBoundingSphereForPlaceholder(state: LazyPlaceholderState, object: THREE.Object3D): THREE.Sphere | null {
	object.updateWorldMatrix(true, false)
	let baseSphere = state.boundingSphere ? state.boundingSphere.clone() : null
	const mesh = object as THREE.Mesh & { geometry?: THREE.BufferGeometry }
	const geometry = mesh.geometry as THREE.BufferGeometry | undefined
	if (!baseSphere && geometry) {
		if (!geometry.boundingSphere) {
			geometry.computeBoundingSphere()
		}
		if (geometry.boundingSphere) {
			baseSphere = geometry.boundingSphere.clone()
		}
	}
	if (baseSphere) {
		tempOutlineSphere.center.copy(baseSphere.center).applyMatrix4(object.matrixWorld)
		object.getWorldScale(tempOutlineScale)
		const maxScale = Math.max(tempOutlineScale.x, tempOutlineScale.y, tempOutlineScale.z)
		tempOutlineSphere.radius = baseSphere.radius * maxScale
		return tempOutlineSphere
	}
	const worldBox = tempBox.setFromObject(object)
	if (worldBox.isEmpty()) {
		return null
	}
	return worldBox.getBoundingSphere(tempOutlineSphere)
}

async function loadActualAssetForPlaceholder(state: LazyPlaceholderState): Promise<void> {
	const resourceCache = editorResourceCache
	const document = currentDocument
	if (!resourceCache || !document) {
		return
	}
	const node = resolveNodeById(state.nodeId)
	if (!node) {
		lazyPlaceholderStates.delete(state.nodeId)
		deferredInstancingNodeIds.delete(state.nodeId)
		return
	}
	if (deferredInstancingNodeIds.has(state.nodeId)) {
		const instanced = await applyDeferredInstancingForNode(state.nodeId)
		if (instanced) {
			state.loaded = true
			lazyPlaceholderStates.delete(state.nodeId)
			return
		}
		deferredInstancingNodeIds.delete(state.nodeId)
	}
	try {
		const detailed = await loadNodeObject(resourceCache, state.assetId, node.importMetadata ?? null)
		if (!detailed) {
			lazyPlaceholderStates.delete(state.nodeId)
			deferredInstancingNodeIds.delete(state.nodeId)
			return
		}
		detailed.position.set(0, 0, 0)

		prepareImportedObjectForPreview(detailed)
		const placeholder = state.placeholder
		const container = state.container ?? nodeObjectMap.get(state.nodeId) ?? null
		const metadata = { ...(placeholder.userData ?? {}), nodeId: state.nodeId } as Record<string, unknown>
		const lazyMetadata = { ...((metadata.lazyAsset as Record<string, unknown> | undefined) ?? {}) }
		detailed.userData = {
			...detailed.userData,
			...metadata,
			lazyAsset: {
				...lazyMetadata,
				placeholder: false,
				loaded: true,
			},
		}
		const parent = placeholder.parent
			?? (container && container !== placeholder ? container : null)
			?? rootGroup
		const insertIndex = parent ? parent.children.indexOf(placeholder) : -1
		if (parent) {
			parent.add(detailed)
			if (insertIndex >= 0) {
				parent.children.splice(parent.children.indexOf(detailed), 1)
				parent.children.splice(insertIndex, 0, detailed)
			}
		}

		if (!container || container === placeholder) {
			updateNodeProperties(detailed, node)
		} else {
			updateNodeProperties(container, node)
		}
		detailed.updateMatrixWorld(true)
		const existingObject = nodeObjectMap.get(state.nodeId)
		placeholder.parent?.remove(placeholder)
		disposeObjectResources(placeholder)
		if (!existingObject || existingObject === placeholder) {
			nodeObjectMap.delete(state.nodeId)
			clearInstancedLodRuntimeEntryCacheForNode(state.nodeId)
			registerSubtree(detailed)
		}
		state.loaded = true
		deferredInstancingNodeIds.delete(state.nodeId)
		lazyPlaceholderStates.delete(state.nodeId)
		refreshAnimations()
		refreshSkinRuntime()
		syncVehicleSubtreeInteractionLayers()
	} catch (error) {
		console.warn('[ScenePreview] Deferred asset load failed', error)
		lazyPlaceholderStates.delete(state.nodeId)
		deferredInstancingNodeIds.delete(state.nodeId)
	}
}

async function applyDeferredInstancingForNode(nodeId: string): Promise<boolean> {
	if (!deferredInstancingNodeIds.has(nodeId)) {
		return false
	}
	if (!currentDocument || !editorResourceCache || !rootGroup) {
		return false
	}
	const includeNodeIds = new Set<string>([nodeId])
	const pending = new Map<string, THREE.Object3D>()
	try {
		await prepareInstancedNodesForDocument(currentDocument, pending, editorResourceCache, {
			includeNodeIds,
		})
	} catch (error) {
		console.warn('[ScenePreview] Failed to prepare instanced node after lazy load', error)
		return false
	}
	if (!pending.size) {
		return false
	}
	const pendingParentIds = new Set<string>()
	pending.forEach((_object, id) => {
		const parentId = resolveParentNodeId(id)
		if (parentId && pending.has(parentId)) {
			pendingParentIds.add(id)
		}
	})
	const attachmentEntries = Array.from(pending.entries()).filter(([id]) => !pendingParentIds.has(id))
	let attached = false
	attachmentEntries.forEach(([id, object]) => {
		const parentId = resolveParentNodeId(id)
		let parentObject: THREE.Object3D | null = null
		if (parentId) {
			parentObject = nodeObjectMap.get(parentId) ?? null
		}
		if (!parentObject) {
			parentObject = rootGroup
		}
		if (!parentObject) {
			return
		}
		parentObject.add(object)
		registerSubtree(object, pending)
		attached = true
	})
	if (!attached) {
		return false
	}
	deferredInstancingNodeIds.delete(nodeId)
	return true
}

function prepareImportedObjectForPreview(object: THREE.Object3D): void {
	object.traverse((child) => {
		if (!(child instanceof THREE.Mesh)) {
			return
		}
		const mesh = child as THREE.Mesh & { material?: THREE.Material | THREE.Material[] }
		mesh.castShadow = true
		mesh.receiveShadow = true
		const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
		materials.forEach((material) => {
			if (!material) {
				return
			}
			const typed = material as THREE.Material & { side?: number }
			if (typeof typed.side !== 'undefined') {
				typed.side = THREE.DoubleSide
			}
			typed.needsUpdate = true
		})
	})
}

function rebindAnimationControllerForNode(nodeId: string, clipName: string | null): void {
	const node = resolveNodeById(nodeId)
	const component = node?.components?.[ANIMATION_COMPONENT_TYPE] as SceneNodeComponentState<AnimationComponentProps> | undefined
	const runtimeObject = nodeObjectMap.get(nodeId) ?? null
	if (!node || !component || component.enabled === false || !runtimeObject) {
		nodeAnimationRuntime.unregister(nodeId)
		return
	}
	const currentController = nodeAnimationRuntime.get(nodeId)
	const hasRequestedClip = !clipName
		|| currentController?.clips.some((clip) => clip.name === clipName)
	if (currentController?.mixer.getRoot() === runtimeObject && hasRequestedClip) {
		return
	}
	const animationProps = clampAnimationComponentProps(component.props)
	const externalClips: THREE.AnimationClip[] = []
	animationProps.animationAssetIds.forEach((assetId) => {
		collectCachedExternalAnimationClips(assetId).forEach((clip) => externalClips.push(clip))
	})
	nodeAnimationRuntime.sync({
		nodeId,
		sourceNodeId: nodeId,
		runtimeObject,
		externalClips,
		defaultClipName: animationProps.defaultClipName,
		autoplay: animationProps.autoplay,
		loop: animationProps.loop,
		timeScale: animationProps.timeScale,
	})
}

function refreshAnimations() {
	resetAnimationControllers()
	const missingExternalAssetIds = new Set<string>()

	previewNodeMap.forEach((node, nodeId) => {
		const component = node.components?.[ANIMATION_COMPONENT_TYPE] as SceneNodeComponentState<AnimationComponentProps> | undefined
		if (!component || component.enabled === false) {
			nodeAnimationRuntime.unregister(nodeId)
			return
		}
		const sourceNodeId = nodeId
		const runtimeObject = nodeObjectMap.get(sourceNodeId) ?? null
		const animationProps = clampAnimationComponentProps(component.props)
		const externalAssetIds = animationProps.animationAssetIds
		const externalClips: THREE.AnimationClip[] = []
		externalAssetIds.forEach((assetId) => {
			collectCachedExternalAnimationClips(assetId).forEach((clip) => externalClips.push(clip))
			if (!hasCachedExternalAnimationObject(assetId)) {
				missingExternalAssetIds.add(assetId)
			}
		})
		nodeAnimationRuntime.sync({
			nodeId,
			sourceNodeId,
			runtimeObject,
			externalClips,
			defaultClipName: animationProps.defaultClipName,
			autoplay: animationProps.autoplay,
			loop: animationProps.loop,
			timeScale: animationProps.timeScale,
		})
	})
	if (missingExternalAssetIds.size && editorResourceCache) {
		const resourceCache = editorResourceCache
		const requestedIds = Array.from(missingExternalAssetIds)
		void (async () => {
			await Promise.all(requestedIds.map((assetId) => (
				getOrLoadExternalAnimationObject(assetId, () => loadAssetObject(resourceCache, assetId))
			)))
			// 外部动画资产加载完成后重新同步，使外部 clip 进入对应动画节点的运行时。
			refreshAnimations()
		})()
	}
	refreshCharacterControllerAnimationRuntimeEntries()
	refreshCharacterPathFollowRuntimeEntries()

	nodeAnimationRuntime.listMixers().forEach((mixer) => {
		mixer.timeScale = isPlaying.value ? 1 : 0
	})
}

function refreshSkinRuntime() {
	const activeKeys = new Set<string>()
	const missingAssetIds = new Set<string>()

	previewNodeMap.forEach((node, nodeId) => {
		const component = node.components?.[SKIN_COMPONENT_TYPE] as SceneNodeComponentState<SkinComponentProps> | undefined
		if (!component || !component.id || component.enabled === false) {
			return
		}
		const key = `${nodeId}\u0001${component.id}`
		activeKeys.add(key)
		const props = clampSkinComponentProps(component.props)
		getMissingSkinAssetIds(props).forEach((assetId) => missingAssetIds.add(assetId))
		syncSkinRuntimeForNode({
			nodeId,
			componentId: component.id,
			runtimeObject: nodeObjectMap.get(nodeId) ?? null,
			props,
			loadAsset: (assetId) => (
				editorResourceCache ? loadAssetObject(editorResourceCache, assetId) : Promise.resolve(null)
			),
		})
	})
	cleanupInactiveSkinAttachments(activeKeys)

	if (missingAssetIds.size && editorResourceCache) {
		const resourceCache = editorResourceCache
		const requestedIds = Array.from(missingAssetIds)
		void (async () => {
			await Promise.all(requestedIds.map((assetId) => (
				getOrLoadSkinAsset(assetId, () => loadAssetObject(resourceCache, assetId))
			)))
			// 外部换装资产加载完成后重新同步，使槽位挂件进入对应角色节点。
			refreshSkinRuntime()
		})()
	}
}

function collectPendingObjects(root: THREE.Object3D): Map<string, THREE.Object3D> {
	const pendingObjects = new Map<string, THREE.Object3D>()
	root.traverse((object) => {
		const nodeId = object.userData?.nodeId as string | undefined
		if (nodeId) {
			pendingObjects.set(nodeId, object)
		}
	})
	return pendingObjects
}

function resolveInstancingSkipNodeIds(pendingObjects: Map<string, THREE.Object3D>): Set<string> | null {
	if (!lazyLoadMeshesEnabled) {
		return null
	}
	const skipIds = new Set<string>()
	pendingObjects.forEach((object, nodeId) => {
		const placeholderObject = findLazyPlaceholderForNode(object, nodeId)
		const lazyData = placeholderObject?.userData?.lazyAsset as LazyAssetMetadata
		if (lazyData?.placeholder) {
			skipIds.add(nodeId)
		}
	})
	return skipIds.size ? skipIds : null
}

function attachBuiltRootToPreview(
	previewRoot: THREE.Object3D,
	builtRoot: THREE.Object3D,
	pendingObjects: Map<string, THREE.Object3D>,
): void {
	while (builtRoot.children.length) {
		const child = builtRoot.children.shift()
		if (!child) {
			continue
		}
		previewRoot.add(child)
		registerSubtree(child, pendingObjects)
	}
}

function isTopLevelSourceAssetNode(node: SceneNode): boolean {
	const sourceAssetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : ''
	if (!sourceAssetId) {
		return false
	}
	const visited = new Set<string>()
	let parentId = resolveParentNodeId(node.id)
	while (parentId && !visited.has(parentId)) {
		visited.add(parentId)
		const parent = resolveNodeById(parentId)
		const parentSourceAssetId = typeof parent?.sourceAssetId === 'string'
			? parent.sourceAssetId.trim()
			: ''
		if (parentSourceAssetId === sourceAssetId) {
			return false
		}
		parentId = resolveParentNodeId(parentId)
	}
	return true
}

/**
 * 导入的大尺度资源没有 proceduralLandscape 组件来下发雾尺度。按顶层资源根的
 * 世界水平对角线自动拟合视距，方向变化时仍能覆盖斜向远景。
 */
function applySceneSourceAssetViewDistanceScale(
	document: SceneJsonExportDocument,
	hasProceduralLandscape: boolean,
): number {
	if (hasProceduralLandscape) {
		return 1
	}
	let maxHorizontalDiagonal = 0
	document.nodes.forEach((node) => {
		if (!isTopLevelSourceAssetNode(node)) {
			return
		}
		const object = nodeObjectMap.get(node.id) ?? null
		if (!object) {
			return
		}
		sourceAssetViewDistanceBoundsScratch.setFromObject(object)
		if (sourceAssetViewDistanceBoundsScratch.isEmpty()) {
			return
		}
		sourceAssetViewDistanceBoundsScratch.getSize(sourceAssetViewDistanceSizeScratch)
		maxHorizontalDiagonal = Math.max(
			maxHorizontalDiagonal,
			Math.hypot(sourceAssetViewDistanceSizeScratch.x, sourceAssetViewDistanceSizeScratch.z),
		)
	})
	const scale = resolveSceneViewDistanceScale(maxHorizontalDiagonal)
	setSlowroadsSceneViewDistanceScale(scale)
	return scale
}

async function applyInitialDocumentGraph(
	document: SceneJsonExportDocument,
	previewRoot: THREE.Object3D,
	builtRoot: THREE.Object3D,
	pendingObjects: Map<string, THREE.Object3D>,
	resourceCache: ResourceCache | null,
	environmentSettings: EnvironmentSettings,
): Promise<void> {
	disposeScene({ preservePreviewNodeMap: true })
	currentDocument = document
	latestControlNodeRestoreSnapshot = null
	refreshScenePreviewMultiuserContext(document)
	attachBuiltRootToPreview(previewRoot, builtRoot, pendingObjects)
	setSceneInitState({
		stage: 'syncingPhysics',
		label: 'Syncing physics...',
		stagePercent: 0,
		currentIndex: 0,
		currentTotal: 3,
		active: true,
	})

	applyPhysicsEnvironmentSettings(document.environment ?? DEFAULT_ENVIRONMENT_SETTINGS)
	const landscapeNodeIds = collectActiveProceduralLandscapeNodeIds(document.nodes)
	previewRoot.updateMatrixWorld(true)
	applySceneSourceAssetViewDistanceScale(document, landscapeNodeIds.length > 0)
	landscapeBuildPumpActive = landscapeNodeIds.length > 0
	const landscapeBuildPump = landscapeNodeIds.length > 0
		? window.setInterval(() => {
			previewComponentManager.update(1 / 60, {
				types: PROCEDURAL_LANDSCAPE_UPDATE_TYPES,
			})
		}, 16)
		: null
	try {
		await syncPhysicsBodiesForDocument(document, (progress) => {
			setSceneInitState({
				stage: 'syncingPhysics',
				label: progress.detail || 'Syncing physics...',
				stagePercent: progress.percent,
				currentIndex: progress.currentIndex ?? 0,
				currentTotal: progress.currentTotal ?? 0,
				active: true,
			})
		})
	} finally {
		landscapeBuildPumpActive = false
		if (landscapeBuildPump !== null) {
			window.clearInterval(landscapeBuildPump)
		}
	}
	await syncGroundCache(document)
	// (instancing trace removed)
	setSceneInitState({
		stage: 'syncingScatter',
		label: 'Syncing terrain scatter...',
		stagePercent: 0,
		currentIndex: 0,
		currentTotal: 3,
		active: true,
	})
	await syncTerrainScatterInstances(document, resourceCache, (progress) => {
		setSceneInitState({
			stage: 'syncingScatter',
			label: 'Syncing terrain scatter...',
			stagePercent: progress.percent,
			currentIndex: progress.currentIndex ?? 0,
			currentTotal: progress.currentTotal ?? 0,
			active: true,
		})
	})
	refreshAnimations()
	refreshSkinRuntime()
	initializeLazyPlaceholders(document)
	const protagonistCameraActive = !vehicleDriveState.active
	syncProtagonistCameraPose({ force: true, applyToCamera: protagonistCameraActive })
	ensureSlowroadsEnvironmentRuntime()
	void applyEnvironmentSettingsToScene(environmentSettings)
	slowroadsEnvironment?.update(0)
	applyRendererShadowSetting()
}

function resolveScenePreviewDeviceProfileId(document: SceneJsonExportDocument): string | null {
	const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { deviceMemory?: number } : null
	const userAgent = nav?.userAgent ?? ''
	const platform = resolveDeviceAdaptationPlatform(nav?.platform, userAgent, 'h5')
	const memoryMb = Number.isFinite(nav?.deviceMemory) && (nav?.deviceMemory ?? 0) > 0
		? (nav?.deviceMemory ?? 0) * 1024
		: null
	const cpuCores = Number.isFinite(nav?.hardwareConcurrency) && (nav?.hardwareConcurrency ?? 0) > 0
		? nav?.hardwareConcurrency ?? null
		: null
	const systemVersion = userAgent.match(/(?:OS |Android )([\d._]+)/i)?.[1]?.replace(/_/g, '.') ?? null
	let maxTextureSize: number | null = null
	try {
		const gl = renderer?.getContext()
		const reportedSize = gl?.getParameter(gl.MAX_TEXTURE_SIZE)
		maxTextureSize = Number.isFinite(reportedSize) && reportedSize > 0 ? reportedSize : null
	} catch {
		maxTextureSize = null
	}
	const profile = resolveDeviceAdaptationProfile(document.deviceAdaptation, {
		platform,
		memoryMb,
		cpuCores,
		benchmarkLevel: null,
		maxTextureSize,
		systemVersion,
	})
	return profile?.id ?? null
}

async function updateScene(document: SceneJsonExportDocument) {
	clearPreviewTestInput()
	previewTraceCaptureUntilMs = 0
	previewPerformanceMonitor.reset()
	scenePreviewDriveBindingsReady.value = false
	guideWaypointMenuRefreshSignature = ''
	closeGuideWaypointMenu()
	guideWaypointMenuItems.value = []
	activeCharacterAutoTourNodeIds.clear()
	characterPlayerControlNodeIdOverride.value = null
	resetAssetResolutionCaches()
	releaseTerrainScatterInstances()
	resetProtagonistPoseState()
	resetCharacterFollowCameraState()
	clearRuntimePrefabPreviewRoots()
	await syncScenePreviewGroundChunkManifest(document)
	await hydrateScenePreviewCompiledGroundPackage(document)

	refreshResourceAssetInfo(document)
	refreshScenePreviewMultiuserContext(document)
	disposeSkyResources()
	if (renderer) {
		renderer.toneMappingExposure = DEFAULT_TONE_MAPPING_EXPOSURE
	}
	previewEnvironmentSwitchToken += 1
	previewEnvironmentSwitchPhase.value = 'idle'
	previewEnvironmentSwitchProgress.value = 0
	previewEnvironmentSwitchNotice.value = ''
	previewEnvironmentMenu.value = null
	const environmentSettings = resolvePreviewRuntimeEnvironment(document)
	syncPreviewEnvironmentControlState(environmentSettings)
	currentScenePreviewEnvironmentSettings = cloneEnvironmentSettings(environmentSettings)
	currentSlowroadsEnvironmentState = {
		season: environmentSettings.slowroads.season,
		timeOfDay: environmentSettings.slowroads.timeOfDay,
		weather: environmentSettings.slowroads.weather,
	}
	previewComponentManager.setFrameState({
		cameraWorldPosition: null,
		environment: currentSlowroadsEnvironmentState,
	})
	activeScenePreviewDeviceProfileId = resolveScenePreviewDeviceProfileId(document)
	lazyLoadMeshesEnabled = document.lazyLoadMeshes !== false
	deferredInstancingNodeIds.clear()
	if (!scene || !rootGroup) {
		return
	}

	const previewRoot = rootGroup
	resourceProgress.active = true
	resourceProgress.loaded = 0
	resourceProgress.total = 0
	resourceProgress.loadedBytes = 0
	resourceProgress.totalBytes = 0
	resourceProgress.label = 'Preparing resources...'
	resourceProgressItems.value = []
	setSceneInitState({
		stage: 'preparing',
		label: 'Preparing runtime resources...',
		stagePercent: 0,
		currentIndex: 0,
		currentTotal: 1,
		active: true,
	})

	let graphResult: Awaited<ReturnType<typeof buildSceneGraph>> | null = null
	let resourceCache: ResourceCache | null = null
	try {
		const localAssetOverrides = await buildPreviewLocalAssetOverrides(document)
		const buildOptions: SceneGraphBuildOptions = {
			serverAssetBaseUrl: readServerDownloadBaseUrl(),
			deviceProfileId: activeScenePreviewDeviceProfileId,
			renderGuideRouteVisuals: false,
			houseRigEnvironmentMap: resolveHouseRigEnvironmentMap(),
			onProgress: (info) => {
				resourceProgress.total = info.total
				resourceProgress.loaded = info.loaded
				if (typeof info.bytesTotal === 'number' && Number.isFinite(info.bytesTotal) && info.bytesTotal > 0) {
					resourceProgress.totalBytes = info.bytesTotal
				}
				if (typeof info.bytesLoaded === 'number' && Number.isFinite(info.bytesLoaded) && info.bytesLoaded >= 0) {
					resourceProgress.loadedBytes = info.bytesLoaded
				}
				resourceProgress.label = info.message || (info.assetId ? `Loading ${info.assetId}` : '')
				setSceneInitState({
					stage: 'building',
					label: 'Building scene graph...',
					stagePercent: info.total > 0
						? (info.loaded / info.total) * 100
						: resourceProgress.totalBytes > 0
							? (resourceProgress.loadedBytes / Math.max(resourceProgress.totalBytes, 1)) * 100
							: 0,
					currentIndex: info.loaded,
					currentTotal: info.total,
					active: true,
				})
				updateResourceProgressDetails(info)
				const stillLoadingByCount = info.total > 0 && info.loaded < info.total
				const stillLoadingByBytes = resourceProgress.totalBytes > 0 && resourceProgress.loadedBytes < resourceProgress.totalBytes
				resourceProgress.active = stillLoadingByCount || stillLoadingByBytes
			},
			materialFactoryOptions: {
				hdrLoader: rgbeLoader,
			},
		}
		const mergedAssetOverrides = mergePreviewAssetOverrides(
			activeScenePackageAssetOverrides,
			Object.keys(localAssetOverrides).length ? localAssetOverrides : undefined,
		)
		if (mergedAssetOverrides) {
			buildOptions.assetOverrides = mergedAssetOverrides
		}
		resourceCache = ensureEditorResourceCache(document, buildOptions)
		graphResult = await buildSceneGraph(document, resourceCache, buildOptions)
	} finally {
		resourceProgress.active = false
		if (resourceProgress.totalBytes > 0) {
			resourceProgress.loadedBytes = resourceProgress.totalBytes
		}
		resourceProgress.label = ''
		resourceProgressItems.value = []
	}
	if (!graphResult) {
		return
	}
	const { root, warnings } = graphResult
	// (instancing trace removed)
	warningMessages.value = warnings
	dismissBehaviorAlert()
	resetBehaviorRuntime()
	previewComponentManager.reset()
	try {
		setSceneInitState({
			stage: 'mounting',
			label: 'Mounting preview scene...',
			stagePercent: 0,
			currentIndex: 0,
			currentTotal: 5,
			active: true,
		})
		rebuildPreviewNodeMap(document)
		await yieldToMainThread()
		refreshBehaviorProximityCandidates()
		setSceneInitState({
			stage: 'mounting',
			label: 'Mounting preview scene...',
			stagePercent: 22,
			currentIndex: 1,
			currentTotal: 5,
			active: true,
		})
		await yieldToMainThread()

		const pendingObjects = collectPendingObjects(root)
		const instancingSkipNodeIds = resolveInstancingSkipNodeIds(pendingObjects)
		instancingSkipNodeIds?.forEach((nodeId) => {
			if (canNodeUseRuntimeModelInstancing(resolveNodeById(nodeId))) {
				deferredInstancingNodeIds.add(nodeId)
			}
		})
		if (resourceCache) {
			await prepareInstancedNodesForDocument(document, pendingObjects, resourceCache, {
				skipNodeIds: instancingSkipNodeIds ?? undefined,
			})
		}
		setSceneInitState({
			stage: 'syncingPhysics',
			label: 'Syncing physics...',
			stagePercent: 0,
			currentIndex: 0,
			currentTotal: 3,
			active: true,
		})
		await yieldToMainThread()
		await applyInitialDocumentGraph(
			document,
			previewRoot,
			root,
			pendingObjects,
			resourceCache,
			environmentSettings,
		)
		// Non-lazy/real model nodes are removed from the built graph during initial
		// instancing; attach the generated instanced proxies now so they are not lost.
		if (pendingObjects.size) {
			const pendingParentIds = new Set<string>()
			pendingObjects.forEach((_object, nodeId) => {
				const parentId = resolveParentNodeId(nodeId)
				if (parentId && pendingObjects.has(parentId)) {
					pendingParentIds.add(nodeId)
				}
			})
			const proxyEntries = Array.from(pendingObjects.entries()).filter(([nodeId]) => !pendingParentIds.has(nodeId))
			proxyEntries.forEach(([nodeId, proxy]) => {
				const parentId = resolveParentNodeId(nodeId)
				const parentObject = parentId ? (nodeObjectMap.get(parentId) ?? null) : rootGroup
				const targetParent = parentObject ?? rootGroup
				if (!targetParent) {
					return
				}
				targetParent.add(proxy)
				registerSubtree(proxy, pendingObjects)
			})
			// Initial physics synchronization runs before deferred instancing proxies
			// are reattached. Rebuild once more so static Rigidbody proxies can supply
			// character collision geometry for nodes that no longer own render meshes.
			rebuildNonPhysicsCharacterCollisionWorld()
		}
		scenePreviewDriveBindingsReady.value = true
		guideWaypointMenuContextRevision.value += 1
		await refreshGuideWaypointMenuDestinations(true)
		syncVehicleSubtreeInteractionLayers()
		applyPreviewNominateOverrides()
		activatePendingDefaultSteerDriveIfNeeded()
		setSceneInitState({
			stage: 'ready',
			label: 'Scene ready',
			stagePercent: 100,
			currentIndex: 1,
			currentTotal: 1,
			active: false,
		})
	} catch (error) {
		setSceneInitState({
			stage: 'error',
			label: 'Scene initialization failed',
			stagePercent: 0,
			currentIndex: 0,
			currentTotal: 1,
			active: false,
		})
		throw error
	}
}

function buildPreviewPhysicsRuntimeState(): HarmonyPreviewPhysicsRuntimeState {
	return {
		bodyCount:
			physicsBridgeBodyTypeCounts.static
			+ physicsBridgeBodyTypeCounts.dynamic
			+ physicsBridgeBodyTypeCounts.kinematic,
		staticBodyCount: physicsBridgeBodyTypeCounts.static,
		dynamicBodyCount: physicsBridgeBodyTypeCounts.dynamic,
		kinematicBodyCount: physicsBridgeBodyTypeCounts.kinematic,
		vehicleCount: physicsBridgeVehicleIdByNodeId.size,
		characterCount: physicsBridgeCharacterIdByNodeId.size,
		needsStep: physicsBridgeNeedsStep(),
		pending: Boolean(physicsBridgeStepPromise),
		lastStepMs: lastPhysicsBridgeStepMs,
	}
}

function buildPreviewPerformanceSnapshot(): HarmonyPreviewPerformanceSnapshot {
	const frame = previewPerformanceMonitor.getFrameSummary()
	const phases = previewPerformanceMonitor.getPhaseTimes()
	const counts = {
		objectCount: 0,
		meshCount: 0,
		instancedMeshCount: 0,
		instancedInstanceCount: 0,
	}
	rootGroup?.traverse((object) => {
		counts.objectCount += 1
		const mesh = object as THREE.Mesh & { isInstancedMesh?: boolean; count?: number }
		if (mesh.isMesh === true) {
			counts.meshCount += 1
		}
		if (mesh.isInstancedMesh === true) {
			counts.instancedMeshCount += 1
			counts.instancedInstanceCount += Math.max(0, Math.trunc(mesh.count ?? 0))
		}
	})
	const eligibleInstancingNodes = currentDocument
		? Array.from(collectRuntimeModelNodesByAssetId(currentDocument.nodes ?? []).values())
			.reduce((total, nodes) => total + nodes.length, 0)
		: 0
	const rendererSize = new THREE.Vector2()
	renderer?.getSize(rendererSize)
	const rendererInfo = renderer?.info
	return {
		available: Boolean(renderer && rootGroup),
		timestamp: new Date().toISOString(),
		sampleCount: frame.sampleCount,
		fps: frame.fps,
		frame: frame.frame,
		render: {
			calls: rendererInfo?.render?.calls ?? 0,
			triangles: rendererInfo?.render?.triangles ?? 0,
			points: rendererInfo?.render?.points ?? 0,
			lines: rendererInfo?.render?.lines ?? 0,
			geometries: rendererInfo?.memory?.geometries ?? 0,
			textures: rendererInfo?.memory?.textures ?? 0,
			width: Math.max(0, Math.round(rendererSize.x * (renderer?.getPixelRatio() ?? 1))),
			height: Math.max(0, Math.round(rendererSize.y * (renderer?.getPixelRatio() ?? 1))),
			pixelRatio: renderer?.getPixelRatio() ?? 1,
		},
		scene: {
			...counts,
			modelInstancingEligibleNodeCount: eligibleInstancingNodes,
		},
		simulation: {
			playing: isPlaying.value,
			physicsEnabled: physicsEnvironmentEnabled.value,
			physicsNeedsStep: physicsBridgeNeedsStep(),
			physicsPending: Boolean(physicsBridgeStepPromise),
			totalMs: phases.simulation,
			componentMs: phases.component,
			characterMs: phases.character,
			animationMs: phases.animation,
			footIKMs: phases.footIK,
			cameraSystemsMs: phases.cameraSystems,
			physicsStepMs: phases.physicsStep,
			renderMs: phases.render,
		},
		physics: buildPreviewPhysicsRuntimeState(),
	}
}

function buildCameraRecoveryDebugState(): Record<string, unknown> {
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	const bindingNodeId = controlledNodeId
		? resolveCharacterControllerBindingNodeId(controlledNodeId)
		: null
	const motionNodeId = bindingNodeId ?? controlledNodeId
	const controlledObject = motionNodeId ? nodeObjectMap.get(motionNodeId) ?? null : null
	const activeCamera = camera
	const cameraPosition = activeCamera?.getWorldPosition(new THREE.Vector3()) ?? null
	const cameraForward = activeCamera?.getWorldDirection(new THREE.Vector3()) ?? null
	const cameraQuaternion = activeCamera?.getWorldQuaternion(new THREE.Quaternion()) ?? null
	const characterPosition = controlledObject?.getWorldPosition(new THREE.Vector3()) ?? null
	const animationNodeId = controlledNodeId
		? resolveDefaultControlledCharacterComponentProps()?.targetNodeId ?? controlledNodeId
		: null
	return {
		nowMs: Math.round(performance.now() * 10) / 10,
		controlledNodeId,
		bindingNodeId,
		animationClip: animationNodeId
			? nodeAnimationRuntime.get(animationNodeId)?.activeClipName ?? null
			: null,
		characterControlLocked: characterControlLocked.value,
		characterPoseLocked: controlledNodeId
			? characterPoseLockRuntime.isNodeLocked(controlledNodeId)
			: null,
		characterCameraMode: characterCameraMode.value,
		vehicleDriveActive: vehicleDriveState.active,
		watchCameraLocked: isWatchCameraLocked(),
		cameraLookTweenActive: Boolean(activeCameraLookTween),
		nodeReferencePoseHeld: cameraNodeReferencePoseHeld,
		nodeReferenceTargetNodeId: cameraNodeReferenceTargetNodeId,
		cameraShotActive: Boolean(activeCameraShotRuntime),
		cameraShotFinalPoseHeld: cameraShotFinalPoseHeld,
		followNodeId: characterCameraFollowNodeId,
		followStateInitialized: characterFollowCameraState.initialized,
		lastFollowUpdate: { ...lastCharacterFollowCameraUpdate },
		cameraPosition: cameraPosition
			? { x: cameraPosition.x, y: cameraPosition.y, z: cameraPosition.z }
			: null,
		cameraQuaternion: cameraQuaternion
			? {
					x: cameraQuaternion.x,
					y: cameraQuaternion.y,
					z: cameraQuaternion.z,
					w: cameraQuaternion.w,
				}
			: null,
		cameraForward: cameraForward
			? { x: cameraForward.x, y: cameraForward.y, z: cameraForward.z }
			: null,
		controlsTarget: mapControls
			? { x: mapControls.target.x, y: mapControls.target.y, z: mapControls.target.z }
			: null,
		controlsEnabled: mapControls?.enabled ?? null,
		characterPosition: characterPosition
			? { x: characterPosition.x, y: characterPosition.y, z: characterPosition.z }
			: null,
	}
}

function buildPreviewRuntimeState(): HarmonyPreviewRuntimeState {
	const activeCamera = camera
	const controlledNodeId = resolveDefaultControlledCharacterNodeId()
	const controlledNode = controlledNodeId ? resolveNodeById(controlledNodeId) : null
	const bindingNodeId = controlledNodeId
		? resolveCharacterControllerBindingNodeId(controlledNodeId)
		: null
	const motionNodeId = bindingNodeId ?? controlledNodeId
	const controlledObject = motionNodeId ? nodeObjectMap.get(motionNodeId) ?? null : null
	const kinematicState = motionNodeId
		? nonPhysicsCharacterStates.get(motionNodeId)
			?? nonPhysicsCharacterStates.get(controlledNodeId ?? '')
			?? null
		: null

	let cameraState: HarmonyPreviewRuntimeState['camera'] = null
	if (activeCamera) {
		activeCamera.updateMatrixWorld(true)
		const position = activeCamera.getWorldPosition(new THREE.Vector3())
		const quaternion = activeCamera.getWorldQuaternion(new THREE.Quaternion())
		const forward = activeCamera.getWorldDirection(new THREE.Vector3())
			const target = mapControls?.target.clone()
			?? position.clone().addScaledVector(forward, 10)
		cameraState = {
			position: { x: position.x, y: position.y, z: position.z },
			quaternion: {
				x: quaternion.x,
				y: quaternion.y,
				z: quaternion.z,
				w: quaternion.w,
			},
			target: { x: target.x, y: target.y, z: target.z },
			forward: { x: forward.x, y: forward.y, z: forward.z },
			fov: activeCamera.fov,
			near: activeCamera.near,
			far: activeCamera.far,
		}
	}

	const controlledProps = controlledNodeId
		? resolveDefaultControlledCharacterComponentProps()
		: null
	const characterAnimationNodeId = controlledProps?.targetNodeId ?? controlledNodeId
	const characterAnimationController = characterAnimationNodeId
		? nodeAnimationRuntime.get(characterAnimationNodeId)
		: null
	const characterAnimationState: HarmonyPreviewRuntimeState['animation'] = controlledNodeId
		? {
				controllerRegistered: characterControllerAnimationRuntime.has(controlledNodeId),
				animationNodeId: characterAnimationNodeId,
				activeClipName: characterAnimationController?.activeClipName ?? null,
				availableClipNames: characterAnimationController?.clips
					.map((clip) => clip.name)
					.filter((name) => name.trim().length > 0) ?? [],
				movementMagnitude: resolveCharacterControlMovementMagnitude(
					characterAuthorityInput.moveX,
					characterAuthorityInput.moveZ,
				),
				desiredYawRad: characterDesiredInputYaw,
			}
		: null

	let controlledCharacter: HarmonyPreviewRuntimeState['controlledCharacter'] = null
	if (controlledNodeId) {
		const objectPosition = controlledObject
			? controlledObject.getWorldPosition(new THREE.Vector3())
			: null
		const objectQuaternion = controlledObject
			? controlledObject.getWorldQuaternion(new THREE.Quaternion())
			: null
		const authority = kinematicState
			? 'kinematic-player'
			: (
					physicsBridgeCharacterIdByNodeId.has(controlledNodeId)
					|| (bindingNodeId ? physicsBridgeCharacterIdByNodeId.has(bindingNodeId) : false)
					? 'physics'
					: 'unavailable'
				)
		controlledCharacter = {
			nodeId: controlledNodeId,
			name: controlledNode?.name ?? null,
			bindingNodeId,
			authority,
			controlLocked: characterControlLocked.value,
			orientationOverrideActive: hasCharacterExactWorldOrientationOverride(controlledNodeId),
			objectPosition: objectPosition
				? { x: objectPosition.x, y: objectPosition.y, z: objectPosition.z }
				: null,
			objectQuaternion: objectQuaternion
				? {
						x: objectQuaternion.x,
						y: objectQuaternion.y,
						z: objectQuaternion.z,
						w: objectQuaternion.w,
					}
				: null,
			kinematic: kinematicState
				? {
						position: (() => {
							const position = kinematicState.object.getWorldPosition(new THREE.Vector3())
							return { x: position.x, y: position.y, z: position.z }
						})(),
						quaternion: (() => {
							const quaternion = kinematicState.object.getWorldQuaternion(new THREE.Quaternion())
							return {
								x: quaternion.x,
								y: quaternion.y,
								z: quaternion.z,
								w: quaternion.w,
							}
						})(),
						velocity: {
							x: kinematicState.velocity.x,
							y: kinematicState.velocity.y,
							z: kinematicState.velocity.z,
						},
						grounded: kinematicState.grounded,
						groundNormal: kinematicState.hasGroundNormal
							? {
									x: kinematicState.groundNormal.x,
									y: kinematicState.groundNormal.y,
									z: kinematicState.groundNormal.z,
								}
							: null,
						lastCollisionCount: kinematicState.lastCollisionCount,
						lastGroundProbeDistance: kinematicState.lastGroundProbeDistance,
						lastGroundProbePointY: kinematicState.lastGroundProbePointY,
						lastGroundProbeNodeId: kinematicState.lastGroundProbeNodeId,
						lastGroundProbeMeshName: kinematicState.lastGroundProbeMeshName,
						lastGroundProbeNormalY: kinematicState.lastGroundProbeNormalY,
						lastVerticalCorrection: kinematicState.lastVerticalCorrection,
						yawRad: kinematicState.yaw,
						lastYawErrorRad: kinematicState.lastYawErrorRad,
						lastYawAlpha: kinematicState.lastYawAlpha,
						steeringProfile: kinematicState.steeringProfile,
					}
				: null,
		}
	}
	const collisionStats = nonPhysicsCollisionWorld.getStats()
	const physicsState = buildPreviewPhysicsRuntimeState()
	let vehicleCameraFollow: HarmonyPreviewRuntimeState['vehicleCameraFollow'] = null
	const vehicleComfortSource = vehicleDriveState.active
		? {
				mode: 'manual-drive' as const,
				nodeId: vehicleDriveState.nodeId ?? null,
				state: vehicleDriveController.getFollowCameraComfortState(),
			}
		: autoTourFollowNodeId.value
			? {
					mode: 'auto-tour' as const,
					nodeId: autoTourFollowNodeId.value,
					state: autoTourVehicleFollowCamera.comfortState,
				}
			: null
	if (vehicleComfortSource) {
		const state = vehicleComfortSource.state
		vehicleCameraFollow = {
			mode: vehicleComfortSource.mode,
			nodeId: vehicleComfortSource.nodeId,
			comfortEnabled: state.enabled,
			initialized: state.initialized,
			rawAnchorWorld: {
				x: state.rawAnchorWorld.x,
				y: state.rawAnchorWorld.y,
				z: state.rawAnchorWorld.z,
			},
			rawForwardWorld: {
				x: state.rawForwardWorld.x,
				y: state.rawForwardWorld.y,
				z: state.rawForwardWorld.z,
			},
			comfortAnchorWorld: {
				x: state.anchorWorld.x,
				y: state.anchorWorld.y,
				z: state.anchorWorld.z,
			},
			comfortForwardWorld: {
				x: state.forwardWorld.x,
				y: state.forwardWorld.y,
				z: state.forwardWorld.z,
			},
			rawPitchRadians: state.rawPitchRadians,
			comfortPitchRadians: state.pitchRadians,
			verticalRateMps: state.verticalRateMps,
			pitchRateRadPerSec: state.pitchRateRadPerSec,
			altitudeSnapCount: state.altitudeSnapCount,
			pitchSnapCount: state.pitchSnapCount,
		}
	}
	const collisionDiagnostics = lastKinematicVehicleCollisionDiagnostics
	const vehicleCollision: HarmonyPreviewRuntimeState['vehicleCollision'] =
		collisionDiagnostics.sequence > 0
			? {
					sequence: collisionDiagnostics.sequence,
					ageMs: Math.max(0, performance.now() - collisionDiagnostics.timeMs),
					blocked: collisionDiagnostics.blocked,
					capsuleRadius: collisionDiagnostics.capsuleRadius,
					capsuleHalfSegmentLength: collisionDiagnostics.capsuleHalfSegmentLength,
					fromPosition: {
						x: collisionDiagnostics.fromPosition.x,
						y: collisionDiagnostics.fromPosition.y,
						z: collisionDiagnostics.fromPosition.z,
					},
					proposedPosition: {
						x: collisionDiagnostics.proposedPosition.x,
						y: collisionDiagnostics.proposedPosition.y,
						z: collisionDiagnostics.proposedPosition.z,
					},
					resolvedPosition: {
						x: collisionDiagnostics.resolvedPosition.x,
						y: collisionDiagnostics.resolvedPosition.y,
						z: collisionDiagnostics.resolvedPosition.z,
					},
					hits: collisionDiagnostics.hits.map((hit) => ({
						meshName: hit.meshName,
						meshUuid: hit.meshUuid,
						path: hit.path.slice(),
						normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
						depth: hit.depth,
					})),
				}
			: null
	const kinematicBlock = vehicleDriveController.getLastKinematicMotionBlock()
	const vehicleKinematicBlock: HarmonyPreviewRuntimeState['vehicleKinematicBlock'] =
		kinematicBlock
			? {
					supported: kinematicBlock.supported,
					blocked: kinematicBlock.blocked,
					slopeFactor: kinematicBlock.slopeFactor,
					reason: kinematicBlock.blockReason,
					supportHeightDelta: kinematicBlock.blockDetails?.supportHeightDelta ?? null,
					maximumContinuousDelta: kinematicBlock.blockDetails?.maximumContinuousDelta ?? null,
					horizontalTravel: kinematicBlock.blockDetails?.horizontalTravel ?? null,
					supportProbeCount: kinematicBlock.blockDetails?.supportProbeCount ?? null,
					supportSamples: (kinematicBlock.blockDetails?.supportSamples ?? []).map((sample) => ({
						kind: sample.kind,
						nodeId: sample.nodeId,
						height: sample.height,
						normalY: sample.normalY,
					})),
				}
			: null

	return {
		available: Boolean(renderer && rootGroup),
		timestamp: new Date().toISOString(),
		sceneId: currentDocument?.id ?? null,
		snapshotRevision: lastSnapshotRevision,
		sceneUpdatedAt: currentDocument?.updatedAt ?? null,
		renderReady: Boolean(renderer && rootGroup),
		playing: isPlaying.value,
		physicsEnabled: physicsEnvironmentEnabled.value,
		physicsBridgeLoaded: physicsBridgeSceneLoaded,
		physics: physicsState,
		performance: buildPreviewPerformanceSnapshot(),
		controlledCharacter,
		input: {
			moveX: characterAuthorityInput.moveX,
			moveZ: characterAuthorityInput.moveZ,
			turn: characterAuthorityInput.turn,
			jump: characterAuthorityInput.jump,
			gait: characterAuthorityInput.gait,
			crouch: characterAuthorityInput.crouch,
			interact: characterAuthorityInput.interact,
			desiredYawRad: characterDesiredInputYaw,
			keyboard: {
				forward: characterKeyState.forward,
				backward: characterKeyState.backward,
				left: characterKeyState.left,
				right: characterKeyState.right,
				run: characterKeyState.run,
			},
			characterPadActive: characterPadInput.active,
			gameplayInputBlocked: gameplayInputBlocked.value,
			watchActive: watchExclusiveUiActive.value,
			vehicleDriveActive: vehicleDriveState.active,
		},
		animation: characterAnimationState,
		camera: cameraState,
		vehicleCameraFollow,
		vehicleCollision,
		vehicleKinematicBlock,
		cameraDebugLog: cameraDebugLog.map((entry) => ({
			...entry,
			data: { ...entry.data },
		})),
		collision: {
			kinematicMeshCount: nonPhysicsCollisionWorld.meshCount(),
			candidateMeshCount: collisionStats.candidateMeshes,
			bvhCount: collisionStats.bvhCount,
			lastResolveMs: collisionStats.lastResolveMs,
			lastProbeGroundMs: collisionStats.lastProbeGroundMs,
			groundSamples: collisionStats.groundSamples,
			groundCacheHits: collisionStats.groundCacheHits,
			...nonPhysicsCollisionTrace.snapshot(),
		},
	}
}

function buildPreviewDebugState(): HarmonyPreviewDebugState {
	return {
		traceCaptureRemainingMs: Math.max(0, previewTraceCaptureUntilMs - performance.now()),
		rendererStats: isRendererDebugVisible.value,
		instancingStats: isInstancingDebugVisible.value,
		runtimeBudget: isRuntimeBudgetPanelVisible.value,
		groundStreamingStats: isGroundChunkStatsVisible.value,
		meshCollisionStats: isMeshCollisionDebugVisible.value,
		physicsCollisionDebug: isPhysicsCollisionDebugVisible.value,
	}
}

function clampPreviewInput(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value)
		? THREE.MathUtils.clamp(value, -1, 1)
		: 0
}

function handlePreviewControlRequest(
	request: HarmonyPreviewControlRequest,
): HarmonyPreviewControlResult {
	if (![
		'play',
		'pause',
		'set_input',
		'clear_input',
		'set_vehicle_input',
		'clear_vehicle_input',
		'set_debug',
		'capture_trace',
	].includes(request.action)) {
		throw new Error(`Unsupported Preview control action: ${String(request.action)}`)
	}
	const beforeDebug = buildPreviewDebugState()
	const beforePlaying = isPlaying.value
	const durationMs = THREE.MathUtils.clamp(Number(request.durationMs) || 1000, 100, 60000)
	switch (request.action) {
		case 'play':
			isPlaying.value = true
			break
		case 'pause':
			isPlaying.value = false
			break
		case 'set_input': {
			const input = request.input ?? {}
			previewTestInput.moveX = clampPreviewInput(input.moveX)
			previewTestInput.moveZ = clampPreviewInput(input.moveZ)
			previewTestInput.turn = clampPreviewInput(input.turn)
			previewTestInput.jump = input.jump === true
			previewTestInput.jumpPulse = input.jump === true
			previewTestInput.run = input.run === true
			previewTestInput.crouch = input.crouch === true
			previewTestInput.interact = input.interact === true
			previewTestInput.active = true
			previewTestInput.expiresAtMs = Date.now() + durationMs
			break
		}
		case 'clear_input':
			clearPreviewTestInput()
			break
		case 'set_vehicle_input':
			setPreviewTestVehicleInput(request.vehicleInput, durationMs)
			break
		case 'clear_vehicle_input':
			clearPreviewTestVehicleInput()
			break
		case 'capture_trace':
			nonPhysicsCollisionTrace.reset()
			previewTraceCaptureUntilMs = performance.now()
				+ THREE.MathUtils.clamp(Number(request.traceDurationMs) || 10000, 250, 60000)
			break
		case 'set_debug': {
			const debug = request.debug ?? {}
			if (debug.rendererStats !== undefined) {
				isRendererDebugVisible.value = debug.rendererStats === true
			}
			if (debug.instancingStats !== undefined) {
				isInstancingDebugVisible.value = debug.instancingStats === true
			}
			if (debug.runtimeBudget !== undefined) {
				isRuntimeBudgetPanelVisible.value = debug.runtimeBudget === true
			}
			if (debug.groundStreamingStats !== undefined) {
				isGroundChunkStatsVisible.value = debug.groundStreamingStats === true
			}
			if (debug.meshCollisionStats !== undefined) {
				isMeshCollisionDebugVisible.value = debug.meshCollisionStats === true
			}
			if (debug.physicsCollisionDebug !== undefined) {
				isPhysicsCollisionDebugVisible.value = debug.physicsCollisionDebug === true
				physicsCollisionDebugRuntime.setVisible(isPhysicsCollisionDebugVisible.value)
			}
			break
		}
	}
	return {
		changed:
			beforePlaying !== isPlaying.value
			|| JSON.stringify(beforeDebug) !== JSON.stringify(buildPreviewDebugState())
			|| request.action === 'capture_trace'
			|| request.action === 'set_input'
			|| request.action === 'clear_input'
			|| request.action === 'set_vehicle_input'
			|| request.action === 'clear_vehicle_input',
		action: request.action,
		playing: isPlaying.value,
		debug: buildPreviewDebugState(),
	}
}

function handlePreviewPerformanceRequest(
	request: HarmonyPreviewPerformanceRequest,
): HarmonyPreviewPerformanceResult {
	if (request.action !== 'snapshot' && request.action !== 'reset') {
		throw new Error(`Unsupported Preview performance action: ${String(request.action)}`)
	}
	let changed = false
	if (request.action === 'reset') {
		previewPerformanceMonitor.reset()
		changed = true
	}
	return {
		changed,
		performance: buildPreviewPerformanceSnapshot(),
	}
}

async function handlePreviewCommand(
	method: ScenePreviewCommandMethod,
	params: Record<string, unknown>,
): Promise<unknown> {
	if (method === 'preview.get_performance') {
		return handlePreviewPerformanceRequest(params as unknown as HarmonyPreviewPerformanceRequest)
	}
	if (method === 'preview.control') {
		return handlePreviewControlRequest(params as unknown as HarmonyPreviewControlRequest)
	}
	if (method === 'preview.screenshot') {
		return capturePreviewScreenshotResult()
	}
	throw new Error(`Unsupported Preview command: ${method}`)
}

function applySnapshot(snapshot: ScenePreviewSnapshot) {
	if (snapshot.revision <= lastSnapshotRevision) {
		return
	}
	lastSnapshotRevision = snapshot.revision
	logPreviewDiagnosticsSummary(snapshot.diagnosticsSummary)
	if (isApplyingSnapshot) {
		queuedSnapshot = snapshot
		return
	}
	isApplyingSnapshot = true
	scenePreviewDriveBindingsReady.value = false
	statusMessage.value = 'Syncing scene data...'
	void buildPreviewRuntimeDocument(snapshot.document)
		.then((runtimeDocument) => updateScene(runtimeDocument))
		.then(() => {
			if (isGuideRouteDebugVisible.value) {
				rebuildGuideRouteAllDebugOverlay()
			}
			lastUpdateTime.value = snapshot.timestamp
			statusMessage.value = ''
		})
		.catch((error) => {
			console.error('[ScenePreview] Failed to apply snapshot', error)
			statusMessage.value = error instanceof Error && error.message.trim()
				? error.message
				: 'Failed to load scene. Please try again later.'
		})
		.finally(() => {
			isApplyingSnapshot = false
			if (queuedSnapshot) {
				const pending = queuedSnapshot
				queuedSnapshot = null
				applySnapshot(pending)
			}
		})
}

function togglePlayback() {
	isPlaying.value = !isPlaying.value
}


function togglePhysicsCollisionDebug(): void {
	isPhysicsCollisionDebugVisible.value = !isPhysicsCollisionDebugVisible.value
	physicsCollisionDebugRuntime.setVisible(isPhysicsCollisionDebugVisible.value)
}

watch(isPhysicsCollisionDebugVisible, (visible) => {
	physicsCollisionDebugRuntime.setVisible(visible)
})


function toggleInstancedCullingVisualization(): void {
	isInstancedCullingVisualizationVisible.value = !isInstancedCullingVisualizationVisible.value
	if (!isInstancedCullingVisualizationVisible.value) {
		disposeInstancedCullingVisualization()
	}
}

function toggleFullscreen() {
	if (!containerRef.value) {
		return
	}
	if (document.fullscreenElement) {
		void document.exitFullscreen()
	} else {
		void containerRef.value.requestFullscreen()
	}
}

function sanitizeScreenshotFileNamePart(input: string): string {
	return input
		.trim()
		.replace(/[\\/:*?"<>|]+/g, '_')
		.replace(/\s+/g, ' ')
		.replace(/\.+$/g, '')
		.slice(0, 64) || 'preview'
}

function buildScreenshotFileName(): string {
	const now = new Date()
	const pad = (value: number) => String(value).padStart(2, '0')
	const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
	const baseName = sanitizeScreenshotFileNamePart(currentDocument?.name?.trim() || 'preview')
	return `${baseName}-${stamp}.png`
}

function triggerDownload(blob: Blob, fileName: string) {
	const url = URL.createObjectURL(blob)
	const anchor = document.createElement('a')
	anchor.style.display = 'none'
	anchor.href = url
	anchor.download = fileName
	document.body.appendChild(anchor)
	anchor.click()
	document.body.removeChild(anchor)
	window.setTimeout(() => URL.revokeObjectURL(url), 250)
}

function blobFromDataUrl(dataUrl: string): Blob | null {
	const match = /^data:([^;,]+)?(;base64)?,(.*)$/i.exec(dataUrl)
	if (!match) {
		return null
	}
	const mimeType = match[1] || 'image/png'
	const isBase64 = Boolean(match[2])
	const payload = match[3] || ''
	try {
		const raw = isBase64 ? atob(payload) : decodeURIComponent(payload)
		const bytes = new Uint8Array(raw.length)
		for (let index = 0; index < raw.length; index += 1) {
			bytes[index] = raw.charCodeAt(index)
		}
		return new Blob([bytes], { type: mimeType })
	} catch (error) {
		console.warn('[ScenePreviewView] Failed to decode screenshot data URL', error)
		return null
	}
}

async function canvasToBlob(canvas: HTMLCanvasElement, mimeType = 'image/png'): Promise<Blob | null> {
	if (typeof canvas.toBlob === 'function') {
		const blob = await new Promise<Blob | null>((resolve) => {
			try {
				canvas.toBlob((value) => resolve(value), mimeType)
			} catch (error) {
				console.warn('[ScenePreviewView] canvas.toBlob failed', error)
				resolve(null)
			}
		})
		if (blob) {
			return blob
		}
	}

	try {
		const dataUrl = canvas.toDataURL(mimeType)
		const dataBlob = blobFromDataUrl(dataUrl)
		if (dataBlob) {
			return dataBlob
		}
		const response = await fetch(dataUrl)
		return await response.blob()
	} catch (error) {
		console.warn('[ScenePreviewView] Failed to convert screenshot canvas to blob', error)
		return null
	}
}

async function capturePreviewScreenshotBlob(mimeType = 'image/png'): Promise<Blob | null> {
	const currentRenderer = renderer
	const currentScene = scene
	const activeCamera = camera
	if (!currentRenderer || !currentScene || !activeCamera) {
		return null
	}
	currentRenderer.render(currentScene, activeCamera)
	return canvasToBlob(currentRenderer.domElement, mimeType)
}

async function capturePreviewScreenshotResult(): Promise<HarmonyPreviewScreenshotResult | null> {
	const blob = await capturePreviewScreenshotBlob('image/png')
	if (!blob) {
		return null
	}
	const base64 = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader()
		reader.onerror = () => reject(reader.error ?? new Error('Failed to encode Preview screenshot'))
		reader.onload = () => {
			const result = typeof reader.result === 'string' ? reader.result : ''
			resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result)
		}
		reader.readAsDataURL(blob)
	})
	const bitmap = await createImageBitmap(blob)
	const result: HarmonyPreviewScreenshotResult = {
		mimeType: 'image/png',
		base64,
		width: bitmap.width,
		height: bitmap.height,
		sceneId: currentDocument?.id ?? null,
		snapshotRevision: lastSnapshotRevision,
	}
	bitmap.close()
	return result
}

function setTransientStatusMessage(message: string): void {
	if (screenshotStatusTimer) {
		clearTimeout(screenshotStatusTimer)
		screenshotStatusTimer = null
	}
	const previousMessage = statusMessage.value
	statusMessage.value = message
	screenshotStatusTimer = setTimeout(() => {
		screenshotStatusTimer = null
		if (statusMessage.value === message) {
			statusMessage.value = previousMessage
		}
	}, 2200)
}

async function captureScreenshot() {
	if (screenshotBusy.value) {
		return
	}
	const currentRenderer = renderer
	const currentScene = scene
	const activeCamera = camera
	if (!currentRenderer || !currentScene || !activeCamera) {
		setTransientStatusMessage('Screenshot unavailable right now')
		return
	}

	screenshotBusy.value = true
	try {
		const blob = await capturePreviewScreenshotBlob('image/png')
		if (!blob) {
			setTransientStatusMessage('Failed to capture screenshot')
			return
		}
		const fileName = buildScreenshotFileName()
		triggerDownload(blob, fileName)
		setTransientStatusMessage(`Saved screenshot: ${fileName}`)
	} catch (error) {
		console.warn('[ScenePreviewView] Failed to capture screenshot', error)
		setTransientStatusMessage('Failed to save screenshot')
	} finally {
		screenshotBusy.value = false
	}
}


onMounted(() => {
	if (typeof window !== 'undefined') {
		window.addEventListener('harmony-preview-nominate-change', syncPreviewNominateStateMap)
	}
	(globalThis as typeof globalThis & { [DISPLAY_BOARD_RESOLVER_KEY]?: typeof resolveDisplayBoardMediaSource })[
		DISPLAY_BOARD_RESOLVER_KEY
	] = resolveDisplayBoardMediaSource
	setGroundTextureSourceResolver(resolveGroundTextureSource)
	setProceduralLandscapeDemOrthoResolver(proceduralLandscapeDemOrthoResolver)
	setProceduralLandscapeEnvironment('preview')
	setParticleTextureResolver(resolveParticleTextureAssetSource)
	addBehaviorRuntimeListener(behaviorRuntimeListener)
	initRenderer()
	void nextTick(() => {
		containerRef.value?.focus({ preventScroll: true })
	})
	unregisterPreviewRuntimeStateProvider = registerScenePreviewRuntimeStateProvider(
		buildPreviewRuntimeState,
	)
	unregisterPreviewCommandHandler = registerScenePreviewCommandHandler(handlePreviewCommand)

	livePreviewEnabled = true
	unsubscribe = subscribeToScenePreview((snapshot) => {
		if (!livePreviewEnabled) {
			return
		}
		applySnapshot(snapshot)
	})

	updateLanternViewportSize()
	if (typeof window !== 'undefined') {
		window.addEventListener('resize', handleLanternViewportResize)
	}
})

onBeforeUnmount(() => {
	autoTourNoticeTracker.clear()
	autoTourMotionSessionActive.value = false
	clearAutoTourNotice()
	previewEnvironmentSwitchToken += 1
	unregisterPreviewRuntimeStateProvider?.()
	unregisterPreviewRuntimeStateProvider = null
	unregisterPreviewCommandHandler?.()
	unregisterPreviewCommandHandler = null
	clearPreviewTestInput()
	previewTraceCaptureUntilMs = 0
	previewEnvironmentSwitchPhase.value = 'idle'
	closeGuideWaypointMenu()
	guideWaypointMenuItems.value = []
	cancelMoveToTransition()
	releaseCameraNodeReferencePoseHold(false)
	clearSceneInitState()
	if (screenshotStatusTimer) {
		clearTimeout(screenshotStatusTimer)
		screenshotStatusTimer = null
	}
	if (typeof window !== 'undefined') {
		window.removeEventListener('harmony-preview-nominate-change', syncPreviewNominateStateMap)
	}
	setActiveMultiuserSceneId(null)
	clearRuntimePrefabPreviewRoots()
	scenePreviewCompiledGroundPackage = null
	scenePreviewCompiledGroundPackageCacheState = null
	scenePreviewCompiledGroundInjected = false
	dismissBehaviorBubble({ type: 'continue' })
	rendererInitialized = false
	removeBehaviorRuntimeListener(behaviorRuntimeListener)
	activeBehaviorDelayTimers.forEach((handle) => window.clearTimeout(handle))
	activeBehaviorDelayTimers.clear()
	resetGameplayInputBlock()
	resetCharacterControlLocks()
	activeBehaviorAnimations.forEach((cancel) => {
		try {
			cancel()
		} catch (error) {
			console.warn('[ScenePreview] Failed to cancel behavior animation', error)
		}
	})
	activeBehaviorAnimations.clear()
	clearCharacterBehaviorPoseExitStates()
	characterPoseLockRuntime.clear()
	characterControllerAnimationRuntime.clear()
	characterAutoTourRuntime.clear()
	activeCharacterAutoTourNodeIds.clear()
	characterPlayerControlNodeIdOverride.value = null
	physicsBridgeContactsByNodeId.clear()
	physicsBridgeCharacterMotorStateByCharacterId.clear()
	behaviorCollisionCandidates.clear()
	behaviorCollisionState.clear()
	clearBehaviorSounds()
	unsubscribe?.()
	unsubscribe = null
	stopAnimationLoop()
	teardownStatsPanels()
	stopInstancedMeshSubscription?.()
	stopInstancedMeshSubscription = null
	stopBillboardMeshSubscription?.()
	stopBillboardMeshSubscription = null
	disposeSignboardBillboards(scene)
	signboardGuidanceEntries.value = []
	window.removeEventListener('resize', handleResize)
	document.removeEventListener('fullscreenchange', handleFullscreenChange)
	window.removeEventListener('blur', handleWindowBlur)
	window.removeEventListener('keydown', handleKeyDown)
	window.removeEventListener('keyup', handleKeyUp)
	window.removeEventListener('resize', handleLanternViewportResize)
	void destroyScenePreviewPhysicsBridge()
	physicsCollisionDebugRuntime.destroy()
	disposeScene()
	disposeEnvironmentResources()
	disposeSkyResources()
	disposeMaterialTextureCache()
	disposeSceneSunLightRuntime()
	lanternViewerInstance = null
	nodeAnimationRuntime.listMixers().forEach((mixer) => mixer.stopAllAction())
	nodeAnimationRuntime.reset()
	if (mapControls) {
		mapControls.dispose()
		mapControls = null
	}
	if (renderer) {
		renderer.domElement.removeEventListener('click', handleCanvasClick)
		renderer.dispose()
		renderer.domElement.remove()
		renderer = null
	}
	editorResourceCache = null
	listener = null
	renderOptimizationRootGroup = null
	scene = null
	camera = null
	clearAssetObjectUrlCache()
	;(globalThis as typeof globalThis & { [DISPLAY_BOARD_RESOLVER_KEY]?: typeof resolveDisplayBoardMediaSource })[
		DISPLAY_BOARD_RESOLVER_KEY
	] = undefined
	setGroundTextureSourceResolver(null)
	setProceduralLandscapeDemOrthoResolver(null)
	setParticleTextureResolver(null)
	slowroadsEnvironment?.dispose()
	slowroadsEnvironment = null
	slowroadsAmbientLight = null
})

watch(
	previewNominateStateMap,
	() => {
		applyPreviewNominateOverrides()
	},
	{ deep: true },
)

watch(
	() => [
		guideWaypointMenuContextRevision.value,
		guideWaypointMenuRouteNodeId.value,
	] as const,
	() => {
		void refreshGuideWaypointMenuDestinations(true)
	},
)

watch(watchExclusiveUiActive, (active) => {
	if (active) {
		closeGuideWaypointMenu()
		resetCharacterControlInputs()
		resetVehicleDriveInputs()
	}
})
</script>

<template>
	<div class="scene-preview">
		<v-alert
			v-if="isLiveUpdatesDisabled"
			type="info"
			variant="tonal"
			density="compact"
			class="scene-preview__live-disabled"
		>
			<div class="scene-preview__live-disabled-content">
				<div class="scene-preview__live-disabled-text">
					{{ liveUpdatesDisabledLabel }}
				</div>
				<v-btn
					size="small"
					variant="text"
					color="primary"
					@click="switchToLivePreviewMode"
				>
					Switch to live preview
				</v-btn>
			</div>
		</v-alert>
		<div
			ref="containerRef"
			class="scene-preview__canvas"
			tabindex="0"
			@pointerdown.capture="handleScenePreviewPointerDown"
			@pointermove.capture="handleScenePreviewPointerMove"
			@pointerup.capture="handleScenePreviewPointerUp"
			@pointercancel.capture="handleScenePreviewPointerUp"
			@contextmenu.capture="handleScenePreviewContextMenu"
		></div>
		<div
			v-if="previewEnvironmentSwitchUiVisible && previewEnvironmentMenu"
			class="scene-preview__environment-dismiss"
			@pointerdown="closePreviewEnvironmentMenu"
		></div>
		<div
			v-if="previewEnvironmentSwitchUiVisible"
			class="scene-preview__environment-controls"
			@pointerdown.stop
		>
			<div class="scene-preview__environment-trigger-row">
				<button
					type="button"
					class="scene-preview__environment-trigger"
					:class="{ 'is-open': previewEnvironmentMenu === 'season' }"
					:aria-label="`当前季节：${SEASON_LABELS[previewEnvironmentState.season]}，点击切换`"
					:aria-expanded="previewEnvironmentMenu === 'season'"
					:disabled="previewEnvironmentSwitchBusy"
					@click="togglePreviewEnvironmentMenu('season')"
				>
					<img :src="previewSeasonIconMap[previewEnvironmentState.season]" alt="" aria-hidden="true" />
					<span>{{ SEASON_LABELS[previewEnvironmentState.season] }}</span>
				</button>
				<button
					type="button"
					class="scene-preview__environment-trigger"
					:class="{ 'is-open': previewEnvironmentMenu === 'time' }"
					:aria-label="`当前时间：${TIME_OF_DAY_LABELS[previewEnvironmentState.timeOfDay]}，点击切换`"
					:aria-expanded="previewEnvironmentMenu === 'time'"
					:disabled="previewEnvironmentSwitchBusy"
					@click="togglePreviewEnvironmentMenu('time')"
				>
					<img :src="previewTimeIconMap[previewEnvironmentState.timeOfDay]" alt="" aria-hidden="true" />
					<span>{{ TIME_OF_DAY_LABELS[previewEnvironmentState.timeOfDay] }}</span>
				</button>
				<button
					type="button"
					class="scene-preview__environment-trigger"
					:class="{ 'is-open': previewEnvironmentMenu === 'weather' }"
					:aria-label="`当前天气：${WEATHER_LABELS[previewEnvironmentState.weather]}，点击切换`"
					:aria-expanded="previewEnvironmentMenu === 'weather'"
					:disabled="previewEnvironmentSwitchBusy"
					@click="togglePreviewEnvironmentMenu('weather')"
				>
					<img :src="previewWeatherIconMap[previewEnvironmentState.weather]" alt="" aria-hidden="true" />
					<span>{{ WEATHER_LABELS[previewEnvironmentState.weather] }}</span>
				</button>
			</div>
			<div
				v-if="previewEnvironmentMenu"
				class="scene-preview__environment-popover"
			>
				<div class="scene-preview__environment-popover-title">
					{{
						previewEnvironmentMenu === 'season'
							? '切换季节'
							: previewEnvironmentMenu === 'time'
								? '切换时间'
								: '切换天气'
					}}
				</div>
				<div class="scene-preview__environment-option-grid">
					<button
						v-for="option in (
							previewEnvironmentMenu === 'season'
								? previewSeasonOptions
								: previewEnvironmentMenu === 'time'
									? previewTimeOptions
									: previewWeatherOptions
						)"
						:key="option.value"
						type="button"
						class="scene-preview__environment-option"
						:class="{
							'is-active': previewEnvironmentMenu === 'season'
								? previewEnvironmentState.season === option.value
								: previewEnvironmentMenu === 'time'
									? previewEnvironmentState.timeOfDay === option.value
									: previewEnvironmentState.weather === option.value,
						}"
						:aria-pressed="previewEnvironmentMenu === 'season'
							? previewEnvironmentState.season === option.value
							: previewEnvironmentMenu === 'time'
								? previewEnvironmentState.timeOfDay === option.value
								: previewEnvironmentState.weather === option.value"
						:disabled="previewEnvironmentSwitchBusy"
						@click="handlePreviewEnvironmentSelection(previewEnvironmentMenu, option.value)"
					>
						<img :src="option.icon" alt="" aria-hidden="true" />
						<span>{{ option.label }}</span>
					</button>
				</div>
			</div>
		</div>
		<div
			v-if="previewEnvironmentSwitchBusy"
			class="scene-preview__environment-transition"
			:class="[
				`is-${previewEnvironmentSwitchPhase}`,
				`season-${previewEnvironmentSwitchTarget.season}`,
			]"
			role="status"
			aria-live="polite"
		>
			<div class="scene-preview__environment-transition-glow" aria-hidden="true"></div>
			<div class="scene-preview__environment-transition-ring scene-preview__environment-transition-ring--outer" aria-hidden="true"></div>
			<div class="scene-preview__environment-transition-ring scene-preview__environment-transition-ring--inner" aria-hidden="true"></div>
			<div class="scene-preview__environment-transition-scan" aria-hidden="true"></div>
			<div class="scene-preview__environment-transition-card">
				<div class="scene-preview__environment-transition-icons">
					<img :src="previewSeasonIconMap[previewEnvironmentSwitchTarget.season]" alt="" aria-hidden="true" />
					<img :src="previewTimeIconMap[previewEnvironmentSwitchTarget.timeOfDay]" alt="" aria-hidden="true" />
					<img :src="previewWeatherIconMap[previewEnvironmentSwitchTarget.weather]" alt="" aria-hidden="true" />
				</div>
				<div class="scene-preview__environment-transition-title">{{ previewEnvironmentSwitchMessage }}</div>
				<div class="scene-preview__environment-transition-progress">
					<div
						class="scene-preview__environment-transition-progress-fill"
						:style="{ '--environment-progress': `${previewEnvironmentSwitchPercent}%` }"
					></div>
				</div>
				<div class="scene-preview__environment-transition-meta">
					<span>{{ previewEnvironmentSwitchPercent }}%</span>
					<span v-if="previewEnvironmentSwitchTotal > 0">
						{{ previewEnvironmentSwitchLoaded }} / {{ previewEnvironmentSwitchTotal }} 张贴图
					</span>
					<span v-else>光照 · 天空 · 雾</span>
				</div>
				<div v-if="previewEnvironmentSwitchNotice" class="scene-preview__environment-transition-notice">
					{{ previewEnvironmentSwitchNotice }}
				</div>
			</div>
		</div>
		<div
			v-if="controlNodeSwitchBusy"
			class="scene-preview__control-switch-overlay"
			:class="[`scene-preview__control-switch-overlay--${controlNodeSwitchTransitionPreset}`, { 'is-revealing': controlNodeSwitchTransitionPhase === 'revealing' }]"
			role="status"
			aria-live="polite"
		>
			<div class="scene-preview__control-switch-backdrop" aria-hidden="true">
				<span
					v-for="slot in controlNodeTransitionParticleSlots"
					:key="slot"
					class="scene-preview__control-switch-particle"
					:style="{ '--particle-index': slot }"
				></span>
			</div>
			<div class="scene-preview__control-switch-ring scene-preview__control-switch-ring--outer" aria-hidden="true"></div>
			<div class="scene-preview__control-switch-ring scene-preview__control-switch-ring--inner" aria-hidden="true"></div>
			<div class="scene-preview__control-switch-scanline" aria-hidden="true"></div>
			<div class="scene-preview__control-switch-label">
				<v-progress-circular indeterminate color="primary" size="30" width="3" />
			</div>
		</div>
		<div v-if="punchBadgeOverlayEntries.length" class="scene-preview__punch-badge-layer" aria-hidden="true">
			<div
				v-for="entry in punchBadgeOverlayEntries"
				:key="entry.id"
				class="scene-preview__punch-badge"
				:class="{ 'scene-preview__punch-badge--vehicle': entry.referenceKind === 'vehicle' }"
				:style="{
					left: `${entry.xPercent}%`,
					top: `${entry.yPercent}%`,
					'--punch-badge-scale': String(entry.scale),
					'--punch-badge-opacity': String(entry.opacity),
				}"
			>
				<span class="scene-preview__punch-badge-icon">✓</span>
			</div>
		</div>
		<div
			v-if="signboardGuidanceEntries.length"
			class="scene-preview__signboard-guidance-layer"
			role="list"
			aria-label="景点方向提示"
		>
			<div
				v-for="entry in signboardGuidanceEntries"
				:key="entry.nodeId"
				:ref="(element) => setSignboardGuidanceElement(entry.nodeId, element)"
				class="scene-preview__signboard-guidance"
				role="listitem"
				:aria-label="resolveSignboardGuidanceAriaLabel(entry)"
				:style="{
					width: `${entry.estimatedWidthPx}px`,
					opacity: String(entry.opacity),
					transform: resolveSignboardGuidanceTransform(entry),
				}"
			>
				<div class="scene-preview__signboard-guidance-float">
					<span
						class="scene-preview__signboard-guidance-heading"
						:style="{ transform: `rotate(${entry.arrowAngleDeg}deg)` }"
						aria-hidden="true"
					>↑</span>
					<div
						v-if="entry.showLabel || entry.showDistance"
						class="scene-preview__signboard-guidance-copy"
					>
						<span v-if="entry.showLabel" class="scene-preview__signboard-guidance-label">{{ entry.label }}</span>
						<span v-if="entry.showDistance" class="scene-preview__signboard-guidance-distance">{{ entry.distanceLabel }}</span>
					</div>
				</div>
			</div>
		</div>
		<div
			v-if="behaviorBubbleVisible"
			class="scene-preview__bubble-layer"
			:class="{ 'scene-preview__bubble-layer--transient': behaviorBubbleTransient }"
			aria-live="polite"
		>
			<div
				class="scene-preview__bubble"
				:class="[
					{ 'scene-preview__bubble--node-anchored': behaviorBubbleAnchorMode === 'nodeAnchored' },
					`scene-preview__bubble--variant-${behaviorBubbleVariant}`,
					`scene-preview__bubble--anim-${behaviorBubbleAnimation}`,
				]"
				:style="behaviorBubbleStyle"
				:role="behaviorBubbleTransient ? 'status' : undefined"
				:aria-label="behaviorBubbleTransient ? behaviorBubbleMessage : undefined"
			>
				<div v-if="behaviorBubbleTransient" class="scene-preview__success-prompt">
					<span class="scene-preview__success-prompt-eyebrow">{{ behaviorBubbleEyebrow }}</span>
					<strong class="scene-preview__success-prompt-title">{{ behaviorBubbleTitle }}</strong>
					<div class="scene-preview__success-prompt-divider" aria-hidden="true">
						<span class="scene-preview__success-prompt-rule" />
						<span class="scene-preview__success-prompt-diamond" />
						<span class="scene-preview__success-prompt-rule" />
					</div>
					<div class="scene-preview__success-prompt-status">{{ behaviorBubbleStatus }}</div>
				</div>
				<p v-else class="scene-preview__bubble-message">{{ behaviorBubbleMessage }}</p>
			</div>
		</div>
		<div
			v-if="autoTourMotionIndicator.visible && !watchExclusiveUiActive"
			class="scene-preview__auto-tour-motion-indicator"
			:class="`scene-preview__auto-tour-motion-indicator--${autoTourMotionIndicator.phase}`"
			role="status"
			aria-live="polite"
			:aria-label="autoTourMotionIndicator.label"
		>
			<span class="scene-preview__auto-tour-motion-indicator-icon" aria-hidden="true">
				<span class="scene-preview__auto-tour-motion-indicator-route">
					<span class="scene-preview__auto-tour-motion-indicator-dot" />
					<span class="scene-preview__auto-tour-motion-indicator-dot" />
					<span class="scene-preview__auto-tour-motion-indicator-dot" />
				</span>
				<span class="scene-preview__auto-tour-motion-indicator-pause">
					<span />
					<span />
				</span>
			</span>
			<span>{{ autoTourMotionIndicator.label }}</span>
		</div>
		<div
			v-if="autoTourNoticeVisible && autoTourNotice"
			:key="`${autoTourNotice.sessionId}-${autoTourNotice.phase}`"
			class="scene-preview__auto-tour-notice-layer"
			:class="{ 'scene-preview__auto-tour-notice-layer--with-behavior': behaviorBubbleVisible && behaviorBubbleTransient }"
			aria-live="polite"
		>
			<div class="scene-preview__auto-tour-notice scene-preview__success-prompt" role="status">
				<span class="scene-preview__success-prompt-eyebrow">{{ autoTourNotice.eyebrow }}</span>
				<strong class="scene-preview__success-prompt-title">{{ autoTourNotice.title }}</strong>
				<div class="scene-preview__success-prompt-divider" aria-hidden="true">
					<span class="scene-preview__success-prompt-rule" />
					<span class="scene-preview__success-prompt-diamond" />
					<span class="scene-preview__success-prompt-rule" />
				</div>
				<div class="scene-preview__success-prompt-status">{{ autoTourNotice.status }}</div>
			</div>
		</div>
		<div class="scene-preview__stats">
			<div
				v-if="isDebugOverlayVisible"
				class="scene-preview__debug-overlay"
			>
				<div class="scene-preview__stats-fallback">
					Multiuser visible peers max: {{ scenePreviewMultiuserVisiblePeerLimit }}
				</div>
				<template v-if="isMeshCollisionDebugVisible">
					<div class="scene-preview__stats-fallback">[Mesh collision]</div>
					<div class="scene-preview__stats-fallback">
						Sources/chunks: {{ meshCollisionDebug.sourceCount }} / {{ meshCollisionDebug.chunkCount }}
					</div>
					<div class="scene-preview__stats-fallback">
						Indexing/pending: {{ meshCollisionDebug.indexing ? 'yes' : 'no' }} / {{ meshCollisionDebug.pendingChunkCount }}
					</div>
					<div class="scene-preview__stats-fallback">
						Ground sources/chunks: {{ meshCollisionDebug.groundSourceCount }} / {{ meshCollisionDebug.groundChunkCount }}
					</div>
					<div class="scene-preview__stats-fallback">
						Road boundary init:
						{{ meshCollisionDebug.roadBoundaryChunkCount }} / {{ meshCollisionDebug.roadBoundaryChunkTotal }}
						({{ meshCollisionDebug.pendingRoadBoundaryChunkCount }} pending)
					</div>
					<div class="scene-preview__stats-fallback">
						Anchors/patches: {{ meshCollisionDebug.referenceCount }} / {{ meshCollisionDebug.groundPatchCount }}
					</div>
					<div class="scene-preview__stats-fallback">
						Anchor coverage: {{ meshCollisionDebug.covered ? 'active' : 'missing' }}
						({{ meshCollisionDebug.uncoveredReferenceCount }} uncovered)
					</div>
					<div class="scene-preview__stats-fallback">
						Ground owner: {{ meshCollisionDebug.groundPatchCoverageComplete ? 'vehicle patch' : 'fallback' }}
					</div>
					<div class="scene-preview__stats-fallback">
						Anchor:
						{{ meshCollisionDebug.referenceX.toFixed(1) }},
						{{ meshCollisionDebug.referenceY.toFixed(1) }},
						{{ meshCollisionDebug.referenceZ.toFixed(1) }}
					</div>
					<div class="scene-preview__stats-fallback">
						Ground chunk: {{ meshCollisionDebug.chunkKey || 'none' }}
						@ {{ meshCollisionDebug.distanceMeters.toFixed(1) }}m
					</div>
				</template>
				<template v-if="isRendererDebugVisible">
					<div class="scene-preview__stats-fallback">[Renderer]</div>
					<div class="scene-preview__stats-fallback">
						Viewport: {{ rendererDebug.width }}x{{ rendererDebug.height }} @PR {{ rendererDebug.pixelRatio }}
					</div>
					<div class="scene-preview__stats-fallback">
						Draw calls: {{ rendererDebug.calls }}, Scene tris(est): {{ rendererDebug.triangles }}
					</div>
					<div class="scene-preview__stats-fallback">
						GPU render tris(raw): {{ rendererDebug.renderTriangles }}
					</div>
					<div class="scene-preview__stats-fallback">
						Ground visible chunks/tris(est): {{ rendererDebug.groundVisibleChunks }} / {{ rendererDebug.groundChunkTriangles }}
					</div>
					<div class="scene-preview__stats-fallback">
						GPU mem (geo/tex): {{ rendererDebug.geometries }} / {{ rendererDebug.textures }}
					</div>
				</template>
				<template v-if="isInstancingDebugVisible">
					<div class="scene-preview__stats-fallback">[Instancing]</div>
					<div class="scene-preview__stats-fallback">
						InstancedMeshes: {{ instancingDebug.instancedMesh }}
					</div>
					<div class="scene-preview__stats-fallback">
						Instanced active: {{ instancingDebug.instancedActive }}
					</div>
					<div class="scene-preview__stats-fallback">
						Instanced instances (sum mesh.count): {{ instancingDebug.instancedInstanceCount }}
					</div>
					<div class="scene-preview__stats-fallback">
						Instanced matrix upload est: {{ instancingDebug.instanceMatrixUploadKb }} KB/frame
					</div>
					<div class="scene-preview__stats-fallback">
						LOD nodes (visible/total): {{ instancingDebug.lodVisible }} / {{ instancingDebug.lodTotal }}
					</div>
					<div class="scene-preview__stats-fallback">
						Terrain scatter (visible/total): {{ instancingDebug.scatterVisible }} / {{ instancingDebug.scatterTotal }}
					</div>
				</template>
			</div>
			<div
				v-if="memoryFallbackLabel"
				class="scene-preview__stats-fallback"
			>
				{{ memoryFallbackLabel }}
			</div>
			<div ref="statsContainerRef" class="scene-preview__stats-panels"></div>
		</div>
		<div
			v-if="guideWaypointMenuVisible && !watchExclusiveUiActive"
			class="scene-preview__waypoint-menu"
		>
			<div
				v-if="guideWaypointMenuOpen"
				class="scene-preview__waypoint-menu-dismiss"
				@pointerdown="closeGuideWaypointMenu"
			></div>
			<button
				type="button"
				class="scene-preview__waypoint-menu-trigger"
				:class="{ 'is-open': guideWaypointMenuOpen }"
				:aria-expanded="guideWaypointMenuOpen"
				aria-controls="scene-preview-waypoint-menu-panel"
				aria-label="景点导航"
				@pointerdown.stop
				@click="toggleGuideWaypointMenu"
			>
				<v-icon icon="mdi-map-marker-radius-outline" size="22" />
				<span>景点导航</span>
			</button>
			<div
				v-if="guideWaypointMenuOpen"
				id="scene-preview-waypoint-menu-panel"
				class="scene-preview__waypoint-menu-panel"
				role="dialog"
				aria-label="选择景点导航目标"
				@pointerdown.stop
			>
				<div class="scene-preview__waypoint-menu-head">
					<div>
						<div class="scene-preview__waypoint-menu-title">选择景点</div>
						<div class="scene-preview__waypoint-menu-subtitle">前往 Punch 打卡点附近的目标停靠点</div>
					</div>
					<v-btn
						icon="mdi-close"
						variant="text"
						size="small"
						aria-label="关闭景点导航列表"
						@click="closeGuideWaypointMenu"
					/>
				</div>
				<div class="scene-preview__waypoint-menu-list">
					<button
						v-for="item in guideWaypointMenuItems"
						:key="item.punchNodeId"
						type="button"
						class="scene-preview__waypoint-menu-item"
						:class="{ 'is-unavailable': isGuideWaypointMenuItemDisabled(item) }"
						:disabled="isGuideWaypointMenuItemDisabled(item)"
						@click="handleGuideWaypointSelect(item)"
					>
						<span class="scene-preview__waypoint-menu-copy">
							<span class="scene-preview__waypoint-menu-item-title">{{ item.name }}</span>
							<span class="scene-preview__waypoint-menu-item-meta">
								{{ !item.navigationStop ? '附近没有可用停靠点' : punchedNodeIds.has(item.punchNodeId) ? '已打卡' : guideWaypointTravelModeLabel(item) }}
							</span>
						</span>
						<v-icon icon="mdi-chevron-right" size="20" />
					</button>
				</div>
			</div>
		</div>
		<div
			v-if="isRuntimeBudgetPanelVisible"
			class="scene-preview__budget-panel"
		>
			<RuntimeBudgetPanel
				:report="runtimeBudgetReport"
				:profile-id="runtimeBudgetProfileId"
				:target-platform="runtimeBudgetTargetPlatform"
				compact
				@update:profile-id="runtimeBudgetProfileId = $event"
				@update:target-platform="runtimeBudgetTargetPlatform = $event"
			/>
		</div>
		<div v-if="!watchExclusiveUiActive" class="scene-preview__debug-menu">
			<v-menu
				v-model="isDebugMenuOpen"
				location="bottom end"
				offset="8"
				:close-on-content-click="false"
			>
				<template #activator="{ props: menuProps }">
					<v-btn
						class="scene-preview__control-button"
						v-bind="menuProps"
						icon="mdi-bug-outline"
						variant="tonal"
						color="secondary"
						size="small"
						title="Debug options"
						aria-label="Debug options"
					/>
				</template>
				<v-card class="scene-preview__debug-menu-card" elevation="10">
					<v-list density="compact" class="scene-preview__debug-list">
							<v-list-item>
								<v-checkbox
									class="scene-preview__debug-checkbox"
									label="Renderer stats"
									v-model="isRendererDebugVisible"
									hide-details
									density="compact"
									color="warning"
								/>
							</v-list-item>
							<v-list-item>
								<v-checkbox
									class="scene-preview__debug-checkbox"
									label="Instancing stats"
									v-model="isInstancingDebugVisible"
									hide-details
									density="compact"
									color="warning"
								/>
							</v-list-item>
							<v-list-item>
								<v-checkbox
									class="scene-preview__debug-checkbox"
									label="Runtime budget"
									v-model="isRuntimeBudgetPanelVisible"
									hide-details
									density="compact"
									color="warning"
								/>
							</v-list-item>
						<v-list-item>
							<v-checkbox
								class="scene-preview__debug-checkbox"
								label="Ground streaming stats"
								v-model="isGroundChunkStatsVisible"
								hide-details
								density="compact"
								color="warning"
							/>
						</v-list-item>
						<v-list-item>
							<v-checkbox
								class="scene-preview__debug-checkbox"
								label="Guide Routes"
								v-model="isGuideRouteDebugVisible"
								hide-details
								density="compact"
								color="warning"
							/>
						</v-list-item>
						<v-list-item>
							<v-checkbox
								class="scene-preview__debug-checkbox"
								label="Frustum culling visualization"
								:model-value="isInstancedCullingVisualizationVisible"
								hide-details
								density="compact"
								color="warning"
								@update:model-value="toggleInstancedCullingVisualization"
							/>
						</v-list-item>
						<v-list-item>
							<v-checkbox
								class="scene-preview__debug-checkbox"
								label="Physics collision debug"
								:model-value="isPhysicsCollisionDebugVisible"
								hide-details
								density="compact"
								color="warning"
								@update:model-value="togglePhysicsCollisionDebug"
							/>
						</v-list-item>
						<div
							v-if="isPhysicsCollisionDebugVisible"
							class="scene-preview__debug-legend"
							aria-label="Physics collision debug colors"
						>
							<div class="scene-preview__debug-legend-title">Collision colors</div>
							<div
								v-for="entry in physicsCollisionDebugLegend"
								:key="entry.label"
								class="scene-preview__debug-legend-item"
							>
								<span
									class="scene-preview__debug-legend-swatch"
									:style="{ backgroundColor: entry.color }"
								/>
								<span>{{ entry.label }}</span>
							</div>
						</div>
						<v-list-item>
							<v-checkbox
								class="scene-preview__debug-checkbox"
								label="Mesh collision stats"
								v-model="isMeshCollisionDebugVisible"
								hide-details
								density="compact"
								color="warning"
							/>
						</v-list-item>
						<div class="scene-preview__debug-hint">
							开启后会绘制大量地形和公路碰撞网格，可能明显降低帧率。
						</div>
					</v-list>
				</v-card>
			</v-menu>
		</div>
		<div
			v-if="isPreloadOverlayVisible"
			class="scene-preview__preload-overlay"
		>
			<div
				v-if="isPreloadFlashVisible"
				class="scene-preview__transition-flash"
				:class="{ 'scene-preview__transition-flash--active': sceneSwitchFlashActive }"
			></div>
			<div
				v-if="resourceProgress.active"
				class="scene-preview__preload-card-wrap"
			>
				<v-card class="scene-preview__preload-card" elevation="12">
					<div class="scene-preview__preload-title">{{ resourceProgressTitle }}</div>
					<div v-if="resourceProgressDetail" class="scene-preview__preload-detail">{{ resourceProgressDetail }}</div>
					<div class="scene-preview__progress">
						<div class="scene-preview__progress-bar">
							<div
								class="scene-preview__progress-bar-fill"
								:style="{ '--progress': `${resourceProgressPercent}%` }"
							/>
						</div>
						<div class="scene-preview__progress-stats">
							<span class="scene-preview__progress-percent">{{ resourceProgressPercent }}%</span>
							<span class="scene-preview__progress-bytes">{{ resourceProgressBytesLabel }}</span>
						</div>
					</div>
				<div
					v-if="resourceProgressItems.length"
					class="scene-preview__resource-list"
				>
					<div
						v-for="item in resourceProgressItems"
						:key="item.id"
						class="scene-preview__resource-item"
					>
						<div class="scene-preview__resource-header">
							<span class="scene-preview__resource-name">{{ item.label }}</span>
							<span class="scene-preview__resource-value">{{ item.progress }}%</span>
						</div>
							<div
								v-if="item.bytesTotal > 0"
								class="scene-preview__resource-bytes"
							>
								{{ formatByteSize(item.bytesLoaded) }} / {{ formatByteSize(item.bytesTotal) }}
							</div>
						<div class="scene-preview__progress-bar scene-preview__resource-progress-bar">
							<div
								class="scene-preview__progress-bar-fill"
								:class="{ 'scene-preview__progress-bar-fill--complete': item.progress >= 100 }"
								:style="{ '--progress': `${item.progress}%` }"
							/>
						</div>
					</div>
				</div>
				</v-card>
			</div>
		</div>
		<div
			v-if="statusMessage || formattedLastUpdate"
			class="scene-preview__update-banner"
		>
			<v-chip
				v-if="statusMessage"
				class="scene-preview__update-chip"
				color="secondary"
				variant="elevated"
				size="small"
				prepend-icon="mdi-information"
			>
				{{ statusMessage }}
			</v-chip>
			<v-chip
				v-else
				class="scene-preview__update-chip"
				color="primary"
				variant="flat"
				size="small"
				prepend-icon="mdi-update"
			>
				Last updated: {{ formattedLastUpdate }}
			</v-chip>
		</div>
		<v-alert
			v-if="warningMessages.length"
			class="scene-preview__alert"
			density="compact"
			type="warning"
			variant="tonal"
		>
			<div v-for="(message, index) in warningMessages" :key="`${message}-${index}`">
				{{ message }}
			</div>
		</v-alert>
		<template v-if="purposeControlsVisible && !watchExclusiveUiActive">
			<div
				v-for="entry in purposeControlEntries"
				:key="entry.nodeId"
				class="scene-preview__purpose-controls"
				:style="resolvePurposeControlStyle(entry)"
				:data-purpose-node-id="entry.nodeId"
			>
				<v-btn
					v-for="button in entry.buttons"
					:key="button.id"
					class="scene-preview__purpose-button"
					prepend-icon="mdi-play-circle-outline"
					rounded="pill"
					variant="flat"
					:elevation="0"
					:ripple="false"
					size="small"
					:block="true"
					:title="resolvePurposeButtonLabel(button)"
					:aria-label="resolvePurposeButtonLabel(button)"
					@click="handlePurposeButtonClick(entry, button)"
				>
					<span class="scene-preview__purpose-label">{{ resolvePurposeButtonDisplayLabel(button) }}</span>
				</v-btn>
			</div>
		</template>
		<div
			v-if="watchLeaveVisible"
			class="scene-preview__watch-leave"
		>
			<div class="scene-preview__watch-actions">
				<v-btn
					class="scene-preview__watch-action"
					rounded="pill"
					variant="flat"
					color="warning"
					prepend-icon="mdi-exit-run"
					@click="leaveActiveWatchView"
				>
					离开
				</v-btn>
				<v-btn
					class="scene-preview__watch-action"
					rounded="pill"
					variant="flat"
					color="secondary"
					prepend-icon="mdi-camera"
					:loading="screenshotBusy"
					:disabled="screenshotBusy"
					:title="'拍照保存当前视野'"
					:aria-label="'拍照保存当前视野'"
					@click="captureScreenshot"
				>
					拍照
				</v-btn>
			</div>
		</div>
		<v-btn-group
			v-if="vehicleDrivePrompt.visible && !watchExclusiveUiActive"
			class="scene-preview__drive-start-button"
			density="comfortable"
			divided
		>
			<v-btn
				v-if="vehicleDrivePrompt.showDrive"
				color="primary"
				variant="flat"
				size="large"
				prepend-icon="mdi-steering"
				:loading="vehicleDrivePrompt.busy"
				:disabled="vehicleDrivePrompt.busy"
				@click="handleVehicleDrivePromptConfirm"
			>
				Drive {{ vehicleDrivePrompt.label }}
			</v-btn>
			<v-btn
				v-if="vehicleDrivePrompt.showClose"
				color="" 
				variant="flat"
				size="large"
				:loading="false"
				@click="handleVehicleDrivePromptClose"
			>
				关闭
			</v-btn>
		</v-btn-group>
		<div
			v-if="runtimePanelUi.visible && !watchExclusiveUiActive"
			class="scene-preview__drive-panel"
		>
			<div class="scene-preview__drive-panel-inner">
				<div class="scene-preview__drive-heading">
					<v-icon :icon="runtimePanelUi.mode === 'vehicle' ? 'mdi-steering' : 'mdi-run-fast'" size="18" />
					<div class="scene-preview__drive-heading-text">
						<span class="scene-preview__drive-heading-label">{{ runtimePanelUi.label }}</span>
					</div>
					<v-btn
						class="scene-preview__drive-camera-toggle"
						variant="text"
						size="small"
						color="secondary"
						:icon="runtimePanelCameraToggleConfig.icon"
						:title="runtimePanelCameraToggleConfig.label"
						:aria-label="runtimePanelCameraToggleConfig.label"
						@click="handleRuntimePanelCameraToggle"
					/>
					<v-btn
						class="scene-preview__drive-exit"
						icon="mdi-exit-run"
						variant="text"
						size="small"
						color="secondary"
						:loading="vehicleDriveExitBusy"
						:disabled="vehicleDriveExitBusy && runtimePanelUi.mode === 'vehicle'"
						@click="handleRuntimePanelExitClick"
					/>
				</div>
				<div v-if="runtimePanelUi.mode === 'vehicle'" class="scene-preview__drive-controls">
					<div class="scene-preview__speed-display" aria-live="polite">
						<span class="scene-preview__speed-display-value">{{ vehicleSpeedKmh }}</span>
						<span class="scene-preview__speed-display-unit">km/h</span>
					</div>
					<div class="scene-preview__pedal-row">
						<v-btn
							class="scene-preview__pedal-button"
							:class="{ 'scene-preview__pedal-button--active': runtimePanelUi.forwardActive }"
							variant="tonal"
							color="primary"
							size="small"
							icon="mdi-arrow-up-bold"
							title="Forward (W)"
							aria-label="Forward"
							:disabled="gameplayInputBlocked"
							@click.prevent
							@pointerdown.prevent="handleVehicleDriveControlPointer('forward', true, $event)"
							@pointerup.prevent="handleVehicleDriveControlPointer('forward', false, $event)"
							@pointerleave="handleVehicleDriveControlPointer('forward', false)"
							@pointercancel="handleVehicleDriveControlPointer('forward', false)"
						/>
						<v-btn
							class="scene-preview__pedal-button"
							:class="{ 'scene-preview__pedal-button--active': runtimePanelUi.backwardActive }"
							variant="tonal"
							color="secondary"
							size="small"
							icon="mdi-arrow-down-bold"
							title="Reverse (S)"
							aria-label="Reverse"
							:disabled="gameplayInputBlocked"
							@click.prevent
							@pointerdown.prevent="handleVehicleDriveControlPointer('backward', true, $event)"
							@pointerup.prevent="handleVehicleDriveControlPointer('backward', false, $event)"
							@pointerleave="handleVehicleDriveControlPointer('backward', false)"
							@pointercancel="handleVehicleDriveControlPointer('backward', false)"
						/>
						<v-btn
							class="scene-preview__pedal-button"
							:class="{ 'scene-preview__pedal-button--active': runtimePanelUi.brakeActive }"
							variant="tonal"
							color="error"
							size="small"
							icon="mdi-car-brake-alert"
							title="Brake (Space)"
							aria-label="Brake"
							:disabled="gameplayInputBlocked"
							@click.prevent
							@pointerdown.prevent="handleVehicleDriveControlPointer('brake', true, $event)"
							@pointerup.prevent="handleVehicleDriveControlPointer('brake', false, $event)"
							@pointerleave="handleVehicleDriveControlPointer('brake', false)"
							@pointercancel="handleVehicleDriveControlPointer('brake', false)"
						/>
						<v-btn
							class="scene-preview__pedal-button scene-preview__pedal-button--reset"
							variant="tonal"
							color="info"
							size="small"
							icon="mdi-backup-restore"
							title="Reset vehicle"
							aria-label="Reset vehicle"
							:disabled="gameplayInputBlocked"
							@click="handleVehicleDriveResetClick"
						/>
					</div>
				</div>
				<div v-else class="scene-preview__character-controls">
		
					<div class="scene-preview__character-row">
						<v-btn
							class="scene-preview__pedal-button"
							:class="{ 'scene-preview__pedal-button--active': runtimePanelUi.jumpActive }"
							variant="tonal"
							color="info"
							size="small"
							icon="mdi-arrow-up-circle"
							title="Jump (Space)"
							aria-label="Jump"
							:disabled="gameplayInputBlocked || characterControlLocked"
							@click.prevent
							@pointerdown.prevent="handleCharacterControlPointer('jump', true, $event)"
							@pointerup.prevent="handleCharacterControlPointer('jump', false, $event)"
							@pointerleave="handleCharacterControlPointer('jump', false)"
							@pointercancel="handleCharacterControlPointer('jump', false)"
						/>
						<v-btn
							class="scene-preview__pedal-button"
							:class="{ 'scene-preview__pedal-button--active': runtimePanelUi.runActive }"
							variant="tonal"
							color="warning"
							size="small"
							icon="mdi-run-fast"
							title="Run (Shift)"
							aria-label="Run"
							:disabled="gameplayInputBlocked || characterControlLocked"
							@click.prevent
							@pointerdown.prevent="handleCharacterControlPointer('run', true, $event)"
							@pointerup.prevent="handleCharacterControlPointer('run', false, $event)"
							@pointerleave="handleCharacterControlPointer('run', false)"
							@pointercancel="handleCharacterControlPointer('run', false)"
						/>
						<v-btn
							class="scene-preview__pedal-button"
							:class="{ 'scene-preview__pedal-button--active': runtimePanelUi.crouchActive }"
							variant="tonal"
							color="secondary"
							size="small"
							icon="mdi-human-male-height-variant"
							title="Crouch (Ctrl)"
							aria-label="Crouch"
							:disabled="gameplayInputBlocked || characterControlLocked"
							@click.prevent
							@pointerdown.prevent="handleCharacterControlPointer('crouch', true, $event)"
							@pointerup.prevent="handleCharacterControlPointer('crouch', false, $event)"
							@pointerleave="handleCharacterControlPointer('crouch', false)"
							@pointercancel="handleCharacterControlPointer('crouch', false)"
						/>
						<v-btn
							class="scene-preview__pedal-button"
							:class="{ 'scene-preview__pedal-button--active': runtimePanelUi.interactActive }"
							variant="tonal"
							color="success"
							size="small"
							icon="mdi-hand-pointing-up"
							title="Interact (E)"
							aria-label="Interact"
							:disabled="gameplayInputBlocked || characterControlLocked"
							@click.prevent
							@pointerdown.prevent="handleCharacterControlPointer('interact', true, $event)"
							@pointerup.prevent="handleCharacterControlPointer('interact', false, $event)"
							@pointerleave="handleCharacterControlPointer('interact', false)"
							@pointercancel="handleCharacterControlPointer('interact', false)"
						/>
					</div>
				</div>
			</div>
		</div>
		<v-sheet v-if="!watchExclusiveUiActive" class="scene-preview__control-bar" elevation="10">
			<div class="scene-preview__controls">
				<v-btn
					class="scene-preview__control-button"
					:icon="isPlaying ? 'mdi-pause' : 'mdi-play'"
					variant="tonal"
					color="primary"
					size="small"
					:aria-label="isPlaying ? 'Pause animation' : 'Play animation'"
					:title="isPlaying ? 'Pause animation' : 'Play animation'"
					@click="togglePlayback"
				/>
				<v-menu
					v-model="isVolumeMenuOpen"
					location="top"

					offset="12"
					:close-on-content-click="false"
				>
					<template #activator="{ props: menuProps }">
						<v-btn
							class="scene-preview__control-button"

							v-bind="menuProps"
							icon="mdi-volume-medium"
							variant="tonal"
							color="secondary"
							size="small"
							:aria-label="`Adjust volume (${volumePercent}%)`"
							:title="`Adjust volume (${volumePercent}%)`"
						/>
					</template>
					<v-card class="scene-preview__volume-menu" elevation="8">
						<v-slider
							v-model="volumePercent"
							class="scene-preview__volume-slider"
							:max="100"
							:min="0"
							:step="5"
							direction="vertical"
							hide-details
						/>
					</v-card>
				</v-menu>
				<v-btn
					class="scene-preview__control-button"
					icon="mdi-camera"
					variant="tonal"
					color="secondary"
					size="small"
					:aria-label="'Screenshot (Hotkey P)'"
					:title="'Screenshot (Hotkey P)'"
					:loading="screenshotBusy"
					:disabled="screenshotBusy"
					@click="captureScreenshot"
				/>
				<v-btn
					class="scene-preview__control-button"
					:icon="isFullscreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"
					variant="tonal"
					color="secondary"
					size="small"
					:aria-label="isFullscreen ? 'Exit fullscreen' : 'Fullscreen'"
					:title="isFullscreen ? 'Exit fullscreen' : 'Fullscreen'"
					@click="toggleFullscreen"
				/>
			</div>
		</v-sheet>
		<div
			v-if="behaviorAlertVisible"
			class="scene-preview__behavior-overlay"
		>
			<div class="scene-preview__behavior-dialog">
				<h3
					v-if="behaviorAlertTitle"
					class="scene-preview__behavior-title"
				>
					{{ behaviorAlertTitle }}
				</h3>
				<p
					v-if="behaviorAlertMessage"
					class="scene-preview__behavior-message"
				>
					{{ behaviorAlertMessage }}
				</p>
				<div class="scene-preview__behavior-actions">
					<v-btn
						v-if="behaviorAlertShowCancel"
						class="scene-preview__behavior-button"
						variant="tonal"
						color="secondary"
						size="small"
						@click="cancelBehaviorAlert"
					>
						{{ behaviorAlertCancelText }}
					</v-btn>
					<v-btn
						v-if="behaviorAlertShowConfirm"
						class="scene-preview__behavior-button"
						variant="flat"
						color="primary"
						size="small"
						@click="confirmBehaviorAlert"
					>
						{{ behaviorAlertConfirmText }}
					</v-btn>
				</div>
			</div>
		</div>
		<div
			v-if="lanternOverlayVisible && lanternCurrentSlide"
			class="scene-preview__lantern-overlay"
			@click.self="cancelLanternOverlay"
		>
			<div class="scene-preview__lantern-dialog">
				<div class="scene-preview__lantern-header">
					<span class="scene-preview__lantern-progress">
						Slide {{ lanternActiveSlideIndex + 1 }} / {{ lanternTotalSlides }}
					</span>
					<v-btn
						icon="mdi-close"
						size="small"
						variant="text"
						class="scene-preview__lantern-close"
						@click="cancelLanternOverlay"
					/>
				</div>
				<div
					class="scene-preview__lantern-body"
					:class="[`layout-${lanternCurrentSlide.layout}`]"
				>
					<div
						v-if="lanternCurrentSlideImage"
						class="scene-preview__lantern-image"
						v-viewer="lanternViewerOptions"
						ref="lanternViewerRoot"
					>
						<img
							:src="lanternCurrentSlideImage"
							:alt="lanternCurrentSlide?.title || 'Lantern slide image'"
							class="scene-preview__lantern-image-content"
							@click="openLanternImageFullscreen"
							@load="handleLanternImageLoad"
						/>
					</div>
					<div class="scene-preview__lantern-text">
						<h3 v-if="lanternCurrentSlide.title" class="scene-preview__lantern-title">
							{{ lanternCurrentSlide.title }}
						</h3>
						<p
							v-if="lanternCurrentSlideTextState && lanternCurrentSlideTextState.error"
							class="scene-preview__lantern-description scene-preview__lantern-description--error"
						>
							{{ lanternCurrentSlideTextState.error }}
						</p>
						<p
							v-else-if="lanternCurrentSlideTextState && lanternCurrentSlideTextState.loading"
							class="scene-preview__lantern-description scene-preview__lantern-description--loading"
						>
							Loading description...
						</p>
						<p
							v-else-if="lanternCurrentSlideDescription"
							class="scene-preview__lantern-description"
						>
							{{ lanternCurrentSlideDescription }}
						</p>
						<div
							v-if="!lanternCurrentSlideImage && lanternCurrentSlide.imageAssetId"
							class="scene-preview__lantern-image-hint"
						>
							Image asset: {{ lanternCurrentSlide.imageAssetId }}
						</div>
					</div>
				</div>
				<div
					v-if="lanternHasMultipleSlides"
					class="scene-preview__lantern-navigation"
				>
					<v-btn
						variant="tonal"
						size="small"
						prepend-icon="mdi-chevron-left"
						:disabled="lanternActiveSlideIndex === 0"
						@click="showPreviousLanternSlide"
					>
						Previous
					</v-btn>
					<v-btn
						variant="tonal"
						size="small"
						append-icon="mdi-chevron-right"
						:disabled="lanternActiveSlideIndex >= lanternTotalSlides - 1"
						@click="showNextLanternSlide"
					>
						Next
					</v-btn>
				</div>
				<div class="scene-preview__lantern-actions">
					<v-btn
						variant="text"
						size="small"
						color="secondary"
						@click="cancelLanternOverlay"
					>
						Cancel
					</v-btn>
					<v-btn
						variant="flat"
						size="small"
						color="primary"
						@click="confirmLanternOverlay"
					>
						Continue
					</v-btn>
				</div>
			</div>
		</div>
		<div
			v-if="infoBoardOverlayVisible"
			class="scene-preview__info-board-overlay"
			@click.self="hideInfoBoard"
		>
			<div
				class="scene-preview__info-board-card"
				:style="infoBoardPanelStyle"
			>
				<div class="scene-preview__info-board-header">
					<div>
						<div class="scene-preview__info-board-title">{{ infoBoardOverlayTitle }}</div>
					</div>
					<v-btn
						icon="mdi-close"
						size="small"
						variant="text"
						class="scene-preview__info-board-close"
						@click="hideInfoBoard"
					/>
				</div>
				<div class="scene-preview__info-board-body">
					<div
						v-if="infoBoardOverlayLoading"
						class="scene-preview__info-board-loading"
					>
						内容加载中...
					</div>
					<div
						v-else
						class="scene-preview__info-board-content"
						v-text="infoBoardOverlayContent"
					/>
				</div>
			</div>
		</div>
	</div>
</template>

<style scoped>
.scene-preview {
	position: relative;
	width: 100%;
	height: 100%;
	min-height: 100vh;
	overflow: hidden;
	background: linear-gradient(135deg, #0a0a10, #121220);
}

.scene-preview__live-disabled {
	position: absolute;
	top: 16px;
	right: 16px;
	z-index: 2300;
	max-width: min(560px, calc(100% - 32px));
	pointer-events: auto;
}

.scene-preview__live-disabled-content {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.scene-preview__live-disabled-text {
	font-size: 0.85rem;
}

.scene-preview__canvas,
.scene-preview__canvas :deep(canvas) {
	width: 100%;
	height: 100%;
	display: block;
	touch-action: none;
	outline: none;
}

.scene-preview__control-switch-overlay {
	position: absolute;
	inset: 0;
	z-index: 20;
	display: grid;
	place-items: center;
	overflow: hidden;
	background: rgba(8, 14, 24, 0.58);
	backdrop-filter: blur(3px);
	color: rgba(245, 249, 255, 0.94);
	font-size: 14px;
	font-weight: 500;
	pointer-events: auto;
}

.scene-preview__control-switch-backdrop,
.scene-preview__control-switch-ring,
.scene-preview__control-switch-scanline,
.scene-preview__control-switch-label { grid-area: 1 / 1; }
.scene-preview__control-switch-backdrop { position: absolute; inset: -20%; background: radial-gradient(circle, rgba(47, 208, 255, .18), transparent 52%); animation: control-switch-pulse 1.8s ease-in-out infinite; }
.scene-preview__control-switch-particle { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; border-radius: 50%; background: #8ff4ff; box-shadow: 0 0 12px #34d9ff; transform: rotate(calc(var(--particle-index) * 22.5deg)) translateY(-clamp(120px, 25vw, 360px)); animation: control-switch-particle 1.4s ease-out infinite; animation-delay: calc(var(--particle-index) * -0.06s); }
.scene-preview__control-switch-ring { border-radius: 50%; border: 1px solid rgba(92, 232, 255, .8); box-shadow: 0 0 24px rgba(43, 207, 255, .7), inset 0 0 24px rgba(43, 207, 255, .35); }
.scene-preview__control-switch-ring--outer { width: min(60vw, 520px); aspect-ratio: 1; animation: control-switch-ring 1.5s ease-out infinite; }
.scene-preview__control-switch-ring--inner { width: min(28vw, 250px); aspect-ratio: 1; border-style: dashed; animation: control-switch-ring 1s linear infinite reverse; }
.scene-preview__control-switch-scanline { position: absolute; inset: -20% 0; background: linear-gradient(180deg, transparent, rgba(111, 241, 255, .5), transparent); animation: control-switch-scan 1.1s linear infinite; }
.scene-preview__control-switch-label { display: flex; align-items: center; gap: 12px; padding: 12px 18px; border: 1px solid rgba(127, 233, 255, .35); border-radius: 999px; background: rgba(5, 18, 31, .78); box-shadow: 0 12px 40px rgba(0, 0, 0, .28); z-index: 1; }
.scene-preview__control-switch-overlay--none .scene-preview__control-switch-backdrop,
.scene-preview__control-switch-overlay--none .scene-preview__control-switch-ring,
.scene-preview__control-switch-overlay--none .scene-preview__control-switch-scanline { display: none; }
.scene-preview__control-switch-overlay--scanline .scene-preview__control-switch-particle { display: none; }
.scene-preview__control-switch-overlay--scanline .scene-preview__control-switch-ring { border-radius: 8px; transform: perspective(500px) rotateX(62deg); }
.scene-preview__control-switch-overlay--vortex .scene-preview__control-switch-ring--outer { border-color: rgba(177, 107, 255, .9); animation-duration: 1s; }
.scene-preview__control-switch-overlay--vortex .scene-preview__control-switch-particle { background: #d0a1ff; box-shadow: 0 0 14px #9d58ff; }
.scene-preview__control-switch-overlay--glitch .scene-preview__control-switch-ring { border-color: #ff5fc8; border-radius: 0; animation: control-switch-glitch .35s steps(2) infinite; }
.scene-preview__control-switch-overlay--glitch .scene-preview__control-switch-backdrop { background: repeating-linear-gradient(0deg, rgba(255, 73, 177, .12) 0 2px, transparent 2px 7px); animation: control-switch-glitch .25s steps(2) infinite; }
.scene-preview__control-switch-overlay.is-revealing .scene-preview__control-switch-ring--outer { animation: control-switch-reveal .76s ease-out forwards; }
.scene-preview__control-switch-overlay.is-revealing .scene-preview__control-switch-ring--inner { animation: control-switch-reveal .6s ease-out forwards; }
@keyframes control-switch-pulse { 50% { transform: scale(1.18); opacity: .55; } }
@keyframes control-switch-particle { 0% { opacity: 0; transform: rotate(calc(var(--particle-index) * 22.5deg)) translateY(-40px) scale(.3); } 30%, 70% { opacity: 1; } 100% { opacity: 0; transform: rotate(calc(var(--particle-index) * 22.5deg)) translateY(-clamp(120px, 25vw, 360px)) scale(1); } }
@keyframes control-switch-ring { 0% { transform: scale(.15) rotate(0); opacity: 0; } 35% { opacity: 1; } 100% { transform: scale(1.08) rotate(180deg); opacity: .15; } }
@keyframes control-switch-scan { from { transform: translateY(-55%); } to { transform: translateY(55%); } }
@keyframes control-switch-reveal { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(2.2); } }
@keyframes control-switch-glitch { 0%, 100% { filter: none; transform: translate(0); } 50% { filter: hue-rotate(90deg); transform: translate(4px, -2px); } }
@media (prefers-reduced-motion: reduce) { .scene-preview__control-switch-overlay *, .scene-preview__control-switch-overlay::before { animation-duration: .2s !important; } }

.scene-preview__environment-dismiss {
	position: absolute;
	inset: 0;
	z-index: 1205;
	pointer-events: auto;
}

.scene-preview__environment-controls {
	position: absolute;
	top: 16px;
	left: 16px;
	z-index: 1210;
	display: flex;
	flex-direction: column;
	gap: 8px;
	pointer-events: auto;
	color: #f4f9ff;
}

.scene-preview__environment-trigger-row {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 5px;
	width: fit-content;
	border: 1px solid rgba(153, 193, 255, 0.22);
	border-radius: 999px;
	background:
		radial-gradient(circle at 12% 16%, rgba(111, 214, 255, 0.14), transparent 38%),
		linear-gradient(180deg, rgba(11, 23, 38, 0.78), rgba(7, 16, 29, 0.68));
	box-shadow: 0 14px 34px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.1);
	backdrop-filter: blur(16px) saturate(1.08);
}

.scene-preview__environment-trigger {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	min-height: 34px;
	padding: 0 11px 0 8px;
	border: 1px solid transparent;
	border-radius: 999px;
	background: transparent;
	color: rgba(229, 241, 255, 0.82);
	font-size: 12px;
	font-weight: 650;
	letter-spacing: 0.02em;
	cursor: pointer;
	transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}

.scene-preview__environment-trigger img {
	width: 22px;
	height: 22px;
	object-fit: contain;
	filter: drop-shadow(0 0 5px rgba(120, 208, 255, 0.25));
}

.scene-preview__environment-trigger:hover,
.scene-preview__environment-trigger.is-open {
	border-color: rgba(119, 202, 255, 0.28);
	background: rgba(92, 171, 235, 0.13);
	color: #ffffff;
}

.scene-preview__environment-trigger:disabled {
	opacity: 0.55;
	cursor: wait;
}

.scene-preview__environment-popover {
	width: 228px;
	padding: 12px;
	border: 1px solid rgba(143, 194, 237, 0.24);
	border-radius: 16px;
	background:
		radial-gradient(circle at 18% 0%, rgba(104, 193, 255, 0.14), transparent 38%),
		linear-gradient(180deg, rgba(12, 24, 39, 0.96), rgba(7, 16, 28, 0.92));
	box-shadow: 0 22px 52px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.08);
	backdrop-filter: blur(20px) saturate(1.1);
	animation: environment-popover-in 160ms ease-out;
}

.scene-preview__environment-popover-title {
	margin-bottom: 9px;
	color: rgba(213, 234, 251, 0.68);
	font-size: 10px;
	font-weight: 700;
	letter-spacing: 0.16em;
	text-transform: uppercase;
}

.scene-preview__environment-option-grid {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 7px;
}

.scene-preview__environment-option {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 70px;
	padding: 8px 6px;
	border: 1px solid rgba(130, 166, 199, 0.18);
	border-radius: 12px;
	background: rgba(255, 255, 255, 0.035);
	color: rgba(226, 238, 249, 0.82);
	font-size: 12px;
	cursor: pointer;
	transition: transform 150ms ease, border-color 150ms ease, background-color 150ms ease;
}

.scene-preview__environment-option img {
	width: 30px;
	height: 30px;
	object-fit: contain;
	opacity: 0.88;
}

.scene-preview__environment-option:hover:not(:disabled) {
	transform: translateY(-1px);
	border-color: rgba(114, 200, 255, 0.46);
	background: rgba(87, 168, 231, 0.1);
}

.scene-preview__environment-option.is-active {
	border-color: rgba(103, 202, 255, 0.72);
	background:
		radial-gradient(circle at 50% 20%, rgba(103, 202, 255, 0.18), transparent 58%),
		rgba(79, 157, 219, 0.14);
	color: #ffffff;
	box-shadow: 0 0 0 1px rgba(126, 218, 255, 0.12), 0 0 20px rgba(74, 173, 245, 0.14);
}

.scene-preview__environment-option.is-active img {
	opacity: 1;
	filter: drop-shadow(0 0 7px rgba(125, 220, 255, 0.52));
}

.scene-preview__environment-option:disabled {
	opacity: 0.5;
	cursor: wait;
}

@keyframes environment-popover-in {
	from { opacity: 0; transform: translateY(-5px) scale(0.98); }
	to { opacity: 1; transform: translateY(0) scale(1); }
}

.scene-preview__environment-transition {
	--environment-accent: #9fe58f;
	--environment-accent-rgb: 159, 229, 143;
	position: absolute;
	inset: 0;
	z-index: 3000;
	display: grid;
	place-items: center;
	overflow: hidden;
	pointer-events: auto;
	background:
		radial-gradient(circle at center, rgba(var(--environment-accent-rgb), 0.12), transparent 34%),
		rgba(3, 8, 14, 0.78);
	backdrop-filter: blur(7px) saturate(0.9);
	animation: environment-transition-cover 180ms ease-out both;
}

.scene-preview__environment-transition.season-summer {
	--environment-accent: #8ff0ff;
	--environment-accent-rgb: 143, 240, 255;
}

.scene-preview__environment-transition.season-autumn {
	--environment-accent: #ffc36f;
	--environment-accent-rgb: 255, 195, 111;
}

.scene-preview__environment-transition.season-winter {
	--environment-accent: #a9d4ff;
	--environment-accent-rgb: 169, 212, 255;
}

.scene-preview__environment-transition.is-revealing {
	animation: environment-transition-reveal 420ms ease-out both;
}

.scene-preview__environment-transition-glow {
	position: absolute;
	inset: -30%;
	background:
		conic-gradient(
			from 0deg,
			transparent 0deg,
			rgba(var(--environment-accent-rgb), 0.16) 54deg,
			transparent 112deg,
			rgba(var(--environment-accent-rgb), 0.1) 186deg,
			transparent 268deg,
			rgba(var(--environment-accent-rgb), 0.14) 332deg,
			transparent 360deg
		);
	animation: environment-transition-glow 6s linear infinite;
	filter: blur(28px);
	opacity: 0.8;
}

.scene-preview__environment-transition-ring {
	position: absolute;
	border-radius: 50%;
	border: 1px solid rgba(var(--environment-accent-rgb), 0.72);
	box-shadow:
		0 0 32px rgba(var(--environment-accent-rgb), 0.34),
		inset 0 0 34px rgba(var(--environment-accent-rgb), 0.12);
}

.scene-preview__environment-transition-ring--outer {
	width: min(58vw, 520px);
	aspect-ratio: 1;
	border-style: dashed;
	animation: environment-transition-ring 4.2s linear infinite;
}

.scene-preview__environment-transition-ring--inner {
	width: min(32vw, 280px);
	aspect-ratio: 1;
	animation: environment-transition-ring 2.8s linear infinite reverse;
}

.scene-preview__environment-transition-scan {
	position: absolute;
	inset: -12% 0;
	background: linear-gradient(180deg, transparent, rgba(var(--environment-accent-rgb), 0.26), transparent);
	animation: environment-transition-scan 1.35s linear infinite;
	opacity: 0.7;
}

.scene-preview__environment-transition-card {
	position: relative;
	z-index: 2;
	display: flex;
	flex-direction: column;
	align-items: center;
	width: min(360px, calc(100% - 42px));
	padding: 22px 24px 19px;
	border: 1px solid rgba(var(--environment-accent-rgb), 0.32);
	border-radius: 22px;
	background: linear-gradient(180deg, rgba(9, 19, 31, 0.9), rgba(5, 12, 22, 0.82));
	box-shadow: 0 28px 70px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.08);
	color: #f6fbff;
	text-align: center;
}

.scene-preview__environment-transition-icons {
	display: inline-flex;
	align-items: center;
	gap: 12px;
	margin-bottom: 12px;
}

.scene-preview__environment-transition-icons img {
	width: 42px;
	height: 42px;
	object-fit: contain;
	filter: drop-shadow(0 0 12px rgba(var(--environment-accent-rgb), 0.36));
}

.scene-preview__environment-transition-title {
	font-size: 16px;
	font-weight: 750;
	letter-spacing: 0.035em;
}

.scene-preview__environment-transition-progress {
	width: 100%;
	height: 4px;
	margin-top: 16px;
	overflow: hidden;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.09);
}

.scene-preview__environment-transition-progress-fill {
	width: var(--environment-progress, 0%);
	height: 100%;
	border-radius: inherit;
	background: linear-gradient(90deg, rgba(var(--environment-accent-rgb), 0.54), var(--environment-accent));
	box-shadow: 0 0 14px rgba(var(--environment-accent-rgb), 0.46);
	transition: width 160ms ease-out;
}

.scene-preview__environment-transition-meta {
	display: flex;
	align-items: center;
	justify-content: space-between;
	width: 100%;
	margin-top: 8px;
	color: rgba(218, 234, 247, 0.62);
	font-size: 11px;
	letter-spacing: 0.03em;
}

.scene-preview__environment-transition-notice {
	margin-top: 12px;
	padding: 7px 10px;
	border: 1px solid rgba(255, 184, 108, 0.24);
	border-radius: 9px;
	background: rgba(255, 168, 72, 0.08);
	color: #ffd7a3;
	font-size: 11px;
	line-height: 1.45;
}

@keyframes environment-transition-cover {
	from { opacity: 0; }
	to { opacity: 1; }
}

@keyframes environment-transition-reveal {
	from { opacity: 1; }
	to { opacity: 0; }
}

@keyframes environment-transition-glow {
	from { transform: rotate(0deg); }
	to { transform: rotate(360deg); }
}

@keyframes environment-transition-ring {
	from { transform: rotate(0deg) scale(0.98); opacity: 0.5; }
	50% { opacity: 0.95; }
	to { transform: rotate(360deg) scale(1); opacity: 0.5; }
}

@keyframes environment-transition-scan {
	from { transform: translateY(-52%); }
	to { transform: translateY(52%); }
}

@media (prefers-reduced-motion: reduce) {
	.scene-preview__environment-transition *,
	.scene-preview__environment-transition::before {
		animation-duration: 0.2s !important;
	}
}

.scene-preview__punch-badge-layer {
	position: absolute;
	inset: 0;
	z-index: 2155;
	pointer-events: none;
	overflow: hidden;
}

.scene-preview__punch-badge {
	position: absolute;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 24px;
	min-height: 24px;
	padding: 0 8px;
	border-radius: 999px;
	border: 1px solid rgba(115, 231, 170, 0.34);
	background: rgba(13, 34, 24, 0.84);
	box-shadow: 0 12px 24px rgba(0, 0, 0, 0.2);
	color: #dfffea;
	transform: translate(-50%, -100%) scale(var(--punch-badge-scale, 1));
	transform-origin: center bottom;
	opacity: var(--punch-badge-opacity, 1);
	transition: opacity 120ms linear, transform 120ms ease-out;
	will-change: transform, opacity;
}

.scene-preview__punch-badge--vehicle {
	border-color: rgba(255, 210, 127, 0.34);
	background: rgba(42, 29, 10, 0.84);
	color: #fff0cc;
}

.scene-preview__punch-badge-icon {
	font-size: 0.75rem;
	font-weight: 700;
	line-height: 1;
}

.scene-preview__signboard-guidance-layer {
	position: absolute;
	inset: 0;
	z-index: 2156;
	pointer-events: none;
	overflow: hidden;
}

.scene-preview__signboard-guidance {
	position: absolute;
	top: 0;
	left: 0;
	transform: translate(-50%, -50%);
	box-sizing: border-box;
	will-change: transform, opacity;
	backface-visibility: hidden;
}

.scene-preview__signboard-guidance-float {
	position: relative;
	display: flex;
	align-items: center;
	gap: 9px;
	min-height: 42px;
	padding: 4px 12px 5px 2px;
	isolation: isolate;
}

.scene-preview__signboard-guidance-heading {
	position: relative;
	z-index: 1;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	flex: 0 0 34px;
	color: #ffae18;
	font-size: 30px;
	font-weight: 900;
	line-height: 1;
	transform-origin: 50% 50%;
	will-change: transform;
	filter:
		drop-shadow(0 0 5px rgba(255, 176, 32, 1))
		drop-shadow(0 0 12px rgba(255, 136, 0, 0.72));
	text-shadow:
		-1.5px -1.5px 0 rgba(0, 11, 20, 0.98),
		1.5px -1.5px 0 rgba(0, 11, 20, 0.98),
		-1.5px 1.5px 0 rgba(0, 11, 20, 0.98),
		1.5px 1.5px 0 rgba(0, 11, 20, 0.98),
		0 -1.5px 0 rgba(0, 11, 20, 0.98),
		0 1.5px 0 rgba(0, 11, 20, 0.98),
		-1.5px 0 0 rgba(0, 11, 20, 0.98),
		1.5px 0 0 rgba(0, 11, 20, 0.98),
		0 2px 7px rgba(0, 0, 0, 0.88);
	pointer-events: none;
}

.scene-preview__signboard-guidance-copy {
	position: relative;
	z-index: 1;
	display: flex;
	min-width: 0;
	flex: 1 1 auto;
	flex-direction: column;
	gap: 1px;
}

.scene-preview__signboard-guidance-label {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: #f3fbff;
	font-size: 0.84rem;
	font-weight: 800;
	line-height: 1.2;
	letter-spacing: 0.01em;
	text-shadow:
		-1px -1px 0 rgba(0, 12, 22, 0.96),
		1px -1px 0 rgba(0, 12, 22, 0.96),
		-1px 1px 0 rgba(0, 12, 22, 0.96),
		1px 1px 0 rgba(0, 12, 22, 0.96),
		-1px 0 0 rgba(0, 12, 22, 0.92),
		1px 0 0 rgba(0, 12, 22, 0.92),
		0 -1px 0 rgba(0, 12, 22, 0.92),
		0 1px 0 rgba(0, 12, 22, 0.92),
		0 2px 7px rgba(0, 0, 0, 0.9);
}

.scene-preview__signboard-guidance-distance {
	flex: 0 0 auto;
	color: #ffd487;
	font-size: 0.68rem;
	font-weight: 800;
	line-height: 1.2;
	letter-spacing: 0.02em;
	font-variant-numeric: tabular-nums;
	text-shadow:
		-1px -1px 0 rgba(0, 10, 20, 0.96),
		1px -1px 0 rgba(0, 10, 20, 0.96),
		-1px 1px 0 rgba(0, 10, 20, 0.96),
		1px 1px 0 rgba(0, 10, 20, 0.96),
		0 2px 7px rgba(0, 0, 0, 0.9);
}

@media (max-width: 480px) {
	.scene-preview__signboard-guidance-float {
		gap: 7px;
		padding-right: 9px;
	}

	.scene-preview__signboard-guidance-label {
		font-size: 0.8rem;
	}

	.scene-preview__signboard-guidance-distance {
		font-size: 0.66rem;
	}
}

.scene-preview__auto-tour-motion-indicator {
	position: absolute;
	top: calc(14px + env(safe-area-inset-top, 0px));
	left: 50%;
	z-index: 2180;
	display: flex;
	height: 36px;
	align-items: center;
	gap: 8px;
	padding: 0 16px 0 10px;
	box-sizing: border-box;
	border: 1px solid rgba(112, 235, 204, 0.32);
	border-radius: 999px;
	background: linear-gradient(180deg, rgba(7, 29, 32, 0.9), rgba(5, 21, 27, 0.86));
	box-shadow:
		0 8px 18px rgba(0, 15, 20, 0.28),
		inset 0 1px 0 rgba(228, 255, 247, 0.12);
	color: #eafff7;
	font-size: 0.8rem;
	font-weight: 700;
	letter-spacing: 0.12em;
	line-height: 1;
	white-space: nowrap;
	transform: translateX(-50%);
	animation: scene-preview-auto-tour-indicator-enter 260ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
	backdrop-filter: blur(10px) saturate(1.12);
	-webkit-backdrop-filter: blur(10px) saturate(1.12);
	pointer-events: none;
}

.scene-preview__auto-tour-motion-indicator--paused {
	border-color: rgba(255, 205, 116, 0.38);
	background: linear-gradient(180deg, rgba(45, 33, 16, 0.9), rgba(30, 23, 14, 0.86));
	color: #fff1d2;
}

.scene-preview__auto-tour-motion-indicator-icon {
	position: relative;
	display: block;
	width: 30px;
	height: 18px;
	flex: 0 0 30px;
}

.scene-preview__auto-tour-motion-indicator-route {
	position: absolute;
	inset: 0;
	display: block;
}

.scene-preview__auto-tour-motion-indicator-route::before {
	content: '';
	position: absolute;
	top: 50%;
	right: 2px;
	left: 2px;
	height: 1px;
	border-radius: 999px;
	background: linear-gradient(
		90deg,
		rgba(112, 235, 204, 0.12),
		rgba(112, 235, 204, 0.62),
		rgba(112, 235, 204, 0.12)
	);
	transform: translateY(-50%);
}

.scene-preview__auto-tour-motion-indicator-dot {
	position: absolute;
	top: 50%;
	left: 1px;
	width: 5px;
	height: 5px;
	border-radius: 50%;
	background: #a9ffe4;
	box-shadow:
		0 0 6px rgba(112, 235, 204, 0.82),
		0 0 12px rgba(67, 206, 196, 0.46);
	opacity: 0;
	animation: scene-preview-auto-tour-route-dot 1.5s linear infinite;
	transform: translateY(-50%);
}

.scene-preview__auto-tour-motion-indicator-dot:nth-child(2) {
	animation-delay: 500ms;
}

.scene-preview__auto-tour-motion-indicator-dot:nth-child(3) {
	animation-delay: 1000ms;
}

.scene-preview__auto-tour-motion-indicator-pause {
	position: absolute;
	inset: 0;
	display: none;
	align-items: center;
	justify-content: center;
	gap: 4px;
}

.scene-preview__auto-tour-motion-indicator-pause > span {
	display: block;
	width: 3px;
	height: 13px;
	border-radius: 2px;
	background: #ffd88f;
	box-shadow: 0 0 7px rgba(255, 194, 92, 0.32);
}

.scene-preview__auto-tour-motion-indicator--paused .scene-preview__auto-tour-motion-indicator-route {
	display: none;
}

.scene-preview__auto-tour-motion-indicator--paused .scene-preview__auto-tour-motion-indicator-pause {
	display: flex;
}

@keyframes scene-preview-auto-tour-indicator-enter {
	from {
		opacity: 0;
		transform: translate(-50%, -7px) scale(0.96);
	}
	to {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}
}

@keyframes scene-preview-auto-tour-route-dot {
	0% {
		opacity: 0;
		transform: translate(0, -50%) scale(0.65);
	}
	18% {
		opacity: 1;
	}
	78% {
		opacity: 1;
	}
	100% {
		opacity: 0;
		transform: translate(21px, -50%) scale(0.9);
	}
}

@media (prefers-reduced-motion: reduce) {
	.scene-preview__auto-tour-motion-indicator,
	.scene-preview__auto-tour-motion-indicator-dot {
		animation: none;
	}
	.scene-preview__auto-tour-motion-indicator-dot {
		opacity: 0.88;
	}
	.scene-preview__auto-tour-motion-indicator-dot:nth-child(2) {
		transform: translate(10px, -50%);
	}
	.scene-preview__auto-tour-motion-indicator-dot:nth-child(3) {
		transform: translate(20px, -50%);
	}
}

.scene-preview__auto-tour-notice-layer {
	position: absolute;
	inset: 0;
	z-index: 2350;
	box-sizing: border-box;
	padding: calc(20% + env(safe-area-inset-top, 0px)) 20px 0;
	overflow: hidden;
	pointer-events: none;
}

.scene-preview__auto-tour-notice-layer--with-behavior {
	padding-top: calc(58% + env(safe-area-inset-top, 0px));
}

.scene-preview__auto-tour-notice {
	position: relative;
	box-sizing: border-box;
	width: min(380px, 100%);
	max-width: min(380px, 100%);
	margin: 0 auto;
	padding: 12px 22px 18px;
	color: #effff8;
}

.scene-preview__auto-tour-notice::before {
	content: '';
	position: absolute;
	inset: -52px -74px;
	z-index: -1;
	border-radius: 50%;
	background: radial-gradient(
		ellipse at center,
		rgba(115, 231, 170, 0.2),
		rgba(9, 52, 35, 0.08) 48%,
		transparent 72%
	);
	pointer-events: none;
}

.scene-preview__bubble-layer {
	position: absolute;
	inset: 0;
	z-index: 2160;
	pointer-events: none;
	overflow: hidden;
}

.scene-preview__bubble-layer--transient {
	z-index: 2300;
}

.scene-preview__bubble-layer--transient .scene-preview__bubble {
	top: 35%;
	width: min(380px, calc(100% - 40px));
	max-width: min(380px, calc(100% - 40px));
	padding: 12px 22px 18px;
	border: 0;
	border-radius: 0;
	background: transparent;
	box-shadow: none;
	backdrop-filter: none;
	-webkit-backdrop-filter: none;
	color: #effff8;
	transform: translate(
		calc(-50% + var(--behavior-bubble-offset-x, 0px)),
		calc(-50% + var(--behavior-bubble-offset-y, 0px))
	);
}

.scene-preview__bubble-layer--transient .scene-preview__bubble::before {
	content: '';
	position: absolute;
	inset: -52px -74px;
	border-radius: 50%;
	background:
		radial-gradient(ellipse at center, rgba(115, 231, 170, 0.2), rgba(9, 52, 35, 0.08) 48%, transparent 72%);
	pointer-events: none;
	z-index: -1;
}

.scene-preview__success-prompt {
	position: relative;
	display: flex;
	width: 100%;
	flex-direction: column;
	align-items: center;
	text-align: center;
}

.scene-preview__success-prompt-eyebrow {
	color: rgba(196, 255, 224, 0.86);
	font-size: 0.8rem;
	font-weight: 700;
	line-height: 1.2;
	letter-spacing: 0.32em;
	text-shadow: 0 2px 10px rgba(41, 210, 133, 0.34);
	animation: scene-preview-success-prompt-fade-up 300ms 30ms ease-out both;
}

.scene-preview__success-prompt-title {
	margin-top: 8px;
	color: #f4fff9;
	font-size: clamp(1.55rem, 2vw, 1.9rem);
	font-weight: 750;
	line-height: 1.3;
	letter-spacing: 0.025em;
	text-shadow:
		0 2px 12px rgba(1, 17, 10, 0.58),
		0 0 22px rgba(115, 231, 170, 0.18);
	word-break: break-word;
	text-wrap: balance;
	animation: scene-preview-success-prompt-fade-up 340ms 90ms ease-out both;
}

.scene-preview__success-prompt-divider {
	display: flex;
	width: min(280px, 84%);
	align-items: center;
	gap: 8px;
	margin: 13px 0 12px;
	transform-origin: center;
	animation: scene-preview-success-prompt-line 360ms 190ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

.scene-preview__success-prompt-rule {
	flex: 1 1 auto;
	height: 1px;
	background: linear-gradient(90deg, transparent, rgba(185, 255, 218, 0.78));
}

.scene-preview__success-prompt-rule:last-child {
	background: linear-gradient(90deg, rgba(185, 255, 218, 0.78), transparent);
}

.scene-preview__success-prompt-diamond {
	width: 7px;
	height: 7px;
	flex: 0 0 7px;
	border: 1px solid rgba(185, 255, 218, 0.8);
	background: rgba(115, 231, 170, 0.18);
	box-shadow: 0 0 10px rgba(115, 231, 170, 0.38);
	transform: rotate(45deg);
}

.scene-preview__success-prompt-status {
	width: min(320px, 100%);
	padding: 10px 22px;
	border: 1px solid rgba(157, 255, 207, 0.2);
	border-radius: 10px;
	background: linear-gradient(90deg, rgba(31, 103, 70, 0.08), rgba(115, 231, 170, 0.2), rgba(31, 103, 70, 0.08));
	box-shadow: inset 0 1px 0 rgba(227, 255, 240, 0.12);
	backdrop-filter: blur(14px) saturate(1.12);
	-webkit-backdrop-filter: blur(14px) saturate(1.12);
	color: #dffff0;
	font-size: 0.96rem;
	font-weight: 700;
	line-height: 1.35;
	letter-spacing: 0.18em;
	animation: scene-preview-success-prompt-fade-up 320ms 260ms ease-out both;
}

.scene-preview__bubble-layer--transient .scene-preview__bubble--anim-float {
	animation: scene-preview-transient-bubble-float 480ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes scene-preview-transient-bubble-float {
	from {
		opacity: 0;
		transform: translate(
			calc(-50% + var(--behavior-bubble-offset-x, 0px)),
			calc(-50% + var(--behavior-bubble-offset-y, 0px) + 12px)
		);
	}
	to {
		opacity: 1;
		transform: translate(
			calc(-50% + var(--behavior-bubble-offset-x, 0px)),
			calc(-50% + var(--behavior-bubble-offset-y, 0px))
		);
	}
}

@keyframes scene-preview-success-prompt-fade-up {
	from {
		opacity: 0;
		transform: translateY(8px);
	}
	to {
		opacity: 1;
		transform: translateY(0);
	}
}

@keyframes scene-preview-success-prompt-line {
	from {
		opacity: 0;
		transform: scaleX(0.2);
	}
	to {
		opacity: 1;
		transform: scaleX(1);
	}
}

@media (prefers-reduced-motion: reduce) {
	.scene-preview__bubble-layer--transient .scene-preview__bubble,
	.scene-preview__success-prompt-eyebrow,
	.scene-preview__success-prompt-title,
	.scene-preview__success-prompt-divider,
	.scene-preview__success-prompt-status {
		animation: none;
	}
}

.scene-preview__bubble {
	position: absolute;
	left: 50%;
	top: clamp(28px, 12vh, 108px);
	max-width: min(440px, calc(100% - 32px));
	padding: 12px 16px;
	border-radius: 18px;
	border: 1px solid rgba(159, 214, 255, 0.22);
	background: linear-gradient(180deg, rgba(10, 16, 28, 0.92), rgba(18, 28, 42, 0.88));
	box-shadow: 0 22px 48px rgba(0, 0, 0, 0.28);
	backdrop-filter: blur(12px);
	transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), var(--behavior-bubble-offset-y, 0px));
	will-change: transform, opacity;
	color: #f7fbff;
	text-align: center;
}

.scene-preview__bubble--node-anchored {
	transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(-100% + var(--behavior-bubble-offset-y, 0px)));
}

.scene-preview__bubble-message {
	margin: 0;
	font-size: 0.95rem;
	font-weight: 600;
	line-height: 1.45;
	letter-spacing: 0.01em;
	word-break: break-word;
	text-wrap: pretty;
}

.scene-preview__bubble--variant-info {
	border-color: rgba(122, 198, 255, 0.26);
	background: linear-gradient(180deg, rgba(8, 20, 36, 0.94), rgba(18, 42, 66, 0.88));
	box-shadow: 0 22px 48px rgba(4, 31, 56, 0.28);
}

.scene-preview__bubble--variant-success {
	border-color: rgba(115, 231, 170, 0.32);
	background: linear-gradient(180deg, rgba(8, 32, 24, 0.94), rgba(18, 62, 42, 0.88));
	box-shadow: 0 22px 48px rgba(9, 54, 34, 0.3);
}

.scene-preview__bubble--variant-warning {
	border-color: rgba(255, 198, 104, 0.34);
	background: linear-gradient(180deg, rgba(40, 24, 8, 0.94), rgba(74, 44, 16, 0.88));
	box-shadow: 0 22px 48px rgba(72, 41, 10, 0.28);
}

.scene-preview__bubble--variant-danger {
	border-color: rgba(255, 132, 132, 0.34);
	background: linear-gradient(180deg, rgba(42, 10, 14, 0.94), rgba(78, 18, 26, 0.88));
	box-shadow: 0 22px 48px rgba(62, 10, 20, 0.32);
}

.scene-preview__bubble--anim-fade {
	animation: scene-preview-bubble-fade 220ms ease-out;
}

.scene-preview__bubble--anim-float {
	animation: scene-preview-bubble-float 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.scene-preview__bubble--anim-scale {
	animation: scene-preview-bubble-scale 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.scene-preview__bubble--anim-shake {
	animation: scene-preview-bubble-shake 360ms ease-out;
}

@keyframes scene-preview-bubble-fade {
	from {
		opacity: 0;
	}
	to {
		opacity: 1;
	}
}

@keyframes scene-preview-bubble-float {
	from {
		opacity: 0;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(var(--behavior-bubble-offset-y, 0px) + 12px));
	}
	to {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), var(--behavior-bubble-offset-y, 0px));
	}
}

@keyframes scene-preview-bubble-scale {
	from {
		opacity: 0;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), var(--behavior-bubble-offset-y, 0px)) scale(0.92);
	}
	to {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), var(--behavior-bubble-offset-y, 0px)) scale(1);
	}
}

@keyframes scene-preview-bubble-shake {
	0% {
		opacity: 0;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(var(--behavior-bubble-offset-y, 0px) + 6px));
	}
	35% {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px) - 6px), var(--behavior-bubble-offset-y, 0px));
	}
	55% {
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px) + 5px), var(--behavior-bubble-offset-y, 0px));
	}
	75% {
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px) - 3px), var(--behavior-bubble-offset-y, 0px));
	}
	100% {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), var(--behavior-bubble-offset-y, 0px));
	}
}

.scene-preview__bubble--node-anchored.scene-preview__bubble--anim-float {
	animation: scene-preview-bubble-float-anchored 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.scene-preview__bubble--node-anchored.scene-preview__bubble--anim-scale {
	animation: scene-preview-bubble-scale-anchored 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.scene-preview__bubble--node-anchored.scene-preview__bubble--anim-shake {
	animation: scene-preview-bubble-shake-anchored 360ms ease-out;
}

@keyframes scene-preview-bubble-float-anchored {
	from {
		opacity: 0;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(-100% + var(--behavior-bubble-offset-y, 0px) + 12px));
	}
	to {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(-100% + var(--behavior-bubble-offset-y, 0px)));
	}
}

@keyframes scene-preview-bubble-scale-anchored {
	from {
		opacity: 0;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(-100% + var(--behavior-bubble-offset-y, 0px))) scale(0.92);
	}
	to {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(-100% + var(--behavior-bubble-offset-y, 0px))) scale(1);
	}
}

@keyframes scene-preview-bubble-shake-anchored {
	0% {
		opacity: 0;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(-100% + var(--behavior-bubble-offset-y, 0px) + 6px));
	}
	35% {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px) - 6px), calc(-100% + var(--behavior-bubble-offset-y, 0px)));
	}
	55% {
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px) + 5px), calc(-100% + var(--behavior-bubble-offset-y, 0px)));
	}
	75% {
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px) - 3px), calc(-100% + var(--behavior-bubble-offset-y, 0px)));
	}
	100% {
		opacity: 1;
		transform: translate(calc(-50% + var(--behavior-bubble-offset-x, 0px)), calc(-100% + var(--behavior-bubble-offset-y, 0px)));
	}
}

.scene-preview__waypoint-menu {
	position: absolute;
	left: 18px;
	top: 50%;
	z-index: 2170;
	display: flex;
	align-items: center;
	transform: translateY(-50%);
	pointer-events: none;
}

.scene-preview__waypoint-menu-dismiss {
	position: fixed;
	inset: 0;
	z-index: 0;
	pointer-events: auto;
}

.scene-preview__waypoint-menu-trigger {
	position: relative;
	z-index: 2;
	display: inline-flex;
	align-items: center;
	gap: 8px;
	min-width: 54px;
	height: 52px;
	padding: 0 14px;
	border: 1px solid rgba(151, 214, 255, 0.24);
	border-radius: 16px;
	background: linear-gradient(180deg, rgba(10, 24, 39, 0.88), rgba(8, 16, 28, 0.82));
	box-shadow: 0 16px 32px rgba(0, 0, 0, 0.28);
	color: #eef8ff;
	font: inherit;
	font-size: 0.82rem;
	font-weight: 700;
	letter-spacing: 0.04em;
	cursor: pointer;
	pointer-events: auto;
	backdrop-filter: blur(14px);
	transition:
		border-color 160ms ease,
		background-color 160ms ease,
		transform 160ms ease;
}

.scene-preview__waypoint-menu-trigger:hover,
.scene-preview__waypoint-menu-trigger.is-open {
	border-color: rgba(124, 220, 255, 0.58);
	background: linear-gradient(180deg, rgba(14, 42, 60, 0.94), rgba(8, 24, 38, 0.9));
	transform: translateX(2px);
}

.scene-preview__waypoint-menu-trigger:focus-visible,
.scene-preview__waypoint-menu-item:focus-visible {
	outline: 2px solid #8be7ff;
	outline-offset: 2px;
}

.scene-preview__waypoint-menu-panel {
	position: absolute;
	left: calc(100% + 10px);
	top: 50%;
	z-index: 2;
	width: min(320px, calc(100vw - 100px));
	max-height: min(62vh, 520px);
	padding: 12px;
	overflow: hidden;
	border: 1px solid rgba(151, 214, 255, 0.22);
	border-radius: 18px;
	background: linear-gradient(180deg, rgba(9, 21, 35, 0.96), rgba(7, 14, 25, 0.92));
	box-shadow: 0 24px 56px rgba(0, 0, 0, 0.44);
	color: #f3f9ff;
	transform: translateY(-50%);
	pointer-events: auto;
	backdrop-filter: blur(18px) saturate(1.12);
}

.scene-preview__waypoint-menu-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	padding: 2px 2px 10px;
}

.scene-preview__waypoint-menu-title {
	font-size: 0.92rem;
	font-weight: 750;
	letter-spacing: 0.04em;
}

.scene-preview__waypoint-menu-subtitle {
	margin-top: 3px;
	color: rgba(221, 238, 250, 0.62);
	font-size: 0.7rem;
}

.scene-preview__waypoint-menu-list {
	display: flex;
	max-height: calc(min(62vh, 520px) - 66px);
	flex-direction: column;
	gap: 8px;
	overflow-y: auto;
	overscroll-behavior: contain;
}

.scene-preview__waypoint-menu-item {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: 11px;
	width: 100%;
	min-height: 56px;
	padding: 9px 11px;
	border: 1px solid rgba(255, 255, 255, 0.08);
	border-radius: 13px;
	background: rgba(255, 255, 255, 0.045);
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
	transition:
		border-color 150ms ease,
		background-color 150ms ease,
		transform 150ms ease;
}

.scene-preview__waypoint-menu-item:hover:not(:disabled) {
	border-color: rgba(123, 222, 255, 0.4);
	background: rgba(91, 187, 230, 0.12);
	transform: translateX(2px);
}

.scene-preview__waypoint-menu-item:disabled {
	cursor: default;
	opacity: 0.58;
}

.scene-preview__waypoint-menu-item.is-unavailable {
	border-color: rgba(255, 166, 120, 0.16);
}

.scene-preview__waypoint-menu-copy {
	display: flex;
	min-width: 0;
	flex-direction: column;
	gap: 4px;
}

.scene-preview__waypoint-menu-item-title {
	overflow: hidden;
	font-size: 0.83rem;
	font-weight: 700;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.scene-preview__waypoint-menu-item-meta {
	overflow: hidden;
	color: rgba(221, 238, 250, 0.58);
	font-size: 0.68rem;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.scene-preview__stats {
	position: absolute;
	top: 16px;
	left: 16px;
	display: flex;
	flex-direction: column;
	gap: 8px;
	z-index: 2200;
	pointer-events: none;
}

.scene-preview__instanced-culling-label {
	position: absolute;
	top: 16px;
	right: 16px;
	z-index: 2200;
	pointer-events: none;
}

.scene-preview__stats :deep(.scene-preview__stats-panel) {
	display: inline-block;
}

.scene-preview__stats :deep(.scene-preview__stats-panel canvas) {
	box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35);
	background: rgba(18, 20, 34, 0.92);
	border-radius: 6px;
}

.scene-preview__stats-fallback {
	padding: 6px 10px;
	border-radius: 8px;
	background: rgba(18, 20, 34, 0.92);
	box-shadow: 0 8px 22px rgba(0, 0, 0, 0.3);
	color: #f0f4ff;
	font-size: 0.78rem;
	font-family: 'JetBrains Mono', 'SFMono-Regular', Consolas, monospace;
}

.scene-preview__stats-fallback--mono {
	white-space: pre-wrap;
	word-break: break-word;
	max-width: min(100%, 520px);
}

.scene-preview__debug-overlay {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.scene-preview__budget-panel {
	position: absolute;
	top: 64px;
	right: 16px;
	z-index: 2200;
	pointer-events: auto;
}

.scene-preview__particle-debug-card {
	display: grid;
	gap: 6px;
	padding: 10px 12px;
	border-radius: 10px;
	background: rgba(14, 18, 30, 0.96);
	box-shadow: 0 8px 22px rgba(0, 0, 0, 0.3);
	border: 1px solid rgba(255, 255, 255, 0.08);
	color: #f0f4ff;
	max-width: 420px;
}

.scene-preview__particle-debug-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 10px;
}

.scene-preview__particle-debug-title {
	font-size: 0.82rem;
	font-weight: 600;
	line-height: 1.25;
}

.scene-preview__particle-debug-status {
	font-size: 0.7rem;
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.08em;
	white-space: nowrap;
}

.scene-preview__particle-debug-status--ok {
	color: #8cffc8;
}

.scene-preview__particle-debug-status--warn {
	color: #ffd38a;
}

.scene-preview__particle-debug-status--danger {
	color: #ff9a9a;
}

.scene-preview__particle-debug-meta {
	display: grid;
	gap: 2px;
	font-size: 0.73rem;
	line-height: 1.4;
	color: rgba(240, 244, 255, 0.82);
	font-family: 'JetBrains Mono', 'SFMono-Regular', Consolas, monospace;
}

.scene-preview__preload-overlay {
	position: absolute;
	inset: 0;
	z-index: 2350;
	pointer-events: none;
}

.scene-preview__transition-flash {
	position: absolute;
	inset: 0;
	background: rgba(255, 255, 255, 0.28);
	opacity: 0;
	transition: opacity 160ms ease;
	pointer-events: none;
	z-index: 0;
}

.scene-preview__transition-flash--active {
	opacity: 1;
	pointer-events: auto;
}

.scene-preview__preload-card-wrap {
	position: absolute;
	top: 80px;
	left: 50%;
	transform: translateX(-50%);
	pointer-events: none;
	z-index: 1;
}

.scene-preview__preload-card {
	min-width: 240px;
	padding: 12px 16px;
	display: flex;
	flex-direction: column;
	gap: 12px;
	background: rgba(18, 18, 32, 0.92);
	box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
	border-radius: 12px;
	pointer-events: auto;
}

.scene-preview__preload-title {
	font-size: 0.95rem;
	font-weight: 600;
	text-align: center;
	color: #f5f7ff;
}

.scene-preview__preload-detail {
	font-size: 0.8rem;
	line-height: 1.45;
	text-align: center;
	color: rgba(245, 247, 255, 0.78);
	margin-top: 6px;
	margin-bottom: 4px;
}

.scene-preview__progress {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.scene-preview__progress-bar {
	position: relative;
	width: 100%;
	height: 10px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.12);
	overflow: hidden;
}

.scene-preview__progress-bar-fill {
	position: absolute;
	top: 0;
	left: 0;
	height: 100%;
	width: var(--progress, 0%);
	background: linear-gradient(90deg, #4facfe, #00f2fe, #4facfe);
	background-size: 200% 100%;
	animation: scene-preview-progress-shimmer 1.5s linear infinite;
	transition: width 0.3s ease;
	box-shadow: 0 0 12px rgba(79, 172, 254, 0.45);
}

@keyframes scene-preview-progress-shimmer {
	0% {
		background-position: 0% 0;
	}
	100% {
		background-position: 200% 0;
	}
}

@keyframes scene-preview-purpose-flow {
	0% {
		background-position: 0% 50%;
	}
	50% {
		background-position: 100% 50%;
	}
	100% {
		background-position: 0% 50%;
	}
}

@keyframes scene-preview-purpose-shine {
	0% {
		background-position: 50% 130%;
	}
	50% {
		background-position: 50% -10%;
	}
	100% {
		background-position: 50% 130%;
	}
}

.scene-preview__progress-stats {
	display: flex;
	justify-content: space-between;
	align-items: center;
	font-size: 0.8rem;
	color: rgba(245, 247, 255, 0.8);
}

.scene-preview__progress-percent {
	font-weight: 700;
	color: #5ac8ff;
}

.scene-preview__progress-bytes {
	font-family: 'JetBrains Mono', 'SFMono-Regular', Consolas, monospace;
}

.scene-preview__resource-list {
	display: flex;
	flex-direction: column;
	gap: 10px;
	max-height: 220px;
	overflow-y: auto;
	padding-right: 4px;
}

.scene-preview__resource-item {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 8px 10px;
	background: rgba(255, 255, 255, 0.06);
	border-radius: 10px;
	backdrop-filter: blur(6px);
}

.scene-preview__resource-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	font-size: 0.78rem;
	color: rgba(245, 247, 255, 0.85);
}

.scene-preview__resource-name {
	flex: 1 1 auto;
	margin-right: 8px;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.scene-preview__resource-bytes {
	font-family: 'JetBrains Mono', 'SFMono-Regular', Consolas, monospace;
	font-size: 0.72rem;
	color: rgba(245, 247, 255, 0.65);
}

.scene-preview__resource-value {
	font-family: 'JetBrains Mono', 'SFMono-Regular', Consolas, monospace;
	font-size: 0.75rem;
	color: #5ac8ff;
}

.scene-preview__resource-progress-bar {
	height: 8px;
}

.scene-preview__progress-bar-fill--complete {
	animation: none;
	background: linear-gradient(90deg, #43e97b, #38f9d7);
	box-shadow: 0 0 12px rgba(67, 233, 123, 0.4);
}

.scene-preview__preload-label {
	font-size: 0.8rem;
	text-align: center;
	color: rgba(245, 247, 255, 0.75);
}

.scene-preview__update-banner {
	position: absolute;
	top: 16px;
	left: 50%;
	transform: translateX(-50%);
	pointer-events: none;
}

.scene-preview__update-chip {
	pointer-events: auto;
	background: rgba(18, 18, 32, 0.9);
	color: #f5f7ff;
	box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
}

.scene-preview__mouse-hint {
	position: absolute;
	top: 64px;
	left: 50%;
	transform: translateX(-50%);
	pointer-events: none;
}

.scene-preview__mouse-hint :deep(.v-chip) {
	pointer-events: auto;
}

.scene-preview__alert {
	position: absolute;
	top: 16px;
	right: 16px;
	max-width: 320px;
	background: rgba(255, 183, 77, 0.1);
	backdrop-filter: blur(10px);
}

.scene-preview__purpose-controls {
	position: absolute;
	left: 0;
	top: 0;
	display: flex;
	flex-direction: column;
	align-items: stretch;
	gap: 8px;
	z-index: 1900;
	pointer-events: auto;
	width: max-content;
	max-width: min(220px, calc(100vw - 24px));
	padding: 0;
	overflow: visible;
}


.scene-preview__purpose-button {
	--purpose-accent-start: #4c6fff;
	--purpose-accent-mid: #20d4ff;
	--purpose-accent-end: #63ffd6;
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	padding: 0 12px;
	height: 34px;
	min-width: 104px;
	width: 100%;
	border-radius: 999px;
	box-sizing: border-box;
	z-index: 0;
	color: #f9fbff !important;
	background: linear-gradient(135deg, var(--purpose-accent-start), var(--purpose-accent-mid), var(--purpose-accent-end));
	background-size: 240% 240%;
	box-shadow: 0 12px 24px rgba(24, 196, 255, 0.22);
	animation: scene-preview-purpose-flow 7s ease infinite;
	transition: transform 0.25s ease, box-shadow 0.25s ease, filter 0.25s ease;
	letter-spacing: 0.02em;
	text-transform: none;
	font-weight: 600;
	filter: saturate(0.95);
	overflow: visible;
}

.scene-preview__purpose-button::before {
	content: '';
	position: absolute;
	top: 50%;
	left: 50%;
	width: calc(100% + 28px);
	height: calc(100% + 28px);
	border-radius: inherit;
	background: linear-gradient(135deg, var(--purpose-accent-start), var(--purpose-accent-mid), var(--purpose-accent-end));
	transform: translate(-50%, -50%);
	filter: blur(28px);
	opacity: 0.55;
	transition: opacity 0.35s ease, filter 0.35s ease;
	pointer-events: none;
	z-index: -2;
}

.scene-preview__purpose-button::after {
	content: '';
	position: absolute;
	inset: 2px;
	border-radius: inherit;
	border: 1px solid rgba(255, 255, 255, 0.24);
	box-shadow: inset 0 0 18px rgba(255, 255, 255, 0.12);
	opacity: 0.7;
	background-size: 140% 220%;
	background-position: 50% 130%;
	transition: opacity 0.35s ease, border-color 0.35s ease, box-shadow 0.35s ease;
	pointer-events: none;
	z-index: -1;
}

.scene-preview__purpose-button:hover {
	transform: translateY(-2px) scale(1.02);
	box-shadow: 0 18px 34px rgba(24, 196, 255, 0.34);
	filter: saturate(1.05);
}

.scene-preview__purpose-button:hover::before {
	opacity: 0.82;
	filter: blur(48px);
}

.scene-preview__purpose-button:hover::after {
	opacity: 0.92;
	border-color: rgba(255, 255, 255, 0.4);
	box-shadow: inset 0 0 22px rgba(255, 255, 255, 0.18);
}

.scene-preview__purpose-button:focus-visible {
	outline: none;
	box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.28), 0 18px 36px rgba(24, 196, 255, 0.38);
	filter: saturate(1.1);
}

.scene-preview__purpose-button:focus-visible::before {
	opacity: 0.9;
	filter: blur(56px);
}

.scene-preview__purpose-button:focus-visible::after {
	opacity: 0.96;
	border-color: rgba(255, 255, 255, 0.55);
	box-shadow: inset 0 0 26px rgba(255, 255, 255, 0.2);
}

.scene-preview__purpose-button:active {
	transform: translateY(0) scale(0.99);
}

.scene-preview__purpose-button--active {
	filter: saturate(1.12) brightness(1.03);
	box-shadow: 0 26px 58px rgba(86, 210, 255, 0.55);
	animation-duration: 4s;
}

.scene-preview__purpose-button--active::before {
	opacity: 0.95;
	filter: blur(60px);
}

.scene-preview__purpose-button--active::after {
	opacity: 1;
	border-color: rgba(255, 255, 255, 0.68);
	box-shadow: inset 0 0 28px rgba(255, 255, 255, 0.22);
	animation-duration: 3.2s;
}

.scene-preview__purpose-button--watch {
	--purpose-accent-start: #455bff;
	--purpose-accent-mid: #24c6ff;
	--purpose-accent-end: #6ffff2;
}

.scene-preview__purpose-button--level {
	--purpose-accent-start: #ff7b54;
	--purpose-accent-mid: #ffb26b;
	--purpose-accent-end: #ffd56f;
}

.scene-preview__purpose-button :deep(.v-btn__content) {
	position: relative;
	z-index: 1;
	gap: 6px;
	font-weight: 600;
	font-size: 0.76rem;
	text-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
	justify-content: center;
	width: 100%;
}

.scene-preview__drive-panel {
	position: absolute;
	left: 20px;
	bottom: 20px;
	z-index: 2150;
	width: 240px;
	pointer-events: none;
}

.scene-preview__drive-start-button {
	position: absolute;
	left: 24px;
	bottom: 220px;
	z-index: 2150;
	font-weight: 600;
	letter-spacing: 0.04em;
}

.scene-preview__drive-panel-inner {
	padding: 12px 14px;
	border-radius: 18px;
	background: rgba(6, 10, 18, 0.52);
	border: 1px solid rgba(255, 255, 255, 0.1);
	box-shadow: 0 18px 38px rgba(4, 6, 12, 0.5);
	backdrop-filter: blur(16px);
	color: #f5f7ff;
	pointer-events: auto;
}

.scene-preview__drive-heading {
	display: flex;
	align-items: center;
	gap: 10px;
}

.scene-preview__drive-heading-text {
	flex: 1 1 auto;
	min-width: 0;
	display: flex;
	flex-direction: column;
}

.scene-preview__drive-heading-label {
	font-size: 0.9rem;
	font-weight: 600;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.scene-preview__drive-heading-hint {
	font-size: 0.68rem;
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: rgba(245, 247, 255, 0.55);
}

.scene-preview__drive-camera-toggle {
	min-width: 0;
}

.scene-preview__drive-camera-toggle :deep(.v-btn__overlay) {
	opacity: 0;
}

.scene-preview__drive-exit {
	min-width: 0;
	text-transform: none;
	font-weight: 600;
	letter-spacing: 0.04em;
}

.scene-preview__drive-exit :deep(.v-btn__content) {
	gap: 4px;
}

.scene-preview__drive-controls {
	margin-top: 10px;
	display: grid;
	grid-template-columns: 48px minmax(0, 1fr);
	align-items: center;
	gap: 12px;
}

.scene-preview__speed-display {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 1px;
	color: #f5f7ff;
	text-align: left;
	white-space: nowrap;
}

.scene-preview__speed-display-value {
	font-size: 1.35rem;
	font-weight: 600;
	line-height: 1;
	color: #9fd6ff;
}

.scene-preview__speed-display-unit {
	font-size: 0.68rem;
	line-height: 1.2;
	letter-spacing: 0.08em;
	opacity: 0.8;
}

.scene-preview__pedal-row {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	gap: 4px;
}

.scene-preview__character-controls {
	margin-top: 12px;
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.scene-preview__character-row {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	gap: 8px;
}

.scene-preview__pedal-button {
	min-height: 38px;
	border-radius: 50%;
	aspect-ratio: 1 / 1;
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1);
}

.scene-preview__drive-controls .scene-preview__pedal-button {
	width: 100%;
	min-width: 0;
	height: 36px;
	min-height: 36px;
	aspect-ratio: auto;
}

.scene-preview__pedal-button--active {
	box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35), 0 8px 14px rgba(0, 0, 0, 0.35);
}

.scene-preview__pedal-button--reset {
	background: rgba(63, 201, 255, 0.2) !important;
	box-shadow: inset 0 0 0 1px rgba(63, 201, 255, 0.35);
}


.scene-preview__purpose-button :deep(.v-icon) {
	font-size: 22px;
}

.scene-preview__purpose-button :deep(.v-btn__overlay),
.scene-preview__purpose-button :deep(.v-btn__underlay) {
	opacity: 0;
}

.scene-preview__purpose-label {
	position: relative;
	z-index: 1;
	display: inline-block;
	max-width: 100%;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
	font-size: 0.76rem;
	line-height: 1;
}

.scene-preview__watch-leave {
	position: absolute;
	left: 50%;
	bottom: 24px;
	transform: translateX(-50%);
	z-index: 1900;
	pointer-events: auto;
}

.scene-preview__watch-actions {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px 12px;
	border-radius: 999px;
	background: rgba(18, 18, 32, 0.72);
	backdrop-filter: blur(14px);
	box-shadow: 0 18px 40px rgba(16, 18, 30, 0.24);
}

.scene-preview__watch-action {
	min-width: 120px;
	height: 44px;
	padding: 0 18px;
	border-radius: 999px;
}

.scene-preview__watch-action :deep(.v-btn__content) {
	letter-spacing: 0.04em;
}

.scene-preview__watch-action :deep(.v-btn__overlay),
.scene-preview__watch-action :deep(.v-btn__underlay) {
	opacity: 0;
}

@media (max-width: 720px) {
	.scene-preview__waypoint-menu {
		left: max(12px, env(safe-area-inset-left));
		top: 46%;
	}

	.scene-preview__waypoint-menu-trigger {
		width: 52px;
		padding: 0;
		justify-content: center;
	}

	.scene-preview__waypoint-menu-trigger span {
		display: none;
	}

	.scene-preview__waypoint-menu-panel {
		left: calc(100% + 8px);
		width: min(286px, calc(100vw - 82px));
	}

	.scene-preview__purpose-controls {
		flex-direction: column;
		align-items: flex-start;
		gap: 12px;
		left: 16px;
		bottom: 16px;
	}

	.scene-preview__purpose-button {
		min-width: 0;
		width: 180px;
	}

	.scene-preview__watch-leave {
		bottom: 16px;
		left: 16px;
		transform: none;
	}

	.scene-preview__watch-actions {
		flex-direction: column;
		align-items: stretch;
		border-radius: 20px;
		padding: 10px;
	}

	.scene-preview__watch-action {
		min-width: 154px;
		width: 100%;
	}
}

.scene-preview__control-bar {
	position: absolute;
	bottom: 24px;
	right: 24px;
	padding: 12px;
	border-radius: 16px;
	background: rgba(18, 18, 32, 0.82);
	color: #f5f7ff;
	backdrop-filter: blur(14px);
	pointer-events: auto;
}

.scene-preview__debug-menu {
	position: absolute;
	top: 16px;
	right: 16px;
	z-index: 1200;
	pointer-events: auto;
}

.scene-preview__debug-menu-card {
	background: rgba(18, 18, 32, 0.94);
	color: #f5f7ff;
	min-width: 220px;
}

.scene-preview__debug-list {
	padding: 8px 6px;
}

.scene-preview__debug-checkbox {
	margin: 0;
}

.scene-preview__debug-hint {
	padding: 0 16px 10px;
	max-width: 240px;
	color: rgba(245, 247, 255, 0.62);
	font-size: 11px;
	line-height: 1.45;
}

.scene-preview__debug-legend {
	display: grid;
	gap: 5px;
	margin: 0 12px 8px;
	padding: 8px 10px;
	border: 1px solid rgba(255, 255, 255, 0.08);
	border-radius: 10px;
	background: rgba(255, 255, 255, 0.05);
	font-size: 11px;
	line-height: 1.35;
}

.scene-preview__debug-legend-title {
	color: rgba(245, 247, 255, 0.82);
	font-weight: 600;
}

.scene-preview__debug-legend-item {
	display: flex;
	align-items: center;
	gap: 7px;
	color: rgba(245, 247, 255, 0.72);
}

.scene-preview__debug-legend-swatch {
	flex: 0 0 auto;
	width: 10px;
	height: 10px;
	border-radius: 2px;
	box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.22);
}

.scene-preview__controls {
	display: flex;
	align-items: center;
	gap: 10px;
}

.scene-preview__control-button {
	flex: 0 0 auto;
}

.scene-preview__control-mode {
	flex: 0 0 auto;
}

.scene-preview__volume-menu {
	padding: 12px 18px;
	border-radius: 12px;
	background: rgba(18, 18, 32, 0.92);
	color: #f5f7ff;
}

.scene-preview__volume-slider {
	height: 160px;
}

/* Behavior overlay floats above the preview canvas */
.scene-preview__behavior-overlay {
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	bottom: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	background: rgba(0, 0, 0, 0.35);
	z-index: 2000; /* above control bar, alerts, etc. */
	pointer-events: auto;
}

.scene-preview__behavior-dialog {
	min-width: 260px;
	max-width: 80vw;
	padding: 16px 18px;
	border-radius: 12px;
	box-shadow: 0 12px 40px rgba(0,0,0,0.45);
	background: rgba(18, 18, 32, 0.96);
	backdrop-filter: blur(10px);
	color: #f5f7ff;
	text-align: center;
	z-index: 2100;
}

.scene-preview__behavior-title {
	margin: 0 0 8px;
	font-size: 16px;
	font-weight: 600;
}

.scene-preview__behavior-message {
	margin: 0 0 12px;
	font-size: 14px;
	opacity: 0.9;
}

.scene-preview__behavior-actions {
	display: flex;
	justify-content: center;
	gap: 10px;
	margin-top: 12px;
}

.scene-preview__behavior-button {
	flex: 0 0 auto;
}

.scene-preview__lantern-overlay {
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	bottom: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	background: rgba(0, 0, 0, 0.45);
	z-index: 2200;
	pointer-events: auto;
	padding: clamp(16px, 4vw, 32px);
}

.scene-preview__lantern-dialog {
	max-width: min(720px, 90vw);
	width: 100%;
	padding: 20px;
	border-radius: 16px;
	background: rgba(14, 18, 28, 0.95);
	box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
	color: #f5f7ff;
	display: flex;
	flex-direction: column;
	gap: 16px;
	backdrop-filter: blur(12px);
	max-height: calc(100vh - clamp(48px, 10vw, 96px));
	overflow: auto;
}

.scene-preview__info-board-overlay {
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	bottom: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: clamp(18px, 4vw, 40px);
	background: transparent;
	z-index: 2250;
	pointer-events: auto;
}

.scene-preview__info-board-card {
	position: absolute;
	width: min(760px, 100%);
	max-height: min(78vh, 820px);
	display: flex;
	flex-direction: column;
	gap: 16px;
	padding: 22px 24px;
	border-radius: 22px;
	background: rgba(10, 16, 26, 0.26);
	box-shadow: 0 24px 72px rgba(0, 0, 0, 0.16);
	backdrop-filter: blur(18px) saturate(140%);
	-webkit-backdrop-filter: blur(18px) saturate(140%);
	color: #eef3ff;
	pointer-events: auto;
	border: 1px solid rgba(255, 255, 255, 0.1);
}

.scene-preview__info-board-header {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16px;
}

.scene-preview__info-board-eyebrow {
	margin: 0 0 4px;
	font-size: 0.72rem;
	text-transform: uppercase;
	letter-spacing: 0.12em;
	color: rgba(224, 230, 241, 0.72);
	font-weight: 700;
}

.scene-preview__info-board-title {
	margin: 0;
	font-size: 1.05rem;
	line-height: 1.35;
	font-weight: 700;
	color: #ffffff;
}

.scene-preview__info-board-close {
	flex: 0 0 auto;
	margin-top: -6px;
	margin-right: -6px;
}

.scene-preview__info-board-body {
	flex: 1 1 auto;
	min-height: 0;
	overflow: auto;
	padding-right: 2px;
	font-size: 0.95rem;
	line-height: 1.75;
	color: rgba(235, 240, 248, 0.95);
	white-space: pre-wrap;
	word-break: break-word;
}

.scene-preview__info-board-loading {
	color: rgba(235, 240, 248, 0.72);
	font-size: 0.92rem;
	padding: 2px 0;
}

.scene-preview__info-board-content {
	min-height: 100%;
}

.scene-preview__lantern-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

.scene-preview__lantern-progress {
	font-size: 0.78rem;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	color: rgba(233, 236, 241, 0.7);
}

.scene-preview__lantern-close {
	color: rgba(233, 236, 241, 0.7);
}

.scene-preview__lantern-body {
	display: grid;
	gap: 18px;
	align-items: center;
}

.scene-preview__lantern-body.layout-imageLeft,
.scene-preview__lantern-body.layout-imageRight {
	align-items: start;
	grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
}

.scene-preview__lantern-body.layout-imageRight {
	direction: rtl;
}

.scene-preview__lantern-body.layout-imageRight .scene-preview__lantern-text {
	direction: ltr;
}

.scene-preview__lantern-image {
	border-radius: 12px;
	overflow: hidden;
	background: rgba(255, 255, 255, 0.08);
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
	display: flex;
	align-items: center;
	justify-content: center;
	width: 100%;
	max-height: min(65vh, 520px);
	margin: 0 auto;
}

.scene-preview__lantern-image img {
	display: block;
	width: auto;
	height: auto;
	max-width: 100%;
	max-height: 100%;
	object-fit: contain;
	margin: 0 auto;
}

.scene-preview__lantern-image-content {
	cursor: zoom-in;
}

.scene-preview__lantern-text {
	display: flex;
	flex-direction: column;
	gap: 10px;
}

.scene-preview__lantern-title {
	margin: 0;
	font-size: 1.2rem;
	font-weight: 600;
}

.scene-preview__lantern-description {
	margin: 0;
	font-size: 0.95rem;
	line-height: 1.5;
	color: rgba(233, 236, 241, 0.85);
}

.scene-preview__lantern-description--loading {
	color: rgba(233, 236, 241, 0.7);
	font-style: italic;
}

.scene-preview__lantern-description--error {
	color: #ff9e9e;
}

.scene-preview__lantern-image-hint {
	font-size: 0.78rem;
	color: rgba(233, 236, 241, 0.6);
	background: rgba(255, 255, 255, 0.06);
	padding: 6px 10px;
	border-radius: 8px;
}

.scene-preview__lantern-fullscreen {
	position: absolute;
	inset: 0;
	z-index: 2400;
	display: flex;
	align-items: center;
	justify-content: center;
	background: radial-gradient(circle at top, rgba(14, 18, 28, 0.96), rgba(4, 6, 12, 0.98));
	backdrop-filter: blur(10px);
	overflow: hidden;
}

.scene-preview__lantern-fullscreen-close {
	position: absolute;
	top: 24px;
	right: 24px;
	z-index: 1;
}

.scene-preview__lantern-fullscreen-stage {
	position: relative;
	width: 100%;
	height: 100%;
	display: flex;
	align-items: center;
	justify-content: center;
	overflow: hidden;
	touch-action: none;
	cursor: grab;
}

.scene-preview__lantern-fullscreen-stage:active {
	cursor: grabbing;
}

.scene-preview__lantern-fullscreen-image {
	display: block;
	max-width: none;
	max-height: none;
	will-change: transform;
	transition: transform 80ms ease-out;
	box-shadow: 0 28px 80px rgba(0, 0, 0, 0.5);
}

.scene-preview__lantern-navigation {
	display: flex;
	justify-content: space-between;
	gap: 12px;
}

.scene-preview__lantern-actions {
	display: flex;
	justify-content: flex-end;
	gap: 12px;
}

@media (max-width: 720px) {
	.scene-preview__lantern-body,
	.scene-preview__lantern-body.layout-imageLeft,
	.scene-preview__lantern-body.layout-imageRight {
		grid-template-columns: 1fr;
	}

	.scene-preview__lantern-dialog {
		padding: 16px;
	}

	.scene-preview__lantern-image {
		max-height: 50vh;
	}
}

@media (max-width: 768px) {
	.scene-preview__alert {
		left: 12px;
		right: 12px;
		max-width: none;
	}

	.scene-preview__control-bar {
		bottom: 16px;
		right: 16px;
		padding: 10px;
	}

	.scene-preview__controls {
		gap: 8px;
	}

	.scene-preview__volume-slider {
		height: 140px;
	}
}
</style>
