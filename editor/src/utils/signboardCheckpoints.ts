import type { SceneNode, SceneNodeComponentState } from '@schema/core'
import {
  SIGNBOARD_COMPONENT_TYPE,
  type SignboardComponentProps,
} from '@schema/components'

export interface SignboardCheckpointEntry {
  nodeId: string
  componentId: string
  nodeName: string
  displayName: string
  path: string
  enabled: boolean
}

function resolveNodeName(node: SceneNode): string {
  const name = typeof node.name === 'string' ? node.name.trim() : ''
  return name || node.id
}

function resolveDisplayName(node: SceneNode, props: Partial<SignboardComponentProps> | undefined): string {
  const label = typeof props?.label === 'string' ? props.label.trim() : ''
  return label || resolveNodeName(node)
}

/**
 * Returns Signboard nodes in the same depth-first order as the Hierarchy.
 * Disabled components remain visible because they can still be configured.
 */
export function collectSignboardCheckpoints(nodes: readonly SceneNode[]): SignboardCheckpointEntry[] {
  const entries: SignboardCheckpointEntry[] = []

  const visit = (node: SceneNode, ancestors: string[]) => {
    const component = node.components?.[SIGNBOARD_COMPONENT_TYPE] as
      | SceneNodeComponentState<SignboardComponentProps>
      | undefined

    if (component) {
      const nodeName = resolveNodeName(node)
      entries.push({
        nodeId: node.id,
        componentId: component.id,
        nodeName,
        displayName: resolveDisplayName(node, component.props),
        path: ancestors.length ? ancestors.join(' / ') : '场景根节点',
        enabled: component.enabled !== false,
      })
    }

    if (!node.children?.length) {
      return
    }

    const nextAncestors = [...ancestors, resolveNodeName(node)]
    for (const child of node.children) {
      visit(child, nextAncestors)
    }
  }

  for (const node of nodes) {
    visit(node, [])
  }

  return entries
}
