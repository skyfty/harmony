import * as THREE from 'three'

import {
  createViewerShadowCasterPolicy,
  createViewerShadowUpdateTracker,
  type ViewerRenderOptimizationBudget,
  type ViewerShadowCasterPolicy,
  type ViewerShadowCasterSample,
  type ViewerShadowUpdateSignature,
} from './viewerRenderOptimization.ts'

interface ShadowCasterEntry {
  mesh: THREE.Mesh
  authoredCastShadow: boolean
  optimizerDisabled: boolean
  dynamic: boolean
}

export interface ViewerShadowRuntimeStats {
  trackedCasterCount: number
  disabledCasterCount: number
  dynamicCasterCount: number
  frozenUpdate: boolean
  forcedUpdateCount: number
  shadowMapResizeCount: number
  lastChangedCasterCount: number
}

export interface ViewerShadowRuntimeOptions {
  refreshIntervalMs?: number
}

function isVisibleInTree(object: THREE.Object3D, root: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object
  while (current) {
    if (!current.visible) {
      return false
    }
    if (current === root) {
      return true
    }
    current = current.parent
  }
  return false
}

function isExcludedFromShadowOptimization(mesh: THREE.Object3D): boolean {
  const optimization = (mesh.userData as {
    renderOptimization?: {
      exclude?: boolean
      excludeShadow?: boolean
      shadowCaster?: 'always'
    }
  }).renderOptimization
  return optimization?.exclude === true
    || optimization?.excludeShadow === true
    || optimization?.shadowCaster === 'always'
}

function isDynamicCaster(mesh: THREE.Mesh): boolean {
  const candidate = mesh as THREE.Mesh & {
    isSkinnedMesh?: boolean
    morphTargetInfluences?: unknown[]
  }
  return candidate.isSkinnedMesh === true
    || Boolean(candidate.morphTargetInfluences?.length)
}

function resolveCasterSample(
  mesh: THREE.Mesh,
  camera: THREE.Camera,
): ViewerShadowCasterSample {
  const dynamic = isDynamicCaster(mesh)
  const excluded = isExcludedFromShadowOptimization(mesh)
  let sphere: THREE.Sphere | null = null
  const instanced = mesh as THREE.InstancedMesh
  if (instanced.isInstancedMesh === true) {
    if (!instanced.boundingSphere) {
      instanced.computeBoundingSphere()
    }
    if (instanced.boundingSphere) {
      sphere = instanced.boundingSphere.clone()
    }
  }
  if (!sphere) {
    if (!mesh.geometry.boundingSphere) {
      mesh.geometry.computeBoundingSphere()
    }
    if (mesh.geometry.boundingSphere) {
      sphere = mesh.geometry.boundingSphere.clone()
    }
  }
  if (!sphere) {
    // Without trustworthy bounds, keeping the authored shadow is the safe
    // choice and does not affect ordinary meshes with valid geometry.
    return {
      projectedAreaFraction: Number.POSITIVE_INFINITY,
      distance: 0,
      dynamic,
      excluded: true,
    }
  }

  const worldScale = new THREE.Vector3().setFromMatrixScale(mesh.matrixWorld)
  const scale = Math.max(Math.abs(worldScale.x), Math.abs(worldScale.y), Math.abs(worldScale.z))
  sphere.center.applyMatrix4(mesh.matrixWorld)
  sphere.radius *= Number.isFinite(scale) && scale > 0 ? scale : 1
  const distance = Math.max(0, camera.position.distanceTo(sphere.center))

  let projectedAreaFraction = 0
  const perspective = camera as THREE.PerspectiveCamera
  if (perspective.isPerspectiveCamera === true) {
    const halfFovTangent = Math.tan(THREE.MathUtils.degToRad(perspective.fov) * 0.5)
    const effectiveDistance = Math.max(0.001, distance)
    const radiusOverHalfHeight = sphere.radius / (effectiveDistance * halfFovTangent)
    const aspect = Number.isFinite(perspective.aspect) && perspective.aspect > 0
      ? perspective.aspect
      : 1
    projectedAreaFraction = (Math.PI * radiusOverHalfHeight * radiusOverHalfHeight) / (4 * aspect)
  } else {
    const orthographic = camera as THREE.OrthographicCamera
    const width = Math.abs(orthographic.right - orthographic.left)
    const height = Math.abs(orthographic.top - orthographic.bottom)
    if (width > 0 && height > 0) {
      projectedAreaFraction = Math.PI * sphere.radius * sphere.radius / (width * height)
    }
  }
  return {
    projectedAreaFraction,
    distance,
    dynamic,
    excluded,
  }
}

function nextPowerOfTwo(value: number): number {
  return 2 ** Math.max(0, Math.ceil(Math.log2(Math.max(1, value))))
}

/**
 * Owns the per-frame shadow update budget for one mounted scene graph.
 * Camera-only changes are intentionally absent from the dirtiness signature.
 */
export class ViewerShadowRuntime {
  private readonly root: THREE.Object3D
  private readonly renderer: THREE.WebGLRenderer
  private readonly refreshIntervalMs: number
  private readonly entries = new Map<string, ShadowCasterEntry>()
  private readonly tracker = createViewerShadowUpdateTracker()
  private readonly originalMapSizes = new Map<THREE.LightShadow, THREE.Vector2>()
  private policy: ViewerShadowCasterPolicy
  private policyKey = ''
  private lastRefreshAtMs = Number.NEGATIVE_INFINITY
  private forcedUpdateCount = 0
  private shadowMapResizeCount = 0
  private lastChangedCasterCount = 0
  private frozenUpdate = false
  private readonly originalAutoUpdate: boolean
  private disposed = false

  constructor(
    root: THREE.Object3D,
    renderer: THREE.WebGLRenderer,
    options: ViewerShadowRuntimeOptions = {},
  ) {
    this.root = root
    this.renderer = renderer
    this.originalAutoUpdate = renderer.shadowMap.autoUpdate
    this.refreshIntervalMs = Math.max(100, options.refreshIntervalMs ?? 250)
    this.policy = createViewerShadowCasterPolicy({
      enabled: false,
      minimumDistance: Number.POSITIVE_INFINITY,
      cullAreaFraction: 0,
      restoreAreaFraction: 0,
    })
  }

  private restoreEntry(entry: ShadowCasterEntry): void {
    if (entry.optimizerDisabled) {
      entry.mesh.castShadow = entry.authoredCastShadow
      entry.optimizerDisabled = false
    }
  }

  private refresh(nowMs: number): void {
    if (nowMs - this.lastRefreshAtMs < this.refreshIntervalMs) {
      return
    }
    this.lastRefreshAtMs = nowMs
    this.root.updateWorldMatrix(true, true)
    const seen = new Set<string>()
    this.root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.isMesh !== true) {
        return
      }
      const existing = this.entries.get(mesh.uuid)
      if (existing) {
        seen.add(mesh.uuid)
        if (!isVisibleInTree(mesh, this.root)) {
          this.restoreEntry(existing)
          this.entries.delete(mesh.uuid)
          return
        }
        // While disabled the optimizer wrote false. A true value therefore
        // means application code re-enabled casting and regains ownership.
        if (existing.optimizerDisabled && mesh.castShadow) {
          existing.authoredCastShadow = true
          existing.optimizerDisabled = false
        } else if (!existing.optimizerDisabled && !mesh.castShadow) {
          this.entries.delete(mesh.uuid)
          return
        }
        existing.dynamic = isDynamicCaster(mesh)
        return
      }
      if (!mesh.castShadow || !isVisibleInTree(mesh, this.root)) {
        return
      }
      this.entries.set(mesh.uuid, {
        mesh,
        authoredCastShadow: true,
        optimizerDisabled: false,
        dynamic: isDynamicCaster(mesh),
      })
      seen.add(mesh.uuid)
    })
    for (const [uuid, entry] of Array.from(this.entries)) {
      if (!seen.has(uuid)) {
        this.restoreEntry(entry)
        this.entries.delete(uuid)
      }
    }
  }

  private syncShadowMapResolution(scale: number): void {
    const normalizedScale = THREE.MathUtils.clamp(scale, 0.25, 1)
    this.root.traverse((object) => {
      const light = object as THREE.Light & {
        shadow?: THREE.LightShadow
      }
      if (light.isLight !== true || light.castShadow !== true || !light.shadow?.mapSize) {
        return
      }
      const shadow = light.shadow
      const cachedOriginal = this.originalMapSizes.get(shadow)
      if (!cachedOriginal) {
        this.originalMapSizes.set(shadow, shadow.mapSize.clone())
      }
      const original = this.originalMapSizes.get(shadow)
      if (!original) {
        return
      }
      const nextWidth = Math.max(256, nextPowerOfTwo(original.x * normalizedScale))
      const nextHeight = Math.max(256, nextPowerOfTwo(original.y * normalizedScale))
      if (shadow.mapSize.x === nextWidth && shadow.mapSize.y === nextHeight) {
        return
      }
      shadow.mapSize.set(nextWidth, nextHeight)
      shadow.map?.dispose()
      shadow.map = null
      this.shadowMapResizeCount += 1
      this.tracker.invalidate()
    })
  }

  private signatures(): {
    signatures: ViewerShadowUpdateSignature[]
    dynamic: boolean
  } {
    const signatures: ViewerShadowUpdateSignature[] = []
    let dynamic = false
    this.entries.forEach((entry) => {
      const mesh = entry.mesh
      if (!mesh.castShadow || !isVisibleInTree(mesh, this.root)) {
        return
      }
      dynamic ||= entry.dynamic
      mesh.updateWorldMatrix(true, false)
      const instanced = mesh as THREE.InstancedMesh
      signatures.push({
        key: mesh.uuid,
        matrix: mesh.matrixWorld.elements,
        instanceVersion: instanced.isInstancedMesh === true
          ? (instanced.instanceMatrix as THREE.BufferAttribute).version
          : 0,
        positionVersion: (mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined)?.version ?? 0,
        materialVersion: Array.isArray(mesh.material)
          ? mesh.material.reduce((total, material) => total + material.version, 0)
          : mesh.material.version,
        castShadow: mesh.castShadow,
        visible: mesh.visible,
      })
    })
    // A moving shadow-casting light changes every shadow map even when the
    // casters themselves are static, so light transforms belong to the dirty
    // signature without being counted as ordinary shadow-casting meshes.
    this.root.traverse((object) => {
      const light = object as THREE.Light
      if (light.isLight !== true || light.castShadow !== true || !isVisibleInTree(light, this.root)) {
        return
      }
      light.updateWorldMatrix(true, false)
      signatures.push({
        key: `light:${light.uuid}`,
        matrix: light.matrixWorld.elements,
        instanceVersion: 0,
        positionVersion: 0,
        materialVersion: 0,
        castShadow: light.castShadow,
        visible: light.visible,
      })
    })
    return { signatures, dynamic }
  }

  update(
    camera: THREE.Camera,
    budget: ViewerRenderOptimizationBudget,
    nowMs: number,
    shadowsEnabled: boolean,
  ): void {
    if (this.disposed) {
      return
    }
    this.refresh(nowMs)
    const policyKey = JSON.stringify(budget.shadowCasters)
    if (policyKey !== this.policyKey) {
      this.entries.forEach((entry) => this.restoreEntry(entry))
      this.policy.clear()
      this.policy = createViewerShadowCasterPolicy(budget.shadowCasters)
      this.policyKey = policyKey
      this.tracker.invalidate()
    }
    this.syncShadowMapResolution(budget.shadowMapScale)

    if (!shadowsEnabled) {
      // The Viewer's existing adaptive budget owns shadowMap.enabled.
      this.entries.forEach((entry) => this.restoreEntry(entry))
      this.renderer.shadowMap.autoUpdate = this.originalAutoUpdate
      this.renderer.shadowMap.needsUpdate = true
      this.tracker.invalidate()
      this.frozenUpdate = false
      return
    }

    if (budget.shadowCasters.enabled) {
      this.entries.forEach((entry) => {
        const mesh = entry.mesh
        if (!isVisibleInTree(mesh, this.root)) {
          this.restoreEntry(entry)
          return
        }
        const enabled = this.policy.evaluate(mesh.uuid, resolveCasterSample(mesh, camera))
        const nextCastShadow = enabled ? entry.authoredCastShadow : false
        if (mesh.castShadow !== nextCastShadow) {
          mesh.castShadow = nextCastShadow
          this.tracker.invalidate()
        }
        entry.optimizerDisabled = !enabled
      })
    } else {
      this.entries.forEach((entry) => this.restoreEntry(entry))
    }

    const { signatures, dynamic } = this.signatures()
    const plan = this.tracker.plan(signatures, dynamic)
    if (!this.originalAutoUpdate) {
      this.frozenUpdate = true
      this.lastChangedCasterCount = plan.changedCasterCount
      return
    }
    this.renderer.shadowMap.autoUpdate = plan.autoUpdate
    if (plan.needsUpdate) {
      this.renderer.shadowMap.needsUpdate = true
      this.forcedUpdateCount += 1
    }
    this.frozenUpdate = !plan.autoUpdate
    this.lastChangedCasterCount = plan.changedCasterCount
  }

  stats(): ViewerShadowRuntimeStats {
    let disabledCasterCount = 0
    let dynamicCasterCount = 0
    this.entries.forEach((entry) => {
      if (entry.optimizerDisabled) {
        disabledCasterCount += 1
      }
      if (entry.dynamic) {
        dynamicCasterCount += 1
      }
    })
    return {
      trackedCasterCount: this.entries.size,
      disabledCasterCount,
      dynamicCasterCount,
      frozenUpdate: this.frozenUpdate,
      forcedUpdateCount: this.forcedUpdateCount,
      shadowMapResizeCount: this.shadowMapResizeCount,
      lastChangedCasterCount: this.lastChangedCasterCount,
    }
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.entries.forEach((entry) => this.restoreEntry(entry))
    this.entries.clear()
    this.originalMapSizes.forEach((original, shadow) => {
      shadow.mapSize.copy(original)
    })
    this.originalMapSizes.clear()
    this.policy.clear()
    this.tracker.reset()
    this.renderer.shadowMap.autoUpdate = this.originalAutoUpdate
    this.renderer.shadowMap.needsUpdate = true
    this.disposed = true
  }
}
