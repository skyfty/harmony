import { describe, expect, it } from 'vitest'

import type { SceneNode } from '@schema/core'
import {
  clampGuideRouteComponentProps,
  createGuidePathRouteLeg,
} from '@schema/components'
import {
  collectGuideRoutePunchAssignments,
  collectGuideRouteScenicSpots,
  isGuideRoutePunchTargetNode,
} from '@schema/guideRouteScenicSpots'

function punchNode(id: string, canPunch = true): SceneNode {
  return {
    id,
    name: `Punch ${id}`,
    nodeType: 'Mesh',
    components: {
      behavior: {
        id: `behavior-${id}`,
        type: 'behavior',
        enabled: canPunch,
        props: {
          behaviors: canPunch ? [{ script: { type: 'punch' } }] : [],
        },
      },
    },
  } as unknown as SceneNode
}

function routeNode(id: string, links: Array<string | null>): SceneNode {
  return {
    id,
    name: `Route ${id}`,
    nodeType: 'Mesh',
    dynamicMesh: { type: 'GuideRoute', vertices: [] },
    components: {
      guideRoute: {
        id: `guide-${id}`,
        type: 'guideRoute',
        enabled: true,
        props: clampGuideRouteComponentProps({
          loop: false,
          legs: [createGuidePathRouteLeg({
            id: `leg-${id}`,
            travelMode: 'both',
            anchors: [
              { x: 0, y: 0, z: 0 },
              { x: 10, y: 0, z: 0 },
            ],
          })],
          stops: links.map((punchNodeId, index) => ({
            id: `stop-${index}`,
            name: `Spot ${index}`,
            thumbnailAssetId: `thumb-${index}`,
            anchor: { x: index, y: 0, z: 0 },
            legId: `leg-${id}`,
            behavior: null,
            punchNodeId,
          })),
        }),
      },
    },
  } as unknown as SceneNode
}

describe('Guide Route scenic spot catalog', () => {
  it('builds spots from unique links in route and stop order', () => {
    const catalog = collectGuideRouteScenicSpots([
      punchNode('a'),
      punchNode('b'),
      routeNode('route', ['b', null, 'a']),
    ])

    expect(catalog.issues).toEqual([])
    expect(catalog.spots.map((spot) => ({
      punchNodeId: spot.punchNodeId,
      stopId: spot.stopId,
      name: spot.stopName,
      travelMode: spot.travelMode,
    }))).toEqual([
      { punchNodeId: 'b', stopId: 'stop-0', name: 'Spot 0', travelMode: 'both' },
      { punchNodeId: 'a', stopId: 'stop-2', name: 'Spot 2', travelMode: 'both' },
    ])
  })

  it('excludes missing and non-punch nodes with actionable issues', () => {
    const catalog = collectGuideRouteScenicSpots([
      punchNode('disabled', false),
      routeNode('route', ['missing', 'disabled']),
    ])

    expect(catalog.spots).toEqual([])
    expect(catalog.issues.map((issue) => issue.code)).toEqual([
      'missing-punch-node',
      'missing-punch-capability',
    ])
  })

  it('rejects every ambiguous duplicate instead of choosing by order', () => {
    const catalog = collectGuideRouteScenicSpots([
      punchNode('shared'),
      routeNode('first', ['shared']),
      routeNode('second', ['shared']),
    ])

    expect(catalog.spots).toEqual([])
    expect(catalog.issues).toHaveLength(2)
    expect(catalog.issues.every((issue) => issue.code === 'duplicate-punch-association')).toBe(true)
  })

  it('does not treat an unlinked punch as a guideable scenic spot', () => {
    const catalog = collectGuideRouteScenicSpots([punchNode('ordinary')])
    expect(catalog).toEqual({ spots: [], issues: [] })
  })

  it('accepts runtime-registered punch capabilities when the viewer supplies them', () => {
    const runtimeOnlyPunch = punchNode('registered', false)
    const catalog = collectGuideRouteScenicSpots(
      [runtimeOnlyPunch, routeNode('route', ['registered'])],
      ['registered'],
    )
    expect(catalog.issues).toEqual([])
    expect(catalog.spots[0]).toEqual(expect.objectContaining({
      punchNodeId: 'registered',
      punchNodeName: 'Punch registered',
    }))
  })

  it('offers only enabled direct punch nodes to the editor picker', () => {
    const enabled = punchNode('enabled')
    const disabled = punchNode('disabled', false)
    const ordinary = { id: 'ordinary', nodeType: 'Mesh', components: {} } as unknown as SceneNode

    expect(isGuideRoutePunchTargetNode(enabled)).toBe(true)
    expect(isGuideRoutePunchTargetNode(disabled)).toBe(false)
    expect(isGuideRoutePunchTargetNode(ordinary)).toBe(false)
    expect(isGuideRoutePunchTargetNode(null)).toBe(false)
  })

  it('lists every explicit claim so the picker can prevent duplicate assignments', () => {
    const first = routeNode('first', ['shared', null])
    const second = routeNode('second', ['shared'])
    const assignments = collectGuideRoutePunchAssignments([first, second])

    expect(assignments).toEqual([
      { punchNodeId: 'shared', routeNodeId: 'first', stopId: 'stop-0' },
      { punchNodeId: 'shared', routeNodeId: 'second', stopId: 'stop-0' },
    ])

    first.components!.guideRoute!.enabled = false
    expect(collectGuideRoutePunchAssignments([first, second])).toEqual([
      { punchNodeId: 'shared', routeNodeId: 'second', stopId: 'stop-0' },
    ])
  })

})
