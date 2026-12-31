import {
  Box3,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  Vector3,
  type AnimationClip,
  type Camera,
  type Material,
  type WebGLRenderer,
} from 'three'
import { addMesh as markInstancedBoundsDirty } from './instancedBoundsTracker'
import { createWallRepeatScaleMaterialVariant, ensureWallMaterialRepeatWrapU } from './material'
import { shouldUseReceiverOnlyForDenseInstancedMesh } from './instancedShadowPolicy'
import { disposeSparkObject, getSparkSplatBounds } from './sparkRuntimeFacade'

// three.js InstancedMesh allocates its whole instanceMatrix up front (capacity *
// 16 floats = 128KB at the old capacity of 2048), even for the common single-
// instance LOD proxy. Starting small and growing through
// expandInstancedMeshHandleCapacity keeps a scene with hundreds of LOD assets from
// allocating tens of MB of mostly-empty matrices during load, which is a direct
// source of GC pauses on constrained mini-program runtimes.
const DEFAULT_INSTANCE_CAPACITY = 128

export interface ModelObjectCacheConfig {
  defaultInstanceCapacity: number
  capacityGrowthFactor: number
  maxInstanceCapacity: number
}

const modelObjectCacheConfig: ModelObjectCacheConfig = {
  defaultInstanceCapacity: DEFAULT_INSTANCE_CAPACITY,
  capacityGrowthFactor: 2,
  maxInstanceCapacity: 65536,
}

export function configureModelObjectCache(config: Partial<ModelObjectCacheConfig>): void {
  if (config.defaultInstanceCapacity !== undefined) {
    const value = config.defaultInstanceCapacity
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`defaultInstanceCapacity must be a positive integer, got ${value}`)
    }
    modelObjectCacheConfig.defaultInstanceCapacity = value
  }

  if (config.capacityGrowthFactor !== undefined) {
    const value = config.capacityGrowthFactor
    if (!Number.isFinite(value) || value <= 1) {
      throw new Error(`capacityGrowthFactor must be a number > 1, got ${value}`)
    }
    modelObjectCacheConfig.capacityGrowthFactor = value
  }

  if (config.maxInstanceCapacity !== undefined) {
    const value = config.maxInstanceCapacity
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`maxInstanceCapacity must be a positive integer, got ${value}`)
    }
    modelObjectCacheConfig.maxInstanceCapacity = value
  }

  if (modelObjectCacheConfig.maxInstanceCapacity < modelObjectCacheConfig.defaultInstanceCapacity) {
    throw new Error(
      `maxInstanceCapacity (${modelObjectCacheConfig.maxInstanceCapacity}) must be >= defaultInstanceCapacity (${modelObjectCacheConfig.defaultInstanceCapacity})`,
    )
  }
}

export function getModelObjectCacheConfig(): ModelObjectCacheConfig {
  return { ...modelObjectCacheConfig }
}

export interface ModelInstanceGroup {
  assetId: string
  object: Object3D
  boundingBox: Box3
  radius: number
  meshes: InstancedMesh[]
  hasSkinnedMesh: boolean
  hasAnimations: boolean
  staticInstancingEligible: boolean
  animationClipNames: string[]
}

export interface ModelInstanceBinding {
  assetId: string
  nodeId: string
  bindingId: string
  slots: Array<{ mesh: InstancedMesh; handleId: string; index: number }>
}

type LoaderFn = () => Promise<Object3D>

type MeshMaterial = Material | Material[]

const IMPORTED_MODEL_ALPHA_TEST = 0.5

interface ParsedSubmesh {
  key: string
  geometry: BufferGeometry
  material: MeshMaterial
}

function computeParsedSubmeshBounds(submeshes: readonly ParsedSubmesh[]): Box3 {
  const bounds = new Box3().makeEmpty()
  for (const submesh of submeshes) {
    const geometryBounds = submesh.geometry.boundingBox ?? (submesh.geometry.computeBoundingBox(), submesh.geometry.boundingBox)
    if (!geometryBounds || geometryBounds.isEmpty()) {
      continue
    }
    bounds.union(geometryBounds)
  }
  return bounds
}

interface InstancedMeshHandle {
  id: string
  mesh: InstancedMesh
  radius: number
  capacity: number
  nextIndex: number
  freeSlots: number[]
  bindingByIndex: Map<number, string>
}

interface ModelAssetEntry extends ModelInstanceGroup {
  handles: InstancedMeshHandle[]
}

const modelObjectCache = new Map<string, ModelAssetEntry>()
const pendingLoads = new Map<string, Promise<ModelAssetEntry>>()
const bindingsById = new Map<string, ModelInstanceBinding>()
const bindingIdsByNodeId = new Map<string, Set<string>>()
const nodeIdByBindingId = new Map<string, string>()
const meshHandleLookup = new Map<string, InstancedMeshHandle>()
const instancedMeshListeners = new Set<(mesh: InstancedMesh, assetId: string) => void>()
const derivedAssetIdsBySource = new Map<string, Set<string>>()

const tempMatrix = new Matrix4()
const tempInstanceMatrix = new Matrix4()

function matricesAlmostEqual(a: Matrix4, b: Matrix4, epsilon = 1e-6): boolean {
  const ae = a.elements
  const be = b.elements
  for (let i = 0; i < 16; i += 1) {
    if (Math.abs((ae[i] ?? 0) - (be[i] ?? 0)) > epsilon) {
      return false
    }
  }
  return true
}

function syncInstancedMeshShadowPolicy(handle: InstancedMeshHandle): void {
  const receiverOnly = shouldUseReceiverOnlyForDenseInstancedMesh(handle.mesh.count, handle.radius)
  handle.mesh.castShadow = !receiverOnly
  handle.mesh.receiveShadow = false
  handle.mesh.userData.shadowPolicy = receiverOnly ? 'receiver-only-dense-instanced' : 'default'
}

function cloneObjectForRepeatVariant(root: Object3D, repeatScaleU: number): Object3D {
  const clonedRoot = root.clone(true)
  clonedRoot.traverse((child) => {
    const mesh = child as Mesh
    if (!(mesh as any)?.isMesh || !mesh.material) {
      return
    }
    const variant = createWallRepeatScaleMaterialVariant(mesh.material, repeatScaleU)
    mesh.material = variant.shared ? mesh.material : variant.material
  })
  return clonedRoot
}

function normalizeImportedModelMaterial(material: Material): void {
  const typed = material as Material & { transparent?: boolean; alphaTest?: number }
  typed.transparent = false
  typed.alphaTest = IMPORTED_MODEL_ALPHA_TEST
}

function initializeInstancedMeshMorphTargets(mesh: InstancedMesh): void {
  const morphAttributes = mesh.geometry.morphAttributes
  const morphTargets = morphAttributes.position || morphAttributes.normal || morphAttributes.color || null
  if (!morphTargets || morphTargets.length === 0) {
    return
  }

  mesh.morphTargetInfluences = new Array(morphTargets.length).fill(0)
  mesh.morphTargetDictionary = {}
  for (let index = 0; index < morphTargets.length; index += 1) {
    const morphTarget = morphTargets[index]
    const morphTargetName = morphTarget?.name || String(index)
    mesh.morphTargetDictionary[morphTargetName] = index
  }
}

export function getOrCreateModelObjectRepeatVariant(
  sourceAssetId: string,
  variantAssetId: string,
  repeatScaleU: number,
): ModelInstanceGroup | null {
  const existing = modelObjectCache.get(variantAssetId)
  if (existing) {
    return mapEntryToGroup(existing)
  }
  const source = modelObjectCache.get(sourceAssetId)
  if (!source) {
    return null
  }

  const clonedObject = cloneObjectForRepeatVariant(source.object, repeatScaleU)
  const entry = buildModelAssetEntry(variantAssetId, clonedObject)
  modelObjectCache.set(variantAssetId, entry)

  const bucket = derivedAssetIdsBySource.get(sourceAssetId) ?? new Set<string>()
  if (!derivedAssetIdsBySource.has(sourceAssetId)) {
    derivedAssetIdsBySource.set(sourceAssetId, bucket)
  }
  bucket.add(variantAssetId)

  return mapEntryToGroup(entry)
}

export function getCachedModelObject(assetId: string): ModelInstanceGroup | null {
  const cached = modelObjectCache.get(assetId)
  if (cached) {
    modelObjectCache.delete(assetId)
    modelObjectCache.set(assetId, cached)
  }
  return cached ? mapEntryToGroup(cached) : null
}

/**
 * Best-effort GPU prewarm for cached model instance groups. Compiling materials
 * and instanced meshes ahead of their first visible frame moves shader
 * compilation and buffer upload out of the interactive render loop, avoiding
 * the one-frame hitch when a node's LOD model first appears.
 */
function precompileModelAssetEntry(renderer: WebGLRenderer, camera: Camera, entry: ModelAssetEntry): void {
  try {
    renderer.compile(entry.object, camera)
  } catch (error) {
    console.warn('[ModelObjectCache] Failed to precompile model object', entry.assetId, error)
  }
  for (const handle of entry.handles) {
    try {
      renderer.compile(handle.mesh, camera)
    } catch (error) {
      console.warn('[ModelObjectCache] Failed to precompile instanced mesh', entry.assetId, error)
    }
  }
}

export function precompileModelInstanceGroup(renderer: WebGLRenderer, camera: Camera): void {
  if (!renderer || typeof renderer.compile !== 'function') {
    return
  }
  modelObjectCache.forEach((entry) => {
    precompileModelAssetEntry(renderer, camera, entry)
  })
}

/**
 * Prewarm a single cached model group.
 *
 * Call this right after getOrLoadModelObject() resolves for assets that load
 * *after* the initial scene build (LOD switches, streaming). Their materials and
 * instance buffers have never been through the renderer, so the first frame they
 * become visible would otherwise pay synchronous shader compilation and buffer
 * uploads on the render main thread — the hitch players see when a node's LOD
 * model first appears.
 *
 * Safe to call with a null renderer/camera (before the render context exists) and
 * with an unknown assetId; both are no-ops.
 */
export function precompileModelObjectGroup(
  renderer: WebGLRenderer | null | undefined,
  camera: Camera | null | undefined,
  assetId: string,
): void {
  if (!renderer || !camera || typeof renderer.compile !== 'function') {
    return
  }
  const entry = modelObjectCache.get(assetId)
  if (!entry) {
    return
  }
  precompileModelAssetEntry(renderer, camera, entry)
}

export function getOrLoadModelObject(assetId: string, loader: LoaderFn): Promise<ModelInstanceGroup> {
  const cached = modelObjectCache.get(assetId)
  if (cached) {
    modelObjectCache.delete(assetId)
    modelObjectCache.set(assetId, cached)
    return Promise.resolve(mapEntryToGroup(cached))
  }

  const pending = pendingLoads.get(assetId)
  if (pending) {
    return pending.then(mapEntryToGroup)
  }

  const promise = loader()
    .then((object) => {
      const entry = buildModelAssetEntry(assetId, object)
      modelObjectCache.set(assetId, entry)
      pendingLoads.delete(assetId)
      return entry
    })
    .catch((error) => {
      pendingLoads.delete(assetId)
      throw error
    })

  pendingLoads.set(assetId, promise)
  return promise.then(mapEntryToGroup)
}

export function allocateModelInstance(assetId: string, nodeId: string): ModelInstanceBinding | null {
  return allocateModelInstanceBinding(assetId, nodeId, nodeId)
}

export function allocateModelInstanceBinding(assetId: string, bindingId: string, nodeId: string): ModelInstanceBinding | null {
  if (!bindingId || !nodeId) {
    return null
  }

  const existing = bindingsById.get(bindingId)
  if (existing) {
    if (existing.assetId === assetId && existing.nodeId === nodeId) {
      return existing
    }
    releaseModelInstanceBinding(bindingId)
  }

  const entry = modelObjectCache.get(assetId)
  if (!entry || !entry.handles.length) {
    return null
  }

  const slots: ModelInstanceBinding['slots'] = []

  for (const handle of entry.handles) {
    let index = handle.freeSlots.pop()
    if (index === undefined) {
      if (handle.nextIndex >= handle.capacity) {
        const expanded = expandInstancedMeshHandleCapacity(handle, handle.nextIndex + 1)
        if (!expanded) {
          console.warn(
            `Instanced mesh capacity reached for asset ${assetId} (capacity=${handle.capacity}, max=${modelObjectCacheConfig.maxInstanceCapacity})`,
          )
          slots.forEach(({ handleId, index: allocatedIndex }) => {
            const allocatedHandle = meshHandleLookup.get(handleId)
            if (!allocatedHandle) {
              return
            }
            allocatedHandle.bindingByIndex.delete(allocatedIndex)
            allocatedHandle.freeSlots.push(allocatedIndex)
            if (allocatedIndex === allocatedHandle.mesh.count - 1) {
              let nextCount = allocatedHandle.mesh.count - 1
              while (nextCount > 0 && !allocatedHandle.bindingByIndex.has(nextCount - 1)) {
                nextCount -= 1
              }
              if (allocatedHandle.mesh.count !== nextCount) {
                allocatedHandle.mesh.count = nextCount
                markInstancedBoundsDirty(allocatedHandle.mesh)
                syncInstancedMeshShadowPolicy(allocatedHandle)
              }
            }
          })
          return null
        }
      }
      index = handle.nextIndex
      handle.nextIndex += 1
    }
    handle.bindingByIndex.set(index, bindingId)
    const previousCount = handle.mesh.count
    handle.mesh.count = Math.max(handle.mesh.count, index + 1)
    if (handle.mesh.count !== previousCount) {
      markInstancedBoundsDirty(handle.mesh)
      syncInstancedMeshShadowPolicy(handle)
    }
    slots.push({ mesh: handle.mesh, handleId: handle.id, index })
  }

  const binding: ModelInstanceBinding = { assetId, nodeId, bindingId, slots }
  bindingsById.set(bindingId, binding)
  nodeIdByBindingId.set(bindingId, nodeId)
  const bucket = bindingIdsByNodeId.get(nodeId) ?? new Set<string>()
  bucket.add(bindingId)
  bindingIdsByNodeId.set(nodeId, bucket)
  return binding
}

export function getModelInstanceBindingsForNode(nodeId: string): ModelInstanceBinding[] {
  const bucket = bindingIdsByNodeId.get(nodeId)
  if (!bucket || bucket.size === 0) {
    return []
  }
  const result: ModelInstanceBinding[] = []
  bucket.forEach((bindingId) => {
    const binding = bindingsById.get(bindingId)
    if (binding) {
      result.push(binding)
    }
  })
  return result
}

export function releaseModelInstance(nodeId: string): void {
  releaseModelInstancesForNode(nodeId)
}

export function releaseModelInstancesForNode(nodeId: string): void {
  const bucket = bindingIdsByNodeId.get(nodeId)
  if (!bucket || bucket.size === 0) {
    return
  }
  Array.from(bucket.values()).forEach((bindingId) => {
    releaseModelInstanceBinding(bindingId)
  })
}

export function releaseModelInstanceBinding(bindingId: string): void {
  const binding = bindingsById.get(bindingId)
  if (!binding) {
    return
  }
  bindingsById.delete(bindingId)
  nodeIdByBindingId.delete(bindingId)

  const nodeBucket = bindingIdsByNodeId.get(binding.nodeId)
  if (nodeBucket) {
    nodeBucket.delete(bindingId)
    if (nodeBucket.size === 0) {
      bindingIdsByNodeId.delete(binding.nodeId)
    }
  }

  binding.slots.forEach(({ handleId, index }) => {
    const handle = meshHandleLookup.get(handleId)
    if (!handle) {
      return
    }
    const lastVisibleIndex = handle.mesh.count - 1
    handle.bindingByIndex.delete(index)

    let freedSlot = index

    if (lastVisibleIndex >= 0 && index !== lastVisibleIndex) {
      const movingBindingId = handle.bindingByIndex.get(lastVisibleIndex)
      if (movingBindingId) {
        handle.mesh.getMatrixAt(lastVisibleIndex, tempInstanceMatrix)
        handle.mesh.setMatrixAt(index, tempInstanceMatrix)
        handle.mesh.instanceMatrix.needsUpdate = true
        markInstancedBoundsDirty(handle.mesh)

        handle.bindingByIndex.set(index, movingBindingId)
        handle.bindingByIndex.delete(lastVisibleIndex)

        const movingBinding = bindingsById.get(movingBindingId)
        if (movingBinding) {
          const slot = movingBinding.slots.find(
            (entry) => entry.handleId === handleId && entry.index === lastVisibleIndex,
          )
          if (slot) {
            slot.index = index
          }
        }

        freedSlot = lastVisibleIndex
      }
    }

    handle.freeSlots.push(freedSlot)
    shrinkInstancedMeshCount(handle)
  })
}

export function getModelInstanceBinding(nodeId: string): ModelInstanceBinding | null {
  return bindingsById.get(nodeId) ?? null
}

export function updateModelInstanceMatrix(nodeId: string, matrix: Matrix4): void {
  const binding = bindingsById.get(nodeId)
  if (!binding) {
    return
  }
  binding.slots.forEach(({ mesh, index }) => {
    mesh.getMatrixAt(index, tempInstanceMatrix)
    if (matricesAlmostEqual(tempInstanceMatrix, matrix)) {
      return
    }
    mesh.setMatrixAt(index, matrix)
    mesh.instanceMatrix.needsUpdate = true
    markInstancedBoundsDirty(mesh)
  })
}

export function updateModelInstanceBindingMatrix(bindingId: string, matrix: Matrix4): void {
  const binding = bindingsById.get(bindingId)
  if (!binding) {
    return
  }
  binding.slots.forEach(({ mesh, index }) => {
    mesh.getMatrixAt(index, tempInstanceMatrix)
    if (matricesAlmostEqual(tempInstanceMatrix, matrix)) {
      return
    }
    mesh.setMatrixAt(index, matrix)
    mesh.instanceMatrix.needsUpdate = true
    markInstancedBoundsDirty(mesh)
  })
}

export function updateModelInstanceUvScaleU(nodeId: string, scaleU: number): void {
  void nodeId
  void scaleU
}

export function updateModelInstanceBindingUvScaleU(bindingId: string, scaleU: number): void {
  void bindingId
  void scaleU
}

export function getInstancedMeshes(): InstancedMesh[] {
  return Array.from(meshHandleLookup.values()).map((handle) => handle.mesh)
}

export function subscribeInstancedMeshes(listener: (mesh: InstancedMesh, assetId: string) => void): () => void {
  instancedMeshListeners.add(listener)
  modelObjectCache.forEach((entry) => {
    entry.handles.forEach((handle) => listener(handle.mesh, entry.assetId))
  })
  return () => {
    instancedMeshListeners.delete(listener)
  }
}

export function ensureInstancedMeshesRegistered(assetId: string): void {
  const entry = modelObjectCache.get(assetId)
  if (!entry) {
    return
  }
  entry.handles.forEach((handle) => {
    instancedMeshListeners.forEach((listener) => listener(handle.mesh, assetId))
  })
}

export function findNodeIdForInstance(mesh: InstancedMesh, instanceIndex: number): string | null {
  const handle = meshHandleLookup.get(mesh.userData?.instancingHandleId as string)
  if (!handle) {
    return null
  }
  const bindingId = handle.bindingByIndex.get(instanceIndex) ?? null
  if (!bindingId) {
    return null
  }
  return nodeIdByBindingId.get(bindingId) ?? null
}

export function findBindingIdForInstance(mesh: InstancedMesh, instanceIndex: number): string | null {
  const handle = meshHandleLookup.get(mesh.userData?.instancingHandleId as string)
  if (!handle) {
    return null
  }
  return handle.bindingByIndex.get(instanceIndex) ?? null
}

export function getModelInstanceBindingById(bindingId: string): ModelInstanceBinding | null {
  return bindingsById.get(bindingId) ?? null
}

export function invalidateModelObject(assetId: string): void {
  const entry = modelObjectCache.get(assetId)
  if (!entry) {
    return
  }

  entry.handles.forEach((handle) => {
    meshHandleLookup.delete(handle.id)
    handle.mesh.dispose()
  })

  modelObjectCache.delete(assetId)
  pendingLoads.delete(assetId)

  const derived = derivedAssetIdsBySource.get(assetId)
  if (derived && derived.size) {
    for (const derivedId of derived) {
      const derivedEntry = modelObjectCache.get(derivedId)
      if (!derivedEntry) {
        continue
      }
      derivedEntry.handles.forEach((handle) => {
        meshHandleLookup.delete(handle.id)
        handle.mesh.dispose()
      })
      modelObjectCache.delete(derivedId)
      pendingLoads.delete(derivedId)
    }
    derivedAssetIdsBySource.delete(assetId)
  }

  Array.from(bindingsById.values())
    .filter((binding) => binding.assetId === assetId)
    .forEach((binding) => {
      releaseModelInstanceBinding(binding.bindingId)
    })

  if (derived && derived.size) {
    Array.from(bindingsById.values())
      .filter((binding) => derived.has(binding.assetId))
      .forEach((binding) => {
        releaseModelInstanceBinding(binding.bindingId)
      })
  }
}

export function clearModelObjectCache(): void {
  modelObjectCache.forEach((entry) => {
    entry.handles.forEach((handle) => {
      handle.mesh.dispose()
    })
    disposeSparkObject(entry.object)
  })
  modelObjectCache.clear()
  pendingLoads.clear()
  bindingsById.clear()
  bindingIdsByNodeId.clear()
  nodeIdByBindingId.clear()
  meshHandleLookup.clear()
  derivedAssetIdsBySource.clear()
}

export interface ModelObjectCacheMemoryStats {
  entryCount: number
  boundEntryCount: number
  evictableEntryCount: number
  estimatedBytes: number
}

function estimateModelEntryBytes(entry: ModelAssetEntry): number {
  const geometries = new Set<BufferGeometry>()
  let bytes = 0
  entry.object.traverse((object) => {
    const mesh = object as Mesh & { isInstancedMesh?: boolean }
    if (!mesh.isMesh || !mesh.geometry || geometries.has(mesh.geometry)) {
      return
    }
    geometries.add(mesh.geometry)
    for (const attribute of Object.values(mesh.geometry.attributes)) {
      bytes += attribute?.array?.byteLength ?? 0
    }
    bytes += mesh.geometry.index?.array?.byteLength ?? 0
    if (mesh.isInstancedMesh) {
      bytes += (mesh as InstancedMesh).instanceMatrix?.array?.byteLength ?? 0
    }
  })
  return bytes
}

export function getModelObjectCacheMemoryStats(): ModelObjectCacheMemoryStats {
  const boundAssetIds = new Set(
    Array.from(bindingsById.values()).map((binding) => binding.assetId),
  )
  let estimatedBytes = 0
  let boundEntryCount = 0
  let evictableEntryCount = 0
  modelObjectCache.forEach((entry, assetId) => {
    estimatedBytes += estimateModelEntryBytes(entry)
    if (boundAssetIds.has(assetId)) {
      boundEntryCount += 1
    } else if (!pendingLoads.has(assetId)) {
      evictableEntryCount += 1
    }
  })
  return {
    entryCount: modelObjectCache.size,
    boundEntryCount,
    evictableEntryCount,
    estimatedBytes,
  }
}

/**
 * Releases unbound parsed model templates when their estimated geometry budget
 * is exceeded. Active instancing bindings are never touched; they are owned by
 * the mounted scene and are reclaimed when that scene is disposed.
 */
export function evictUnboundModelObjectCache(maxBytes: number): number {
  const budget = Number.isFinite(maxBytes) ? Math.max(0, maxBytes) : Number.POSITIVE_INFINITY
  const boundAssetIds = new Set(
    Array.from(bindingsById.values()).map((binding) => binding.assetId),
  )
  let retainedBytes = 0
  let evicted = 0
  const entries = Array.from(modelObjectCache.entries())
  for (const [assetId, entry] of entries) {
    const bytes = estimateModelEntryBytes(entry)
    if (boundAssetIds.has(assetId) || pendingLoads.has(assetId)) {
      retainedBytes += bytes
      continue
    }
    if (retainedBytes + bytes <= budget) {
      retainedBytes += bytes
      continue
    }
    invalidateModelObject(assetId)
    evicted += 1
  }
  return evicted
}

function mapEntryToGroup(entry: ModelAssetEntry): ModelInstanceGroup {
  if (entry.object.userData?.__harmonySparkSplat === true && entry.boundingBox.isEmpty()) {
    const splatBounds = getSparkSplatBounds(entry.object)
    if (splatBounds) {
      entry.boundingBox.copy(splatBounds)
      entry.radius = splatBounds.getSize(new Vector3()).length() * 0.5
    }
  }
  return {
    assetId: entry.assetId,
    object: entry.object,
    boundingBox: entry.boundingBox.clone(),
    radius: entry.radius,
    meshes: entry.handles.map((handle) => handle.mesh),
    hasSkinnedMesh: entry.hasSkinnedMesh,
    hasAnimations: entry.hasAnimations,
    staticInstancingEligible: entry.staticInstancingEligible,
    animationClipNames: [...entry.animationClipNames],
  }
}

function inspectModelAnimations(root: Object3D): {
  hasAnimations: boolean
  animationClipNames: string[]
} {
  const names: string[] = []
  const seen = new Set<string>()
  let hasAnimations = false
  const appendName = (value: unknown) => {
    if (typeof value !== 'string') {
      return
    }
    const normalized = value.trim()
    if (!normalized || seen.has(normalized)) {
      return
    }
    seen.add(normalized)
    names.push(normalized)
  }

  root.traverse((child) => {
    const animations = (child as unknown as { animations?: AnimationClip[] })?.animations
    if (Array.isArray(animations) && animations.length) {
      hasAnimations = true
      animations.forEach((clip) => appendName(clip?.name))
    }
    const userDataNames = child.userData?.__animations
    if (Array.isArray(userDataNames) && userDataNames.length) {
      hasAnimations = true
      userDataNames.forEach(appendName)
    }
  })
  return {
    hasAnimations,
    animationClipNames: names,
  }
}

function buildModelAssetEntry(assetId: string, prepared: Object3D): ModelAssetEntry {
  prepared.updateMatrixWorld(true)
  if (prepared.userData?.__harmonySparkSplat === true) {
    const splatBounds = getSparkSplatBounds(prepared) ?? new Box3().makeEmpty()
    return {
      assetId,
      object: prepared,
      boundingBox: splatBounds,
      radius: splatBounds.isEmpty() ? 0 : splatBounds.getSize(new Vector3()).length() * 0.5,
      handles: [],
      meshes: [],
      hasSkinnedMesh: false,
      hasAnimations: false,
      staticInstancingEligible: false,
      animationClipNames: [],
    }
  }
  let hasSkinnedMesh = false
  prepared.traverse((child) => {
    if ((child as Mesh & { isSkinnedMesh?: boolean }).isSkinnedMesh === true) {
      hasSkinnedMesh = true
    }
  })
  const { hasAnimations, animationClipNames } = inspectModelAnimations(prepared)
  const staticInstancingEligible = !hasSkinnedMesh && !hasAnimations
  const submeshes = staticInstancingEligible ? extractSubmeshes(prepared) : []
  const objectBounds = new Box3().setFromObject(prepared)
  const boundingBox = objectBounds.isEmpty()
    ? computeParsedSubmeshBounds(submeshes)
    : objectBounds
  const radius = boundingBox.getSize(new Vector3()).length() * 0.5

  const initialCapacity = modelObjectCacheConfig.defaultInstanceCapacity

  const handles = submeshes.map((submesh, index) => {
    const mesh = new InstancedMesh(submesh.geometry, submesh.material, initialCapacity)
    mesh.name = `Instanced:${assetId}:${index}`
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.count = 0
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = true
    initializeInstancedMeshMorphTargets(mesh)
    const handleId = `${assetId}:${index}:${mesh.uuid}`
    mesh.userData.assetId = assetId
    mesh.userData.instancingHandleId = handleId

    const handle: InstancedMeshHandle = {
      id: handleId,
      mesh,
      radius,
      capacity: initialCapacity,
      nextIndex: 0,
      freeSlots: [],
      bindingByIndex: new Map(),
    }
    meshHandleLookup.set(handle.id, handle)
    syncInstancedMeshShadowPolicy(handle)

    if (Array.isArray(submesh.material)) {
      submesh.material.forEach((entry) => {
        if (entry) {
          ensureWallMaterialRepeatWrapU(entry)
        }
      })
    } else if (submesh.material) {
      ensureWallMaterialRepeatWrapU(submesh.material)
    }

    instancedMeshListeners.forEach((listener) => listener(mesh, assetId))
    return handle
  })

  return {
    assetId,
    object: prepared,
    boundingBox,
    radius,
    handles,
    meshes: handles.map((handle) => handle.mesh),
    hasSkinnedMesh,
    hasAnimations,
    staticInstancingEligible,
    animationClipNames,
  }
}

function expandInstancedMeshHandleCapacity(handle: InstancedMeshHandle, minCapacity: number): boolean {
  if (handle.capacity >= minCapacity) {
    return true
  }

  const expandedCapacity = computeExpandedInstanceCapacity(handle.capacity, minCapacity)
  if (expandedCapacity <= 0) {
    return false
  }

  resizeInstancedMesh(handle.mesh, expandedCapacity)
  handle.capacity = expandedCapacity
  return true
}

function computeExpandedInstanceCapacity(current: number, minRequired: number): number {
  const maxCapacity = modelObjectCacheConfig.maxInstanceCapacity
  if (minRequired > maxCapacity) {
    return 0
  }

  let next = Math.max(1, current)
  const growthFactor = modelObjectCacheConfig.capacityGrowthFactor
  while (next < minRequired && next < maxCapacity) {
    next = Math.min(maxCapacity, Math.ceil(next * growthFactor))
    if (next === maxCapacity) {
      break
    }
  }

  return next >= minRequired ? next : 0
}

function resizeInstancedMesh(mesh: InstancedMesh, capacity: number): void {
  const oldMatrixAttr = mesh.instanceMatrix
  const oldMatrixArray = oldMatrixAttr.array as Float32Array
  const newMatrixArray = new Float32Array(capacity * 16)
  newMatrixArray.set(oldMatrixArray.subarray(0, Math.min(oldMatrixArray.length, newMatrixArray.length)))

  const newMatrixAttr = new InstancedBufferAttribute(newMatrixArray, 16)
  newMatrixAttr.setUsage(oldMatrixAttr.usage)
  mesh.instanceMatrix = newMatrixAttr
  mesh.geometry.setAttribute('instanceMatrix', newMatrixAttr)
  mesh.instanceMatrix.needsUpdate = true

  if (mesh.instanceColor) {
    const oldColorAttr = mesh.instanceColor
    const oldColorArray = oldColorAttr.array as Float32Array
    const newColorArray = new Float32Array(capacity * 3)
    newColorArray.set(oldColorArray.subarray(0, Math.min(oldColorArray.length, newColorArray.length)))
    const newColorAttr = new InstancedBufferAttribute(newColorArray, 3)
    newColorAttr.setUsage(oldColorAttr.usage)
    mesh.instanceColor = newColorAttr
    mesh.geometry.setAttribute('instanceColor', newColorAttr)
    mesh.instanceColor.needsUpdate = true
  }

}

function extractSubmeshes(root: Object3D): ParsedSubmesh[] {
  const submeshes: ParsedSubmesh[] = []

  const rootInverse = new Matrix4().copy(root.matrixWorld).invert()

  root.traverse((child: Object3D) => {
    const mesh = child as Mesh
    if (!(mesh as any)?.isMesh) {
      return
    }
    if ((mesh as Mesh & { isSkinnedMesh?: boolean }).isSkinnedMesh === true) {
      return
    }
    if (!mesh.geometry) {
      return
    }

    const localGeometry = mesh.geometry.clone()
    const relativeMatrix = tempMatrix.copy(mesh.matrixWorld).premultiply(rootInverse)
    localGeometry.applyMatrix4(relativeMatrix)
    localGeometry.computeBoundingBox()
    localGeometry.computeBoundingSphere()

    const material = mesh.material
    const isMergeable = !Array.isArray(material)
    if (isMergeable) {
      const resolvedMaterial = material as Material
      const clonedMaterial = resolvedMaterial.clone()
      normalizeImportedModelMaterial(clonedMaterial)
      submeshes.push({
        key: mesh.uuid,
        geometry: localGeometry,
        material: clonedMaterial,
      })
      return
    }

    const clonedMaterials = material
      .map((entry) => {
        if (!entry) {
          return null
        }
        const cloned = entry.clone ? entry.clone() : entry
        normalizeImportedModelMaterial(cloned)
        return cloned
      })
      .filter((entry): entry is Material => Boolean(entry))
    if (!clonedMaterials.length) {
      return
    }
    submeshes.push({
      key: `${mesh.uuid}`,
      geometry: localGeometry,
      material: clonedMaterials,
    })
  })

  return submeshes
}

function shrinkInstancedMeshCount(handle: InstancedMeshHandle): void {
  let nextCount = handle.mesh.count
  while (nextCount > 0 && !handle.bindingByIndex.has(nextCount - 1)) {
    nextCount -= 1
  }
  if (nextCount !== handle.mesh.count) {
    handle.mesh.count = nextCount
    markInstancedBoundsDirty(handle.mesh)
    syncInstancedMeshShadowPolicy(handle)
  }
}
