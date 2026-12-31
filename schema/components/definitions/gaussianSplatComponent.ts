import * as THREE from 'three'
import type { Group, Matrix4, Object3D, Vector3 } from 'three'
import {
  clampGaussianSplatRenderDefaults,
  resolveGaussianSplatSettings,
  type GaussianSplatAssetConfig,
  type GaussianSplatAxis,
  type GaussianSplatRuntimeOverrides,
} from '../../gaussianSplatConfig'
import { resolveGaussianSplatAsset } from '../../gaussianSplatRuntime'
import {
  applyGaussianSplatRenderingSettings,
  createPagedRadSplatFromUrl,
  disposeSparkObject,
} from '../../sparkRuntimeFacade'
import type { SceneNode, SceneNodeComponentState } from '../../core'
import { Component, type ComponentRuntimeContext } from '../Component'
import { componentManager, type ComponentDefinition } from '../componentManager'

export const GAUSSIAN_SPLAT_COMPONENT_TYPE = 'gaussianSplat'

export interface GaussianSplatComponentProps {
  configAssetId: string
  overrides: GaussianSplatRuntimeOverrides
}

function cleanAppearance(value: GaussianSplatRuntimeOverrides['appearance']): GaussianSplatRuntimeOverrides['appearance'] {
  if (!value) return undefined
  const result: NonNullable<GaussianSplatRuntimeOverrides['appearance']> = {}
  if (Number.isFinite(value.opacity)) result.opacity = value.opacity
  if (Array.isArray(value.tint) && value.tint.length === 3) result.tint = [...value.tint] as [number, number, number]
  if (Number.isFinite(value.brightness)) result.brightness = value.brightness
  return Object.keys(result).length ? result : undefined
}

function cleanClip(value: GaussianSplatRuntimeOverrides['clip']): GaussianSplatRuntimeOverrides['clip'] {
  if (!value) return undefined
  const result: NonNullable<GaussianSplatRuntimeOverrides['clip']> = {}
  if (typeof value.enabled === 'boolean') result.enabled = value.enabled
  if (Array.isArray(value.min) && value.min.length === 3) result.min = [...value.min] as [number, number, number]
  if (Array.isArray(value.max) && value.max.length === 3) result.max = [...value.max] as [number, number, number]
  return Object.keys(result).length ? result : undefined
}

function cleanPerformance(
  value: GaussianSplatRuntimeOverrides['performance'],
): GaussianSplatRuntimeOverrides['performance'] {
  if (!value) return undefined
  const result: NonNullable<GaussianSplatRuntimeOverrides['performance']> = {}
  if (typeof value.quality === 'string') result.quality = value.quality
  if (value.lod === null || Number.isInteger(value.lod)) result.lod = value.lod
  if (value.maxGaussians === null || Number.isInteger(value.maxGaussians)) {
    result.maxGaussians = value.maxGaussians
  }
  return Object.keys(result).length ? result : undefined
}

export function clampGaussianSplatComponentProps(
  value: Partial<GaussianSplatComponentProps> | null | undefined,
): GaussianSplatComponentProps {
  const raw = value && typeof value === 'object' ? value : {}
  const rawOverrides = raw.overrides && typeof raw.overrides === 'object' ? raw.overrides : {}
  const overrides: GaussianSplatRuntimeOverrides = {}
  const appearance = cleanAppearance(rawOverrides.appearance)
  const clip = cleanClip(rawOverrides.clip)
  const performance = cleanPerformance(rawOverrides.performance)
  if (appearance) overrides.appearance = appearance
  if (clip) overrides.clip = clip
  if (performance) overrides.performance = performance
  return {
    configAssetId: typeof raw.configAssetId === 'string' ? raw.configAssetId.trim() : '',
    overrides,
  }
}

export function cloneGaussianSplatComponentProps(
  props: GaussianSplatComponentProps,
): GaussianSplatComponentProps {
  return clampGaussianSplatComponentProps(JSON.parse(JSON.stringify(props)))
}

function axisVector(axis: GaussianSplatAxis): Vector3 {
  const sign = axis.startsWith('-') ? -1 : 1
  switch (axis[1]) {
    case 'X': return new THREE.Vector3(sign, 0, 0)
    case 'Y': return new THREE.Vector3(0, sign, 0)
    default: return new THREE.Vector3(0, 0, sign)
  }
}

export function createGaussianSplatNormalizationMatrix(
  config: Pick<GaussianSplatAssetConfig, 'normalization'>,
): Matrix4 {
  const up = axisVector(config.normalization.sourceUp)
  const forward = axisVector(config.normalization.sourceForward)
  const right = new THREE.Vector3().crossVectors(up, forward).normalize()
  const rotation = new THREE.Matrix4().makeBasis(right, up, forward)
  // makeBasis maps the canonical axes into source space; its transpose maps
  // source data back into Harmony's +Y up / +Z forward convention.
  rotation.transpose()
  const scale = new THREE.Matrix4().makeScale(
    config.normalization.unitScale,
    config.normalization.unitScale,
    config.normalization.unitScale,
  )
  const matrix = rotation.multiply(scale)
  const origin = config.normalization.originOffset
  matrix.setPosition(origin[0], origin[1], origin[2])
  return matrix
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return typeof error === 'string' ? error : '高斯泼溅加载失败'
}

type GaussianSplatMesh = NonNullable<Awaited<ReturnType<typeof createPagedRadSplatFromUrl>>>

interface SharedGaussianSplatEntry {
  promise: Promise<GaussianSplatMesh>
  users: number
}

const sharedGaussianSplatMeshes = new Map<string, SharedGaussianSplatEntry>()

async function acquireSharedGaussianSplatMesh(
  contentUrl: string,
  filename: string,
  maxGaussians?: number | null,
): Promise<{ mesh: GaussianSplatMesh; release: () => void }> {
  const key = `${maxGaussians ?? 'auto'}\u0001${contentUrl}`
  let entry = sharedGaussianSplatMeshes.get(key)
  if (!entry) {
    const created: SharedGaussianSplatEntry = {
      users: 0,
      promise: createPagedRadSplatFromUrl(contentUrl, filename, { maxGaussians }).then((mesh) => {
        if (!mesh) throw new Error('当前环境不支持 .rad 分段读取')
        return mesh
      }),
    }
    sharedGaussianSplatMeshes.set(key, created)
    created.promise.catch(() => {
      if (sharedGaussianSplatMeshes.get(key) === created) sharedGaussianSplatMeshes.delete(key)
    })
    entry = created
  }
  entry.users += 1
  let mesh: GaussianSplatMesh
  try {
    mesh = await entry.promise
  } catch (error) {
    entry.users -= 1
    if (sharedGaussianSplatMeshes.get(key) === entry) sharedGaussianSplatMeshes.delete(key)
    throw error
  }
  const clone = mesh.clone(true)
  let released = false
  return {
    mesh: clone,
    release: () => {
      if (released) return
      released = true
      disposeSparkObject(clone as unknown as Object3D)
      entry!.users = Math.max(0, entry!.users - 1)
      if (entry!.users === 0 && sharedGaussianSplatMeshes.get(key) === entry) {
        sharedGaussianSplatMeshes.delete(key)
        disposeSparkObject(mesh as unknown as Object3D)
      }
    },
  }
}

class GaussianSplatComponent extends Component<GaussianSplatComponentProps> {
  private container: Group | null = null
  private normalization: Group | null = null
  private splat: Object3D | null = null
  private loadedAssetId = ''
  private loadGeneration = 0
  private loading = false
  private releaseSplatHandle: (() => void) | null = null
  private config: GaussianSplatAssetConfig | null = null
  private lastError = ''

  constructor(context: ComponentRuntimeContext<GaussianSplatComponentProps>) {
    super(context)
  }

  onRuntimeAttached(object: Object3D | null): void {
    this.detachContainer()
    if (!object) return
    this.container = new THREE.Group()
    this.container.name = 'HarmonyGaussianSplat'
    // A synchronous marker lets hosts attach Spark before the ranged load
    // finishes; the real SplatMesh replaces this placeholder later.
    this.container.userData = { __harmonySparkSplatPlaceholder: true }
    object.add(this.container)
    this.reload()
  }

  onPropsUpdated(): void {
    const props = clampGaussianSplatComponentProps(this.context.getProps())
    if (props.configAssetId !== this.loadedAssetId) {
      this.reload()
      return
    }
    if (this.config && this.splat) {
      this.applySettings(this.config)
    }
  }

  onEnabledChanged(enabled: boolean): void {
    if (this.container) this.container.visible = enabled
    if (enabled && !this.splat && !this.loading) this.reload()
  }

  onDestroy(): void {
    this.loadGeneration += 1
    this.releaseSplat()
    this.detachContainer()
  }

  private detachContainer(): void {
    if (this.container?.parent) {
      this.container.parent.remove(this.container)
    }
    this.container = null
    this.normalization = null
  }

  private releaseSplat(): void {
    if (this.splat) {
      this.splat.parent?.remove(this.splat)
      this.splat = null
    }
    this.releaseSplatHandle?.()
    this.releaseSplatHandle = null
    this.normalization = null
    this.config = null
  }

  private applySettings(config: GaussianSplatAssetConfig): void {
    if (!this.normalization || !this.splat) return
    this.normalization.matrixAutoUpdate = false
    this.normalization.matrix.copy(createGaussianSplatNormalizationMatrix(config))
    this.normalization.matrixWorldNeedsUpdate = true
    const settings = resolveGaussianSplatSettings(
      clampGaussianSplatRenderDefaults(config.defaults),
      clampGaussianSplatComponentProps(this.context.getProps()).overrides,
    )
    void applyGaussianSplatRenderingSettings(this.splat as never, settings).catch((error) => {
      this.lastError = formatErrorMessage(error)
      console.warn('[GaussianSplatComponent] Failed to apply settings', error)
    })
  }

  private reload(): void {
    const props = clampGaussianSplatComponentProps(this.context.getProps())
    const assetId = props.configAssetId
    this.loadedAssetId = assetId
    this.loadGeneration += 1
    const generation = this.loadGeneration
    this.releaseSplat()
    this.lastError = ''
    if (!assetId || !this.container || !this.context.isEnabled()) {
      this.loading = false
      return
    }
    this.loading = true
    void this.load(assetId, generation)
  }

  private async load(assetId: string, generation: number): Promise<void> {
    try {
      const resolved = await resolveGaussianSplatAsset(assetId)
      if (generation !== this.loadGeneration || !this.container) return
      this.config = resolved.config
      const props = clampGaussianSplatComponentProps(this.context.getProps())
      const settings = resolveGaussianSplatSettings(resolved.config.defaults, props.overrides)
      const acquired = await acquireSharedGaussianSplatMesh(
        resolved.manifest.contentUrl,
        resolved.config.source.filename,
        settings.performance.maxGaussians,
      )
      const splat = acquired.mesh
      if (generation !== this.loadGeneration || !this.container) {
        acquired.release()
        return
      }
      const normalization = new THREE.Group()
      normalization.name = 'HarmonyGaussianSplatNormalization'
      normalization.add(splat as unknown as Object3D)
      this.container.add(normalization)
      const containerUserData = this.container.userData as Record<string, unknown>
      containerUserData.__harmonySparkSplatPlaceholder = false
      containerUserData.__harmonyGaussianSplatConfigAssetId = assetId
      this.normalization = normalization
      this.splat = splat as unknown as Object3D
      this.releaseSplatHandle = acquired.release
      this.applySettings(resolved.config)
      this.container.visible = this.context.isEnabled()
    } catch (error) {
      if (generation !== this.loadGeneration) return
      this.lastError = formatErrorMessage(error)
      if (this.container) {
        ;(this.container.userData as Record<string, unknown>).__harmonyGaussianSplatError = this.lastError
      }
      console.warn('[GaussianSplatComponent] Failed to load asset', assetId, error)
    } finally {
      if (generation === this.loadGeneration) this.loading = false
    }
  }
}

const gaussianSplatComponentDefinition: ComponentDefinition<GaussianSplatComponentProps> = {
  type: GAUSSIAN_SPLAT_COMPONENT_TYPE,
  label: '高斯泼溅',
  description: '通过配置资产加载并渲染在线 .rad 高斯泼溅。',
  icon: 'mdi-cube-scan',
  order: 96,
  canAttach() {
    return true
  },
  createDefaultProps() {
    return { configAssetId: '', overrides: {} }
  },
  createInstance(context) {
    return new GaussianSplatComponent(context)
  },
}

componentManager.registerDefinition(gaussianSplatComponentDefinition)

export function createGaussianSplatComponentState(
  _node: SceneNode,
  overrides?: Partial<GaussianSplatComponentProps>,
  options: { id?: string; enabled?: boolean } = {},
): SceneNodeComponentState<GaussianSplatComponentProps> {
  return {
    id: options.id ?? '',
    type: GAUSSIAN_SPLAT_COMPONENT_TYPE,
    enabled: options.enabled ?? true,
    props: clampGaussianSplatComponentProps(overrides),
  }
}

export { gaussianSplatComponentDefinition }
export type { GaussianSplatRuntimeOverrides } from '../../gaussianSplatConfig'
