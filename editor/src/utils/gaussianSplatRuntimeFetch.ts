import type { GaussianSplatFetch } from '@schema/gaussianSplatRuntime'
import { buildServerApiUrl } from '@/api/serverApiConfig'

type FetchImplementation = typeof globalThis.fetch

export type EditorGaussianSplatRuntimeFetchOptions = {
  fetchImpl?: FetchImplementation
  resolveApiUrl?: (path: string) => string
}

function isRootRelativeApiUrl(input: RequestInfo | URL): input is string {
  return typeof input === 'string' && input.startsWith('/api/')
}

/**
 * The shared Gaussian-splat runtime addresses the resource manifest with a
 * root-relative `/api/...` URL. That works when an app is served behind the
 * server, but the Editor is served by Vite (or the Editor domain), while its
 * API lives at the configured server base URL. Resolve only those API URLs;
 * absolute signed config/content URLs returned by the manifest must pass
 * through unchanged.
 */
export function createEditorGaussianSplatRuntimeFetch(
  options: EditorGaussianSplatRuntimeFetchOptions,
): GaussianSplatFetch {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const resolveApiUrl = options.resolveApiUrl ?? buildServerApiUrl

  return (input, init) => {
    const apiRequest = isRootRelativeApiUrl(input)
    const resolvedInput = apiRequest ? resolveApiUrl(input) : input
    return fetchImpl(resolvedInput, init)
  }
}
