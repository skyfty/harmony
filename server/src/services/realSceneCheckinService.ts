import { Types } from 'mongoose'
import { AppUserModel } from '@/models/AppUser'
import { SceneSpotModel } from '@/models/SceneSpot'
import { SceneSpotInteractionModel } from '@/models/SceneSpotInteraction'

export interface RealSceneLocation {
  latitude: number
  longitude: number
}

export const REAL_SCENE_CHECKIN_RADIUS_METERS = 5000
const EARTH_RADIUS_METERS = 6371008.8

function parseFiniteNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function parseRealSceneLocation(input: unknown): RealSceneLocation | null {
  if (!input || typeof input !== 'object') return null
  const candidate = input as Record<string, unknown>
  const latitude = parseFiniteNumber(candidate.latitude ?? candidate.lat)
  const longitude = parseFiniteNumber(candidate.longitude ?? candidate.lng)
  if (latitude === null || longitude === null) return null
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

export function calculateDistanceMeters(from: RealSceneLocation, to: RealSceneLocation): number {
  const toRadians = (degrees: number) => degrees * Math.PI / 180
  const latitudeDelta = toRadians(to.latitude - from.latitude)
  const longitudeDelta = toRadians(to.longitude - from.longitude)
  const fromLatitude = toRadians(from.latitude)
  const toLatitude = toRadians(to.latitude)
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(haversine)))
}

export type ExactRealSceneCheckinOutcome =
  | 'checked_in'
  | 'already_checked_in'
  | 'outside_range'
  | 'disabled'
  | 'target_unavailable'

export interface ExactRealSceneCheckinResult {
  outcome: ExactRealSceneCheckinOutcome
  checkedIn: boolean
  distanceMeters: number | null
}

function isDuplicateKeyError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 11000)
}

export async function recordExactRealSceneCheckin(input: {
  userId: string
  sceneSpotId: string
  sceneId: string
  location: RealSceneLocation
}): Promise<ExactRealSceneCheckinResult> {
  if (!Types.ObjectId.isValid(input.userId) || !Types.ObjectId.isValid(input.sceneSpotId)) {
    return { outcome: 'target_unavailable', checkedIn: false, distanceMeters: null }
  }

  const userId = new Types.ObjectId(input.userId)
  const sceneSpotId = new Types.ObjectId(input.sceneSpotId)
  const [user, spot, existing] = await Promise.all([
    AppUserModel.findById(userId).select({ realSceneCheckinEnabled: 1 }).lean(),
    SceneSpotModel.findById(sceneSpotId).select({ sceneId: 1, location: 1 }).lean(),
    SceneSpotInteractionModel.findOne({ userId, sceneSpotId }).select({ realSceneCheckedInAt: 1 }).lean(),
  ])

  if (!spot || String(spot.sceneId) !== input.sceneId) {
    return { outcome: 'target_unavailable', checkedIn: false, distanceMeters: null }
  }

  if (existing?.realSceneCheckedInAt != null) {
    return { outcome: 'already_checked_in', checkedIn: true, distanceMeters: null }
  }

  if (user?.realSceneCheckinEnabled === false) {
    return { outcome: 'disabled', checkedIn: false, distanceMeters: null }
  }

  const coordinates = spot.location?.coordinates
  if (
    !Array.isArray(coordinates)
    || coordinates.length !== 2
    || !coordinates.every((value: unknown) => Number.isFinite(Number(value)))
  ) {
    return { outcome: 'target_unavailable', checkedIn: false, distanceMeters: null }
  }

  const distanceMeters = calculateDistanceMeters(input.location, {
    longitude: Number(coordinates[0]),
    latitude: Number(coordinates[1]),
  })
  if (distanceMeters > REAL_SCENE_CHECKIN_RADIUS_METERS) {
    return { outcome: 'outside_range', checkedIn: false, distanceMeters }
  }

  try {
    await SceneSpotInteractionModel.findOneAndUpdate(
      {
        userId,
        sceneSpotId,
        $or: [
          { realSceneCheckedInAt: null },
          { realSceneCheckedInAt: { $exists: false } },
        ],
      },
      {
        $set: { realSceneCheckedInAt: new Date() },
        $setOnInsert: {
          favorited: false,
          rating: null,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      },
    ).exec()
    return { outcome: 'checked_in', checkedIn: true, distanceMeters }
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error
    return { outcome: 'already_checked_in', checkedIn: true, distanceMeters: null }
  }
}
