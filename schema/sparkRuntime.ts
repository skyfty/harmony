import * as THREE from 'three'
import {
  PagedSplats,
  SparkRenderer,
  SplatEdit,
  SplatEditSdf,
  SplatEditSdfType,
  SplatMesh,
  SplatFileType,
} from '@sparkjsdev/spark'
import type { SparkRendererOptions } from '@sparkjsdev/spark'
import { validateRadRangeResponse } from './radRangeResponse'
import { attachResponseBodyStream } from './responseBodyShim'

/**
 * Spark 渲染器参数（不含 `renderer` 本身），用于按终端档位收敛质量/性能。
 * @see attachSparkRenderer
 */
export type SparkRendererTuning = Omit<SparkRendererOptions, 'renderer'>

const SPARK_RENDERER_KEY = '__harmonySparkRenderer'
const progressiveRadUrls = new Map<string, number>()
let sparkRangeFetchValidationInstalled = false
let originalGlobalFetch: typeof globalThis.fetch | null = null
let validatedGlobalFetch: typeof globalThis.fetch | null = null

/**
 * 识别 wasm 初始化失败：受限运行时（如微信 iOS 的 `WXWebAssembly`）编不了某些
 * wasm 构造时会抛 `CompileError: invalid wasm file`。识别出来后，上层可以跳过
 * 注定失败的“整包下载”回退。
 */
export const SPARK_WASM_INIT_FAILED_CODE = 'SPARK_WASM_INIT_FAILED'

const SPARK_WASM_FAILURE_MESSAGE_PATTERN =
  /invalid wasm file|SparkWasmInitError|SPARK_WASM_INIT_FAILED/i

export function isSparkWasmInitFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    const message = typeof error === 'string' ? error : ''
    return SPARK_WASM_FAILURE_MESSAGE_PATTERN.test(message)
  }
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown; __harmonySparkWasmInitFailed?: unknown }
  if (candidate.__harmonySparkWasmInitFailed === true) {
    return true
  }
  if (
    candidate.code === SPARK_WASM_INIT_FAILED_CODE
    || candidate.name === 'SparkWasmInitError'
  ) {
    return true
  }
  const message = typeof candidate.message === 'string' ? candidate.message : ''
  return SPARK_WASM_FAILURE_MESSAGE_PATTERN.test(message)
}

type SparkScene = THREE.Scene & { [SPARK_RENDERER_KEY]?: SparkRenderer }
type SparkSplatOwnership = { references: number; disposeSource: () => void }
const sparkSplatOwnership = new WeakMap<object, SparkSplatOwnership>()

function createErrorWithCause(message: string, cause: unknown): Error {
  const error = new Error(message)
  ;(error as Error & { cause?: unknown }).cause = cause
  return error
}

function registerSparkSplat(splat: SplatMesh, ownership?: SparkSplatOwnership): void {
  const source = splat.paged ?? splat.packedSplats ?? splat.extSplats
  if (!source) {
    return
  }
  const state = ownership ?? sparkSplatOwnership.get(source) ?? {
    references: 0,
    disposeSource: splat.dispose.bind(splat),
  }
  sparkSplatOwnership.set(source, state)
  state.references += 1
  let disposed = false
  splat.dispose = () => {
    if (disposed) {
      return
    }
    disposed = true
    state.references = Math.max(0, state.references - 1)
    if (state.references === 0) {
      state.disposeSource()
      sparkSplatOwnership.delete(source)
    }
  }
}

export function registerSparkSplatResources(splat: SplatMesh): void {
  registerSparkSplat(splat)
}

function validateSparkRangeResponse(request: Request, response: Response): Response {
  if (!request.headers.has('Range')) {
    return response
  }
  try {
    validateRadRangeResponse(request.headers.get('Range'), response)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw createErrorWithCause(`${detail} for ${request.url}`, error)
  }
  // Spark only pages RAD files through ranges, so the missing `body` shim can
  // stay scoped to those responses instead of changing every fetch response in
  // the mini program. @see attachResponseBodyStream
  return attachResponseBodyStream(response)
}

/**
 * Spark reports every unusable range answer as
 * `Failed to fetch "<url>": <status> <statusText>`, which reads like a CDN or
 * HTTP-status problem even when the request itself succeeded. Rewrite that one
 * message so the console points at the real suspects.
 *
 * @see createPagedRadSplatFromUrl
 */
function explainPagedRadFailure(error: unknown, url: string): unknown {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (!/^Failed to fetch "/.test(message)) {
    return error
  }
  return createErrorWithCause(
    `RAD 流式加载失败：${message}；range 响应已通过 HTTP 校验（或未进入校验），`
    + `spark 拒绝它的常见原因是运行时的 Response 缺少 body（小程序 fetch polyfill 需由 `
    + `installMiniProgramPolyfillGuards 补 body 兼容层）。url=${url}`,
    error,
  )
}

function retainProgressiveRadUrl(url: string): void {
  progressiveRadUrls.set(url, (progressiveRadUrls.get(url) ?? 0) + 1)
  if (sparkRangeFetchValidationInstalled || typeof globalThis.fetch !== 'function') {
    return
  }
  originalGlobalFetch = globalThis.fetch
  const originalFetch = originalGlobalFetch.bind(globalThis)
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? new Request(input, init) : new Request(input, init)
    const shouldValidate = progressiveRadUrls.has(request.url) && request.headers.has('Range')
    const response = await originalFetch(request)
    return shouldValidate ? validateSparkRangeResponse(request, response) : response
  }
  validatedGlobalFetch = globalThis.fetch
  sparkRangeFetchValidationInstalled = true
}

function releaseProgressiveRadUrl(url: string): void {
  const references = progressiveRadUrls.get(url) ?? 0
  if (references <= 1) {
    progressiveRadUrls.delete(url)
  } else {
    progressiveRadUrls.set(url, references - 1)
  }
  if (!progressiveRadUrls.size && validatedGlobalFetch && originalGlobalFetch && globalThis.fetch === validatedGlobalFetch) {
    globalThis.fetch = originalGlobalFetch
    originalGlobalFetch = null
    validatedGlobalFetch = null
    sparkRangeFetchValidationInstalled = false
  }
}

/** Build a paged Spark RAD mesh; RAD LoD chunks are not exposed in numSplats until rendered. */
export interface PagedRadSplatOptions {
  maxGaussians?: number | null
}

function applyPagedSplatGaussianLimit(paged: PagedSplats, maxGaussians?: number | null): void {
  if (!Number.isSafeInteger(maxGaussians) || (maxGaussians ?? 0) <= 0) return
  const originalUpdate = paged.update.bind(paged)
  const limit = maxGaussians!
  paged.update = (numSplats: number, indices: Uint32Array) => {
    originalUpdate(Math.min(numSplats, limit), indices)
  }
}

export async function createPagedRadSplat(
  bytes: ArrayBuffer,
  filename: string,
  options: PagedRadSplatOptions = {},
): Promise<SplatMesh> {
  const paged = new PagedSplats({
    fileBytes: new Uint8Array(bytes),
    fileType: SplatFileType.RAD,
  })
  applyPagedSplatGaussianLimit(paged, options.maxGaussians)
  try {
    const { meta } = await paged.getRadMeta()
    if (!Number.isSafeInteger(meta.count) || meta.count <= 0 || meta.chunks.length === 0) {
      throw new Error(`RAD 文件元数据无效或没有 splat 数据 (${filename})`)
    }
    if (meta.chunks.some((chunk) => Boolean(chunk.filename))) {
      throw new Error(`RAD 文件依赖外部 chunk 文件，不能单独导入 (${filename})；请导入整套 RAD 资源`)
    }
    const splat = new SplatMesh({
      paged,
      lod: true,
      ...(typeof options.maxGaussians === 'number' ? { maxSplats: options.maxGaussians } : {}),
    })
    splat.name = filename
    splat.userData = {
      ...splat.userData,
      __harmonySparkSplat: true,
      __harmonySplatCount: meta.count,
      __harmonyLocalBounds: null,
    }
    splat.clone = (recursive = true) => cloneSparkSplat(splat, recursive)
    registerSparkSplatResources(splat)
    return splat
  } catch (error) {
    paged.dispose()
    throw error
  }
}

/**
 * Build a URL-backed RAD source after verifying that the origin honors byte
 * ranges. Spark's pager issues its own range requests after this probe.
 */
export async function createPagedRadSplatFromUrl(
  url: string,
  filename: string,
  options: PagedRadSplatOptions = {},
): Promise<SplatMesh | null> {
  if (!/^https?:\/\//i.test(url) || typeof fetch !== 'function' || typeof Request !== 'function') {
    return null
  }

  let probe: Response
  try {
    probe = await fetch(new Request(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
      cache: 'no-store',
    }))
  } catch {
    return null
  }

  const contentRange = probe.headers.get('Content-Range')
  if (probe.status !== 206 || !/^bytes\s+0-0\/\d+$/i.test(contentRange ?? '')) {
    await probe.body?.cancel().catch(() => undefined)
    return null
  }
  const probeBytes = await probe.arrayBuffer().catch(() => new ArrayBuffer(0))
  if (probeBytes.byteLength !== 1) {
    return null
  }

  retainProgressiveRadUrl(url)
  const paged = new PagedSplats({ rootUrl: url, fileType: SplatFileType.RAD })
  applyPagedSplatGaussianLimit(paged, options.maxGaussians)
  try {
    const { meta } = await paged.getRadMeta()
    if (!Number.isSafeInteger(meta.count) || meta.count <= 0 || meta.chunks.length === 0) {
      throw new Error(`RAD 文件元数据无效或没有 splat 数据 (${filename})`)
    }
    if (meta.chunks.some((chunk) => Boolean(chunk.filename))) {
      throw new Error(`RAD 文件依赖外部 chunk 文件，不能单独导入 (${filename})；请导入整套 RAD 资源`)
    }
    const splat = new SplatMesh({
      paged,
      lod: true,
      ...(typeof options.maxGaussians === 'number' ? { maxSplats: options.maxGaussians } : {}),
    })
    const originalDispose = splat.dispose.bind(splat)
    splat.dispose = () => {
      originalDispose()
      releaseProgressiveRadUrl(url)
    }
    splat.name = filename
    splat.userData = {
      ...splat.userData,
      __harmonySparkSplat: true,
      __harmonyProgressiveRad: true,
      __harmonySplatCount: meta.count,
      __harmonyLocalBounds: null,
    }
    splat.clone = (recursive = true) => cloneSparkSplat(splat, recursive)
    registerSparkSplatResources(splat)
    return splat
  } catch (error) {
    paged.dispose()
    releaseProgressiveRadUrl(url)
    if (isSparkWasmInitFailure(error)) {
      // 保留原始错误类型/标记，让上层据此跳过注定失败的“整包下载”回退。
      throw error
    }
    throw explainPagedRadFailure(error, url)
  }
}

export interface GaussianSplatRenderingSettings {
  appearance: {
    opacity: number
    tint: [number, number, number]
    brightness: number
  }
  clip: {
    enabled: boolean
    min: [number, number, number]
    max: [number, number, number]
  }
  performance: {
    quality: 'auto' | 'low' | 'medium' | 'high' | 'ultra'
    lod: number | null
  }
}

const GAUSSIAN_SPLAT_CLIP_EDIT_NAME = '__harmonyGaussianSplatClip'
const QUALITY_LOD_SCALE: Record<GaussianSplatRenderingSettings['performance']['quality'], number> = {
  auto: 1,
  low: 0.55,
  medium: 0.75,
  high: 1,
  ultra: 1.2,
}
const QUALITY_SH: Record<GaussianSplatRenderingSettings['performance']['quality'], number> = {
  auto: 3,
  low: 1,
  medium: 2,
  high: 3,
  ultra: 3,
}

/**
 * Applies per-asset rendering settings without mutating shared source data.
 * The clip volume lives in normalized node-local space, so node transforms do
 * not need to be rewritten when the box changes.
 */
export function applyGaussianSplatRenderingSettings(
  splat: SplatMesh,
  settings: GaussianSplatRenderingSettings,
): void {
  const { appearance, clip, performance } = settings
  splat.opacity = appearance.opacity
  splat.recolor.setRGB(
    appearance.tint[0] * appearance.brightness,
    appearance.tint[1] * appearance.brightness,
    appearance.tint[2] * appearance.brightness,
  )
  splat.lodScale = QUALITY_LOD_SCALE[performance.quality]
  splat.maxSh = QUALITY_SH[performance.quality]
  splat.showLodPage = performance.lod ?? 0

  const previous = splat.getObjectByName(GAUSSIAN_SPLAT_CLIP_EDIT_NAME)
  if (previous) {
    splat.remove(previous)
  }
  if (!clip.enabled) {
    return
  }
  const size = [
    Math.max(1e-6, clip.max[0] - clip.min[0]),
    Math.max(1e-6, clip.max[1] - clip.min[1]),
    Math.max(1e-6, clip.max[2] - clip.min[2]),
  ] as const
  const center = [
    (clip.min[0] + clip.max[0]) * 0.5,
    (clip.min[1] + clip.max[1]) * 0.5,
    (clip.min[2] + clip.max[2]) * 0.5,
  ] as const
  const edit = new SplatEdit({ name: GAUSSIAN_SPLAT_CLIP_EDIT_NAME, invert: true })
  const box = new SplatEditSdf({ type: SplatEditSdfType.BOX, radius: 0.5 })
  box.position.set(center[0], center[1], center[2])
  box.scale.set(size[0], size[1], size[2])
  edit.addSdf(box)
  splat.add(edit)
}

/** Attach Spark's renderer hook once to a Three.js scene. */
export function attachSparkRenderer(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  tuning?: SparkRendererTuning,
): SparkRenderer {
  const sparkScene = scene as SparkScene
  if (sparkScene[SPARK_RENDERER_KEY]) {
    return sparkScene[SPARK_RENDERER_KEY]!
  }

  const sparkRenderer = new SparkRenderer({ renderer, ...(tuning ?? {}) })
  sparkRenderer.name = 'HarmonySparkRenderer'
  sparkRenderer.userData.__harmonySparkRenderer = true
  sparkScene[SPARK_RENDERER_KEY] = sparkRenderer
  scene.add(sparkRenderer)
  return sparkRenderer
}

export function cloneSparkSplat(source: SplatMesh, recursive = true): SplatMesh {
  if (!source.packedSplats && !source.paged && !source.extSplats) {
    throw new Error('Spark splat asset has no shareable data source')
  }
  const sourceData = source.paged ?? source.packedSplats ?? source.extSplats!
  const cloned = source.paged
    ? new SplatMesh({ paged: source.paged })
    : source.packedSplats
      ? new SplatMesh({ packedSplats: source.packedSplats })
      : new SplatMesh({ extSplats: source.extSplats! })
  registerSparkSplat(cloned, sparkSplatOwnership.get(sourceData))
  cloned.name = source.name
  cloned.position.copy(source.position)
  cloned.quaternion.copy(source.quaternion)
  cloned.scale.copy(source.scale)
  cloned.visible = source.visible
  cloned.userData = { ...source.userData }
  if (recursive) {
    for (const child of source.children) {
      cloned.add(child.clone(true))
    }
  }
  cloned.clone = (nextRecursive = true) => cloneSparkSplat(cloned, nextRecursive)
  return cloned
}

/** Dispose Spark-owned GPU resources before the owning Three renderer is destroyed. */
export function disposeSparkScene(scene: THREE.Scene | null | undefined): void {
  if (!scene) {
    return
  }
  const sparkScene = scene as SparkScene
  const sparkRenderer = sparkScene[SPARK_RENDERER_KEY]
  if (sparkRenderer) {
    scene.remove(sparkRenderer)
    sparkRenderer.dispose()
    delete sparkScene[SPARK_RENDERER_KEY]
  }
  scene.traverse((object) => {
    disposeSparkObject(object)
  })
}

export function getSparkSplatBounds(object: THREE.Object3D): THREE.Box3 | null {
  const splat = object as SplatMesh
  if (!(splat instanceof SplatMesh) || !splat.isInitialized) {
    return null
  }
  try {
    const bounds = splat.getBoundingBox(false)
    return bounds.isEmpty() ? null : bounds
  } catch {
    return null
  }
}

export function disposeSparkObject(object: THREE.Object3D): void {
  const splat = object as SplatMesh
  if (!(splat instanceof SplatMesh)) {
    return
  }
  if (splat.userData?.__harmonySparkDisposed !== true) {
    splat.userData.__harmonySparkDisposed = true
    splat.dispose()
  }
}
