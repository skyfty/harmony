<script setup lang="ts">
import type { EditorTool } from '@/types/editor-tool'
import { TRANSFORM_TOOLS, type TransformToolDefinition } from '../../types/scene-transform-tools'
import { useSceneStore } from '@/stores/sceneStore'
import { useUiStore } from '@/stores/uiStore'
import { computed } from 'vue'

const props = defineProps<{
  activeTool: EditorTool
  disabled?: boolean
  quickPlacementActive?: boolean
}>()

const sceneStore = useSceneStore()
const uiStore = useUiStore()
const transformDisabled = computed(() => Boolean(props.disabled) || Boolean(uiStore.activeSelectionContext))
const landformTransformLocked = computed(() => {
  const selectedIds = Array.isArray(sceneStore.selectedNodeIds) ? sceneStore.selectedNodeIds : []
  return selectedIds.some((id) => sceneStore.getNodeById(id)?.dynamicMesh?.type === 'Landform')
})

const emit = defineEmits<{
  (event: 'change-tool', tool: EditorTool): void
  (event: 'activate-quick-placement'): void
  (event: 'cancel-quick-placement'): void
}>()

let moveGestureStartedQuick = false

function isToolDisabled(tool: TransformToolDefinition) {
  if (transformDisabled.value) {
    return true
  }
  if (landformTransformLocked.value && (tool.value === 'rotate' || tool.value === 'scale')) {
    return true
  }
  return false
}

function handleToolSelect(tool: TransformToolDefinition, event?: MouseEvent) {
  if (isToolDisabled(tool)) return
  if (tool.value === 'translate') {
    if (event?.detail === 1) {
      moveGestureStartedQuick = Boolean(props.quickPlacementActive)
    }
    if (props.quickPlacementActive) {
      emit('cancel-quick-placement')
    }
  }
  emit('change-tool', tool.value)
}

function handleToolDoubleClick(tool: TransformToolDefinition, event: MouseEvent) {
  if (tool.value !== 'translate' || isToolDisabled(tool)) return
  event.preventDefault()
  if (moveGestureStartedQuick || props.quickPlacementActive) {
    emit('cancel-quick-placement')
  } else {
    emit('activate-quick-placement')
  }
  moveGestureStartedQuick = false
}

function isQuickPlacementTool(tool: TransformToolDefinition): boolean {
  return tool.value === 'translate' && Boolean(props.quickPlacementActive)
}

function toolTitle(tool: TransformToolDefinition): string {
  const base = `${tool.label} (${tool.key.replace('Key', '')})`
  if (isQuickPlacementTool(tool)) {
    return '快速移动已启动 — 点击可见模型表面放置，Esc 取消'
  }
  if (tool.value === 'translate') {
    return `${base} — 双击启动快速移动；按住 Shift 吸附，按住 V 临时选择落点吸附`
  }
  if (tool.value === 'transform') {
    return `${base} — 拖动箭头移动、拖动轴端方块缩放、拖动圆环旋转、拖动中心方块等比缩放`
  }
  if (landformTransformLocked.value && (tool.value === 'rotate' || tool.value === 'scale')) {
    return `${base} — disabled for Landform selection`
  }
  return base
}
</script>

<template>
  <div class="tool-strip">
    <v-card class="tool-card" elevation="6">
      <v-btn
        v-for="tool in TRANSFORM_TOOLS"
        :key="tool.value"
        :icon="isQuickPlacementTool(tool) ? 'mdi-crosshairs-gps' : tool.icon"
        :title="toolTitle(tool)"
        :aria-label="toolTitle(tool)"
        :aria-pressed="tool.value === 'translate' ? isQuickPlacementTool(tool) : undefined"
        :color="(!isToolDisabled(tool) && (props.activeTool === tool.value || isQuickPlacementTool(tool))) ? 'primary' : undefined"
        :variant="(!isToolDisabled(tool) && (props.activeTool === tool.value || isQuickPlacementTool(tool))) ? 'flat' : 'text'"
        density="comfortable"
        class="tool-button"
        :class="{ 'tool-button--quick-placement': isQuickPlacementTool(tool) }"
        @click="handleToolSelect(tool, $event)"
        @dblclick.stop="handleToolDoubleClick(tool, $event)"
        :disabled="isToolDisabled(tool)"
      />
    </v-card>
  </div>
</template>

<style scoped>
.tool-strip {
  position: relative;
}

.tool-card {
  display: flex;
  flex-direction: column;
  background-color: rgba(18, 21, 26, 0.72);
  border-radius: 12px;
  padding: 8px;
  gap: 4px;
  backdrop-filter: blur(10px);
  border: 1px solid rgba(77, 208, 225, 0.24);
}

.tool-button {
  border-radius: 10px;
}

.tool-button--quick-placement {
  position: relative;
  box-shadow:
    0 0 0 2px rgba(128, 222, 234, 0.9),
    0 0 16px rgba(77, 208, 225, 0.55);
}

.tool-button--quick-placement::after {
  position: absolute;
  inset: 4px;
  border: 1px solid rgba(255, 255, 255, 0.72);
  border-radius: 8px;
  content: '';
  pointer-events: none;
}
</style>
