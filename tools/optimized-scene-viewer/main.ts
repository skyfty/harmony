import './style.css'

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'

import type { SceneJsonExportDocument, SceneNode } from '../../schema/core'
import { createFloorGroup } from '../../schema/floorMesh'
import { createGroundMesh } from '../../schema/groundMesh'
import {
  inspectOptimizedScenePackage,
  type OptimizedResourceRecord,
  type OptimizedSceneManifest,
  type OptimizedSceneRegion,
} from '../../schema/sceneOptimizer'
import {
  OptimizedResourceStore,
  type OptimizedResourceAdapter,
} from '../../schema/optimizedResourceStore'
import {
  OptimizedSceneRuntime,
  type OptimizedSceneRuntimeDiagnostics,
} from '../../schema/optimizedSceneRuntime'
import { createWallGroup } from '../../schema/wallMesh'

const fileInput = document.querySelector<HTMLInputElement>('#package-file')!
const empty = document.querySelector<HTMLElement>('#empty')!
const workspace = document.querySelector<HTMLElement>('#workspace')!
const summary = document.querySelector<HTMLDListElement>('#summary')!
const diagnosticsOutput = document.querySelector<HTMLPreElement>('#diagnostics')!
const rotateButton = document.querySelector<HTMLButtonElement>('#rotate')!
const resetButton = document.querySelector<HTMLButtonElement>('#reset')!
const sceneCanvas = document.querySelector<HTMLCanvasElement>('#scene-canvas')!
const mapCanvas = document.querySelector<HTMLCanvasElement>('#map')!
const mapContext = mapCanvas.getContext('2d')!

let manifest: OptimizedSceneManifest | null = null
let documentModel: SceneJsonExportDocument | null = null
let packageFiles: Record<string, Uint8Array> = {}
let runtime: OptimizedSceneRuntime | null = null
let resourceStore: OptimizedResourceStore | null = null
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let animating = false
let angle = 0
let lastFrameAt = 0
let frameIntervals: number[] = []
let cameraRotationEvents = 0
let animationFrame = 0
let modelAssetCount = 0
let regionPrepareMs = 0
const nodeById = new Map<string, SceneNode>()
const worldMatrices = new Map<string, THREE.Matrix4>()
const nodeRegions = new Map<string, string>()
const regionObjects = new Map<string, THREE.Group>()
const modelCache = new Map<string, Promise<THREE.Object3D>>()
const RESOURCE_CACHE_NAME = 'harmony-optimized-assets-v1'

class BrowserPersistentResourceAdapter implements OptimizedResourceAdapter {
  private readonly requestTimeoutMs = 10000

  private async openCache(): Promise<Cache | null> {
    return typeof caches === 'undefined' ? null : caches.open(RESOURCE_CACHE_NAME)
  }

  private async fetchBytes(url: string): Promise<Uint8Array> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs)
    try {
      const response = await fetch(url, {
        mode: 'cors',
        credentials: 'omit',
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
      return new Uint8Array(await response.arrayBuffer())
    } finally {
      clearTimeout(timeout)
    }
  }

  async resolveExternal(record: OptimizedResourceRecord): Promise<{ cacheHit: boolean; byteLength?: number }> {
    const url = record.resolvedUrl
    if (!url) throw new Error(`Resource ${record.logicalId} has no online URL`)
    const cache = await this.openCache()
    const cached = await cache?.match(url)
    if (cached) {
      const header = Number(cached.headers.get('content-length'))
      return {
        cacheHit: true,
        byteLength: Number.isFinite(header) && header > 0 ? header : record.byteSize,
      }
    }
    const bytes = await this.fetchBytes(url)
    if (cache) {
      const contentType = record.mimeType || 'application/octet-stream'
      await cache.put(url, new Response(bytes, {
        status: 200,
        headers: {
          'content-type': contentType,
          'content-length': String(bytes.byteLength),
          'x-harmony-resource-id': record.logicalId,
        },
      }))
    }
    return { cacheHit: false, byteLength: bytes.byteLength }
  }

  async readExternalBytes(record: OptimizedResourceRecord): Promise<Uint8Array> {
    const url = record.resolvedUrl
    if (!url) throw new Error(`Resource ${record.logicalId} has no online URL`)
    const cache = await this.openCache()
    const cached = await cache?.match(url)
    if (cached) return new Uint8Array(await cached.arrayBuffer())
    return this.fetchBytes(url)
  }
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function addSummary(label: string, value: string | number): void {
  const term = document.createElement('dt')
  term.textContent = label
  const detail = document.createElement('dd')
  detail.textContent = String(value)
  summary.append(term, detail)
}

function flattenNodes(
  nodes: readonly SceneNode[] | undefined,
  parentMatrix = new THREE.Matrix4(),
): void {
  for (const node of nodes ?? []) {
    nodeById.set(node.id, node)
    const position = node.position ?? { x: 0, y: 0, z: 0 }
    const rotation = node.rotation ?? { x: 0, y: 0, z: 0 }
    const scale = node.scale ?? { x: 1, y: 1, z: 1 }
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(position.x, position.y, position.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation.x, rotation.y, rotation.z)),
      new THREE.Vector3(scale.x, scale.y, scale.z),
    )
    const world = parentMatrix.clone().multiply(local)
    worldMatrices.set(node.id, world)
    flattenNodes(node.children, world)
  }
}

function regionCenter() {
  const regions = manifest?.regions ?? []
  const x = regions.reduce((sum, region) => sum + region.center.x, 0) / Math.max(1, regions.length)
  const z = regions.reduce((sum, region) => sum + region.center.z, 0) / Math.max(1, regions.length)
  const xs = regions.flatMap((region) => [region.bounds.min.x, region.bounds.max.x])
  const zs = regions.flatMap((region) => [region.bounds.min.z, region.bounds.max.z])
  return {
    x,
    z,
    minX: xs.length ? Math.min(...xs) : -48,
    maxX: xs.length ? Math.max(...xs) : 48,
    minZ: zs.length ? Math.min(...zs) : -48,
    maxZ: zs.length ? Math.max(...zs) : 48,
  }
}

function initialRegion(): OptimizedSceneRegion | null {
  return [...(manifest?.regions ?? [])].sort((left, right) => {
    const leftScore = left.staticDrawGroupIds.length * 4
      + left.dynamicNodeIds.length * 2
      + left.resourceIds.length
    const rightScore = right.staticDrawGroupIds.length * 4
      + right.dynamicNodeIds.length * 2
      + right.resourceIds.length
    return rightScore - leftScore
  })[0] ?? null
}

function mapPoint(x: number, z: number): [number, number] {
  const center = regionCenter()
  const width = Math.max(1, center.maxX - center.minX)
  const depth = Math.max(1, center.maxZ - center.minZ)
  const scale = Math.min((mapCanvas.width - 60) / width, (mapCanvas.height - 40) / depth)
  return [
    mapCanvas.width / 2 + (x - center.x) * scale,
    mapCanvas.height / 2 + (z - center.z) * scale,
  ]
}

function drawMap(): void {
  mapContext.clearRect(0, 0, mapCanvas.width, mapCanvas.height)
  if (!manifest) return
  const diagnostic = runtime?.diagnostics()
  const resident = new Set(diagnostic?.residentRegionIds ?? [])
  for (const region of manifest.regions) {
    const [x1, y1] = mapPoint(region.bounds.min.x, region.bounds.min.z)
    const [x2, y2] = mapPoint(region.bounds.max.x, region.bounds.max.z)
    mapContext.fillStyle = resident.has(region.id) ? '#173a36' : '#182334'
    mapContext.strokeStyle = resident.has(region.id) ? '#4ed6b8' : '#344760'
    mapContext.lineWidth = 2
    mapContext.fillRect(x1, y1, x2 - x1, y2 - y1)
    mapContext.strokeRect(x1, y1, x2 - x1, y2 - y1)
    mapContext.fillStyle = '#91a7c7'
    mapContext.font = '13px sans-serif'
    mapContext.fillText(region.id, x1 + 8, y1 + 20)
    mapContext.fillStyle = '#6fd3ff'
    mapContext.fillText(`${region.staticDrawGroupIds.length} 批次 · ${region.dynamicNodeIds.length} 动态`, x1 + 8, y1 + 38)
  }
  if (!controls) return
  const center = regionCenter()
  const [targetX, targetY] = mapPoint(controls.target.x, controls.target.z)
  const [cameraX, cameraY] = mapPoint(camera?.position.x ?? center.x, camera?.position.z ?? center.z)
  mapContext.strokeStyle = '#ffbe63'
  mapContext.lineWidth = 3
  mapContext.beginPath()
  mapContext.moveTo(cameraX, cameraY)
  mapContext.lineTo(targetX, targetY)
  mapContext.stroke()
  mapContext.fillStyle = '#ffbe63'
  mapContext.beginPath()
  mapContext.arc(cameraX, cameraY, 7, 0, Math.PI * 2)
  mapContext.fill()
}

function renderDiagnostics(diagnostic?: OptimizedSceneRuntimeDiagnostics): void {
  const recent = frameIntervals.slice(-120)
  const average = recent.length ? recent.reduce((sum, value) => sum + value, 0) / recent.length : 0
  const maximum = recent.length ? Math.max(...recent) : 0
  diagnosticsOutput.textContent = JSON.stringify({
    cameraRotationEvents,
    fps: average > 0 ? Math.round(1000 / average) : 0,
    averageFrameMs: Math.round(average * 10) / 10,
    maxFrameMs: Math.round(maximum * 10) / 10,
    loadedSceneObjects: regionObjects.size,
    cachedModelAssets: modelAssetCount,
    lastRegionPrepareMs: Math.round(regionPrepareMs),
    resources: resourceStore?.diagnostics(),
    drawCalls: renderer?.info.render.calls ?? 0,
    submittedTriangles: renderer?.info.render.triangles ?? 0,
    ...diagnostic,
  }, null, 2)
}

function worldTransform(node: SceneNode): THREE.Matrix4 {
  return (worldMatrices.get(node.id) ?? new THREE.Matrix4()).clone()
}

function fallbackNodeObject(node: SceneNode): THREE.Object3D | null {
  const materials = node.materials ?? []
  const source = materials[0]
  const transparent = materials.some((material) => material.transparent === true || (material.opacity ?? 1) < 0.999)
  const material = new THREE.MeshStandardMaterial({
    color: source?.color ?? '#9ca8b8',
    roughness: source?.roughness ?? 0.72,
    metalness: source?.metalness ?? 0.08,
    transparent,
    opacity: Math.min(1, ...materials.map((entry) => entry.opacity ?? 1)),
  })
  if (node.nodeType === 'Box') {
    return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material)
  }
  if (node.nodeType === 'Plane') {
    return new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material)
  }
  if (node.nodeType === 'WarpGate') {
    const group = new THREE.Group()
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 12, 36), new THREE.MeshBasicMaterial({ color: 0xffd76b }))
    group.add(ring)
    return group
  }
  const dynamicType = (node.dynamicMesh as { type?: string } | undefined)?.type
  try {
    if (dynamicType === 'Wall') return createWallGroup(node.dynamicMesh as never)
    if (dynamicType === 'Floor') return createFloorGroup(node.dynamicMesh as never)
    if (dynamicType === 'Ground') {
      const ground = createGroundMesh(node.dynamicMesh as never)
      ground.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh
          mesh.material = new THREE.MeshStandardMaterial({ color: '#8d938e', roughness: 0.92 })
        }
      })
      return ground
    }
  } catch (error) {
    console.warn('[OptimizedViewer] procedural node fallback', node.id, error)
  }
  return null
}

async function loadModelAsset(assetId: string): Promise<THREE.Object3D> {
  const cached = modelCache.get(assetId)
  if (cached) return cached
  const loader = new GLTFLoader()
  const pending = (async () => {
    if (!resourceStore) throw new Error('Resource store is not ready')
    const bytes = await resourceStore.readBytes(assetId)
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    return (await loader.parseAsync(data, '')).scene
  })()
  modelCache.set(assetId, pending)
  const loaded = await pending
  modelAssetCount = modelCache.size
  return loaded
}

async function createNodeObject(node: SceneNode): Promise<THREE.Object3D | null> {
  let object: THREE.Object3D | null = null
  if (typeof node.sourceAssetId === 'string' && node.sourceAssetId.trim()) {
    try {
      const template = await loadModelAsset(node.sourceAssetId)
      object = cloneSkeleton(template)
    } catch (error) {
      console.warn('[OptimizedViewer] Failed to load model', node.id, node.sourceAssetId, error)
      object = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0xd96a5f, wireframe: true }),
      )
    }
  }
  object ??= fallbackNodeObject(node)
  if (!object) return null
  object.name = node.name || node.id
  object.userData.optimizedNodeId = node.id
  object.applyMatrix4(worldTransform(node))
  object.updateMatrixWorld(true)
  return object
}

async function prepareRegion(region: OptimizedSceneRegion): Promise<void> {
  if (!scene || regionObjects.has(region.id)) return
  const startedAt = performance.now()
  await resourceStore?.ensureResources(region.resourceIds)
  renderDiagnostics(runtime?.diagnostics())
  const regionGroup = new THREE.Group()
  regionGroup.name = `optimized-region:${region.id}`
  const nodeIds = [
    ...manifest?.staticDrawGroups
      .filter((group) => group.regionId === region.id)
      .flatMap((group) => group.nodeIds) ?? [],
    ...region.dynamicNodeIds,
  ]
  for (const nodeId of nodeIds) {
    const node = nodeById.get(nodeId)
    if (!node) continue
    const object = await createNodeObject(node)
    if (object) regionGroup.add(object)
  }
  scene.add(regionGroup)
  regionObjects.set(region.id, regionGroup)
  regionPrepareMs = performance.now() - startedAt
  drawMap()
  renderDiagnostics(runtime?.diagnostics())
}

function initializeThree(startRegion: OptimizedSceneRegion): void {
  renderer = new THREE.WebGLRenderer({ canvas: sceneCanvas, antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = false
  scene = new THREE.Scene()
  scene.background = new THREE.Color('#9db7ca')
  scene.fog = new THREE.Fog('#9db7ca', 120, 420)
  camera = new THREE.PerspectiveCamera(55, 1, 0.1, 4000)
  camera.position.set(startRegion.center.x + 18, startRegion.center.y + 14, startRegion.center.z + 22)
  controls = new OrbitControls(camera, sceneCanvas)
  controls.target.set(startRegion.center.x, startRegion.center.y + 1.5, startRegion.center.z)
  controls.enableDamping = false
  controls.minDistance = 3
  controls.maxDistance = 180
  controls.maxPolarAngle = Math.PI * 0.495
  controls.addEventListener('change', () => {
    cameraRotationEvents += 1
    runtime?.notifyCameraRotated()
  })
  controls.update()
  const hemisphere = new THREE.HemisphereLight('#f2f7ff', '#4f5660', 2.1)
  scene.add(hemisphere)
  const sun = new THREE.DirectionalLight('#fff4df', 2.4)
  sun.position.set(60, 110, 40)
  scene.add(sun)
}

function resizeRenderer(): void {
  if (!renderer || !camera) return
  const width = Math.max(1, sceneCanvas.clientWidth)
  const height = Math.max(1, sceneCanvas.clientHeight)
  const size = new THREE.Vector2()
  renderer.getSize(size)
  if (size.x === width && size.y === height) return
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}

function animationTick(now: number): void {
  if (!animating) return
  if (lastFrameAt > 0) {
    frameIntervals.push(now - lastFrameAt)
    if (frameIntervals.length > 600) frameIntervals.shift()
  }
  lastFrameAt = now
  if (controls && camera) {
    angle += 0.004
    const offset = camera.position.clone().sub(controls.target)
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.004)
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }
  resizeRenderer()
  if (renderer && scene && camera) {
    renderer.render(scene, camera)
  }
  drawMap()
  renderDiagnostics(runtime?.diagnostics())
  animationFrame = requestAnimationFrame(animationTick)
}

function stopAnimation(): void {
  animating = false
  controls && (controls.autoRotate = false)
  cancelAnimationFrame(animationFrame)
  rotateButton.textContent = '开始原地旋转测试'
  lastFrameAt = 0
}

async function createRuntime(): Promise<void> {
  if (!manifest) return
  stopAnimation()
  frameIntervals = []
  cameraRotationEvents = 0
  const startRegion = initialRegion()
  if (!startRegion) throw new Error('Optimized scene package has no regions')
  initializeThree(startRegion)
  resourceStore = new OptimizedResourceStore({
    manifest,
    adapter: new BrowserPersistentResourceAdapter(),
    readEmbedded: (record) => (
      record.packagePath ? packageFiles[record.packagePath] ?? null : null
    ),
    maxConcurrentDownloads: 2,
  })
  runtime = new OptimizedSceneRuntime({
    manifest,
    prepareRegion,
    releaseRegion: (regionId) => {
      const region = regionObjects.get(regionId)
      if (region && scene) scene.remove(region)
      regionObjects.delete(regionId)
    },
  })
  await runtime.prepareInitial(startRegion.center, performance.now())
  resizeRenderer()
  if (renderer && scene && camera) renderer.render(scene, camera)
  drawMap()
  renderDiagnostics(runtime.diagnostics())
}

async function loadPackage(bytes: Uint8Array): Promise<void> {
  try {
    const inspected = inspectOptimizedScenePackage(bytes)
    stopAnimation()
    renderer?.dispose()
    renderer = null
    scene = null
    camera = null
    controls = null
    regionObjects.clear()
    modelCache.clear()
    modelAssetCount = 0
    nodeById.clear()
    worldMatrices.clear()
    nodeRegions.clear()
    manifest = inspected.manifest
    documentModel = inspected.document
    packageFiles = inspected.files
    flattenNodes(documentModel.nodes)
    for (const group of manifest.staticDrawGroups) {
      group.nodeIds.forEach((nodeId) => nodeRegions.set(nodeId, group.regionId))
    }
    for (const region of manifest.regions) {
      region.dynamicNodeIds.forEach((nodeId) => nodeRegions.set(nodeId, region.id))
    }
    empty.hidden = true
    workspace.hidden = false
    summary.replaceChildren()
    addSummary('场景', manifest.source.sceneName || manifest.source.sceneId)
    addSummary('包版本', `${manifest.format} v${manifest.version}`)
    addSummary('区域', manifest.regions.length)
    addSummary('静态绘制组', manifest.staticDrawGroups.length)
    addSummary('动态节点', manifest.dynamicNodes.length)
    addSummary('资源', `${manifest.resources.length} (${formatBytes(bytes.byteLength)} ZIP)`)
    await createRuntime()
  } catch (error) {
    empty.hidden = false
    workspace.hidden = true
    empty.innerHTML = `<strong class="error">无法打开优化场景包</strong><span>${String(error)}</span>`
    console.error('[OptimizedViewer] package load failed', error)
  }
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0]
  if (!file) return
  await loadPackage(new Uint8Array(await file.arrayBuffer()))
})

rotateButton.addEventListener('click', () => {
  if (animating) {
    stopAnimation()
    renderDiagnostics(runtime?.diagnostics())
    return
  }
  animating = true
  rotateButton.textContent = '停止旋转测试'
  lastFrameAt = 0
  animationFrame = requestAnimationFrame(animationTick)
})

resetButton.addEventListener('click', () => {
  void createRuntime()
})

const packageFromQuery = new URLSearchParams(location.search).get('package')
if (packageFromQuery) {
  void fetch(packageFromQuery)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      await loadPackage(new Uint8Array(await response.arrayBuffer()))
    })
    .catch((error) => {
      empty.hidden = false
      workspace.hidden = true
      empty.innerHTML = `<strong class="error">无法下载优化场景包</strong><span>${String(error)}</span>`
    })
}
