import * as THREE from 'three'
import { FAST_KTX2_TRANSCODER_PATH, loadSharedKtx2Texture } from './ktx2Loader'
import { createCanvas } from './canvas'
import { resolveLimitedTextureSize } from './textureDimensionBudget'

function isKtx2Url(url: string): boolean {
  return /\.ktx2(?:\?.*)?$/i.test(url)
}

export async function loadTextureFromSourceUrl(url: string, options: { manager?: THREE.LoadingManager } = {}): Promise<THREE.Texture> {
  const normalized = url.trim()
  if (!normalized) {
    throw new Error('Texture source url is empty')
  }

  if (isKtx2Url(normalized)) {
    // Shared loader: one transcoder download + worker pool per session instead of
    // one per texture, and no throwaway WebGL context per texture.
    return await loadSharedKtx2Texture(normalized, {
      manager: options.manager,
      transcoderPath: FAST_KTX2_TRANSCODER_PATH,
    })
  }

  const loader = new THREE.TextureLoader(options.manager)
  return await loader.loadAsync(normalized)
}

/**
 * Downscale a decoded raster texture before its first GPU upload. This keeps
 * mini-program texture memory and upload cost bounded without requiring a
 * second asset-pack variant such as @1024.
 */
export function limitTextureImageDimension(
  texture: THREE.Texture | null | undefined,
  maxDimension: number,
): boolean {
  if (
    !texture
    || (texture as THREE.Texture & { isCompressedTexture?: boolean }).isCompressedTexture
    || !texture.image
  ) {
    return false
  }
  const image = texture.image as {
    width?: number
    height?: number
    data?: unknown
  }
  if (
    'data' in image
    || !Number.isFinite(image.width)
    || !Number.isFinite(image.height)
  ) {
    return false
  }
  const size = resolveLimitedTextureSize(
    Number(image.width),
    Number(image.height),
    maxDimension,
  )
  if (!size.changed) {
    return false
  }
  try {
    const canvas = createCanvas(size.width, size.height)
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context?.drawImage) {
      return false
    }
    context.drawImage(
      image as unknown as CanvasImageSource,
      0,
      0,
      size.width,
      size.height,
    )
    texture.image = canvas as unknown as typeof texture.image
    texture.needsUpdate = true
    return true
  } catch {
    return false
  }
}
