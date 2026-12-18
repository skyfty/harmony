<script setup lang="ts">
import type { GuideRouteStopConnectionKind } from '@schema/components/definitions/guideRouteComponent'

defineProps<{
  mode: GuideRouteStopConnectionKind | null
  armed: boolean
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
}>()

const drawingModeLabels = {
  new: '正在新建独立路径',
  extension: '正在延长路径',
  branch: '正在新建分支',
} as const
</script>

<template>
  <div class="guide-route-connection-toolbar" role="toolbar" aria-label="Guide Route actions">
    <button
      type="button"
      class="connection-tool connection-tool--physical"
      :class="{ 'is-active': mode === 'physical' }"
      :aria-pressed="mode === 'physical'"
      title="连接两个 Stop；对象沿直线实体移动"
      @click="emit('select', 'physical')"
    >
      <span class="connection-swatch connection-swatch--physical" />
      实体连接
    </button>
    <button
      type="button"
      class="connection-tool connection-tool--teleport"
      :class="{ 'is-active': mode === 'teleport' }"
      :aria-pressed="mode === 'teleport'"
      title="连接两个 Stop；抵达端点后立即传送到另一端"
      @click="emit('select', 'teleport')"
    >
      <span class="connection-swatch connection-swatch--teleport" />
      瞬移连接
    </button>
    <button
      v-if="mode"
      type="button"
      class="connection-tool connection-tool--cancel"
      title="退出连接操作（Esc）"
      @click="emit('cancel')"
    >
      {{ armed ? '取消起点' : '完成' }}
    </button>
    <template v-if="drawingMode">
      <span class="connection-divider" aria-hidden="true" />
      <span class="drawing-status">{{ drawingModeLabels[drawingMode] }}</span>
      <button
        type="button"
        class="connection-tool connection-tool--cancel"
        title="取消当前绘制（Esc）"
        @click="emit('cancelDrawing')"
      >
        取消绘制
      </button>
    </template>
    <template v-else-if="!mode && (canStartBranch || canExtendEndpoint)">
      <span class="connection-divider" aria-hidden="true" />
      <button
        v-if="canStartBranch"
        type="button"
        class="connection-tool connection-tool--branch"
        title="从当前选中的 Stop 新建一条分支路径"
        @click="emit('startBranch')"
      >
        新建分支
      </button>
      <button
        v-if="canExtendEndpoint"
        type="button"
        class="connection-tool connection-tool--extend"
        title="从当前选中的起点或终点继续延长路径"
        @click="emit('extendEndpoint')"
      >
        延长端点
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
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  color: #edf3f8;
  background: transparent;
  font: inherit;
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
  padding: 0 6px;
  color: #d6f1ff;
  font-size: 13px;
  white-space: nowrap;
}

.connection-swatch {
  display: inline-block;
  width: 24px;
  height: 3px;
}

.connection-swatch--physical {
  background: #61d095;
}

.connection-swatch--teleport {
  background: repeating-linear-gradient(90deg, #ffcc66 0 5px, transparent 5px 9px);
}
</style>
