<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { LockCharacterAndMoveBehaviorParams, SceneNode } from '@schema/core'
import { ANIMATION_COMPONENT_TYPE } from '@schema/components'
import NodePicker from '@/components/common/NodePicker.vue'

const props = defineProps<{
  modelValue: LockCharacterAndMoveBehaviorParams | undefined
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: LockCharacterAndMoveBehaviorParams): void
  (event: 'pick-state-change', value: boolean): void
}>()

const targetPickerRef = ref<{ cancelPicking: () => void } | null>(null)
const animationPickerRef = ref<{ cancelPicking: () => void } | null>(null)

const params = computed<LockCharacterAndMoveBehaviorParams>(() => ({
  durationSeconds: Math.max(0, props.modelValue?.durationSeconds ?? 10),
  targetNodeId: props.modelValue?.targetNodeId ?? null,
  releaseAnimationTargetNodeId: props.modelValue?.releaseAnimationTargetNodeId ?? null,
}))

function emitUpdate(patch: Partial<LockCharacterAndMoveBehaviorParams>) {
  emit('update:modelValue', {
    ...params.value,
    ...patch,
  })
}

function updateDuration(value: string | number) {
  const numeric = typeof value === 'number' ? value : parseFloat(value)
  emitUpdate({
    durationSeconds: Number.isFinite(numeric) ? Math.max(0, numeric) : 10,
  })
}

function updateTarget(nodeId: string | null) {
  emitUpdate({ targetNodeId: nodeId })
}

function updateReleaseAnimationTarget(nodeId: string | null) {
  emitUpdate({ releaseAnimationTargetNodeId: nodeId })
}

function acceptsAnimationNode(node: SceneNode): boolean {
  return Boolean(node.components?.[ANIMATION_COMPONENT_TYPE])
}

function handlePickStateChange(active: boolean) {
  emit('pick-state-change', active)
}

function cancelPicking() {
  targetPickerRef.value?.cancelPicking()
  animationPickerRef.value?.cancelPicking()
}

defineExpose({ cancelPicking })

onBeforeUnmount(() => {
  cancelPicking()
})
</script>

<template>
  <div class="lock-character-and-move-params">
    <v-text-field
      :model-value="params.durationSeconds"
      type="number"
      label="锁定时长（秒）"
      density="compact"
      variant="underlined"
      hide-details
      step="0.1"
      min="0"
      @update:model-value="updateDuration($event)"
    />

    <div class="lock-character-and-move-params__field">
      <div class="lock-character-and-move-params__label">移动目标节点</div>
      <NodePicker
        ref="targetPickerRef"
        :model-value="params.targetNodeId"
        pick-hint="选择锁定结束后角色瞬移到的节点"
        placeholder="未选择移动目标"
        selection-hint="角色抵达后立即恢复控制。"
        @update:modelValue="updateTarget"
        @pick-state-change="handlePickStateChange"
      />
    </div>

    <div class="lock-character-and-move-params__field">
      <div class="lock-character-and-move-params__label">需释放的坐姿动画节点（可选）</div>
      <NodePicker
        ref="animationPickerRef"
        :model-value="params.releaseAnimationTargetNodeId"
        :accept-node="acceptsAnimationNode"
        pick-hint="选择需要停止并释放坐姿的动画节点"
        placeholder="不释放已有姿势"
        selection-hint="计时结束后先停止该节点的行为动画，再执行瞬移。"
        @update:modelValue="updateReleaseAnimationTarget"
        @pick-state-change="handlePickStateChange"
      />
    </div>

    <div class="lock-character-and-move-params__hint">
      锁定期间角色移动、跳跃、奔跑、蹲下和交互不可用；镜头旋转与缩放保持可用。
    </div>
  </div>
</template>

<style scoped>
.lock-character-and-move-params {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.lock-character-and-move-params__field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.lock-character-and-move-params__label {
  color: rgba(233, 236, 241, 0.78);
  font-size: 0.8rem;
  font-weight: 600;
}

.lock-character-and-move-params__hint {
  color: rgba(233, 236, 241, 0.65);
  font-size: 0.78rem;
  line-height: 1.45;
}
</style>
