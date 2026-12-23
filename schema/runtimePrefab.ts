import type { SceneAssetRegistryEntry, SceneJsonExportDocument, SceneNode } from './core'
import {
  BOUNDARY_WALL_COMPONENT_TYPE,
  GROUND_ANCHOR_COMPONENT_TYPE,
  MODEL_COLLISION_COMPONENT_TYPE,
  RIGIDBODY_COMPONENT_TYPE,
  VEHICLE_COMPONENT_TYPE,
  createGroundAnchorComponentState,
} from './components'

export interface NodePrefabData {
  formatVersion: number
  name: string
  root: SceneNode
  assetRegistry?: Record<string, SceneAssetRegistryEntry>
  physicsRelevant?: boolean
}

export interface RuntimePrefabCloneResult {
  root: SceneNode
  idMap: Map<string, string>
}

let runtimePrefabIdCounter = 0

function createRuntimePrefabId(prefix: string): string {
  runtimePrefabIdCounter += 1
  return `${prefix}_${Date.now().toString(36)}_${runtimePrefabIdCounter.toString(36)}`
}

function deepCloneNode<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizePrefabName(value: string | null | undefined): string {
  if (typeof value !== 'string') {
    return 'Runtime Prefab'
  }
  const trimmed = value.trim()
  return trimmed.length ? trimmed : 'Runtime Prefab'
}

function hasPhysicsRelevantPrefabNode(node: SceneNode | null | undefined): boolean {
  if (!node) {
    return false
  }
  const components = node.components && typeof node.components === 'object'
    ? (node.components as Record<string, unknown>)
    : null
  if (components) {
    if (BOUNDARY_WALL_COMPONENT_TYPE in components) {
      return true
    }
    if (RIGIDBODY_COMPONENT_TYPE in components) {
      return true
    }
    if (VEHICLE_COMPONENT_TYPE in components) {
      return true
    }
    if (MODEL_COLLISION_COMPONENT_TYPE in components) {
      return true
    }
  }
  if (node.dynamicMesh && typeof node.dynamicMesh === 'object') {
    const meshType = (node.dynamicMesh as { type?: unknown }).type
    if (meshType === 'ModelCollision') {
      return true
    }
  }
  if (Array.isArray(node.children)) {
    return node.children.some((child) => hasPhysicsRelevantPrefabNode(child))
  }
  return false
}

function remapNodeReferenceValue(key: string, value: unknown, idMap: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') {
    if (key === 'nodeId' || key.endsWith('NodeId')) {
      return idMap.get(value) ?? value
    }
    return value
  }
  if (Array.isArray(value)) {
    if (key === 'nodeIds' || key.endsWith('NodeIds')) {
      return value.map((entry) => (typeof entry === 'string' ? (idMap.get(entry) ?? entry) : entry))
    }
    return value.map((entry) => remapNodeReferences(entry, idMap))
  }
  return remapNodeReferences(value, idMap)
}

function remapNodeReferences(value: unknown, idMap: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => remapNodeReferences(entry, idMap))
  }
  if (!isRecord(value)) {
    return value
  }
  const next: Record<string, unknown> = {}
  Object.entries(value).forEach(([key, entry]) => {
    next[key] = remapNodeReferenceValue(key, entry, idMap)
  })
  return next
}

function ensureGroundAnchorForVehicleNodes(node: SceneNode): void {
  if (!node || typeof node !== 'object') {
    return
  }

  const components = node.components && typeof node.components === 'object'
    ? (node.components as Record<string, unknown>)
    : null
  const hasVehicleComponent = Boolean(components && VEHICLE_COMPONENT_TYPE in components)
  const hasGroundAnchorComponent = Boolean(components && GROUND_ANCHOR_COMPONENT_TYPE in components)

  if (hasVehicleComponent && !hasGroundAnchorComponent) {
    node.components = {
      ...(node.components && typeof node.components === 'object' ? node.components : {}),
      [GROUND_ANCHOR_COMPONENT_TYPE]: createGroundAnchorComponentState(node),
    }
  }

  if (Array.isArray(node.children)) {
    node.children.forEach((child) => ensureGroundAnchorForVehicleNodes(child))
  }
}

function remapRuntimeNodeIds(node: SceneNode, idMap: Map<string, string>): void {
  const nextNodeId = createRuntimePrefabId('runtime_node')
  idMap.set(node.id, nextNodeId)
  node.id = nextNodeId

  if (Array.isArray(node.children)) {
    node.children.forEach((child) => remapRuntimeNodeIds(child, idMap))
  }
}

function remapRuntimeNodeComponents(node: SceneNode, idMap: Map<string, string>): void {
  if (node.components && typeof node.components === 'object') {
    Object.entries(node.components).forEach(([componentType, componentState]) => {
      if (!componentState || typeof componentState !== 'object') {
        return
      }
      const typedState = componentState as Record<string, unknown>
      if (typeof typedState.id === 'string') {
        typedState.id = createRuntimePrefabId(`runtime_component_${componentType}`)
      }
      if (typedState.props && typeof typedState.props === 'object') {
        typedState.props = remapNodeReferences(typedState.props, idMap)
      }
      if (typedState.metadata && typeof typedState.metadata === 'object') {
        typedState.metadata = remapNodeReferences(typedState.metadata, idMap)
      }
    })
  }

  if (Array.isArray(node.children)) {
    node.children.forEach((child) => remapRuntimeNodeComponents(child, idMap))
  }
}

function applyRuntimeReferenceRemap(node: SceneNode, idMap: ReadonlyMap<string, string>): void {
  if (node.components && typeof node.components === 'object') {
    Object.values(node.components).forEach((componentState) => {
      if (!componentState || typeof componentState !== 'object') {
        return
      }
      const typedState = componentState as Record<string, unknown>
      if (typedState.props && typeof typedState.props === 'object') {
        typedState.props = remapNodeReferences(typedState.props, idMap)
      }
      if (typedState.metadata && typeof typedState.metadata === 'object') {
        typedState.metadata = remapNodeReferences(typedState.metadata, idMap)
      }
    })
  }

  if (Array.isArray(node.children)) {
    node.children.forEach((child) => applyRuntimeReferenceRemap(child, idMap))
  }
}

function collectNodesWithComponentType(root: SceneNode, componentType: string): SceneNode[] {
  const result: SceneNode[] = []
  const visit = (node: SceneNode): void => {
    const components = node.components && typeof node.components === 'object'
      ? node.components as Record<string, unknown>
      : null
    if (components && componentType in components) {
      result.push(node)
    }
    if (Array.isArray(node.children)) {
      node.children.forEach(visit)
    }
  }
  visit(root)
  return result
}

/**
 * Builds the reference map needed when a placed actor is replaced by a
 * controllable prefab. The replacement is cloned with fresh runtime ids, so
 * authored behavior references to the old actor and its animation node must
 * follow it to the equivalent nodes in the replacement subtree.
 */
export function createRuntimeReplacementNodeReferenceMap(
  previousRoot: SceneNode,
  replacementRoot: SceneNode,
): Map<string, string> {
  const idMap = new Map<string, string>()
  if (previousRoot.id !== replacementRoot.id) {
    idMap.set(previousRoot.id, replacementRoot.id)
  }

  const previousAnimationNodes = collectNodesWithComponentType(previousRoot, 'animationComponent')
    .filter((node) => node.id !== previousRoot.id)
  const replacementAnimationNodes = collectNodesWithComponentType(replacementRoot, 'animationComponent')
    .filter((node) => node.id !== replacementRoot.id)
  previousAnimationNodes.forEach((node, index) => {
    const replacement = replacementAnimationNodes[index]
    if (replacement && node.id !== replacement.id) {
      idMap.set(node.id, replacement.id)
    }
  })
  return idMap
}

/**
 * Rewrites node-id fields in scene components without touching component,
 * node, or asset ids. Used after replacing a runtime actor subtree.
 */
export function remapSceneNodeReferences(
  nodes: SceneNode[] | null | undefined,
  idMap: ReadonlyMap<string, string>,
): void {
  if (!Array.isArray(nodes) || idMap.size === 0) {
    return
  }
  nodes.forEach((node) => applyRuntimeReferenceRemap(node, idMap))
}

export function parseRuntimePrefabData(raw: string): NodePrefabData {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`Invalid runtime prefab JSON: ${(error as Error).message}`)
  }
  if (!isRecord(parsed)) {
    throw new Error('Invalid runtime prefab payload')
  }
  const candidate = parsed as Partial<NodePrefabData>
  if (!candidate.root || typeof candidate.root !== 'object') {
    throw new Error('Runtime prefab is missing a root node')
  }
  return {
    formatVersion: typeof candidate.formatVersion === 'number' ? candidate.formatVersion : 1,
    name: normalizePrefabName(candidate.name),
    root: deepCloneNode(candidate.root),
    assetRegistry: isRecord(candidate.assetRegistry)
      ? (deepCloneNode(candidate.assetRegistry) as Record<string, SceneAssetRegistryEntry>)
      : undefined,
    physicsRelevant: hasPhysicsRelevantPrefabNode(candidate.root),
  }
}

export function cloneRuntimePrefabNode(prefab: NodePrefabData): RuntimePrefabCloneResult {
  const root = deepCloneNode(prefab.root)
  const idMap = new Map<string, string>()
  remapRuntimeNodeIds(root, idMap)
  ensureGroundAnchorForVehicleNodes(root)
  remapRuntimeNodeComponents(root, idMap)
  applyRuntimeReferenceRemap(root, idMap)
  return { root, idMap }
}

export function createRuntimePrefabDocument(
  prefab: NodePrefabData,
  root: SceneNode,
): SceneJsonExportDocument {
  const timestamp = new Date().toISOString()
  return {
    id: createRuntimePrefabId('runtime_prefab_document'),
    name: normalizePrefabName(prefab.name),
    createdAt: timestamp,
    updatedAt: timestamp,
    nodes: [root],
    assetRegistry: prefab.assetRegistry ? deepCloneNode(prefab.assetRegistry) : undefined,
  }
}
