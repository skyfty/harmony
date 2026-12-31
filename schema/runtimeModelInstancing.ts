import type { SceneNode, SceneNodeComponentState } from './core'
import { ANIMATION_COMPONENT_TYPE } from './components/definitions/animationComponent'
import { SKIN_COMPONENT_TYPE } from './components/definitions/skinComponent'
import { GENERAL_MESH_COMPONENT_TYPE } from './components/definitions/generalMeshComponent'
import { HOUSE_RIG_COMPONENT_TYPE } from './houseRig/types'
import { PROCEDURAL_LANDSCAPE_COMPONENT_TYPE } from './components/definitions/proceduralLandscapeComponent'
import { VEHICLE_COMPONENT_TYPE } from './components/definitions/vehicleComponent'
import { clampSceneNodeInstanceLayout, resolveInstanceLayoutTemplateAssetId } from './instanceLayout'

const directRenderAssetIds = new Set<string>()

/** RAD splats are Object3D sources and cannot be represented by InstancedMesh handles. */
export function markRuntimeDirectRenderAsset(assetId: string): void {
  if (assetId) {
    directRenderAssetIds.add(assetId)
  }
}

const FORCE_REAL_MODEL_INSTANCING = Symbol('harmony.forceRealModelInstancing')

type RuntimeModelInstancingPolicyNode = SceneNode & {
  [FORCE_REAL_MODEL_INSTANCING]?: boolean
}

function isSceneNodeComponentState(value: unknown): value is SceneNodeComponentState<unknown> {
  return typeof value === 'object' && value !== null && 'enabled' in value
}

export function hasEnabledAnimationComponent(node: SceneNode | null | undefined): boolean {
  if (!node?.components) {
    return false
  }
  const component = node.components[ANIMATION_COMPONENT_TYPE]
  if (!isSceneNodeComponentState(component)) {
    return false
  }
  return component.enabled !== false
}

export function hasEnabledSkinComponent(node: SceneNode | null | undefined): boolean {
  if (!node?.components) {
    return false
  }
  const component = node.components[SKIN_COMPONENT_TYPE]
  if (!isSceneNodeComponentState(component)) {
    return false
  }
  return component.enabled !== false
}

export function hasEnabledProceduralLandscapeComponent(node: SceneNode | null | undefined): boolean {
  if (!node?.components) {
    return false
  }
  const component = node.components[PROCEDURAL_LANDSCAPE_COMPONENT_TYPE]
  if (!isSceneNodeComponentState(component)) {
    return false
  }
  return component.enabled !== false
}

export function hasEnabledVehicleComponent(node: SceneNode | null | undefined): boolean {
  if (!node?.components) {
    return false
  }
  const component = node.components[VEHICLE_COMPONENT_TYPE]
  return isSceneNodeComponentState(component) && component.enabled !== false
}

export function hasEnabledHouseRigComponent(node: SceneNode | null | undefined): boolean {
  if (!node?.components) {
    return false
  }
  const component = node.components[HOUSE_RIG_COMPONENT_TYPE]
  return isSceneNodeComponentState(component) && component.enabled !== false
}

/**
 * Recomputes runtime-only model instancing policy. Every descendant of an
 * enabled Vehicle node must use real Object3D meshes so vehicle bounds, wheel
 * transforms and physics bindings observe the same renderable geometry.
 */
export function refreshRuntimeModelInstancingPolicy(
  nodes: SceneNode[] | null | undefined,
): Set<string> {
  const realMeshNodeIds = new Set<string>()
  if (!Array.isArray(nodes) || !nodes.length) {
    return realMeshNodeIds
  }
  const stack: Array<{ node: SceneNode; insideVehicle: boolean }> = nodes.map((node) => ({
    node,
    insideVehicle: false,
  }))
  while (stack.length) {
    const entry = stack.pop()
    if (!entry) {
      continue
    }
    const { node } = entry
    const insideVehicle = entry.insideVehicle || hasEnabledVehicleComponent(node)
    const policyNode = node as RuntimeModelInstancingPolicyNode
    if (insideVehicle) {
      policyNode[FORCE_REAL_MODEL_INSTANCING] = true
      realMeshNodeIds.add(node.id)
    } else {
      delete policyNode[FORCE_REAL_MODEL_INSTANCING]
    }
    if (Array.isArray(node.children) && node.children.length) {
      node.children.forEach((child) => {
        if (child) {
          stack.push({ node: child, insideVehicle })
        }
      })
    }
  }
  return realMeshNodeIds
}

export function canNodeUseRuntimeModelInstancing(node: SceneNode | null | undefined): boolean {
  if (!node) {
    return false
  }
  if ((node as RuntimeModelInstancingPolicyNode)[FORCE_REAL_MODEL_INSTANCING] === true) {
    return false
  }
  if (typeof node.sourceAssetId === 'string' && (
    directRenderAssetIds.has(node.sourceAssetId.trim())
    || /\.rad(?:[?#]|$)/i.test(node.sourceAssetId.trim())
  )) {
    return false
  }

  // Expanded imported model nodes render one asset node each through the
  // regular Object3D path. Routing them through the shared InstancedMesh cache
  // would render the whole source model (at the wrong local transform) instead
  // of the single asset node the scene node represents.
  const objectPath = node.importMetadata?.objectPath
  if (Array.isArray(objectPath) && objectPath.length > 0) {
    return false
  }
  // Expanded roots with surviving child nodes need their per-child overrides
  // patched onto the real asset clone. A root with no children left after
  // export pruning has nothing to patch and can use the shared instanced model.
  if (
    node.importChildrenExpanded === true
    && Array.isArray(node.children)
    && node.children.length > 0
  ) {
    return false
  }

  // Imported GLB model nodes share their materials through the cached
  // InstancedMesh handles. Once a node has an explicit material override,
  // rendering it through those handles would mutate every node using the
  // same source asset. Keep the node on the regular Object3D path so its
  // material state is isolated to that node.
  const isImportedModelOverrideNode = Boolean(
    node.nodeType === 'Group'
      && typeof node.sourceAssetId === 'string'
      && node.sourceAssetId.trim().length > 0
      && !node.dynamicMesh,
  )
  if (isImportedModelOverrideNode && Array.isArray(node.materials) && node.materials.length > 0) {
    return false
  }

  const generalMesh = node.components?.[GENERAL_MESH_COMPONENT_TYPE]
  const hasEnabledGeneralMesh = Boolean(generalMesh && generalMesh.enabled !== false)
  // The procedural landscape samples the node's own mesh geometry and injects
  // surface materials; both require a real Object3D instead of the shared
  // InstancedMesh proxy (which owns no meshes and only carries a box pick proxy).
  return !hasEnabledAnimationComponent(node)
    && !hasEnabledSkinComponent(node)
    && !hasEnabledGeneralMesh
    && !hasEnabledHouseRigComponent(node)
    && !hasEnabledProceduralLandscapeComponent(node)
}

/**
 * Resolves deferred instancing candidates without relying on the viewer's
 * global node index, which is mounted after lazy placeholders are registered.
 */
export function collectDeferredRuntimeModelInstancingNodeIds(
  nodes: SceneNode[] | null | undefined,
  candidateNodeIds: ReadonlySet<string> | null | undefined,
  excludedNodeIds: ReadonlySet<string> | null | undefined = null,
): Set<string> {
  const result = new Set<string>()
  if (!Array.isArray(nodes) || !candidateNodeIds?.size) {
    return result
  }
  const nodesById = new Map<string, SceneNode>()
  const stack = [...nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }
    if (typeof node.id === 'string' && node.id) {
      nodesById.set(node.id, node)
    }
    if (Array.isArray(node.children) && node.children.length) {
      stack.push(...node.children)
    }
  }
  candidateNodeIds.forEach((nodeId) => {
    if (excludedNodeIds?.has(nodeId)) {
      return
    }
    if (canNodeUseRuntimeModelInstancing(nodesById.get(nodeId))) {
      result.add(nodeId)
    }
  })
  return result
}

export function collectRuntimeModelNodesByAssetId(
  nodes: SceneNode[] | null | undefined,
): Map<string, SceneNode[]> {
  const map = new Map<string, SceneNode[]>()
  if (!Array.isArray(nodes) || !nodes.length) {
    return map
  }
  refreshRuntimeModelInstancingPolicy(nodes)

  const ensureNodeAssetId = (assetId: string, node: SceneNode): void => {
    const normalized = assetId.trim()
    if (!normalized) {
      return
    }
    if (!map.has(normalized)) {
      map.set(normalized, [])
    }
    map.get(normalized)!.push(node)
  }

  const stack: SceneNode[] = [...nodes]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      continue
    }

    if (canNodeUseRuntimeModelInstancing(node)) {
      const rawLayout = (node as { instanceLayout?: unknown }).instanceLayout
      const layout = rawLayout
        ? clampSceneNodeInstanceLayout(rawLayout)
        : { mode: 'single' as const, templateAssetId: null }
      const runtimeAssetId = resolveInstanceLayoutTemplateAssetId(layout, node.sourceAssetId ?? null)
      if (runtimeAssetId) {
        ensureNodeAssetId(runtimeAssetId, node)
      }
    } else if (typeof node.sourceAssetId === 'string' && node.sourceAssetId.trim().length > 0) {
      ensureNodeAssetId(node.sourceAssetId, node)
    }

    if (Array.isArray(node.children) && node.children.length) {
      stack.push(...node.children)
    }
  }

  return map
}
