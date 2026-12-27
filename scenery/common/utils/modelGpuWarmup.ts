import type {
  Camera,
  InstancedMesh,
  Light,
  Material,
  Mesh,
  Object3D,
  Texture,
  WebGLRenderer,
} from 'three'
import { Matrix4, Scene, WebGLRenderTarget } from 'three'

export interface ModelGpuWarmupInput {
  renderer: WebGLRenderer
  camera: Camera
  object: Object3D
  meshes: readonly Mesh[]
  renderScene?: Scene
  /** Maximum synchronous shader/texture preparation time before yielding a frame. */
  uploadBudgetMs?: number
  maxOperationsPerSlice?: number
  yieldToMainThread?: () => Promise<void>
  shouldContinue?: () => boolean
}

export interface ModelGpuWarmupResult {
  compiledObjects: number
  initializedTextures: number
  compileErrors: number
  textureErrors: number
  renderedFrames: number
}

function collectMaterialTextures(
  material: Material | Material[] | null | undefined,
  textures: Set<Texture>,
): void {
  const materials = Array.isArray(material) ? material : [material]
  materials.forEach((entry) => {
    if (!entry) {
      return
    }
    const record = entry as unknown as Record<string, unknown>
    Object.values(record).forEach((value) => {
      if ((value as Texture | null)?.isTexture) {
        textures.add(value as Texture)
      }
    })
    const uniforms = (entry as Material & {
      uniforms?: Record<string, { value?: unknown }>
    }).uniforms
    if (!uniforms) {
      return
    }
    Object.values(uniforms).forEach((uniform) => {
      if ((uniform?.value as Texture | null)?.isTexture) {
        textures.add(uniform.value as Texture)
      }
    })
  })
}

export function collectObjectTextures(object: Object3D): Set<Texture> {
  const textures = new Set<Texture>()
  object.traverse((child) => {
    const mesh = child as Mesh
    if (mesh.isMesh) {
      collectMaterialTextures(mesh.material, textures)
    }
  })
  return textures
}

export async function warmModelGpuResources(
  input: ModelGpuWarmupInput,
): Promise<ModelGpuWarmupResult> {
  const { renderer, camera, object, meshes } = input
  const result: ModelGpuWarmupResult = {
    compiledObjects: 0,
    initializedTextures: 0,
    compileErrors: 0,
    textureErrors: 0,
    renderedFrames: 0,
  }
  const uploadBudgetMs = Number.isFinite(input.uploadBudgetMs)
    ? Math.max(1, input.uploadBudgetMs ?? 4.5)
    : Number.POSITIVE_INFINITY
  const maxOperationsPerSlice = Number.isFinite(input.maxOperationsPerSlice)
    ? Math.max(1, Math.trunc(input.maxOperationsPerSlice ?? 1))
    : Number.POSITIVE_INFINITY
  const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now()
  const yieldToMainThread = input.yieldToMainThread
    ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
  const shouldContinue = input.shouldContinue ?? (() => true)
  // compileAsync() asks for this extension internally and logs a warning when
  // it is absent. Mini-program WebGL runtimes can omit it even though Three's
  // synchronous compile path remains fully supported.
  const supportsParallelShaderCompile = typeof renderer.compileAsync === 'function'
    && typeof renderer.extensions?.has === 'function'
    && renderer.extensions.has('KHR_parallel_shader_compile')
  let sliceStartedAt = now()
  let sliceOperations = 0
  const yieldIfNeeded = async (force = false): Promise<boolean> => {
    if (!shouldContinue()) {
      return false
    }
    if (
      !force
      && sliceOperations < maxOperationsPerSlice
      && now() - sliceStartedAt < uploadBudgetMs
    ) {
      return true
    }
    await yieldToMainThread()
    sliceStartedAt = now()
    sliceOperations = 0
    return shouldContinue()
  }
  const compileTargets = Array.from(new Set<Object3D>([object, ...meshes]))
  for (const target of compileTargets) {
    if (!await yieldIfNeeded()) {
      return result
    }
    try {
      if (supportsParallelShaderCompile) {
        await renderer.compileAsync(target, camera, input.renderScene)
      } else {
        renderer.compile(target, camera, input.renderScene)
      }
      result.compiledObjects += 1
    } catch {
      result.compileErrors += 1
    }
    sliceOperations += 1
  }

  const textures = collectObjectTextures(object)
  meshes.forEach((mesh) => {
    collectMaterialTextures(mesh.material, textures)
  })
  for (const texture of textures) {
    if (!await yieldIfNeeded()) {
      return result
    }
    try {
      renderer.initTexture(texture)
      result.initializedTextures += 1
    } catch {
      result.textureErrors += 1
    }
    sliceOperations += 1
    if (!await yieldIfNeeded()) {
      return result
    }
  }
  if (input.renderScene) {
    if (!await yieldIfNeeded()) {
      return result
    }
    const renderTarget = new WebGLRenderTarget(1, 1, {
      depthBuffer: true,
      stencilBuffer: false,
    })
    const previousTarget = renderer.getRenderTarget()
    // Render only the asset being warmed. Rendering input.renderScene here
    // draws every visible object in the main scene again for each optional
    // asset, multiplying first-entry GPU work and transient memory.
    const warmupScene = new Scene()
    input.renderScene.traverseVisible((child) => {
      const light = child as Light
      if (light.isLight) {
        warmupScene.add(light.clone(false))
      }
    })
    const targetState: Array<{
      target: Object3D
      parent: Object3D | null
      childIndex: number
    }> = []
    const isDescendantOfObject = (target: Object3D): boolean => {
      let ancestor: Object3D | null = target.parent
      while (ancestor) {
        if (ancestor === object) {
          return true
        }
        ancestor = ancestor.parent
      }
      return false
    }
    const warmupTargets = Array.from(new Set<Object3D>([
      object,
      ...meshes.filter((mesh) => mesh !== object && !isDescendantOfObject(mesh)),
    ]))
    warmupTargets.forEach((target) => {
      const parent = target.parent
      targetState.push({
        target,
        parent,
        childIndex: parent ? parent.children.indexOf(target) : -1,
      })
    })
    targetState.forEach(({ target, parent }) => {
      parent?.remove(target)
      warmupScene.add(target)
    })
    const descendantState: Array<{
      object: Object3D
      visible: boolean
      frustumCulled: boolean
    }> = []
    object.traverse((child) => {
      descendantState.push({
        object: child,
        visible: child.visible,
        frustumCulled: child.frustumCulled,
      })
      child.visible = true
      child.frustumCulled = false
    })
    const meshState = meshes.map((mesh) => ({
      mesh: mesh as InstancedMesh,
      count: (mesh as InstancedMesh).count,
      visible: mesh.visible,
      frustumCulled: mesh.frustumCulled,
    }))
    const identity = new Matrix4()
    try {
      meshState.forEach(({ mesh, count }) => {
        mesh.visible = true
        mesh.frustumCulled = false
        if (count <= 0) {
          mesh.count = 1
          mesh.setMatrixAt(0, identity)
          mesh.instanceMatrix.needsUpdate = true
        }
      })
      renderer.setRenderTarget(renderTarget)
      renderer.render(warmupScene, camera)
      result.renderedFrames += 1
    } catch {
      result.compileErrors += 1
    } finally {
      renderer.setRenderTarget(previousTarget)
      meshState.forEach(({ mesh, count, visible, frustumCulled }) => {
        mesh.count = count
        mesh.visible = visible
        mesh.frustumCulled = frustumCulled
      })
      targetState.forEach(({ target, parent, childIndex }) => {
        warmupScene.remove(target)
        if (parent) {
          parent.add(target)
          const restoredIndex = parent.children.indexOf(target)
          if (restoredIndex >= 0 && childIndex >= 0 && restoredIndex !== childIndex) {
            parent.children.splice(restoredIndex, 1)
            parent.children.splice(Math.min(childIndex, parent.children.length), 0, target)
          }
        }
      })
      descendantState.forEach(({ object: child, visible, frustumCulled }) => {
        child.visible = visible
        child.frustumCulled = frustumCulled
      })
      renderTarget.dispose()
    }
  }
  return result
}
