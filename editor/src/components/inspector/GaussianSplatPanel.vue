<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { SceneNodeComponentState } from '@schema/core'
import {
  GAUSSIAN_SPLAT_COMPONENT_TYPE,
  clampGaussianSplatComponentProps,
  type GaussianSplatComponentProps,
  type GaussianSplatRuntimeOverrides,
} from '@schema/components'
import { useSceneStore } from '@/stores/sceneStore'

const sceneStore = useSceneStore()
const { selectedNode, selectedNodeId } = storeToRefs(sceneStore)
const component = computed(
  () => selectedNode.value?.components?.[GAUSSIAN_SPLAT_COMPONENT_TYPE] as
    | SceneNodeComponentState<GaussianSplatComponentProps>
    | undefined,
)
const props = computed(() => clampGaussianSplatComponentProps(component.value?.props))
const enabled = computed(() => component.value?.enabled !== false)
const state = reactive({
  appearance: false,
  clip: false,
  performance: false,
  opacity: 1,
  brightness: 1,
  tint: [1, 1, 1],
  clipEnabled: false,
  clipMin: [-1, -1, -1],
  clipMax: [1, 1, 1],
  quality: 'auto',
  lod: '',
  maxGaussians: '',
})

watch(
  () => props.value,
  (next) => {
    const o = next.overrides
    state.appearance = Boolean(o.appearance)
    state.clip = Boolean(o.clip)
    state.performance = Boolean(o.performance)
    state.opacity = o.appearance?.opacity ?? 1
    state.brightness = o.appearance?.brightness ?? 1
    state.tint = [...(o.appearance?.tint ?? [1, 1, 1])]
    state.clipEnabled = o.clip?.enabled ?? false
    state.clipMin = [...(o.clip?.min ?? [-1, -1, -1])]
    state.clipMax = [...(o.clip?.max ?? [1, 1, 1])]
    state.quality = o.performance?.quality ?? 'auto'
    state.lod = o.performance?.lod === null || o.performance?.lod === undefined
      ? ''
      : String(o.performance.lod)
    state.maxGaussians = o.performance?.maxGaussians === null
      || o.performance?.maxGaussians === undefined
      ? ''
      : String(o.performance.maxGaussians)
  },
  { immediate: true, deep: true },
)

function commit(next: GaussianSplatRuntimeOverrides) {
  const nodeId = selectedNodeId.value
  const current = component.value
  if (!nodeId || !current) return
  sceneStore.updateNodeComponentProps(nodeId, current.id, {
    ...props.value,
    overrides: next,
  })
}

function setAppearance(enabledValue: boolean) {
  const overrides = structuredClone(props.value.overrides)
  if (!enabledValue) delete overrides.appearance
  else overrides.appearance = { opacity: state.opacity, brightness: state.brightness, tint: [...state.tint] as [number, number, number] }
  commit(overrides)
}

function updateAppearance() {
  if (!state.appearance) return
  const overrides = structuredClone(props.value.overrides)
  overrides.appearance = {
    opacity: Number(state.opacity),
    brightness: Number(state.brightness),
    tint: state.tint.map(Number) as [number, number, number],
  }
  commit(overrides)
}

function setClip(enabledValue: boolean) {
  const overrides = structuredClone(props.value.overrides)
  if (!enabledValue) delete overrides.clip
  else overrides.clip = {
    enabled: state.clipEnabled,
    min: [...state.clipMin] as [number, number, number],
    max: [...state.clipMax] as [number, number, number],
  }
  commit(overrides)
}

function updateClip() {
  if (!state.clip) return
  const overrides = structuredClone(props.value.overrides)
  overrides.clip = {
    enabled: state.clipEnabled,
    min: state.clipMin.map(Number) as [number, number, number],
    max: state.clipMax.map(Number) as [number, number, number],
  }
  commit(overrides)
}

function setPerformance(enabledValue: boolean) {
  const overrides = structuredClone(props.value.overrides)
  if (!enabledValue) delete overrides.performance
  else overrides.performance = {
    quality: state.quality as NonNullable<GaussianSplatRuntimeOverrides['performance']>['quality'],
    lod: state.lod === '' ? null : Number(state.lod),
    maxGaussians: state.maxGaussians === '' ? null : Number(state.maxGaussians),
  }
  commit(overrides)
}

function updatePerformance() {
  if (!state.performance) return
  const overrides = structuredClone(props.value.overrides)
  overrides.performance = {
    quality: state.quality as NonNullable<GaussianSplatRuntimeOverrides['performance']>['quality'],
    lod: state.lod === '' ? null : Number(state.lod),
    maxGaussians: state.maxGaussians === '' ? null : Number(state.maxGaussians),
  }
  commit(overrides)
}

function toggleComponent() {
  if (selectedNodeId.value && component.value) {
    sceneStore.toggleNodeComponentEnabled(selectedNodeId.value, component.value.id)
  }
}

function removeComponent() {
  if (selectedNodeId.value && component.value) {
    sceneStore.removeNodeComponent(selectedNodeId.value, component.value.id)
  }
}
</script>

<template>
  <v-expansion-panel :value="GAUSSIAN_SPLAT_COMPONENT_TYPE">
    <v-expansion-panel-title>
      <div class="gaussian-splat-panel__header">
        <v-icon size="18">mdi-cube-scan</v-icon>
        <span class="gaussian-splat-panel__title">高斯泼溅</span>
        <v-spacer />
        <v-menu v-if="component" location="bottom end">
          <template #activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" icon variant="text" size="small" @click.stop>
              <v-icon size="18">mdi-dots-vertical</v-icon>
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item @click.stop="toggleComponent">
              <v-list-item-title>{{ enabled ? '停用' : '启用' }}</v-list-item-title>
            </v-list-item>
            <v-list-item @click.stop="removeComponent">
              <v-list-item-title>移除组件</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </div>
    </v-expansion-panel-title>
    <v-expansion-panel-text>
      <div class="splat-section">
        <div class="splat-section__label">配置资产</div>
        <v-text-field
          :model-value="props.configAssetId"
          label="配置资产 ID"
          density="compact"
          hide-details
          readonly
          persistent-placeholder
        />
        <div class="splat-help">由资产面板拖放指定。摆放、旋转和实例缩放统一使用节点 Transform。</div>
      </div>

      <v-divider class="my-3" />
      <v-switch
        label="覆盖外观（关闭则继承配置）"
        color="primary"
        density="compact"
        hide-details
        :model-value="state.appearance"
        @update:model-value="setAppearance(Boolean($event))"
      />
      <template v-if="state.appearance">
        <div class="splat-grid">
          <v-text-field v-model.number="state.opacity" type="number" label="不透明度" density="compact" hide-details @change="updateAppearance" />
          <v-text-field v-model.number="state.brightness" type="number" label="亮度" density="compact" hide-details @change="updateAppearance" />
          <v-text-field v-model.number="state.tint[0]" type="number" label="R" density="compact" hide-details @change="updateAppearance" />
          <v-text-field v-model.number="state.tint[1]" type="number" label="G" density="compact" hide-details @change="updateAppearance" />
          <v-text-field v-model.number="state.tint[2]" type="number" label="B" density="compact" hide-details @change="updateAppearance" />
        </div>
      </template>

      <v-switch
        label="覆盖局部裁剪（节点局部 AABB）"
        color="primary"
        density="compact"
        hide-details
        :model-value="state.clip"
        @update:model-value="setClip(Boolean($event))"
      />
      <template v-if="state.clip">
        <v-switch v-model="state.clipEnabled" label="启用裁剪" density="compact" hide-details @update:model-value="updateClip" />
        <div class="splat-grid">
          <v-text-field v-for="axis in 3" :key="`min-${axis}`" v-model.number="state.clipMin[axis - 1]" type="number" :label="`Min ${'XYZ'[axis - 1]}`" density="compact" hide-details @change="updateClip" />
          <v-text-field v-for="axis in 3" :key="`max-${axis}`" v-model.number="state.clipMax[axis - 1]" type="number" :label="`Max ${'XYZ'[axis - 1]}`" density="compact" hide-details @change="updateClip" />
        </div>
      </template>

      <v-switch
        label="覆盖画质与点数预算"
        color="primary"
        density="compact"
        hide-details
        :model-value="state.performance"
        @update:model-value="setPerformance(Boolean($event))"
      />
      <template v-if="state.performance">
        <v-select
          v-model="state.quality"
          label="质量档"
          density="compact"
          hide-details
          :items="[
            { title: '自动（设备策略）', value: 'auto' },
            { title: '低', value: 'low' },
            { title: '中', value: 'medium' },
            { title: '高', value: 'high' },
            { title: '超高', value: 'ultra' },
          ]"
          @update:model-value="updatePerformance"
        />
        <div class="splat-grid" style="margin-top: 8px">
          <v-text-field v-model="state.lod" type="number" label="固定 LOD（空为自动）" density="compact" hide-details @change="updatePerformance" />
          <v-text-field v-model="state.maxGaussians" type="number" label="最大高斯数（空为不限）" density="compact" hide-details @change="updatePerformance" />
        </div>
      </template>
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<style scoped>
.gaussian-splat-panel__header {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: 100%;
}
.gaussian-splat-panel__title {
  font-weight: 600;
  letter-spacing: 0.02em;
}
.splat-section {
  display: grid;
  gap: 0.55rem;
  margin-bottom: 0.75rem;
}
.splat-section__label {
  font-size: 0.82rem;
  color: rgba(233, 236, 241, 0.72);
}
.splat-help {
  font-size: 0.75rem;
  line-height: 1.45;
  color: rgba(233, 236, 241, 0.58);
}
.splat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.45rem;
  margin: 0.4rem 0 0.75rem;
}
</style>
