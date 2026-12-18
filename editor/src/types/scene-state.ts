import type { Object3D } from 'three'
import type {
  SceneNode,
  GroundSettings,
  EnvironmentSettings,
  SceneClipboard,
  AssetManifest,
  SceneAssetRegistryEntry,
  SceneAssetOverrideEntry,
  SceneResourceSummary,
} from '@schema/core'
import type { EditorTool } from './editor-tool'
import type { ProjectAsset } from './project-asset'
import type { ProjectDirectory } from './project-directory'
import type { SceneCameraState } from './scene-camera-state'
import type { PanelVisibilityState } from './panel-visibility-state'
import type { SceneHistoryEntry } from './scene-history-entry'
import type { SceneViewportSettings } from './scene-viewport-settings'
import type { SceneMaterial } from '@/types/material'
import type { PlanningSceneData } from '@/types/planning-scene-data'
import type { DeviceAdaptationSettings } from '@schema/deviceAdaptation'

export type SceneLifecycleStatus =
  | 'idle'
  | 'syncing-workspace'
  | 'loading-document'
  | 'hydrating-assets'
  | 'applying-scene'
  | 'preparing-runtime'
  | 'compiling-terrain'
  | 'ready'
  | 'failed'

export interface SceneLifecycleState {
  sessionToken: number
  sceneId: string | null
  status: SceneLifecycleStatus
  progress: number
  detail: string
  error: string | null
}

export interface SceneState {
  currentSceneId: string | null
  currentSceneMeta: {
    name: string
    createdAt: string
    updatedAt: string
    projectId: string
  } | null
  sceneLifecycle: SceneLifecycleState
  sceneSwitchToken: number
  /** Monotonic revision for persisted scene content. Runtime-only UI state is excluded. */
  sceneRevision: number
  isSceneReady: boolean
  nodes: SceneNode[]
  /** Runtime-only cached reference to the current unique ground node derived from nodes. */
  groundNode: SceneNode | null
  materials: SceneMaterial[]
  selectedNodeId: string | null
  selectedNodeIds: string[]

  /** Optional sub-selection for road editing (segment-level). */
  selectedRoadSegment: { nodeId: string; segmentIndex: number } | null
  /** Optional sub-selection for GuideRoute editing (waypoint-level). */
  selectedGuideRouteWaypoint: { nodeId: string; waypointIndex: number } | null
  /** Optional sub-selection for a GuideRoute stop marker. */
  selectedGuideRouteStop: { nodeId: string; stopId: string } | null
  /** Optional UI-only sub-selection for a GuideRoute leg. */
  selectedGuideRouteLegId: string | null
  guideRouteStopSelectionRequestId: number
  activeTool: EditorTool
  projectTree: ProjectDirectory[]
  assetCatalog: Record<string, ProjectAsset[]>
  assetManifest: AssetManifest | null
  assetRegistry: Record<string, SceneAssetRegistryEntry>
  projectOverrideAssets?: Record<string, SceneAssetOverrideEntry>
  sceneOverrideAssets?: Record<string, SceneAssetOverrideEntry>
  resourceSummary?: SceneResourceSummary
  packageDirectoryCache: Record<string, ProjectDirectory[]>
  packageDirectoryLoaded: Record<string, boolean>
  activeDirectoryId: string | null
  selectedAssetId: string | null
  camera: SceneCameraState
  viewportSettings: SceneViewportSettings
  shadowsEnabled: boolean
  
  environment: EnvironmentSettings
  groundSettings: GroundSettings
  deviceAdaptation: DeviceAdaptationSettings
  planningData: PlanningSceneData | null
  panelVisibility: PanelVisibilityState
  projectPanelTreeSize: number
  resourceProviderId: string
  cameraFocusNodeId: string | null
  cameraFocusRequestId: number
  nodeHighlightTargetId: string | null
  nodeHighlightRequestId: number
  clipboard: SceneClipboard | null
  draggingAssetId: string | null
  draggingAssetObject: Object3D | null
  undoStack: SceneHistoryEntry[]
  redoStack: SceneHistoryEntry[]
  isRestoringHistory: boolean
  activeTransformNodeId: string | null
  transformSnapshotCaptured: boolean
  hasUnsavedChanges: boolean
}
