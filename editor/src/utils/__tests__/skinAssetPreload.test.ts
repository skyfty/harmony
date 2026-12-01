import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  collectExternalSkinAssetIds,
  collectSceneSkinPreloadAssetIds,
  mergeSkinPreloadAssetIds,
} from '@schema/skinPreload'

function createNode(id: string, overrides: Partial<SceneNode> = {}): SceneNode {
  return {
    id,
    name: id,
    nodeType: 'Group',
    children: [],
    ...overrides,
  } as SceneNode
}

describe('skin asset preload manifest', () => {
  it('collects enabled six-slot scene defaults and ignores hidden/editor-only nodes', () => {
    const character = createNode('character', {
      components: {
        skinComponent: {
          id: 'skin',
          type: 'skinComponent',
          enabled: true,
          props: {
            hatAssetId: 'hat-a',
            glassesAssetId: null,
            hairAssetId: ' hair-a ',
            topAssetId: 'top-a',
            pantsAssetId: 'pants-a',
            shoesAssetId: 'shoes-a',
          },
        },
      },
    })
    const hidden = createNode('hidden', {
      visible: false,
      components: {
        skinComponent: {
          id: 'hidden-skin',
          type: 'skinComponent',
          enabled: true,
          props: { hatAssetId: 'hidden-hat' },
        },
      },
    })
    const editorOnly = createNode('editor-only', {
      editorFlags: { editorOnly: true },
      components: {
        skinComponent: {
          id: 'editor-skin',
          type: 'skinComponent',
          enabled: true,
          props: { hatAssetId: 'editor-hat' },
        },
      },
    })

    expect(collectSceneSkinPreloadAssetIds([character, hidden, editorOnly])).toEqual([
      'hat-a',
      'hair-a',
      'top-a',
      'pants-a',
      'shoes-a',
    ])
  })

  it('uses first-sort-order selection per slot and de-duplicates runtime selections', () => {
    expect(collectExternalSkinAssetIds([
      { id: 'later', categoryId: null, slotKey: 'topAssetId', prefabUrl: 'top-b', sortOrder: 20 },
      { id: 'first', categoryId: null, slotKey: 'topAssetId', prefabUrl: 'top-a', sortOrder: 10 },
      { id: 'shoes', categoryId: null, slotKey: 'shoesAssetId', prefabUrl: 'shoes-a' },
      { id: 'duplicate', categoryId: null, slotKey: 'shoesAssetId', prefabUrl: 'shoes-a', sortOrder: 30 },
    ] as never)).toEqual(['shoes-a', 'top-a'])
  })

  it('merges scene defaults with runtime selections without duplicates', () => {
    expect(mergeSkinPreloadAssetIds(
      ['hat-a', ' top-a '],
      ['hat-a', 'shoes-a'],
      null,
    )).toEqual(['hat-a', 'top-a', 'shoes-a'])
  })
})
