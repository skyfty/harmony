import type { GaussianSplatAssetConfig, GaussianSplatManifest } from './gaussianSplatConfig'
import { assertGaussianSplatAssetConfig } from './gaussianSplatConfig'

export interface ResolvedGaussianSplatAsset {
  manifest: GaussianSplatManifest
  config: GaussianSplatAssetConfig
}

export type GaussianSplatFetch = typeof fetch

let configuredFetch: GaussianSplatFetch | null = null

/**
 * Editor installs an authenticated fetch implementation here. Viewer, Tour and
 * the WeChat mini program use the platform fetch by default.
 */
export function configureGaussianSplatRuntimeFetch(fetchImpl: GaussianSplatFetch | null): void {
  configuredFetch = fetchImpl
}

function runtimeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const implementation = configuredFetch ?? globalThis.fetch
  if (typeof implementation !== 'function') {
    return Promise.reject(new Error('当前运行环境不支持读取高斯泼溅资产'))
  }
  return implementation(input, init)
}

function absoluteRuntimeUrl(value: string, baseUrl?: string): string {
  if (/^https?:\/\//i.test(value)) {
    return value
  }
  if (baseUrl) {
    return new URL(value, baseUrl).toString()
  }
  return value
}

export async function resolveGaussianSplatAsset(
  configAssetId: string,
  baseUrl?: string,
): Promise<ResolvedGaussianSplatAsset> {
  const assetId = configAssetId.trim()
  if (!assetId) {
    throw new Error('高斯泼溅组件没有关联配置资产')
  }
  const manifestUrl = absoluteRuntimeUrl(
    `/api/resources/gaussian-splats/${encodeURIComponent(assetId)}/manifest`,
    baseUrl,
  )
  const manifestResponse = await runtimeFetch(manifestUrl, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  if (!manifestResponse.ok) {
    throw new Error(`无法读取高斯泼溅资产清单 (${manifestResponse.status})`)
  }
  const manifestPayload = await manifestResponse.json() as unknown
  const manifest = (
    manifestPayload
    && typeof manifestPayload === 'object'
    && 'code' in manifestPayload
    && 'data' in manifestPayload
      ? (manifestPayload as { data: unknown }).data
      : manifestPayload
  ) as GaussianSplatManifest
  if (!manifest || manifest.assetId !== assetId || !manifest.configUrl || !manifest.contentUrl) {
    throw new Error('服务器返回的高斯泼溅资产清单无效')
  }
  const configResponse = await runtimeFetch(absoluteRuntimeUrl(manifest.configUrl, manifestUrl), {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  if (!configResponse.ok) {
    throw new Error(`无法读取高斯泼溅配置资产 (${configResponse.status})`)
  }
  const config: unknown = await configResponse.json()
  assertGaussianSplatAssetConfig(config)
  if (
    config.assetId !== assetId
    || manifest.configAssetId !== assetId
    || config.source.contentId !== manifest.contentRevision
  ) {
    throw new Error('高斯泼溅配置与服务器清单不一致')
  }
  return {
    manifest: {
      ...manifest,
      configUrl: absoluteRuntimeUrl(manifest.configUrl, manifestUrl),
      contentUrl: absoluteRuntimeUrl(manifest.contentUrl, manifestUrl),
    },
    config,
  }
}
