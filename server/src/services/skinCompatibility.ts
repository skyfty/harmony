import type { CharacterGender, SkinGender } from '@/types/models'

export type SkinEligibilityReason =
  | 'compatible'
  | 'invalid-character-gender'
  | 'invalid-skin-gender'
  | 'gender-mismatch'

export function isSkinCompatible(
  skinGender: unknown,
  characterGender: unknown,
): boolean {
  if (characterGender !== 'male' && characterGender !== 'female') {
    return false
  }
  return skinGender === 'unisex' || skinGender === characterGender
}

export function getSkinEligibility(
  skinGender: unknown,
  characterGender: unknown,
): { compatible: boolean; reason: SkinEligibilityReason } {
  if (characterGender !== 'male' && characterGender !== 'female') {
    return { compatible: false, reason: 'invalid-character-gender' }
  }
  if (skinGender !== 'male' && skinGender !== 'female' && skinGender !== 'unisex') {
    return { compatible: false, reason: 'invalid-skin-gender' }
  }
  return isSkinCompatible(skinGender, characterGender)
    ? { compatible: true, reason: 'compatible' }
    : { compatible: false, reason: 'gender-mismatch' }
}

export function isSkinGender(value: unknown): value is SkinGender {
  return value === 'male' || value === 'female' || value === 'unisex'
}

export function isCharacterGender(value: unknown): value is CharacterGender {
  return value === 'male' || value === 'female'
}
