import { requestClient } from '#/api/request';

export type AdminRewardBootstrap = {
  organizations: any[];
  spots: any[];
  stores: any[];
  couponDefinitions: any[];
  programs: any[];
  rules: any[];
  scenes: any[];
  staff: any[];
  assignments: any[];
};

export function getRewardAdminBootstrap(): Promise<AdminRewardBootstrap> {
  return requestClient.get('/admin/rewards/bootstrap');
}

export function postRewardAdmin<T = any>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  return requestClient.post(`/admin/rewards/${path}`, body);
}

export function putRewardAdmin<T = any>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  return requestClient.put(`/admin/rewards/${path}`, body);
}

export function getRewardAdminCoupons(programId?: string): Promise<any[]> {
  return requestClient.get('/admin/rewards/coupons', { params: programId ? { programId } : undefined });
}
