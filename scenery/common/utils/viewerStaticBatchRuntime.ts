import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import {
  isViewerStaticBatchEligible,
  type ViewerStaticBatchEligibility,
  type ViewerRenderOptimizationBudget,
} from './viewerRenderOptimization.ts'

const SUPPORTED_MATERIAL_TYPES = new Set([
  'MeshBasicMaterial',
  'MeshLambertMaterial',
  'MeshPhongMaterial',
  'MeshStandardMaterial',
  'MeshPhysicalMaterial',
])

const MATERIAL_SIGNATURE_IGNORED_KEYS = new Set([
  'id',
  'uuid',
  'name',
  'version',
  'userData',
  'onBeforeCompile',
  'customProgramCacheKey',
])

interface AttributeSnapshot {
  attribute: THREE.BufferAttribute
  version: number
}

interface BatchEntry {
  mesh: THREE.Mesh
  originalVisible: boolean
  material: THREE.Material
  materialVersion: number
  geometry: THREE.BufferGeometry
  geometryVersion: number
  attributes: AttributeSnapshot[]
  worldMatrix: THREE.Matrix4
  castShadow: boolean
  receiveShadow: boolean
}

interface BatchRecord {
  output: THREE.Mesh | THREE.InstancedMesh
  material: THREE.Material
  entries: BatchEntry[]
  ownsGeometry: boolean
  triangles: number
  geometryBytes: number
}

interface Candidate {
  mesh: THREE.Mesh
  material: THREE.Material
  signature: string
  groupKey: string
  triangles: number
  castShadow: boolean
  receiveShadow: boolean
}

export interface ViewerStaticBatchStats {
  activeBatchCount: number
  sourceMeshCount: number
  batchTriangles: number
  geometryBytes: number
  builtBatchCount: number
  dissolvedBatchCount: number
  pendingGroupCount: number
  skippedScanCount: number
  skipReasons: Record<string, number>
}

export interface ViewerStaticBatchOptions {
  spatialCellSize?: number
  maxObjectsPerBatch?: number
  maxTrianglesPerBatch?: number
  maxBuildsPerUpdate?: number
  rescanIntervalMs?: number
  failedMeshCooldownMs?: number
}

function isTexture(value: unknown): value is THREE.Texture {
  return Boolean((value as { isTexture?: boolean } | null)?.isTexture)
}

function encodeStableValue(value: unknown, seen: WeakSet<object>): string {
  if (value === null) {
    return 'null'
  }
  const valueType = typeof value
  if (valueType === 'number') {
    return Number.isFinite(value as number) ? String(value) : String(Number.NaN)
  }
  if (valueType === 'boolean' || valueType === 'string') {
    return JSON.stringify(value)
  }
  if (valueType === 'undefined') {
    return 'undefined'
  }
  if (valueType === 'function') {
    const callable = value as (...args: unknown[]) => unknown
    return `function:${callable.name || 'anonymous'}`
  }
  if (isTexture(value)) {
    return `texture:${value.uuid}`
  }
  if (ArrayBuffer.isView(value)) {
    return `${value.constructor.name}:[${Array.from(value as unknown as ArrayLike<number>).join(',')}]`
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => encodeStableValue(item, seen)).join(',')}]`
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]'
    }
    seen.add(value)
    const record = value as Record<string, unknown>
    if (typeof record.toArray === 'function') {
      const encoded = `array:${(record.toArray() as unknown[]).map((item) => (
        typeof item === 'number' ? String(item) : encodeStableValue(item, seen)
      )).join(',')}`
      seen.delete(value)
      return encoded
    }
    const keys = Object.keys(record).sort()
    const encoded = `{${keys.map((key) => (
      `${JSON.stringify(key)}:${encodeStableValue(record[key], seen)}`
    )).join(',')}}`
    seen.delete(value)
    return encoded
  }
  return String(value)
}

/**
 * Build a render-state key without relying on a material's identity. Authored
 * materials remain untouched; only a derived batch uses a cloned representative.
 */
export function buildViewerMaterialSignature(material: THREE.Material): string {
  const record = material as unknown as Record<string, unknown>
  return Object.keys(record)
    .filter((key) => !MATERIAL_SIGNATURE_IGNORED_KEYS.has(key))
    .sort()
    .map((key) => `${key}:${encodeStableValue(record[key], new WeakSet())}`)
    .join('|')
}

function materialHasCustomHooks(material: THREE.Material): boolean {
  const record = material as unknown as {
    onBeforeCompile?: unknown
    customProgramCacheKey?: unknown
  }
  return record.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile
    || record.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
}

function meshHasCustomHooks(mesh: THREE.Mesh): boolean {
  return mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
    || mesh.onAfterRender !== THREE.Object3D.prototype.onAfterRender
}

function ancestorsAreVisible(object: THREE.Object3D, root: THREE.Object3D): boolean {
  let current = object.parent
  while (current) {
    if (!current.visible) {
      return false
    }
    if (current === root) {
      break
    }
    current = current.parent
  }
  return true
}

function hasRenderableAncestor(object: THREE.Object3D, root: THREE.Object3D): boolean {
  let current = object.parent
  while (current && current !== root) {
    if ((current as { isMesh?: boolean }).isMesh === true) {
      return true
    }
    current = current.parent
  }
  return false
}

function geometryLayoutKey(geometry: THREE.BufferGeometry): string | null {
  const attributes = geometry.attributes
  const keys = Object.keys(attributes).sort()
  if (!keys.includes('position')) {
    return null
  }
  const encoded: string[] = []
  for (const key of keys) {
    const attribute = attributes[key]
    if (!attribute || !(attribute as THREE.BufferAttribute).isBufferAttribute) {
      return null
    }
    const bufferAttribute = attribute as THREE.BufferAttribute
    encoded.push(
      `${key}:${bufferAttribute.itemSize}:${bufferAttribute.normalized ? 1 : 0}:${bufferAttribute.array.constructor.name}`,
    )
  }
  return encoded.join('|')
}

function geometryHasPartialDrawRange(geometry: THREE.BufferGeometry): boolean {
  const positionCount = geometry.getAttribute('position')?.count ?? 0
  const available = geometry.index?.count ?? positionCount
  const start = Number.isFinite(geometry.drawRange.start) ? geometry.drawRange.start : 0
  const count = Number.isFinite(geometry.drawRange.count)
    ? geometry.drawRange.count
    : Number.POSITIVE_INFINITY
  return start !== 0 || count < available
}

function geometryTriangleCount(geometry: THREE.BufferGeometry): number {
  const positionCount = geometry.getAttribute('position')?.count ?? 0
  return Math.floor((geometry.index?.count ?? positionCount) / 3)
}

function geometryBytes(geometry: THREE.BufferGeometry): number {
  let bytes = geometry.index?.array.byteLength ?? 0
  for (const attribute of Object.values(geometry.attributes)) {
    bytes += attribute?.array?.byteLength ?? 0
  }
  return bytes
}

function staticBatchSkipReason(input: ViewerStaticBatchEligibility): string | null {
  if (!input.meshVisible) return 'hidden'
  if (!input.ancestorsVisible) return 'hidden-ancestor'
  if (input.renderOrder !== 0) return 'render-order'
  if (input.layersMask !== 1) return 'layers'
  if (input.customMeshHooks) return 'custom-mesh-hooks'
  if (input.excluded) return 'excluded'
  if (input.instanced) return 'instanced'
  if (input.skinned) return 'skinned'
  if (input.morphing) return 'morphing'
  if (input.materialArray) return 'material-array'
  if (!input.materialVisible) return 'material-hidden'
  if (input.transparent) return 'transparent'
  if (input.transmissive) return 'transmissive'
  if (input.wireframe) return 'wireframe'
  if (input.customMaterialHooks) return 'custom-material-hooks'
  if (input.shaderMaterial) return 'shader-material'
  if (input.negativeDeterminant) return 'negative-determinant'
  if (!input.positionAttribute) return 'no-position'
  if (input.interleavedAttribute) return 'interleaved-attribute'
  if (input.partialDrawRange) return 'partial-draw-range'
  if (!input.supportedAttributes) return 'unsupported-attributes'
  return null
}

function createSequentialIndex(vertexCount: number): THREE.BufferAttribute {
  const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array
  const indices = new IndexArray(vertexCount)
  for (let index = 0; index < vertexCount; index += 1) {
    indices[index] = index
  }
  return new THREE.BufferAttribute(indices, 1)
}

function cloneGeometryForMerge(
  geometry: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
): THREE.BufferGeometry {
  const clone = geometry.clone()
  if (!clone.index) {
    const vertexCount = clone.getAttribute('position')?.count ?? 0
    clone.setIndex(createSequentialIndex(vertexCount))
  }
  clone.applyMatrix4(matrix)
  clone.clearGroups()
  clone.morphAttributes = {}
  clone.computeBoundingBox()
  clone.computeBoundingSphere()
  return clone
}

export class ViewerStaticBatchRuntime {
  private readonly root: THREE.Object3D
  private readonly spatialCellSize: number
  private readonly maxObjectsPerBatch: number
  private readonly maxTrianglesPerBatch: number
  private readonly maxBuildsPerUpdate: number
  private readonly rescanIntervalMs: number
  private readonly failedMeshCooldownMs: number
  private readonly records = new Set<BatchRecord>()
  private readonly entryByMesh = new Map<THREE.Mesh, BatchEntry>()
  private readonly cooldownUntilByMeshUuid = new Map<string, number>()
  private readonly skipReasons: Record<string, number> = {}
  private pendingGroups: Candidate[][] = []
  private lastScanAtMs = Number.NEGATIVE_INFINITY
  private skippedScanCount = 0
  private builtBatchCount = 0
  private dissolvedBatchCount = 0
  private disposed = false

  constructor(root: THREE.Object3D, options: ViewerStaticBatchOptions = {}) {
    this.root = root
    this.spatialCellSize = Math.max(2, options.spatialCellSize ?? 24)
    this.maxObjectsPerBatch = Math.max(2, Math.trunc(options.maxObjectsPerBatch ?? 48))
    this.maxTrianglesPerBatch = Math.max(1, Math.trunc(options.maxTrianglesPerBatch ?? 80_000))
    this.maxBuildsPerUpdate = Math.max(1, Math.trunc(options.maxBuildsPerUpdate ?? 1))
    this.rescanIntervalMs = Math.max(250, options.rescanIntervalMs ?? 2000)
    this.failedMeshCooldownMs = Math.max(1000, options.failedMeshCooldownMs ?? 30_000)
  }

  private noteSkip(reason: string): void {
    this.skipReasons[reason] = (this.skipReasons[reason] ?? 0) + 1
  }

  private candidateFromMesh(mesh: THREE.Mesh, nowMs: number): Candidate | null {
    if ((mesh.userData as { renderOptimizationBatch?: boolean }).renderOptimizationBatch === true) {
      return null
    }
    if (this.entryByMesh.has(mesh)) {
      return null
    }
    if ((this.cooldownUntilByMeshUuid.get(mesh.uuid) ?? 0) > nowMs) {
      this.noteSkip('cooldown')
      return null
    }
    if (hasRenderableAncestor(mesh, this.root)) {
      this.noteSkip('renderable-ancestor')
      return null
    }

    const material = mesh.material
    const materialArray = Array.isArray(material)
    const singleMaterial = materialArray ? null : material
    const geometry = mesh.geometry
    const attributes = geometry ? Object.values(geometry.attributes) : []
    const renderOptimization = (mesh.userData as {
      renderOptimization?: { exclude?: boolean; excludeBatch?: boolean }
    }).renderOptimization
    const worldPosition = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld)
    const determinant = mesh.matrixWorld.determinant()
    const isMeshLike = mesh as THREE.Mesh & {
      isInstancedMesh?: boolean
      isSkinnedMesh?: boolean
    }
    const morphing = Object.keys(geometry?.morphAttributes ?? {}).length > 0
      && Boolean((mesh as { morphTargetInfluences?: unknown[] }).morphTargetInfluences?.length)
    const eligibility: ViewerStaticBatchEligibility = {
      meshVisible: mesh.visible,
      ancestorsVisible: ancestorsAreVisible(mesh, this.root),
      renderOrder: mesh.renderOrder,
      layersMask: mesh.layers.mask,
      customMeshHooks: meshHasCustomHooks(mesh),
      excluded: renderOptimization?.exclude === true || renderOptimization?.excludeBatch === true,
      instanced: isMeshLike.isInstancedMesh === true,
      skinned: isMeshLike.isSkinnedMesh === true,
      morphing,
      materialArray,
      materialVisible: singleMaterial?.visible === true,
      transparent: singleMaterial?.transparent === true,
      transmissive: (singleMaterial as { transmission?: number } | null)?.transmission !== undefined
        && Number((singleMaterial as { transmission?: number }).transmission) > 0,
      wireframe: (singleMaterial as { wireframe?: boolean } | null)?.wireframe === true,
      customMaterialHooks: Boolean(singleMaterial && materialHasCustomHooks(singleMaterial)),
      shaderMaterial: Boolean(singleMaterial && !SUPPORTED_MATERIAL_TYPES.has(singleMaterial.type)),
      negativeDeterminant: determinant <= 0,
      positionAttribute: Boolean(geometry?.getAttribute('position')),
      interleavedAttribute: attributes.some((attribute) => (
        (attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute === true
      )),
      partialDrawRange: Boolean(geometry && geometryHasPartialDrawRange(geometry)),
      supportedAttributes: attributes.length > 0 && attributes.every((attribute) => (
        (attribute as THREE.BufferAttribute).isBufferAttribute === true
      )),
    }
    const skipReason = staticBatchSkipReason(eligibility)
    if (skipReason || !isViewerStaticBatchEligible(eligibility) || !singleMaterial || !geometry) {
      this.noteSkip(skipReason ?? 'ineligible')
      return null
    }

    const layout = geometryLayoutKey(geometry)
    if (!layout) {
      this.noteSkip('attribute-layout')
      return null
    }
    const signature = buildViewerMaterialSignature(singleMaterial)
    const cell = `${Math.round(worldPosition.x / this.spatialCellSize)},${Math.round(worldPosition.y / this.spatialCellSize)},${Math.round(worldPosition.z / this.spatialCellSize)}`
    const groupKey = [
      signature,
      layout,
      cell,
      mesh.castShadow ? 1 : 0,
      mesh.receiveShadow ? 1 : 0,
    ].join('::')
    return {
      mesh,
      material: singleMaterial,
      signature,
      groupKey,
      triangles: geometryTriangleCount(geometry),
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
    }
  }

  private scan(nowMs: number): void {
    this.root.updateWorldMatrix(true, true)
    const groups = new Map<string, Candidate[]>()
    let visited = 0
    this.root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.isMesh !== true || visited >= 20_000) {
        return
      }
      visited += 1
      const candidate = this.candidateFromMesh(mesh, nowMs)
      if (!candidate) {
        return
      }
      const group = groups.get(candidate.groupKey) ?? []
      group.push(candidate)
      groups.set(candidate.groupKey, group)
    })
    if (visited >= 20_000) {
      this.skippedScanCount += 1
    }
    const pending = Array.from(groups.values())
      .filter((group) => group.length >= 2)
      .sort((left, right) => right.length - left.length)
    // A new scan supersedes uncommitted chunks from the previous one.
    this.pendingGroups = pending
    this.lastScanAtMs = nowMs
  }

  private takeChunk(group: Candidate[]): { chosen: Candidate[]; rest: Candidate[] } {
    let triangles = 0
    const chosen: Candidate[] = []
    let index = 0
    while (index < group.length && chosen.length < this.maxObjectsPerBatch) {
      const candidate = group[index]
      if (!candidate) {
        break
      }
      if (chosen.length > 0 && triangles + candidate.triangles > this.maxTrianglesPerBatch) {
        break
      }
      chosen.push(candidate)
      triangles += candidate.triangles
      index += 1
    }
    return { chosen, rest: group.slice(index) }
  }

  private createEntry(mesh: THREE.Mesh): BatchEntry | null {
    if (Array.isArray(mesh.material)) {
      return null
    }
    const geometry = mesh.geometry
    const attributes: AttributeSnapshot[] = []
    for (const attribute of Object.values(geometry.attributes)) {
      if (!attribute || !(attribute as THREE.BufferAttribute).isBufferAttribute) {
        return null
      }
      attributes.push({
        attribute: attribute as THREE.BufferAttribute,
        version: (attribute as THREE.BufferAttribute).version,
      })
    }
    return {
      mesh,
      originalVisible: mesh.visible,
      material: mesh.material,
      materialVersion: mesh.material.version,
      geometry,
      geometryVersion: geometry.id,
      attributes,
      worldMatrix: mesh.matrixWorld.clone(),
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
    }
  }

  private buildChunk(candidates: Candidate[]): boolean {
    const entries: BatchEntry[] = []
    for (const candidate of candidates) {
      if (!candidate.mesh.parent || !candidate.mesh.visible || this.entryByMesh.has(candidate.mesh)) {
        continue
      }
      const entry = this.createEntry(candidate.mesh)
      if (entry && !Array.isArray(candidate.mesh.material)
        && buildViewerMaterialSignature(candidate.mesh.material) === candidate.signature) {
        entries.push(entry)
      }
    }
    if (entries.length < 2) {
      return false
    }

    this.root.updateWorldMatrix(true, false)
    const inverseRoot = new THREE.Matrix4().copy(this.root.matrixWorld).invert()
    const material = entries[0]?.material.clone()
    const firstGeometry = entries[0]?.geometry
    if (!material || !firstGeometry) {
      return false
    }
    material.visible = true
    const sameSharedGeometry = entries.every((entry) => entry.geometry === firstGeometry)
    let output: THREE.Mesh | THREE.InstancedMesh
    let ownsGeometry = false

    if (sameSharedGeometry) {
      const instanced = new THREE.InstancedMesh(firstGeometry, material, entries.length)
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index]
        if (!entry) {
          continue
        }
        const relative = new THREE.Matrix4().multiplyMatrices(inverseRoot, entry.worldMatrix)
        instanced.setMatrixAt(index, relative)
      }
      instanced.instanceMatrix.needsUpdate = true
      instanced.computeBoundingBox()
      instanced.computeBoundingSphere()
      output = instanced
    } else {
      const geometries: THREE.BufferGeometry[] = []
      for (const entry of entries) {
        const relative = new THREE.Matrix4().multiplyMatrices(inverseRoot, entry.worldMatrix)
        geometries.push(cloneGeometryForMerge(entry.geometry, relative))
      }
      const merged = mergeGeometries(geometries, false)
      geometries.forEach((geometry) => geometry.dispose())
      if (!merged) {
        material.dispose()
        return false
      }
      merged.computeBoundingBox()
      merged.computeBoundingSphere()
      output = new THREE.Mesh(merged, material)
      ownsGeometry = true
    }

    output.name = '__harmony_render_batch__'
    output.matrixAutoUpdate = false
    output.matrix.identity()
    output.castShadow = entries.some((entry) => entry.castShadow)
    output.receiveShadow = entries.some((entry) => entry.receiveShadow)
    // Picking stays on the authored objects. Raycaster intentionally ignores
    // visibility, so hidden originals still return their original node mapping.
    output.raycast = () => {}
    ;(output.userData as Record<string, unknown>).renderOptimizationBatch = true
    output.userData.renderOptimizationSourceNodes = entries.flatMap((entry) => {
      const nodeId = (entry.mesh.userData as Record<string, unknown> | undefined)?.nodeId
      return typeof nodeId === 'string' ? [nodeId] : []
    })
    this.root.add(output)

    const record: BatchRecord = {
      output,
      material,
      entries,
      ownsGeometry,
      triangles: entries.reduce((total, entry) => total + geometryTriangleCount(entry.geometry), 0),
      geometryBytes: ownsGeometry
        ? geometryBytes(output.geometry)
        : entries.length * 16 * Float32Array.BYTES_PER_ELEMENT,
    }
    this.records.add(record)
    for (const entry of entries) {
      this.entryByMesh.set(entry.mesh, entry)
      entry.mesh.visible = false
    }
    this.builtBatchCount += 1
    return true
  }

  private processPending(nowMs: number): void {
    let builds = 0
    while (this.pendingGroups.length && builds < this.maxBuildsPerUpdate) {
      const group = this.pendingGroups.shift()
      if (!group?.length) {
        continue
      }
      const { chosen, rest } = this.takeChunk(group)
      if (rest.length >= 2) {
        this.pendingGroups.push(rest)
      }
      if (this.buildChunk(chosen)) {
        builds += 1
      }
    }
    this.cooldownUntilByMeshUuid.forEach((until, uuid) => {
      if (until <= nowMs) {
        this.cooldownUntilByMeshUuid.delete(uuid)
      }
    })
  }

  private changedSinceBatch(entry: BatchEntry): string | null {
    const mesh = entry.mesh
    mesh.updateWorldMatrix(true, false)
    if (mesh.visible || !mesh.parent) {
      return 'visibility'
    }
    if (!ancestorsAreVisible(mesh, this.root)) {
      return 'ancestor-visibility'
    }
    const optimization = (mesh.userData as {
      renderOptimization?: { exclude?: boolean; excludeBatch?: boolean }
    }).renderOptimization
    if (optimization?.exclude === true || optimization?.excludeBatch === true) {
      return 'excluded'
    }
    if (mesh.material !== entry.material || entry.material.version !== entry.materialVersion) {
      return 'material'
    }
    if (mesh.geometry !== entry.geometry || mesh.geometry.id !== entry.geometryVersion) {
      return 'geometry'
    }
    for (const snapshot of entry.attributes) {
      if (snapshot.attribute.version !== snapshot.version) {
        return 'attribute'
      }
    }
    for (let index = 0; index < 16; index += 1) {
      if (!Object.is(mesh.matrixWorld.elements[index], entry.worldMatrix.elements[index])) {
        return 'transform'
      }
    }
    return null
  }

  private dissolve(record: BatchRecord, reason: string, nowMs: number): void {
    if (!this.records.delete(record)) {
      return
    }
    record.output.parent?.remove(record.output)
    record.material.dispose()
    if (record.ownsGeometry) {
      record.output.geometry.dispose()
    } else if (record.output instanceof THREE.InstancedMesh) {
      record.output.dispose()
    }
    for (const entry of record.entries) {
      this.entryByMesh.delete(entry.mesh)
      if (entry.mesh.visible === false) {
        entry.mesh.visible = true
      }
      this.cooldownUntilByMeshUuid.set(entry.mesh.uuid, nowMs + this.failedMeshCooldownMs)
      const nodeId = typeof entry.mesh.userData?.nodeId === 'string'
        ? entry.mesh.userData.nodeId
        : entry.mesh.uuid
      ;(record.output.userData as Record<string, unknown>).renderOptimizationLastDissolve = {
        reason,
        nodeId,
      }
    }
    this.dissolvedBatchCount += 1
  }

  private validateBatches(nowMs: number): void {
    for (const record of Array.from(this.records)) {
      if (!record.output.parent) {
        this.dissolve(record, 'detached-output', nowMs)
        continue
      }
      let changed: string | null = null
      for (const entry of record.entries) {
        changed = this.changedSinceBatch(entry)
        if (changed) {
          break
        }
        entry.castShadow = entry.mesh.castShadow
        entry.receiveShadow = entry.mesh.receiveShadow
      }
      if (changed) {
        this.dissolve(record, changed, nowMs)
        continue
      }
      record.output.castShadow = record.entries.some((entry) => entry.mesh.castShadow)
      record.output.receiveShadow = record.entries.some((entry) => entry.mesh.receiveShadow)
    }
  }

  update(nowMs: number, budget: ViewerRenderOptimizationBudget): void {
    if (this.disposed || !budget.batchingEnabled) {
      return
    }
    this.validateBatches(nowMs)
    if (nowMs - this.lastScanAtMs >= this.rescanIntervalMs) {
      this.scan(nowMs)
    }
    this.processPending(nowMs)
  }

  stats(): ViewerStaticBatchStats {
    let sourceMeshCount = 0
    let batchTriangles = 0
    let bytes = 0
    this.records.forEach((record) => {
      sourceMeshCount += record.entries.length
      batchTriangles += record.triangles
      bytes += record.geometryBytes
    })
    return {
      activeBatchCount: this.records.size,
      sourceMeshCount,
      batchTriangles,
      geometryBytes: bytes,
      builtBatchCount: this.builtBatchCount,
      dissolvedBatchCount: this.dissolvedBatchCount,
      pendingGroupCount: this.pendingGroups.length,
      skippedScanCount: this.skippedScanCount,
      skipReasons: { ...this.skipReasons },
    }
  }

  /** Exposed for deterministic lifecycle tests; normal scene teardown calls dispose. */
  dissolveAll(nowMs = Date.now()): void {
    for (const record of Array.from(this.records)) {
      this.dissolve(record, 'dispose', nowMs)
    }
    this.pendingGroups = []
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.dissolveAll()
    this.cooldownUntilByMeshUuid.clear()
    this.entryByMesh.clear()
    this.disposed = true
  }
}
