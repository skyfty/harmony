import { requestClient } from '#/api/request';

export interface StreamedTerrainRevision {
  revision: string;
  descriptorUrl: string;
  buildFingerprint: string;
  sourceSha256: string;
  createdAt: string;
  publishedAt: null | string;
  nodeCount: number;
  renderBlockCount: number;
  queryBlockCount: number;
  textureCount: number;
  sourceBytes: number;
  builtBytes: number;
}

export interface StreamedTerrainJob {
  id: string;
  revision: null | string;
  status: string;
  progress: number;
  phase: string;
  message: null | string;
  createdAt: string;
  updatedAt: string;
}

export interface StreamedTerrainAsset {
  id: string;
  assetId: string;
  name: string;
  description: string;
  status: 'disabled' | 'ready';
  currentRevision: null | string;
  sourceSha256: string;
  sourceFilename: null | string;
  references: number;
  revisions: StreamedTerrainRevision[];
  jobs: StreamedTerrainJob[];
  createdAt: string;
  updatedAt: string;
}

export async function listStreamedTerrainsApi(params: {
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
}) {
  const response = await requestClient.get<{
    data: StreamedTerrainAsset[];
    page: number;
    pageSize: number;
    total: number;
  }>('/admin/streamed-terrains', { params });
  return {
    items: response.data || [],
    total: response.total || 0,
  };
}

export function uploadStreamedTerrainApi(payload: FormData) {
  return requestClient.post<{
    assetId: string;
    jobId: string;
    sourceSha256: string;
    status: string;
  }>('/admin/streamed-terrains', payload, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 30 * 60 * 1000,
  });
}

export function publishStreamedTerrainApi(assetId: string, revision: string) {
  return requestClient.post<{
    assetId: string;
    descriptorUrl: string;
    publishedAt: string;
    revision: string;
  }>(`/admin/streamed-terrains/${assetId}/publish`, { revision });
}

export function cancelStreamedTerrainJobApi(assetId: string, jobId: string) {
  return requestClient.post<{ cancelled: boolean }>(
    `/admin/streamed-terrains/${assetId}/jobs/${jobId}/cancel`,
  );
}

export function disableStreamedTerrainApi(assetId: string) {
  return requestClient.post<StreamedTerrainAsset>(`/admin/streamed-terrains/${assetId}/disable`);
}

export function enableStreamedTerrainApi(assetId: string) {
  return requestClient.post<StreamedTerrainAsset>(`/admin/streamed-terrains/${assetId}/enable`);
}

export function deleteStreamedTerrainApi(assetId: string) {
  return requestClient.delete(`/admin/streamed-terrains/${assetId}`);
}
