import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { applyMaterialOverrides } from '@schema/material'

describe('material texture retries', () => {
  it('retries a texture that failed to resolve on the previous refresh', async () => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#ffffff' }),
    )
    const texture = new THREE.Texture()
    texture.image = { width: 2, height: 2 }
    texture.needsUpdate = true
    const resolveTexture = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(texture)
    const config = {
      id: 'body-material',
      type: 'MeshStandardMaterial',
      color: '#ffffff',
      textures: {
        albedo: { assetId: 'body-texture', name: 'body texture' },
      },
    } as never

    applyMaterialOverrides(mesh, [config], { resolveTexture })
    await Promise.resolve()
    await Promise.resolve()

    applyMaterialOverrides(mesh, [config], { resolveTexture })
    await Promise.resolve()
    await Promise.resolve()

    expect(resolveTexture).toHaveBeenCalledTimes(2)
    expect((mesh.material as THREE.MeshStandardMaterial).map).toBe(texture)
  })
})
