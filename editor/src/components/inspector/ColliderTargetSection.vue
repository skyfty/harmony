<script setup lang="ts">
import { computed } from 'vue'
import type { SceneNodeComponentState } from '@schema/core'
import {
  type ColliderComponentProps,
  type ColliderType,
} from '@schema/components'
import type { NodePickerOwner } from '@/stores/nodePickerStore'
import NodePicker from '@/components/common/NodePicker.vue'

const props = defineProps<{
  component: SceneNodeComponentState<ColliderComponentProps> | undefined
  enabled: boolean
  owner: NodePickerOwner
  pickHint: string
  selectionHint: string
  placeholder: string
  canOpenEditor: boolean
}>()

const emit = defineEmits<{
  (event: 'update-target', nodeId: string | null): void
  (event: 'open-editor'): void
}>()

const COLLIDER_TYPE_LABELS: Record<ColliderType, string> = {
  convex: 'Convex (Mesh)',
  box: 'Box',
  sphere: 'Sphere',
  capsule: 'Capsule',
  cylinder: 'Cylinder',
}

const colliderTypeLabel = computed(() => {
  const type = props.component?.props?.colliderType ?? 'convex'
  return COLLIDER_TYPE_LABELS[type] ?? type
})
</script>

<template>
  <div class="collider-target-section__picker">
    <NodePicker
      :model-value="component?.props.targetNodeId ?? null"
      :owner="owner"
      :pick-hint="pickHint"
      :selection-hint="selectionHint"
      :placeholder="placeholder"
      :disabled="!enabled"
      @update:model-value="(value: string | null) => emit('update-target', value)"
    />
  </div>
  <div class="collider-target-section__row">
    <div
      class="collider-target-section__select collider-target-section__text"
      :class="{ disabled: !enabled }"
    >
      <div class="collider-target-section__label">Collider Type</div>
      <div class="collider-target-section__value">{{ colliderTypeLabel }}</div>
    </div>
    <v-tooltip text="Edit collider in scene" location="top">
      <template #activator="{ props: activatorProps }">
        <v-btn
          v-bind="activatorProps"
          icon
          size="small"
          variant="tonal"
          class="collider-target-section__button"
          :disabled="!canOpenEditor"
          @click="emit('open-editor')"
        >
          <v-icon size="18">mdi-cube-scan</v-icon>
        </v-btn>
      </template>
    </v-tooltip>
  </div>
</template>

<style scoped>
.collider-target-section__picker {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin-bottom: 0.6rem;
}

.collider-target-section__row {
  display: flex;
  align-items: flex-end;
  gap: 0.4rem;
}

.collider-target-section__select {
  flex: 1;
}

.collider-target-section__button {
  align-self: flex-end;
  margin-bottom: 0.15rem;
}

.collider-target-section__label {
  font-size: 0.85rem;
  font-weight: 600;
  color: rgba(233, 236, 241, 0.82);
}

.collider-target-section__text {
  display: flex;
  flex-direction: column;
}

.collider-target-section__value {
  font-size: 0.95rem;
  color: rgba(233, 236, 241, 0.9);
  padding: 0.25rem 0 0.1rem;
}

.collider-target-section__text.disabled .collider-target-section__value {
  color: rgba(233, 236, 241, 0.45);
}
</style>
