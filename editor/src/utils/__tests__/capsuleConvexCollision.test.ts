import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY,
  createCapsuleCollisionWorld,
} from '@schema/capsuleCollision'

function createIndexedBoxGeometry(
  halfExtents: [number, number, number],
  triangleOrder: 'faces' | 'reversed' | 'rotated',
): THREE.BufferGeometry {
  const [x, y, z] = halfExtents
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -x, -y, -z,
    x, -y, -z,
    x, y, -z,
    -x, y, -z,
    -x, -y, z,
    x, -y, z,
    x, y, z,
    -x, y, z,
  ], 3))
  const triangles = [
    0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4,
    3, 7, 6, 3, 6, 2,
    0, 4, 7, 0, 7, 3,
    1, 2, 6, 1, 6, 5,
  ]
  if (triangleOrder === 'reversed') {
    const blocks: number[][] = []
    for (let index = 0; index < triangles.length; index += 3) {
      blocks.push(triangles.slice(index, index + 3))
    }
    geometry.setIndex(blocks.reverse().flat())
  } else if (triangleOrder === 'rotated') {
    const blocks: number[][] = []
    for (let index = 0; index < triangles.length; index += 3) {
      const block = triangles.slice(index, index + 3)
      blocks.push([block[1]!, block[2]!, block[0]!])
    }
    geometry.setIndex([
      ...blocks[7]!, ...blocks[2]!, ...blocks[10]!, ...blocks[0]!,
      ...blocks[5]!, ...blocks[9]!, ...blocks[3]!, ...blocks[11]!,
      ...blocks[6]!, ...blocks[1]!, ...blocks[8]!, ...blocks[4]!,
    ])
  } else {
    geometry.setIndex(triangles)
  }
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

function resolveAtBoxFace(params: {
  triangleOrder: 'faces' | 'reversed' | 'rotated'
  scaledByMesh: boolean
}) {
  const world = createCapsuleCollisionWorld()
  const halfExtents: [number, number, number] = [0.8169097466, 1.6831567500, 3.0184470672]
  const mesh = new THREE.Mesh(
    createIndexedBoxGeometry(params.scaledByMesh ? [0.5, 0.5, 0.5] : halfExtents, params.triangleOrder),
    new THREE.MeshBasicMaterial(),
  )
  mesh.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
  mesh.position.set(430.7249593417, 14.6698553501, -23.7413964198)
  if (params.scaledByMesh) {
    mesh.scale.set(halfExtents[0] * 2, halfExtents[1] * 2, halfExtents[2] * 2)
  }
  mesh.updateMatrixWorld(true)
  world.addMesh(mesh)

  const capsuleRadius = 0.35
  const object = new THREE.Object3D()
  object.position.set(
    mesh.position.x - halfExtents[0] - 0.2,
    mesh.position.y,
    mesh.position.z + 1.2,
  )
  object.updateMatrixWorld(true)
  return world.resolveCapsule(object, {
    radius: capsuleRadius,
    segment: new THREE.Line3(
      new THREE.Vector3(0, -0.5, 0),
      new THREE.Vector3(0, 0.5, 0),
    ),
  })
}

describe('closed convex capsule collision proxy', () => {
  it('returns one stable outward face contact regardless of triangle order', () => {
    const baseline = resolveAtBoxFace({ triangleOrder: 'faces', scaledByMesh: false })[0]
    expect(baseline?.normal.toArray()).toEqual([
      expect.closeTo(-1, 8),
      expect.closeTo(0, 8),
      expect.closeTo(0, 8),
    ])
    expect(baseline?.depth).toBeCloseTo(0.15, 7)

    for (const triangleOrder of ['reversed', 'rotated'] as const) {
      const hit = resolveAtBoxFace({ triangleOrder, scaledByMesh: false })[0]
      expect(hit?.normal.distanceTo(baseline!.normal)).toBeLessThan(1e-7)
      expect(hit?.depth).toBeCloseTo(baseline!.depth, 7)
    }
  })

  it('uses the world-space capsule radius under non-uniform box scale', () => {
    const hit = resolveAtBoxFace({ triangleOrder: 'faces', scaledByMesh: true })[0]
    expect(hit?.normal.x).toBeCloseTo(-1, 7)
    expect(hit?.normal.y).toBeCloseTo(0, 7)
    expect(hit?.normal.z).toBeCloseTo(0, 7)
    expect(hit?.depth).toBeCloseTo(0.15, 7)
  })

  it('pushes an overlapping capsule out through the nearest face when its center is inside', () => {
    const world = createCapsuleCollisionWorld()
    const mesh = new THREE.Mesh(
      createIndexedBoxGeometry([0.5, 0.5, 0.5], 'faces'),
      new THREE.MeshBasicMaterial(),
    )
    mesh.userData[CLOSED_CONVEX_CAPSULE_COLLISION_PROXY_USER_DATA_KEY] = true
    mesh.updateMatrixWorld(true)
    world.addMesh(mesh)
    const object = new THREE.Object3D()
    object.position.set(0.45, 0, 0)
    object.updateMatrixWorld(true)

    const hit = world.resolveCapsule(object, {
      radius: 0.35,
      segment: new THREE.Line3(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0, 0.1, 0)),
    })[0]

    expect(hit?.normal.x).toBeCloseTo(1, 7)
    expect(hit?.normal.y).toBeCloseTo(0, 7)
    expect(hit?.normal.z).toBeCloseTo(0, 7)
    expect(hit?.depth).toBeCloseTo(0.4, 7)
  })
})
