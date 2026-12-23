import { requestClient } from '#/api/request';

export type CouponTypeItem = {
  id: string;
  name: string;
  code: string;
  iconUrl?: string;
  sort: number;
  enabled: boolean;
};

export type CouponItem = {
  id: string;
  typeId: string;
  type?: CouponTypeItem | null;
  title: string;
  description: string;
  validUntil: string;
  isVisible: boolean;
  spotId: string | null;
  spotName?: string | null;
  scopeLocked: boolean;
  scopeLockedReason?: 'issued' | 'referenced' | null;
  productId?: string | null;
  usageRules?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  stockLimit: number;
  grantedCount: number;
  deletedAt?: string | null;
};

export type IssuedCouponItem = {
  id: string;
  couponId: string;
  userId: string;
  status: 'unused' | 'used' | 'expired';
  claimedAt: string;
  usedAt?: string | null;
  expiresAt: string;
  redeemerUserId?: string | null;
  snapshot: {
    title: string;
    description: string;
    typeName?: string;
    validUntil: string;
  };
};

export type CouponSelectionItem = {
  id: string;
  typeId: string;
  typeName: string;
  typeCode: string;
  title: string;
  description: string;
  validUntil: string;
  spotId: string | null;
  spotName?: string | null;
  stockLimit: number;
  grantedCount: number;
  remaining: number;
  status: 'available' | 'sold-out' | 'expired';
  selectable: boolean;
};

export type CouponOptionPage = {
  items: CouponSelectionItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type SpotCouponEvent = {
  eventId: string;
  kind: 'all-checkins' | 'script';
  displayName: string;
  sceneId: string;
  sceneName: string;
  nodeId: string;
  nodeName: string;
  couponIds: string[];
  activeInCurrentPackage: boolean;
};

export type SpotCouponConfig = {
  spot: { id: string; title: string; sceneId: string };
  package: { id: string; name: string; version: number };
  directCouponIds: string[];
  eventBindings: SpotCouponEvent[];
};

export const listCouponTypes = () => requestClient.get<CouponTypeItem[]>('/admin/coupon-types');
export const createCouponType = (body: Record<string, unknown>) => requestClient.post('/admin/coupon-types', body);
export const updateCouponType = (id: string, body: Record<string, unknown>) => requestClient.put(`/admin/coupon-types/${id}`, body);
export const deleteCouponType = (id: string) => requestClient.delete(`/admin/coupon-types/${id}`);
export const listCoupons = (params?: Record<string, unknown>) => requestClient.get<CouponItem[]>('/admin/coupons', { params });
export const createCoupon = (body: Record<string, unknown>) => requestClient.post('/admin/coupons', body);
export const updateCoupon = (id: string, body: Record<string, unknown>) => requestClient.put(`/admin/coupons/${id}`, body);
export const deleteCoupon = (id: string) => requestClient.delete(`/admin/coupons/${id}`);
export const listIssuedCoupons = (params?: Record<string, unknown>) => requestClient.get<IssuedCouponItem[]>('/admin/coupons/issued', { params });
export const listCouponOptions = (params?: Record<string, unknown>) => requestClient.get<CouponOptionPage>('/admin/coupons/options', { params });
export const getSpotCouponConfig = (spotId: string) => requestClient.get<SpotCouponConfig>(`/admin/scene-spots/${spotId}/rewards`);
export const saveSpotCouponConfig = (spotId: string, body: { directCouponIds: string[]; eventBindings: Array<{ eventId: string; couponIds: string[] }> }) => requestClient.put(`/admin/scene-spots/${spotId}/rewards`, body);
