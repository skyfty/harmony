import { describe, expect, it } from 'vitest'

import type { SceneNode, SceneNodeComponentState } from '@schema/core'
import {
  SIGNBOARD_COMPONENT_TYPE,
  type SignboardComponentProps,
} from '@schema/components'
import { collectSignboardCheckpoints } from '../signboardCheckpoints'

function createNode(
  id: string,
  name: string,
  signboard?: { enabled?: boolean; label?: string },
  children?: SceneNode[],
): SceneNode {
  return {
    id,
    name,
    nodeType: 'Group',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    components: signboard
      ? {
          [SIGNBOARD_COMPONENT_TYPE]: {
            id: `component-${id}`,
            type: SIGNBOARD_COMPONENT_TYPE,
            enabled: signboard.enabled ?? true,
            props: {
              label: signboard.label ?? '',
              showLabel: true,
              showDistance: true,
              showPunchBadge: true,
              showDirectionGuidance: true,
              hideWhenNotVisible: true,
              nearHideDistance: 0,
              directionGuidanceMinDistance: 10,
            },
          } as SceneNodeComponentState<SignboardComponentProps>,
        }
      : undefined,
    children,
  }
}

describe('collectSignboardCheckpoints', () => {
  it('collects direct and nested Signboards in Hierarchy order, including disabled components', () => {
    const nodes: SceneNode[] = [
      createNode('root-signboard', 'Root Signboard', { enabled: false }, [
        createNode('ordinary', 'Ordinary', undefined, [
          createNode('nested', 'Nested Signboard', { label: '  Lookout  ' }),
        ]),
      ]),
      createNode('second', 'Second Signboard', {}),
    ]

    expect(collectSignboardCheckpoints(nodes)).toEqual([
      {
        nodeId: 'root-signboard',
        componentId: 'component-root-signboard',
        nodeName: 'Root Signboard',
        displayName: 'Root Signboard',
        path: '场景根节点',
        enabled: false,
      },
      {
        nodeId: 'nested',
        componentId: 'component-nested',
        nodeName: 'Nested Signboard',
        displayName: 'Lookout',
        path: 'Root Signboard / Ordinary',
        enabled: true,
      },
      {
        nodeId: 'second',
        componentId: 'component-second',
        nodeName: 'Second Signboard',
        displayName: 'Second Signboard',
        path: '场景根节点',
        enabled: true,
      },
    ])
  })

  it('ignores nodes without a Signboard component', () => {
    expect(collectSignboardCheckpoints([
      createNode('group', 'Group', undefined, [createNode('child', 'Child')]),
    ])).toEqual([])
  })
})
