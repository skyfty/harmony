import { afterEach, describe, expect, it } from 'vitest'
import { createGaussianSplatAssetConfig } from '@schema/gaussianSplatConfig'
import {
  configureGaussianSplatRuntimeFetch,
  resolveGaussianSplatAsset,
} from '@schema/gaussianSplatRuntime'

const ASSET_ID = '6b36549d57a51eb30b55b61d'
const CONTENT_ID = '713c58cdf53d1cf89ed9795b'
const CONFIG_URL = `http://v.touchmagic.cn/uploads/splats/assets/${ASSET_ID}/revisions/cfg-public/config.gsplat.json`
const EXPECTED_CONTENT_URL = `http://v.touchmagic.cn/uploads/splats/assets/${ASSET_ID}/revisions/${CONTENT_ID}/source.rad`
const PUBLIC_CONFIG = createGaussianSplatAssetConfig({
  assetId: ASSET_ID,
  source: {
    assetId: ASSET_ID,
    contentId: CONTENT_ID,
    filename: 'public.rad',
    mimeType: 'application/vnd.sparkjs.rad',
    byteLength: 1024,
    sha256: CONTENT_ID,
  },
  technical: {
    formatVersion: '1:gsplat',
    gaussianCount: 1,
    sourceBounds: null,
    normalizedBounds: { min: [-1, -1, -1], max: [1, 1, 1] },
    lodLevels: [0],
    chunkCount: 1,
  },
})

describe('public Gaussian-splat asset fallback', () => {
  afterEach(() => {
    configureGaussianSplatRuntimeFetch(null, { resolvePublicConfigUrl: null })
  })

  it('resolves config and CDN content from public catalog metadata without authentication', async () => {
    const requests: Array<{ url: string; authorization: string | null }> = []
    configureGaussianSplatRuntimeFetch(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      requests.push({
        url,
        authorization: new Headers(init?.headers).get('Authorization'),
      })
      if (url.includes('/api/resources/gaussian-splats/')) {
        return new Response('', { status: 401 })
      }
      return new Response(JSON.stringify(PUBLIC_CONFIG), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }, {
      resolvePublicConfigUrl: (assetId) => assetId === ASSET_ID ? CONFIG_URL : null,
    })

    const resolved = await resolveGaussianSplatAsset(ASSET_ID)

    expect(resolved.manifest.configUrl).toBe(CONFIG_URL)
    expect(resolved.manifest.contentUrl).toBe(EXPECTED_CONTENT_URL)
    expect(requests.every((request) => request.authorization === null)).toBe(true)
  })

  it('falls back to public CDN URLs when the manifest request is blocked by the platform', async () => {
    configureGaussianSplatRuntimeFetch(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('/api/resources/gaussian-splats/')) {
        throw new TypeError('Network request failed')
      }
      return new Response(JSON.stringify(PUBLIC_CONFIG), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }, {
      resolvePublicConfigUrl: (assetId) => assetId === ASSET_ID ? CONFIG_URL : null,
    })

    const resolved = await resolveGaussianSplatAsset(ASSET_ID)

    expect(resolved.manifest.configUrl).toBe(CONFIG_URL)
    expect(resolved.manifest.contentUrl).toBe(EXPECTED_CONTENT_URL)
  })
})
