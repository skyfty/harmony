import * as THREE from 'three'
import { type Ref } from 'vue'
import { useSceneStore } from '@/stores/sceneStore'
import type { NodeHitResult } from '@/types/scene-viewport-node-hit-result'
import { resolveInfiniteGroundChunkKeyFromInstanceId } from '@schema/groundMesh'
import { findNodeIdForInstance } from '@schema/modelObjectCache'
import { flush as flushInstancedBounds, hasPending as instancedBoundsHasPending } from '@schema/instancedBoundsTracker'
import { resolveVisibleSurfaceNormal } from './quickPlacement'

export type VisibleSceneSurfaceHit = NodeHitResult & {
  normal: THREE.Vector3
  distance: number
}

export function useScenePicking(
  canvasRef: Ref<HTMLCanvasElement | null>,
  camera: Ref<THREE.Camera | null>,
  raycaster: THREE.Raycaster,
  pointer: THREE.Vector2,
  rootGroup: THREE.Group,
  instancedMeshGroup: THREE.Group,
  objectMap: Map<string, THREE.Object3D>,
  config?: {
    getInstancedPickTargets?: () => THREE.Object3D[]
  }
) {
  const sceneStore = useSceneStore()

  const DEFAULT_MAX_PICK_DISTANCE = 5000
  function resolveConfiguredMaxPickDistance(): number | null {
    const raw = (globalThis as any).__HARMONY_PICK_MAX_DISTANCE__
    const n = Number(raw)
    return Number.isFinite(n) && n > 0 ? n : null
  }

  function resolveCameraFarPickDistance(): number | null {
    const activeCamera = camera.value as (THREE.Camera & { far?: number }) | null
    const far = activeCamera?.far
    return typeof far === 'number' && Number.isFinite(far) && far > 0 ? far : null
  }

  function getMaxPickDistance(): number {
    const configured = resolveConfiguredMaxPickDistance()
    if (configured !== null) {
      return configured
    }

    const cameraFar = resolveCameraFarPickDistance()
    if (cameraFar !== null) {
      return cameraFar
    }

    return DEFAULT_MAX_PICK_DISTANCE
  }

  function isPickProxyObject(object: THREE.Object3D | null): boolean {
    let current: THREE.Object3D | null = object
    while (current) {
      const userData = current.userData as Record<string, unknown> | undefined
      if (userData?.instancedPickProxy === true) {
        return true
      }
      current = current.parent ?? null
    }
    return false
  }

  function isEditorOnlyObject(object: THREE.Object3D | null): boolean {
    let current: THREE.Object3D | null = object
    while (current) {
      const userData = current.userData as Record<string, unknown> | undefined
      // Some editor-only helpers (e.g. light target handles) must remain pickable.
      // Opt them out of the editorOnly-picking filter via `pickableEditorOnly`.
      if (userData?.pickableEditorOnly === true) {
        return false
      }
      if (userData?.editorOnly === true) {
        return true
      }
      current = current.parent ?? null
    }
    return false
  }

  function resolveRoadSegmentIndexFromObject(object: THREE.Object3D | null): number | null {
    let current: THREE.Object3D | null = object
    while (current) {
      const raw = current.userData?.roadSegmentIndex
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
        return raw
      }
      current = current.parent ?? null
    }
    return null
  }

  function resolveRoadSegmentIndexFromIntersection(intersection: THREE.Intersection): number | null {
    const instanceId = typeof intersection.instanceId === 'number' ? intersection.instanceId : null
    const object = intersection.object as THREE.Object3D

    // Road instanced bodies use the instanceId as the segment index.
    if (
      instanceId !== null &&
      instanceId >= 0 &&
      object &&
      object.userData?.roadSegmentIndexMode === 'instanceId'
    ) {
      return instanceId
    }

    return resolveRoadSegmentIndexFromObject(object)
  }

  function resolveNodeIdFromObject(object: THREE.Object3D | null): string | null {
    let current: THREE.Object3D | null = object
    while (current) {
      const nodeId = current.userData?.nodeId as string | undefined
      if (nodeId) {
        return nodeId
      }
      current = current.parent ?? null
    }
    return null
  }

  function resolveNodeIdFromIntersection(intersection: THREE.Intersection): string | null {
    if (typeof intersection.instanceId === 'number' && intersection.instanceId >= 0) {
      const mesh = intersection.object as THREE.InstancedMesh
      const instancedNodeId = findNodeIdForInstance(mesh, intersection.instanceId)
      if (instancedNodeId) {
        return instancedNodeId
      }
    }
    return resolveNodeIdFromObject(intersection.object)
  }

  function resolveGroundChunkKeyFromIntersection(intersection: THREE.Intersection): string | null {
    if (typeof intersection.instanceId !== 'number' || intersection.instanceId < 0) {
      return null
    }
    return resolveInfiniteGroundChunkKeyFromInstanceId(intersection.object, intersection.instanceId)
  }

  function collectSceneIntersections(collectOptions?: {
    recursive?: boolean
    raycaster?: THREE.Raycaster
    maxDistance?: number
  }): THREE.Intersection[] {
    if (instancedBoundsHasPending()) {
      flushInstancedBounds()
    }

    const recursive = collectOptions?.recursive ?? true
    const activeRaycaster = collectOptions?.raycaster ?? raycaster

    // Render-loop and scene-update paths keep these matrices current. Re-walking
    // both roots here made every click synchronously update the entire scene.
    const pickTargets: THREE.Object3D[] = []
    const seenTargets = new Set<THREE.Object3D>()

    const addTarget = (candidate: THREE.Object3D | null | undefined) => {
      if (!candidate || seenTargets.has(candidate)) {
        return
      }
      pickTargets.push(candidate)
      seenTargets.add(candidate)
    }

    rootGroup.children.forEach((child) => addTarget(child))

    const addInstancedPickTarget = (candidate: THREE.Object3D) => {
      const mesh = candidate as THREE.InstancedMesh
      if (!(mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) {
        return
      }
      if (!mesh.visible || mesh.count === 0) {
        return
      }
      mesh.updateWorldMatrix(true, false)
      addTarget(mesh)
    }

    instancedMeshGroup.children.forEach((child) => {
      if (child) {
        addInstancedPickTarget(child)
      }
    })

    const extraInstancedTargets = config?.getInstancedPickTargets?.() ?? []
    for (const candidate of extraInstancedTargets) {
      if (!candidate) {
        continue
      }
      addInstancedPickTarget(candidate)
    }

    let intersections = activeRaycaster.intersectObjects(pickTargets, recursive)
    intersections.sort((a, b) => a.distance - b.distance)
    const configuredMaxDistance = collectOptions?.maxDistance
    const maxD = typeof configuredMaxDistance === 'number'
      ? Math.max(0, configuredMaxDistance)
      : getMaxPickDistance()
    if (Number.isFinite(maxD)) {
      intersections = intersections.filter((it) => typeof it.distance === 'number' ? it.distance <= maxD : true)
    }
    return intersections
  }

  function isObjectWorldVisible(object: THREE.Object3D | null): boolean {
    let current: THREE.Object3D | null = object
    while (current) {
      if (!current.visible) {
        return false
      }
      current = current.parent ?? null
    }
    return true
  }

  function pickNodeAtPointer(
    event: { clientX: number; clientY: number },
    options?: { includeSelectionLocked?: boolean },
  ): NodeHitResult | null {
    if (!canvasRef.value || !camera.value) {
      return null
    }

    const rect = canvasRef.value.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      return null
    }

    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera.value)
    const intersections = collectSceneIntersections()

    let fallbackProxyHit: NodeHitResult | null = null

    for (const intersection of intersections) {
      if (!intersection?.point) {
        continue
      }
      const nodeId = resolveNodeIdFromIntersection(intersection)
      if (!nodeId) {
        continue
      }
      if (!options?.includeSelectionLocked && sceneStore.isNodeSelectionLocked(nodeId)) {
        continue
      }
      const baseObject = objectMap.get(nodeId)
      if (!baseObject) {
        continue
      }
      if (!sceneStore.isNodeVisible(nodeId)) {
        continue
      }
      if (!isObjectWorldVisible(baseObject)) {
        continue
      }

      if (isEditorOnlyObject(intersection.object as THREE.Object3D)) {
        continue
      }

      const roadSegmentIndex = resolveRoadSegmentIndexFromIntersection(intersection)
      const groundChunkKey = resolveGroundChunkKeyFromIntersection(intersection)

      const hit: NodeHitResult = {
        nodeId,
        object: baseObject,
        point: intersection.point.clone(),
        roadSegmentIndex,
        groundChunkKey,
      }

      if (isPickProxyObject(intersection.object as THREE.Object3D)) {
        if (!fallbackProxyHit) {
          fallbackProxyHit = hit
        }
        continue
      }

      return hit
    }

    return fallbackProxyHit
  }

  function pickVisibleSurfaceAtPointer(
    event: { clientX: number; clientY: number },
    options?: { excludeNodeIds?: ReadonlySet<string> },
  ): VisibleSceneSurfaceHit | null {
    if (!canvasRef.value || !camera.value) {
      return null
    }

    const rect = canvasRef.value.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      return null
    }

    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera.value)

    for (const intersection of collectSceneIntersections()) {
      const nodeId = resolveNodeIdFromIntersection(intersection)
      if (!nodeId || options?.excludeNodeIds?.has(nodeId)) {
        continue
      }
      const baseObject = objectMap.get(nodeId)
      if (
        !baseObject
        || !sceneStore.isNodeVisible(nodeId)
        || !isObjectWorldVisible(baseObject)
        || isEditorOnlyObject(intersection.object as THREE.Object3D)
        || isPickProxyObject(intersection.object as THREE.Object3D)
      ) {
        continue
      }

      const surface = resolveVisibleSurfaceNormal(intersection, raycaster.ray.direction)
      if (!surface) {
        continue
      }
      return {
        nodeId,
        object: baseObject,
        point: surface.point,
        normal: surface.normal,
        distance: intersection.distance,
        roadSegmentIndex: resolveRoadSegmentIndexFromIntersection(intersection),
        groundChunkKey: resolveGroundChunkKeyFromIntersection(intersection),
      }
    }
    return null
  }

  function projectPointerToPlane(event: PointerEvent, plane: THREE.Plane): THREE.Vector3 | null {
    if (!camera.value || !canvasRef.value) {
      return null
    }

    const rect = canvasRef.value.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      return null
    }

    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera.value)
    const intersectionPoint = new THREE.Vector3()
    if (raycaster.ray.intersectPlane(plane, intersectionPoint)) {
      return intersectionPoint
    }
    return null
  }

  return {
    isEditorOnlyObject,
    resolveNodeIdFromObject,
    resolveNodeIdFromIntersection,
    collectSceneIntersections,
    isObjectWorldVisible,
    pickNodeAtPointer,
    pickVisibleSurfaceAtPointer,
    projectPointerToPlane
  }
}
