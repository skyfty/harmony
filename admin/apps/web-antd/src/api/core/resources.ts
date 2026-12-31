import { requestClient } from '#/api/request';

interface ServerPageResult<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
}

interface GridPageResult<T> {
  items: T[];
  total: number;
}

export interface ResourceCategoryPathItem {
  id: string;
  name: string;
}

export interface ResourceCategoryItem {
  children: ResourceCategoryItem[];
  createdAt: string;
  depth: number;
  description: null | string;
  hasChildren: boolean;
  id: string;
  name: string;
  parentId: null | string;
  path: ResourceCategoryPathItem[];
  updatedAt: string;
}

export interface ResourceTagItem {
  createdAt: string;
  description: null | string;
  id: string;
  name: string;
  updatedAt: string;
}

export interface ResourceSeriesItem {
  assetCount?: number;
  createdAt: string;
  description: null | string;
  id: string;
  name: string;
  updatedAt: string;
}

export interface ResourceAssetItem {
  categoryId: string;
  categoryPath: ResourceCategoryPathItem[];
  categoryPathString: string;
  color: null | string;
  assetRole: 'dependant' | 'master' | null;
  createdAt: string;
  description: null | string;
  dimensionHeight: null | number;
  dimensionLength: null | number;
  dimensionWidth: null | number;
  downloadUrl: string;
  deletedAt: null | string;
  id: string;
  imageHeight: null | number;
  imageWidth: null | number;
  mimeType: null | string;
  name: string;
  originalFilename: null | string;
  previewUrl: null | string;
  seriesId: null | string;
  seriesName: null | string;
  size: number;
  sizeCategory: null | string;
  tagIds: string[];
  tags: Array<{ id: string; name: string }>;
  terrainScatterPreset: null | string;
  thumbnailUrl: null | string;
  type: string;
  updatedAt: string;
  url: string;
}

export interface ListResourceAssetsParams {
  categoryId?: string;
  directoryId?: string;
  deletedOnly?: boolean;
  includeDeleted?: boolean;
  includeDescendants?: boolean;
  keyword?: string;
  page?: number;
  pageSize?: number;
  seriesId?: string;
  tagIds?: string[];
  types?: string[];
}

export interface BulkMoveAssetsPayload {
  assetIds?: string[];
  fromCategoryId?: string;
  includeDescendants?: boolean;
  targetCategoryId: string;
}

export interface BulkMoveAssetsCategoryPayload {
  assetIds: string[];
  targetDirectoryId: string;
}

export interface BulkUpdateAssetsPayload {
  assetIds: string[];
  categoryId?: string;
  seriesId?: null | string;
  tagIds?: string[];
}

export interface GaussianSplatTuple3 extends Array<number> {
  0: number;
  1: number;
  2: number;
  length: 3;
}

export interface GaussianSplatRenderSettings {
  appearance: {
    brightness: number;
    opacity: number;
    tint: GaussianSplatTuple3;
  };
  clip: {
    enabled: boolean;
    max: GaussianSplatTuple3;
    min: GaussianSplatTuple3;
  };
  performance: {
    lod: number | undefined;
    maxGaussians: number | undefined;
    quality: 'auto' | 'high' | 'low' | 'medium' | 'ultra';
  };
}

export interface GaussianSplatConfigPayload {
  defaults: GaussianSplatRenderSettings;
  normalization: {
    originOffset: GaussianSplatTuple3;
    sourceForward: '+X' | '+Y' | '+Z' | '-X' | '-Y' | '-Z';
    sourceUp: '+X' | '+Y' | '+Z' | '-X' | '-Y' | '-Z';
    unitScale: number;
  };
}

export interface GaussianSplatUploadSession {
  byteLength: number;
  chunkSize: number;
  expiresAt: string;
  receivedBytes: number;
  uploadId: string;
}

export interface GaussianSplatConfigStatus {
  assetId: string;
  config: GaussianSplatConfigPayload & { source: { filename: string }; technical: Record<string, unknown> };
  public: boolean;
  thumbnailUrl: null | string;
}

export async function createGaussianSplatUploadApi(payload: {
  byteLength: number;
  filename: string;
  name: string;
  replaceConfigAssetId?: string;
}) {
  return requestClient.post<GaussianSplatUploadSession>(
    '/admin/resources/gaussian-splats/uploads',
    payload,
  );
}

export async function getGaussianSplatUploadApi(uploadId: string) {
  return requestClient.get<GaussianSplatUploadSession>(
    `/admin/resources/gaussian-splats/uploads/${encodeURIComponent(uploadId)}`,
  );
}

export async function uploadGaussianSplatChunkApi(
  uploadId: string,
  index: number,
  chunk: Blob,
) {
  return requestClient.put<{
    byteLength: number;
    complete?: boolean;
    receivedBytes: number;
  }>(
    `/admin/resources/gaussian-splats/uploads/${encodeURIComponent(uploadId)}/chunks/${index}`,
    chunk,
    {
      headers: { 'Content-Type': 'application/octet-stream' },
      timeout: 0,
    },
  );
}

export async function completeGaussianSplatUploadApi(uploadId: string) {
  return requestClient.post<{
    assetId: string;
    contentRevision: string;
    manifestUrl: string;
    sourceAssetId: string;
  }>(
    `/admin/resources/gaussian-splats/uploads/${encodeURIComponent(uploadId)}/complete`,
    undefined,
    { timeout: 0 },
  );
}

export async function getGaussianSplatConfigApi(assetId: string) {
  return requestClient.get<GaussianSplatConfigStatus>(
    `/admin/resources/gaussian-splats/${encodeURIComponent(assetId)}/status`,
  );
}

export async function updateGaussianSplatConfigApi(
  assetId: string,
  payload: GaussianSplatConfigPayload,
) {
  return requestClient.put(
    `/admin/resources/gaussian-splats/${encodeURIComponent(assetId)}/config`,
    payload,
  );
}

export async function uploadGaussianSplatCoverApi(assetId: string, cover: File) {
  const formData = new FormData();
  formData.append('cover', cover);
  return requestClient.post<{ thumbnailUrl: string }>(
    `/admin/resources/gaussian-splats/${encodeURIComponent(assetId)}/cover`,
    formData,
  );
}

export interface ResourceCategoryTreeItem {
  children: ResourceCategoryTreeItem[];
  createdAt: string;
  depth: number;
  hasChildren: boolean;
  id: string;
  name: string;
  parentId: null | string;
  path: ResourceCategoryPathItem[];
  updatedAt: string;
}

export interface ResourceCategoryEntryDirectory {
  createdAt: string;
  depth: number;
  hasChildren: boolean;
  id: string;
  kind: 'directory';
  name: string;
  parentId: null | string;
  path: ResourceCategoryPathItem[];
  pathIds: string[];
  pathNames: string[];
  updatedAt: string;
}

export type ResourceCategoryEntry = ResourceAssetItem | ResourceCategoryEntryDirectory;

export interface ResourceCategoryEntriesResult {
  currentDirectory: {
    id: string;
    name: string;
    parentId: null | string;
    path: ResourceCategoryPathItem[];
  };
  items: ResourceCategoryEntry[];
}

export interface ListResourceCategoryEntriesParams {
  categoryId?: string;
  deletedOnly?: boolean;
  includeDeleted?: boolean;
  recursive?: boolean;
}

export interface MergeCategoryPayload {
  moveChildren?: boolean;
  sourceCategoryId: string;
  targetCategoryId: string;
}

function normalizeGridPage<T>(result: ServerPageResult<T>): GridPageResult<T> {
  return {
    items: result.data || [],
    total: result.total || 0,
  };
}

export async function listResourceAssetsApi(params: ListResourceAssetsParams) {
  const response = await requestClient.get<ServerPageResult<ResourceAssetItem>>(
    '/admin/resources/assets',
    {
      params,
    },
  );
  return normalizeGridPage(response);
}

export async function getResourceAssetApi(id: string) {
  return requestClient.get<ResourceAssetItem>(`/admin/resources/assets/${id}`);
}

export async function downloadResourceAssetApi(id: string) {
  return requestClient.get<ArrayBuffer>(`/admin/resources/assets/${id}/download`, {
    responseType: 'arraybuffer',
  });
}

export async function createResourceAssetApi(payload: FormData) {
  return requestClient.post<{ asset: ResourceAssetItem }>('/admin/resources/assets', payload, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
}

export interface ResourcePackSummary {
  fileCount: number;
  kind: 'dem' | 'geometry';
  ktx2Count?: number;
  sourceZipName: null | string;
  textureCount: number;
  totalBytes: number;
  warnings: string[];
  runtimeGrid?: {
    url: string;
    bytes: number | null;
    format: string | null;
    compression: string | null;
  } | null;
  runtimeOrtho?: {
    url: string;
    bytes: number | null;
    format: string | null;
    compression: string | null;
    width: number | null;
    height: number | null;
  } | null;
}

export interface ResourcePackUploadResult {
  asset: ResourceAssetItem;
  category: ResourceCategoryItem;
  pack: ResourcePackSummary;
  reused: boolean;
}

// Terrain packs are uploaded, unpacked, converted and registered in one
// request. The global 10s request timeout is far too short for large DEM zips.
const TERRAIN_PACK_UPLOAD_TIMEOUT_MS = 30 * 60 * 1000;

/**
 * Uploads a 3dtiles-viewer terrain resource pack (zip). The server keeps the
 * archive only as an import envelope: geometry packs register scene.glb, while
 * DEM packs extract dem.json as the metadata asset and keep TIFs private.
 */
export async function uploadResourcePackApi(
  payload: FormData,
  options: { onUploadProgress?: (percent: number) => void } = {},
) {
  return requestClient.post<ResourcePackUploadResult>('/admin/resources/terrain-packs', payload, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
    timeout: TERRAIN_PACK_UPLOAD_TIMEOUT_MS,
    onUploadProgress: (event) => {
      if (!options.onUploadProgress) {
        return;
      }
      const total = Number(event.total ?? 0);
      const loaded = Number(event.loaded ?? 0);
      if (!total || !Number.isFinite(total) || total <= 0) {
        return;
      }
      options.onUploadProgress(Math.min(100, Math.round((loaded / total) * 100)));
    },
  });
}

export async function updateResourceAssetApi(id: string, payload: FormData) {
  return requestClient.put<ResourceAssetItem>(`/admin/resources/assets/${id}`, payload, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
}

export async function deleteResourceAssetApi(id: string) {
  return requestClient.delete(`/admin/resources/assets/${id}`);
}

export async function restoreResourceAssetApi(id: string) {
  return requestClient.post<ResourceAssetItem>(`/admin/resources/assets/${id}/restore`);
}

export async function bulkMoveResourceAssetsApi(payload: BulkMoveAssetsPayload) {
  return requestClient.post<{ matchedCount: number; modifiedCount: number }>(
    '/admin/resources/assets/bulk-move-category',
    payload,
  );
}

export async function bulkMoveResourceAssetsCategoryApi(payload: BulkMoveAssetsCategoryPayload) {
  return requestClient.post<{ matchedCount: number; modifiedCount: number }>(
    '/admin/resources/assets/bulk-move-category',
    {
      assetIds: payload.assetIds,
      targetCategoryId: payload.targetDirectoryId,
    },
  );
}

export async function bulkUpdateResourceAssetsApi(payload: BulkUpdateAssetsPayload) {
  return requestClient.post<{ matchedCount: number; modifiedCount: number }>(
    '/admin/resources/assets/bulk-update',
    payload,
  );
}

export async function listResourceCategoriesTreeApi() {
  return requestClient.get<ResourceCategoryTreeItem[]>('/admin/resources/categories');
}

export async function listResourceCategoryEntriesApi(params?: ListResourceCategoryEntriesParams | string) {
  const normalizedParams = typeof params === 'string' ? { categoryId: params } : params || {};
  return requestClient.get<ResourceCategoryEntriesResult>('/admin/resources/categories/entries', {
    params: normalizedParams,
  });
}

export async function createResourceCategoryTreeItemApi(payload: { name: string; parentId?: null | string }) {
  return requestClient.post<ResourceCategoryTreeItem>('/admin/resources/categories', payload);
}

export async function updateResourceCategoryTreeItemApi(id: string, payload: { name: string }) {
  return requestClient.put<ResourceCategoryTreeItem>(`/admin/resources/categories/${id}`, payload);
}

export async function deleteResourceCategoryTreeItemApi(id: string) {
  return requestClient.delete(`/admin/resources/categories/${id}`);
}

export async function moveResourceCategoryTreeItemApi(id: string, targetParentId: null | string) {
  return requestClient.post<ResourceCategoryTreeItem>(`/admin/resources/categories/${id}/move`, {
    targetParentId,
  });
}

export async function listResourceCategoriesApi() {
  return requestClient.get<ResourceCategoryItem[]>('/admin/resources/categories');
}

export async function createResourceCategoryApi(payload: {
  description?: string;
  name: string;
  parentId?: null | string;
}) {
  return requestClient.post<ResourceCategoryItem>('/admin/resources/categories', payload);
}

export async function updateResourceCategoryApi(
  id: string,
  payload: { description?: null | string; name?: string },
) {
  return requestClient.put<ResourceCategoryItem>(`/admin/resources/categories/${id}`, payload);
}

export async function deleteResourceCategoryApi(id: string) {
  return requestClient.delete(`/admin/resources/categories/${id}`);
}

export async function moveResourceCategoryApi(id: string, targetParentId: null | string) {
  return requestClient.post<ResourceCategoryItem>(`/admin/resources/categories/${id}/move`, {
    targetParentId,
  });
}

export async function mergeResourceCategoriesApi(payload: MergeCategoryPayload) {
  return requestClient.post<{
    deletedCategoryId: string;
    movedAssetCount: number;
    movedChildCount: number;
  }>('/admin/resources/categories/merge', payload);
}

export async function listResourceTagsApi() {
  return requestClient.get<ResourceTagItem[]>('/admin/resources/tags');
}

export async function createResourceTagApi(payload: { name?: string; names?: string[]; description?: string }) {
  return requestClient.post<{ tags: ResourceTagItem[]; createdTagIds?: string[] }>('/admin/resources/tags', payload);
}

export async function updateResourceTagApi(id: string, payload: { name: string; description?: null | string }) {
  return requestClient.put<ResourceTagItem>(`/admin/resources/tags/${id}`, payload);
}

export async function deleteResourceTagApi(id: string) {
  return requestClient.delete(`/admin/resources/tags/${id}`);
}

export async function listResourceSeriesApi() {
  return requestClient.get<ResourceSeriesItem[]>('/admin/resources/series');
}

export async function createResourceSeriesApi(payload: { name: string; description?: string | null }) {
  return requestClient.post<ResourceSeriesItem>('/admin/resources/series', payload);
}

export async function updateResourceSeriesApi(id: string, payload: { name: string; description?: string | null }) {
  return requestClient.put<ResourceSeriesItem>(`/admin/resources/series/${id}`, payload);
}

export async function deleteResourceSeriesApi(id: string) {
  return requestClient.delete(`/admin/resources/series/${id}`);
}

export function buildResourceDownloadUrl(id: string) {
  return `/api/admin/resources/assets/${id}/download`;
}

export async function refreshAssetManifestApi() {
  return requestClient.post('/resources/assets/manifest/refresh');
}
