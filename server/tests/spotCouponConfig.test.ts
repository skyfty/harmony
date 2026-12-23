import assert from 'node:assert/strict'
import test from 'node:test'
import {
  currentSpotCouponEventBindings,
  isSpotCouponEventBindingActive,
} from '../src/utils/spotCouponConfig'

const event = (eventId: string, active = true) => ({
  eventId,
  kind: 'script' as const,
  displayName: eventId,
  sceneId: 'scene-1',
  sceneName: '场景一',
  nodeId: `node-${eventId}`,
  nodeName: `节点 ${eventId}`,
  active,
})

test('spot coupon configuration only exposes active events from the current package', () => {
  const bindings = currentSpotCouponEventBindings(
    [event('kept'), event('inactive', false)],
    [
      { eventId: 'kept', couponIds: ['coupon-1'] },
      { eventId: 'removed', couponIds: ['coupon-2'] },
      { eventId: 'inactive', couponIds: ['coupon-3'] },
    ],
  )

  assert.deepEqual(bindings, [{
    eventId: 'kept',
    kind: 'script',
    displayName: 'kept',
    sceneId: 'scene-1',
    sceneName: '场景一',
    nodeId: 'node-kept',
    nodeName: '节点 kept',
    couponIds: ['coupon-1'],
    activeInCurrentPackage: true,
  }])
})

test('new package events start without coupons and stale event data is never returned', () => {
  const bindings = currentSpotCouponEventBindings(
    [event('new-event')],
    [{ eventId: 'removed-event', couponIds: ['coupon-1'] }],
  )

  assert.deepEqual(bindings.map((binding) => [binding.eventId, binding.couponIds]), [
    ['new-event', []],
  ])
})

test('bindings from the current catalog are active even when older rows omitted the flag', () => {
  assert.equal(isSpotCouponEventBindingActive({ activeInCurrentPackage: true }), true)
  assert.equal(isSpotCouponEventBindingActive({}), true)
  assert.equal(isSpotCouponEventBindingActive({ activeInCurrentPackage: false }), false)
})
