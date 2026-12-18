import { describe, expect, it } from 'vitest'
import type { SceneNode } from '@schema/core'
import {
  collectPunchScenicDestinations,
  resolveNearestGuideRouteNavigationStop,
  type GuideRouteNavigationStop,
} from '@schema/punchScenicDestinations'

function node(
  id: string,
  name: string,
  options: { punch?: boolean; signboard?: { enabled?: boolean; label?: string; scenicImageAssetId?: string | null } } = {},
): SceneNode {
  return {
    id,
    name,
    components: {
      ...(options.punch
        ? {
            behavior: {
              enabled: true,
              props: { behaviors: [{ script: { type: 'punch' } }] },
            },
          }
        : {}),
      ...(options.signboard
        ? {
            signboard: {
              enabled: options.signboard.enabled !== false,
              props: {
                label: options.signboard.label ?? '',
                scenicImageAssetId: options.signboard.scenicImageAssetId ?? null,
              },
            },
          }
        : {}),
    },
  } as unknown as SceneNode
}

describe('Punch scenic destinations', () => {
  it('uses Punch nodes as membership and Signboard only as presentation metadata', () => {
    const destinations = collectPunchScenicDestinations([
      node('punch-b', 'Node fallback', {
        punch: true,
        signboard: { label: '  喝咖啡  ', scenicImageAssetId: ' image-coffee ' },
      }),
      node('ordinary', 'Ordinary', { signboard: { label: 'Not scenic' } }),
      node('punch-a', 'Fallback name', { punch: true }),
      node('punch-disabled', 'Disabled', {
        punch: true,
        signboard: { enabled: false, label: 'Hidden metadata', scenicImageAssetId: 'hidden-image' },
      }),
      node('runtime-only', 'Runtime fallback'),
    ], ['runtime-only'])

    expect(destinations).toEqual([
      { punchNodeId: 'punch-b', name: '喝咖啡', imageAssetId: 'image-coffee' },
      { punchNodeId: 'punch-a', name: 'Fallback name', imageAssetId: null },
      { punchNodeId: 'punch-disabled', name: 'Disabled', imageAssetId: null },
      { punchNodeId: 'runtime-only', name: 'Runtime fallback', imageAssetId: null },
    ])
  })

  it('selects the closest Stop in full 3D without routing or travel-mode filters', () => {
    const stops: GuideRouteNavigationStop[] = [
      { routeNodeId: 'g1', legId: 'vehicle', stopId: 'far', travelMode: 'vehicle', position: { x: 0, y: 0, z: 100 } },
      { routeNodeId: 'g2', legId: 'character', stopId: 'upper-floor', travelMode: 'character', position: { x: 0, y: 10, z: 0 } },
      { routeNodeId: 'g2', legId: 'both', stopId: 'same-floor', travelMode: 'both', position: { x: 8, y: 0, z: 0 } },
    ]

    expect(resolveNearestGuideRouteNavigationStop(stops, { x: 0, y: 0, z: 0 })).toBe(stops[2])
    expect(resolveNearestGuideRouteNavigationStop([], { x: 0, y: 0, z: 0 })).toBeNull()
  })

  it('retains route then Stop order as the deterministic distance tie-breaker', () => {
    const stops: GuideRouteNavigationStop[] = [
      { routeNodeId: 'g1', legId: 'a', stopId: 'first', travelMode: 'character', position: { x: 3, y: 0, z: 0 } },
      { routeNodeId: 'g2', legId: 'b', stopId: 'second', travelMode: 'vehicle', position: { x: -3, y: 0, z: 0 } },
    ]
    expect(resolveNearestGuideRouteNavigationStop(stops, { x: 0, y: 0, z: 0 })).toBe(stops[0])
  })
})
