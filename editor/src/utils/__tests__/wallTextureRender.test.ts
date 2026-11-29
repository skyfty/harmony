import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import {
  WALL_COMPONENT_TYPE,
  clampWallProps,
  createDefaultWallTextureMapping,
  resolveWallComponentPropsFromMesh,
  type WallCornerModelRule,
  type WallTextureMapping,
} from '@schema/components'
import { createWallRenderGroup, type WallTextureResource } from '@schema/wallMesh'
import {
  buildWallDynamicMeshFromWorldSegments,
  buildWallUpdateRenderOptions,
} from '@/stores/wallUtils'
import { shouldPreserveTextureWallNodeMaterials } from '@schema/wallRenderMode'
import {
  BUILTIN_AIR_WALL_PRESET,
  collectWallPresetDependencyAssetIds,
  normalizeWallPresetDataAssetIds,
  parseWallPresetData,
} from '@/stores/wallPresetActions'
import { WALL_PRESET_FORMAT_VERSION } from '@/utils/wallPreset'
import { buildWallMesh } from '@schema/sceneGraph/dynamicMeshes/wall'
import { collectSceneNodeDependencyAssetIds } from '@/utils/sceneAssetCollectors'
import { computeWallDynamicMeshSignature } from '@/components/editor/WallRenderer'

function makeTextureResource(width = 2, height = 1): WallTextureResource {
  const texture = new THREE.Texture()
  texture.image = { width, height }
  texture.needsUpdate = true
  return { texture, width, height }
}

function makeCornerRule(overrides: Partial<WallCornerModelRule> = {}): WallCornerModelRule {
  return {
    bodyAssetId: null,
    headAssetId: null,
    footAssetId: null,
    bodyTextureAssetId: null,
    headTextureAssetId: null,
    footTextureAssetId: null,
    bodyOffsetLocal: { x: 0, y: 0, z: 0 },
    headOffsetLocal: { x: 0, y: 0, z: 0 },
    footOffsetLocal: { x: 0, y: 0, z: 0 },
    bodyForwardAxis: '+z',
    bodyYawDeg: 0,
    headForwardAxis: '+z',
    headYawDeg: 0,
    footForwardAxis: '+z',
    footYawDeg: 0,
    angle: 90,
    tolerance: 5,
    jointTrim: { start: 0.5, end: 0.5 },
    ...overrides,
  }
}

function buildStraightWall(length = 6) {
  const built = buildWallDynamicMeshFromWorldSegments(
    [{ start: { x: 0, y: 0, z: 0 }, end: { x: length, y: 0, z: 0 } }],
    { height: 3, width: 0.2, thickness: 0.2 },
  )
  if (!built) {
    throw new Error('Failed to build wall fixture')
  }
  return built.definition
}

describe('wall texture rendering', () => {
  it('preserves texture mode and migrates missing texture ids to null', () => {
    const base = resolveWallComponentPropsFromMesh(buildStraightWall())
    const props = clampWallProps({
      ...base,
      wallRenderMode: 'texture',
      bodyTextureAssetId: undefined,
      headTextureAssetId: undefined,
      footTextureAssetId: undefined,
    })

    expect(props.wallRenderMode).toBe('texture')
    expect(props.bodyTextureAssetId).toBeNull()
    expect(props.bodyTextureLayout).toBe('stretch')
    expect(props.bodyHeightMeters).toBe(0)
    expect(props.bodyVerticalAnchor).toBe('fill')
    expect(props.bodyOffsetY).toBe(0)
    expect(props.postTextureAssetId).toBeNull()
    expect(props.postSpacingMeters).toBe(4)
    expect(props.postWidthMeters).toBe(0)
    expect(props.postHeightMeters).toBe(0)
    expect(props.postOffsetLocal).toEqual({ x: 0, y: 0, z: 0 })
    expect(props.bodyTextureMapping).toEqual(createDefaultWallTextureMapping())
    expect(props.postTextureMapping).toEqual(createDefaultWallTextureMapping())
    expect(props.headTextureMapping).toEqual(createDefaultWallTextureMapping())
    expect(props.footTextureMapping).toEqual(createDefaultWallTextureMapping())
    expect(props.postFacing).toBe('wall')
    expect(props.headTextureAssetId).toBeNull()
    expect(props.footTextureAssetId).toBeNull()
  })

  it('normalizes texture mapping ranges and invalid wrap values', () => {
    const base = resolveWallComponentPropsFromMesh(buildStraightWall())
    const props = clampWallProps({
      ...base,
      bodyTextureMapping: {
        repeat: { u: 0, v: 1000 },
        offset: { u: -200, v: 200 },
        wrap: { u: 'invalid' as any, v: 'invalid' as any },
      },
    })

    expect(props.bodyTextureMapping.repeat).toEqual({ u: 0.01, v: 100 })
    expect(props.bodyTextureMapping.offset).toEqual({ u: -100, v: 100 })
    expect(props.bodyTextureMapping.wrap).toEqual({ u: 'repeat', v: 'clamp' })
  })

  it('keeps texture settings when wall dimensions rebuild the runtime group', () => {
    const base = resolveWallComponentPropsFromMesh(buildStraightWall())
    const options = buildWallUpdateRenderOptions({
      ...base,
      wallRenderMode: 'texture',
      bodyTextureAssetId: 'body-image',
      bodyTextureLayout: 'repeat',
      bodyHeightMeters: 0.45,
      bodyVerticalAnchor: 'top',
      bodyOffsetY: -0.2,
      headTextureAssetId: 'head-image',
      footTextureAssetId: 'foot-image',
      postTextureAssetId: 'post-image',
      postSpacingMeters: 3.5,
      postWidthMeters: 0.36,
      postHeightMeters: 2.6,
      postOffsetLocal: { x: 0.1, y: 0.2, z: -0.03 },
      headAssetHeight: 0.4,
      footAssetHeight: 0.2,
      postFacing: 'camera',
      postTextureMapping: {
        repeat: { u: 1.5, v: 1 },
        offset: { u: 0.25, v: 0 },
        wrap: { u: 'repeat', v: 'clamp' },
      },
    })

    expect(options.wallRenderMode).toBe('texture')
    expect(options.bodyTextureAssetId).toBe('body-image')
    expect(options.bodyTextureLayout).toBe('repeat')
    expect(options.bodyHeightMeters).toBe(0.45)
    expect(options.bodyVerticalAnchor).toBe('top')
    expect(options.bodyOffsetY).toBe(-0.2)
    expect(options.headTextureAssetId).toBe('head-image')
    expect(options.footTextureAssetId).toBe('foot-image')
    expect(options.postTextureAssetId).toBe('post-image')
    expect(options.postSpacingMeters).toBe(3.5)
    expect(options.postWidthMeters).toBe(0.36)
    expect(options.postHeightMeters).toBe(2.6)
    expect(options.postOffsetLocal).toEqual({ x: 0.1, y: 0.2, z: -0.03 })
    expect(options.headAssetHeight).toBe(0.4)
    expect(options.footAssetHeight).toBe(0.2)
    expect(options.postFacing).toBe('camera')
    expect(options.postTextureMapping?.repeat.u).toBe(1.5)
    expect(options.postTextureMapping?.offset.u).toBe(0.25)
  })

  it('creates an alpha-tested double-sided body sheet without a procedural box', () => {
    const definition = buildStraightWall()
    const baselineY = Number(definition.chains[0]?.points[0]?.y ?? 0)
    const group = createWallRenderGroup(
      definition,
      { texturesByAssetId: { body: makeTextureResource() } },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
      },
    )
    const meshes: THREE.Mesh[] = []
    group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) {
        meshes.push(object as THREE.Mesh)
      }
    })

    expect(meshes).toHaveLength(1)
    const material = meshes[0]!.material as THREE.MeshLambertMaterial
    expect(material).toBeInstanceOf(THREE.MeshLambertMaterial)
    expect(material.alphaTest).toBe(0.5)
    expect(material.transparent).toBe(false)
    expect(material.depthWrite).toBe(true)
    expect(material.side).toBe(THREE.DoubleSide)
    expect(material.map?.colorSpace).toBe(THREE.SRGBColorSpace)

    meshes[0]!.geometry.computeBoundingBox()
    expect(meshes[0]!.geometry.boundingBox?.min.y).toBeCloseTo(baselineY)
    expect(meshes[0]!.geometry.boundingBox?.max.y).toBeCloseTo(baselineY + 3)
  })

  it('applies per-part repeat, offset, and wrap settings to texture materials', () => {
    const mapping: WallTextureMapping = {
      repeat: { u: 2.5, v: 1.25 },
      offset: { u: 0.2, v: -0.1 },
      wrap: { u: 'clamp', v: 'repeat' },
    }
    const group = createWallRenderGroup(
      buildStraightWall(),
      { texturesByAssetId: { body: makeTextureResource() } },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        bodyTextureMapping: mapping,
      },
    )
    const mesh = group.children.find((child): child is THREE.Mesh => (child as THREE.Mesh).isMesh)!
    const material = mesh.material as THREE.MeshLambertMaterial
    const texture = material.map!

    expect(texture.wrapS).toBe(THREE.ClampToEdgeWrapping)
    expect(texture.wrapT).toBe(THREE.RepeatWrapping)
    expect(texture.repeat.x).toBeCloseTo(2.5)
    expect(texture.repeat.y).toBeCloseTo(1.25)
    expect(texture.offset.x).toBeCloseTo(0.2)
    expect(texture.offset.y).toBeCloseTo(-0.1)
  })

  it('resolves Body height, vertical anchor, and clamped Y offset', () => {
    const definition = buildStraightWall(6)
    const baselineY = Number(definition.chains[0]?.points[0]?.y ?? 0)
    const bodyBounds = (
      bodyVerticalAnchor: 'fill' | 'top' | 'center' | 'bottom',
      bodyHeightMeters: number,
      bodyOffsetY: number,
    ) => {
      const group = createWallRenderGroup(
        definition,
        { texturesByAssetId: { body: makeTextureResource(1, 1) } },
        {
          wallRenderMode: 'texture',
          bodyTextureAssetId: 'body',
          bodyHeightMeters,
          bodyVerticalAnchor,
          bodyOffsetY,
        },
      )
      const mesh = group.children.find(
        (child): child is THREE.Mesh =>
          (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'body',
      )!
      mesh.geometry.computeBoundingBox()
      return mesh.geometry.boundingBox!
    }

    expect(bodyBounds('fill', 0, 0).min.y).toBeCloseTo(baselineY)
    expect(bodyBounds('fill', 0, 0).max.y).toBeCloseTo(baselineY + 3)
    expect(bodyBounds('bottom', 0.5, 0).min.y).toBeCloseTo(baselineY)
    expect(bodyBounds('bottom', 0.5, 0).max.y).toBeCloseTo(baselineY + 0.5)
    expect(bodyBounds('center', 0.5, 0).min.y).toBeCloseTo(baselineY + 1.25)
    expect(bodyBounds('center', 0.5, 0).max.y).toBeCloseTo(baselineY + 1.75)
    expect(bodyBounds('top', 0.5, -0.15).min.y).toBeCloseTo(baselineY + 2.35)
    expect(bodyBounds('top', 0.5, -0.15).max.y).toBeCloseTo(baselineY + 2.85)
    expect(bodyBounds('top', 0.5, 10).min.y).toBeCloseTo(baselineY + 2.5)
    expect(bodyBounds('top', 0.5, 10).max.y).toBeCloseTo(baselineY + 3)
  })

  it('stretches Body per bay and repeats Body continuously along the wall', () => {
    const definition = buildStraightWall(12)
    const bodyUvRange = (
      bodyTextureLayout: 'stretch' | 'repeat',
      postTextureAssetId: string | null,
    ) => {
      const group = createWallRenderGroup(
        definition,
        {
          texturesByAssetId: {
            body: makeTextureResource(1, 1),
            post: makeTextureResource(1, 4),
          },
        },
        {
          wallRenderMode: 'texture',
          bodyTextureAssetId: 'body',
          bodyTextureLayout,
          bodyHeightMeters: 1,
          bodyVerticalAnchor: 'top',
          postTextureAssetId,
          postSpacingMeters: 4,
        },
      )
      const mesh = group.children.find(
        (child): child is THREE.Mesh =>
          (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'body',
      )!
      const uv = mesh.geometry.getAttribute('uv')
      let minU = Number.POSITIVE_INFINITY
      let maxU = Number.NEGATIVE_INFINITY
      for (let index = 0; index < uv.count; index += 1) {
        minU = Math.min(minU, uv.getX(index))
        maxU = Math.max(maxU, uv.getX(index))
      }
      return { minU, maxU, indexCount: mesh.geometry.getIndex()?.count ?? 0 }
    }

    const stretchWithPosts = bodyUvRange('stretch', 'post')
    expect(stretchWithPosts.minU).toBeCloseTo(0)
    expect(stretchWithPosts.maxU).toBeCloseTo(1)
    expect(stretchWithPosts.indexCount).toBe(18)

    const repeatWithPosts = bodyUvRange('repeat', 'post')
    expect(repeatWithPosts.minU).toBeCloseTo(0.001, 3)
    expect(repeatWithPosts.maxU).toBeGreaterThan(10)

    expect(bodyUvRange('stretch', null).maxU).toBeCloseTo(1)
    expect(bodyUvRange('repeat', null).maxU).toBeCloseTo(12)
  })

  it('renders one upright camera-following post at every open end and interval', () => {
    const group = createWallRenderGroup(
      buildStraightWall(12),
      {
        texturesByAssetId: {
          body: makeTextureResource(1, 1),
          post: makeTextureResource(1, 4),
        },
      },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        postTextureAssetId: 'post',
        postSpacingMeters: 4,
        postFacing: 'camera',
      },
    )
    const posts = group.children.filter(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && child.userData.wallPostFacing === 'camera',
    )

    expect(posts).toHaveLength(4)
    for (const post of posts) {
      expect(post.userData.wallTexturePart).toBe('post')
      post.geometry.computeBoundingBox()
      expect(post.geometry.boundingBox?.getSize(new THREE.Vector3()).y).toBeCloseTo(3)
      expect(post.geometry.boundingBox?.getSize(new THREE.Vector3()).x).toBeCloseTo(0.75)
    }
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(8, 12, 9)
    camera.lookAt(posts[1]!.position)
    posts[1]!.onBeforeRender(
      null as any,
      null as any,
      camera,
      posts[1]!.geometry,
      posts[1]!.material as THREE.Material,
      null as any,
    )
    expect(posts[1]!.quaternion.x).toBeCloseTo(0)
    expect(posts[1]!.quaternion.z).toBeCloseTo(0)
    expect(posts.map((post) => post.position.x)).toEqual([-6, -2, 2, 6])
  })

  it('applies post width, height, and local offset to camera and wall-facing posts', () => {
    const definition = buildStraightWall(8)
    const baselineY = Number(definition.chains[0]?.points[0]?.y ?? 0)
    const assets = {
      texturesByAssetId: {
        post: makeTextureResource(1, 4),
      },
    }
    const postOffsetLocal = { x: 0.2, y: 0.5, z: -0.3 }

    const cameraGroup = createWallRenderGroup(definition, assets, {
      wallRenderMode: 'texture',
      postTextureAssetId: 'post',
      postSpacingMeters: 4,
      postWidthMeters: 0.4,
      postHeightMeters: 2,
      postOffsetLocal,
      postFacing: 'camera',
    })
    const cameraPosts = cameraGroup.children.filter(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && child.userData.wallPostFacing === 'camera',
    )
    expect(cameraPosts).toHaveLength(3)
    cameraPosts.forEach((post, index) => {
      post.geometry.computeBoundingBox()
      const size = post.geometry.boundingBox!
      expect(size.getSize(new THREE.Vector3()).x).toBeCloseTo(0.4)
      expect(size.getSize(new THREE.Vector3()).y).toBeCloseTo(2)
      expect(post.position.x).toBeCloseTo([-4, 0, 4][index]! + postOffsetLocal.x)
      expect(post.position.y).toBeCloseTo(baselineY + postOffsetLocal.y + 1)
      expect(post.position.z).toBeCloseTo(postOffsetLocal.z)
    })

    const wallGroup = createWallRenderGroup(definition, assets, {
      wallRenderMode: 'texture',
      postTextureAssetId: 'post',
      postSpacingMeters: 100,
      postWidthMeters: 0.4,
      postHeightMeters: 2,
      postOffsetLocal,
      postFacing: 'wall',
    })
    const fixedPost = wallGroup.children.find(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'post',
    )!
    fixedPost.geometry.computeBoundingBox()
    const fixedBounds = fixedPost.geometry.boundingBox!
    expect(fixedBounds.min.y).toBeCloseTo(baselineY + postOffsetLocal.y)
    expect(fixedBounds.max.y).toBeCloseTo(baselineY + postOffsetLocal.y + 2)
    expect(fixedBounds.min.z).toBeCloseTo(postOffsetLocal.z)
    expect(fixedBounds.max.z).toBeCloseTo(postOffsetLocal.z)
  })

  it('includes post geometry in the wall render signature', () => {
    const definition = buildStraightWall()
    const base = {
      wallRenderMode: 'texture' as const,
      postTextureAssetId: 'post',
      postSpacingMeters: 4,
      postWidthMeters: 0,
      postHeightMeters: 0,
      postOffsetLocal: { x: 0, y: 0, z: 0 },
    }
    const baseline = computeWallDynamicMeshSignature(definition, base)

    expect(computeWallDynamicMeshSignature(definition, { ...base, postWidthMeters: 0.4 })).not.toBe(baseline)
    expect(computeWallDynamicMeshSignature(definition, { ...base, postHeightMeters: 2.5 })).not.toBe(baseline)
    expect(computeWallDynamicMeshSignature(definition, {
      ...base,
      postOffsetLocal: { x: 0, y: 0.2, z: 0 },
    })).not.toBe(baseline)
  })

  it('connects Body under fixed and camera-facing posts with a hidden seam', () => {
    const definition = buildStraightWall(8)
    const assets = {
      texturesByAssetId: {
        body: makeTextureResource(1, 1),
        post: makeTextureResource(1, 4),
      },
    }
    const bodyMinAbsX = (postFacing: 'wall' | 'camera') => {
      const group = createWallRenderGroup(definition, assets, {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        postTextureAssetId: 'post',
        postSpacingMeters: 4,
        postFacing,
      })
      const bodyMesh = group.children.find(
        (child): child is THREE.Mesh =>
          (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'body',
      )!
      const position = bodyMesh.geometry.getAttribute('position')
      const values: number[] = []
      for (let index = 0; index < position.count; index += 1) {
        values.push(Math.abs(position.getX(index)))
      }
      return Math.min(...values)
    }

    // A 2mm seam is covered by both post rendering paths.
    expect(bodyMinAbsX('camera')).toBeCloseTo(0.001, 3)
    expect(bodyMinAbsX('wall')).toBeCloseTo(0.001, 3)

    const fixedGroup = createWallRenderGroup(definition, assets, {
      wallRenderMode: 'texture',
      bodyTextureAssetId: 'body',
      postTextureAssetId: 'post',
      postSpacingMeters: 4,
      postFacing: 'wall',
    })
    const fixedPost = fixedGroup.children.find(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'post',
    )!
    const fixedPostMaterial = fixedPost.material as THREE.MeshLambertMaterial
    expect(fixedPostMaterial.polygonOffset).toBe(true)
    expect(fixedPostMaterial.polygonOffsetFactor).toBe(-1)
  })

  it('keeps one upright camera-following post at a sharp wall bend', () => {
    const built = buildWallDynamicMeshFromWorldSegments(
      [
        { start: { x: 0, y: 0, z: 0 }, end: { x: 6, y: 0, z: 0 } },
        { start: { x: 6, y: 0, z: 0 }, end: { x: 6, y: 0, z: 6 } },
      ],
      { height: 3, width: 0.2, thickness: 0.2 },
    )
    if (!built) {
      throw new Error('Failed to build bent wall fixture')
    }
    const group = createWallRenderGroup(
      built.definition,
      {
        texturesByAssetId: {
          post: makeTextureResource(1, 4),
        },
      },
      {
        wallRenderMode: 'texture',
        postTextureAssetId: 'post',
        postSpacingMeters: 100,
        postFacing: 'camera',
      },
    )
    const posts = group.children.filter(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && child.userData.wallPostFacing === 'camera',
    )

    expect(posts).toHaveLength(3)
  })

  it('keeps the existing procedural wall path for model render modes', () => {
    const group = createWallRenderGroup(buildStraightWall(), {}, { wallRenderMode: 'stretch' })
    const meshes = group.children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).isMesh)
    expect(meshes).toHaveLength(1)
    expect(meshes[0]!.name).toBe('WallMesh')
    expect(meshes[0]!.material).toBeInstanceOf(THREE.MeshStandardMaterial)
  })

  it('places body, head and foot in non-overlapping height bands', () => {
    const definition = buildStraightWall()
    const baselineY = Number(definition.chains[0]?.points[0]?.y ?? 0)
    const group = createWallRenderGroup(
      definition,
      {
        texturesByAssetId: {
          body: makeTextureResource(),
          head: makeTextureResource(),
          foot: makeTextureResource(),
        },
      },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        headTextureAssetId: 'head',
        footTextureAssetId: 'foot',
        headAssetHeight: 1,
        footAssetHeight: 0.5,
      },
    )
    const bounds = new Map<string, THREE.Box3>()
    group.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) {
        return
      }
      mesh.geometry.computeBoundingBox()
      const box = mesh.geometry.boundingBox
      if (box) {
        bounds.set(String(mesh.userData.wallTexturePart), box)
      }
    })

    expect(bounds.get('foot')?.min.y).toBeCloseTo(baselineY)
    expect(bounds.get('foot')?.max.y).toBeCloseTo(baselineY + 0.5)
    expect(bounds.get('body')?.min.y).toBeCloseTo(baselineY + 0.5)
    expect(bounds.get('body')?.max.y).toBeCloseTo(baselineY + 2)
    expect(bounds.get('head')?.min.y).toBeCloseTo(baselineY + 2)
    expect(bounds.get('head')?.max.y).toBeCloseTo(baselineY + 3)
  })

  it('creates equal bays with full-height posts and one Body panel per bay', () => {
    const group = createWallRenderGroup(
      buildStraightWall(12),
      {
        texturesByAssetId: {
          body: makeTextureResource(1, 1),
          post: makeTextureResource(1, 4),
        },
      },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        postTextureAssetId: 'post',
        postSpacingMeters: 4,
      },
    )
    const meshes = group.children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).isMesh)
    const postMesh = meshes.find((mesh) => mesh.userData.wallTexturePart === 'post')
    const bodyMesh = meshes.find((mesh) => mesh.userData.wallTexturePart === 'body')

    expect(postMesh?.geometry.getIndex()?.count).toBe(24)
    expect(bodyMesh?.geometry.getIndex()?.count).toBe(18)
    expect(postMesh).toBeDefined()
    postMesh!.geometry.computeBoundingBox()
    expect(postMesh!.geometry.boundingBox?.max.y).toBeCloseTo(
      Number(postMesh!.geometry.boundingBox?.min.y) + 3,
    )
  })

  it('places posts at both sides of an opening and ignores sub-5-degree polyline noise', () => {
    const opened = buildStraightWall(12)
    opened.openings = [{ chainIndex: 0, start: 5, end: 7 }]
    const openedGroup = createWallRenderGroup(
      opened,
      {
        texturesByAssetId: {
          body: makeTextureResource(1, 1),
          post: makeTextureResource(1, 20),
        },
      },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        postTextureAssetId: 'post',
        postSpacingMeters: 4,
      },
    )
    const openedPost = openedGroup.children.find(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'post',
    )
    expect(openedPost?.geometry.getIndex()?.count).toBe(36)

    const buildTurnedWall = (degrees: number) => {
      const radians = THREE.MathUtils.degToRad(degrees)
      return buildWallDynamicMeshFromWorldSegments(
        [
          { start: { x: 0, y: 0, z: 0 }, end: { x: 6, y: 0, z: 0 } },
          {
            start: { x: 6, y: 0, z: 0 },
            end: { x: 6 + Math.cos(radians) * 6, y: 0, z: Math.sin(radians) * 6 },
          },
        ],
        { height: 3, width: 0.2, thickness: 0.2 },
      )!.definition
    }
    const postCount = (definition: ReturnType<typeof buildStraightWall>) => {
      const group = createWallRenderGroup(
        definition,
        { texturesByAssetId: { post: makeTextureResource(1, 20) } },
        {
          wallRenderMode: 'texture',
          postTextureAssetId: 'post',
          postSpacingMeters: 100,
        },
      )
      const mesh = group.children.find(
        (child): child is THREE.Mesh =>
          (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'post',
      )
      return mesh?.geometry.getIndex()?.count ?? 0
    }
    expect(postCount(buildTurnedWall(3))).toBe(12)
    // The corner post spans the bend and is represented by one quad on each
    // side of the joint.
    expect(postCount(buildTurnedWall(10))).toBe(24)
  })

  it('replaces the configured joint interval with a bent corner texture', () => {
    const built = buildWallDynamicMeshFromWorldSegments(
      [
        { start: { x: 0, y: 0, z: 0 }, end: { x: 5, y: 0, z: 0 } },
        { start: { x: 5, y: 0, z: 0 }, end: { x: 5, y: 0, z: 5 } },
      ],
      { height: 3, width: 0.2, thickness: 0.2 },
    )
    if (!built) {
      throw new Error('Failed to build corner fixture')
    }
    const assets = { texturesByAssetId: { body: makeTextureResource(1, 1) } }
    const straightGroup = createWallRenderGroup(built.definition, assets, {
      wallRenderMode: 'texture',
      bodyTextureAssetId: 'body',
    })
    const cornerGroup = createWallRenderGroup(built.definition, assets, {
      wallRenderMode: 'texture',
      bodyTextureAssetId: 'body',
      cornerModels: [makeCornerRule({ bodyTextureAssetId: 'body' })],
    })

    const straightMesh = straightGroup.children.find((child): child is THREE.Mesh => (child as THREE.Mesh).isMesh)!
    const cornerMesh = cornerGroup.children.find((child): child is THREE.Mesh => (child as THREE.Mesh).isMesh)!
    expect(straightMesh.geometry.getIndex()?.count).toBe(12)
    expect(cornerMesh.geometry.getIndex()?.count).toBe(24)
  })

  it('auto-fits a zero-trim corner texture from its aspect ratio', () => {
    const built = buildWallDynamicMeshFromWorldSegments(
      [
        { start: { x: 0, y: 0, z: 0 }, end: { x: 5, y: 0, z: 0 } },
        { start: { x: 5, y: 0, z: 0 }, end: { x: 5, y: 0, z: 5 } },
      ],
      { height: 3, width: 0.2, thickness: 0.2 },
    )
    if (!built) {
      throw new Error('Failed to build corner fixture')
    }
    const group = createWallRenderGroup(
      built.definition,
      { texturesByAssetId: { body: makeTextureResource(1, 1) } },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        cornerModels: [makeCornerRule({
          bodyTextureAssetId: 'body',
          jointTrim: { start: 0, end: 0 },
        })],
      },
    )
    const mesh = group.children.find((child): child is THREE.Mesh => (child as THREE.Mesh).isMesh)!
    expect(mesh.geometry.getIndex()?.count).toBe(24)
  })

  it('uses a specialized corner texture instead of a duplicate generic post', () => {
    const built = buildWallDynamicMeshFromWorldSegments(
      [
        { start: { x: 0, y: 0, z: 0 }, end: { x: 5, y: 0, z: 0 } },
        { start: { x: 5, y: 0, z: 0 }, end: { x: 5, y: 0, z: 5 } },
      ],
      { height: 3, width: 0.2, thickness: 0.2 },
    )
    if (!built) {
      throw new Error('Failed to build corner fixture')
    }
    const group = createWallRenderGroup(
      built.definition,
      {
        texturesByAssetId: {
          body: makeTextureResource(1, 1),
          corner: makeTextureResource(1, 1),
          post: makeTextureResource(1, 4),
        },
      },
      {
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body',
        postTextureAssetId: 'post',
        postSpacingMeters: 100,
        cornerModels: [makeCornerRule({ bodyTextureAssetId: 'corner' })],
      },
    )
    const postMesh = group.children.find(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && child.userData.wallTexturePart === 'post',
    )

    // Only the two open-wall ends receive generic posts. The matching 90°
    // corner is replaced by its specialized corner texture.
    expect(postMesh?.geometry.getIndex()?.count).toBe(12)
  })

  it('reads version 9 presets and preserves texture settings in the current version', () => {
    const legacyProps = JSON.parse(JSON.stringify(BUILTIN_AIR_WALL_PRESET.wallProps))
    delete legacyProps.bodyTextureAssetId
    delete legacyProps.headTextureAssetId
    delete legacyProps.footTextureAssetId
    delete legacyProps.bodyTextureLayout
    delete legacyProps.bodyHeightMeters
    delete legacyProps.bodyVerticalAnchor
    delete legacyProps.bodyOffsetY
    delete legacyProps.postWidthMeters
    delete legacyProps.postHeightMeters
    delete legacyProps.postOffsetLocal
    delete legacyProps.bodyTextureMapping
    delete legacyProps.postTextureMapping
    delete legacyProps.headTextureMapping
    delete legacyProps.footTextureMapping
    delete legacyProps.postFacing
    for (const corner of legacyProps.cornerModels) {
      delete corner.bodyTextureAssetId
      delete corner.headTextureAssetId
      delete corner.footTextureAssetId
    }
    const legacy = parseWallPresetData(JSON.stringify({
      kind: 'wall-preset',
      formatVersion: 9,
      name: 'Legacy',
      wallProps: legacyProps,
      materialOrder: [],
      materialPatches: {},
    }))
    expect(legacy.formatVersion).toBe(WALL_PRESET_FORMAT_VERSION)
    expect(legacy.wallProps.bodyTextureAssetId).toBeNull()
    expect(legacy.wallProps.bodyTextureLayout).toBe('stretch')
    expect(legacy.wallProps.bodyHeightMeters).toBe(0)
    expect(legacy.wallProps.bodyVerticalAnchor).toBe('fill')
    expect(legacy.wallProps.bodyOffsetY).toBe(0)
    expect(legacy.wallProps.postTextureAssetId).toBeNull()
    expect(legacy.wallProps.postSpacingMeters).toBe(4)
    expect(legacy.wallProps.postWidthMeters).toBe(0)
    expect(legacy.wallProps.postHeightMeters).toBe(0)
    expect(legacy.wallProps.postOffsetLocal).toEqual({ x: 0, y: 0, z: 0 })
    expect(legacy.wallProps.bodyTextureMapping).toEqual(createDefaultWallTextureMapping())
    expect(legacy.wallProps.postFacing).toBe('wall')

    const current = parseWallPresetData(JSON.stringify({
      ...BUILTIN_AIR_WALL_PRESET,
      name: 'Texture',
      wallProps: {
        ...BUILTIN_AIR_WALL_PRESET.wallProps,
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body-image',
        bodyTextureLayout: 'repeat',
        bodyHeightMeters: 0.45,
        bodyVerticalAnchor: 'top',
        bodyOffsetY: -0.2,
        headTextureAssetId: 'head-image',
        footTextureAssetId: 'foot-image',
        postTextureAssetId: 'post-image',
        postSpacingMeters: 3.5,
        postWidthMeters: 0.36,
        postHeightMeters: 2.4,
        postOffsetLocal: { x: 0.1, y: 0.2, z: -0.03 },
        postFacing: 'camera',
        bodyTextureMapping: {
          repeat: { u: 2, v: 1 },
          offset: { u: 0.1, v: 0 },
          wrap: { u: 'repeat', v: 'clamp' },
        },
      },
    }))
    expect(current.wallProps.wallRenderMode).toBe('texture')
    expect(current.wallProps.bodyTextureAssetId).toBe('body-image')
    expect(current.wallProps.bodyTextureLayout).toBe('repeat')
    expect(current.wallProps.bodyHeightMeters).toBe(0.45)
    expect(current.wallProps.bodyVerticalAnchor).toBe('top')
    expect(current.wallProps.bodyOffsetY).toBe(-0.2)
    expect(current.wallProps.headTextureAssetId).toBe('head-image')
    expect(current.wallProps.footTextureAssetId).toBe('foot-image')
    expect(current.wallProps.postTextureAssetId).toBe('post-image')
    expect(current.wallProps.postSpacingMeters).toBe(3.5)
    expect(current.wallProps.postWidthMeters).toBe(0.36)
    expect(current.wallProps.postHeightMeters).toBe(2.4)
    expect(current.wallProps.postOffsetLocal).toEqual({ x: 0.1, y: 0.2, z: -0.03 })
    expect(current.wallProps.postFacing).toBe('camera')
    expect(current.wallProps.bodyTextureMapping.repeat.u).toBe(2)
    expect(current.wallProps.headTextureMapping).toEqual(createDefaultWallTextureMapping())
    expect(collectWallPresetDependencyAssetIds(current)).toEqual(
      expect.arrayContaining(['body-image', 'head-image', 'foot-image']),
    )
  })

  it('includes the Post image in Preview scene asset dependencies', () => {
    const dependencies = collectSceneNodeDependencyAssetIds([{
      id: 'wall-preview-dependency',
      name: 'Wall',
      nodeType: 'Mesh',
      components: {
        wall: {
          id: 'wall',
          type: 'wall',
          enabled: true,
          props: {
            wallRenderMode: 'texture',
            postTextureAssetId: 'a.png',
          },
        },
      },
    } as any])

    expect(dependencies.has('a.png')).toBe(true)
  })

  it('normalizes wall preset aliases before using them in the build preview', () => {
    const preset = normalizeWallPresetDataAssetIds({
      ...BUILTIN_AIR_WALL_PRESET,
      name: 'Aliased Texture Wall',
      wallProps: {
        ...BUILTIN_AIR_WALL_PRESET.wallProps,
        wallRenderMode: 'texture',
        bodyTextureAssetId: 'body-server-id',
        postTextureAssetId: 'post-content-hash',
      },
      assetRegistry: {
        'canonical-body-texture': {
          sourceType: 'server',
          serverAssetId: 'body-server-id',
        },
        'canonical-post-texture': {
          sourceType: 'server',
          contentHash: 'post-content-hash',
        },
      },
    })

    expect(preset.wallProps.bodyTextureAssetId).toBe('canonical-body-texture')
    expect(preset.wallProps.postTextureAssetId).toBe('canonical-post-texture')
  })

  it('does not load model assets when building a texture-mode wall', async () => {
    const definition = buildStraightWall()
    const baseProps = resolveWallComponentPropsFromMesh(definition)
    const loadAssetMesh = vi.fn(async () => {
      throw new Error('model loading must not run in texture mode')
    })
    const result = await buildWallMesh(
      {
        loadAssetMesh,
        loadWallTexture: async () => makeTextureResource(),
        resolveNodeMaterials: async () => [],
        pickMaterialAssignment: () => null,
        applyTransform: () => {},
        applyVisibility: () => {},
      },
      definition,
      {
        id: 'wall-texture-test',
        name: 'Wall',
        nodeType: 'Mesh',
        dynamicMesh: definition,
        components: {
          wall: {
            id: 'wall',
            type: 'wall',
            enabled: true,
            props: {
              ...baseProps,
              wallRenderMode: 'texture',
              bodyTextureAssetId: 'body',
              postTextureAssetId: 'post',
            },
          },
        },
      } as any,
    )

    expect(result).toBeInstanceOf(THREE.Group)
    expect(loadAssetMesh).not.toHaveBeenCalled()
    const meshes: THREE.Mesh[] = []
    result?.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) {
        meshes.push(object as THREE.Mesh)
      }
    })
    expect(meshes.length).toBeGreaterThan(0)
    expect(meshes.some((mesh) => mesh.userData.wallTexturePart === 'post')).toBe(true)
  })

  it('falls back from a stale wall material selector to the current node material', async () => {
    const definition = buildStraightWall()
    const baseProps = resolveWallComponentPropsFromMesh(definition)
    const material = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: makeTextureResource(2, 1).texture,
    })
    const staleDefinition = {
      ...definition,
      bodyMaterialConfigId: 'stale-material-id',
    }

    const result = await buildWallMesh(
      {
        loadAssetMesh: async () => null,
        loadWallTexture: async () => null,
        resolveNodeMaterials: async () => [material],
        pickMaterialAssignment: () => material,
        applyTransform: () => {},
        applyVisibility: () => {},
      },
      staleDefinition,
      {
        id: 'wall-stale-material-test',
        name: 'Wall',
        nodeType: 'Mesh',
        dynamicMesh: staleDefinition,
        materials: [{
          id: 'current-body-material',
          name: 'Body',
          type: 'MeshStandardMaterial',
          color: '#ffffff',
          textures: {
            albedo: { assetId: 'body-texture', name: 'body texture' },
          },
        }],
        components: {
          wall: {
            id: 'wall',
            type: 'wall',
            enabled: true,
            props: {
              ...baseProps,
              wallRenderMode: 'stretch',
            },
          },
        },
      } as any,
    )

    expect(result).toBeInstanceOf(THREE.Group)
    const bodyMeshes: THREE.Mesh[] = []
    result?.traverse((object) => {
      if ((object as THREE.Mesh).isMesh && object.userData?.dynamicMeshType === 'Wall') {
        bodyMeshes.push(object as THREE.Mesh)
      }
    })
    const bodyMesh = bodyMeshes[0]
    if (!bodyMesh) {
      throw new Error('Missing procedural wall body mesh')
    }
    const bodyMaterial = bodyMesh.material
    expect(bodyMaterial).toBeInstanceOf(THREE.MeshStandardMaterial)
    expect((bodyMaterial as THREE.MeshStandardMaterial).map).not.toBeNull()
  })

  it('protects texture wall materials from generic runtime material overrides', () => {
    const makeNode = (wallRenderMode: string, enabled = true) => ({
      dynamicMesh: { type: 'Wall' },
      components: {
        [WALL_COMPONENT_TYPE]: {
          enabled,
          props: { wallRenderMode },
        },
      },
    }) as any

    expect(shouldPreserveTextureWallNodeMaterials(makeNode('texture'))).toBe(true)
    expect(shouldPreserveTextureWallNodeMaterials(makeNode('stretch'))).toBe(false)
    expect(shouldPreserveTextureWallNodeMaterials(makeNode('texture', false))).toBe(false)
    expect(shouldPreserveTextureWallNodeMaterials({
      dynamicMesh: { type: 'Floor' },
      components: {
        [WALL_COMPONENT_TYPE]: {
          enabled: true,
          props: { wallRenderMode: 'texture' },
        },
      },
    } as any)).toBe(false)
  })
})
