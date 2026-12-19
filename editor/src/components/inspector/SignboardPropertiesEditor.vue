<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { SceneNodeComponentState } from '@schema/core'
import { useSceneStore } from '@/stores/sceneStore'
import { SIGNBOARD_COMPONENT_TYPE, type SignboardComponentProps } from '@schema/components'
import {
  SIGNBOARD_NEAR_HIDE_DISTANCE,
  SIGNBOARD_NEAR_HIDE_DISTANCE_MAX,
  resolveSignboardNearHideDistance,
  type SignboardDisplayOptions,
} from '@schema/overlay'

const props = defineProps<{
  nodeId: string
  componentId: string
  disabled?: boolean
}>()

const sceneStore = useSceneStore()
const signboardComponent = computed(() => {
  const component = sceneStore.getNodeById(props.nodeId)?.components?.[SIGNBOARD_COMPONENT_TYPE] as
    | SceneNodeComponentState<SignboardComponentProps>
    | undefined
  return component?.id === props.componentId ? component : undefined
})

const localLabel = ref('')
const localNearHideDistance = ref(String(SIGNBOARD_NEAR_HIDE_DISTANCE))

function formatNearHideDistance(value: number): string {
  return String(Number(value.toFixed(2)))
}

watch(
  () => signboardComponent.value?.props,
  (componentProps) => {
    localLabel.value = componentProps?.label ?? ''
    localNearHideDistance.value = formatNearHideDistance(
      resolveSignboardNearHideDistance(componentProps?.nearHideDistance),
    )
  },
  { immediate: true, deep: true },
)

function updateProps(
  patch: Partial<SignboardComponentProps>,
  options: { autoSaveMode?: 'interactive' } = { autoSaveMode: 'interactive' },
) {
  const component = signboardComponent.value
  if (!component) {
    return
  }
  sceneStore.updateNodeComponentProps(props.nodeId, component.id, patch, options)
}

function handleLabelInput(value: string) {
  localLabel.value = value
}

function handleLabelSubmit() {
  const component = signboardComponent.value
  if (!component || component.props.label === localLabel.value) {
    return
  }
  updateProps({ label: localLabel.value })
}

function handleDisplayToggle(key: keyof SignboardDisplayOptions, value: unknown) {
  updateProps({ [key]: value === true })
}

function handleNearHideInput(value: string) {
  localNearHideDistance.value = value
}

function handleNearHideSubmit() {
  const component = signboardComponent.value
  if (!component) {
    return
  }
  const normalized = resolveSignboardNearHideDistance(localNearHideDistance.value)
  localNearHideDistance.value = formatNearHideDistance(normalized)
  if (component.props.nearHideDistance === normalized) {
    return
  }
  updateProps({ nearHideDistance: normalized })
}

</script>

<template>
  <div class="signboard-settings">
    <v-text-field
      :model-value="localLabel"
      label="Display Name"
      hint="Leave empty to use the node name"
      persistent-hint
      density="comfortable"
      variant="underlined"
      :disabled="props.disabled"
      @update:modelValue="handleLabelInput"
      @blur="handleLabelSubmit"
      @keydown.enter.prevent="handleLabelSubmit"
    />
    <div class="signboard-display-section">
      <div class="signboard-display-title">Display</div>
      <v-text-field
        :model-value="localNearHideDistance"
        label="Near Hide Distance (m)"
        hint="0 = never hide; fades over the 6 m before this distance"
        :min="0"
        :max="SIGNBOARD_NEAR_HIDE_DISTANCE_MAX"
        step="0.5"
        type="number"
        persistent-hint
        density="compact"
        variant="underlined"
        :disabled="props.disabled"
        @update:modelValue="handleNearHideInput"
        @blur="handleNearHideSubmit"
        @keydown.enter.prevent="handleNearHideSubmit"
      />
      <v-switch
        :model-value="signboardComponent?.props.showLabel !== false"
        label="Show Name"
        color="primary"
        density="compact"
        hide-details
        :disabled="props.disabled"
        @update:model-value="handleDisplayToggle('showLabel', $event)"
      />
      <v-switch
        :model-value="signboardComponent?.props.showDistance !== false"
        label="Show Distance"
        color="primary"
        density="compact"
        hide-details
        :disabled="props.disabled"
        @update:model-value="handleDisplayToggle('showDistance', $event)"
      />
      <v-switch
        :model-value="signboardComponent?.props.showPunchBadge !== false"
        label="Show Completion Badge"
        color="primary"
        density="compact"
        hide-details
        :disabled="props.disabled"
        @update:model-value="handleDisplayToggle('showPunchBadge', $event)"
      />
      <v-switch
        :model-value="signboardComponent?.props.showDirectionGuidance !== false"
        label="Show Direction Guidance"
        color="primary"
        density="compact"
        hide-details
        :disabled="props.disabled"
        @update:model-value="handleDisplayToggle('showDirectionGuidance', $event)"
      />
      <v-switch
        :model-value="signboardComponent?.props.hideWhenNotVisible !== false"
        label="Hide When Not Visible"
        messages="Hides all signboard content when the node leaves the view or is occluded."
        persistent-hint
        color="primary"
        density="compact"
        :disabled="props.disabled"
        @update:model-value="handleDisplayToggle('hideWhenNotVisible', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.signboard-settings {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding-inline: 0.4rem;
}

.signboard-display-section {
  display: flex;
  flex-direction: column;
  margin-top: 0.35rem;
}

.signboard-display-title {
  color: rgba(233, 236, 241, 0.72);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
</style>
