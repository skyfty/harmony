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
  const compileTargets = Array.from(new Set<Object3D>([object, ...meshes]))
  for (const target of compileTargets) {
    try {
      if (typeof renderer.compileAsync === 'function') {
        await renderer.compileAsync(target, camera, input.renderScene)
      } else {
        renderer.compile(target, camera, input.renderScene)
      }
      result.compiledObjects += 1
    } catch {
      result.compileErrors += 1
    }
  }

  const textures = collectObjectTextures(object)
  meshes.forEach((mesh) => {
    collectMaterialTextures(mesh.material, textures)
  })
  for (const texture of textures) {
    try {
      renderer.initTexture(texture)
      result.initializedTextures += 1
    } catch {
      result.textureErrors += 1
    }
  }
  if (input.renderScene) {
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
