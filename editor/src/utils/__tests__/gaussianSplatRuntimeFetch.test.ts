import { describe, expect, it } from 'vitest'
import { createEditorGaussianSplatRuntimeFetch } from '../gaussianSplatRuntimeFetch'

const MANIFEST_PATH = '/api/resources/gaussian-splats/asset-1/manifest'
const SERVER_MANIFEST_URL = 'https://resource.example/api/resources/gaussian-splats/asset-1/manifest'

describe('Editor Gaussian-splat runtime fetch', () => {
  it('resolves manifest requests against the configured server API', async () => {
    const calls: Array<{ input: RequestInfo | URL; init: RequestInit | undefined }> = []
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ input, init })
      return new Response('{}')
    }) as typeof globalThis.fetch
    const runtimeFetch = createEditorGaussianSplatRuntimeFetch({
      fetchImpl,
      resolveApiUrl: (path) => `https://resource.example${path}`,
    })

    await runtimeFetch(MANIFEST_PATH, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })

    expect(calls).toHaveLength(1)
    expect(calls[0]!.input).toBe(SERVER_MANIFEST_URL)
    const headers = new Headers(calls[0]!.init?.headers)
    expect(headers.get('Accept')).toBe('application/json')
    expect(calls[0]!.init?.cache).toBe('no-store')
  })

  it('passes absolute CDN asset URLs through unchanged', async () => {
    const assetUrl = 'https://cdn.example/splats/assets/asset-1/revisions/content/source.rad'
    let requestedInput: RequestInfo | URL | undefined
    let requestedInit: RequestInit | undefined
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedInput = input
      requestedInit = init
      return new Response('{}')
    }) as typeof globalThis.fetch
    const runtimeFetch = createEditorGaussianSplatRuntimeFetch({
      fetchImpl,
      resolveApiUrl: () => {
        throw new Error('absolute asset URLs must not be resolved as API paths')
      },
    })

    await runtimeFetch(assetUrl)

    expect(requestedInput).toBe(assetUrl)
    expect(new Headers(requestedInit?.headers).has('Authorization')).toBe(false)
  })
})
