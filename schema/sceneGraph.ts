import * as THREE from 'three';
import type { AssetCacheEntry } from './assetCache';
import {
  SceneMaterialFactory,
  MATERIAL_TEXTURE_SLOTS,
  applyMaterialOverrides,
  resolveOverrideTextureSlots,
  resolveSceneNodeMaterialSlots,
} from './material';
import type { SceneMaterialFactoryOptions } from './material';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { disposeSparkObject } from './sparkRuntimeFacade';
import { collectAssetRegistryEntryIds, collectAssetRegistryLookupIds } from './assetRegistryLookup';
import ResourceCache from './ResourceCache';
import type {
  SceneAssetRegistryEntry,
  SceneJsonExportDocument,
  SceneNode,
  SceneNodeComponentState,
  SceneNodeMaterial,
  SceneOutlineMesh,
  SceneOutlineMeshMap,
  GroundDynamicMesh,
  WallDynamicMesh,
  RoadDynamicMesh,
  FloorDynamicMesh,
  GuideRouteDynamicMesh,
  SceneResourceSummaryEntry,
  SceneMaterialTextureSlot,
  SceneMaterialTextureRef,
} from './core';
import {
  isRuntimeHiddenInPreview,
  isLightweightImportNode,
  isLightweightImportSubtreeNode,
  isExpandedImportedModelRoot,
} from './core';
import { createPrimitiveGeometry } from './primitiveGeometry';
import {
  createWaterSurfaceRuntimeMesh,
  extractWaterSurfaceMeshMetadataFromUserData,
} from './waterSurfaceMesh';
import { clampSceneNodeInstanceLayout, resolveInstanceLayoutTemplateAssetId } from './instanceLayout'
import type { GuideboardComponentProps } from './components/definitions/guideboardComponent';
import { GUIDEBOARD_COMPONENT_TYPE } from './components/definitions/guideboardComponent';
import type { ViewPointComponentProps } from './components/definitions/viewPointComponent';
import { VIEW_POINT_COMPONENT_TYPE, getViewPointCameraMetadata } from './components/definitions/viewPointComponent';
import type { WarpGateComponentProps } from './components/definitions/warpGateComponent';
import {
  WARP_GATE_COMPONENT_TYPE,
  WARP_GATE_EFFECT_METADATA_KEY,
  clampWarpGateComponentProps,
  cloneWarpGateComponentProps,
} from './components/definitions/warpGateComponent';
// NOTE: Water rendering is handled via runtime components; SceneGraph just ensures materials are applied.
import { cloneAssetNodeSelfOnly, cloneAssetNodeSubtree } from './modelAssetLoader'
import { loadParsedModelTemplate } from './modelAssetLoader'
import type { WallComponentProps } from './components/definitions/wallComponent'
import { WALL_COMPONENT_TYPE, clampWallProps } from './components/definitions/wallComponent'
import type { RoadComponentProps } from './components/definitions/roadComponent'
import { ROAD_COMPONENT_TYPE, clampRoadProps } from './components/definitions/roadComponent'
import type { DeviceAdaptationNodeRule } from './deviceAdaptation'
import {
  isNodeAssetSkipAction,
  isNodeSubtreeSkipAction,
  isNodeVisualSkipAction,
} from './deviceAdaptation'

import { getOrLoadModelObject } from './modelObjectCache'
import { loadNodeObject } from './modelAssetLoader'

import type { SceneNodeWithExtras } from './sceneGraph/types';
import { applyNodeMetadata as applyNodeMetadataToObject } from './sceneGraph/nodeMetadata';
import {
  applyLightweightImportPatches,
  buildAssetObjectPathIndex,
} from './sceneGraph/lightweightImportPatch';
import { buildGroundMesh as buildGroundDynamicMesh } from './sceneGraph/dynamicMeshes/ground';
import { buildWallMesh as buildWallDynamicMesh } from './sceneGraph/dynamicMeshes/wall';
import { buildFloorMesh as buildFloorDynamicMesh } from './sceneGraph/dynamicMeshes/floor';
import { buildGuideRouteMesh as buildGuideRouteDynamicMesh } from './sceneGraph/dynamicMeshes/guideRoute';
import { createThreeLightFromLightNode } from './lightsRuntime';
import { applyMirroredScaleToObject } from './mirror';
import { applyImportedMeshRenderPolicy } from './importedMeshRenderPolicy';
import {
  createCompiledStaticMeshRuntimeMesh,
  extractCompiledStaticMeshMetadataFromUserData,
  orientCompiledStaticMeshTrianglesTowardPositiveZ,
} from './compiledStaticMesh';
import { compileRoadStaticMeshMetadata } from './roadMesh'
import { GENERAL_MESH_COMPONENT_TYPE } from './components/definitions/generalMeshComponent'
import {
  applyHouseRigMaterialEnvironmentPreview,
  HOUSE_RIG_COMPONENT_TYPE,
  normalizeHouseRigComponentProps,
  type HouseRigComponentProps,
} from './houseRig'
import {
  PROCEDURAL_LANDSCAPE_COMPONENT_TYPE,
  type ProceduralLandscapeComponentProps,
} from './components/definitions/proceduralLandscapeComponent'
import { ANIMATION_COMPONENT_TYPE } from './components/definitions/animationComponent'
import { SKIN_COMPONENT_TYPE } from './components/definitions/skinComponent'
import { CHARACTER_CONTROLLER_COMPONENT_TYPE } from './components/definitions/characterControllerComponent'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
} from './components/definitions/colliderComponent'
import { VEHICLE_COMPONENT_TYPE } from './components/definitions/vehicleComponent'
import {
  buildCompiledRoadProfileSourceSignature,
  compiledRoadProfileMatches,
} from './proceduralLandscape/compiledRoadProfile'


export interface SceneGraphBuildResult {
  root: THREE.Group;
  warnings: string[];
}

export type SceneGraphResourceKind = 'asset' | 'texture' | 'mesh';

export interface SceneGraphResourceProgress {
  total: number;
  loaded: number;
  kind: SceneGraphResourceKind;
  assetId: string | null;
  message?: string;
  progress?: number;
  bytesTotal?: number;
  bytesLoaded?: number;
}

export interface SceneGraphBuildOptions {
  serverAssetBaseUrl?: string;
  builtinAssetPathMap?: Record<string, string>;
  resolveBuiltinAssetPath?: (assetId: string) => string | Promise<string | null> | null | undefined;
  assetOverrides?: Record<
    string,
    string | ArrayBuffer | { bytes: ArrayBuffer | Uint8Array; mimeType?: string | null; filename?: string | null }
  >;
  onProgress?: (progress: SceneGraphResourceProgress) => void;
  yieldToMainThread?: () => Promise<void>;
  /**
   * Skips eager mesh template parsing before node construction. Low-power
   * runtimes still build visible/immediate nodes on demand and keep lazy
   * placeholder nodes deferred until after the first frame.
   */
  skipMeshPreload?: boolean;
  lazyLoadMeshes?: boolean;
  /**
   * Guide Route visuals are editor authoring aids. Runtime consumers that only
   * use the route for navigation can disable the meshes while retaining the
   * transformed node container in the scene graph.
   */
  renderGuideRouteVisuals?: boolean;
  deviceProfileId?: string | null;
  resolveNodeAdaptation?: (node: SceneNode) => DeviceAdaptationNodeRule | null;
  materialFactoryOptions?: Pick<SceneMaterialFactoryOptions, 'textureLoader' | 'hdrLoader'>;
  houseRigEnvironmentMap?: THREE.Texture | null;
}

type MeshTemplate = {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
};

function graphTraceNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function hasEnabledGeneralMeshComponent(node: Pick<SceneNode, 'components'>): boolean {
  const component = node.components?.[GENERAL_MESH_COMPONENT_TYPE]
  return Boolean(component && component.enabled !== false)
}

export function requiresImmediateRuntimeModel(node: Pick<SceneNode, 'components'>): boolean {
  const components = node.components ?? {}
  return [
    ANIMATION_COMPONENT_TYPE,
    SKIN_COMPONENT_TYPE,
    CHARACTER_CONTROLLER_COMPONENT_TYPE,
    COLLIDER_MESH_COMPONENT_TYPE,
    VEHICLE_COMPONENT_TYPE,
  ].some((componentType) => {
    const component = components[componentType as keyof typeof components]
    return Boolean(component && component.enabled !== false)
  })
}

function hasEnabledHouseRigComponent(node: Pick<SceneNode, 'components'>): boolean {
  const component = node.components?.[HOUSE_RIG_COMPONENT_TYPE]
  return Boolean(component && component.enabled !== false)
}

function validateCompiledRoadProfile(node: SceneNode): void {
  const component = node.components?.[PROCEDURAL_LANDSCAPE_COMPONENT_TYPE] as
    | SceneNodeComponentState<ProceduralLandscapeComponentProps>
    | undefined
  if (!component || component.enabled === false) {
    return
  }
  const props = component.props
  const generatedRoute = props.road.generatedRoute
  if (!generatedRoute) {
    return
  }
  if (!props.road.enabled) {
    return
  }
  if (!props.dem.assetId || !props.dem.runtimeGridUrl) {
    return
  }
  const centerline = generatedRoute.centerline
  if (!centerline) {
    throw new Error(`DEM road on node "${node.name ?? node.id}" has no generated centerline. Regenerate the road.`)
  }
  const sourceSignature = buildCompiledRoadProfileSourceSignature(props, {
    groundSurfaceRevision: node.dynamicMesh?.type === 'Ground' ? node.dynamicMesh.surfaceRevision ?? 0 : 0,
    authoringSampleStep: centerline.authoringSampleStep,
    authoringCellSize: centerline.authoringCellSize,
    exclusionSignature: centerline.exclusionSignature ?? '',
  })
  if (!compiledRoadProfileMatches(centerline, sourceSignature)) {
    throw new Error(`DEM road on node "${node.name ?? node.id}" has a missing or stale compiled profile. Regenerate the road and save the scene.`)
  }
}

/**
 * Resolves the material override surface that expanded lightweight import
 * descendants inherit: the node's own first material config wins, otherwise the
 * value inherited from its ancestors (finally the imported model root surface).
 */
function resolveInheritedImportMaterial(
  node: Pick<SceneNode, 'materials'>,
  inherited: SceneNodeMaterial | null,
  deviceProfileId?: string | null,
  warn?: (message: string) => void,
): SceneNodeMaterial | null {
  const own = resolveSceneNodeMaterialSlots(node.materials, deviceProfileId, warn)[0] ?? null
  return own ?? inherited
}

/**
 * Result of rendering an expanded imported model root: the lightweight scene
 * nodes that were patched in place onto the whole-model clone, so the regular
 * child build pass must not build them again.
 */
type LightweightImportPatchContext = {
  handledNodeIds: Set<string>
  containerByNodeId: Map<string, THREE.Object3D>
}

class SceneGraphBuilder {
  private readonly root: THREE.Group;
  private readonly warnings: string[] = [];
  private readonly resourceCache: ResourceCache;
  private readonly loadingManager = new THREE.LoadingManager();
  private readonly materialFactory: SceneMaterialFactory;
  private readonly meshTemplateCache = new Map<string, MeshTemplate>();
  private readonly pendingMeshLoads = new Map<string, Promise<MeshTemplate | null>>();
  private readonly document: SceneJsonExportDocument;
  private readonly options: SceneGraphBuildOptions;
  private readonly outlineMeshMap: SceneOutlineMeshMap;
  private readonly onProgress?: (progress: SceneGraphResourceProgress) => void;
  private readonly lazyLoadMeshes: boolean;
  private progressTotal = 0;
  private progressLoaded = 0;
  private readonly assetSizeMap = new Map<string, number>();
  private readonly assetLoadedMap = new Map<string, number>();
  private readonly expectedDownloadAssetIds = new Set<string>();
  private readonly preloadedAssetIds = new Set<string>();
  private progressBytesTotal = 0;
  private progressBytesLoaded = 0;
  constructor(
    document: SceneJsonExportDocument,
    options: SceneGraphBuildOptions,
    resourceCache: ResourceCache,
  ) {
    this.document = document;
    this.options = options;
    this.root = new THREE.Group();
    this.root.name = document.name ?? 'Scene';
    this.resourceCache = resourceCache;
    const documentLazyLoad = document.lazyLoadMeshes;
    if (typeof options.lazyLoadMeshes === 'boolean') {
      this.lazyLoadMeshes = options.lazyLoadMeshes;
    } else if (typeof documentLazyLoad === 'boolean') {
      this.lazyLoadMeshes = documentLazyLoad;
    } else {
      this.lazyLoadMeshes = true;
    }
    this.outlineMeshMap = { ...(document.outlineMeshMap ?? {}) };
    this.resourceCache.setContext(document, options);
    this.resourceCache.setHandlers({
      warn: (message) => this.warn(message),
      reportDownloadProgress: (payload) => this.reportAssetDownloadProgress(payload.assetId, payload.progress),
    });
    const runtimeResources = this.buildRuntimeResourceEntries();
    const materialFactoryOverrides = options.materialFactoryOptions ?? {};
    this.materialFactory = new SceneMaterialFactory({
      provider: this.resourceCache,
      resources: runtimeResources,
      loadingManager: this.loadingManager,
      warn: (message) => this.warn(message),
      textureLoader: materialFactoryOverrides.textureLoader,
      hdrLoader: materialFactoryOverrides.hdrLoader,
    });
    this.onProgress = options.onProgress;

    const nodes = Array.isArray(document.nodes) ? (document.nodes as SceneNodeWithExtras[]) : [];
    this.computeExpectedDownloadAssetIds(nodes);

    runtimeResources.forEach((entry) => {
      if (!entry || typeof entry.assetId !== 'string' || !entry.assetId.length) {
        return;
      }

      const assetId = entry.assetId.trim();
      if (!assetId) {
        return;
      }

      if (this.isSummaryAssetPreloaded(entry)) {
        this.preloadedAssetIds.add(assetId);
      }

      if (!this.expectedDownloadAssetIds.has(assetId)) {
        return;
      }

      const size = Number.isFinite(entry.bytes) && entry.bytes > 0 ? entry.bytes : 0;
      if (size > 0) {
        this.updateAssetSize(assetId, size);
      }
    });

    // New source model fallback: seed preload bytes directly from effective asset registry.
    // This keeps preload progress meaningful even when summary metadata is absent.
    this.primeAssetSizeFromRegistry();
  }

  private buildRuntimeResourceEntries(): SceneResourceSummaryEntry[] {
    const entriesByAssetId = new Map<string, SceneResourceSummaryEntry>();

    const registry = this.document.assetRegistry ?? {};
    Object.entries(registry).forEach(([assetId, entry]) => {
      const registryAssetIds = collectAssetRegistryEntryIds(assetId, entry);
      if (!registryAssetIds.length) {
        return;
      }
      const descriptor = this.resolveEffectiveAssetRegistryEntry(assetId);
      if (!descriptor) {
        return;
      }
      registryAssetIds.forEach((registryAssetId) => {
        entriesByAssetId.set(registryAssetId, this.registryEntryToResourceSummaryEntry(registryAssetId, descriptor));
      });
    });

    const summaryAssets = this.document.resourceSummary?.assets;
    if (Array.isArray(summaryAssets)) {
      summaryAssets.forEach((entry) => {
        if (!entry || typeof entry.assetId !== 'string') {
          return;
        }
        const normalizedAssetId = entry.assetId.trim();
        if (!normalizedAssetId || entriesByAssetId.has(normalizedAssetId)) {
          return;
        }
        entriesByAssetId.set(normalizedAssetId, entry);
      });
    }

    return Array.from(entriesByAssetId.values());
  }

  private registryEntryToResourceSummaryEntry(
    assetId: string,
    entry: SceneAssetRegistryEntry,
  ): SceneResourceSummaryEntry {
    const bytes = typeof entry.bytes === 'number' && Number.isFinite(entry.bytes) && entry.bytes > 0 ? entry.bytes : 0;
    if (entry.sourceType === 'package') {
      const zipPath = typeof entry.zipPath === 'string' ? entry.zipPath.trim() : '';
      const looksRemote = zipPath.startsWith('http://') || zipPath.startsWith('https://') || zipPath.startsWith('/');
      return {
        assetId,
        bytes,
        type: entry.assetType,
        name: entry.name,
        inline: Boolean(entry.inline),
        embedded: !looksRemote,
        source: looksRemote ? 'remote' : entry.inline ? 'inline' : 'embedded',
        downloadUrl: looksRemote ? zipPath : undefined,
      };
    }
    if (entry.sourceType === 'url') {
      return {
        assetId,
        bytes,
        type: entry.assetType,
        name: entry.name,
        source: 'remote',
        downloadUrl: entry.url,
      };
    }
    return {
      assetId,
      bytes,
      type: entry.assetType,
      name: entry.name,
      source: 'remote',
      downloadUrl: entry.resolvedUrl ?? undefined,
    };
  }

  private primeAssetSizeFromRegistry(): void {
    this.expectedDownloadAssetIds.forEach((assetId) => {
      if (!assetId) {
        return;
      }
      const entry = this.resolveEffectiveAssetRegistryEntry(assetId);
      if (!entry) {
        return;
      }
      if (this.isRegistryAssetPreloaded(entry)) {
        this.preloadedAssetIds.add(assetId);
      }
      const size = this.resolveRegistryAssetSize(entry);
      if (size <= 0) {
        return;
      }
      this.updateAssetSize(assetId, size);
    });
  }

  private resolveEffectiveAssetRegistryEntry(assetId: string): SceneAssetRegistryEntry | null {
    if (!assetId) {
      return null;
    }
    const candidateIds = collectAssetRegistryLookupIds(
      assetId,
      this.document.sceneOverrideAssets,
      this.document.projectOverrideAssets,
      this.document.assetRegistry,
    );
    for (const candidateId of candidateIds) {
      const sceneOverride = this.document.sceneOverrideAssets?.[candidateId];
      if (sceneOverride && typeof sceneOverride === 'object' && typeof sceneOverride.sourceType === 'string') {
        return sceneOverride;
      }
    }
    for (const candidateId of candidateIds) {
      const projectOverride = this.document.projectOverrideAssets?.[candidateId];
      if (projectOverride && typeof projectOverride === 'object' && typeof projectOverride.sourceType === 'string') {
        return projectOverride;
      }
    }
    for (const candidateId of candidateIds) {
      const registry = this.document.assetRegistry?.[candidateId];
      if (registry && typeof registry === 'object' && typeof registry.sourceType === 'string') {
        return registry;
      }
    }
    return null;
  }

  private resolveRegistryAssetSize(entry: SceneAssetRegistryEntry): number {
    const bytes = entry.bytes;
    if (typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0) {
      return bytes;
    }
    return 0;
  }

  private isRegistryAssetPreloaded(entry: SceneAssetRegistryEntry): boolean {
    if (entry.sourceType !== 'package') {
      return false;
    }
    const zipPath = typeof entry.zipPath === 'string' ? entry.zipPath.trim() : '';
    if (!zipPath.length) {
      return false;
    }
    if (zipPath.startsWith('/') || zipPath.startsWith('http://') || zipPath.startsWith('https://')) {
      return false;
    }
    return true;
  }

  private computeExpectedDownloadAssetIds(nodes: SceneNodeWithExtras[]): void {
    this.expectedDownloadAssetIds.clear();

    const textureAssetIds = this.collectTextureAssetIds(nodes);
    textureAssetIds.forEach((id) => this.expectedDownloadAssetIds.add(id));

    // Preload meshes (depends on lazyLoadMeshes and document.assetPreload).
    const preloadMeshAssetIds = this.getMeshPreloadIds(nodes);
    preloadMeshAssetIds.forEach((id) => this.expectedDownloadAssetIds.add(id));

    // Meshes that will be loaded during build even when lazy-load placeholders exist.
    const buildMeshAssetIds = this.collectBuildTimeMeshAssetIds(nodes);
    buildMeshAssetIds.forEach((id) => this.expectedDownloadAssetIds.add(id));
  }

  private collectBuildTimeMeshAssetIds(nodes: SceneNodeWithExtras[]): string[] {
    const ids = new Set<string>();
    const stack: SceneNodeWithExtras[] = Array.isArray(nodes) ? [...nodes] : [];

    while (stack.length) {
      const node = stack.pop();
      if (!node) {
        continue;
      }

      // A subtree-skipped node is never built, so neither its own asset nor any
      // asset below it can be part of the build-time download expectation.
      const adaptation = this.options.resolveNodeAdaptation?.(node) ?? null
      if (isNodeSubtreeSkipAction(adaptation?.action ?? null)) {
        continue;
      }

      const explicitType = typeof node.nodeType === 'string' ? node.nodeType : '';
      const normalizedType = explicitType.toLowerCase();

      // Nodes that never load meshes on themselves.
      if (normalizedType === 'light' || normalizedType === 'camera') {
        // Still traverse children.
      } else if (normalizedType === 'warpgate' || this.hasEnabledWarpGateComponent(node)) {
        // Still traverse children.
      } else if (normalizedType === 'guideboard' || this.hasEnabledGuideboardComponent(node)) {
        // Still traverse children.
      } else if (normalizedType === 'group') {
        const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : '';
        if (assetId) {
          const outline = this.resolveOutlineMeshForNode(node);
          const shouldLazySkip = this.lazyLoadMeshes
            && outline
            && assetId
            && !hasEnabledGeneralMeshComponent(node)
            && !requiresImmediateRuntimeModel(node);
          if (!shouldLazySkip) {
            ids.add(assetId);
          }
        }
      } else if (normalizedType === 'mesh') {
        const meshInfo = node.dynamicMesh;

        if (meshInfo?.type === 'Wall') {
          const wallState = node.components?.[WALL_COMPONENT_TYPE] as
            | SceneNodeComponentState<WallComponentProps>
            | undefined;
          // Mirrors buildWallMesh: clamp props regardless, ids only when present.
          const props = clampWallProps(wallState?.props as Partial<WallComponentProps> | null | undefined);
          if (props.bodyAssetId) {
            ids.add(props.bodyAssetId);
          }
          if (props.headAssetId) {
            ids.add(props.headAssetId);
          }
          if (props.footAssetId) {
            ids.add(props.footAssetId);
          }
          if (props.bodyEndCapAssetId) {
            ids.add(props.bodyEndCapAssetId);
          }
          if (props.headEndCapAssetId) {
            ids.add(props.headEndCapAssetId);
          }
          if (props.footEndCapAssetId) {
            ids.add(props.footEndCapAssetId);
          }
          const cornerModels = Array.isArray(props.cornerModels) ? props.cornerModels : []
          for (const rule of cornerModels) {
            const bodyCornerAssetId = typeof rule?.bodyAssetId === 'string' ? rule.bodyAssetId.trim() : ''
            if (bodyCornerAssetId) {
              ids.add(bodyCornerAssetId)
            }
            const headCornerAssetId = typeof rule?.headAssetId === 'string' ? rule.headAssetId.trim() : ''
            if (headCornerAssetId) {
              ids.add(headCornerAssetId)
            }
            const footCornerAssetId = typeof rule?.footAssetId === 'string' ? rule.footAssetId.trim() : ''
            if (footCornerAssetId) {
              ids.add(footCornerAssetId)
            }
          }
        } else if (meshInfo?.type === 'Road') {
          const roadState = node.components?.[ROAD_COMPONENT_TYPE] as
            | SceneNodeComponentState<RoadComponentProps>
            | undefined;
          const props = clampRoadProps(roadState?.props as Partial<RoadComponentProps> | null | undefined);
          if (props.bodyAssetId) {
            ids.add(props.bodyAssetId);
          }
        } else if (!meshInfo || !meshInfo.type || meshInfo.type === 'Mesh') {
          const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : '';
          if (assetId) {
            const outline = this.resolveOutlineMeshForNode(node);
            const shouldLazySkip = this.lazyLoadMeshes
              && outline
              && assetId
              && !hasEnabledGeneralMeshComponent(node)
              && !requiresImmediateRuntimeModel(node);
            if (!shouldLazySkip) {
              ids.add(assetId);
            }
          }
        }
      }

      if (Array.isArray(node.children) && node.children.length) {
        stack.push(...(node.children as SceneNodeWithExtras[]));
      }
    }

    return Array.from(ids);
  }

  async build(): Promise<THREE.Group> {
    const nodes = Array.isArray(this.document.nodes) ? (this.document.nodes as SceneNodeWithExtras[]) : [];
    await this.preloadAssets(nodes);
    await this.preloadInstanceLayoutModels(nodes);
    await this.buildNodes(nodes, this.root);
    return this.root;
  }

  getWarnings(): string[] {
    return [...this.warnings];
  }

  dispose(): void {
    this.resourceCache.setHandlers({ warn: null, reportDownloadProgress: null });
    this.materialFactory.dispose();
    this.meshTemplateCache.forEach((template) => disposeSparkObject(template.scene));
    this.meshTemplateCache.clear();
    this.pendingMeshLoads.clear();
  }

  private warn(message: string): void {
    if (!message) {
      return;
    }
    this.warnings.push(message);
  }

  private isSummaryAssetPreloaded(entry: SceneResourceSummaryEntry | null | undefined): boolean {
    if (!entry) {
      return false;
    }
    if (entry.inline) {
      return true;
    }
    if (entry.embedded) {
      return true;
    }
    if (entry.source === 'embedded' || entry.source === 'inline') {
      return true;
    }
    return false;
  }

  private beginProgress(total: number): void {
    this.progressTotal = total;
    this.progressLoaded = 0;
    if (!this.onProgress) {
      return;
    }
    const message = total > 0 ? '开始加载资源' : '无需加载额外资源';
    this.onProgress({
      total,
      loaded: 0,
      kind: 'asset',
      assetId: null,
      message,
      bytesTotal: this.progressBytesTotal,
      bytesLoaded: this.progressBytesLoaded,
    });
  }

  private incrementProgress(kind: SceneGraphResourceKind, assetId: string | null, message?: string): void {
    if (!this.onProgress) {
      return;
    }
    if (this.progressTotal > 0) {
      this.progressLoaded = Math.min(this.progressLoaded + 1, this.progressTotal);
    }
    this.onProgress({
      total: this.progressTotal,
      loaded: this.progressLoaded,
      kind,
      assetId,
      message,
      bytesTotal: this.progressBytesTotal,
      bytesLoaded: this.progressBytesLoaded,
    });
  }

  private finalizeProgress(message = '资源加载完成'): void {
    if (!this.onProgress) {
      return;
    }
    if (this.progressTotal > 0 && this.progressLoaded < this.progressTotal) {
      this.progressLoaded = this.progressTotal;
    }
    this.onProgress({
      total: this.progressTotal,
      loaded: this.progressLoaded,
      kind: 'asset',
      assetId: null,
      message,
      bytesTotal: this.progressBytesTotal,
      bytesLoaded: this.progressBytesLoaded,
    });
  }

  private reportAssetDownloadProgress(assetId: string, progress: number): void {
    if (!this.onProgress) {
      return;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(progress)));
    if (assetId && this.assetSizeMap.has(assetId)) {
      const size = this.assetSizeMap.get(assetId) ?? 0;
      if (size > 0) {
        const loadedBytes = Math.round((size * clamped) / 100);
        this.updateAssetLoadedBytes(assetId, loadedBytes);
      }
    }
    const label = assetId && assetId.trim().length ? assetId : '资源';
    const message = clamped >= 100
      ? `资源 ${label} 下载完成`
      : `资源 ${label} 下载中 (${clamped}%)`;
    this.onProgress({
      total: this.progressTotal,
      loaded: this.progressLoaded,
      kind: 'asset',
      assetId,
      message,
      progress: clamped,
      bytesTotal: this.progressBytesTotal,
      bytesLoaded: this.progressBytesLoaded,
    });
  }

  private async preloadAssets(
    nodes: SceneNodeWithExtras[],
  ): Promise<void> {
    const meshAssetIds = this.getMeshPreloadIds(nodes);
    const textureAssetIds = this.collectTextureAssetIds(nodes);
    const total = (this.options.skipMeshPreload ? 0 : meshAssetIds.length) + textureAssetIds.length;
    this.beginProgress(total);
    if (total === 0) {
      this.finalizeProgress();
      return;
    }

    const tasks: Promise<void>[] = [];

    if (!this.options.skipMeshPreload) {
      meshAssetIds.forEach((assetId: string) => {
        tasks.push(
          this.preloadMeshAsset(assetId).finally(() => {
            this.incrementProgress('mesh', assetId, `模型 ${assetId}`);
          }),
        );
      });
    }

    textureAssetIds.forEach((assetId: string) => {
      tasks.push(
        this.preloadTextureAsset(assetId).finally(() => {
          this.incrementProgress('texture', assetId, `纹理 ${assetId}`);
        }),
      );
    });

    await Promise.all(tasks);
    this.finalizeProgress();
  }

  private getMeshPreloadIds(nodes: SceneNodeWithExtras[]): string[] {
    const meshInfo = this.document.assetPreload?.mesh;
    if (this.lazyLoadMeshes) {
      if (Array.isArray(meshInfo?.essential) && meshInfo.essential.length) {
        const essential = this.normalizeAssetIdList(meshInfo.essential);
        const layout = this.collectInstanceLayoutAssetIds(nodes);
        if (!layout.length) {
          return this.filterAdaptedMeshIds([...essential], nodes);
        }
        return this.filterAdaptedMeshIds(this.normalizeAssetIdList([...essential, ...layout]), nodes);
      }
      return this.filterAdaptedMeshIds(this.collectInstanceLayoutAssetIds(nodes), nodes);
    }
    if (Array.isArray(meshInfo?.all) && meshInfo.all.length) {
      return this.filterAdaptedMeshIds(this.normalizeAssetIdList(meshInfo.all), nodes);
    }
    return this.filterAdaptedMeshIds(this.collectMeshAssetIds(nodes), nodes);
  }

  private filterAdaptedMeshIds(assetIds: string[], nodes: SceneNodeWithExtras[]): string[] {
    const skipped = new Set<string>()
    const active = new Set<string>()
    const replacements = new Set<string>()
    const stack = nodes.map((node) => ({ node, inSkippedSubtree: false }))
    while (stack.length) {
      const entry = stack.pop()
      if (!entry) continue
      const { node } = entry
      const inSkippedSubtree = entry.inSkippedSubtree
      const adaptation = this.options.resolveNodeAdaptation?.(node) ?? null
      const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : ''
      // `skip-subtree` takes the whole subtree out of the preload set: the
      // descendants are never built, so their assets must stay inactive.
      const nodeInsideSkippedSubtree = inSkippedSubtree || isNodeSubtreeSkipAction(adaptation?.action ?? null)
      const wallAssetIds = this.collectAdaptedNodeWallAssetIds(node)
      if (assetId || wallAssetIds.length) {
        if (nodeInsideSkippedSubtree || isNodeAssetSkipAction(adaptation?.action ?? null)) {
          if (assetId) {
            skipped.add(assetId)
          }
          wallAssetIds.forEach((wallAssetId) => skipped.add(wallAssetId))
          // A replacement asset inside a skipped subtree is never rendered either.
          if (!nodeInsideSkippedSubtree && adaptation?.action === 'replace-model' && adaptation.modelAssetId) {
            active.add(adaptation.modelAssetId)
            replacements.add(adaptation.modelAssetId)
          }
        } else if (assetId) {
          active.add(assetId)
          wallAssetIds.forEach((wallAssetId) => active.add(wallAssetId))
        }
      }
      if (Array.isArray(node.children) && node.children.length) {
        node.children.forEach((child) => {
          stack.push({ node: child as SceneNodeWithExtras, inSkippedSubtree: nodeInsideSkippedSubtree })
        })
      }
    }
    const filtered = assetIds.filter((assetId) => !skipped.has(assetId) || active.has(assetId))
    replacements.forEach((assetId) => filtered.push(assetId))
    return this.normalizeAssetIdList(filtered)
  }

  /** Wall component body/head/foot assets referenced by a single node. */
  private collectAdaptedNodeWallAssetIds(node: SceneNodeWithExtras): string[] {
    if (!node.components?.[WALL_COMPONENT_TYPE]) {
      return []
    }
    const ids = new Set<string>()
    this.collectWallAssetIds(node, ids)
    return Array.from(ids)
  }

  private normalizeAssetIdList(list: string[]): string[] {
    const uniqueIds = new Set<string>();
    for (const entry of list) {
      if (typeof entry !== 'string') {
        continue;
      }
      const trimmed = entry.trim();
      if (trimmed) {
        uniqueIds.add(trimmed);
      }
    }
    return Array.from(uniqueIds);
  }


  private collectMeshAssetIds(nodes: SceneNodeWithExtras[]): string[] {
    const ids = new Set<string>();
    const stack: SceneNodeWithExtras[] = [...nodes];
    while (stack.length) {
      const node = stack.pop();
      if (!node) {
        continue;
      }
      if ((node.userData as Record<string, unknown> | undefined)?.proceduralLandscapeDem === true) {
        if (Array.isArray(node.children) && node.children.length) {
          stack.push(...(node.children as SceneNodeWithExtras[]));
        }
        continue;
      }
      if (typeof node.sourceAssetId === 'string' && node.sourceAssetId) {
        ids.add(node.sourceAssetId);
      }
      if (node.components?.[WALL_COMPONENT_TYPE]) {
        this.collectWallAssetIds(node, ids);
      }
      if (Array.isArray(node.children) && node.children.length) {
        stack.push(...(node.children as SceneNodeWithExtras[]));
      }
    }
    return Array.from(ids);
  }

  private collectWallAssetIds(node: SceneNodeWithExtras, ids: Set<string>): void {
    const wallState = node.components?.[WALL_COMPONENT_TYPE] as
      | SceneNodeComponentState<WallComponentProps>
      | undefined;
    if (wallState?.enabled === false) {
      return;
    }
    const props = clampWallProps(wallState?.props as Partial<WallComponentProps> | null | undefined);
    if (props.bodyAssetId) {
      ids.add(props.bodyAssetId);
    }
    if (props.headAssetId) {
      ids.add(props.headAssetId);
    }
    if (props.footAssetId) {
      ids.add(props.footAssetId);
    }
    if (props.bodyEndCapAssetId) {
      ids.add(props.bodyEndCapAssetId);
    }
    if (props.headEndCapAssetId) {
      ids.add(props.headEndCapAssetId);
    }
    if (props.footEndCapAssetId) {
      ids.add(props.footEndCapAssetId);
    }
    const cornerModels = Array.isArray(props.cornerModels) ? props.cornerModels : [];
    for (const rule of cornerModels) {
      const bodyCornerAssetId = typeof rule?.bodyAssetId === 'string' ? rule.bodyAssetId.trim() : '';
      if (bodyCornerAssetId) {
        ids.add(bodyCornerAssetId);
      }
      const headCornerAssetId = typeof rule?.headAssetId === 'string' ? rule.headAssetId.trim() : '';
      if (headCornerAssetId) {
        ids.add(headCornerAssetId);
      }
      const footCornerAssetId = typeof rule?.footAssetId === 'string' ? rule.footAssetId.trim() : '';
      if (footCornerAssetId) {
        ids.add(footCornerAssetId);
      }
    }
  }

  private collectInstanceLayoutAssetIds(nodes: SceneNodeWithExtras[]): string[] {
    const ids = new Set<string>()
    const stack = Array.isArray(nodes) ? nodes.map((node) => ({ node, inSkippedSubtree: false })) : []
    while (stack.length) {
      const entry = stack.pop()
      if (!entry) {
        continue
      }
      const { node } = entry
      const inSkippedSubtree = entry.inSkippedSubtree
      // Only preload when we need template bounds for multi-instance layout.
      const rawLayout = (node as unknown as { instanceLayout?: unknown }).instanceLayout
      const layout = rawLayout ? clampSceneNodeInstanceLayout(rawLayout) : null
      const adaptation = this.options.resolveNodeAdaptation?.(node) ?? null
      // `skip-subtree` also covers every descendant, which is never built.
      const nodeInsideSkippedSubtree = inSkippedSubtree || isNodeSubtreeSkipAction(adaptation?.action ?? null)
      const nodeVisualSkipped = nodeInsideSkippedSubtree || isNodeAssetSkipAction(adaptation?.action ?? null)
      if (!nodeVisualSkipped && layout?.mode === 'grid') {
        const assetId = resolveInstanceLayoutTemplateAssetId(layout, typeof node.sourceAssetId === 'string' ? node.sourceAssetId : null)
        if (assetId) {
          ids.add(assetId)
        }
      }
      if (Array.isArray(node.children) && node.children.length) {
        node.children.forEach((child) => {
          stack.push({ node: child as SceneNodeWithExtras, inSkippedSubtree: nodeInsideSkippedSubtree })
        })
      }
    }
    return Array.from(ids)
  }

  private async preloadInstanceLayoutModels(nodes: SceneNodeWithExtras[]): Promise<void> {
    const assetIds = this.collectInstanceLayoutAssetIds(nodes)
    if (!assetIds.length) {
      return
    }

    await Promise.all(
      assetIds.map(async (assetId) => {
        try {
          await getOrLoadModelObject(assetId, async () => {
            const object = await loadNodeObject(this.resourceCache, assetId, null)
            if (!object) {
              throw new Error('Instance layout preload returned empty object')
            }
            return object
          })
        } catch (error) {
          this.warn(`Failed to preload instance layout model ${assetId}: ${(error as Error)?.message ?? String(error)}`)
        }
      }),
    )
  }

  private collectTextureAssetIds(nodes: SceneNodeWithExtras[]): string[] {
    const ids = new Set<string>();
    const texturesOmittedForNodes = new Set<string>()

    const stack = Array.isArray(nodes) ? nodes.map((node) => ({ node, inSkippedSubtree: false })) : [];
    while (stack.length) {
      const entry = stack.pop();
      if (!entry) {
        continue;
      }
      const { node } = entry;
      const inSkippedSubtree = entry.inSkippedSubtree;
      const adaptation = this.options.resolveNodeAdaptation?.(node) ?? null;
      // `skip-subtree` removes the whole subtree, so no descendant texture is loaded.
      const nodeInsideSkippedSubtree = inSkippedSubtree || isNodeSubtreeSkipAction(adaptation?.action ?? null);
      const omitNodeTextures = nodeInsideSkippedSubtree
        || isNodeVisualSkipAction(adaptation?.action ?? null)
        || adaptation?.action === 'disable-textures'
      if (omitNodeTextures) texturesOmittedForNodes.add(node.id)
      if (!omitNodeTextures && Array.isArray(node.materials) && node.materials.length) {
        resolveSceneNodeMaterialSlots(node.materials as SceneNodeMaterial[], this.options.deviceProfileId,
          (message) => this.warn(message),
        ).forEach((nodeMaterial) => this.collectTextureRefsFromMaterial(nodeMaterial, ids));
      }
      const wallState = node.components?.['wall']
      const wallProps = !omitNodeTextures && wallState?.enabled !== false
        ? wallState?.props as Partial<Record<string, unknown>> | undefined
        : undefined
      if (wallProps?.wallRenderMode === 'texture') {
        const addWallTextureRef = (value: unknown) => {
          if (typeof value === 'string' && value.trim().length) {
            ids.add(value.trim())
          }
        }
        addWallTextureRef(wallProps.bodyTextureAssetId)
        addWallTextureRef(wallProps.postTextureAssetId)
        addWallTextureRef(wallProps.headTextureAssetId)
        addWallTextureRef(wallProps.footTextureAssetId)
        const corners = Array.isArray(wallProps.cornerModels) ? wallProps.cornerModels : []
        corners.forEach((corner) => {
          if (!corner || typeof corner !== 'object') {
            return
          }
          const typed = corner as Record<string, unknown>
          addWallTextureRef(typed.bodyTextureAssetId)
          addWallTextureRef(typed.headTextureAssetId)
          addWallTextureRef(typed.footTextureAssetId)
        })
      }
      if (Array.isArray(node.children) && node.children.length) {
        node.children.forEach((child) => {
          stack.push({ node: child as SceneNodeWithExtras, inSkippedSubtree: nodeInsideSkippedSubtree });
        });
      }
    }

    for (const usage of this.document.resourceSummary?.meshTextureUsage ?? []) {
      if (texturesOmittedForNodes.has(usage.nodeId)) continue
      for(const textureAssetId of usage.textureAssetIds) {
        ids.add(textureAssetId);
      }
    }

    return Array.from(ids);
  }

  private collectTextureRefsFromMaterial(
    material: SceneNodeMaterial | null | undefined,
    bucket: Set<string>,
  ): void {
    if (!material || typeof material !== 'object') {
      return;
    }
    const textures = material.textures as Partial<Record<SceneMaterialTextureSlot, { assetId?: string } | null>> | undefined;
    if (!textures) {
      return;
    }
    MATERIAL_TEXTURE_SLOTS.forEach((slot) => {
      const ref = textures[slot];
      const assetId = typeof ref === 'object' && ref ? (ref.assetId ?? '').trim() : '';
      if (assetId) {
        bucket.add(assetId);
      }
    });
  }

  private resetImportedObjectLocalTransform(object: THREE.Object3D): void {
    object.position.set(0, 0, 0);
    object.rotation.set(0, 0, 0);
    object.quaternion.identity();
    object.scale.set(1, 1, 1);
    object.matrix.identity();
    object.matrixAutoUpdate = true;
    object.updateMatrixWorld(true);
  }

  private async loadNodeAssetMesh(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : '';
    if (!assetId) {
      return null;
    }
    if ((node.userData as Record<string, unknown> | undefined)?.proceduralLandscapeDem === true) {
      // DEM terrain assets are rendered by proceduralLandscape; the ZIP is not a mesh.
      return null;
    }

    const objectPath = node.importMetadata?.objectPath;
    const hasObjectPath = Array.isArray(objectPath) && objectPath.length > 0;
    if (hasObjectPath) {
      const loaded = await loadNodeObject(this.resourceCache, assetId, node.importMetadata ?? null);
      if (!loaded) {
        return null;
      }
      this.prepareImportedObject(loaded);
      return loaded;
    }

    return this.loadAssetMesh(assetId);
  }

  private async preloadTextureAsset(assetId: string): Promise<void> {
    if (!assetId) {
      return;
    }
    try {
      const entry = await this.resourceCache.acquireAssetEntry(assetId);
      if (entry) {
        this.registerAssetEntryLoad(assetId, entry);
      }
    } catch (error) {
      console.warn('纹理预加载失败', assetId, error);
      this.warn(`纹理 ${assetId} 预加载失败`);
    }
  }

  private resolveEntrySize(entry: AssetCacheEntry | null | undefined): number {
    if (!entry) {
      return 0;
    }
    if (typeof entry.size === 'number' && entry.size > 0) {
      return entry.size;
    }
    if (entry.blob && typeof entry.blob.size === 'number' && entry.blob.size > 0) {
      return entry.blob.size;
    }
    return 0;
  }

  private updateAssetSize(assetId: string, size: number): void {
    if (!assetId || size <= 0) {
      return;
    }
    if (!this.expectedDownloadAssetIds.has(assetId)) {
      this.expectedDownloadAssetIds.add(assetId);
    }
    const previous = this.assetSizeMap.get(assetId) ?? 0;
    if (size > previous) {
      this.assetSizeMap.set(assetId, size);
      const delta = size - previous;
      if (!this.preloadedAssetIds.has(assetId)) {
        this.progressBytesTotal += delta;
        if (this.progressBytesLoaded > this.progressBytesTotal) {
          this.progressBytesLoaded = this.progressBytesTotal;
        }
      }
    } else if (!this.assetSizeMap.has(assetId)) {
      this.assetSizeMap.set(assetId, size);
    }
  }

  private updateAssetLoadedBytes(assetId: string, loadedBytes: number): void {
    if (!assetId || loadedBytes < 0) {
      return;
    }
    if (this.preloadedAssetIds.has(assetId)) {
      return;
    }
    const size = this.assetSizeMap.get(assetId) ?? 0;
    const normalized = size > 0 ? Math.min(loadedBytes, size) : loadedBytes;
    const previous = this.assetLoadedMap.get(assetId) ?? 0;
    if (normalized > previous) {
      this.assetLoadedMap.set(assetId, normalized);
      this.progressBytesLoaded += normalized - previous;
      if (this.progressBytesTotal > 0 && this.progressBytesLoaded > this.progressBytesTotal) {
        this.progressBytesLoaded = this.progressBytesTotal;
      }
    }
  }

  private registerAssetEntryLoad(assetId: string, entry: AssetCacheEntry | null): void {
    if (!assetId || !entry) {
      return;
    }

    // If something is actually requested during build, ensure it's tracked.
    if (!this.expectedDownloadAssetIds.has(assetId)) {
      this.expectedDownloadAssetIds.add(assetId);
    }

    const size = this.resolveEntrySize(entry);
    if (size > 0) {
      this.updateAssetSize(assetId, size);
      this.updateAssetLoadedBytes(assetId, size);
    }
  }


  private async preloadMeshAsset(assetId: string): Promise<void> {
    if (!assetId) {
      return;
    }
    try {
      await this.warmMeshAsset(assetId);
    } catch (error) {
      console.warn('模型预加载失败', assetId, error);
      this.warn(`模型 ${assetId} 预加载失败`);
    }
  }

  private async warmMeshAsset(assetId: string): Promise<void> {
    if (!assetId || this.meshTemplateCache.has(assetId)) {
      return;
    }

    const existing = this.pendingMeshLoads.get(assetId);
    if (existing) {
      await existing;
      return;
    }

    const pending = this.fetchAndParseMesh(assetId);
    this.pendingMeshLoads.set(assetId, pending);

    try {
      const base = await pending;
      if (base) {
        this.meshTemplateCache.set(assetId, base);
      }
    } finally {
      this.pendingMeshLoads.delete(assetId);
    }
  }

  /**
   * Parsed asset object shared by every node that references a subtree of it.
   * Parsing happens once per asset even when hundreds of lightweight nodes come
   * from the same imported model.
   */
  private async getOrLoadMeshTemplate(assetId: string): Promise<MeshTemplate | null> {
    if (!assetId) {
      return null;
    }
    const cached = this.meshTemplateCache.get(assetId);
    if (cached) {
      return cached;
    }
    await this.warmMeshAsset(assetId);
    return this.meshTemplateCache.get(assetId) ?? null;
  }

  private async buildNodes(
    nodes: SceneNodeWithExtras[],
    parent: THREE.Object3D,
    inheritedImportMaterial: SceneNodeMaterial | null = null,
    lightweightPatchContext: LightweightImportPatchContext | null = null,
  ): Promise<void> {
    if (!Array.isArray(nodes)) {
      return;
    }
    let sliceStartedAt = graphTraceNow();
    for (const node of nodes) {
      if (this.options.yieldToMainThread && graphTraceNow() - sliceStartedAt >= 8) {
        await this.options.yieldToMainThread();
        sliceStartedAt = graphTraceNow();
      }
      if (!node) {
        continue;
      }
      validateCompiledRoadProfile(node)
      // The material surface of an imported model root acts as the default
      // override for its expanded lightweight descendants; a lightweight node
      // with its own material config overrides it for its own subtree.
      const nextInheritedImportMaterial = resolveInheritedImportMaterial(
        node, inheritedImportMaterial, this.options.deviceProfileId, (message) => this.warn(message),
      );
      // Lightweight nodes of an expanded imported model root were already
      // patched onto the whole-model clone of that root.
      if (lightweightPatchContext?.handledNodeIds.has(node.id)) {
        const patchedContainer = lightweightPatchContext.containerByNodeId.get(node.id) ?? null;
        if (patchedContainer && Array.isArray(node.children) && node.children.length) {
          await this.buildNodes(
            node.children as SceneNodeWithExtras[],
            patchedContainer,
            nextInheritedImportMaterial,
            lightweightPatchContext,
          );
        }
        continue;
      }
      const adaptation = this.options.resolveNodeAdaptation?.(node) ?? null;
      if (isNodeVisualSkipAction(adaptation?.action ?? null)) {
        // `skip-subtree` additionally drops every descendant: the subtree is never
        // traversed, so its lightweight import children cannot trigger asset loads.
        const skipWholeSubtree = isNodeSubtreeSkipAction(adaptation?.action ?? null)
        const container = new THREE.Group();
        container.name = skipWholeSubtree
          ? `${node.name ?? node.id}::visual-skipped-subtree`
          : `${node.name ?? node.id}::visual-skipped`;
        this.applyTransform(container, node);
        this.applyVisibility(container, node);
        this.applyNodeMetadata(container, node);
        parent.add(container);
        if (!skipWholeSubtree && Array.isArray(node.children) && node.children.length) {
          await this.buildNodes(node.children as SceneNodeWithExtras[], container, nextInheritedImportMaterial, lightweightPatchContext);
        }
        continue;
      }
      const effectiveNode = adaptation?.action === 'replace-model' && adaptation.modelAssetId
        ? { ...node, sourceAssetId: adaptation.modelAssetId, importMetadata: undefined, importChildrenExpanded: false }
        : adaptation?.action === 'disable-textures'
          ? { ...node, materials: (node.materials ?? []).map((material) => ({ ...material, textures: {} })) }
          : node;
      const built = await this.buildSingleNode(effectiveNode, nextInheritedImportMaterial);
      if (!built) {
        continue;
      }
      if (adaptation?.action === 'disable-textures' || adaptation?.action === 'simplify-rendering') {
        built.traverse((object) => {
          const renderable = object as THREE.Mesh;
          if (!renderable.isMesh) return;
          if (adaptation.action === 'simplify-rendering') {
            renderable.castShadow = false;
            renderable.receiveShadow = false;
          }
          if (adaptation.action === 'disable-textures') {
            const materials = Array.isArray(renderable.material) ? renderable.material : [renderable.material];
            for (const material of materials) {
              for (const slot of MATERIAL_TEXTURE_SLOTS) {
                if (slot in material) {
                  (material as unknown as Record<string, unknown>)[slot] = null;
                }
              }
              material.needsUpdate = true;
            }
          }
        });
      }
      this.applyNodeMetadata(built, node);
      parent.add(built);
    }
  }

  private hasEnabledWarpGateComponent(node: SceneNodeWithExtras): boolean {
    const state = node.components?.[WARP_GATE_COMPONENT_TYPE] as
      | SceneNodeComponentState<WarpGateComponentProps>
      | undefined
    return Boolean(state?.enabled)
  }

  private hasEnabledGuideboardComponent(node: SceneNodeWithExtras): boolean {
    const state = node.components?.[GUIDEBOARD_COMPONENT_TYPE] as
      | SceneNodeComponentState<GuideboardComponentProps>
      | undefined
    return Boolean(state?.enabled)
  }

  private async buildSingleNode(
    node: SceneNodeWithExtras,
    inheritedImportMaterial: SceneNodeMaterial | null = null,
  ): Promise<THREE.Object3D | null> {
    if (isRuntimeHiddenInPreview(node)) {
      return null;
    }
    // Expanded lightweight import nodes render one asset node each and only
    // support material / transform / visibility overrides.
    if (isLightweightImportNode(node)) {
      return this.buildLightweightImportNode(node, inheritedImportMaterial)
    }
    // Region nodes are runtime containers even though they do not have a
    // visible mesh of their own. Build the container before falling through
    // to primitive handling so components mounted on the region (for example
    // ParticleSystemComponent) receive a runtime Object3D to attach to.
    if (node.dynamicMesh?.type === 'GuideRoute' || node.dynamicMesh?.type === 'Region') {
      const dynamicMeshNode = await this.buildDynamicMeshNode(node);
      if (dynamicMeshNode) {
        return dynamicMeshNode;
      }
    }
    if (node.editorFlags?.editorOnly) {
      const result = await this.buildEditorOnlyNode(node);
      return result;
    }
    const explicitType = typeof node.nodeType === 'string' ? node.nodeType : ''
    const normalizedType = explicitType.toLowerCase()

    if (normalizedType === 'group') {
      const result = await this.buildGroupNode(node, inheritedImportMaterial);
      return result
    }
    if (normalizedType === 'light') {
      const result = await this.buildLightNode(node);
      return result
    }
    if (normalizedType === 'warpgate') {
      const result = await this.buildWarpGateNode(node);
      return result
    }
    if (normalizedType === 'guideboard') {
      const result = await this.buildGuideboardNode(node);
      return result
    }
    if (normalizedType === 'camera') {
      this.warn(`暂不支持相机节点 ${node.name ?? node.id}`)
      return null
    }

    if (this.hasEnabledWarpGateComponent(node)) {
      const result = await this.buildWarpGateNode(node);
      return result
    }
    if (this.hasEnabledGuideboardComponent(node)) {
      const result = await this.buildGuideboardNode(node);
      return result
    }

    if (normalizedType === 'mesh') {
      const result = await this.buildMeshNode(node, inheritedImportMaterial);
      return result
    }

    const result = await this.buildPrimitiveNode(node);
    return result
  }

  private async buildEditorOnlyNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const placeholder = new THREE.Object3D();
    placeholder.name = node.name ?? 'Editor Marker';
    this.applyTransform(placeholder, node);
    placeholder.visible = false;
    const helperData: Record<string, unknown> = {
      ...(placeholder.userData ?? {}),
      editorOnly: true,
    };
    if (node.editorFlags?.ignoreGridSnapping) {
      helperData.ignoreGridSnapping = true;
    }
    const viewPointState = node.components?.[VIEW_POINT_COMPONENT_TYPE] as
      | SceneNodeComponentState<ViewPointComponentProps>
      | undefined;
    if (viewPointState?.enabled) {
      helperData.viewPoint = true;
      const props = viewPointState.props as ViewPointComponentProps | undefined;
      helperData.viewPointInitiallyVisible = props?.initiallyVisible === true;
      Object.assign(helperData, getViewPointCameraMetadata(props));
    } else if (node.nodeType === 'Sphere' && node.editorFlags?.ignoreGridSnapping) {
      helperData.viewPoint = true;
    }
    const warpGateState = node.components?.[WARP_GATE_COMPONENT_TYPE] as
      | SceneNodeComponentState<WarpGateComponentProps>
      | undefined;
    if (warpGateState?.enabled) {
      helperData.warpGate = true;
      helperData[WARP_GATE_EFFECT_METADATA_KEY] = cloneWarpGateComponentProps(
        clampWarpGateComponentProps(warpGateState.props),
      );
    }
    placeholder.userData = helperData;

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(node.children as SceneNodeWithExtras[], placeholder);
    }

    return placeholder;
  }

  private async buildGroupNode(
    node: SceneNodeWithExtras,
    inheritedImportMaterial: SceneNodeMaterial | null = null,
  ): Promise<THREE.Object3D | null> {
    const group = new THREE.Group();
    group.name = node.name ?? 'Group';
    this.applyTransform(group, node);
    this.applyVisibility(group, node);

    const outlineMesh = this.resolveOutlineMeshForNode(node);
    // An expanded imported model root renders the whole asset once and patches
    // its exported lightweight child nodes onto it in place. The shared outline
    // placeholder would double up with that render.
    const childrenExpanded = isExpandedImportedModelRoot(node);
    let patchContext: LightweightImportPatchContext | null = null;

    if (
      this.lazyLoadMeshes
      && outlineMesh
      && node.sourceAssetId
      && !childrenExpanded
      && !hasEnabledGeneralMeshComponent(node)
      && !requiresImmediateRuntimeModel(node)
      && !hasEnabledHouseRigComponent(node)
      && !(Array.isArray(node.materials) && node.materials.length > 0)
    ) {
      const placeholder = this.buildOutlinePlaceholder(node, outlineMesh);
      if (placeholder) {
        placeholder.name = `${node.name ?? 'Group'}::LazyPlaceholder`;
        this.resetImportedObjectLocalTransform(placeholder);
        group.add(placeholder);
        this.recordMeshStatistics(placeholder);
      }
    } else if (node.sourceAssetId) {
      if (childrenExpanded) {
        patchContext = await this.buildExpandedImportRoot(node, group);
      } else {
        const asset = await this.loadNodeAssetMesh(node);
        if (asset) {
          await this.applyMaterialOverridesToImportedObject(asset, node);
          await this.applyHouseRigMaterialOverridesToImportedObject(asset, node);
          this.resetImportedObjectLocalTransform(asset);
          asset.userData = asset.userData ?? {};
          asset.userData.sourceAssetId = node.sourceAssetId;
          asset.userData.objectPath = node.importMetadata?.objectPath ?? null;
          group.add(asset);
        }
      }
    }

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(
        node.children as SceneNodeWithExtras[],
        group,
        resolveInheritedImportMaterial(node, inheritedImportMaterial, this.options.deviceProfileId, (message) => this.warn(message)),
        patchContext,
      );
    }

    return group;
  }

  /**
   * Renders an expanded imported model root: the whole asset is instantiated
   * once, then every exported lightweight child node is patched in place onto
   * the matching asset node (delta container + material / visibility override).
   *
   * Exports only carry the child nodes that actually deviate from the asset, so
   * the untouched parts of the model keep rendering from this single clone
   * instead of the runtime rebuilding a scene node (and a clone) per asset node.
   */
  private async buildExpandedImportRoot(
    node: SceneNodeWithExtras,
    container: THREE.Object3D,
  ): Promise<LightweightImportPatchContext | null> {
    const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : '';
    if (!assetId) {
      this.warn(`展开的导入模型节点缺少资产 ${node.name ?? node.id}`);
      return null;
    }
    const asset = await this.loadAssetMesh(assetId);
    if (!asset) {
      this.warn(`导入模型资源解析失败 ${assetId}`);
      return null;
    }

    // The root's whole-model material config acts as the default override of
    // the subtree; every patched node may override it for its own content.
    await this.applyMaterialOverridesToImportedObject(asset, node);
    this.resetImportedObjectLocalTransform(asset);
    asset.userData = {
      ...(asset.userData ?? {}),
      sourceAssetId: node.sourceAssetId ?? null,
      objectPath: null,
    };

    const result = await applyLightweightImportPatches(
      asset,
      Array.isArray(node.children) ? (node.children as SceneNodeWithExtras[]) : [],
      {
        assetId,
        inheritedMaterial: resolveInheritedImportMaterial(node, null, this.options.deviceProfileId, (message) => this.warn(message)),
        hooks: {
          applyTransform: (object, target) => this.applyTransform(object, target),
          applyMaterial: (object, material) => this.applySingleMaterialOverrideToObject(object, material),
          applyMetadata: (object, target) => this.applyNodeMetadata(object, target),
          warn: (message) => this.warn(message),
        },
      },
    );

    this.recordMeshStatistics(asset);
    container.add(asset);

    if (!result.handledNodeIds.size) {
      return null;
    }
    return {
      handledNodeIds: result.handledNodeIds,
      containerByNodeId: result.containerByNodeId,
    };
  }

  /**
   * Builds the runtime object for an expanded lightweight import node.
   *
   * The node keeps the asset node's own local transform (L) inside a container
   * that carries the scene node transform delta (C), so the effective local
   * matrix is `C · L`. Asset children are not cloned: they are separate scene
   * nodes.
   */
  private async buildLightweightImportNode(
    node: SceneNodeWithExtras,
    inheritedImportMaterial: SceneNodeMaterial | null,
  ): Promise<THREE.Object3D> {
    const container = new THREE.Group();
    container.name = node.name ?? 'Imported Node';
    this.applyTransform(container, node);
    if (typeof node.visible === 'boolean') {
      container.visible = node.visible;
    }
    container.userData = {
      ...(container.userData ?? {}),
      lightweightImportNode: true,
      sourceAssetId: node.sourceAssetId ?? null,
      objectPath: node.importMetadata?.objectPath ?? null,
    };

    const assetId = typeof node.sourceAssetId === 'string' ? node.sourceAssetId.trim() : '';
    // The asset is parsed once and shared by all lightweight nodes that
    // reference nodes inside it.
    const template = assetId ? await this.getOrLoadMeshTemplate(assetId) : null;
    // Skinned subtrees are indivisible: they keep their children (bones) so the
    // cloned skeleton can rebind inside the clone.
    const asset = template
      ? (isLightweightImportSubtreeNode(node)
        ? cloneAssetNodeSubtree(template.scene, node.importMetadata?.objectPath ?? null)
        : cloneAssetNodeSelfOnly(template.scene, node.importMetadata?.objectPath ?? null))
      : null;

    if (asset) {
      const effectiveMaterial = resolveInheritedImportMaterial(
        node, inheritedImportMaterial, this.options.deviceProfileId, (message) => this.warn(message),
      );
      if (effectiveMaterial) {
        await this.applySingleMaterialOverrideToObject(asset, effectiveMaterial);
      }
      // Keep the asset node's own local transform; only the container applies
      // the scene node delta.
      asset.userData = {
        ...(asset.userData ?? {}),
        sourceAssetId: node.sourceAssetId ?? null,
        objectPath: node.importMetadata?.objectPath ?? null,
        lightweightImportNode: true,
      };
      container.add(asset);
      this.recordMeshStatistics(asset);
    } else {
      this.warn(`轻量子节点资源解析失败 ${node.sourceAssetId ?? ''} ${(node.importMetadata?.objectPath ?? []).join('/')}`);
    }

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(
        node.children as SceneNodeWithExtras[],
        container,
        resolveInheritedImportMaterial(node, inheritedImportMaterial, this.options.deviceProfileId, (message) => this.warn(message)),
      );
    }

    return container;
  }

  private async buildWarpGateNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const group = new THREE.Group();
    group.name = node.name ?? 'Warp Gate';
    this.applyTransform(group, node);
    this.applyVisibility(group, node);

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(node.children as SceneNodeWithExtras[], group);
    }

    return group;
  }

  private async buildGuideboardNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const group = new THREE.Group();
    group.name = node.name ?? 'Guideboard';
    this.applyTransform(group, node);
    this.applyVisibility(group, node);

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(node.children as SceneNodeWithExtras[], group);
    }

    return group;
  }

  private async buildRegionMeshNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const group = new THREE.Group();
    group.name = node.name ?? 'Region';
    group.userData = { ...(group.userData ?? {}), dynamicMeshType: 'Region' };
    this.applyTransform(group, node);
    this.applyVisibility(group, node);

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(node.children as SceneNodeWithExtras[], group);
    }

    return group;
  }

  private applyVisibility(object: THREE.Object3D, node: SceneNodeWithExtras): void {
    if (typeof node.visible === 'boolean') {
      object.visible = node.visible;
    }
  }

  private async buildLightNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const props = node.light;
    if (!props) {
      this.warn(`光源节点缺少配置 ${node.name ?? node.id}`);
      return null;
    }

    const created = createThreeLightFromLightNode(props);
    const light = created.light;
    light.name = node.name ?? 'Light';
    this.applyTransform(light, node);
    this.applyVisibility(light, node);

    if (created.target && 'target' in (light as any)) {
      const targetPos = props.target ?? { x: 0, y: 0, z: 0 };
      created.target.position.set(
        targetPos.x - node.position.x,
        targetPos.y - node.position.y,
        targetPos.z - node.position.z,
      )

      this.root.add(created.target);
      (light as THREE.DirectionalLight | THREE.SpotLight).target = created.target;
    }

    return light;
  }

  private async buildMeshNode(
    node: SceneNodeWithExtras,
    inheritedImportMaterial: SceneNodeMaterial | null = null,
  ): Promise<THREE.Object3D | null> {
    const compiledMeshNode = await this.buildCompiledStaticMeshNode(node);
    if (compiledMeshNode) {
      return compiledMeshNode;
    }

    const dynamicMeshNode = await this.buildDynamicMeshNode(node);
    if (dynamicMeshNode) {
      return dynamicMeshNode;
    }

    const waterSurfaceMeshNode = await this.buildWaterSurfaceMeshNode(node);
    if (waterSurfaceMeshNode) {
      return waterSurfaceMeshNode;
    }

    const outlineMesh = this.resolveOutlineMeshForNode(node);
    const childrenExpanded = isExpandedImportedModelRoot(node);
    const nodeChildrenInheritedMaterial = resolveInheritedImportMaterial(
      node, inheritedImportMaterial, this.options.deviceProfileId, (message) => this.warn(message),
    );

    if (
      this.lazyLoadMeshes
      && outlineMesh
      && node.sourceAssetId
      && !childrenExpanded
      && !hasEnabledGeneralMeshComponent(node)
      && !requiresImmediateRuntimeModel(node)
      && !(Array.isArray(node.materials) && node.materials.length > 0)
    ) {
      const placeholder = this.buildOutlinePlaceholder(node, outlineMesh);
      if (placeholder) {
        const container = new THREE.Group();
        container.name = node.name ?? 'Mesh';
        this.applyTransform(container, node);
        this.applyVisibility(container, node);
        placeholder.name = `${node.name ?? 'Mesh'}::LazyPlaceholder`;
        this.resetImportedObjectLocalTransform(placeholder);
        container.add(placeholder);
        if (Array.isArray(node.children) && node.children.length) {
          await this.buildNodes(node.children as SceneNodeWithExtras[], container, nodeChildrenInheritedMaterial);
        }
        this.recordMeshStatistics(placeholder);
        return container;
      }
    }

    if (node.sourceAssetId) {
      const container = new THREE.Group();
      container.name = node.name ?? 'Mesh';
      this.applyTransform(container, node);
      this.applyVisibility(container, node);
      const hasChildNodes = Array.isArray(node.children) && node.children.length > 0;
      let patchContext: LightweightImportPatchContext | null = null;

      if (childrenExpanded) {
        patchContext = await this.buildExpandedImportRoot(node, container);
        if (hasChildNodes) {
          await this.buildNodes(
            node.children as SceneNodeWithExtras[],
            container,
            nodeChildrenInheritedMaterial,
            patchContext,
          );
        }
        return container;
      }

      const asset = await this.loadNodeAssetMesh(node);
      if (asset) {
        await this.applyMaterialOverridesToImportedObject(asset, node);
        this.resetImportedObjectLocalTransform(asset);
        asset.userData = {
          ...(asset.userData ?? {}),
          sourceAssetId: node.sourceAssetId,
          objectPath: node.importMetadata?.objectPath ?? null,
        };
        container.add(asset);
        if (hasChildNodes) {
          await this.buildNodes(node.children as SceneNodeWithExtras[], container, nodeChildrenInheritedMaterial);
        }
        this.recordMeshStatistics(asset);
        return container;
      }
      if (hasChildNodes) {
        await this.buildNodes(node.children as SceneNodeWithExtras[], container, nodeChildrenInheritedMaterial);
        return container;
      }
      this.warn(`使用源资源失败 ${node.sourceAssetId}`);
    }

    if (childrenExpanded) {
      // Expanded root without a usable asset reference: keep it as a container
      // so its lightweight children still render on their own.
      const container = new THREE.Group();
      container.name = node.name ?? 'Mesh';
      this.applyTransform(container, node);
      this.applyVisibility(container, node);
      if (Array.isArray(node.children) && node.children.length) {
        await this.buildNodes(node.children as SceneNodeWithExtras[], container, nodeChildrenInheritedMaterial);
      }
      return container;
    }
    return this.buildPrimitiveNode({ ...node, nodeType: node.nodeType || 'Box' });
  }

  private async buildCompiledStaticMeshNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    let compiledStaticMesh = extractCompiledStaticMeshMetadataFromUserData(node.userData);
    if (compiledStaticMesh && node.userData?.__surfaceImage) {
      compiledStaticMesh = orientCompiledStaticMeshTrianglesTowardPositiveZ(compiledStaticMesh);
    }
    if (node.dynamicMesh?.type === 'Road' && compiledStaticMesh) {
      const expectedUvCount = (compiledStaticMesh.vertices.length / 3) * 2;
      if (!Array.isArray(compiledStaticMesh.uvs) || compiledStaticMesh.uvs.length < expectedUvCount) {
        const roadPropsState = node.components?.[ROAD_COMPONENT_TYPE] as SceneNodeComponentState<RoadComponentProps> | undefined;
        const roadProps = clampRoadProps(roadPropsState?.props as Partial<RoadComponentProps> | null | undefined);
        const rebuilt = compileRoadStaticMeshMetadata(node.dynamicMesh as RoadDynamicMesh, {
          junctionSmoothing: roadProps.junctionSmoothing,
          laneLines: roadProps.laneLines,
          shoulders: roadProps.shoulders,
          samplingDensityFactor: roadProps.samplingDensityFactor,
          smoothingStrengthFactor: roadProps.smoothingStrengthFactor,
          minClearance: roadProps.minClearance,
          laneLineWidth: roadProps.laneLineWidth,
          shoulderWidth: roadProps.shoulderWidth,
        });
        if (rebuilt) {
          compiledStaticMesh = rebuilt;
        }
      }
    }

    if (!compiledStaticMesh) {
      return null;
    }

    const resolvedMaterials = await this.resolveNodeMaterials(node);
    const material = Array.isArray(compiledStaticMesh.groups) && compiledStaticMesh.groups.length
      ? resolvedMaterials
      : (resolvedMaterials[0] ?? null);
    const mesh = createCompiledStaticMeshRuntimeMesh(compiledStaticMesh, {
      material,
      name: node.name ?? compiledStaticMesh.name ?? 'Compiled Static Mesh',
    });
    if ((node.userData as Record<string, unknown> | undefined)?.__surfaceImage) {
      mesh.userData.collisionExcluded = true
    }
    this.applyTransform(mesh, node);
    this.applyVisibility(mesh, node);

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(node.children as SceneNodeWithExtras[], mesh);
    }

    this.recordMeshStatistics(mesh);
    return mesh;
  }

  private async buildDynamicMeshNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const meshInfo = node.dynamicMesh;
    switch (meshInfo?.type) {
      case 'Ground':
        return this.buildGroundMesh(meshInfo, node);
      case 'Wall':
        return this.buildWallMesh(meshInfo, node);
      case 'Floor':
        return this.buildFloorMesh(meshInfo as FloorDynamicMesh, node);
      case 'GuideRoute':
        return this.buildGuideRouteMesh(meshInfo as GuideRouteDynamicMesh, node);
      case 'Region':
        return this.buildRegionMeshNode(node);
      case 'Road':
        this.warnings.push(`Road node "${node.name ?? node.id}" is missing compiled static mesh metadata.`);
        return null;
      default:
        return null;
    }
  }

  private async buildWaterSurfaceMeshNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const waterSurfaceMesh = extractWaterSurfaceMeshMetadataFromUserData(node.userData);
    if (!waterSurfaceMesh) {
      return null;
    }

    const [material] = await this.resolveNodeMaterials(node);
    const mesh = createWaterSurfaceRuntimeMesh(waterSurfaceMesh, {
      material,
      name: node.name ?? 'Water Surface',
    });
    this.applyTransform(mesh, node);
    this.applyVisibility(mesh, node);

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(node.children as SceneNodeWithExtras[], mesh);
    }

    this.recordMeshStatistics(mesh);
    return mesh;
  }

  private async applyMaterialOverridesToImportedObject(object: THREE.Object3D, node: SceneNodeWithExtras): Promise<void> {
    if (!object) {
      return;
    }
    const nodeMaterialConfigs = resolveSceneNodeMaterialSlots(
      node.materials as SceneNodeMaterial[] | null | undefined,
      this.options.deviceProfileId,
      (message) => this.warn(message),
    );
    if (!nodeMaterialConfigs.length) {
      return;
    }
    await this.applyImportedMaterialOverrideDelta(object, nodeMaterialConfigs);
  }

  private async applyHouseRigMaterialOverridesToImportedObject(
    object: THREE.Object3D,
    node: SceneNodeWithExtras,
  ): Promise<void> {
    const rawState = node.components?.[HOUSE_RIG_COMPONENT_TYPE] as
      | SceneNodeComponentState<HouseRigComponentProps>
      | undefined
    if (!rawState || rawState.enabled === false) {
      return
    }
    const props = normalizeHouseRigComponentProps(
      rawState.props as Partial<HouseRigComponentProps> & Record<string, unknown>,
      node,
    )
    const configuredParts = props.parts.filter((part) => part.material)
    if (!configuredParts.length) {
      return
    }
    const pathIndex = buildAssetObjectPathIndex(object)
    const uniqueNameIndex = new Map<string, THREE.Object3D[]>()
    pathIndex.forEach((target) => {
      const mesh = target as THREE.Mesh
      if (!mesh?.isMesh || !mesh.name) {
        return
      }
      const entries = uniqueNameIndex.get(mesh.name) ?? []
      entries.push(mesh)
      uniqueNameIndex.set(mesh.name, entries)
    })
    for (const part of configuredParts) {
      const material = part.material
      if (!material) {
        continue
      }
      const byPath = part.objectPath ? pathIndex.get(part.objectPath) ?? null : null
      const byName = uniqueNameIndex.get(part.meshName)
      const target = byPath ?? (byName?.length === 1 ? byName[0] ?? null : null)
      if (!target) {
        this.warn(`House Rig material part is missing: ${part.meshName} (${part.objectPath || 'root'})`)
        continue
      }
      await this.applySingleMaterialOverrideToObject(target, material)
      applyHouseRigMaterialEnvironmentPreview(
        target,
        material,
        this.options.houseRigEnvironmentMap,
      )
    }
  }

  /**
   * Applies one inline material config to every mesh of the object. Used by
   * lightweight import nodes, which carry at most a single material override
   * (their own, or the one inherited from the imported model root).
   */
  private async applySingleMaterialOverrideToObject(
    object: THREE.Object3D,
    materialConfig: SceneNodeMaterial,
  ): Promise<void> {
    if (!object || !materialConfig) {
      return;
    }
    await this.applyImportedMaterialOverrideDelta(object, [
      ...resolveSceneNodeMaterialSlots([materialConfig], this.options.deviceProfileId, (message) => this.warn(message)),
    ]);
  }

  /**
   * Applies imported-model material overrides as deltas: every mesh keeps its
   * own (model) material and only the configured properties plus the explicitly
   * listed texture slots change. Swapping in a factory material instead would
   * drop the model's own textures and turn textured/metal tiles black.
   */
  private async applyImportedMaterialOverrideDelta(
    object: THREE.Object3D,
    materialConfigs: SceneNodeMaterial[],
  ): Promise<void> {
    if (!object || !materialConfigs.length) {
      return;
    }
    const textureLoader = this.materialFactory;
    const textureRefs = materialConfigs.flatMap((config) =>
      resolveOverrideTextureSlots(config)
        .map((slot) => config.textures?.[slot] ?? null)
        .filter((ref): ref is SceneMaterialTextureRef => Boolean(ref)),
    );
    await Promise.all(textureRefs.map((ref) =>
      textureLoader.loadTexture(ref.assetId, ref.settings ?? null),
    ));
    applyMaterialOverrides(object, materialConfigs, {
      inheritUnspecifiedTextures: true,
      resolveTexture: (ref) =>
        textureLoader.peekTexture(ref.assetId, ref.settings ?? null)
        ?? textureLoader.loadTexture(ref.assetId, ref.settings ?? null),
      warn: (message) => {
        if (message) {
          this.warn(message);
        }
      },
    });
  }

  private resolveOutlineMeshForNode(node: SceneNodeWithExtras): SceneOutlineMesh | null {
    const assetId = node.sourceAssetId;
    if (assetId && this.outlineMeshMap[assetId]) {
      return this.outlineMeshMap[assetId];
    }
    const legacyOutline = (node as unknown as { outlineMesh?: SceneOutlineMesh | null }).outlineMesh;
    if (legacyOutline) {
      return legacyOutline;
    }
    return null;
  }

  private buildOutlinePlaceholder(node: SceneNodeWithExtras, outline: SceneOutlineMesh): THREE.Object3D | null {
    if (!outline) {
      return null;
    }
    if (!Array.isArray(outline.positions) || outline.positions.length < 9) {
      return null;
    }

    const geometry = new THREE.BufferGeometry();
    const positionArray = new Float32Array(outline.positions);
    geometry.setAttribute('position', new THREE.BufferAttribute(positionArray, 3));

    if (Array.isArray(outline.indices) && outline.indices.length > 0) {
      const indexArray = outline.indices.length > 65535
        ? new Uint32Array(outline.indices)
        : new Uint16Array(outline.indices);
      geometry.setIndex(new THREE.BufferAttribute(indexArray, 1));
    }

    geometry.computeVertexNormals();
    if (outline.boundingSphere && outline.boundingSphere.center) {
      const { center, radius } = outline.boundingSphere;
      geometry.boundingSphere = new THREE.Sphere(
        new THREE.Vector3(center.x, center.y, center.z),
        radius,
      );
    } else {
      geometry.computeBoundingSphere();
    }

    const color = outline.color && outline.color.trim().length ? outline.color : '#808080';
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = node.name ?? 'OutlinePlaceholder';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData = {
      ...mesh.userData,
      nodeId: node.id ?? null,
      lazyAsset: {
        placeholder: true,
        assetId: node.sourceAssetId ?? null,
        objectPath: node.importMetadata?.objectPath ?? null,
        boundingSphere: outline.boundingSphere ?? null,
        vertexCount: outline.vertexCount ?? positionArray.length / 3,
        triangleCount: outline.triangleCount ?? (outline.indices?.length ?? 0) / 3,
        ownerNodeId: node.id ?? null,
      },
    };
    return mesh;
  }

  private async buildPrimitiveNode(node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    const materials = await this.resolveNodeMaterials(node);
    const geometry = createPrimitiveGeometry(node.nodeType);
    if (!geometry) {
      this.warn(`不支持的几何类型 ${node.nodeType}`);
      return null;
    }
    const material = materials.length > 1 ? materials : materials[0];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = node.name ?? 'Primitive';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.applyTransform(mesh, node);
    this.applyVisibility(mesh, node);

    if (Array.isArray(node.children) && node.children.length) {
      await this.buildNodes(node.children as SceneNodeWithExtras[], mesh);
    }

    this.recordMeshStatistics(mesh);
    return mesh;
  }

  private applyNodeMetadata(object: THREE.Object3D, node: SceneNodeWithExtras): void {
    applyNodeMetadataToObject(object, node);
  }

  private async resolveNodeMaterials(node: SceneNodeWithExtras): Promise<THREE.Material[]> {
    return this.materialFactory.resolveNodeMaterials(node.materials as SceneNodeMaterial[] | null | undefined, {
      nodeId: node.id,
      nodeName: node.name,
      deviceProfileId: this.options.deviceProfileId,
    });
  }

  private async loadAssetMesh(assetId: string): Promise<THREE.Object3D | null> {
    if (!assetId) {
      return null;
    }
    if (this.meshTemplateCache.has(assetId)) {
      return this.instantiateCachedMesh(this.meshTemplateCache.get(assetId)!);
    }

    await this.warmMeshAsset(assetId);

    const base = this.meshTemplateCache.get(assetId);
    return base ? this.instantiateCachedMesh(base) : null;
  }

  private instantiateCachedMesh(base: MeshTemplate): THREE.Object3D {
    const prepared = cloneSkinned(base.scene);
    if (base.animations?.length) {
      const animations = base.animations.map((clip) => clip.clone());
      (prepared as unknown as { animations?: THREE.AnimationClip[] }).animations = animations;
      prepared.userData = prepared.userData ?? {};
      prepared.userData.__animations = animations.map((clip) => clip.name);
    }
    this.prepareImportedObject(prepared);
    return prepared;
  }

  private async fetchAndParseMesh(assetId: string): Promise<MeshTemplate | null> {
    const entry = await this.resourceCache.acquireAssetEntry(assetId);
    if (!entry) {
      return null;
    }


    this.registerAssetEntryLoad(assetId, entry);

    try {
      const parsed = await loadParsedModelTemplate(this.resourceCache, assetId);
      if (!parsed) {
        return null;
      }
      const animations = (parsed as unknown as { animations?: THREE.AnimationClip[] }).animations ?? [];
      return { scene: parsed, animations };
    } catch (error) {
      console.warn('GLTF 解析异常', assetId, error);
      this.warn(`模型 ${assetId} 解析失败`);
      return null;
    }
  }

  private prepareImportedObject(object: THREE.Object3D): void {
    // Material side stays exactly as the file authored it (glTF `doubleSided`
    // / FBX double-sided flag). Large imported meshes stay out of the shadow
    // pass because their contribution is minor compared with the cost.
    object.traverse((child: THREE.Object3D) => {
      const mesh = child as unknown as THREE.Mesh;
      if (mesh && (mesh as any).isMesh) {
        applyImportedMeshRenderPolicy(mesh);
      }
    });
  }

  private applyTransform(object: THREE.Object3D, node: SceneNode): void {
    if (node.position) {
      object.position.set(node.position.x, node.position.y, node.position.z);
    }
    if (node.rotation) {
      object.rotation.set(node.rotation.x, node.rotation.y, node.rotation.z);
    }
    applyMirroredScaleToObject(object, node.scale ?? null, node.mirror);
  }

  private async buildGroundMesh(meshInfo: GroundDynamicMesh, node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    if (meshInfo.renderGroundTerrain === false) {
      const placeholder = new THREE.Group()
      placeholder.name = node.name ?? 'Ground'
      this.applyTransform(placeholder, node)
      this.applyVisibility(placeholder, node)
      placeholder.visible = false
      const placeholderData = placeholder.userData ?? (placeholder.userData = {})
      placeholderData.dynamicMeshType = 'Ground'
      placeholderData.groundRenderEnabled = false
      return placeholder
    }
    return buildGroundDynamicMesh(
      {
        resolveNodeMaterials: (targetNode) => this.resolveNodeMaterials(targetNode),
        pickMaterialAssignment: (materials) => this.pickMaterialAssignment(materials),
        extractGroundTextureFromMaterial: (material) => this.extractGroundTextureFromMaterial(material),
        assignTextureToMaterial: (material, texture) => this.assignTextureToMaterial(material, texture),
        applyTransform: (object, targetNode) => this.applyTransform(object, targetNode),
        applyVisibility: (object, targetNode) => this.applyVisibility(object, targetNode),
        recordMeshStatistics: (object) => this.recordMeshStatistics(object),
      },
      meshInfo,
      node,
    );
  }

  private async buildWallMesh(meshInfo: WallDynamicMesh, node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    return buildWallDynamicMesh(
      {
        loadAssetMesh: (assetId) => this.loadAssetMesh(assetId),
        loadWallTexture: (assetId) => this.loadWallTexture(assetId),
        resolveNodeMaterials: (targetNode) => this.resolveNodeMaterials(targetNode),
        pickMaterialAssignment: (materials) => this.pickMaterialAssignment(materials),
        applyTransform: (object, targetNode) => this.applyTransform(object, targetNode),
        applyVisibility: (object, targetNode) => this.applyVisibility(object, targetNode),
      },
      meshInfo,
      node,
    );
  }

  private async loadWallTexture(assetId: string): Promise<{
    texture: THREE.Texture
    width: number
    height: number
  } | null> {
    const texture = await this.materialFactory.loadTexture(assetId)
    if (!texture) {
      return null
    }
    const image = texture.image as {
      width?: number
      height?: number
      naturalWidth?: number
      naturalHeight?: number
    } | null | undefined
    const width = Number(image?.naturalWidth ?? image?.width)
    const height = Number(image?.naturalHeight ?? image?.height)
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      console.warn('[Wall] Wall texture has invalid dimensions', assetId)
      return null
    }
    return { texture, width, height }
  }

  private async buildFloorMesh(meshInfo: FloorDynamicMesh, node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    try {
      const built = buildFloorDynamicMesh(
        {
          resolveNodeMaterials: (targetNode) => this.resolveNodeMaterials(targetNode),
          pickMaterialAssignment: (materials) => this.pickMaterialAssignment(materials),
          applyTransform: (object, targetNode) => this.applyTransform(object, targetNode),
          applyVisibility: (object, targetNode) => this.applyVisibility(object, targetNode),
        },
        meshInfo,
        node,
      );
      const result = await Promise.resolve(built);
      return result;
    } catch (error) {
      throw error;
    } finally {
    }
  }

  private async buildGuideRouteMesh(meshInfo: GuideRouteDynamicMesh, node: SceneNodeWithExtras): Promise<THREE.Object3D | null> {
    return buildGuideRouteDynamicMesh(
      {
        resolveNodeMaterials: (targetNode) => this.resolveNodeMaterials(targetNode),
        pickMaterialAssignment: (materials) => this.pickMaterialAssignment(materials),
        applyTransform: (object, targetNode) => this.applyTransform(object, targetNode),
        applyVisibility: (object, targetNode) => this.applyVisibility(object, targetNode),
      },
      meshInfo,
      node,
      { renderVisuals: this.options.renderGuideRouteVisuals !== false },
    );
  }

  private pickMaterialAssignment(materials: THREE.Material[]): THREE.Material | THREE.Material[] | null {
    if (!Array.isArray(materials) || materials.length === 0) {
      return null;
    }
    return materials.length > 1 ? materials : materials[0]!;
  }

  private assignTextureToMaterial(
    material: THREE.Material | THREE.Material[] | null,
    texture: THREE.Texture | null,
  ): void {
    if (!material) {
      return;
    }
    const targets = Array.isArray(material) ? material : [material];
    targets.forEach((entry) => {
      if (!entry) {
        return;
      }
      const typed = entry as THREE.Material & { map?: THREE.Texture | null };
      if ('map' in typed) {
        typed.map = texture;
      }
      typed.needsUpdate = true;
    });
  }

  private extractGroundTextureFromMaterial(
    material: THREE.Material | THREE.Material[] | null,
  ): THREE.Texture | null {
    if (!material || Array.isArray(material)) {
      return null;
    }
    const typed = material as THREE.MeshStandardMaterial & { map?: THREE.Texture | null };
    const candidate = typed.map ?? null;
    if (!candidate) {
      return null;
    }
    const userData = candidate.userData as { groundDynamic?: boolean } | undefined;
    return userData?.groundDynamic ? candidate : null;
  }

  private recordMeshStatistics(object: THREE.Object3D): void {
    void object;
  }
}

export async function buildSceneGraph(
  document: SceneJsonExportDocument,
  resourceCache: ResourceCache,
  options: SceneGraphBuildOptions = {},
): Promise<SceneGraphBuildResult> {
  const builder = new SceneGraphBuilder(hydrateLightweightImportNodes(document), options, resourceCache);
  try {
    const root = await builder.build();
    return { root, warnings: builder.getWarnings() };
  } finally {
    builder.dispose();
  }
}

/**
 * Lightweight import nodes persist no transform fields while untouched, so the
 * document is normalized to identity deltas before building the runtime graph.
 */
export function hydrateLightweightImportNodes(document: SceneJsonExportDocument): SceneJsonExportDocument {
  const nodes = Array.isArray(document?.nodes) ? document.nodes : null
  if (!nodes || !nodes.length) {
    return document
  }
  const visit = (list: SceneNode[]) => {
    list.forEach((node) => {
      if (!node) {
        return
      }
      if (isLightweightImportNode(node)) {
        if (!node.position) {
          node.position = { x: 0, y: 0, z: 0 }
        }
        if (!node.rotation) {
          node.rotation = { x: 0, y: 0, z: 0 }
        }
        if (!node.scale) {
          node.scale = { x: 1, y: 1, z: 1 }
        }
        if (!node.nodeType) {
          node.nodeType = 'Mesh'
        }
      }
      if (Array.isArray(node.children) && node.children.length) {
        visit(node.children)
      }
    })
  }
  visit(nodes as SceneNode[])
  return document
}
