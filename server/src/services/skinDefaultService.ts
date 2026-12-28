import { SkinDefaultModel } from '@/models/SkinDefault'
import type { CharacterGender } from '@/types/models'

export function getDefaultTargetGenders(gender: unknown): CharacterGender[] {
  if (gender === 'male') return ['male']
  if (gender === 'female') return ['female']
  if (gender === 'unisex') return ['male', 'female']
  return []
}

/**
 * Assigns every character gender covered by this skin. The unique
 * (category, target gender) index makes each assignment replace the previous
 * default atomically, while unrelated target genders remain untouched.
 */
export async function assignSkinDefaults(skin: {
  _id: unknown
  categoryId: unknown
  gender: unknown
}): Promise<void> {
  const targetGenders = getDefaultTargetGenders(skin.gender)
  for (const characterGender of targetGenders) {
    await SkinDefaultModel.findOneAndUpdate(
      { skinCategoryId: skin.categoryId, characterGender },
      {
        skinCategoryId: skin.categoryId,
        characterGender,
        skinId: skin._id,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).exec()
  }
}
