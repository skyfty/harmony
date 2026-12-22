import type {
  OptimizedSceneManifest,
  OptimizedSceneRegion,
} from './sceneOptimizer'

export type OptimizedRegionPrepare = (region: OptimizedSceneRegion) => void | Promise<void>

export type OptimizedSceneRuntimeOptions = {
  manifest: OptimizedSceneManifest
  prepareRegion: OptimizedRegionPrepare
  releaseRegion?: (regionId: string) => void
  prefetchHorizonMs?: number
  retentionMs?: number
}

export type OptimizedSceneRuntimeDiagnostics = {
  controlGranted: boolean
  initialPreparedRegionCount: number
  residentRegionIds: string[]
  preparingRegionIds: string[]
  missedPrefetchCount: number
  prefetchRegionStarts: number
  regionPrepareStarts: number
  regionPrepareCompletions: number
  regionPrepareFailures: number
  regionReleases: number
  cameraRotationEvents: number
  cameraRotationTriggeredRegionLoads: number
  maxResidentRegions: number
}

type LocationState = {
  x: number
  y: number
  z: number
  speedMetersPerSecond: number
  headingX: number
  headingZ: number
}

function finite(value: unknown, fallback = 0): number {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function regionIdAt(position: Pick<LocationState, 'x' | 'z'>, cellSize: number): string {
  return `r_${Math.floor(position.x / cellSize)}_${Math.floor(position.z / cellSize)}`
}

/**
 * Owns residency rather than rendering. Rotation never changes the required
 * region set; position and velocity do. Callers can therefore prove that
 * camera-only interaction cannot start resource work.
 */
export class OptimizedSceneRuntime {
  readonly manifest: OptimizedSceneManifest

  private readonly regions = new Map<string, OptimizedSceneRegion>()
  private readonly prepareRegion: OptimizedRegionPrepare
  private readonly releaseRegion: (regionId: string) => void
  private readonly prefetchHorizonMs: number
  private readonly retentionMs: number
  private readonly resident = new Set<string>()
  private readonly preparing = new Map<string, Promise<void>>()
  private readonly lastRequiredAt = new Map<string, number>()
  private controlGranted = false
  private initialPreparedRegionCount = 0
  private missedPrefetchCount = 0
  private prefetchRegionStarts = 0
  private regionPrepareStarts = 0
  private regionPrepareCompletions = 0
  private regionPrepareFailures = 0
  private regionReleases = 0
  private cameraRotationEvents = 0
  private cameraRotationTriggeredRegionLoads = 0
  private maxResidentRegions = 0
  private lastLocation: LocationState = {
    x: 0,
    y: 0,
    z: 0,
    speedMetersPerSecond: 0,
    headingX: 0,
    headingZ: 1,
  }

  constructor(options: OptimizedSceneRuntimeOptions) {
    this.manifest = options.manifest
    this.prepareRegion = options.prepareRegion
    this.releaseRegion = options.releaseRegion ?? (() => {})
    this.prefetchHorizonMs = Math.max(0, options.prefetchHorizonMs ?? 8000)
    this.retentionMs = Math.max(0, options.retentionMs ?? 15000)
    for (const region of options.manifest.regions) {
      this.regions.set(region.id, region)
    }
  }

  async prepareInitial(
    position: { x: number; y?: number; z: number },
    nowMs = 0,
  ): Promise<void> {
    const currentId = regionIdAt(position, this.manifest.cellSizeMeters)
    const current = this.regions.get(currentId)
    if (!current) {
      throw new Error(`No optimized region contains initial position ${position.x}, ${position.z}`)
    }
    this.lastLocation = {
      ...this.lastLocation,
      x: finite(position.x),
      y: finite(position.y),
      z: finite(position.z),
    }
    this.markRequired(currentId, nowMs)
    for (const neighborId of current.neighborIds) {
      this.markRequired(neighborId, nowMs)
    }
    const required = Array.from(this.lastRequiredAt.keys())
    await Promise.all(required.map((regionId) => this.ensureRegion(regionId)))
    this.initialPreparedRegionCount = required.filter((regionId) => this.resident.has(regionId)).length
    this.controlGranted = true
  }

  /**
   * A camera rotation changes no residency input. Keeping this explicit makes
   * the invariant measurable in diagnostics and tests.
   */
  notifyCameraRotated(): void {
    this.cameraRotationEvents += 1
  }

  async updateLocation(
    location: LocationState,
    nowMs: number,
  ): Promise<string[]> {
    const normalized: LocationState = {
      x: finite(location.x),
      y: finite(location.y),
      z: finite(location.z),
      speedMetersPerSecond: Math.max(0, finite(location.speedMetersPerSecond)),
      headingX: finite(location.headingX),
      headingZ: finite(location.headingZ, 1),
    }
    const headingLength = Math.hypot(normalized.headingX, normalized.headingZ)
    if (headingLength > 1e-6) {
      normalized.headingX /= headingLength
      normalized.headingZ /= headingLength
    } else {
      normalized.headingX = 0
      normalized.headingZ = 1
    }
    this.lastLocation = normalized

    const required = new Set<string>()
    const mandatory = new Set<string>()
    const currentId = regionIdAt(normalized, this.manifest.cellSizeMeters)
    const current = this.regions.get(currentId)
    if (!current) {
      throw new Error(`No optimized region contains position ${normalized.x}, ${normalized.z}`)
    }
    required.add(currentId)
    mandatory.add(currentId)
    current.neighborIds.forEach((id) => {
      required.add(id)
      mandatory.add(id)
    })

    // Look ahead along actual movement. This is based on position/velocity only;
    // turning the camera in place cannot trigger it.
    const lookaheadDistance = normalized.speedMetersPerSecond * (this.prefetchHorizonMs / 1000)
    if (lookaheadDistance > 0) {
      const predicted = {
        x: normalized.x + normalized.headingX * lookaheadDistance,
        z: normalized.z + normalized.headingZ * lookaheadDistance,
      }
      const predictedId = regionIdAt(predicted, this.manifest.cellSizeMeters)
      const predictedRegion = this.regions.get(predictedId)
      if (predictedRegion) {
        required.add(predictedId)
        predictedRegion.neighborIds.forEach((id) => required.add(id))
      }
      // Also cover intermediate cells crossed before the look-ahead endpoint.
      const sampleCount = Math.max(1, Math.ceil(lookaheadDistance / Math.max(1, this.manifest.cellSizeMeters)))
      for (let index = 1; index < sampleCount; index += 1) {
        const distance = lookaheadDistance * (index / sampleCount)
        required.add(regionIdAt({
          x: normalized.x + normalized.headingX * distance,
          z: normalized.z + normalized.headingZ * distance,
        }, this.manifest.cellSizeMeters))
      }
    }

    const mandatoryStarts = new Set<string>()
    const prefetchStarts = new Set<string>()
    for (const regionId of required) {
      if (!this.regions.has(regionId)) {
        continue
      }
      this.markRequired(regionId, nowMs)
      if (!this.resident.has(regionId) && !this.preparing.has(regionId)) {
        if (mandatory.has(regionId)) {
          if (this.controlGranted) {
            this.missedPrefetchCount += 1
          }
          mandatoryStarts.add(regionId)
        } else {
          this.prefetchRegionStarts += 1
          prefetchStarts.add(regionId)
        }
        if (this.controlGranted && !mandatory.has(regionId)) {
          // Predictive work is allowed to outlive this position update.
          void this.ensureRegion(regionId).catch(() => {})
          continue
        }
        mandatoryStarts.add(regionId)
      }
    }
    await Promise.all(Array.from(mandatoryStarts).map((regionId) => this.ensureRegion(regionId)))
    this.releaseExpired(nowMs, required)
    return Array.from(new Set([...mandatoryStarts, ...prefetchStarts]))
  }

  private markRequired(regionId: string, nowMs: number): void {
    if (this.regions.has(regionId)) {
      this.lastRequiredAt.set(regionId, nowMs)
    }
  }

  private ensureRegion(regionId: string): Promise<void> {
    if (this.resident.has(regionId)) {
      return Promise.resolve()
    }
    const existing = this.preparing.get(regionId)
    if (existing) {
      return existing
    }
    const region = this.regions.get(regionId)
    if (!region) {
      return Promise.resolve()
    }
    this.regionPrepareStarts += 1
    const pending = Promise.resolve()
      .then(() => this.prepareRegion(region))
      .then(() => {
        this.preparing.delete(regionId)
        this.resident.add(regionId)
        this.regionPrepareCompletions += 1
        this.maxResidentRegions = Math.max(this.maxResidentRegions, this.resident.size)
      })
      .catch((error) => {
        this.preparing.delete(regionId)
        this.regionPrepareFailures += 1
        throw error
      })
    this.preparing.set(regionId, pending)
    return pending
  }

  private releaseExpired(nowMs: number, required: ReadonlySet<string>): void {
    for (const regionId of Array.from(this.resident)) {
      if (required.has(regionId)) {
        continue
      }
      const lastRequiredAt = this.lastRequiredAt.get(regionId) ?? nowMs
      if (nowMs - lastRequiredAt < this.retentionMs) {
        continue
      }
      this.resident.delete(regionId)
      this.lastRequiredAt.delete(regionId)
      this.releaseRegion(regionId)
      this.regionReleases += 1
    }
  }

  get currentLocation(): Readonly<LocationState> {
    return this.lastLocation
  }

  diagnostics(): OptimizedSceneRuntimeDiagnostics {
    return {
      controlGranted: this.controlGranted,
      initialPreparedRegionCount: this.initialPreparedRegionCount,
      residentRegionIds: Array.from(this.resident).sort(),
      preparingRegionIds: Array.from(this.preparing.keys()).sort(),
      missedPrefetchCount: this.missedPrefetchCount,
      prefetchRegionStarts: this.prefetchRegionStarts,
      regionPrepareStarts: this.regionPrepareStarts,
      regionPrepareCompletions: this.regionPrepareCompletions,
      regionPrepareFailures: this.regionPrepareFailures,
      regionReleases: this.regionReleases,
      cameraRotationEvents: this.cameraRotationEvents,
      cameraRotationTriggeredRegionLoads: this.cameraRotationTriggeredRegionLoads,
      maxResidentRegions: this.maxResidentRegions,
    }
  }
}
