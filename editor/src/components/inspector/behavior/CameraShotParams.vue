<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type {
  CameraShotBehaviorParams,
  CameraShotEasing,
  CameraShotKeyframe,
  CameraShotSegment,
  SceneNode,
} from '@schema/core'
import {
  cloneCameraShotBehaviorParams,
  measureCameraShotDurationSeconds,
  normalizeCubicBezier,
  normalizeCameraShotBehaviorParams,
} from '@schema/behaviors/cameraShotRuntime'
import {
  VIEW_POINT_COMPONENT_TYPE,
} from '@schema/components'
import NodePicker from '@/components/common/NodePicker.vue'
import { getRuntimeObject, useSceneStore } from '@/stores/sceneStore'
import {
  CAMERA_SHOT_PRESETS,
  applyCameraShotPreset,
  type CameraShotPresetId,
} from '@/utils/cameraShotPresets'
import { dispatchCameraShotPreview } from '@/utils/cameraShotPreviewBridge'
import { countCameraShotCollisionRisks } from '@/utils/cameraShotCollision'

const props = defineProps<{
  modelValue: CameraShotBehaviorParams | undefined
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: CameraShotBehaviorParams): void
  (event: 'pick-state-change', value: boolean): void
}>()

const sceneStore = useSceneStore()

const easingOptions: Array<{ title: string; value: CameraShotEasing }> = [
  { title: 'Linear', value: 'linear' },
  { title: 'Sine In Out', value: 'sineInOut' },
  { title: 'Cubic In Out', value: 'cubicInOut' },
  { title: 'Quint Out', value: 'quintOut' },
  { title: 'Expo Out', value: 'expoOut' },
  { title: 'Back Out', value: 'backOut' },
  { title: 'Custom Bezier', value: 'custom' },
]
const pathModeOptions = [
  { title: 'Linear', value: 'linear' },
  { title: 'Auto Smooth', value: 'autoSmooth' },
  { title: 'Bezier', value: 'bezier' },
] as const
const lookAtModeOptions = [
  { title: 'View Point Orientation', value: 'viewPoint' },
  { title: 'Live Target Node', value: 'node' },
] as const
const endPolicyOptions = [
  { title: 'Restore Previous Camera', value: 'restorePrevious' },
  { title: 'Stay At Final Shot', value: 'stayAtFinal' },
] as const
const shakeOptions = [
  { title: 'None', value: 'none' },
  { title: 'Handheld', value: 'handheld' },
  { title: 'Impact', value: 'impact' },
  { title: 'Wind', value: 'wind' },
] as const

const presetId = ref<CameraShotPresetId>('pushIn')
const presetTargetNodeId = ref<string | null>(sceneStore.selectedNodeId ?? null)
const isPreviewPlaying = ref(false)
const previewTime = ref(0)
let previewFrame = 0
let previewStartedAt = 0
let previewStartedFrom = 0

const params = computed(() => normalizeCameraShotBehaviorParams(props.modelValue))
const durationSeconds = computed(() => measureCameraShotDurationSeconds(params.value))
const timelineMax = computed(() => Math.max(0.01, durationSeconds.value))
const missingKeyframes = computed(() => params.value.keyframes.filter((keyframe) => {
  if (!keyframe.viewPointNodeId) {
    return true
  }
  const component = sceneStore.getNodeById(keyframe.viewPointNodeId)?.components?.[VIEW_POINT_COMPONENT_TYPE]
  return !component || component.enabled === false
}).length)
const isValid = computed(() => params.value.keyframes.length >= 2 && missingKeyframes.value === 0)
const collisionRiskCount = computed(() => (
  isValid.value
    ? countCameraShotCollisionRisks(params.value, {
        camera: sceneStore.camera,
        nodes: sceneStore.nodes,
        getNodeById: (nodeId) => sceneStore.getNodeById(nodeId),
        getRuntimeObject,
      })
    : 0
))

function emitUpdate(next: CameraShotBehaviorParams): void {
  const normalized = normalizeCameraShotBehaviorParams(next)
  emit('update:modelValue', normalized)
  if (isPreviewPlaying.value) {
    dispatchCameraShotPreview({
      type: 'seek',
      params: normalized,
      timeSeconds: previewTime.value,
    })
  }
}

function cloneParams(): CameraShotBehaviorParams {
  return cloneCameraShotBehaviorParams(params.value)
}

function updateKeyframe(index: number, patch: Partial<CameraShotKeyframe>): void {
  const next = cloneParams()
  const current = next.keyframes[index]
  if (!current) {
    return
  }
  next.keyframes[index] = { ...current, ...patch }
  emitUpdate(next)
}

function updateSegment(index: number, patch: Partial<CameraShotSegment>): void {
  const next = cloneParams()
  const current = next.segments[index]
  if (!current) {
    return
  }
  next.segments[index] = { ...current, ...patch }
  emitUpdate(next)
}

function updateCustomBezier(index: number, componentIndex: number, value: string | number): void {
  const next = cloneParams()
  const segment = next.segments[index]
  if (!segment) {
    return
  }
  const bezier = segment.customBezier ? [...segment.customBezier] : [0.42, 0, 0.58, 1]
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return
  }
  bezier[componentIndex] = numeric
  segment.customBezier = normalizeCubicBezier(bezier)
  emitUpdate(next)
}

function addKeyframe(): void {
  if (params.value.keyframes.length >= 64) {
    return
  }
  const next = cloneParams()
  const last = next.keyframes[next.keyframes.length - 1]
  next.keyframes.push({
    viewPointNodeId: last?.viewPointNodeId ?? '',
    holdSeconds: 0,
    lookAtMode: last?.lookAtMode ?? 'viewPoint',
    lookAtNodeId: last?.lookAtNodeId ?? null,
  })
  next.segments.push({
    durationSeconds: 2,
    easing: 'cubicInOut',
    customBezier: null,
    pathMode: 'autoSmooth',
    startControlOffset: { x: 0, y: 0, z: 0 },
    endControlOffset: { x: 0, y: 0, z: 0 },
  })
  emitUpdate(next)
}

function removeKeyframe(index: number): void {
  const next = cloneParams()
  if (next.keyframes.length <= 1) {
    return
  }
  next.keyframes.splice(index, 1)
  if (index === 0) {
    next.segments.splice(0, 1)
  } else {
    next.segments.splice(index - 1, 1)
  }
  emitUpdate(next)
}

function moveKeyframe(index: number, direction: -1 | 1): void {
  const target = index + direction
  if (target < 0 || target >= params.value.keyframes.length) {
    return
  }
  const next = cloneParams()
  const [keyframe] = next.keyframes.splice(index, 1)
  if (!keyframe) {
    return
  }
  next.keyframes.splice(target, 0, keyframe)
  emitUpdate(next)
}

function updatePlaybackNumber(
  key: 'playbackRate' | 'repeatCount',
  value: string | number,
): void {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return
  }
  const next = cloneParams()
  next[key] = numeric
  emitUpdate(next)
}

function updateShakeNumber(
  key: 'positionAmplitudeMeters' | 'rotationAmplitudeDegrees' | 'frequencyHz' | 'decaySeconds' | 'seed',
  value: string | number,
): void {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return
  }
  const next = cloneParams()
  next.shake[key] = numeric
  emitUpdate(next)
}

function applyPreset(): void {
  if (!presetTargetNodeId.value) {
    return
  }
  const result = applyCameraShotPreset({
    store: sceneStore,
    presetId: presetId.value,
    targetNodeId: presetTargetNodeId.value,
    behaviorName: 'Camera Shot',
  })
  if (result) {
    emitUpdate(result)
    previewTime.value = 0
  }
}

function acceptViewPoint(node: SceneNode): boolean {
  const component = node.components?.[VIEW_POINT_COMPONENT_TYPE]
  return Boolean(component && component.enabled !== false)
}

function cancelPreviewAnimation(): void {
  if (previewFrame) {
    cancelAnimationFrame(previewFrame)
    previewFrame = 0
  }
}

function animatePreview(now: number): void {
  if (!isPreviewPlaying.value) {
    return
  }
  previewTime.value = Math.min(
    timelineMax.value,
    previewStartedFrom + (now - previewStartedAt) / 1000,
  )
  if (previewTime.value >= timelineMax.value) {
    isPreviewPlaying.value = false
    cancelPreviewAnimation()
    return
  }
  previewFrame = requestAnimationFrame(animatePreview)
}

function startPreviewAnimation(fromSeconds = previewTime.value): void {
  cancelPreviewAnimation()
  if (fromSeconds >= timelineMax.value) {
    fromSeconds = 0
  }
  previewTime.value = fromSeconds
  previewStartedFrom = fromSeconds
  previewStartedAt = performance.now()
  isPreviewPlaying.value = true
  dispatchCameraShotPreview({
    type: 'play',
    params: params.value,
    timeSeconds: fromSeconds,
  })
  previewFrame = requestAnimationFrame(animatePreview)
}

function togglePreview(): void {
  if (isPreviewPlaying.value) {
    isPreviewPlaying.value = false
    cancelPreviewAnimation()
    dispatchCameraShotPreview({ type: 'pause' })
    return
  }
  if (previewTime.value > 0 && previewTime.value < timelineMax.value) {
    previewStartedFrom = previewTime.value
    previewStartedAt = performance.now()
    isPreviewPlaying.value = true
    dispatchCameraShotPreview({ type: 'resume' })
    previewFrame = requestAnimationFrame(animatePreview)
    return
  }
  startPreviewAnimation()
}

function seekPreview(value: number | string): void {
  cancelPreviewAnimation()
  isPreviewPlaying.value = false
  previewTime.value = Math.min(timelineMax.value, Math.max(0, Number(value)))
  dispatchCameraShotPreview({
    type: 'seek',
    params: params.value,
    timeSeconds: previewTime.value,
  })
}

function stopPreview(): void {
  cancelPreviewAnimation()
  isPreviewPlaying.value = false
  previewTime.value = 0
  dispatchCameraShotPreview({ type: 'stop', restore: true })
}

function handlePickStateChange(active: boolean): void {
  emit('pick-state-change', active)
}

watch(
  () => props.modelValue,
  () => {
    if (previewTime.value > durationSeconds.value) {
      previewTime.value = durationSeconds.value
    }
  },
)

watch(
  () => sceneStore.selectedNodeId,
  (nodeId) => {
    if (!presetTargetNodeId.value) {
      presetTargetNodeId.value = nodeId
    }
  },
)

onBeforeUnmount(() => {
  stopPreview()
})

defineExpose({
  cancelPicking() {
    handlePickStateChange(false)
  },
})
</script>

<template>
  <div class="camera-shot-params">
    <v-alert
      v-if="!isValid"
      type="warning"
      variant="tonal"
      density="compact"
    >
      Add at least two valid View Point keyframes before running this shot.
      Missing or invalid: {{ missingKeyframes }}.
    </v-alert>
    <v-alert
      v-else-if="collisionRiskCount > 0"
      type="info"
      variant="tonal"
      density="compact"
    >
      {{ collisionRiskCount }} sampled camera positions intersect camera blockers.
      The authored path is kept unchanged.
    </v-alert>

    <v-expansion-panels variant="accordion" multiple>
      <v-expansion-panel value="preset">
        <v-expansion-panel-title>Director Preset</v-expansion-panel-title>
        <v-expansion-panel-text>
          <div class="camera-shot-grid camera-shot-grid--preset">
            <v-select
              v-model="presetId"
              :items="CAMERA_SHOT_PRESETS"
              item-title="label"
              item-value="id"
              label="Preset"
              density="compact"
              variant="underlined"
              hide-details
            />
            <NodePicker
              v-model="presetTargetNodeId"
              label="Preset target"
              pick-hint="Select the character or vehicle to frame"
              @pick-state-change="handlePickStateChange"
            />
          </div>
          <p class="camera-shot-hint">
            {{ CAMERA_SHOT_PRESETS.find((preset) => preset.id === presetId)?.description }}
          </p>
          <v-btn
            color="primary"
            variant="tonal"
            size="small"
            :disabled="!presetTargetNodeId"
            @click="applyPreset"
          >
            Create Editable Keyframes
          </v-btn>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>

    <div class="camera-shot-keyframes">
      <div
        v-for="(keyframe, index) in params.keyframes"
        :key="`${index}-${keyframe.viewPointNodeId}`"
        class="camera-shot-keyframe"
      >
        <div class="camera-shot-keyframe__header">
          <span>Keyframe {{ index + 1 }}</span>
          <v-spacer />
          <v-btn icon="mdi-arrow-up" size="x-small" variant="text" :disabled="index === 0" @click="moveKeyframe(index, -1)" />
          <v-btn icon="mdi-arrow-down" size="x-small" variant="text" :disabled="index === params.keyframes.length - 1" @click="moveKeyframe(index, 1)" />
          <v-btn icon="mdi-delete-outline" size="x-small" variant="text" :disabled="params.keyframes.length <= 1" @click="removeKeyframe(index)" />
        </div>
        <div class="camera-shot-grid">
          <NodePicker
            :model-value="keyframe.viewPointNodeId || null"
            label="View Point"
            :accept-node="acceptViewPoint"
            pick-hint="Select a node with an enabled View Point component"
            @update:model-value="(value) => updateKeyframe(index, { viewPointNodeId: value ?? '' })"
            @pick-state-change="handlePickStateChange"
          />
          <v-text-field
            :model-value="keyframe.holdSeconds"
            type="number"
            step="0.1"
            min="0"
            label="Hold (s)"
            density="compact"
            variant="underlined"
            hide-details
            @update:model-value="(value) => updateKeyframe(index, { holdSeconds: Number(value) })"
          />
        </div>
        <div class="camera-shot-grid">
          <v-select
            :model-value="keyframe.lookAtMode"
            :items="lookAtModeOptions"
            label="Orientation"
            density="compact"
            variant="underlined"
            hide-details
            @update:model-value="(value) => updateKeyframe(index, { lookAtMode: value as CameraShotKeyframe['lookAtMode'] })"
          />
          <NodePicker
            v-if="keyframe.lookAtMode === 'node'"
            :model-value="keyframe.lookAtNodeId"
            label="Live target"
            pick-hint="Select a node the camera should keep aimed at"
            @update:model-value="(value) => updateKeyframe(index, { lookAtNodeId: value })"
            @pick-state-change="handlePickStateChange"
          />
        </div>

        <template v-if="index < params.segments.length">
          <v-divider class="camera-shot-divider" />
          <div class="camera-shot-grid camera-shot-grid--three">
            <v-text-field
              :model-value="params.segments[index]?.durationSeconds"
              type="number"
              step="0.1"
              min="0"
              label="Travel (s)"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateSegment(index, { durationSeconds: Number(value) })"
            />
            <v-select
              :model-value="params.segments[index]?.pathMode"
              :items="pathModeOptions"
              label="Path"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateSegment(index, { pathMode: value as CameraShotSegment['pathMode'] })"
            />
            <v-select
              :model-value="params.segments[index]?.easing"
              :items="easingOptions"
              label="Easing"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateSegment(index, { easing: value as CameraShotEasing })"
            />
          </div>
          <div
            v-if="params.segments[index]?.easing === 'custom'"
            class="camera-shot-grid camera-shot-grid--four"
          >
            <v-text-field
              v-for="(component, componentIndex) in params.segments[index]?.customBezier ?? [0.42, 0, 0.58, 1]"
              :key="componentIndex"
              :model-value="component"
              type="number"
              step="0.05"
              :label="`Bezier ${componentIndex + 1}`"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateCustomBezier(index, componentIndex, value)"
            />
          </div>
          <div
            v-if="params.segments[index]?.pathMode === 'bezier'"
            class="camera-shot-handles"
          >
            <div class="camera-shot-handles__column">
              <span>Outgoing handle</span>
              <div
                v-for="axis in (['x', 'y', 'z'] as const)"
                :key="`out-${axis}`"
              >
                <v-text-field
                  :model-value="params.segments[index]?.startControlOffset[axis]"
                  type="number"
                  step="0.1"
                  :label="axis.toUpperCase()"
                  density="compact"
                  variant="underlined"
                  hide-details
                  @update:model-value="(value) => {
                    const current = params.segments[index]?.startControlOffset
                    if (current) updateSegment(index, { startControlOffset: { ...current, [axis]: Number(value) } })
                  }"
                />
              </div>
            </div>
            <div class="camera-shot-handles__column">
              <span>Incoming handle</span>
              <div
                v-for="axis in (['x', 'y', 'z'] as const)"
                :key="`in-${axis}`"
              >
                <v-text-field
                  :model-value="params.segments[index]?.endControlOffset[axis]"
                  type="number"
                  step="0.1"
                  :label="axis.toUpperCase()"
                  density="compact"
                  variant="underlined"
                  hide-details
                  @update:model-value="(value) => {
                    const current = params.segments[index]?.endControlOffset
                    if (current) updateSegment(index, { endControlOffset: { ...current, [axis]: Number(value) } })
                  }"
                />
              </div>
            </div>
          </div>
        </template>
      </div>
      <v-btn
        size="small"
        variant="text"
        prepend-icon="mdi-plus"
        :disabled="params.keyframes.length >= 64"
        @click="addKeyframe"
      >
        Add Keyframe
      </v-btn>
    </div>

    <v-divider />

    <div class="camera-shot-timeline">
      <div class="camera-shot-timeline__header">
        <span>Timeline</span>
        <strong>{{ previewTime.toFixed(2) }} / {{ durationSeconds.toFixed(2) }}s</strong>
      </div>
      <div class="camera-shot-timeline__controls">
        <v-btn
          :icon="isPreviewPlaying ? 'mdi-pause' : 'mdi-play'"
          size="small"
          variant="tonal"
          :disabled="!isValid"
          @click="togglePreview"
        />
        <v-btn icon="mdi-stop" size="small" variant="text" @click="stopPreview" />
        <v-slider
          :model-value="previewTime"
          :min="0"
          :max="timelineMax"
          :step="0.01"
          density="compact"
          hide-details
          @update:model-value="seekPreview"
        />
      </div>
    </div>

    <v-expansion-panels variant="accordion" multiple>
      <v-expansion-panel value="playback">
        <v-expansion-panel-title>Playback</v-expansion-panel-title>
        <v-expansion-panel-text>
          <div class="camera-shot-grid camera-shot-grid--three">
            <v-select
              :model-value="params.opening.mode"
              :items="[{ title: 'Cut', value: 'cut' }, { title: 'Smooth Entry', value: 'transition' }]"
              label="Opening"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => {
                const next = cloneParams()
                next.opening.mode = value === 'transition' ? 'transition' : 'cut'
                emitUpdate(next)
              }"
            />
            <v-text-field
              :model-value="params.opening.durationSeconds"
              type="number"
              step="0.1"
              min="0"
              label="Entry (s)"
              density="compact"
              variant="underlined"
              hide-details
              :disabled="params.opening.mode === 'cut'"
              @update:model-value="(value) => {
                const next = cloneParams()
                next.opening.durationSeconds = Number(value)
                emitUpdate(next)
              }"
            />
            <v-select
              :model-value="params.endPolicy"
              :items="endPolicyOptions"
              label="On Finish"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => {
                const next = cloneParams()
                next.endPolicy = value as CameraShotBehaviorParams['endPolicy']
                emitUpdate(next)
              }"
            />
          </div>
          <div class="camera-shot-grid camera-shot-grid--three">
            <v-text-field
              :model-value="params.playbackRate"
              type="number"
              step="0.1"
              min="0.1"
              max="4"
              label="Speed"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updatePlaybackNumber('playbackRate', value)"
            />
            <v-text-field
              :model-value="params.repeatCount"
              type="number"
              step="1"
              min="0"
              max="1000"
              label="Extra Repeats"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updatePlaybackNumber('repeatCount', value)"
            />
            <v-switch
              :model-value="params.yoyo"
              label="Yoyo"
              color="primary"
              density="compact"
              hide-details
              @update:model-value="(value) => {
                const next = cloneParams()
                next.yoyo = Boolean(value)
                emitUpdate(next)
              }"
            />
          </div>
          <v-switch
            :model-value="params.waitForCompletion"
            label="Wait for shot completion in the behavior sequence"
            color="primary"
            density="compact"
            hide-details
            @update:model-value="(value) => {
              const next = cloneParams()
              next.waitForCompletion = Boolean(value)
              emitUpdate(next)
            }"
          />
          <v-switch
            :model-value="params.timeWarp.enabled"
            label="Enable custom time remap"
            color="primary"
            density="compact"
            hide-details
            @update:model-value="(value) => {
              const next = cloneParams()
              next.timeWarp.enabled = Boolean(value)
              if (next.timeWarp.enabled && !next.timeWarp.cubicBezier) {
                next.timeWarp.cubicBezier = [0.42, 0, 0.58, 1]
              }
              emitUpdate(next)
            }"
          />
          <div
            v-if="params.timeWarp.enabled"
            class="camera-shot-grid camera-shot-grid--four"
          >
            <v-text-field
              v-for="(component, componentIndex) in params.timeWarp.cubicBezier ?? [0.42, 0, 0.58, 1]"
              :key="componentIndex"
              :model-value="component"
              type="number"
              step="0.05"
              :label="`Time ${componentIndex + 1}`"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => {
                const next = cloneParams()
                const bezier = next.timeWarp.cubicBezier ? [...next.timeWarp.cubicBezier] : [0.42, 0, 0.58, 1]
                bezier[componentIndex] = Number(value)
                next.timeWarp.cubicBezier = normalizeCubicBezier(bezier)
                emitUpdate(next)
              }"
            />
          </div>
        </v-expansion-panel-text>
      </v-expansion-panel>

      <v-expansion-panel value="shake">
        <v-expansion-panel-title>Camera Shake</v-expansion-panel-title>
        <v-expansion-panel-text>
          <div class="camera-shot-grid camera-shot-grid--three">
            <v-select
              :model-value="params.shake.preset"
              :items="shakeOptions"
              label="Preset"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => {
                const next = cloneParams()
                next.shake.preset = value as CameraShotBehaviorParams['shake']['preset']
                const defaults = {
                  none: [0, 0, 1, 0],
                  handheld: [0.025, 0.12, 7, 0],
                  impact: [0.08, 0.35, 14, 0.45],
                  wind: [0.04, 0.18, 2.5, 0],
                } as const
                const [position, rotation, frequency, decay] = defaults[next.shake.preset]
                next.shake.positionAmplitudeMeters = position
                next.shake.rotationAmplitudeDegrees = rotation
                next.shake.frequencyHz = frequency
                next.shake.decaySeconds = decay
                emitUpdate(next)
              }"
            />
            <v-text-field
              :model-value="params.shake.positionAmplitudeMeters"
              type="number"
              step="0.01"
              min="0"
              label="Position amplitude"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateShakeNumber('positionAmplitudeMeters', value)"
            />
            <v-text-field
              :model-value="params.shake.rotationAmplitudeDegrees"
              type="number"
              step="0.01"
              min="0"
              label="Rotation amplitude (deg)"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateShakeNumber('rotationAmplitudeDegrees', value)"
            />
          </div>
          <div class="camera-shot-grid camera-shot-grid--three">
            <v-text-field
              :model-value="params.shake.frequencyHz"
              type="number"
              step="0.1"
              min="0.01"
              label="Frequency (Hz)"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateShakeNumber('frequencyHz', value)"
            />
            <v-text-field
              :model-value="params.shake.decaySeconds"
              type="number"
              step="0.05"
              min="0"
              label="Decay (s)"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateShakeNumber('decaySeconds', value)"
            />
            <v-text-field
              :model-value="params.shake.seed"
              type="number"
              step="1"
              label="Seed"
              density="compact"
              variant="underlined"
              hide-details
              @update:model-value="(value) => updateShakeNumber('seed', value)"
            />
          </div>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </div>
</template>

<style scoped>
.camera-shot-params {
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
  min-width: 0;
}

.camera-shot-grid {
  display: grid;
  gap: 0.6rem;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.camera-shot-grid--three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.camera-shot-grid--four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.camera-shot-grid--preset {
  grid-template-columns: minmax(0, 1fr);
}

.camera-shot-keyframes {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.camera-shot-keyframe {
  border: 1px solid rgba(128, 190, 255, 0.22);
  border-radius: 8px;
  padding: 0.55rem;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.camera-shot-keyframe__header,
.camera-shot-timeline__header,
.camera-shot-timeline__controls {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.camera-shot-timeline {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.camera-shot-timeline__controls :deep(.v-slider) {
  flex: 1;
}

.camera-shot-handles {
  display: grid;
  gap: 0.6rem;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.camera-shot-handles__column {
  display: grid;
  gap: 0.35rem;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.camera-shot-handles__column > span {
  grid-column: 1 / -1;
  font-size: 0.78rem;
  opacity: 0.75;
}

.camera-shot-hint {
  font-size: 0.8rem;
  opacity: 0.72;
  margin: 0.5rem 0;
}

.camera-shot-divider {
  margin: 0.2rem 0;
}
</style>
