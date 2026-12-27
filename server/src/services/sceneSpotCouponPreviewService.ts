import { Types } from 'mongoose'
import { CouponModel } from '@/models/Coupon'
import { CouponTypeModel } from '@/models/CouponType'
import { SpotCouponConfigModel } from '@/models/SpotCoupon'
import { couponAvailableAtSpot } from '@/utils/couponScope'
import { isSpotCouponEventBindingActive } from '@/utils/spotCouponConfig'

export interface AvailableSceneSpotCouponType {
  id: string
  name: string
  iconUrl: string
}

type SceneSpotCouponPreviewInput = {
  spotId: string
  packageId: string
}

export async function listAvailableCouponTypesBySpot(
  spots: ReadonlyArray<SceneSpotCouponPreviewInput>,
  now = new Date(),
): Promise<Map<string, AvailableSceneSpotCouponType[]>> {
  const result = new Map<string, AvailableSceneSpotCouponType[]>()
  if (!spots.length) return result

  const configs = await SpotCouponConfigModel.find({
    spotId: { $in: spots.map((spot) => new Types.ObjectId(spot.spotId)) },
  }).lean()
  const configBySpotId = new Map(configs.map((config) => [String(config.spotId), config]))
  const couponIdsBySpot = new Map<string, Set<string>>()
  const allCouponIds = new Set<string>()

  for (const spot of spots) {
    const config = configBySpotId.get(spot.spotId)
    if (!config || String(config.packageId) !== spot.packageId) {
      result.set(spot.spotId, [])
      continue
    }

    const ids = new Set<string>((config.directCouponIds ?? []).map(String))
    for (const binding of config.eventBindings ?? []) {
      if (!isSpotCouponEventBindingActive(binding)) continue
      for (const couponId of binding.couponIds ?? []) ids.add(String(couponId))
    }
    couponIdsBySpot.set(spot.spotId, ids)
    for (const couponId of ids) allCouponIds.add(couponId)
  }

  if (!allCouponIds.size) {
    for (const spot of spots) {
      if (!result.has(spot.spotId)) result.set(spot.spotId, [])
    }
    return result
  }

  const coupons = await CouponModel.find({
    _id: { $in: [...allCouponIds].map((id) => new Types.ObjectId(id)) },
    deletedAt: null,
    isVisible: true,
    validUntil: { $gt: now },
  }).lean()
  const couponById = new Map(coupons.map((coupon) => [String(coupon._id), coupon]))
  const typeIds = new Set(coupons.map((coupon) => String(coupon.typeId)))
  const types = typeIds.size
    ? await CouponTypeModel.find({ _id: { $in: [...typeIds] }, enabled: true }).lean()
    : []
  const typeById = new Map(types.map((type) => [String(type._id), type]))

  for (const spot of spots) {
    const selectedTypes = new Map<string, AvailableSceneSpotCouponType>()
    for (const couponId of couponIdsBySpot.get(spot.spotId) ?? []) {
      const coupon = couponById.get(couponId)
      if (!coupon || !couponAvailableAtSpot(coupon.spotId, spot.spotId)) continue
      if (Number(coupon.grantedCount ?? 0) >= Number(coupon.stockLimit ?? 0)) continue
      const type = typeById.get(String(coupon.typeId))
      if (!type) continue
      selectedTypes.set(String(type._id), {
        id: String(type._id),
        name: String(type.name || ''),
        iconUrl: String(type.iconUrl || ''),
      })
    }
    result.set(
      spot.spotId,
      [...selectedTypes.values()].sort((left, right) => {
        const leftType = typeById.get(left.id)
        const rightType = typeById.get(right.id)
        return (Number(leftType?.sort ?? 0) - Number(rightType?.sort ?? 0))
          || left.name.localeCompare(right.name, 'zh-CN')
          || left.id.localeCompare(right.id)
      }),
    )
  }

  return result
}
