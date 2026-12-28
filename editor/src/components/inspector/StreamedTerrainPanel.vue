<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { SceneNodeComponentState } from '@schema/core'
import {
  STREAMED_TERRAIN_COMPONENT_TYPE,
} from '@schema/components'
import type { StreamedTerrainComponentProps } from '@schema/streamedTerrain/config'
import { getStreamedTerrainController } from '@schema/streamedTerrain/runtime'
import type { TerrainStreamingStats } from '@schema/streamedTerrain/controller'
import { useSceneStore } from '@/stores/sceneStore'

const sceneStore = useSceneStore()
const { selectedNodeId } = storeToRefs(sceneStore)
const component = computed(() => (
  sceneStore.selectedNode?.components?.[STREAMED_TERRAIN_COMPONENT_TYPE] as
    | SceneNodeComponentState<StreamedTerrainComponentProps>
    | undefined
))
const props = computed(() => component.value?.props ?? null)
const controller = computed(() => (
  selectedNodeId.value ? getStreamedTerrainController(selectedNodeId.value) : null
))
const stats = ref<TerrainStreamingStats | null>(null)
const preloading = ref(false)
const progress = ref({ completed: 0, total: 0, phase: '' })
const message = ref<string | null>(null)
let abortController: AbortController | null = null
let unsubscribeStats: (() => void) | null = null

watch(controller, (next) => {
  unsubscribeStats?.()
  unsubscribeStats = next?.onStats((value) => {
    stats.value = { ...value }
  }) ?? null
}, { immediate: true })

async function preload(): Promise<void> {
  const active = controller.value
  const descriptor = active?.descriptor
  if (!active || !descriptor) {
    message.value = '请等待地形配置加载完成'
    return
  }
  abortController = new AbortController()
  preloading.value = true
  message.value = null
  try {
    await active.preload({
      bounds: props.value?.activeRegion?.bounds ?? descriptor.bounds,
      maxDepth: props.value?.maxDepth ?? null,
      maxQuality: props.value?.maxQuality ?? 'high',
      includeRender: props.value?.enableRender !== false,
      includeQueries: props.value?.enableQueries !== false,
      signal: abortController.signal,
      onProgress: (completed, total, phase) => {
        progress.value = { completed, total, phase }
      },
    })
    message.value = '当前范围的版本数据已完整缓存并通过长度校验'
  } catch (error) {
    message.value = error instanceof Error && error.name === 'AbortError'
      ? '预下载已取消'
      : error instanceof Error ? error.message : String(error)
  } finally {
    preloading.value = false
    abortController = null
  }
}

function cancelPreload(): void {
  abortController?.abort()
}

async function clearCache(): Promise<void> {
  await controller.value?.clearPersistentCache()
  message.value = '已清空当前设备的地形持久缓存'
}

onBeforeUnmount(() => {
  abortController?.abort()
  unsubscribeStats?.()
})
</script>

<template>
  <section class="streamed-terrain-download">
    <h4>离线区域下载</h4>
    <p>
      下载当前节点活动范围和最高质量以内的渲染块、查询块及其祖先。
      当前资产发布新版本后，旧版本离线块会自动失效。
    </p>
    <div class="streamed-terrain-download__stats">
      <span>版本：{{ stats?.revision || '加载中' }}</span>
      <span>渲染块：{{ stats?.loadedRenderBlockCount ?? 0 }}</span>
      <span>查询块：{{ stats?.loadedQueryBlockCount ?? 0 }}</span>
      <span>待处理请求：{{ stats?.pendingRequestCount ?? 0 }}</span>
    </div>
    <div v-if="preloading" class="streamed-terrain-download__progress">
      <progress :value="progress.completed" :max="Math.max(1, progress.total)" />
      <span>{{ progress.phase }} {{ progress.completed }}/{{ progress.total }}</span>
    </div>
    <div class="streamed-terrain-download__actions">
      <button type="button" :disabled="!controller || preloading" @click="preload">
        预下载当前范围
      </button>
      <button v-if="preloading" type="button" @click="cancelPreload">取消</button>
      <button type="button" :disabled="!controller || preloading" @click="clearCache">
        清空持久缓存
      </button>
    </div>
    <p v-if="message" class="streamed-terrain-download__message">{{ message }}</p>
    <p v-if="stats?.lastError" class="streamed-terrain-download__error">{{ stats.lastError }}</p>
  </section>
</template>

<style scoped>
.streamed-terrain-download {
  display: grid;
  gap: 8px;
  margin-top: 12px;
  padding: 10px;
  border: 1px solid rgba(127, 127, 127, 0.25);
  border-radius: 6px;
}

.streamed-terrain-download h4,
.streamed-terrain-download p {
  margin: 0;
}

.streamed-terrain-download__stats,
.streamed-terrain-download__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.streamed-terrain-download__progress {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 8px;
}

.streamed-terrain-download__error {
  color: #c62828;
}
</style>
