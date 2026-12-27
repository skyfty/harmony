import assert from 'node:assert/strict'
import test from 'node:test'
import {
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
  Texture,
} from 'three'

import {
  collectObjectTextures,
  warmModelGpuResources,
} from '../common/utils/modelGpuWarmup.ts'

const parallelShaderCompileExtensions = {
  has(name: string) {
    return name === 'KHR_parallel_shader_compile'
  },
}

function createTexture(name: string): Texture {
  const texture = new Texture()
  texture.name = name
  return texture
}

test('collects texture slots and shader uniforms without duplicates', () => {
  const albedo = createTexture('albedo')
  const normal = createTexture('normal')
  const material = Object.assign(new MeshBasicMaterial(), {
    map: albedo,
    normalMap: normal,
    uniforms: {
      tint: { value: albedo },
      label: { value: 1 },
    },
  })
  const mesh = new Mesh(undefined, material)
  const root = new Object3D()
  root.add(mesh)

  assert.deepEqual([...collectObjectTextures(root)], [albedo, normal])
})

test('warms all compile targets and initializes each texture once', async () => {
  const albedo = createTexture('albedo')
  const normal = createTexture('normal')
  const rootMaterial = Object.assign(new MeshBasicMaterial(), { map: albedo })
  const instancedMaterial = Object.assign(new MeshBasicMaterial(), { normalMap: normal })
  const root = new Object3D()
  root.add(new Mesh(undefined, rootMaterial))
  const instancedMesh = new Mesh(undefined, instancedMaterial)
  const compiled: Object3D[] = []
  const initialized: Texture[] = []
  const renderer = {
    extensions: parallelShaderCompileExtensions,
    async compileAsync(target: Object3D) {
      compiled.push(target)
      return target
    },
    initTexture(texture: Texture) {
      initialized.push(texture)
    },
  } as unknown as Parameters<typeof warmModelGpuResources>[0]['renderer']

  const result = await warmModelGpuResources({
    renderer,
    camera: new Object3D() as unknown as Parameters<typeof warmModelGpuResources>[0]['camera'],
    object: root,
    meshes: [instancedMesh],
  })

  assert.deepEqual(compiled, [root, instancedMesh])
  assert.deepEqual(initialized, [albedo, normal])
  assert.deepEqual(result, {
    compiledObjects: 2,
    initializedTextures: 2,
    compileErrors: 0,
    textureErrors: 0,
    renderedFrames: 0,
  })
})

test('renders only the warmed asset targets and restores scene ownership', async () => {
  const texture = createTexture('warmup')
  const material = Object.assign(new MeshBasicMaterial(), { map: texture })
  const object = new Object3D()
  object.add(new Mesh(undefined, material))
  const instancedMesh = new InstancedMesh(undefined, material, 1)
  instancedMesh.count = 0
  const scene = new Scene()
  const sibling = new Object3D()
  scene.add(object, sibling, instancedMesh)
  let renderedScene: Scene | null = null
  const renderedChildren: Object3D[] = []
  const renderTargets: unknown[] = []
  const renderer = {
    extensions: parallelShaderCompileExtensions,
    async compileAsync(target: Object3D) {
      return target
    },
    initTexture() {},
    getRenderTarget() {
      return null
    },
    setRenderTarget(target: unknown) {
      renderTargets.push(target)
    },
    render(targetScene: Scene) {
      renderedScene = targetScene
      renderedChildren.push(...targetScene.children)
    },
  } as unknown as Parameters<typeof warmModelGpuResources>[0]['renderer']

  const result = await warmModelGpuResources({
    renderer,
    camera: new Object3D() as unknown as Parameters<typeof warmModelGpuResources>[0]['camera'],
    object,
    meshes: [instancedMesh],
    renderScene: scene,
  })

  assert.notEqual(renderedScene, scene)
  assert.deepEqual(new Set(renderedChildren), new Set([object, instancedMesh]))
  assert.ok(renderTargets[0])
  assert.equal(renderTargets.at(-1), null)
  assert.equal(instancedMesh.count, 0)
  assert.deepEqual(scene.children, [object, sibling, instancedMesh])
  assert.equal(object.parent, scene)
  assert.equal(instancedMesh.parent, scene)
  assert.equal(result.renderedFrames, 1)
})

test('reports compile and texture failures without aborting the remaining warmup', async () => {
  const badTexture = createTexture('bad')
  const goodTexture = createTexture('good')
  const material = Object.assign(new MeshBasicMaterial(), {
    map: badTexture,
    normalMap: goodTexture,
  })
  const mesh = new Mesh(undefined, material)
  const initialized: Texture[] = []
  const renderer = {
    compile() {
      throw new Error('compile failed')
    },
    initTexture(texture: Texture) {
      if (texture === badTexture) {
        throw new Error('upload failed')
      }
      initialized.push(texture)
    },
  } as unknown as Parameters<typeof warmModelGpuResources>[0]['renderer']

  const result = await warmModelGpuResources({
    renderer,
    camera: new Object3D() as unknown as Parameters<typeof warmModelGpuResources>[0]['camera'],
    object: mesh,
    meshes: [mesh],
  })

  assert.deepEqual(initialized, [goodTexture])
  assert.deepEqual(result, {
    compiledObjects: 0,
    initializedTextures: 1,
    compileErrors: 1,
    textureErrors: 1,
    renderedFrames: 0,
  })
})

test('uses synchronous compile when parallel shader compilation is unavailable', async () => {
  const mesh = new Mesh(undefined, new MeshBasicMaterial())
  const extensionChecks: string[] = []
  let asyncCompileCalls = 0
  let syncCompileCalls = 0
  const renderer = {
    extensions: {
      has(name: string) {
        extensionChecks.push(name)
        return false
      },
    },
    async compileAsync() {
      asyncCompileCalls += 1
    },
    compile() {
      syncCompileCalls += 1
    },
    initTexture() {},
  } as unknown as Parameters<typeof warmModelGpuResources>[0]['renderer']

  const result = await warmModelGpuResources({
    renderer,
    camera: new Object3D() as unknown as Parameters<typeof warmModelGpuResources>[0]['camera'],
    object: mesh,
    meshes: [mesh],
  })

  assert.deepEqual(extensionChecks, ['KHR_parallel_shader_compile'])
  assert.equal(asyncCompileCalls, 0)
  assert.equal(syncCompileCalls, 1)
  assert.deepEqual(result, {
    compiledObjects: 1,
    initializedTextures: 0,
    compileErrors: 0,
    textureErrors: 0,
    renderedFrames: 0,
  })
})

test('yields between GPU upload slices when the per-frame operation budget is exhausted', async () => {
  const first = createTexture('first')
  const second = createTexture('second')
  const material = Object.assign(new MeshBasicMaterial(), {
    map: first,
    normalMap: second,
  })
  const mesh = new Mesh(undefined, material)
  let yieldCount = 0
  const initialized: Texture[] = []
  const renderer = {
    extensions: parallelShaderCompileExtensions,
    async compileAsync(target: Object3D) {
      return target
    },
    initTexture(texture: Texture) {
      initialized.push(texture)
    },
  } as unknown as Parameters<typeof warmModelGpuResources>[0]['renderer']

  const result = await warmModelGpuResources({
    renderer,
    camera: new Object3D() as unknown as Parameters<typeof warmModelGpuResources>[0]['camera'],
    object: mesh,
    meshes: [mesh],
    uploadBudgetMs: 1,
    maxOperationsPerSlice: 1,
    yieldToMainThread: async () => {
      yieldCount += 1
    },
  })

  assert.ok(yieldCount >= 2)
  assert.deepEqual(initialized, [first, second])
  assert.equal(result.initializedTextures, 2)
})
