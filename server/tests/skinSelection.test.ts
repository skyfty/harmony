import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getSkinEligibility,
  isSkinCompatible,
} from '../src/services/skinCompatibility'
import { resolveSkinSlot } from '../src/services/skinOutfitService'

function skin(
  id: string,
  gender: 'female' | 'male' | 'unisex',
  overrides: Record<string, unknown> = {},
) {
  return {
    _id: id,
    categoryId: 'slot',
    gender,
    isActive: true,
    isSystemProvided: false,
    prefabUrl: `${id}.prefab`,
    productId: `${id}-product`,
    ...overrides,
  }
}

test('skin gender compatibility covers every gender combination', () => {
  const expected = {
    male: { male: true, female: false },
    female: { male: false, female: true },
    unisex: { male: true, female: true },
  } as const
  for (const [skinGender, characters] of Object.entries(expected)) {
    for (const [characterGender, compatible] of Object.entries(characters)) {
      assert.equal(isSkinCompatible(skinGender, characterGender), compatible)
      assert.equal(
        getSkinEligibility(skinGender, characterGender).compatible,
        compatible,
      )
    }
  }
  assert.deepEqual(
    getSkinEligibility('male', 'female'),
    { compatible: false, reason: 'gender-mismatch' },
  )
  assert.equal(getSkinEligibility('unisex', null).reason, 'invalid-character-gender')
})

test('manual compatible selection wins over the system default', () => {
  const saved = skin('manual', 'male')
  const fallback = skin('default', 'female', { isSystemProvided: true })
  const result = resolveSkinSlot({
    categoryId: 'slot',
    characterGender: 'male',
    savedSkin: saved,
    defaultSkin: fallback,
    isOwned: () => true,
  })
  assert.equal(result.source, 'manual')
  assert.equal(result.skin, saved)
  assert.equal(result.savedStatus, 'compatible')
})

test('mismatched manual selection falls back temporarily and becomes effective again', () => {
  const saved = skin('manual', 'male')
  const fallback = skin('default', 'female', { isSystemProvided: true })
  const input = {
    categoryId: 'slot',
    savedSkin: saved,
    defaultSkin: fallback,
    isOwned: () => true,
  }
  const whileFemale = resolveSkinSlot({ ...input, characterGender: 'female' })
  assert.equal(whileFemale.source, 'default')
  assert.equal(whileFemale.savedStatus, 'gender-mismatch')
  assert.equal(whileFemale.skin, fallback)

  const backToMale = resolveSkinSlot({ ...input, characterGender: 'male' })
  assert.equal(backToMale.source, 'manual')
  assert.equal(backToMale.skin, saved)
})

test('an ineligible manual selection uses a matching system default', () => {
  const saved = skin('manual', 'unisex')
  const fallback = skin('default', 'female', { isSystemProvided: true })
  const result = resolveSkinSlot({
    categoryId: 'slot',
    characterGender: 'female',
    savedSkin: saved,
    defaultSkin: fallback,
    isOwned: () => false,
  })
  assert.equal(result.savedStatus, 'not-owned')
  assert.equal(result.source, 'default')
  assert.equal(result.skin, fallback)
})

test('no eligible selection or default falls back to built-in character appearance', () => {
  const mismatchedDefault = skin('wrong-default', 'male', { isSystemProvided: true })
  const result = resolveSkinSlot({
    categoryId: 'slot',
    characterGender: 'female',
    savedSkin: null,
    defaultSkin: mismatchedDefault,
    isOwned: () => true,
  })
  assert.equal(result.source, 'built-in')
  assert.equal(result.skin, null)
  assert.equal(result.savedStatus, 'not-selected')
})

test('a system-provided default does not require ownership, while a normal manual skin does', () => {
  const systemDefault = skin('default', 'unisex', { isSystemProvided: true })
  const manual = skin('manual', 'unisex')
  const defaultResult = resolveSkinSlot({
    categoryId: 'slot',
    characterGender: 'male',
    savedSkin: null,
    defaultSkin: systemDefault,
    isOwned: () => false,
  })
  assert.equal(defaultResult.source, 'default')

  const manualResult = resolveSkinSlot({
    categoryId: 'slot',
    characterGender: 'male',
    savedSkin: manual,
    defaultSkin: systemDefault,
    isOwned: () => false,
  })
  assert.equal(manualResult.source, 'default')
  assert.equal(manualResult.savedStatus, 'not-owned')
})

test('a paid skin cannot take effect merely by occupying a default configuration', () => {
  const paidDefault = skin('paid', 'unisex')
  const result = resolveSkinSlot({
    categoryId: 'slot',
    characterGender: 'female',
    savedSkin: null,
    defaultSkin: paidDefault,
    isOwned: () => false,
  })
  assert.equal(result.source, 'built-in')
  assert.equal(result.skin, null)
})
