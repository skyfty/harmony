import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { rebuildGltfScene } from '@schema/gltfParse'
import { serializeParsedGltfScene } from '@schema/gltfParseSerialize'

function createSkinnedCharacter() {
  const root = new THREE.Group()
  root.name = 'character'
  const bone = new THREE.Bone()
  bone.name = 'Hips'
  bone.position.set(0, 1, 0)
  root.add(bone)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,
    1, 0, 0,
    0, 1, 0,
  ], 3))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
  ], 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([
    1, 0, 0, 0,
    1, 0, 0, 0,
    1, 0, 0, 0,
  ], 4))

  const mesh = new THREE.SkinnedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: 0xffffff }),
  )
  mesh.name = 'shirt'
  const skeleton = new THREE.Skeleton([bone])
  mesh.bind(skeleton)
  root.add(mesh)
  const clip = new THREE.AnimationClip('idle', 1, [
    new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 1, 0, 0, 1.2, 0]),
  ])
  ;(root as THREE.Object3D & { animations?: THREE.AnimationClip[] }).animations = [clip]
  return { root, bone, mesh, clip }
}

describe('worker GLB descriptor SkinnedMesh support', () => {
  it('round-trips bones, skin attributes, bind matrices and animation roots', async () => {
    const { root, mesh, clip } = createSkinnedCharacter()
    const descriptor = await serializeParsedGltfScene(root, [clip])
    expect(descriptor).not.toBeNull()

    const rebuilt = await rebuildGltfScene(descriptor!)
    const rebuiltBone = rebuilt.getObjectByName('Hips')
    let rebuiltMeshCandidate: THREE.Object3D | null = null
    rebuilt.traverse((object) => {
      if (object instanceof THREE.SkinnedMesh) {
        rebuiltMeshCandidate = object
      }
    })
    const rebuiltMesh = rebuiltMeshCandidate as THREE.SkinnedMesh | null

    expect(rebuiltBone).toBeInstanceOf(THREE.Bone)
    expect(rebuiltMesh?.skeleton.bones[0]).toBe(rebuiltBone)
    expect(rebuiltMesh?.geometry.getAttribute('skinIndex')?.itemSize).toBe(4)
    expect(rebuiltMesh?.geometry.getAttribute('skinWeight')?.itemSize).toBe(4)
    expect(rebuiltMesh?.bindMatrix.elements).toEqual(mesh.bindMatrix.elements)
    expect((rebuilt as THREE.Object3D & { animations?: THREE.AnimationClip[] }).animations?.[0]?.name)
      .toBe('idle')
  })
})
