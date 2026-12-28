import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bd09ToGcj02,
  convertBaiduCoordinateText,
  parseBaiduCoordinatePair,
} from '../src/views/scene-spots/coordinate-transform.ts'

test('Baidu point-picker coordinates are parsed and normalized to GCJ-02', () => {
  const parsed = parseBaiduCoordinatePair('116.404， 39.915')
  assert.deepEqual(parsed, { longitude: 116.404, latitude: 39.915 })
  assert.equal(parseBaiduCoordinatePair('116.4'), null)
  assert.equal(parseBaiduCoordinatePair('181,39'), null)
  assert.equal(parseBaiduCoordinatePair('116,91'), null)

  const converted = bd09ToGcj02(parsed!.longitude, parsed!.latitude)
  assert.ok(converted.longitude < parsed!.longitude)
  assert.ok(converted.latitude < parsed!.latitude)
  assert.ok(Math.abs(converted.longitude - 116.39754) < 0.0001)
  assert.ok(Math.abs(converted.latitude - 39.90872) < 0.0001)
})

test('pasted Baidu coordinate text converts directly to GCJ-02', () => {
  const converted = convertBaiduCoordinateText('116.404， 39.915')

  assert.deepEqual(converted, bd09ToGcj02(116.404, 39.915))
  assert.equal(convertBaiduCoordinateText('116.404'), null)
  assert.equal(convertBaiduCoordinateText(''), null)
})
