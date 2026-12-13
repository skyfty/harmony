import { generateUuid } from '@/utils/uuid'
import type {
  SceneNode,
  SceneNodeComponentMap,
  SceneNodeComponentState,
  NodeComponentType,
  WallDynamicMesh,
  FloorDynamicMesh,
} from '@schema/core'

import {
  BOUNDARY_WALL_COMPONENT_TYPE,
  canAttachBoundaryWallComponent,
  clampBoundaryWallComponentProps,
  cloneBoundaryWallComponentProps,
  createBoundaryWallComponentState,
  WALL_COMPONENT_TYPE,
  resolveWallComponentPropsFromMesh,
  cloneWallComponentProps,
  clampWallProps,
  normalizeWallPostFacing,
  normalizeWallTextureMapping,
  FLOOR_COMPONENT_TYPE,
  resolveFloorComponentPropsFromMesh,
  cloneFloorComponentProps,
  clampFloorComponentProps,
  TERRAIN_FLATTENING_COMPONENT_TYPE,
  clampTerrainFlatteningComponentProps,
  cloneTerrainFlatteningComponentProps,
  createTerrainFlatteningComponentState,
  GUIDE_ROUTE_COMPONENT_TYPE,
  cloneGuideRouteComponentProps,
  clampGuideRouteComponentProps,
  DISPLAY_BOARD_COMPONENT_TYPE,
  clampDisplayBoardComponentProps,
  cloneDisplayBoardComponentProps,
  createDisplayBoardComponentState,
  BILLBOARD_COMPONENT_TYPE,
  clampBillboardComponentProps,
  cloneBillboardComponentProps,
  createBillboardComponentState,
  GUIDEBOARD_COMPONENT_TYPE,
  clampGuideboardComponentProps,
  cloneGuideboardComponentProps,
  createGuideboardComponentState,
  VIEW_POINT_COMPONENT_TYPE,
  clampViewPointComponentProps,
  cloneViewPointComponentProps,
  createViewPointComponentState,
  WARP_GATE_COMPONENT_TYPE,
  clampWarpGateComponentProps,
  cloneWarpGateComponentProps,
  createWarpGateComponentState,
  PLANNING_IMAGES_COMPONENT_TYPE,
  clampPlanningImagesComponentProps,
  clonePlanningImagesComponentProps,
  CHARACTER_CONTROLLER_COMPONENT_TYPE,
  clampCharacterControllerComponentProps,
  CAMERA_ZONE_COMPONENT_TYPE,
  clampCameraZoneComponentProps,
} from '@schema/components'
import {resolveBoundaryWallReferenceNodeId} from '@schema/boundaryWallReference'

const DISPLAY_BOARD_NAME_PATTERN = /^Display\s*Board(?:\b|$)/i
const BILLBOARD_NAME_PATTERN = /^Billboard(?:\b|$)/i

export function cloneComponentProps<T>(props: T): T {
  if (props === null || props === undefined) {
    return props
  }
  if (Array.isArray(props)) {
    return [...props] as unknown as T
  }
  if (typeof props === 'object') {
    return { ...(props as any) } as T
  }
  return props
}

export function cloneComponentState(state: SceneNodeComponentState<any>, typeOverride?: NodeComponentType): SceneNodeComponentState<any> {
  const resolvedType = (typeOverride ?? state.type) as NodeComponentType
  const resolvedId = typeof state.id === 'string' && state.id.trim().length ? state.id : generateUuid()

  const clonedMetadata: Record<string, unknown> | undefined = state.metadata

  return {
    id: resolvedId,
    type: resolvedType,
    enabled: state.enabled ?? true,
    props: cloneComponentProps(state.props),
    metadata: clonedMetadata,
  }
}

export function shouldAutoAttachDisplayBoard(node: SceneNode): boolean {
  const userData = node.userData as Record<string, unknown> | undefined
  if (userData) {
    const directFlag = userData['displayBoard'] === true || userData['isDisplayBoard'] === true
    if (directFlag) {
      return true
    }
  }
  const typeName = typeof node.nodeType === 'string' ? node.nodeType.trim().toLowerCase() : ''
  if (typeName === 'displayboard') {
    return true
  }
  const nodeName = typeof node.name === 'string' ? node.name.trim() : ''
  if (nodeName.length && DISPLAY_BOARD_NAME_PATTERN.test(nodeName)) {
    return true
  }
  return false
}

export function shouldAutoAttachBillboard(node: SceneNode): boolean {
  const userData = node.userData as Record<string, unknown> | undefined
  if (userData) {
    const directFlag = userData['billboard'] === true || userData['isBillboard'] === true
    if (directFlag) {
      return true
    }
  }
  const typeName = typeof node.nodeType === 'string' ? node.nodeType.trim().toLowerCase() : ''
  if (typeName === 'billboard') {
    return true
  }
  const nodeName = typeof node.name === 'string' ? node.name.trim() : ''
  if (nodeName.length && BILLBOARD_NAME_PATTERN.test(nodeName)) {
    return true
  }
  return false
}

export function normalizeNodeComponents(
  node: SceneNode,
  components?: SceneNodeComponentMap,
  options: {
    attachDisplayBoard?: boolean
    attachBillboard?: boolean
    attachGuideboard?: boolean
    attachViewPoint?: boolean
    attachWarpGate?: boolean
    viewPointOverrides?: Record<string, unknown>
  } = {},
): SceneNodeComponentMap | undefined {
  const normalized: SceneNodeComponentMap = {}

  if (components) {
    Object.entries(components).forEach(([rawType, state]) => {
      if (!state) return
      const type = (state.type ?? rawType) as NodeComponentType
      normalized[type] = cloneComponentState(state, type)
    })
  }

  const characterController = normalized[CHARACTER_CONTROLLER_COMPONENT_TYPE]
  if (characterController?.props) {
    normalized[CHARACTER_CONTROLLER_COMPONENT_TYPE] = {
      ...characterController,
      props: clampCharacterControllerComponentProps(characterController.props),
    }
  }

  const cameraZone = normalized[CAMERA_ZONE_COMPONENT_TYPE]
  if (cameraZone?.props) {
    normalized[CAMERA_ZONE_COMPONENT_TYPE] = {
      ...cameraZone,
      props: clampCameraZoneComponentProps(cameraZone.props),
    }
  }

  if (node.dynamicMesh?.type === 'Wall') {
    const baseProps = resolveWallComponentPropsFromMesh(node.dynamicMesh as WallDynamicMesh)
    const existing = normalized[WALL_COMPONENT_TYPE]
    const existingProps = (existing?.props ?? {}) as Partial<any>
    const cornerModels = Array.isArray((existingProps as any).cornerModels)
      ? (existingProps as any).cornerModels
      : (Array.isArray((baseProps as any).cornerModels) ? (baseProps as any).cornerModels : [])

    const nextProps = cloneWallComponentProps(
      clampWallProps({
        height: (existing?.props as { height?: number })?.height ?? baseProps.height,
        width: (existing?.props as { width?: number })?.width ?? baseProps.width,
        thickness: (existing?.props as { thickness?: number })?.thickness ?? baseProps.thickness,
        wallBaseOffsetLocal: (existingProps as { wallBaseOffsetLocal?: unknown }).wallBaseOffsetLocal ?? (baseProps as any).wallBaseOffsetLocal,
        forbidden: (existingProps as { forbidden?: boolean }).forbidden ?? baseProps.forbidden,
        isAirWall: (existingProps as { isAirWall?: boolean }).isAirWall ?? baseProps.isAirWall,
        wallRenderMode: (existingProps as { wallRenderMode?: 'stretch' | 'repeatInstances' | 'texture' }).wallRenderMode ?? (baseProps as any).wallRenderMode,
        repeatInstanceStep: (existingProps as { repeatInstanceStep?: number }).repeatInstanceStep ?? (baseProps as any).repeatInstanceStep,
        bodyAssetId: (existingProps as { bodyAssetId?: string | null }).bodyAssetId ?? baseProps.bodyAssetId,
        bodyTextureAssetId: (existingProps as { bodyTextureAssetId?: string | null }).bodyTextureAssetId ?? baseProps.bodyTextureAssetId,
        bodyTextureLayout: (existingProps as { bodyTextureLayout?: 'stretch' | 'repeat' }).bodyTextureLayout ?? baseProps.bodyTextureLayout,
        bodyHeightMeters: (existingProps as { bodyHeightMeters?: number }).bodyHeightMeters ?? baseProps.bodyHeightMeters,
        bodyVerticalAnchor: (existingProps as { bodyVerticalAnchor?: 'fill' | 'top' | 'center' | 'bottom' }).bodyVerticalAnchor ?? baseProps.bodyVerticalAnchor,
        bodyOffsetY: (existingProps as { bodyOffsetY?: number }).bodyOffsetY ?? baseProps.bodyOffsetY,
        postTextureAssetId: (existingProps as { postTextureAssetId?: string | null }).postTextureAssetId ?? baseProps.postTextureAssetId,
        postSpacingMeters: (existingProps as { postSpacingMeters?: number }).postSpacingMeters ?? baseProps.postSpacingMeters,
        postWidthMeters: (existingProps as { postWidthMeters?: number }).postWidthMeters ?? baseProps.postWidthMeters,
        postHeightMeters: (existingProps as { postHeightMeters?: number }).postHeightMeters ?? baseProps.postHeightMeters,
        postOffsetLocal: ((existingProps as { postOffsetLocal?: unknown }).postOffsetLocal ?? baseProps.postOffsetLocal) as any,
        bodyTextureMapping: normalizeWallTextureMapping(
          (existingProps as { bodyTextureMapping?: unknown }).bodyTextureMapping ?? baseProps.bodyTextureMapping,
        ),
        postTextureMapping: normalizeWallTextureMapping(
          (existingProps as { postTextureMapping?: unknown }).postTextureMapping ?? baseProps.postTextureMapping,
        ),
        postFacing: normalizeWallPostFacing(
          (existingProps as { postFacing?: unknown }).postFacing ?? baseProps.postFacing,
        ),
        headAssetId: (existingProps as { headAssetId?: string | null }).headAssetId ?? baseProps.headAssetId,
        headTextureAssetId: (existingProps as { headTextureAssetId?: string | null }).headTextureAssetId ?? baseProps.headTextureAssetId,
        headTextureMapping: normalizeWallTextureMapping(
          (existingProps as { headTextureMapping?: unknown }).headTextureMapping ?? baseProps.headTextureMapping,
        ),
        headAssetHeight: (existingProps as { headAssetHeight?: number }).headAssetHeight ?? baseProps.headAssetHeight,
        footAssetId: (existingProps as { footAssetId?: string | null }).footAssetId ?? baseProps.footAssetId,
        footTextureAssetId: (existingProps as { footTextureAssetId?: string | null }).footTextureAssetId ?? baseProps.footTextureAssetId,
        footTextureMapping: normalizeWallTextureMapping(
          (existingProps as { footTextureMapping?: unknown }).footTextureMapping ?? baseProps.footTextureMapping,
        ),
        footAssetHeight: (existingProps as { footAssetHeight?: number }).footAssetHeight ?? baseProps.footAssetHeight,
        bodyUvAxis: (existingProps as { bodyUvAxis?: 'auto' | 'u' | 'v' }).bodyUvAxis ?? (baseProps as any).bodyUvAxis,
        headUvAxis: (existingProps as { headUvAxis?: 'auto' | 'u' | 'v' }).headUvAxis ?? (baseProps as any).headUvAxis,
        footUvAxis: (existingProps as { footUvAxis?: 'auto' | 'u' | 'v' }).footUvAxis ?? (baseProps as any).footUvAxis,
        bodyEndCapAssetId: (existingProps as { bodyEndCapAssetId?: string | null }).bodyEndCapAssetId ?? baseProps.bodyEndCapAssetId,
        bodyEndCapOffsetLocal: (existingProps as { bodyEndCapOffsetLocal?: unknown }).bodyEndCapOffsetLocal ?? (baseProps as any).bodyEndCapOffsetLocal,
        headEndCapAssetId: (existingProps as { headEndCapAssetId?: string | null }).headEndCapAssetId ?? baseProps.headEndCapAssetId,
        headEndCapOffsetLocal: (existingProps as { headEndCapOffsetLocal?: unknown }).headEndCapOffsetLocal ?? (baseProps as any).headEndCapOffsetLocal,
        footEndCapAssetId: (existingProps as { footEndCapAssetId?: string | null }).footEndCapAssetId ?? baseProps.footEndCapAssetId,
        footEndCapOffsetLocal: (existingProps as { footEndCapOffsetLocal?: unknown }).footEndCapOffsetLocal ?? (baseProps as any).footEndCapOffsetLocal,
        bodyOrientation: (existingProps as { bodyOrientation?: unknown }).bodyOrientation ?? (baseProps as any).bodyOrientation,
        headOrientation: (existingProps as { headOrientation?: unknown }).headOrientation ?? (baseProps as any).headOrientation,
        footOrientation: (existingProps as { footOrientation?: unknown }).footOrientation ?? (baseProps as any).footOrientation,
        bodyEndCapOrientation: (existingProps as { bodyEndCapOrientation?: unknown }).bodyEndCapOrientation ?? (baseProps as any).bodyEndCapOrientation,
        headEndCapOrientation: (existingProps as { headEndCapOrientation?: unknown }).headEndCapOrientation ?? (baseProps as any).headEndCapOrientation,
        footEndCapOrientation: (existingProps as { footEndCapOrientation?: unknown }).footEndCapOrientation ?? (baseProps as any).footEndCapOrientation,
        cornerModels,
      }),
    )

    const clonedMetadata: Record<string, unknown> | undefined = existing?.metadata

    normalized[WALL_COMPONENT_TYPE] = {
      id: existing?.id && existing.id.trim().length ? existing.id : generateUuid(),
      type: WALL_COMPONENT_TYPE,
      enabled: existing?.enabled ?? true,
      props: nextProps,
      metadata: clonedMetadata,
    }

    const existingBoundaryWall = normalized[BOUNDARY_WALL_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
    const shouldMigrateLegacyForbidden = !existingBoundaryWall && Boolean((existingProps as { forbidden?: boolean }).forbidden)
    if (existingBoundaryWall) {
      const nextBoundaryProps = cloneBoundaryWallComponentProps(
        clampBoundaryWallComponentProps({
          ...(existingBoundaryWall.props as any),
          boundaryReferenceNodeId: resolveBoundaryWallReferenceNodeId(
            node,
            (existingBoundaryWall.props as any)?.boundaryReferenceNodeId,
          ),
        }),
      )
      normalized[BOUNDARY_WALL_COMPONENT_TYPE] = {
        id: existingBoundaryWall.id && existingBoundaryWall.id.trim().length ? existingBoundaryWall.id : generateUuid(),
        type: BOUNDARY_WALL_COMPONENT_TYPE,
        enabled: existingBoundaryWall.enabled ?? true,
        props: nextBoundaryProps,
        metadata: existingBoundaryWall.metadata,
      }
    } else if (shouldMigrateLegacyForbidden) {
      normalized[BOUNDARY_WALL_COMPONENT_TYPE] = {
        ...createBoundaryWallComponentState(node, undefined, { id: generateUuid(), enabled: true }),
      }
    }
  }

  if (node.dynamicMesh?.type === 'Floor') {
    const baseProps = resolveFloorComponentPropsFromMesh(node.dynamicMesh as FloorDynamicMesh)
    const existing = normalized[FLOOR_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
    const existingProps = existing?.props as any | undefined
    const nextProps = cloneFloorComponentProps(
      clampFloorComponentProps({
        smooth: existingProps?.smooth ?? baseProps.smooth,
        thickness: existingProps?.thickness ?? baseProps.thickness,
        sideUvScale: existingProps?.sideUvScale ?? baseProps.sideUvScale,
      }),
    )

    const clonedMetadata: Record<string, unknown> | undefined = existing?.metadata

    normalized[FLOOR_COMPONENT_TYPE] = {
      id: existing?.id && existing.id.trim().length ? existing.id : generateUuid(),
      type: FLOOR_COMPONENT_TYPE,
      enabled: existing?.enabled ?? true,
      props: nextProps,
      metadata: clonedMetadata,
    }

    const legacyTerrainPlatform = existingProps?.terrainPlatform as {
      enabled?: boolean
      edgeMode?: 'slope' | 'wall'
      edgeBlendWidth?: number
      autoClearVegetation?: boolean
    } | undefined
    if (
      legacyTerrainPlatform?.enabled === true
      && !normalized[TERRAIN_FLATTENING_COMPONENT_TYPE]
    ) {
      normalized[TERRAIN_FLATTENING_COMPONENT_TYPE] = createTerrainFlatteningComponentState(
        node,
        {
          heightMode: 'owner',
          edgeMode: legacyTerrainPlatform.edgeMode === 'wall' ? 'wall' : 'slope',
          edgeBlendWidth: legacyTerrainPlatform.edgeBlendWidth,
          autoClearVegetation: legacyTerrainPlatform.autoClearVegetation,
        },
        { id: generateUuid(), enabled: true },
      )
    }
  }

  const existingTerrainFlattening = normalized[TERRAIN_FLATTENING_COMPONENT_TYPE]
  if (existingTerrainFlattening) {
    normalized[TERRAIN_FLATTENING_COMPONENT_TYPE] = {
      ...existingTerrainFlattening,
      id: existingTerrainFlattening.id?.trim().length
        ? existingTerrainFlattening.id
        : generateUuid(),
      type: TERRAIN_FLATTENING_COMPONENT_TYPE,
      enabled: existingTerrainFlattening.enabled ?? true,
      props: cloneTerrainFlatteningComponentProps(
        clampTerrainFlatteningComponentProps(existingTerrainFlattening.props),
      ),
    }
  }

  if (node.dynamicMesh?.type === 'GuideRoute') {
    const existing = normalized[GUIDE_ROUTE_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
    if (existing?.props) {
      const nextProps = cloneGuideRouteComponentProps(
        clampGuideRouteComponentProps(existing.props as any),
      )
      normalized[GUIDE_ROUTE_COMPONENT_TYPE] = {
        ...existing,
        id: existing.id && existing.id.trim().length ? existing.id : generateUuid(),
        type: GUIDE_ROUTE_COMPONENT_TYPE,
        enabled: existing.enabled ?? true,
        props: nextProps,
      }
    }
  }

  const existingDisplayBoard = normalized[DISPLAY_BOARD_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
  const shouldAttachDisplayBoard = options.attachDisplayBoard ?? shouldAutoAttachDisplayBoard(node)
  if (existingDisplayBoard) {
    const nextProps = cloneDisplayBoardComponentProps(clampDisplayBoardComponentProps(existingDisplayBoard.props as any))
    const clonedMetadata: Record<string, unknown> | undefined = existingDisplayBoard.metadata
    normalized[DISPLAY_BOARD_COMPONENT_TYPE] = {
      id: existingDisplayBoard.id && existingDisplayBoard.id.trim().length ? existingDisplayBoard.id : generateUuid(),
      type: DISPLAY_BOARD_COMPONENT_TYPE,
      enabled: existingDisplayBoard.enabled ?? true,
      props: nextProps,
      metadata: clonedMetadata,
    }
  } else if (shouldAttachDisplayBoard) {
    normalized[DISPLAY_BOARD_COMPONENT_TYPE] = {
      ...createDisplayBoardComponentState(node, undefined, { id: generateUuid(), enabled: true }),
    }
  }

  const existingBillboard = normalized[BILLBOARD_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
  const shouldAttachBillboard = options.attachBillboard ?? shouldAutoAttachBillboard(node)
  if (existingBillboard) {
    const nextProps = cloneBillboardComponentProps(clampBillboardComponentProps(existingBillboard.props as any))
    const clonedMetadata: Record<string, unknown> | undefined = existingBillboard.metadata
    normalized[BILLBOARD_COMPONENT_TYPE] = {
      id: existingBillboard.id && existingBillboard.id.trim().length ? existingBillboard.id : generateUuid(),
      type: BILLBOARD_COMPONENT_TYPE,
      enabled: existingBillboard.enabled ?? true,
      props: nextProps,
      metadata: clonedMetadata,
    }
  } else if (shouldAttachBillboard) {
    normalized[BILLBOARD_COMPONENT_TYPE] = {
      ...createBillboardComponentState(node, undefined, { id: generateUuid(), enabled: true }),
    }
  }

  const existingGuideboard = normalized[GUIDEBOARD_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
  if (existingGuideboard) {
    const nextProps = cloneGuideboardComponentProps(clampGuideboardComponentProps(existingGuideboard.props as any))
    const clonedMetadata: Record<string, unknown> | undefined = existingGuideboard.metadata
    normalized[GUIDEBOARD_COMPONENT_TYPE] = {
      id: existingGuideboard.id && existingGuideboard.id.trim().length ? existingGuideboard.id : generateUuid(),
      type: GUIDEBOARD_COMPONENT_TYPE,
      enabled: existingGuideboard.enabled ?? true,
      props: nextProps,
      metadata: clonedMetadata,
    }
  } else if ((options as any).attachGuideboard) {
    normalized[GUIDEBOARD_COMPONENT_TYPE] = {
      ...createGuideboardComponentState(node, undefined, { id: generateUuid(), enabled: true }),
    }
  }

  const existingViewPoint = normalized[VIEW_POINT_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
  if (existingViewPoint) {
    const nextProps = cloneViewPointComponentProps(clampViewPointComponentProps(existingViewPoint.props as any))
    const clonedMetadata: Record<string, unknown> | undefined = existingViewPoint.metadata
    normalized[VIEW_POINT_COMPONENT_TYPE] = {
      id: existingViewPoint.id && existingViewPoint.id.trim().length ? existingViewPoint.id : generateUuid(),
      type: VIEW_POINT_COMPONENT_TYPE,
      enabled: existingViewPoint.enabled ?? true,
      props: nextProps,
      metadata: clonedMetadata,
    }
  } else if ((options as any).attachViewPoint) {
    normalized[VIEW_POINT_COMPONENT_TYPE] = {
      ...createViewPointComponentState(node, (options as any).viewPointOverrides as any, { id: generateUuid(), enabled: true }),
    }
  }

  const existingWarpGate = normalized[WARP_GATE_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
  if (existingWarpGate) {
    normalized[WARP_GATE_COMPONENT_TYPE] = {
      id: existingWarpGate.id && existingWarpGate.id.trim().length ? existingWarpGate.id : generateUuid(),
      type: WARP_GATE_COMPONENT_TYPE,
      enabled: existingWarpGate.enabled ?? true,
      props: cloneWarpGateComponentProps(clampWarpGateComponentProps(existingWarpGate.props as any)),
      metadata: existingWarpGate.metadata,
    }
  } else if ((options as any).attachWarpGate) {
    normalized[WARP_GATE_COMPONENT_TYPE] = {
      ...createWarpGateComponentState(node, undefined, { id: generateUuid(), enabled: true }),
    }
  }

  const existingPlanningImages = normalized[PLANNING_IMAGES_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
  if (existingPlanningImages) {
    const nextProps = clonePlanningImagesComponentProps(
      clampPlanningImagesComponentProps(existingPlanningImages.props as any),
    )
    const clonedMetadata: Record<string, unknown> | undefined = existingPlanningImages.metadata
    normalized[PLANNING_IMAGES_COMPONENT_TYPE] = {
      id: existingPlanningImages.id && existingPlanningImages.id.trim().length ? existingPlanningImages.id : generateUuid(),
      type: PLANNING_IMAGES_COMPONENT_TYPE,
      enabled: existingPlanningImages.enabled ?? true,
      props: nextProps,
      metadata: clonedMetadata,
    }
  }

  const existingBoundaryWall = normalized[BOUNDARY_WALL_COMPONENT_TYPE] as SceneNodeComponentState<any> | undefined
  if (existingBoundaryWall && canAttachBoundaryWallComponent(node)) {
    const nextProps = cloneBoundaryWallComponentProps(
      clampBoundaryWallComponentProps({
        ...(existingBoundaryWall.props as any),
        boundaryReferenceNodeId: resolveBoundaryWallReferenceNodeId(
          node,
          (existingBoundaryWall.props as any)?.boundaryReferenceNodeId,
        ),
      }),
    )
    normalized[BOUNDARY_WALL_COMPONENT_TYPE] = {
      id: existingBoundaryWall.id && existingBoundaryWall.id.trim().length ? existingBoundaryWall.id : generateUuid(),
      type: BOUNDARY_WALL_COMPONENT_TYPE,
      enabled: existingBoundaryWall.enabled ?? true,
      props: nextProps,
      metadata: existingBoundaryWall.metadata,
    }
  }

  return Object.keys(normalized).length ? normalized : undefined
}

export default {
  cloneComponentProps,
  cloneComponentState,
  shouldAutoAttachDisplayBoard,
  shouldAutoAttachBillboard,
  normalizeNodeComponents,
}
