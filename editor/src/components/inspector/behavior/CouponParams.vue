<script setup lang="ts">
import { computed } from 'vue'
import type { CouponBehaviorParams } from '@schema/core'

const props = defineProps<{
  modelValue: CouponBehaviorParams | undefined
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: CouponBehaviorParams): void
}>()

const params = computed<CouponBehaviorParams>(() => ({
  eventId: props.modelValue?.eventId ?? '',
  eventName: props.modelValue?.eventName ?? '',
}))

function createEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `coupon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

function emitUpdate(patch: Partial<CouponBehaviorParams>) {
  emit('update:modelValue', {
    ...params.value,
    ...patch,
  })
}
</script>

<template>
  <div class="coupon-params">
    <label class="coupon-event-field">
      <span>事件触发名称</span>
      <input
        :value="params.eventName"
        type="text"
        maxlength="80"
        autocomplete="off"
        placeholder="例如：抵达观景台"
        @input="emitUpdate({ eventId: params.eventId || createEventId(), eventName: ($event.target as HTMLInputElement).value })"
      />
      <small>执行此行为时上报 server。发哪些卡券由 Admin 的事件规则决定。</small>
    </label>
  </div>
</template>

<style scoped>
.coupon-params {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.coupon-event-field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.coupon-event-field input {
  box-sizing: border-box;
  width: 100%;
  padding: 0.55rem 0.65rem;
  color: inherit;
  background: var(--el-fill-color-blank, transparent);
  border: 1px solid var(--el-border-color, #606266);
  border-radius: 6px;
}

.coupon-event-field small {
  line-height: 1.45;
  opacity: 0.72;
}
</style>
