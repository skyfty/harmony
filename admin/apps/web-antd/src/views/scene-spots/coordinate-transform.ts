const BAIDU_TO_GCJ_OFFSET_LONGITUDE = 0.0065;
const BAIDU_TO_GCJ_OFFSET_LATITUDE = 0.006;
const PI_TIMES_3000_OVER_180 = (Math.PI * 3000) / 180;

export function parseBaiduCoordinatePair(value: string): { longitude: number; latitude: number } | null {
  const normalized = value
    .trim()
    .replace(/\uFF0C/gu, ',')
    .replace(/\s+/gu, '');
  if (!normalized) {
    return null;
  }
  const parts = normalized.split(',');
  if (parts.length !== 2) {
    return null;
  }
  const longitude = Number(parts[0]);
  const latitude = Number(parts[1]);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return null;
  }
  if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
    return null;
  }
  return { longitude, latitude };
}

export function bd09ToGcj02(longitude: number, latitude: number): { longitude: number; latitude: number } {
  const shiftedLongitude = longitude - BAIDU_TO_GCJ_OFFSET_LONGITUDE;
  const shiftedLatitude = latitude - BAIDU_TO_GCJ_OFFSET_LATITUDE;
  const distance = Math.sqrt(shiftedLongitude ** 2 + shiftedLatitude ** 2)
    - 0.00002 * Math.sin(shiftedLatitude * PI_TIMES_3000_OVER_180);
  const angle = Math.atan2(shiftedLatitude, shiftedLongitude)
    - 0.000003 * Math.cos(shiftedLongitude * PI_TIMES_3000_OVER_180);
  return {
    longitude: Number((distance * Math.cos(angle)).toFixed(6)),
    latitude: Number((distance * Math.sin(angle)).toFixed(6)),
  };
}

export function convertBaiduCoordinateText(value: string): { longitude: number; latitude: number } | null {
  const parsed = parseBaiduCoordinatePair(value);
  if (!parsed) {
    return null;
  }
  return bd09ToGcj02(parsed.longitude, parsed.latitude);
}
