import * as THREE from 'three'

export interface ViewerRendererAuditCounts {
  calls: number
  triangles: number
  points: number
  lines: number
  instances: number
}

export interface ViewerRendererRenderAudit {
  normal: ViewerRendererAuditCounts
  cachedShadow: ViewerRendererAuditCounts
  forcedShadow: ViewerRendererAuditCounts
  noShadow: ViewerRendererAuditCounts
  shadowDelta: Pick<ViewerRendererAuditCounts, 'calls' | 'triangles'>
}

export interface ViewerRendererAuditVisibilityGroup {
  label: string
  objects: readonly THREE.Object3D[]
  visible: boolean
}

export interface ViewerRendererVisibilityAudit {
  label: string
  noShadow: ViewerRendererAuditCounts
  forcedShadow: ViewerRendererAuditCounts
}

export function countViewerVisibleRenderInstances(root: THREE.Object3D): number {
  let instances = 0
  root.traverseVisible((object) => {
    const mesh = object as THREE.Mesh & { count?: number }
    if (mesh.isMesh !== true) {
      return
    }
    instances += Number.isFinite(mesh.count)
      ? Math.max(0, Math.trunc(mesh.count ?? 0))
      : 1
  })
  return instances
}

function readCounts(renderer: THREE.WebGLRenderer, scene: THREE.Scene): ViewerRendererAuditCounts {
  const render = renderer.info.render
  return {
    calls: render.calls,
    triangles: render.triangles,
    points: render.points,
    lines: render.lines,
    instances: countViewerVisibleRenderInstances(scene),
  }
}

/**
 * Diagnostic-only controlled renders. This must never be called by the normal
 * frame loop; it intentionally pays for extra renders to attribute submitted
 * geometry and draw calls, then restores the Viewer's shadow settings.
 */
export function runViewerRendererRenderAudit(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: { restoreFinalFrame?: boolean } = {},
): ViewerRendererRenderAudit {
  const shadowMap = renderer.shadowMap
  const previous = {
    enabled: shadowMap.enabled,
    autoUpdate: shadowMap.autoUpdate,
    needsUpdate: shadowMap.needsUpdate,
  }
  try {
    shadowMap.enabled = true
    shadowMap.autoUpdate = true
    shadowMap.needsUpdate = false
    renderer.render(scene, camera)
    const normal = readCounts(renderer, scene)

    // Warm the map once, then distinguish a main render with an existing map
    // from a render that also regenerates every shadow map.
    shadowMap.autoUpdate = false
    shadowMap.needsUpdate = true
    renderer.render(scene, camera)
    const forcedShadow = readCounts(renderer, scene)
    shadowMap.needsUpdate = false
    renderer.render(scene, camera)
    const cachedShadow = readCounts(renderer, scene)

    shadowMap.enabled = false
    renderer.render(scene, camera)
    const noShadow = readCounts(renderer, scene)
    return {
      normal,
      cachedShadow,
      forcedShadow,
      noShadow,
      shadowDelta: {
        calls: Math.max(0, forcedShadow.calls - cachedShadow.calls),
        triangles: Math.max(0, forcedShadow.triangles - cachedShadow.triangles),
      },
    }
  } finally {
    shadowMap.enabled = previous.enabled
    shadowMap.autoUpdate = previous.autoUpdate
    shadowMap.needsUpdate = previous.needsUpdate
    if (options.restoreFinalFrame !== false) {
      renderer.render(scene, camera)
    }
  }
}

/**
 * Attribute opaque/transparent/scene-group cost through temporary visibility
 * changes. Restores each object's original visibility even when rendering
 * throws.
 */
export function runViewerVisibilityIsolationAudit(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  groups: readonly ViewerRendererAuditVisibilityGroup[],
): ViewerRendererVisibilityAudit[] {
  const shadowMap = renderer.shadowMap
  const previousShadows = {
    enabled: shadowMap.enabled,
    autoUpdate: shadowMap.autoUpdate,
    needsUpdate: shadowMap.needsUpdate,
  }
  const results: ViewerRendererVisibilityAudit[] = []
  try {
    shadowMap.enabled = true
    shadowMap.autoUpdate = false
    for (const group of groups) {
      const previousVisibility = group.objects.map((object) => object.visible)
      try {
        group.objects.forEach((object) => {
          object.visible = group.visible
        })
        shadowMap.enabled = false
        renderer.render(scene, camera)
        const noShadow = readCounts(renderer, scene)
        shadowMap.enabled = true
        shadowMap.needsUpdate = true
        renderer.render(scene, camera)
        const forcedShadow = readCounts(renderer, scene)
        results.push({ label: group.label, noShadow, forcedShadow })
      } finally {
        group.objects.forEach((object, index) => {
          object.visible = previousVisibility[index] ?? true
        })
      }
    }
    return results
  } finally {
    shadowMap.enabled = previousShadows.enabled
    shadowMap.autoUpdate = previousShadows.autoUpdate
    shadowMap.needsUpdate = previousShadows.needsUpdate
    renderer.render(scene, camera)
  }
}
