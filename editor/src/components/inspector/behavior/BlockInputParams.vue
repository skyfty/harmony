<script setup lang="ts">
import { computed } from 'vue'
import type { InputBlockBehaviorParams } from '@schema/core'

const props = defineProps<{
  modelValue: InputBlockBehaviorParams | undefined
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: InputBlockBehaviorParams): void
}>()

const params = computed<InputBlockBehaviorParams>(() => ({
  durationSeconds: Math.max(0, props.modelValue?.durationSeconds ?? 0),
}))

function updateDuration(value: string | number) {
  const numeric = typeof value === 'number' ? value : parseFloat(value)
  const durationSeconds = Number.isFinite(numeric) ? Math.max(0, numeric) : 0
  emit('update:modelValue', { durationSeconds })
}
</script>

<template>
  <div class="block-input-params">
    <v-text-field
      :model-value="params.durationSeconds"
      type="number"
      label="屏蔽时长（秒）"
      density="compact"
      variant="underlined"
      hide-details
      step="0.1"
      min="0"
      @update:model-value="updateDuration($event)"
    />
    <div class="block-input-params__hint">
      屏蔽期间忽略摇杆、触屏、键盘、画布点击及鼠标/触屏相机操作；行为序列会继续执行。
    </div>
  </div>
</template>

<style scoped>
.block-input-params {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.block-input-params__hint {
  color: rgba(233, 236, 241, 0.65);
  font-size: 0.78rem;
  line-height: 1.45;
}
</style>
