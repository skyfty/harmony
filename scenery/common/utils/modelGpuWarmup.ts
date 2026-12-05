import type {
  Camera,
  InstancedMesh,
  Material,
  Mesh,
  Object3D,
  Scene,
  Texture,
  WebGLRenderer,
} from 'three'
import { Matrix4, WebGLRenderTarget } from 'three'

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
        await renderer.compileAsync(target, camera)
      } else {
        renderer.compile(target, camera)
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
    const objectParent = object.parent
    const objectState = {
      visible: object.visible,
      frustumCulled: object.frustumCulled,
      positionX: object.position.x,
      positionY: object.position.y,
      positionZ: object.position.z,
    }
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
      parent: mesh.parent,
    }))
    const identity = new Matrix4()
    try {
      if (!objectParent) {
        object.position.set(0, 0, 0)
        object.updateMatrix()
        input.renderScene.add(object)
      }
      meshState.forEach(({ mesh, count }) => {
        mesh.visible = true
        mesh.frustumCulled = false
        if (count <= 0) {
          mesh.count = 1
          mesh.setMatrixAt(0, identity)
          mesh.instanceMatrix.needsUpdate = true
        }
        if (!mesh.parent) {
          input.renderScene!.add(mesh)
        }
      })
      renderer.setRenderTarget(renderTarget)
      renderer.render(input.renderScene, camera)
      result.renderedFrames += 1
    } catch {
      result.compileErrors += 1
    } finally {
      renderer.setRenderTarget(previousTarget)
      meshState.forEach(({ mesh, count, visible, frustumCulled, parent }) => {
        mesh.count = count
        mesh.visible = visible
        mesh.frustumCulled = frustumCulled
        if (!parent) {
          input.renderScene?.remove(mesh)
        }
      })
      if (!objectParent) {
        input.renderScene.remove(object)
        object.position.set(objectState.positionX, objectState.positionY, objectState.positionZ)
        object.updateMatrix()
      }
      descendantState.forEach(({ object: child, visible, frustumCulled }) => {
        child.visible = visible
        child.frustumCulled = frustumCulled
      })
      renderTarget.dispose()
    }
  }
  return result
}
