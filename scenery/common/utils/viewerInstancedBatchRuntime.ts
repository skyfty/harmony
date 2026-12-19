import * as THREE from 'three'

import { buildViewerMaterialSignature } from './viewerStaticBatchRuntime.ts'
import type { ViewerRenderOptimizationBudget } from './viewerRenderOptimization.ts'

interface GeometryFingerprint {
  key: string
  triangles: number
}

interface InstancedSource {
  mesh: THREE.InstancedMesh
  material: THREE.Material
  materialVersion: number
  geometry: THREE.BufferGeometry
  matrixWorld: THREE.Matrix4
  count: number
  instanceVersion: number
  positionVersion: number
  castShadow: boolean
  receiveShadow: boolean
}

interface InstancedBatchRecord {
  output: THREE.InstancedMesh
  material: THREE.Material
  sources: InstancedSource[]
  triangles: number
  instanceBytes: number
}

interface InstancedCandidate {
  mesh: THREE.InstancedMesh
  material: THREE.Material
  signature: string
  groupKey: string
  count: number
  triangles: number
  castShadow: boolean
  receiveShadow: boolean
}

export interface ViewerInstancedBatchStats {
  activeBatchCount: number
  sourceMeshCount: number
  sourceInstanceCount: number
  batchTriangles: number
  instanceBytes: number
  builtBatchCount: number
  dissolvedBatchCount: number
  pendingGroupCount: number
}

export interface ViewerInstancedBatchOptions {
  rescanIntervalMs?: number
  failedMeshCooldownMs?: number
  maxInstancesPerBatch?: number
  maxTrianglesPerBatch?: number
}

const SUPPORTED_TYPES = new Set([
  'MeshBasicMaterial',
  'MeshLambertMaterial',
  'MeshPhongMaterial',
  'MeshStandardMaterial',
  'MeshPhysicalMaterial',
])

function hashBytes(hash: number, bytes: ArrayBufferView): number {
  const view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let result = hash >>> 0
  for (let index = 0; index < view.length; index += 1) {
    result ^= view[index] ?? 0
    result = Math.imul(result, 0x01000193)
  }
  return result >>> 0
}

function fingerprintGeometry(geometry: THREE.BufferGeometry): GeometryFingerprint | null {
  const attributes = geometry.attributes
  const names = Object.keys(attributes).sort()
  if (!names.includes('position') || Object.keys(geometry.morphAttributes).length > 0) {
    return null
  }
  let first = 0x811c9dc5
  let second = 0x9e3779b9
  const parts: string[] = []
  for (const name of names) {
    const attribute = attributes[name] as THREE.BufferAttribute | undefined
    if (!attribute?.isBufferAttribute) {
      return null
    }
    parts.push(
      `${name}:${attribute.itemSize}:${attribute.normalized ? 1 : 0}:${attribute.count}:${attribute.array.constructor.name}`,
    )
    first = hashBytes(first, attribute.array)
    second = hashBytes(second, attribute.array)
  }
  if (geometry.index) {
    parts.push(`index:${geometry.index.array.constructor.name}:${geometry.index.count}`)
    first = hashBytes(first, geometry.index.array)
    second = hashBytes(second, geometry.index.array)
  }
  const positionCount = geometry.getAttribute('position')?.count ?? 0
  return {
    key: `${parts.join('|')}:${first.toString(16)}:${second.toString(16)}`,
    triangles: Math.floor((geometry.index?.count ?? positionCount) / 3),
  }
}

function materialHasCustomHooks(material: THREE.Material): boolean {
  const record = material as unknown as {
    onBeforeCompile?: unknown
    customProgramCacheKey?: unknown
  }
  return record.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile
    || record.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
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

function ancestorsAreVisible(object: THREE.Object3D, root: THREE.Object3D): boolean {
  let current = object.parent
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

export class ViewerInstancedBatchRuntime {
  private readonly root: THREE.Object3D
  private readonly rescanIntervalMs: number
  private readonly failedMeshCooldownMs: number
  private readonly maxInstancesPerBatch: number
  private readonly maxTrianglesPerBatch: number
  private readonly records = new Set<InstancedBatchRecord>()
  private readonly sourceByMesh = new Map<THREE.InstancedMesh, InstancedSource>()
  private readonly cooldownUntil = new Map<string, number>()
  private readonly geometryFingerprintCache = new WeakMap<THREE.BufferGeometry, GeometryFingerprint>()
  private pendingGroups: InstancedCandidate[][] = []
  private lastScanAtMs = Number.NEGATIVE_INFINITY
  private builtBatchCount = 0
  private dissolvedBatchCount = 0
  private disposed = false

  constructor(root: THREE.Object3D, options: ViewerInstancedBatchOptions = {}) {
    this.root = root
    this.rescanIntervalMs = Math.max(250, options.rescanIntervalMs ?? 3000)
    this.failedMeshCooldownMs = Math.max(1000, options.failedMeshCooldownMs ?? 30_000)
    this.maxInstancesPerBatch = Math.max(2, Math.trunc(options.maxInstancesPerBatch ?? 1024))
    this.maxTrianglesPerBatch = Math.max(1, Math.trunc(options.maxTrianglesPerBatch ?? 180_000))
  }

  private fingerprint(geometry: THREE.BufferGeometry): GeometryFingerprint | null {
    const cached = this.geometryFingerprintCache.get(geometry)
    if (cached) {
      return cached
    }
    const fingerprint = fingerprintGeometry(geometry)
    if (fingerprint) {
      this.geometryFingerprintCache.set(geometry, fingerprint)
    }
    return fingerprint
  }

  private candidate(
    mesh: THREE.InstancedMesh,
    nowMs: number,
  ): { candidate: InstancedCandidate; fingerprint: GeometryFingerprint } | null {
    if (
      mesh.userData.renderOptimizationBatch === true
      || this.sourceByMesh.has(mesh)
      || (this.cooldownUntil.get(mesh.uuid) ?? 0) > nowMs
      || mesh.count < 1
      || mesh.instanceColor
      || mesh.morphTargetInfluences?.length
      || isVisibleInTree(mesh, this.root) === false
      || mesh.renderOrder !== 0
      || mesh.layers.mask !== 1
      || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
      || mesh.onAfterRender !== THREE.Object3D.prototype.onAfterRender
      || Array.isArray(mesh.material)
    ) {
      return null
    }
    const optimization = (mesh.userData as {
      renderOptimization?: { exclude?: boolean; excludeBatch?: boolean }
    }).renderOptimization
    if (optimization?.exclude === true || optimization?.excludeBatch === true) {
      return null
    }
    const material = mesh.material
    if (
      !SUPPORTED_TYPES.has(material.type)
      || material.visible !== true
      || material.transparent
      || Number((material as THREE.MeshPhysicalMaterial).transmission ?? 0) > 0
      || (material as THREE.MeshBasicMaterial).wireframe === true
      || materialHasCustomHooks(material)
      || mesh.matrixWorld.determinant() <= 0
    ) {
      return null
    }
    const fingerprint = this.fingerprint(mesh.geometry)
    if (!fingerprint) {
      return null
    }
    const signature = buildViewerMaterialSignature(material)
    const groupKey = [
      fingerprint.key,
      signature,
      mesh.castShadow ? 1 : 0,
      mesh.receiveShadow ? 1 : 0,
    ].join('::')
    return {
      fingerprint,
      candidate: {
        mesh,
        material,
        signature,
        groupKey,
        count: mesh.count,
        triangles: fingerprint.triangles * mesh.count,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
      },
    }
  }

  private scan(nowMs: number): void {
    this.root.updateWorldMatrix(true, true)
    const groups = new Map<string, InstancedCandidate[]>()
    this.root.traverseVisible((object) => {
      const mesh = object as THREE.InstancedMesh
      if (mesh.isInstancedMesh !== true) {
        return
      }
      const resolved = this.candidate(mesh, nowMs)
      if (!resolved) {
        return
      }
      const group = groups.get(resolved.candidate.groupKey) ?? []
      // Avoid fingerprinting and retaining a group whose combined submission is
      // larger than a bounded batch. Individual handles may still be combined
      // with smaller peers sharing the same key in a later rescan.
      if (group.length >= 32) {
        return
      }
      group.push(resolved.candidate)
      groups.set(resolved.candidate.groupKey, group)
    })
    this.pendingGroups = Array.from(groups.values())
      .filter((group) => group.length >= 2)
      .sort((left, right) => (
        right.reduce((sum, item) => sum + item.count, 0)
        - left.reduce((sum, item) => sum + item.count, 0)
      ))
    this.lastScanAtMs = nowMs
  }

  private createSource(mesh: THREE.InstancedMesh): InstancedSource | null {
    if (
      Array.isArray(mesh.material)
      || mesh.visible !== true
      || mesh.count < 1
    ) {
      return null
    }
    return {
      mesh,
      material: mesh.material,
      materialVersion: mesh.material.version,
      geometry: mesh.geometry,
      matrixWorld: mesh.matrixWorld.clone(),
      count: mesh.count,
      instanceVersion: mesh.instanceMatrix.version,
      positionVersion: (mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined)?.version ?? 0,
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
    }
  }

  private build(group: InstancedCandidate[]): boolean {
    let instanceCount = 0
    let triangles = 0
    const candidates: InstancedCandidate[] = []
    for (const candidate of group) {
      if (
        instanceCount + candidate.count > this.maxInstancesPerBatch
        || (candidates.length > 0 && triangles + candidate.triangles > this.maxTrianglesPerBatch)
      ) {
        break
      }
      if (!candidate.mesh.parent || candidate.mesh.visible !== true || this.sourceByMesh.has(candidate.mesh)) {
        continue
      }
      candidates.push(candidate)
      instanceCount += candidate.count
      triangles += candidate.triangles
    }
    if (candidates.length < 2) {
      return false
    }
    const sources = candidates.flatMap((candidate) => {
      const source = this.createSource(candidate.mesh)
      return source ? [source] : []
    })
    if (sources.length < 2) {
      return false
    }

    const representative = sources[0]
    if (!representative || Array.isArray(representative.material)) {
      return false
    }
    const material = representative.material.clone()
    material.visible = true
    const totalCount = sources.reduce((sum, source) => sum + source.count, 0)
    const output = new THREE.InstancedMesh(representative.geometry, material, totalCount)
    this.root.updateWorldMatrix(true, false)
    const inverseRoot = new THREE.Matrix4().copy(this.root.matrixWorld).invert()
    const local = new THREE.Matrix4()
    const worldInstance = new THREE.Matrix4()
    const relativeSource = new THREE.Matrix4()
    let targetIndex = 0
    for (const source of sources) {
      relativeSource.multiplyMatrices(inverseRoot, source.matrixWorld)
      for (let index = 0; index < source.count; index += 1) {
        source.mesh.getMatrixAt(index, local)
        worldInstance.multiplyMatrices(relativeSource, local)
        output.setMatrixAt(targetIndex, worldInstance)
        targetIndex += 1
      }
    }
    output.instanceMatrix.needsUpdate = true
    output.count = targetIndex
    output.computeBoundingBox()
    output.computeBoundingSphere()
    output.name = '__harmony_render_instance_batch__'
    output.matrixAutoUpdate = false
    output.matrix.identity()
    output.castShadow = sources.some((source) => source.castShadow)
    output.receiveShadow = sources.some((source) => source.receiveShadow)
    output.raycast = () => {}
    output.userData.renderOptimizationBatch = true
    output.userData.renderOptimizationSourceNodes = sources.flatMap((source) => {
      const nodeId = (source.mesh.userData as Record<string, unknown> | undefined)?.nodeId
      return typeof nodeId === 'string' ? [nodeId] : []
    })
    this.root.add(output)

    const record: InstancedBatchRecord = {
      output,
      material,
      sources,
      triangles,
      instanceBytes: totalCount * 16 * Float32Array.BYTES_PER_ELEMENT,
    }
    this.records.add(record)
    for (const source of sources) {
      this.sourceByMesh.set(source.mesh, source)
      source.mesh.visible = false
    }
    this.builtBatchCount += 1
    return true
  }

  private changedSource(source: InstancedSource): string | null {
    const mesh = source.mesh
    mesh.updateWorldMatrix(true, false)
    if (mesh.visible || !mesh.parent || !ancestorsAreVisible(mesh, this.root)) {
      return 'visibility'
    }
    const optimization = (mesh.userData as {
      renderOptimization?: { exclude?: boolean; excludeBatch?: boolean }
    }).renderOptimization
    if (optimization?.exclude === true || optimization?.excludeBatch === true) {
      return 'excluded'
    }
    if (
      mesh.count !== source.count
      || mesh.instanceMatrix.version !== source.instanceVersion
      || mesh.material !== source.material
      || source.material.version !== source.materialVersion
      || mesh.geometry !== source.geometry
      || ((mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined)?.version ?? 0)
        !== source.positionVersion
    ) {
      return 'source'
    }
    for (let index = 0; index < 16; index += 1) {
      if (!Object.is(mesh.matrixWorld.elements[index], source.matrixWorld.elements[index])) {
        return 'transform'
      }
    }
    return null
  }

  private dissolve(record: InstancedBatchRecord, nowMs: number): void {
    if (!this.records.delete(record)) {
      return
    }
    record.output.parent?.remove(record.output)
    record.output.dispose()
    record.material.dispose()
    for (const source of record.sources) {
      this.sourceByMesh.delete(source.mesh)
      source.mesh.visible = true
      this.cooldownUntil.set(source.mesh.uuid, nowMs + this.failedMeshCooldownMs)
    }
    this.dissolvedBatchCount += 1
  }

  update(nowMs: number, budget: ViewerRenderOptimizationBudget): void {
    if (this.disposed || !budget.batchingEnabled) {
      return
    }
    for (const record of Array.from(this.records)) {
      const changed = record.sources.some((source) => this.changedSource(source) !== null)
      if (changed || !record.output.parent) {
        this.dissolve(record, nowMs)
      }
    }
    if (nowMs - this.lastScanAtMs >= this.rescanIntervalMs) {
      this.scan(nowMs)
    }
    const group = this.pendingGroups.shift()
    if (group) {
      this.build(group)
    }
    this.cooldownUntil.forEach((until, key) => {
      if (until <= nowMs) {
        this.cooldownUntil.delete(key)
      }
    })
  }

  stats(): ViewerInstancedBatchStats {
    let sourceInstanceCount = 0
    let batchTriangles = 0
    let instanceBytes = 0
    this.records.forEach((record) => {
      sourceInstanceCount += record.sources.reduce((sum, source) => sum + source.count, 0)
      batchTriangles += record.triangles
      instanceBytes += record.instanceBytes
    })
    return {
      activeBatchCount: this.records.size,
      sourceMeshCount: this.sourceByMesh.size,
      sourceInstanceCount,
      batchTriangles,
      instanceBytes,
      builtBatchCount: this.builtBatchCount,
      dissolvedBatchCount: this.dissolvedBatchCount,
      pendingGroupCount: this.pendingGroups.length,
    }
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    for (const record of Array.from(this.records)) {
      this.dissolve(record, Date.now())
    }
    this.pendingGroups = []
    this.cooldownUntil.clear()
    this.sourceByMesh.clear()
    this.disposed = true
  }
}
