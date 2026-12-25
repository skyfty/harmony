<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useSceneStore } from '@/stores/sceneStore'
import type { SceneNodeComponentState } from '@schema/core'
import {
  GUIDE_ROUTE_COMPONENT_TYPE,
  PROCEDURAL_LANDSCAPE_COMPONENT_TYPE,
  clampGuideRouteComponentProps,
  type GuideRouteComponentProps,
} from '@schema/components'

const sceneStore = useSceneStore()
const {
  selectedNode,
  selectedGuideRouteStop,
  guideRouteStopSelectionRequestId,
} = storeToRefs(sceneStore)
const stopCardElements = new Map<string, HTMLElement>()
const deleteStopDialogVisible = ref(false)
const pendingDeleteStopId = ref<string | null>(null)
const snackbarVisible = ref(false)
const snackbarText = ref('')

const guideRouteComponent = computed(() => selectedNode.value?.components?.[GUIDE_ROUTE_COMPONENT_TYPE] as
  | SceneNodeComponentState<GuideRouteComponentProps>
  | undefined)
const rawProps = computed(() => guideRouteComponent.value?.props as Partial<GuideRouteComponentProps> | undefined)
const guideRouteProps = computed(() => rawProps.value
  ? clampGuideRouteComponentProps(rawProps.value)
  : null)
const isSupportedProps = computed(() => Boolean(
  rawProps.value
  && rawProps.value.travelMode
  && rawProps.value.geometry
  && rawProps.value.speedProfile,
))
const componentEnabled = computed(() => guideRouteComponent.value?.enabled !== false)

const travelModeOptions = [
  { title: '仅车辆', value: 'vehicle' },
  { title: '仅角色', value: 'character' },
  { title: '车辆和角色', value: 'both' },
] as const

const selectedStop = computed(() => {
  const selection = selectedGuideRouteStop.value
  if (!selection || selection.nodeId !== selectedNode.value?.id) {
    return null
  }
  return guideRouteProps.value?.stops.find((stop) => stop.id === selection.stopId) ?? null
})

const landscapeNodeOptions = computed(() => sceneStore.nodes
  .filter((node) => node.components?.[PROCEDURAL_LANDSCAPE_COMPONENT_TYPE])
  .map((node) => ({ title: node.name?.trim() || node.id, value: node.id })))

const geometryTitle = computed(() => guideRouteProps.value?.geometry.kind === 'road'
  ? '程序化公路'
  : '手绘路径')

const geometryProvider = computed(() => {
  const geometry = guideRouteProps.value?.geometry
  if (!geometry) {
    return '无'
  }
  const providerId = geometry.kind === 'road'
    ? geometry.providerNodeId
    : geometry.surfaceProviderNodeId
  return providerId
    ? landscapeNodeOptions.value.find((option) => option.value === providerId)?.title ?? providerId
    : '无'
})

function updateProps(patch: Partial<GuideRouteComponentProps>): void {
  const component = guideRouteComponent.value
  if (!component?.id || !componentEnabled.value || !guideRouteProps.value) {
    return
  }
  const nextProps = clampGuideRouteComponentProps({
    ...guideRouteProps.value,
    ...patch,
  })
  sceneStore.updateNodeComponentProps(
    selectedNode.value!.id,
    component.id,
    nextProps as unknown as Partial<Record<string, unknown>>,
  )
}

function updateSpeed(field: 'cruiseSpeedMps' | 'lateralAccelLimitMps2', value: unknown): void {
  const props = guideRouteProps.value
  if (!props) {
    return
  }
  updateProps({
    speedProfile: {
      ...props.speedProfile,
      [field]: Number(value),
    },
  })
}

function selectStop(stopId: string): void {
  const nodeId = selectedNode.value?.id
  if (nodeId) {
    sceneStore.setSelectedGuideRouteStop(nodeId, stopId)
  }
}

function setStopCardElement(stopId: string, element: Element | null): void {
  if (element instanceof HTMLElement) {
    stopCardElements.set(stopId, element)
  } else {
    stopCardElements.delete(stopId)
  }
}

function requestDeleteStop(stopId: string): void {
  if (!guideRouteProps.value?.stops.some((stop) => stop.id === stopId)) {
    return
  }
  pendingDeleteStopId.value = stopId
  deleteStopDialogVisible.value = true
}

function confirmDeleteStop(): void {
  const nodeId = selectedNode.value?.id
  const stopId = pendingDeleteStopId.value
  deleteStopDialogVisible.value = false
  pendingDeleteStopId.value = null
  if (!nodeId || !stopId) {
    return
  }
  if (sceneStore.removeGuideRouteStopWithLinks(nodeId, stopId)) {
    snackbarText.value = '停靠点已删除。'
    snackbarVisible.value = true
  }
}

function handleStopKeyboardDelete(event: KeyboardEvent): void {
  if (event.key !== 'Delete' && event.key !== 'Backspace') {
    return
  }
  const target = event.target as HTMLElement | null
  if (
    target
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  ) {
    return
  }
  const stop = selectedStop.value
  if (!stop) {
    return
  }
  event.preventDefault()
  requestDeleteStop(stop.id)
}

watch(
  () => [guideRouteStopSelectionRequestId.value, selectedGuideRouteStop.value?.stopId ?? null] as const,
  async ([, stopId]) => {
    if (!stopId) {
      return
    }
    await nextTick()
    stopCardElements.get(stopId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    })
  },
)

onMounted(() => {
  window.addEventListener('keydown', handleStopKeyboardDelete)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleStopKeyboardDelete)
})
</script>

<template>
  <v-expansion-panel value="guide-route">
    <v-expansion-panel-title>
      <div class="gr-header">
        <span>Guide Route</span>
        <v-spacer />
        <span class="gr-meta">{{ geometryTitle }} · {{ guideRouteProps?.travelMode ?? '无效' }}</span>
      </div>
    </v-expansion-panel-title>
    <v-expansion-panel-text>
      <v-alert
        v-if="!isSupportedProps"
        type="warning"
        variant="tonal"
        density="compact"
        class="mb-3"
      >
        旧版 Route Legs 数据不再支持，请删除该 Guide Route 后重新创建。
      </v-alert>
      <template v-else-if="guideRouteProps">
        <div class="gr-toolbar">
          <v-switch
            label="Loop"
            density="compact"
            hide-details
            :model-value="guideRouteProps.loop"
            :disabled="!componentEnabled"
            @update:model-value="(value) => updateProps({ loop: value === true })"
          />
        </div>

        <div class="gr-section-title">通行类型</div>
        <v-select
          label="允许进入的主控类型"
          density="compact"
          variant="outlined"
          hide-details
          :model-value="guideRouteProps.travelMode"
          :items="travelModeOptions"
          :disabled="!componentEnabled"
          @update:model-value="(value) => updateProps({ travelMode: value as GuideRouteComponentProps['travelMode'] })"
        />
        <div class="gr-tool-hint">
          “车辆和角色”保持当前主控；其他类型会在进入本路线前切换主控。
        </div>

        <div class="gr-section-title">速度</div>
        <div class="gr-grid gr-grid--two">
          <v-text-field
            label="巡航速度 (m/s)"
            type="number"
            min="0"
            max="50"
            step="0.1"
            density="compact"
            variant="outlined"
            hide-details
            :model-value="guideRouteProps.speedProfile.cruiseSpeedMps"
            :disabled="!componentEnabled"
            @update:model-value="(value) => updateSpeed('cruiseSpeedMps', value)"
          />
          <v-text-field
            label="横向加速度 (m/s²)"
            type="number"
            min="0.1"
            max="20"
            step="0.1"
            density="compact"
            variant="outlined"
            hide-details
            :model-value="guideRouteProps.speedProfile.lateralAccelLimitMps2"
            :disabled="!componentEnabled"
            @update:model-value="(value) => updateSpeed('lateralAccelLimitMps2', value)"
          />
        </div>

        <div class="gr-section-title">Geometry</div>
        <div class="gr-source-note">
          {{ geometryTitle }} · 表面提供者：{{ geometryProvider }}
        </div>
        <div class="gr-tool-hint">
          几何类型创建后不可切换；需要混合公路与路径时，请新建另一个 Guide Route，并用 Stop 与连线连接。
        </div>
        <div v-if="guideRouteProps.geometry.kind === 'road'" class="gr-source-note">
          路线区间 {{ guideRouteProps.geometry.startT.toFixed(2) }} → {{ guideRouteProps.geometry.endT.toFixed(2) }}
          · 车道偏移 {{ guideRouteProps.geometry.laneOffsetM.toFixed(2) }} m
          · 采样间距 {{ guideRouteProps.geometry.sampleSpacingM.toFixed(2) }} m
        </div>
        <div v-else class="gr-source-note">
          {{ guideRouteProps.geometry.anchors.length }} 个路径锚点
        </div>

        <div class="gr-section-title">Stops</div>
        <div v-if="!guideRouteProps.stops.length" class="gr-empty">
          Stop 表示自动导览的目的地与连线的交接位置。
        </div>
        <div v-else class="gr-compact-list" role="list">
          <div
            v-for="(stop, stopIndex) in guideRouteProps.stops"
            :key="stop.id"
            :ref="(element) => setStopCardElement(stop.id, element as Element | null)"
            class="gr-card gr-compact-item gr-stop-card"
            :class="{ 'is-selected': selectedStop?.id === stop.id }"
            :data-stop-id="stop.id"
            role="button"
            tabindex="0"
            @click="selectStop(stop.id)"
            @keydown.enter.prevent="selectStop(stop.id)"
          >
            <v-icon size="18" color="amber-darken-2">mdi-map-marker</v-icon>
            <span class="gr-compact-name">P{{ stopIndex + 1 }}</span>
            <v-spacer />
            <v-btn
              icon
              size="x-small"
              variant="text"
              title="从场景删除该停靠点"
              @click.stop="requestDeleteStop(stop.id)"
            >
              <v-icon size="18">mdi-delete-outline</v-icon>
            </v-btn>
          </div>
        </div>
      </template>

      <v-dialog v-model="deleteStopDialogVisible" max-width="440">
        <v-card title="删除停靠点">
          <v-card-text>
            确定删除停靠点“{{ pendingDeleteStopId }}”吗？相关连线会被移除，分支路线会保留并解除来源关联。
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="deleteStopDialogVisible = false">取消</v-btn>
            <v-btn color="error" variant="flat" @click="confirmDeleteStop">删除停靠点</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
      <v-snackbar v-model="snackbarVisible" :timeout="2600" location="bottom">
        {{ snackbarText }}
      </v-snackbar>
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<style scoped>
.gr-header,
.gr-toolbar {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.gr-header {
  width: 100%;
}

.gr-meta,
.gr-empty,
.gr-source-note {
  font-size: 0.76rem;
  opacity: 0.78;
}

.gr-toolbar {
  justify-content: space-between;
  margin-bottom: 0.8rem;
}

.gr-source-note {
  margin: 0.35rem 0 0.55rem;
  color: rgba(121, 224, 255, 0.9);
}

.gr-tool-hint {
  margin: 0.45rem 0 0.7rem;
  color: rgba(255, 255, 255, 0.66);
  font-size: 0.72rem;
  line-height: 1.45;
}

.gr-section-title {
  margin: 0.8rem 0 0.45rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  opacity: 0.78;
}

.gr-card {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  margin-bottom: 0.65rem;
  padding: 0.7rem;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.025);
}

.gr-grid {
  display: grid;
  gap: 0.5rem;
}

.gr-grid--two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.gr-compact-list {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.gr-card.gr-compact-item {
  flex-direction: row;
  align-items: center;
  gap: 0.4rem;
  min-height: 1.9rem;
  margin-bottom: 0;
  padding: 0.1rem 0.2rem 0.1rem 0.55rem;
  cursor: pointer;
  border-radius: 0.4rem;
}

.gr-card.gr-compact-item:hover {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.05);
}

.gr-card.gr-compact-item.is-selected {
  border-color: rgba(88, 200, 255, 0.75);
  background: rgba(44, 142, 194, 0.24);
}

.gr-compact-name {
  flex: 1 1 auto;
  min-width: 0;
  color: rgba(238, 243, 248, 0.92);
  font-size: 0.82rem;
  font-weight: 500;
}

@media (max-width: 720px) {
  .gr-grid--two {
    grid-template-columns: 1fr;
  }
}
</style>
