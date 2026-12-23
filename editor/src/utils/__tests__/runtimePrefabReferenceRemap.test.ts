import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  createRuntimeReplacementNodeReferenceMap,
  remapSceneNodeReferences,
} from '@schema/runtimePrefab'

function createActorNode(rootId: string, animationId: string): SceneNode {
  return {
    id: rootId,
    name: 'Actor',
    nodeType: 'Group',
    children: [{
      id: animationId,
      name: 'Actor visual',
      nodeType: 'Group',
      components: {
        animationComponent: {
          id: `${animationId}-animation`,
          type: 'animationComponent',
          enabled: true,
          props: { defaultClipName: 'Idle' },
        },
      },
    }],
  } as SceneNode
}

describe('runtime prefab replacement references', () => {
  it('redirects actor, animation, and nested behavior references to the replacement subtree', () => {
    const previousActor = createActorNode('old-actor', 'old-animation')
    const replacementActor = createActorNode('runtime_actor', 'runtime_animation')
    const trigger = {
      id: 'sit-trigger',
      name: 'Sit trigger',
      nodeType: 'Empty',
      components: {
        behavior: {
          id: 'behavior-component',
          type: 'behavior',
          enabled: true,
          props: {
            behaviors: [
              {
                id: 'play-sit',
                script: {
                  type: 'playAnimation',
                  params: {
                    targetNodeId: 'old-animation',
                    clipName: 'SitDown',
                  },
                },
              },
              {
                id: 'look-at-actor',
                script: {
                  type: 'cameraShot',
                  params: {
                    keyframes: [{ lookAtNodeId: 'old-actor' }],
                  },
                },
              },
              {
                id: 'lock-and-exit',
                script: {
                  type: 'lockCharacterAndMove',
                  params: {
                    targetNodeId: 'exit-anchor',
                    releaseAnimationTargetNodeId: 'old-animation',
                  },
                },
              },
            ],
          },
        },
      },
    } as unknown as SceneNode

    const referenceMap = createRuntimeReplacementNodeReferenceMap(previousActor, replacementActor)
    const documentNodes = [replacementActor, trigger]
    remapSceneNodeReferences(documentNodes, referenceMap)

    const params = (trigger.components?.behavior as { props: { behaviors: Array<{ script: { params: Record<string, unknown> } }> } })
      .props.behaviors.map((behavior) => behavior.script.params)
    expect(params[0]?.targetNodeId).toBe('runtime_animation')
    expect((params[1]?.keyframes as Array<{ lookAtNodeId: string }>)[0]?.lookAtNodeId).toBe('runtime_actor')
    expect(params[2]).toMatchObject({
      targetNodeId: 'exit-anchor',
      releaseAnimationTargetNodeId: 'runtime_animation',
    })
    expect(replacementActor.components).toBeUndefined()
    expect((replacementActor.children?.[0]?.components?.animationComponent as { id: string }).id).toBe('runtime_animation-animation')
  })
})
