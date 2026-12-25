<script setup lang="ts">
import type { GuideRouteStopConnectionKind } from '@schema/components/definitions/guideRouteComponent'

defineProps<{
  mode: GuideRouteStopConnectionKind | null
  armed: boolean
  interactionMode: 'draw' | 'add-stop' | 'branch'
  shiftOverride: boolean
  drawingMode: 'new' | 'extension' | 'branch' | null
  canStartBranch: boolean
  canExtendEndpoint: boolean
}>()

const emit = defineEmits<{
  select: [mode: GuideRouteStopConnectionKind]
  cancel: []
  startBranch: []
  extendEndpoint: []
  cancelDrawing: []
  setInteractionMode: [mode: 'draw' | 'add-stop' | 'branch']
}>()

const drawingModeLabels = {
  new: '正在新建独立路径',
  extension: '正在延长路径',
  branch: '正在新建分支',
} as const

const drawingModeIcons = {
  new: 'mdi-vector-polyline',
  extension: 'mdi-arrow-expand-horizontal',
  branch: 'mdi-source-branch',
} as const
</script>

<template>
  <div class="guide-route-connection-toolbar" role="toolbar" aria-label="Guide Route actions">
    <div class="pointer-mode-group" role="group" aria-label="Guide Route pointer mode">
      <button
        type="button"
        class="mode-tool"
        :class="{ 'is-active': interactionMode === 'draw' && !shiftOverride }"
        :aria-pressed="interactionMode === 'draw' && !shiftOverride"
        :disabled="Boolean(mode || drawingMode)"
        aria-label="路径绘制模式"
        title="路径绘制：点击空白新建独立路径；可选中 Stop 后新建分支，或切换到“线路分支模式”直接点击线路"
        @click="emit('setInteractionMode', 'draw')"
      >
        <v-icon size="20">mdi-vector-polyline</v-icon>
      </button>
      <button
        type="button"
        class="mode-tool"
        :class="{
          'is-active': interactionMode === 'add-stop',
          'is-temporary': shiftOverride,
        }"
        :aria-pressed="interactionMode === 'add-stop'"
        :disabled="Boolean(mode || drawingMode)"
        aria-label="添加 Stop 模式"
        title="添加 Stop：点击现有导览路径创建停靠点；按住 Shift 可临时切换到此模式"
        @click="emit('setInteractionMode', 'add-stop')"
      >
        <v-icon size="20">mdi-map-marker-plus-outline</v-icon>
      </button>
      <button
        type="button"
        class="mode-tool"
        :class="{ 'is-active': interactionMode === 'branch' }"
        :aria-pressed="interactionMode === 'branch'"
        :disabled="Boolean(mode || drawingMode)"
        aria-label="线路分支模式"
        title="线路分支：点击现有 Guide Route（包括自动公路导览）的任意位置作为起点，再继续绘制新分支"
        @click="emit('setInteractionMode', 'branch')"
      >
        <v-icon size="20">mdi-source-branch</v-icon>
      </button>
    </div>
    <span class="connection-divider" aria-hidden="true" />
    <button
      type="button"
      class="connection-tool connection-tool--physical"
      :class="{ 'is-active': mode === 'physical' }"
      :aria-pressed="mode === 'physical'"
      aria-label="实体连接"
      title="连接两个 Stop；对象沿直线实体移动"
      @click="emit('select', 'physical')"
    >
      <v-icon size="20">mdi-vector-line</v-icon>
    </button>
    <button
      type="button"
      class="connection-tool connection-tool--teleport"
      :class="{ 'is-active': mode === 'teleport' }"
      :aria-pressed="mode === 'teleport'"
      aria-label="瞬移连接"
      title="连接两个 Stop；抵达端点后立即传送到另一端"
      @click="emit('select', 'teleport')"
    >
      <v-icon size="20">mdi-swap-horizontal</v-icon>
    </button>
    <button
      v-if="mode"
      type="button"
      class="connection-tool connection-tool--cancel"
      :aria-label="armed ? '取消连接起点' : '完成连接'"
      :title="armed ? '取消起点并退出连接（Esc）' : '完成连接（Esc）'"
      @click="emit('cancel')"
    >
      <v-icon size="20">{{ armed ? 'mdi-close' : 'mdi-check' }}</v-icon>
    </button>
    <template v-if="drawingMode">
      <span class="connection-divider" aria-hidden="true" />
      <span
        class="drawing-status"
        role="status"
        :aria-label="drawingModeLabels[drawingMode]"
        :title="drawingModeLabels[drawingMode]"
      >
        <v-icon size="20">{{ drawingModeIcons[drawingMode] }}</v-icon>
      </span>
      <button
        type="button"
        class="connection-tool connection-tool--cancel"
        aria-label="取消绘制"
        title="取消当前绘制（Esc）"
        @click="emit('cancelDrawing')"
      >
        <v-icon size="20">mdi-close</v-icon>
      </button>
    </template>
    <template
      v-else-if="
        !mode
          && interactionMode !== 'add-stop'
          && (canStartBranch || canExtendEndpoint)
      "
    >
      <span class="connection-divider" aria-hidden="true" />
      <button
        v-if="canStartBranch"
        type="button"
        class="connection-tool connection-tool--branch"
        aria-label="从所选 Stop 新建分支"
        title="从当前选中的 Stop 新建一条分支路径"
        @click="emit('startBranch')"
      >
        <v-icon size="20">mdi-source-branch</v-icon>
      </button>
      <button
        v-if="canExtendEndpoint"
        type="button"
        class="connection-tool connection-tool--extend"
        aria-label="延长路径端点"
        title="从当前选中的起点或终点继续延长路径"
        @click="emit('extendEndpoint')"
      >
        <v-icon size="20">mdi-arrow-expand-horizontal</v-icon>
      </button>
    </template>
  </div>
</template>

<style scoped>
.guide-route-connection-toolbar {
  position: absolute;
  z-index: 45;
  top: 92px;
  left: 50%;
  display: flex;
  gap: 6px;
  padding: 6px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 9px;
  background: rgba(24, 28, 34, 0.94);
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.32);
  transform: translateX(-50%);
}

.connection-tool {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  color: #edf3f8;
  background: transparent;
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}

.connection-tool:hover,
.connection-tool.is-active {
  border-color: rgba(255, 255, 255, 0.24);
  background: rgba(255, 255, 255, 0.1);
}

.connection-tool.is-active {
  box-shadow: inset 0 0 0 1px #58c8ff;
}

.connection-tool--physical {
  color: #61d095;
}

.connection-tool--teleport {
  color: #ffcc66;
}

.pointer-mode-group {
  display: inline-flex;
  padding: 2px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.07);
}

.mode-tool {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 5px;
  color: #9ba9b6;
  background: transparent;
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}

.mode-tool:hover:not(:disabled) {
  color: #edf3f8;
  background: rgba(255, 255, 255, 0.08);
}

.mode-tool.is-active {
  border-color: rgba(88, 200, 255, 0.58);
  color: #e8f8ff;
  background: rgba(44, 142, 194, 0.3);
  box-shadow: inset 0 0 0 1px rgba(88, 200, 255, 0.16);
}

.mode-tool.is-temporary {
  border-style: dashed;
}

.mode-tool:disabled {
  cursor: default;
  opacity: 0.48;
}

.connection-tool--cancel {
  color: #ffd38a;
}

.connection-tool--branch,
.connection-tool--extend {
  color: #d6f1ff;
  box-shadow: inset 0 0 0 1px rgba(88, 200, 255, 0.34);
}

.connection-divider {
  width: 1px;
  margin: 4px 2px;
  background: rgba(255, 255, 255, 0.16);
}

.drawing-status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid rgba(88, 200, 255, 0.34);
  border-radius: 6px;
  color: #d6f1ff;
  background: rgba(88, 200, 255, 0.09);
}
</style>
