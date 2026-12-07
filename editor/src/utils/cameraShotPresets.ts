import * as THREE from 'three'
import type { CameraShotBehaviorParams, CameraShotKeyframe, CameraShotSegment, SceneNode } from '@schema/core'
import {
  createDefaultCameraShotBehaviorParams,
  normalizeCameraShotBehaviorParams,
} from '@schema/behaviors/cameraShotRuntime'
import { VIEW_POINT_COMPONENT_TYPE } from '@schema/components'
import { getRuntimeObject, type useSceneStore } from '@/stores/sceneStore'

export type CameraShotPresetId =
  | 'pushIn'
  | 'pullOut'
  | 'orbit'
  | 'craneUp'
  | 'reveal'
  | 'trackingFollow'
  | 'dollyZoom'

export interface CameraShotPresetDefinition {
  id: CameraShotPresetId
  label: string
  description: string
  requiresTarget: boolean
}

export const CAMERA_SHOT_PRESETS: CameraShotPresetDefinition[] = [
  { id: 'pushIn', label: 'Push In', description: 'Move toward the target and tighten the shot.', requiresTarget: true },
  { id: 'pullOut', label: 'Pull Out', description: 'Reveal the scene by moving away from the target.', requiresTarget: true },
  { id: 'orbit', label: 'Orbit', description: 'Circle the target through three evenly spaced camera poses.', requiresTarget: true },
  { id: 'craneUp', label: 'Crane Up', description: 'Rise vertically while keeping the subject framed.', requiresTarget: true },
  { id: 'reveal', label: 'Reveal', description: 'Start low and rise into a wider establishing view.', requiresTarget: true },
  { id: 'trackingFollow', label: 'Tracking Follow', description: 'Parent three moving camera poses to the target subject.', requiresTarget: true },
  { id: 'dollyZoom', label: 'Dolly Zoom', description: 'Move closer while widening the field of view.', requiresTarget: true },
]

type SceneStore = ReturnType<typeof useSceneStore>

type PresetPose = {
  position: THREE.Vector3
  rotation: THREE.Euler
  fov: number
  holdSeconds?: number
  durationSeconds?: number
  lookAtMode?: CameraShotKeyframe['lookAtMode']
  pathMode?: CameraShotSegment['pathMode']
  startControlOffset?: THREE.Vector3
  endControlOffset?: THREE.Vector3
}

export interface ApplyCameraShotPresetOptions {
  store: SceneStore
  presetId: CameraShotPresetId
  targetNodeId: string
  behaviorName?: string
}

type ResolvedPreset = {
  parentId: string | null
  poses: PresetPose[]
  openingMode: CameraShotBehaviorParams['opening']['mode']
  endPolicy: CameraShotBehaviorParams['endPolicy']
  shakePreset?: CameraShotBehaviorParams['shake']['preset']
}

function vectorFrom(value: { x: number; y: number; z: number }): THREE.Vector3 {
  return new THREE.Vector3(value.x, value.y, value.z)
}

function directionTowards(target: THREE.Vector3, position: THREE.Vector3): THREE.Vector3 {
  const direction = position.clone().sub(target)
  if (direction.lengthSq() < 1e-8) {
    direction.set(0, 0.25, 1)
  }
  return direction.normalize()
}

function lookRotation(position: THREE.Vector3, target: THREE.Vector3): THREE.Euler {
  const object = new THREE.Object3D()
  object.position.copy(position)
  object.lookAt(target)
  return new THREE.Euler().setFromQuaternion(object.quaternion, 'XYZ')
}

function targetPosition(node: SceneNode): THREE.Vector3 {
  const object = getRuntimeObject(node.id)
  if (!object) {
    return vectorFrom(node.position)
  }
  object.updateWorldMatrix(true, false)
  return object.getWorldPosition(new THREE.Vector3())
}

function resolvePreset(options: ApplyCameraShotPresetOptions): ResolvedPreset | null {
  const targetNode = options.store.getNodeById(options.targetNodeId)
  if (!targetNode) {
    return null
  }
  const camera = options.store.camera
  const currentPosition = vectorFrom(camera.position)
  const target = targetPosition(targetNode)
  const radial = directionTowards(target, currentPosition)
  const radius = Math.max(1.5, currentPosition.distanceTo(target))
  const horizontal = radial.clone().setY(0)
  if (horizontal.lengthSq() < 1e-8) {
    horizontal.set(0, 0, 1)
  }
  horizontal.normalize()
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), horizontal).normalize()
  const height = Math.max(0.6, currentPosition.y - target.y)
  switch (options.presetId) {
    case 'pushIn':
      return {
        parentId: null,
        openingMode: 'transition',
        endPolicy: 'restorePrevious',
        poses: [
          { position: currentPosition.clone(), rotation: lookRotation(currentPosition, target), fov: camera.fov },
          {
            position: target.clone().addScaledVector(radial, Math.max(1.2, radius * 0.55)).add(new THREE.Vector3(0, height * 0.35, 0)),
            rotation: lookRotation(target.clone().addScaledVector(radial, radius * 0.55), target),
            fov: Math.max(30, camera.fov - 12),
            durationSeconds: 2.6,
          },
        ],
      }
    case 'pullOut':
      return {
        parentId: null,
        openingMode: 'transition',
        endPolicy: 'restorePrevious',
        poses: [
          {
            position: target.clone().addScaledVector(radial, Math.max(1.2, radius * 0.55)).add(new THREE.Vector3(0, height * 0.35, 0)),
            rotation: lookRotation(target.clone().addScaledVector(radial, radius * 0.55), target),
            fov: Math.max(30, camera.fov - 12),
          },
          {
            position: target.clone().addScaledVector(radial, radius * 1.7).add(new THREE.Vector3(0, Math.max(height, 2), 0)),
            rotation: lookRotation(target.clone().addScaledVector(radial, radius * 1.7), target),
            fov: Math.min(100, camera.fov + 8),
            durationSeconds: 3,
          },
        ],
      }
    case 'orbit': {
      const poses: PresetPose[] = []
      for (let index = 0; index <= 3; index += 1) {
        const angle = (Math.PI * 2 * index) / 3
        const direction = horizontal.clone().multiplyScalar(Math.cos(angle))
          .addScaledVector(right, Math.sin(angle))
          .normalize()
        const position = target.clone().addScaledVector(direction, radius).add(new THREE.Vector3(0, height, 0))
        poses.push({
          position,
          rotation: lookRotation(position, target),
          fov: camera.fov,
          durationSeconds: index === 0 ? undefined : 2.4,
          pathMode: 'autoSmooth',
        })
      }
      return {
        parentId: null,
        openingMode: 'transition',
        endPolicy: 'restorePrevious',
        poses,
      }
    }
    case 'craneUp':
      return {
        parentId: null,
        openingMode: 'transition',
        endPolicy: 'restorePrevious',
        poses: [
          { position: currentPosition.clone(), rotation: lookRotation(currentPosition, target), fov: camera.fov },
          {
            position: currentPosition.clone().add(new THREE.Vector3(0, Math.max(3, height), 0)),
            rotation: lookRotation(currentPosition.clone().add(new THREE.Vector3(0, Math.max(3, height), 0)), target),
            fov: camera.fov,
            durationSeconds: 2.8,
          },
        ],
      }
    case 'reveal':
      return {
        parentId: null,
        openingMode: 'transition',
        endPolicy: 'restorePrevious',
        poses: [
          {
            position: target.clone().addScaledVector(horizontal, Math.max(1.2, radius * 0.45)).add(new THREE.Vector3(0, 0.7, 0)),
            rotation: lookRotation(target.clone().addScaledVector(horizontal, radius * 0.45), target),
            fov: Math.max(28, camera.fov - 10),
          },
          {
            position: target.clone().addScaledVector(horizontal, -radius * 0.75).addScaledVector(right, radius * 0.35).add(new THREE.Vector3(0, Math.max(3.5, height + 1.5), 0)),
            rotation: lookRotation(target.clone().addScaledVector(horizontal, -radius * 0.75).addScaledVector(right, radius * 0.35), target),
            fov: Math.min(85, camera.fov + 6),
            durationSeconds: 3.4,
          },
        ],
      }
    case 'trackingFollow':
      return {
        parentId: targetNode.id,
        openingMode: 'transition',
        endPolicy: 'restorePrevious',
        poses: [
          { position: new THREE.Vector3(0, 2.8, 6), rotation: new THREE.Euler(), fov: camera.fov, lookAtMode: 'node' },
          { position: new THREE.Vector3(2.5, 2.2, 3.5), rotation: new THREE.Euler(), fov: camera.fov, lookAtMode: 'node', durationSeconds: 2.2 },
          { position: new THREE.Vector3(-2.5, 2.2, 3.5), rotation: new THREE.Euler(), fov: camera.fov, lookAtMode: 'node', durationSeconds: 2.2 },
        ],
      }
    case 'dollyZoom': {
      const startPosition = target.clone().addScaledVector(radial, radius * 1.5).add(new THREE.Vector3(0, height, 0))
      const endPosition = target.clone().addScaledVector(radial, Math.max(1.2, radius * 0.45)).add(new THREE.Vector3(0, height * 0.45, 0))
      return {
        parentId: null,
        openingMode: 'transition',
        endPolicy: 'restorePrevious',
        poses: [
          { position: startPosition, rotation: lookRotation(startPosition, target), fov: Math.max(24, camera.fov - 14) },
          { position: endPosition, rotation: lookRotation(endPosition, target), fov: Math.min(95, camera.fov + 22), durationSeconds: 2.8 },
        ],
      }
    }
  }
}

function createViewPointMarker(name: string): THREE.Object3D {
  const root = new THREE.Object3D()
  root.name = name
  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x67d7ff, toneMapped: false }),
  )
  marker.name = `${name} Marker`
  marker.userData = {
    editorOnly: true,
    ignoreGridSnapping: true,
    viewPoint: true,
  }
  root.add(marker)
  root.userData = {
    editorOnly: true,
    ignoreGridSnapping: true,
    viewPoint: true,
  }
  return root
}

function toVectorLike(vector: THREE.Vector3): { x: number; y: number; z: number } {
  return { x: vector.x, y: vector.y, z: vector.z }
}

function toEulerLike(euler: THREE.Euler): { x: number; y: number; z: number } {
  return { x: euler.x, y: euler.y, z: euler.z }
}

function buildSegments(poses: PresetPose[]): CameraShotSegment[] {
  return poses.slice(0, -1).map((pose) => ({
    durationSeconds: pose.durationSeconds ?? 2,
    easing: 'cubicInOut',
    customBezier: null,
    pathMode: pose.pathMode ?? 'autoSmooth',
    startControlOffset: toVectorLike(pose.startControlOffset ?? new THREE.Vector3()),
    endControlOffset: toVectorLike(pose.endControlOffset ?? new THREE.Vector3()),
  }))
}

export function applyCameraShotPreset(
  options: ApplyCameraShotPresetOptions,
): CameraShotBehaviorParams | null {
  const previousSelection = [...options.store.selectedNodeIds]
  const previousPrimarySelection = options.store.selectedNodeId
  const resolved = resolvePreset(options)
  if (!resolved || resolved.poses.length < 2) {
    return null
  }
  const store = options.store
  const behaviorName = options.behaviorName?.trim() || 'Camera Shot'
  const group = new THREE.Group()
  group.name = `${behaviorName} Keyframes`
  store.captureHistorySnapshot()
  const groupNode = store.addSceneNode({
    nodeType: 'Group',
    object: group,
    name: group.name,
    position: { x: 0, y: 0, z: 0 },
    parentId: resolved.parentId,
  })
  if (!groupNode) {
    return null
  }
  const createdNodeIds: string[] = []
  resolved.poses.forEach((pose, index) => {
    const name = `${behaviorName} ${String(index + 1).padStart(2, '0')}`
    const created = store.addSceneNode({
      nodeType: 'Empty',
      object: createViewPointMarker(name),
      name,
      position: toVectorLike(pose.position),
      rotation: toEulerLike(pose.rotation),
      scale: { x: 1, y: 1, z: 1 },
      parentId: groupNode.id,
      editorFlags: {
        editorOnly: true,
        ignoreGridSnapping: true,
      },
    })
    if (!created) {
      return
    }
    createdNodeIds.push(created.id)
    const result = store.addNodeComponent(created.id, VIEW_POINT_COMPONENT_TYPE)
    if (result?.component) {
      store.updateNodeComponentProps(created.id, result.component.id, {
        cameraFov: pose.fov,
      })
    }
  })
  if (createdNodeIds.length !== resolved.poses.length) {
    options.store.setSelection(previousSelection, { primaryId: previousPrimarySelection })
    return null
  }
  const params = createDefaultCameraShotBehaviorParams()
  params.keyframes = resolved.poses.map((pose, index) => ({
    viewPointNodeId: createdNodeIds[index]!,
    holdSeconds: pose.holdSeconds ?? 0,
    lookAtMode: pose.lookAtMode ?? 'viewPoint',
    lookAtNodeId: pose.lookAtMode === 'node' ? options.targetNodeId : null,
  }))
  params.segments = buildSegments(resolved.poses)
  params.opening.mode = resolved.openingMode
  params.endPolicy = resolved.endPolicy
  if (resolved.shakePreset) {
    params.shake.preset = resolved.shakePreset
  }
  options.store.setSelection(previousSelection, { primaryId: previousPrimarySelection })
  return normalizeCameraShotBehaviorParams(params)
}
