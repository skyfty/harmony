<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { PlayAnimationBehaviorParams } from '@schema/core'
import {
  ANIMATION_COMPONENT_TYPE,
  CHARACTER_CONTROLLER_COMPONENT_TYPE,
  clampAnimationComponentProps,
  type AnimationComponentProps,
} from '@schema/components'
import NodePicker from '@/components/common/NodePicker.vue'
import { useSceneStore, getRuntimeObject } from '@/stores/sceneStore'
import { collectAnimationClipOptionsWithExternalAsset } from '@/utils/externalAnimationClipOptions'
import { findSceneNodeById } from '@/utils/animationClipCatalog'

const props = defineProps<{
  modelValue: PlayAnimationBehaviorParams | undefined
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: PlayAnimationBehaviorParams): void
  (event: 'pick-state-change', value: boolean): void
}>()

const sceneStore = useSceneStore()
const { nodes } = storeToRefs(sceneStore)

const params = computed<PlayAnimationBehaviorParams>(() => ({
  targetNodeId: props.modelValue?.targetNodeId ?? null,
  clipName: props.modelValue?.clipName ?? null,
  loop: props.modelValue?.loop ?? false,
  waitForCompletion: props.modelValue?.waitForCompletion ?? false,
  holdCharacterPose: props.modelValue?.holdCharacterPose ?? false,
  poseAnchorNodeId: props.modelValue?.poseAnchorNodeId ?? null,
  poseExitAnchorNodeId: props.modelValue?.poseExitAnchorNodeId ?? null,
  poseOffset: {
    x: props.modelValue?.poseOffset?.x ?? 0,
    y: props.modelValue?.poseOffset?.y ?? 0,
    z: props.modelValue?.poseOffset?.z ?? 0,
  },
}))

const pickerRef = ref<{ cancelPicking: () => void } | null>(null)
const clipOptions = ref<Array<{ label: string; value: string }>>([])
const isLoadingClips = ref(false)
const clipLoadError = ref<string | null>(null)
let clipLoadRequestId = 0

function updateParams(next: PlayAnimationBehaviorParams) {
  emit('update:modelValue', next)
}

function updateTarget(nodeId: string | null) {
  updateParams({
    targetNodeId: nodeId,
    clipName: null,
    loop: params.value.loop,
    waitForCompletion: nodeId ? params.value.waitForCompletion : false,
    holdCharacterPose: nodeId ? params.value.holdCharacterPose : false,
    poseAnchorNodeId: nodeId ? params.value.poseAnchorNodeId : null,
    poseExitAnchorNodeId: nodeId ? params.value.poseExitAnchorNodeId : null,
    poseOffset: params.value.poseOffset,
  })
}

function updateClip(clipName: string | null) {
  updateParams({
    targetNodeId: params.value.targetNodeId,
    clipName,
    loop: params.value.loop,
    waitForCompletion: params.value.waitForCompletion,
    holdCharacterPose: params.value.holdCharacterPose,
    poseAnchorNodeId: params.value.poseAnchorNodeId,
    poseExitAnchorNodeId: params.value.poseExitAnchorNodeId,
    poseOffset: params.value.poseOffset,
  })
}

function updateLoop(loop: boolean) {
  updateParams({
    targetNodeId: params.value.targetNodeId,
    clipName: params.value.clipName,
    loop,
    waitForCompletion: loop ? false : params.value.waitForCompletion,
    holdCharacterPose: params.value.holdCharacterPose,
    poseAnchorNodeId: params.value.poseAnchorNodeId,
    poseExitAnchorNodeId: params.value.poseExitAnchorNodeId,
    poseOffset: params.value.poseOffset,
  })
}

function updateWait(wait: boolean) {
  updateParams({
    targetNodeId: params.value.targetNodeId,
    clipName: params.value.clipName,
    loop: params.value.loop,
    waitForCompletion: wait,
    holdCharacterPose: params.value.holdCharacterPose,
    poseAnchorNodeId: params.value.poseAnchorNodeId,
    poseExitAnchorNodeId: params.value.poseExitAnchorNodeId,
    poseOffset: params.value.poseOffset,
  })
}

function updateHoldCharacterPose(holdCharacterPose: boolean) {
  updateParams({
    targetNodeId: params.value.targetNodeId,
    clipName: params.value.clipName,
    loop: params.value.loop,
    waitForCompletion: params.value.waitForCompletion,
    holdCharacterPose,
    poseAnchorNodeId: holdCharacterPose ? params.value.poseAnchorNodeId : null,
    poseExitAnchorNodeId: holdCharacterPose ? params.value.poseExitAnchorNodeId : null,
    poseOffset: holdCharacterPose ? params.value.poseOffset : { x: 0, y: 0, z: 0 },
  })
}

function updatePoseAnchor(poseAnchorNodeId: string | null) {
  updateParams({
    targetNodeId: params.value.targetNodeId,
    clipName: params.value.clipName,
    loop: params.value.loop,
    waitForCompletion: params.value.waitForCompletion,
    holdCharacterPose: params.value.holdCharacterPose,
    poseAnchorNodeId,
    poseExitAnchorNodeId: params.value.poseExitAnchorNodeId,
    poseOffset: params.value.poseOffset,
  })
}

function updatePoseExitAnchor(poseExitAnchorNodeId: string | null) {
  updateParams({
    targetNodeId: params.value.targetNodeId,
    clipName: params.value.clipName,
    loop: params.value.loop,
    waitForCompletion: params.value.waitForCompletion,
    holdCharacterPose: params.value.holdCharacterPose,
    poseAnchorNodeId: params.value.poseAnchorNodeId,
    poseExitAnchorNodeId,
    poseOffset: params.value.poseOffset,
  })
}

function updatePoseOffset(axis: 'x' | 'y' | 'z', value: string | number) {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return
  }
  updateParams({
    targetNodeId: params.value.targetNodeId,
    clipName: params.value.clipName,
    loop: params.value.loop,
    waitForCompletion: params.value.waitForCompletion,
    holdCharacterPose: params.value.holdCharacterPose,
    poseAnchorNodeId: params.value.poseAnchorNodeId,
    poseExitAnchorNodeId: params.value.poseExitAnchorNodeId,
    poseOffset: {
      x: params.value.poseOffset?.x ?? 0,
      y: params.value.poseOffset?.y ?? 0,
      z: params.value.poseOffset?.z ?? 0,
      [axis]: numeric,
    },
  })
}

const targetNode = computed(() => findSceneNodeById(nodes.value, params.value.targetNodeId))
const sourceNodeId = computed(() => targetNode.value?.id ?? null)
const sourceNodeName = computed(() => {
  if (!sourceNodeId.value) {
    return null
  }
  const node = findSceneNodeById(nodes.value, sourceNodeId.value)
  return node?.name?.trim() || node?.id || sourceNodeId.value
})

const parentNodeIdByNodeId = computed(() => {
  const parentByNodeId = new Map<string, string | null>()
  const visit = (entries: typeof nodes.value, parentId: string | null) => {
    entries.forEach((node) => {
      parentByNodeId.set(node.id, parentId)
      if (Array.isArray(node.children)) {
        visit(node.children, node.id)
      }
    })
  }
  visit(nodes.value, null)
  return parentByNodeId
})

const isCharacterAnimationTarget = computed(() => {
  let nodeId = params.value.targetNodeId
  while (nodeId) {
    const node = findSceneNodeById(nodes.value, nodeId)
    if (node?.components?.[CHARACTER_CONTROLLER_COMPONENT_TYPE]) {
      return true
    }
    nodeId = parentNodeIdByNodeId.value.get(nodeId) ?? null
  }
  return false
})

async function loadClipsForTarget(nodeId: string | null) {
  const requestId = ++clipLoadRequestId
  clipOptions.value = []
  clipLoadError.value = null
  if (!nodeId) {
    return
  }
  const ownerNode = findSceneNodeById(nodes.value, nodeId)
  if (!ownerNode) {
    clipLoadError.value = 'Animation target node was not found.'
    return
  }
  const animationComponent = ownerNode.components?.[ANIMATION_COMPONENT_TYPE]?.props as AnimationComponentProps | undefined
  if (!animationComponent) {
    clipLoadError.value = 'Selected node must contain an Animation component.'
    return
  }
  isLoadingClips.value = true
  try {
    let runtimeObject = getRuntimeObject(ownerNode.id)
    if (!runtimeObject) {
      await sceneStore.ensureSceneAssetsReady({ nodes: [ownerNode], showOverlay: false, refreshViewport: false })
      runtimeObject = getRuntimeObject(ownerNode.id)
    }
    const nextOptions = await collectAnimationClipOptionsWithExternalAsset(
      runtimeObject,
      clampAnimationComponentProps(animationComponent).animationAssetIds,
      ownerNode.sourceAssetId ?? null,
    )
    if (requestId === clipLoadRequestId) {
      clipOptions.value = nextOptions
    }
  } catch (error) {
    console.warn('[PlayAnimationParams] Failed to load animation clips', error)
    if (requestId === clipLoadRequestId) {
      clipLoadError.value = 'Unable to load animation clips.'
    }
  } finally {
    if (requestId === clipLoadRequestId) {
      isLoadingClips.value = false
    }
  }
}

watch(
  () => params.value.targetNodeId,
  (nodeId) => {
    void loadClipsForTarget(nodeId)
  },
  { immediate: true },
)

watch(
  clipOptions,
  (options) => {
    if (!options.length) {
      if (params.value.clipName) {
        updateClip(null)
      }
      return
    }
    const hasSelection = options.some((option) => option.value === (params.value.clipName ?? '').trim())
    if (!hasSelection) {
      updateClip(null)
    }
  },
  { deep: true },
)

function handlePickStateChange(active: boolean) {
  emit('pick-state-change', active)
}

function cancelPicking() {
  pickerRef.value?.cancelPicking()
}

defineExpose({ cancelPicking })

onBeforeUnmount(() => {
  cancelPicking()
})
</script>

<template>
  <div class="play-animation-params">
    <NodePicker
      ref="pickerRef"
      :model-value="params.targetNodeId"
      pick-hint="Select the node that owns the Animation component"
      placeholder="No node selected"
      selection-hint="The selected node must contain an Animation component."
      @update:modelValue="updateTarget"
      @pick-state-change="handlePickStateChange"
    />
    <div v-if="sourceNodeId" class="play-animation-params__hint">
      Source node: {{ sourceNodeName }}
    </div>
    <v-select
      :model-value="params.clipName"
      :items="clipOptions"
      item-title="label"
      item-value="value"
      label="Animation Clip"
      density="compact"
      variant="underlined"
      hide-details
      clearable
      :loading="isLoadingClips"
      :disabled="!params.targetNodeId || isLoadingClips"
      @update:model-value="(value) => updateClip(value ? String(value) : null)"
    />
    <div v-if="clipLoadError" class="play-animation-params__message play-animation-params__message--error">
      {{ clipLoadError }}
    </div>
    <div v-else-if="!isLoadingClips && params.targetNodeId && !clipOptions.length" class="play-animation-params__message">
      No playable animation clips were found on this animation source.
    </div>
    <div class="play-animation-params__switches">
      <v-switch
        :model-value="params.loop"
        label="Loop"
        density="compact"
        hide-details
        @update:model-value="updateLoop(Boolean($event))"
      />
      <v-switch
        :model-value="params.waitForCompletion"
        label="Wait for completion"
        density="compact"
        hide-details
        :disabled="params.loop"
        @update:model-value="updateWait(Boolean($event))"
      />
    </div>
    <div v-if="isCharacterAnimationTarget" class="play-animation-params__pose-lock">
      <v-switch
        :model-value="params.holdCharacterPose"
        label="Hold character pose"
        density="compact"
        hide-details
        @update:model-value="updateHoldCharacterPose(Boolean($event))"
      />
      <div v-if="params.holdCharacterPose" class="play-animation-params__pose-fields">
        <NodePicker
          :model-value="params.poseAnchorNodeId"
          pick-hint="Select an optional pose anchor. Leave empty to hold the current pose."
          placeholder="Current character pose"
          selection-hint="Anchor position and rotation define where the held pose is placed."
          @update:modelValue="updatePoseAnchor"
          @pick-state-change="handlePickStateChange"
        />
        <NodePicker
          :model-value="params.poseExitAnchorNodeId"
          pick-hint="Select an optional floor anchor used when movement releases the pose."
          placeholder="Automatic safe exit"
          selection-hint="The character is moved to this anchor before movement resumes."
          @update:modelValue="updatePoseExitAnchor"
          @pick-state-change="handlePickStateChange"
        />
        <div class="play-animation-params__offset-grid">
          <v-text-field
            :model-value="params.poseOffset?.x ?? 0"
            label="Offset X"
            type="number"
            density="compact"
            variant="underlined"
            hide-details
            @update:model-value="updatePoseOffset('x', $event)"
          />
          <v-text-field
            :model-value="params.poseOffset?.y ?? 0"
            label="Offset Y"
            type="number"
            density="compact"
            variant="underlined"
            hide-details
            @update:model-value="updatePoseOffset('y', $event)"
          />
          <v-text-field
            :model-value="params.poseOffset?.z ?? 0"
            label="Offset Z"
            type="number"
            density="compact"
            variant="underlined"
            hide-details
            @update:model-value="updatePoseOffset('z', $event)"
          />
        </div>
        <div class="play-animation-params__hint">
          The offset is applied in anchor-local space. Local movement exits through the pose exit anchor before control resumes.
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.play-animation-params {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.play-animation-params__hint,
.play-animation-params__message {
  font-size: 0.8rem;
  color: rgba(233, 236, 241, 0.65);
}

.play-animation-params__message--error {
  color: #ff8a80;
}

.play-animation-params__switches {
  display: flex;
  gap: 0.5rem;
}

.play-animation-params__pose-lock,
.play-animation-params__pose-fields {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.play-animation-params__offset-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}
</style>
