type CouponScopeId = string | { toString(): string } | null | undefined

export function normalizeCouponSpotId(value: CouponScopeId): string | null {
  if (value === null || value === undefined) return null
  const id = String(value)
  return id || null
}

export function couponAvailableAtSpot(couponSpotId: CouponScopeId, spotId: CouponScopeId): boolean {
  const boundSpotId = normalizeCouponSpotId(couponSpotId)
  return boundSpotId === null || boundSpotId === normalizeCouponSpotId(spotId)
}
