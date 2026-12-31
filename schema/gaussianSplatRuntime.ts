import type { GaussianSplatAssetConfig, GaussianSplatManifest } from './gaussianSplatConfig'
import { assertGaussianSplatAssetConfig } from './gaussianSplatConfig'

export interface ResolvedGaussianSplatAsset {
  manifest: GaussianSplatManifest
  config: GaussianSplatAssetConfig
}

export type GaussianSplatFetch = typeof fetch

let configuredFetch: GaussianSplatFetch | null = null
let configuredPublicConfigUrlResolver: ((assetId: string) => string | null | undefined | Promise<string | null | undefined>) | null = null

/**
 * Hosts can resolve the shared `/api/...` URL against their configured server.
 * Viewer, Tour and the WeChat mini program use the platform fetch by default.
 */
export function configureGaussianSplatRuntimeFetch(
  fetchImpl: GaussianSplatFetch | null,
  options?: {
    resolvePublicConfigUrl?: ((assetId: string) => string | null | undefined | Promise<string | null | undefined>) | null
  },
): void {
  configuredFetch = fetchImpl
  if (options && 'resolvePublicConfigUrl' in options) {
    configuredPublicConfigUrlResolver = options.resolvePublicConfigUrl ?? null
  }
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

function unwrapGatewayPayload(payload: unknown): unknown {
  return (
    payload
    && typeof payload === 'object'
    && 'code' in payload
    && 'data' in payload
      ? (payload as { data: unknown }).data
      : payload
  )
}

async function readValidatedConfig(url: string, assetId: string): Promise<GaussianSplatAssetConfig> {
  const response = await runtimeFetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(`无法读取高斯泼溅配置资产 (${response.status})`)
  }
  const config: unknown = await response.json()
  assertGaussianSplatAssetConfig(config)
  if (config.assetId !== assetId) {
    throw new Error('高斯泼溅配置与资产标识不一致')
  }
  return config
}

function publicContentUrl(configUrl: string, contentId: string): string {
  const configPattern = /\/revisions\/[^/?#]+\/config\.gsplat\.json(?=$|[?#])/i
  if (!configPattern.test(configUrl)) {
    throw new Error('公开高斯资产配置地址不包含可解析的内容版本')
  }
  return configUrl.replace(
    configPattern,
    `/revisions/${encodeURIComponent(contentId)}/source.rad`,
  )
}

async function resolvePublicGaussianSplatAsset(
  assetId: string,
  failure: string,
): Promise<ResolvedGaussianSplatAsset> {
  let configUrl: string | null | undefined
  try {
    configUrl = await configuredPublicConfigUrlResolver?.(assetId)
  } catch (error) {
    console.warn('[GaussianSplatRuntime] Failed to resolve public config URL', error)
  }
  if (!configUrl?.trim()) {
    throw new Error(failure)
  }
  const resolvedConfigUrl = configUrl.trim()
  const config = await readValidatedConfig(resolvedConfigUrl, assetId)
  const configRevision = /\/revisions\/([^/?#]+)\/config\.gsplat\.json(?:$|[?#])/i.exec(resolvedConfigUrl)?.[1] ?? ''
  return {
    manifest: {
      assetId,
      configAssetId: assetId,
      configRevision,
      configUrl: resolvedConfigUrl,
      contentUrl: publicContentUrl(resolvedConfigUrl, config.source.contentId),
      contentRevision: config.source.contentId,
    },
    config,
  }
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
  let manifestResponse: Response
  try {
    manifestResponse = await runtimeFetch(manifestUrl, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
  } catch (error) {
    if (!configuredPublicConfigUrlResolver) {
      throw error
    }
    return resolvePublicGaussianSplatAsset(
      assetId,
      `无法连接高斯泼溅资产清单：${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (!manifestResponse.ok) {
    await manifestResponse.body?.cancel().catch(() => undefined)
    return resolvePublicGaussianSplatAsset(
      assetId,
      `无法读取高斯泼溅资产清单 (${manifestResponse.status})`,
    )
  }
  const manifestPayload = await manifestResponse.json() as unknown
  const manifest = unwrapGatewayPayload(manifestPayload) as GaussianSplatManifest
  if (!manifest || manifest.assetId !== assetId || !manifest.configUrl || !manifest.contentUrl) {
    throw new Error('服务器返回的高斯泼溅资产清单无效')
  }
  const configUrl = absoluteRuntimeUrl(manifest.configUrl, manifestUrl)
  const config = await readValidatedConfig(configUrl, assetId)
  if (
    manifest.configAssetId !== assetId
    || config.source.contentId !== manifest.contentRevision
  ) {
    throw new Error('高斯泼溅配置与服务器清单不一致')
  }
  return {
    manifest: {
      ...manifest,
      configUrl,
      contentUrl: absoluteRuntimeUrl(manifest.contentUrl, manifestUrl),
    },
    config,
  }
}
