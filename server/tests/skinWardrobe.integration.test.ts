import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ControllableAssetModel } from '../src/models/ControllableAsset'
import { ProductModel } from '../src/models/Product'
import { SkinCategoryModel } from '../src/models/SkinCategory'
import { SkinDefaultModel } from '../src/models/SkinDefault'
import { SkinModel } from '../src/models/Skin'
import { UserControllableSelectionModel } from '../src/models/UserControllableSelection'
import { UserProductModel } from '../src/models/UserProduct'
import { UserSkinSelectionModel } from '../src/models/UserSkinSelection'
import { resolveSkinWardrobe } from '../src/services/skinOutfitService'
import { assignSkinDefaults } from '../src/services/skinDefaultService'

test('wardrobe resolves per character, falls back to defaults and restores a dormant choice', async (t) => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await mongod.stop()
  })

  const userId = new Types.ObjectId()
  const category = await SkinCategoryModel.create({
    name: '帽子',
    slotKey: 'hatAssetId',
    sortOrder: 1,
    enabled: true,
  })
  const [maleProduct, femaleProduct, maleSkinProduct, femaleSkinProduct] = await ProductModel.create([
    { name: '男角色', slug: 'character-male', price: 0, controllableType: 'character', characterGender: 'male' },
    { name: '女角色', slug: 'character-female', price: 0, controllableType: 'character', characterGender: 'female' },
    { name: '男帽', slug: 'hat-male', price: 10 },
    { name: '女默认帽', slug: 'hat-female-default', price: 0 },
  ])
  const [maleCharacter, femaleCharacter] = await ControllableAssetModel.create([
    { identifier: 'character-male', name: '男角色', type: 'character', productId: maleProduct._id },
    { identifier: 'character-female', name: '女角色', type: 'character', productId: femaleProduct._id },
  ])
  const [maleHat, femaleDefault] = await SkinModel.create([
    {
      identifier: 'hat-male',
      name: '男帽',
      categoryId: category._id,
      prefabUrl: '/male-hat.prefab',
      gender: 'male',
      isSystemProvided: false,
      productId: maleSkinProduct._id,
    },
    {
      identifier: 'hat-female-default',
      name: '女默认帽',
      categoryId: category._id,
      prefabUrl: '/female-hat.prefab',
      gender: 'female',
      isSystemProvided: true,
      productId: femaleSkinProduct._id,
    },
  ])
  await SkinDefaultModel.create({
    skinCategoryId: category._id,
    characterGender: 'female',
    skinId: femaleDefault._id,
  })
  await UserProductModel.create({
    userId,
    productId: maleSkinProduct._id,
    state: 'unused',
  })
  await UserControllableSelectionModel.create({
    userId,
    controllableType: 'character',
    controllableAssetId: maleCharacter._id,
  })
  await UserSkinSelectionModel.create({
    userId,
    controllableAssetId: maleCharacter._id,
    skinCategoryId: category._id,
    skinId: maleHat._id,
  })

  const maleFirst = await resolveSkinWardrobe(userId)
  assert.equal(maleFirst.character?.id, maleCharacter._id.toString())
  assert.equal(maleFirst.entries[0].source, 'manual')
  assert.equal(maleFirst.entries[0].skin?.name, '男帽')

  await UserControllableSelectionModel.updateOne(
    { userId, controllableType: 'character' },
    { $set: { controllableAssetId: femaleCharacter._id } },
  )
  const female = await resolveSkinWardrobe(userId)
  assert.equal(female.character?.gender, 'female')
  assert.equal(female.entries[0].source, 'default')
  assert.equal(female.entries[0].skin?.name, '女默认帽')
  assert.equal(female.entries[0].savedStatus, 'not-selected')

  await UserControllableSelectionModel.updateOne(
    { userId, controllableType: 'character' },
    { $set: { controllableAssetId: maleCharacter._id } },
  )
  const maleAgain = await resolveSkinWardrobe(userId)
  assert.equal(maleAgain.entries[0].source, 'manual')
  assert.equal(maleAgain.entries[0].skin?.name, '男帽')
})

test('the default switch replaces only the target genders covered by the skin', async (t) => {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await mongod.stop()
  })

  const categoryId = new Types.ObjectId()
  const firstMale = { _id: new Types.ObjectId(), categoryId, gender: 'male' }
  const secondMale = { _id: new Types.ObjectId(), categoryId, gender: 'male' }
  const female = { _id: new Types.ObjectId(), categoryId, gender: 'female' }
  const unisex = { _id: new Types.ObjectId(), categoryId, gender: 'unisex' }
  const thirdMale = { _id: new Types.ObjectId(), categoryId, gender: 'male' }

  await assignSkinDefaults(firstMale)
  await assignSkinDefaults(secondMale)
  await assignSkinDefaults(female)
  let rows = await SkinDefaultModel.find({ skinCategoryId: categoryId }).sort({ characterGender: 1 }).lean()
  assert.deepEqual(
    rows.map((row) => [row.characterGender, row.skinId.toString()]),
    [['female', female._id.toString()], ['male', secondMale._id.toString()]],
  )

  await assignSkinDefaults(unisex)
  rows = await SkinDefaultModel.find({ skinCategoryId: categoryId }).sort({ characterGender: 1 }).lean()
  assert.deepEqual(
    rows.map((row) => [row.characterGender, row.skinId.toString()]),
    [['female', unisex._id.toString()], ['male', unisex._id.toString()]],
  )

  await assignSkinDefaults(thirdMale)
  rows = await SkinDefaultModel.find({ skinCategoryId: categoryId }).sort({ characterGender: 1 }).lean()
  assert.deepEqual(
    rows.map((row) => [row.characterGender, row.skinId.toString()]),
    [['female', unisex._id.toString()], ['male', thirdMale._id.toString()]],
  )
})
