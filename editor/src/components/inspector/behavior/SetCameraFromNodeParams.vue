<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { SetCameraFromNodeBehaviorParams } from '@schema/core'
import NodePicker from '@/components/common/NodePicker.vue'

const props = defineProps<{
  modelValue: SetCameraFromNodeBehaviorParams | undefined
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: SetCameraFromNodeBehaviorParams): void
  (event: 'pick-state-change', value: boolean): void
}>()

const params = computed<SetCameraFromNodeBehaviorParams>(() => ({
  targetNodeId: props.modelValue?.targetNodeId ?? null,
}))
const pickerRef = ref<{ cancelPicking: () => void } | null>(null)

function updateTarget(targetNodeId: string | null) {
  emit('update:modelValue', {
    ...params.value,
    targetNodeId,
  })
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
  <div class="set-camera-from-node-params">
    <NodePicker
      ref="pickerRef"
      :model-value="params.targetNodeId"
      label="Reference node"
      pick-hint="Select the node whose world position and X+ direction should define the camera pose"
      placeholder="No reference node selected"
      selection-hint="The camera uses this node's world origin as its position, X+ as forward, and Y+ as up."
      @update:model-value="updateTarget"
      @pick-state-change="(active) => emit('pick-state-change', active)"
    />
    <p class="set-camera-from-node-params__hint">
      Camera position: node origin. Camera forward: node X+. Camera up: node Y+.
    </p>
  </div>
</template>

<style scoped>
.set-camera-from-node-params {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.set-camera-from-node-params__hint {
  margin: 0;
  color: rgba(var(--v-theme-on-surface), 0.68);
  font-size: 0.78rem;
  line-height: 1.45;
}
</style>
