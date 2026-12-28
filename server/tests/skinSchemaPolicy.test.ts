import assert from 'node:assert/strict'
import test from 'node:test'
import { SkinModel } from '../src/models/Skin'
import { SkinDefaultModel } from '../src/models/SkinDefault'
import { UserSkinSelectionModel } from '../src/models/UserSkinSelection'

test('skin gender is required and closed to the three supported values', () => {
  const gender = SkinModel.schema.path('gender')
  assert.equal(gender.options.required, true)
  assert.deepEqual(gender.options.enum, ['male', 'female', 'unisex'])
  assert.equal(SkinModel.schema.path('isSystemProvided').options.default, false)
})

test('manual outfit preference is unique per player, character and slot', () => {
  const index = UserSkinSelectionModel.schema
    .indexes()
    .find(([fields]) => fields.controllableAssetId === 1 && fields.skinCategoryId === 1)
  assert.ok(index)
  assert.deepEqual(index[0], {
    userId: 1,
    controllableAssetId: 1,
    skinCategoryId: 1,
  })
  assert.equal(index[1].unique, true)
})

test('system defaults are unique per slot and character gender', () => {
  const index = SkinDefaultModel.schema
    .indexes()
    .find(([fields]) => fields.skinCategoryId === 1 && fields.characterGender === 1)
  assert.ok(index)
  assert.equal(index[1].unique, true)
  assert.deepEqual(SkinDefaultModel.schema.path('characterGender').options.enum, ['male', 'female'])
})
