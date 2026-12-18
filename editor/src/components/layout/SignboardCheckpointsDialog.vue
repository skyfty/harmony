<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useSceneStore } from '@/stores/sceneStore'
import { collectSignboardCheckpoints } from '@/utils/signboardCheckpoints'
import SignboardPropertiesEditor from '@/components/inspector/SignboardPropertiesEditor.vue'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'locate', nodeId: string): void
}>()

const sceneStore = useSceneStore()
const expandedNodeIds = ref(new Set<string>())

const dialogModel = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const checkpoints = computed(() => collectSignboardCheckpoints(sceneStore.nodes))

function toggleExpanded(nodeId: string) {
  const next = new Set(expandedNodeIds.value)
  if (next.has(nodeId)) {
    next.delete(nodeId)
  } else {
    next.add(nodeId)
  }
  expandedNodeIds.value = next
}

function isExpanded(nodeId: string): boolean {
  return expandedNodeIds.value.has(nodeId)
}

function handleLocate(nodeId: string) {
  const checkpoint = checkpoints.value.find((entry) => entry.nodeId === nodeId)
  if (!checkpoint) {
    return
  }
  dialogModel.value = false
  emit('locate', checkpoint.nodeId)
}

watch(
  checkpoints,
  (entries) => {
    const availableIds = new Set(entries.map((entry) => entry.nodeId))
    const next = new Set([...expandedNodeIds.value].filter((nodeId) => availableIds.has(nodeId)))
    if (next.size !== expandedNodeIds.value.size) {
      expandedNodeIds.value = next
    }
  },
)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) {
      expandedNodeIds.value = new Set()
    }
  },
)

watch(
  () => sceneStore.currentSceneId,
  (currentSceneId, previousSceneId) => {
    if (props.modelValue && currentSceneId !== previousSceneId) {
      dialogModel.value = false
    }
  },
)
</script>

<template>
  <v-dialog
    v-model="dialogModel"
    max-width="1100"
    scrollable
    content-class="signboard-checkpoints-dialog"
  >
    <v-card class="signboard-checkpoints-card">
      <v-toolbar density="compact" class="signboard-checkpoints-toolbar" height="52px">
        <v-icon icon="mdi-sign-direction" size="22" class="mr-2" />
        <v-toolbar-title class="signboard-checkpoints-title">打卡点</v-toolbar-title>
        <v-chip size="small" variant="tonal" class="mr-2">
          {{ checkpoints.length }} 个 Signboard 节点
        </v-chip>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          aria-label="关闭打卡点列表"
          @click="dialogModel = false"
        />
      </v-toolbar>
      <v-divider />

      <v-card-text class="signboard-checkpoints-content">
        <div class="signboard-checkpoints-hint">
          参数修改会立即应用到场景并自动保存，可使用编辑器的撤销恢复。
        </div>

        <div v-if="!checkpoints.length" class="signboard-checkpoints-empty">
          <v-icon icon="mdi-sign-direction-outline" size="42" />
          <div class="signboard-checkpoints-empty-title">当前场景没有打卡点</div>
          <div class="signboard-checkpoints-empty-copy">
            给节点添加 Signboard 组件后，它会显示在这里。
          </div>
        </div>

        <div v-else class="signboard-checkpoints-list">
          <article
            v-for="(checkpoint, index) in checkpoints"
            :key="checkpoint.nodeId"
            class="signboard-checkpoint"
            :class="{ 'is-expanded': isExpanded(checkpoint.nodeId) }"
          >
            <div class="signboard-checkpoint-summary">
              <v-btn
                :icon="isExpanded(checkpoint.nodeId) ? 'mdi-chevron-down' : 'mdi-chevron-right'"
                variant="text"
                size="small"
                :aria-label="isExpanded(checkpoint.nodeId) ? '收起参数' : '展开参数'"
                :aria-expanded="isExpanded(checkpoint.nodeId)"
                :aria-controls="`signboard-checkpoint-editor-${index}`"
                @click="toggleExpanded(checkpoint.nodeId)"
              />
              <div class="signboard-checkpoint-identity">
                <div class="signboard-checkpoint-name-row">
                  <span class="signboard-checkpoint-name">{{ checkpoint.nodeName }}</span>
                  <v-chip
                    size="x-small"
                    :color="checkpoint.enabled ? 'success' : 'default'"
                    variant="tonal"
                  >
                    {{ checkpoint.enabled ? '已启用' : '已停用' }}
                  </v-chip>
                </div>
                <div class="signboard-checkpoint-display">
                  展示名称：{{ checkpoint.displayName }}
                </div>
                <div class="signboard-checkpoint-path" :title="checkpoint.path">
                  位置：{{ checkpoint.path }}
                </div>
              </div>
              <v-btn
                variant="tonal"
                size="small"
                prepend-icon="mdi-crosshairs-gps"
                @click="handleLocate(checkpoint.nodeId)"
              >
                定位
              </v-btn>
            </div>

            <v-expand-transition>
              <div
                v-if="isExpanded(checkpoint.nodeId)"
                :id="`signboard-checkpoint-editor-${index}`"
                class="signboard-checkpoint-editor"
              >
                <SignboardPropertiesEditor
                  :node-id="checkpoint.nodeId"
                  :component-id="checkpoint.componentId"
                />
              </div>
            </v-expand-transition>
          </article>
        </div>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.signboard-checkpoints-card {
  max-height: min(86vh, 900px);
  color: #e7eefb;
  border: 1px solid rgba(194, 219, 255, 0.12);
  background:
    radial-gradient(circle at top left, rgba(90, 147, 229, 0.16), transparent 30%),
    linear-gradient(180deg, rgba(24, 31, 43, 0.98), rgba(12, 17, 25, 0.98));
  box-shadow: 0 32px 96px rgba(0, 0, 0, 0.48);
}

.signboard-checkpoints-toolbar {
  background: transparent;
  color: #e9ecf1;
}

.signboard-checkpoints-title {
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.signboard-checkpoints-content {
  padding: 16px 20px 20px;
}

.signboard-checkpoints-hint {
  margin-bottom: 12px;
  color: rgba(214, 228, 249, 0.68);
  font-size: 0.78rem;
}

.signboard-checkpoints-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.signboard-checkpoint {
  overflow: hidden;
  border: 1px solid rgba(194, 219, 255, 0.12);
  border-radius: 10px;
  background: rgba(7, 12, 20, 0.34);
  transition: border-color 160ms ease, background-color 160ms ease;
}

.signboard-checkpoint.is-expanded {
  border-color: rgba(114, 167, 238, 0.34);
  background: rgba(12, 20, 32, 0.62);
}

.signboard-checkpoint-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 82px;
  padding: 10px 14px 10px 8px;
}

.signboard-checkpoint-identity {
  min-width: 0;
  flex: 1;
}

.signboard-checkpoint-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.signboard-checkpoint-name {
  overflow: hidden;
  color: #f2f6fd;
  font-size: 0.92rem;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.signboard-checkpoint-display,
.signboard-checkpoint-path {
  overflow: hidden;
  margin-top: 3px;
  color: rgba(214, 228, 249, 0.66);
  font-size: 0.76rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.signboard-checkpoint-path {
  color: rgba(214, 228, 249, 0.46);
}

.signboard-checkpoint-editor {
  padding: 6px 18px 16px 46px;
  border-top: 1px solid rgba(194, 219, 255, 0.09);
}

.signboard-checkpoints-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 260px;
  color: rgba(214, 228, 249, 0.54);
  text-align: center;
}

.signboard-checkpoints-empty-title {
  margin-top: 10px;
  color: rgba(233, 238, 247, 0.86);
  font-size: 0.95rem;
  font-weight: 600;
}

.signboard-checkpoints-empty-copy {
  margin-top: 5px;
  font-size: 0.78rem;
}
</style>
