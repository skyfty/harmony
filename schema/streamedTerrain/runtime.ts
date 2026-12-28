import * as THREE from 'three'
import type { ComponentFrameState } from '../components/Component'
import type { StreamedTerrainComponentProps } from './config'
import type {
  TerrainMaterialMode,
  TerrainPreloadOptions,
  TerrainStreamingController,
  TerrainStreamingStats,
} from './controller'
import {
  pointInsideTerrainRegion,
  terrainBoundsCenter,
  terrainBoundsIntersectsRegion,
  type TerrainBounds,
  type TerrainContentRef,
  type TerrainDescriptorV1,
  type TerrainQualityPreset,
  type TerrainSurfaceQueryResult,
  type TerrainTreeNode,
  type TerrainTreePage,
} from './protocol'
import { resolveTerrainContentUrl } from './descriptor'
import { decodeTerrainMesh } from './meshFormat'
import { TerrainContentFetcher, createPlatformTerrainContentStore } from './storage'
import { limitTextureImageDimension, loadTextureFromSourceUrl } from '../textureSourceLoader'

const controllersByNodeId = new Map<string, TerrainStreamingController>()
const controllerListeners = new Map<string, Set<(controller: TerrainStreamingController | null) => void>>()
const LOD_PRESET_SCREEN_ERROR: Record<TerrainQualityPreset | 'unlimited', number> = {
  low: 8,
  medium: 4,
  high: 2,
  ultra: 1,
  unlimited: 0.25,
}

interface LoadedRenderNode {
  mesh: THREE.Mesh
  texture: THREE.Texture | null
  textureUrl: string | null
  geometryBytes: number
  textureBytes: number
  parentId: string | null
  procedural: THREE.Object3D | null
  collisionMesh: THREE.Mesh | null
}

interface LoadedQueryNode {
  geometry: THREE.BufferGeometry
  depth: number
  nodeId: string
}

export function getStreamedTerrainController(nodeId: string): TerrainStreamingController | null {
  return controllersByNodeId.get(nodeId) ?? null
}

export function registerStreamedTerrainController(
  nodeId: string,
  controller: TerrainStreamingController,
): () => void {
  controllersByNodeId.set(nodeId, controller)
  notifyControllerListeners(nodeId, controller)
  return () => {
    if (controllersByNodeId.get(nodeId) === controller) {
      controllersByNodeId.delete(nodeId)
      notifyControllerListeners(nodeId, null)
    }
  }
}

export function subscribeStreamedTerrainController(
  nodeId: string,
  listener: (controller: TerrainStreamingController | null) => void,
): () => void {
  let listeners = controllerListeners.get(nodeId)
  if (!listeners) {
    listeners = new Set()
    controllerListeners.set(nodeId, listeners)
  }
  listeners.add(listener)
  listener(controllersByNodeId.get(nodeId) ?? null)
  return () => {
    listeners!.delete(listener)
    if (!listeners!.size) {
      controllerListeners.delete(nodeId)
    }
  }
}

function notifyControllerListeners(
  nodeId: string,
  controller: TerrainStreamingController | null,
): void {
  for (const listener of controllerListeners.get(nodeId) ?? []) {
    listener(controller)
  }
}

export interface StreamedTerrainRuntimeOptions {
  nodeId: string
  props: StreamedTerrainComponentProps
  getFrameState: () => Readonly<ComponentFrameState>
  fetcher?: TerrainContentFetcher
}

class StreamedTerrainRuntime implements TerrainStreamingController {
  private readonly nodeId: string
  private readonly getFrameState: () => Readonly<ComponentFrameState>
  private readonly fetcher: TerrainContentFetcher
  private props: StreamedTerrainComponentProps
  private host: THREE.Object3D | null = null
  private root: THREE.Group | null = null
  private collisionRoot: THREE.Group | null = null
  private descriptorValue: TerrainDescriptorV1 | null = null
  private generation = 0
  private disposed = false
  private refreshing: Promise<void> | null = null
  private readonly pages = new Map<string, TerrainTreePage>()
  private readonly pageLoads = new Map<string, Promise<TerrainTreePage>>()
  private readonly renderNodes = new Map<string, LoadedRenderNode>()
  private readonly renderLoads = new Map<string, Promise<LoadedRenderNode | null>>()
  private readonly queryNodes = new Map<string, LoadedQueryNode>()
  private readonly queryLoads = new Map<string, Promise<LoadedQueryNode | null>>()
  private readonly nodeParents = new Map<string, string | null>()
  private readonly desiredNodeIds = new Set<string>()
  private readonly visibleNodeIds = new Set<string>()
  private materialMode: TerrainMaterialMode = 'base'
  private materialFactory: ((mesh: THREE.Mesh, mode: TerrainMaterialMode) => THREE.Material) | null = null
  private tileProceduralFactory: ((mesh: THREE.Mesh, nodeId: string) => THREE.Object3D | null) | null = null
  private readonly proceduralOverlays = new Map<string, THREE.Object3D>()
  private readonly generatedCollisionSurfaces = new Map<string, THREE.Object3D>()
  private pendingRequestCount = 0
  private lastError: string | null = null
  private descriptorRefreshElapsed = 0
  private readonly statsListeners = new Set<(stats: Readonly<TerrainStreamingStats>) => void>()
  private statsValue: TerrainStreamingStats = {
    revision: null,
    pageCount: 0,
    loadedRenderBlockCount: 0,
    loadedQueryBlockCount: 0,
    loadedTextureCount: 0,
    pendingRequestCount: 0,
    residentGeometryBytes: 0,
    residentTextureBytes: 0,
    lastError: null,
  }

  constructor(options: StreamedTerrainRuntimeOptions) {
    this.nodeId = options.nodeId
    this.props = options.props
    this.getFrameState = options.getFrameState
    this.fetcher = options.fetcher ?? new TerrainContentFetcher({
      store: createPlatformTerrainContentStore(),
    })
  }

  get descriptor(): TerrainDescriptorV1 | null {
    return this.descriptorValue
  }

  get activeRegion() {
    return this.props.activeRegion
  }

  get stats(): Readonly<TerrainStreamingStats> {
    return this.statsValue
  }

  attach(object: THREE.Object3D | null): void {
    if (this.host === object) {
      return
    }
    this.detachRoot()
    this.host = object
    if (!object) {
      return
    }
    this.root = new THREE.Group()
    this.root.name = `streamed-terrain:${this.nodeId}`
    this.root.userData.streamedTerrainNodeId = this.nodeId
    this.collisionRoot = new THREE.Group()
    this.collisionRoot.name = `streamed-terrain-collision:${this.nodeId}`
    this.collisionRoot.visible = false
    this.root.add(this.collisionRoot)
    object.add(this.root)
    void this.refresh()
  }

  setProps(props: StreamedTerrainComponentProps): void {
    const collisionChanged = this.props.enableCollision !== props.enableCollision
    const revisionChanged = this.descriptorValue?.revision !== props.descriptor?.revision
      || this.props.descriptorUrl !== props.descriptorUrl
      || this.props.assetId !== props.assetId
    this.props = props
    if (this.root) {
      this.root.position.y = props.verticalOffset
    }
    if (!this.props.enableRender) {
      for (const node of this.renderNodes.values()) {
        node.mesh.visible = false
      }
    }
    if (collisionChanged) {
      for (const [nodeId, node] of this.renderNodes) {
        if (!props.enableCollision && node.collisionMesh) {
          this.collisionRoot?.remove(node.collisionMesh)
          node.collisionMesh.geometry.dispose()
          const material = node.collisionMesh.material
          if (Array.isArray(material)) material.forEach((item) => item.dispose())
          else material.dispose()
          node.collisionMesh = null
        } else if (props.enableCollision && !node.collisionMesh) {
          node.collisionMesh = new THREE.Mesh(
            node.mesh.geometry.clone(),
            new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
          )
          node.collisionMesh.name = `terrain-collision:${nodeId}`
          node.collisionMesh.visible = false
          this.collisionRoot?.add(node.collisionMesh)
        }
      }
    }
    if (revisionChanged || props.descriptorUrl) {
      void this.refresh()
    }
  }

  update(deltaTime: number): void {
    this.descriptorRefreshElapsed += Math.max(0, deltaTime)
    if (this.descriptorRefreshElapsed < 30 || !this.props.descriptorUrl) {
      return
    }
    this.descriptorRefreshElapsed = 0
    void this.refresh()
  }

  setMaterialMode(mode: TerrainMaterialMode): void {
    if (mode === this.materialMode) {
      return
    }
    this.materialMode = mode
    this.rebuildMaterials()
  }

  setMaterialFactory(
    factory: ((mesh: THREE.Mesh, mode: TerrainMaterialMode) => THREE.Material) | null,
  ): void {
    this.materialFactory = factory
    this.rebuildMaterials()
  }

  setTileProceduralFactory(
    factory: ((mesh: THREE.Mesh, nodeId: string) => THREE.Object3D | null) | null,
  ): void {
    this.tileProceduralFactory = factory
    for (const [nodeId, node] of [...this.renderNodes]) {
      if (node.procedural) {
        node.mesh.remove(node.procedural)
        this.disposeObject3D(node.procedural)
      }
      node.procedural = factory?.(node.mesh, nodeId) ?? null
      if (node.procedural) {
        node.mesh.add(node.procedural)
      }
    }
  }

  setProceduralOverlay(key: string, object: THREE.Object3D | null): void {
    const previous = this.proceduralOverlays.get(key)
    if (previous) {
      this.root?.remove(previous)
      this.disposeObject3D(previous)
    }
    if (object) {
      this.proceduralOverlays.set(key, object)
      this.root?.add(object)
    } else {
      this.proceduralOverlays.delete(key)
    }
  }

  setGeneratedCollisionSurface(key: string, object: THREE.Object3D | null): void {
    const previous = this.generatedCollisionSurfaces.get(key)
    if (previous) {
      this.disposeObject3D(previous)
    }
    if (object) {
      this.generatedCollisionSurfaces.set(key, object)
    } else {
      this.generatedCollisionSurfaces.delete(key)
    }
  }

  async refresh(): Promise<void> {
    if (this.refreshing) {
      return this.refreshing
    }
    this.refreshing = this.refreshInternal().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  private async refreshInternal(): Promise<void> {
    if (this.disposed || !this.host || !this.props.descriptorUrl && !this.props.descriptor) {
      return
    }
    const generation = ++this.generation
    let nextDescriptor = this.props.descriptor
    if (this.props.descriptorUrl) {
      try {
        nextDescriptor = await this.fetcher.fetchJson<TerrainDescriptorV1>(this.props.descriptorUrl)
      } catch (error) {
        this.reportError(error)
        this.descriptorValue = null
        this.invalidateRevision()
        return
      }
    }
    if (!nextDescriptor || generation !== this.generation) {
      return
    }
    if (this.descriptorValue?.revision && this.descriptorValue.revision !== nextDescriptor.revision) {
      this.invalidateRevision()
    }
    this.descriptorValue = nextDescriptor
    this.root!.position.y = this.props.verticalOffset
    await this.selectVisibleNodes(generation)
  }

  private invalidateRevision(): void {
    for (const node of this.renderNodes.values()) {
      this.disposeRenderNode(node)
    }
    this.renderNodes.clear()
    for (const node of this.queryNodes.values()) {
      node.geometry.dispose()
    }
    this.queryNodes.clear()
    this.pages.clear()
    this.nodeParents.clear()
    this.desiredNodeIds.clear()
    this.visibleNodeIds.clear()
    this.reportStats()
  }

  private async selectVisibleNodes(generation: number): Promise<void> {
    const descriptor = this.descriptorValue
    if (!descriptor || !this.props.enableRender) {
      this.desiredNodeIds.clear()
      this.hideUnusedRenderNodes()
      return
    }
    const rootPage = await this.loadPage(descriptor.rootPageUrl, generation)
    if (!rootPage || generation !== this.generation) {
      return
    }
    const desired: TerrainTreeNode[] = []
    for (const node of rootPage.nodes) {
      await this.collectDesiredNodes(node, descriptor, generation, desired)
    }
    this.desiredNodeIds.clear()
    for (const node of desired) {
      this.desiredNodeIds.add(node.id)
    }
    let cursor = 0
    const workers = Array.from({ length: Math.min(6, desired.length) }, async () => {
      while (cursor < desired.length) {
        const node = desired[cursor]
        cursor += 1
        if (node?.render) {
          await this.loadRenderNode(node)
        }
      }
    })
    await Promise.all(workers)
    this.revealBestReadyNodes()
  }

  private async collectDesiredNodes(
    node: TerrainTreeNode,
    descriptor: TerrainDescriptorV1,
    generation: number,
    target: TerrainTreeNode[],
  ): Promise<void> {
    if (generation !== this.generation || !this.nodeIntersectsAllowedArea(node, descriptor)) {
      return
    }
    const maxDepth = this.props.maxDepth
    const canDescend = (maxDepth === null || node.depth < maxDepth) && Boolean(node.childPageUrl)
    if (!canDescend || !this.nodeNeedsRefinement(node)) {
      target.push(node)
      return
    }
    // Keep a coarse parent available while child pages and render blocks are
    // in flight. revealBestReadyNodes() hides it as soon as a descendant wins.
    if (node.render) {
      void this.loadRenderNode(node)
    }
    const page = await this.loadPage(node.childPageUrl!, generation)
    if (!page) {
      target.push(node)
      return
    }
    const before = target.length
    for (const child of page.nodes) {
      this.nodeParents.set(child.id, node.id)
      await this.collectDesiredNodes(child, descriptor, generation, target)
    }
    if (target.length === before) {
      target.push(node)
    }
  }

  private nodeNeedsRefinement(node: TerrainTreeNode): boolean {
    if (this.props.maxQuality === 'unlimited') {
      return node.geometricError > 0.25
    }
    if (!this.props.maxQuality) {
      return true
    }
    const camera = this.getLocalCameraState()
    const center = terrainBoundsCenter(node.bounds)
    const distance = Math.max(1, Math.hypot(
      center[0] - camera.position.x,
      center[1] - camera.position.y,
      center[2] - camera.position.z,
    ))
    const viewportHeight = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 1080
    const projectionScale = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(30)))
    const screenSpaceError = node.geometricError * projectionScale / distance
    const budget = LOD_PRESET_SCREEN_ERROR[this.props.maxQuality] ?? LOD_PRESET_SCREEN_ERROR.high
    return screenSpaceError > budget
  }

  private nodeIntersectsAllowedArea(
    node: TerrainTreeNode,
    descriptor: TerrainDescriptorV1,
  ): boolean {
    const region = this.props.activeRegion
    const allowedBounds = region?.bounds ?? descriptor.bounds
    if (!terrainBoundsIntersectsRegion(node.bounds, allowedBounds, region?.excludedPolygons)) {
      return false
    }
    const camera = this.getLocalCameraState()
    const center = terrainBoundsCenter(node.bounds)
    const radius = Math.hypot(
      node.bounds.max[0] - node.bounds.min[0],
      node.bounds.max[1] - node.bounds.min[1],
      node.bounds.max[2] - node.bounds.min[2],
    ) * 0.5
    const toNode = new THREE.Vector3(
      center[0] - camera.position.x,
      center[1] - camera.position.y,
      center[2] - camera.position.z,
    )
    const distance = toNode.length()
    if (distance <= radius * 1.5) {
      return true
    }
    toNode.multiplyScalar(1 / distance)
    return toNode.dot(camera.direction) >= -0.35
  }

  private getLocalCameraState(): { position: THREE.Vector3; direction: THREE.Vector3 } {
    const frame = this.getFrameState()
    const worldPosition = frame.cameraWorldPosition
      ? new THREE.Vector3(
          frame.cameraWorldPosition.x,
          frame.cameraWorldPosition.y,
          frame.cameraWorldPosition.z,
        )
      : new THREE.Vector3(0, 100, 100)
    const worldDirectionPoint = worldPosition.clone().add(new THREE.Vector3(
      frame.cameraWorldDirection?.x ?? 0,
      frame.cameraWorldDirection?.y ?? -0.3,
      frame.cameraWorldDirection?.z ?? -1,
    ).normalize())
    if (this.host) {
      this.host.updateWorldMatrix(true, false)
      const inverse = this.host.matrixWorld.clone().invert()
      worldPosition.applyMatrix4(inverse)
      worldDirectionPoint.applyMatrix4(inverse)
    }
    return {
      position: worldPosition,
      direction: worldDirectionPoint.sub(worldPosition).normalize(),
    }
  }

  private async loadPage(url: string, generation: number): Promise<TerrainTreePage | null> {
    const descriptor = this.descriptorValue
    if (!descriptor) {
      return null
    }
    const resolvedUrl = resolveTerrainContentUrl(descriptor.baseUrl, url)
    const existing = this.pages.get(resolvedUrl)
    if (existing) {
      return existing
    }
    let request = this.pageLoads.get(resolvedUrl)
    if (!request) {
      this.pendingRequestCount += 1
      this.reportStats()
      request = this.fetcher.fetchJson<TerrainTreePage>(resolvedUrl).then((page) => {
        if (page.assetId !== descriptor.assetId || page.revision !== descriptor.revision) {
          throw new Error('地形页版本与当前资产版本不一致')
        }
        this.pages.set(resolvedUrl, page)
        return page
      }).finally(() => {
        this.pendingRequestCount = Math.max(0, this.pendingRequestCount - 1)
        this.pageLoads.delete(resolvedUrl)
        this.reportStats()
      })
      this.pageLoads.set(resolvedUrl, request)
    }
    try {
      const page = await request
      return generation === this.generation ? page : null
    } catch (error) {
      this.reportError(error)
      return null
    }
  }

  private async loadRenderNode(node: TerrainTreeNode): Promise<LoadedRenderNode | null> {
    const existing = this.renderNodes.get(node.id)
    if (existing) {
      return existing
    }
    let request = this.renderLoads.get(node.id)
    if (!request) {
      request = this.createRenderNode(node).finally(() => {
        this.renderLoads.delete(node.id)
      })
      this.renderLoads.set(node.id, request)
    }
    try {
      return await request
    } catch (error) {
      this.reportError(error)
      return null
    }
  }

  private async createRenderNode(node: TerrainTreeNode): Promise<LoadedRenderNode | null> {
    const descriptor = this.descriptorValue
    const block = node.render
    if (!descriptor || !block || !this.root) {
      return null
    }
    this.pendingRequestCount += 1
    this.reportStats()
    try {
      const url = resolveTerrainContentUrl(descriptor.baseUrl, block.geometry.url)
      const buffer = await this.fetcher.fetchBuffer(url, block.geometry)
      const decoded = decodeTerrainMesh(buffer)
      const mesh = new THREE.Mesh(decoded.geometry, this.createMaterial())
      mesh.name = `terrain:${node.id}`
      mesh.userData.terrainNodeId = node.id
      mesh.renderOrder = this.props.priority
      mesh.visible = false
      this.root.add(mesh)
      let collisionMesh: THREE.Mesh | null = null
      if (this.props.enableCollision) {
        collisionMesh = new THREE.Mesh(
          decoded.geometry.clone(),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
        )
        collisionMesh.name = `terrain-collision:${node.id}`
        collisionMesh.visible = false
        this.collisionRoot?.add(collisionMesh)
      }
      const loaded: LoadedRenderNode = {
        mesh,
        texture: null,
        textureUrl: null,
        geometryBytes: block.geometry.byteLength,
        textureBytes: 0,
        parentId: this.nodeParents.get(node.id) ?? null,
        procedural: null,
        collisionMesh,
      }
      this.renderNodes.set(node.id, loaded)
      if (node.procedural.roads || node.procedural.vegetation) {
        loaded.procedural = await this.loadCompiledProcedural(node)
        if (!node.procedural.vegetation && this.tileProceduralFactory) {
          const localScenery = this.tileProceduralFactory(mesh, node.id)
          if (localScenery) {
            if (loaded.procedural) {
              loaded.procedural.add(localScenery)
            } else {
              loaded.procedural = localScenery
            }
          }
        }
        if (loaded.procedural) {
          mesh.add(loaded.procedural)
        }
      } else if (this.tileProceduralFactory) {
        loaded.procedural = this.tileProceduralFactory(mesh, node.id)
        if (loaded.procedural) {
          mesh.add(loaded.procedural)
        }
      }
      if (this.materialMode !== 'replace' && block.baseColorTexture) {
        void this.loadTexture(node.id, block.baseColorTexture)
      }
      this.reportStats()
      return loaded
    } finally {
      this.pendingRequestCount = Math.max(0, this.pendingRequestCount - 1)
      this.reportStats()
    }
  }

  private async loadTexture(nodeId: string, ref: TerrainContentRef): Promise<void> {
    const descriptor = this.descriptorValue
    const loaded = this.renderNodes.get(nodeId)
    if (!descriptor || !loaded || loaded.texture) {
      return
    }
    const url = resolveTerrainContentUrl(descriptor.baseUrl, ref.url)
    loaded.textureUrl = url
    this.pendingRequestCount += 1
    this.reportStats()
    try {
      const buffer = await this.fetcher.fetchBuffer(url, ref)
      let loadUrl = url
      const canCreateObjectUrl = typeof URL !== 'undefined'
        && typeof URL.createObjectURL === 'function'
        && typeof Blob !== 'undefined'
        && !/\.ktx2(?:[?#]|$)/i.test(url)
      if (canCreateObjectUrl) {
        loadUrl = URL.createObjectURL(new Blob([buffer]))
      }
      let texture: THREE.Texture
      try {
        texture = await loadTextureFromSourceUrl(loadUrl)
      } finally {
        if (loadUrl !== url) {
          URL.revokeObjectURL(loadUrl)
        }
      }
      texture.name = ref.sha256
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = THREE.ClampToEdgeWrapping
      texture.wrapT = THREE.ClampToEdgeWrapping
      limitTextureImageDimension(texture, 2048)
      if (!this.renderNodes.has(nodeId) || this.materialMode === 'replace') {
        texture.dispose()
        return
      }
      loaded.texture = texture
      loaded.textureBytes = ref.byteLength
      this.applyMaterialToLoadedNode(loaded)
      this.reportStats()
    } catch (error) {
      this.reportError(error)
    } finally {
      this.pendingRequestCount = Math.max(0, this.pendingRequestCount - 1)
      this.reportStats()
    }
  }

  private async loadCompiledProcedural(node: TerrainTreeNode): Promise<THREE.Group | null> {
    const descriptor = this.descriptorValue
    if (!descriptor) {
      return null
    }
    const group = new THREE.Group()
    group.name = `compiled-procedural:${node.id}`
    const append = async (
      ref: TerrainContentRef | undefined,
      createMaterial: () => THREE.Material,
    ): Promise<void> => {
      if (!ref) return
      const url = resolveTerrainContentUrl(descriptor.baseUrl, ref.url)
      const decoded = decodeTerrainMesh(
        await this.fetcher.fetchBuffer(url, ref),
      )
      const mesh = new THREE.Mesh(decoded.geometry, createMaterial())
      mesh.name = `${group.name}:${ref.sha256.slice(0, 8)}`
      group.add(mesh)
    }
    await append(node.procedural.roads, () => new THREE.MeshLambertMaterial({
      color: 0x555b61,
      side: THREE.DoubleSide,
    }))
    await append(node.procedural.vegetation, () => new THREE.MeshLambertMaterial({ color: 0x3f6540 }))
    if (node.procedural.roadCollision) {
      const url = resolveTerrainContentUrl(descriptor.baseUrl, node.procedural.roadCollision.url)
      const decoded = decodeTerrainMesh(
        await this.fetcher.fetchBuffer(url, node.procedural.roadCollision),
      )
      this.setGeneratedCollisionSurface(
        `compiled-road:${node.id}`,
        new THREE.Mesh(decoded.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })),
      )
    }
    return group.children.length ? group : null
  }

  private createMaterial(): THREE.Material {
    return new THREE.MeshLambertMaterial({ color: 0xffffff })
  }

  private applyMaterialToLoadedNode(node: LoadedRenderNode): void {
    const previous = node.mesh.material
    const material = this.materialFactory
      ? this.materialFactory(node.mesh, this.materialMode)
      : new THREE.MeshLambertMaterial({
          color: 0xffffff,
          map: this.materialMode === 'replace' ? null : node.texture,
        })
    if ('map' in material && this.materialMode !== 'replace') {
      ;(material as THREE.MeshLambertMaterial).map = node.texture
    }
    node.mesh.material = material
    material.needsUpdate = true
    if (previous && previous !== material) {
      const materials = Array.isArray(previous) ? previous : [previous]
      for (const previousMaterial of materials) {
        previousMaterial.dispose()
      }
    }
  }

  private rebuildMaterials(): void {
    for (const node of this.renderNodes.values()) {
      this.applyMaterialToLoadedNode(node)
      if (this.materialMode !== 'replace' && node.textureUrl && !node.texture) {
        const block = this.findNodeByIdFromPages(node.mesh.userData.terrainNodeId)?.render?.baseColorTexture
        if (block) {
          void this.loadTexture(node.mesh.userData.terrainNodeId, block)
        }
      }
      if (this.materialMode === 'replace' && node.texture) {
        node.texture.dispose()
        node.texture = null
        node.textureBytes = 0
        node.textureUrl = null
      }
    }
    this.reportStats()
  }

  private findNodeByIdFromPages(id: string): TerrainTreeNode | null {
    for (const page of this.pages.values()) {
      const node = page.nodes.find((candidate) => candidate.id === id)
      if (node) {
        return node
      }
    }
    return null
  }

  private revealBestReadyNodes(): void {
    const visible = new Set<string>()
    for (const nodeId of this.desiredNodeIds) {
      let current: string | null = nodeId
      while (current) {
        if (this.renderNodes.has(current)) {
          visible.add(current)
          break
        }
        current = this.nodeParents.get(current) ?? null
      }
    }
    this.visibleNodeIds.clear()
    for (const id of visible) {
      this.visibleNodeIds.add(id)
    }
    this.hideUnusedRenderNodes()
  }

  private hideUnusedRenderNodes(): void {
    for (const [nodeId, loaded] of [...this.renderNodes]) {
      const visible = this.props.enableRender && this.visibleNodeIds.has(nodeId)
      loaded.mesh.visible = visible
      if (!visible && !this.renderLoads.has(nodeId)) {
        this.disposeRenderNode(loaded)
        this.renderNodes.delete(nodeId)
      }
    }
    this.reportStats()
  }

  async querySurface(x: number, z: number): Promise<TerrainSurfaceQueryResult | null> {
    const descriptor = this.descriptorValue
    if (!descriptor || !descriptor.bounds || !this.props.enableQueries) {
      return null
    }
    const region = this.props.activeRegion
    if (!pointInsideTerrainRegion(
      x,
      z,
      region?.bounds ?? descriptor.bounds,
      region?.excludedPolygons,
    )) {
      return null
    }
    const rootPage = await this.loadPage(descriptor.rootPageUrl, this.generation)
    if (!rootPage) {
      return null
    }
    const candidates: TerrainTreeNode[] = []
    for (const node of rootPage.nodes) {
      await this.collectQueryNodesAtPoint(node, x, z, candidates)
    }
    candidates.sort((a, b) => b.depth - a.depth)
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(x, descriptor.bounds.max[1] + 1000, z),
      new THREE.Vector3(0, -1, 0),
    )
    const generatedRaycaster = new THREE.Raycaster(
      new THREE.Vector3(x, descriptor.bounds.max[1] + 1000, z),
      new THREE.Vector3(0, -1, 0),
    )
    for (const [key, object] of this.generatedCollisionSurfaces) {
      const hit = generatedRaycaster.intersectObject(object, true)[0]
      if (hit) {
        const normal = hit.face?.normal ?? new THREE.Vector3(0, 1, 0)
        return {
          height: hit.point.y,
          normal: [normal.x, normal.y, normal.z],
          surface: 'road',
          nodeId: key,
          revision: descriptor.revision,
        }
      }
    }
    for (const node of candidates) {
      const loaded = await this.loadQueryNode(node)
      if (!loaded) {
        continue
      }
      const queryMesh = new THREE.Mesh(
        loaded.geometry,
        new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      )
      const hit = raycaster.intersectObject(queryMesh)[0]
      ;(queryMesh.material as THREE.Material).dispose()
      if (!hit) {
        continue
      }
      const normal = hit.face?.normal ?? new THREE.Vector3(0, 1, 0)
      return {
        height: hit.point.y,
        normal: [normal.x, normal.y, normal.z],
        surface: 'base',
        nodeId: node.id,
        revision: descriptor.revision,
      }
    }
    return null
  }

  async queryRegion(bounds: TerrainBounds): Promise<TerrainSurfaceQueryResult[]> {
    const stepX = Math.max(1, (bounds.max[0] - bounds.min[0]) / 8)
    const stepZ = Math.max(1, (bounds.max[2] - bounds.min[2]) / 8)
    const results: TerrainSurfaceQueryResult[] = []
    for (let x = bounds.min[0]; x <= bounds.max[0] + 0.001; x += stepX) {
      for (let z = bounds.min[2]; z <= bounds.max[2] + 0.001; z += stepZ) {
        const result = await this.querySurface(x, z)
        if (result) {
          results.push(result)
        }
      }
    }
    return results
  }

  private async collectQueryNodesAtPoint(
    node: TerrainTreeNode,
    x: number,
    z: number,
    target: TerrainTreeNode[],
  ): Promise<void> {
    if (x < node.bounds.min[0] || x > node.bounds.max[0] || z < node.bounds.min[2] || z > node.bounds.max[2]) {
      return
    }
    if (node.childPageUrl && (this.props.maxDepth === null || node.depth < this.props.maxDepth)) {
      const page = await this.loadPage(node.childPageUrl, this.generation)
      if (page) {
        for (const child of page.nodes) {
          this.nodeParents.set(child.id, node.id)
          await this.collectQueryNodesAtPoint(child, x, z, target)
        }
      }
    }
    if (node.query) {
      target.push(node)
    }
  }

  private async loadQueryNode(node: TerrainTreeNode): Promise<LoadedQueryNode | null> {
    const existing = this.queryNodes.get(node.id)
    if (existing) {
      return existing
    }
    let request = this.queryLoads.get(node.id)
    if (!request) {
      request = (async () => {
        const descriptor = this.descriptorValue
        if (!descriptor || !node.query) {
          return null
        }
        this.pendingRequestCount += 1
        try {
          const url = resolveTerrainContentUrl(descriptor.baseUrl, node.query.surface.url)
          const buffer = await this.fetcher.fetchBuffer(url, node.query.surface)
          const decoded = decodeTerrainMesh(buffer)
          const loaded = {
            geometry: decoded.geometry,
            depth: node.depth,
            nodeId: node.id,
          }
          this.queryNodes.set(node.id, loaded)
          return loaded
        } finally {
          this.pendingRequestCount = Math.max(0, this.pendingRequestCount - 1)
          this.reportStats()
        }
      })().finally(() => {
        this.queryLoads.delete(node.id)
      })
      this.queryLoads.set(node.id, request)
    }
    try {
      return await request
    } catch (error) {
      this.reportError(error)
      return null
    }
  }

  async preload(options: TerrainPreloadOptions): Promise<void> {
    const descriptor = this.descriptorValue
    if (!descriptor) {
      throw new Error('地形尚未加载完成')
    }
    const nodes: TerrainTreeNode[] = []
    const rootPage = await this.loadPage(descriptor.rootPageUrl, this.generation)
    if (!rootPage) {
      throw new Error('无法读取地形根节点')
    }
    const visit = async (node: TerrainTreeNode): Promise<void> => {
      if (options.signal?.aborted) {
        throw new DOMException('预下载已取消', 'AbortError')
      }
      if (!terrainBoundsIntersectsRegion(node.bounds, options.bounds)) {
        return
      }
      nodes.push(node)
      if (node.childPageUrl && (options.maxDepth === null || node.depth < options.maxDepth)) {
        const page = await this.loadPage(node.childPageUrl, this.generation)
        if (page) {
          for (const child of page.nodes) {
            this.nodeParents.set(child.id, node.id)
            await visit(child)
          }
        }
      }
    }
    for (const node of rootPage.nodes) {
      await visit(node)
    }
    let completed = 0
    const total = nodes.length * 2
    for (const node of nodes) {
      if (options.signal?.aborted) {
        throw new DOMException('预下载已取消', 'AbortError')
      }
      if (options.includeRender && node.render) {
        await this.loadRenderNode(node)
        const loaded = this.renderNodes.get(node.id)
        if (loaded && node.render.baseColorTexture && this.materialMode !== 'replace' && !loaded.texture) {
          await this.loadTexture(node.id, node.render.baseColorTexture)
        }
      }
      completed += 1
      options.onProgress?.(completed, total, '渲染块')
      if (options.includeQueries && node.query) {
        await this.loadQueryNode(node)
      }
      completed += 1
      options.onProgress?.(completed, total, '查询块')
    }
  }

  async clearPersistentCache(): Promise<void> {
    await this.fetcher.clear()
  }

  private reportError(error: unknown): void {
    this.lastError = error instanceof Error ? error.message : String(error)
    this.reportStats()
  }

  private reportStats(): void {
    let geometryBytes = 0
    let textureBytes = 0
    let textureCount = 0
    for (const node of this.renderNodes.values()) {
      geometryBytes += node.geometryBytes
      textureBytes += node.textureBytes
      if (node.texture) {
        textureCount += 1
      }
    }
    this.statsValue = {
      revision: this.descriptorValue?.revision ?? null,
      pageCount: this.pages.size,
      loadedRenderBlockCount: this.renderNodes.size,
      loadedQueryBlockCount: this.queryNodes.size,
      loadedTextureCount: textureCount,
      pendingRequestCount: this.pendingRequestCount,
      residentGeometryBytes: geometryBytes,
      residentTextureBytes: textureBytes,
      lastError: this.lastError,
    }
    for (const listener of this.statsListeners) {
      listener(this.statsValue)
    }
  }

  onStats(listener: (stats: Readonly<TerrainStreamingStats>) => void): () => void {
    this.statsListeners.add(listener)
    listener(this.statsValue)
    return () => this.statsListeners.delete(listener)
  }

  private disposeRenderNode(node: LoadedRenderNode): void {
    this.root?.remove(node.mesh)
    node.mesh.geometry.dispose()
    const materials = Array.isArray(node.mesh.material) ? node.mesh.material : [node.mesh.material]
    for (const material of materials) {
      material.dispose()
    }
    node.texture?.dispose()
    if (node.procedural) {
      this.disposeObject3D(node.procedural)
    }
    if (node.collisionMesh) {
      this.collisionRoot?.remove(node.collisionMesh)
      node.collisionMesh.geometry.dispose()
      const material = node.collisionMesh.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material.dispose()
    }
    this.setGeneratedCollisionSurface(`compiled-road:${String(node.mesh.userData.terrainNodeId ?? '')}`, null)
  }

  private disposeObject3D(object: THREE.Object3D): void {
    object.traverse((node) => {
      const renderable = node as THREE.Mesh
      renderable.geometry?.dispose()
      const material = renderable.material
      if (Array.isArray(material)) {
        material.forEach((item) => item.dispose())
      } else {
        material?.dispose()
      }
    })
  }

  private detachRoot(): void {
    for (const node of this.renderNodes.values()) {
      this.disposeRenderNode(node)
    }
    this.renderNodes.clear()
    if (this.root && this.host) {
      this.host.remove(this.root)
    }
    this.root = null
    this.collisionRoot = null
  }

  dispose(): void {
    this.disposed = true
    this.generation += 1
    this.detachRoot()
    for (const node of this.queryNodes.values()) {
      node.geometry.dispose()
    }
    this.queryNodes.clear()
    for (const object of this.proceduralOverlays.values()) {
      this.disposeObject3D(object)
    }
    this.proceduralOverlays.clear()
    for (const object of this.generatedCollisionSurfaces.values()) {
      this.disposeObject3D(object)
    }
    this.generatedCollisionSurfaces.clear()
    this.statsListeners.clear()
  }
}

export function createStreamedTerrainRuntime(
  options: StreamedTerrainRuntimeOptions,
): TerrainStreamingController & {
  attach(object: THREE.Object3D | null): void
  setProps(props: StreamedTerrainComponentProps): void
  update(deltaTime: number): void
} {
  return new StreamedTerrainRuntime(options)
}
