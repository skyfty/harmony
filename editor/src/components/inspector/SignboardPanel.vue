<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { SceneNodeComponentState } from '@schema/core'
import { useSceneStore } from '@/stores/sceneStore'
import AssetPickerDialog from '@/components/common/AssetPickerDialog.vue'
import { SIGNBOARD_COMPONENT_TYPE, type SignboardComponentProps } from '@schema/components'
import {
  SIGNBOARD_NEAR_HIDE_DISTANCE,
  SIGNBOARD_NEAR_HIDE_DISTANCE_MAX,
  resolveSignboardNearHideDistance,
  type SignboardDisplayOptions,
} from '@schema/overlay'

const sceneStore = useSceneStore()
const { selectedNode, selectedNodeId } = storeToRefs(sceneStore)

const signboardComponent = computed(
  () => selectedNode.value?.components?.[SIGNBOARD_COMPONENT_TYPE] as
    | SceneNodeComponentState<SignboardComponentProps>
    | undefined,
)

const localLabel = ref('')
const localNearHideDistance = ref(String(SIGNBOARD_NEAR_HIDE_DISTANCE))
const imageDialogVisible = ref(false)

function formatNearHideDistance(value: number): string {
  return String(Number(value.toFixed(2)))
}

watch(
  () => signboardComponent.value?.props,
  (props) => {
    localLabel.value = props?.label ?? ''
    localNearHideDistance.value = formatNearHideDistance(
      resolveSignboardNearHideDistance(props?.nearHideDistance),
    )
  },
  { immediate: true, deep: true },
)

function handleToggleComponent() {
  const component = signboardComponent.value
  const nodeId = selectedNodeId.value
  if (!component || !nodeId) {
    return
  }
  sceneStore.toggleNodeComponentEnabled(nodeId, component.id)
}

function handleRemoveComponent() {
  const component = signboardComponent.value
  const nodeId = selectedNodeId.value
  if (!component || !nodeId) {
    return
  }
  sceneStore.removeNodeComponent(nodeId, component.id)
}

function handleLabelInput(value: string) {
  localLabel.value = value
}

function handleLabelSubmit() {
  const component = signboardComponent.value
  const nodeId = selectedNodeId.value
  if (!component || !nodeId) {
    return
  }
  sceneStore.updateNodeComponentProps(nodeId, component.id, { label: localLabel.value })
}

function handleDisplayToggle(key: keyof SignboardDisplayOptions, value: unknown) {
  const component = signboardComponent.value
  const nodeId = selectedNodeId.value
  if (!component || !nodeId) {
    return
  }
  sceneStore.updateNodeComponentProps(
    nodeId,
    component.id,
    { [key]: value === true },
    { autoSaveMode: 'interactive' },
  )
}

function handleNearHideInput(value: string) {
  localNearHideDistance.value = value
}

function handleNearHideSubmit() {
  const component = signboardComponent.value
  const nodeId = selectedNodeId.value
  if (!component || !nodeId) {
    return
  }
  const normalized = resolveSignboardNearHideDistance(localNearHideDistance.value)
  localNearHideDistance.value = formatNearHideDistance(normalized)
  if (component.props.nearHideDistance === normalized) {
    return
  }
  sceneStore.updateNodeComponentProps(
    nodeId,
    component.id,
    { nearHideDistance: normalized },
    { autoSaveMode: 'interactive' },
  )
}

function handleScenicImagePick(asset: { id: string; type?: string } | null) {
  const component = signboardComponent.value
  const nodeId = selectedNodeId.value
  if (!component || !nodeId) {
    return
  }
  imageDialogVisible.value = false
  const assetId = asset && (asset.type === 'image' || asset.type === 'texture') ? asset.id : null
  sceneStore.updateNodeComponentProps(
    nodeId,
    component.id,
    { scenicImageAssetId: assetId },
    { autoSaveMode: 'interactive' },
  )
}
</script>

<template>
  <v-expansion-panel value="signboard">
    <v-expansion-panel-title>
      <div class="signboard-panel-header">
        <span class="signboard-panel-title">Signboard</span>
        <v-spacer />
        <v-menu
          v-if="signboardComponent"
          location="bottom end"
          origin="auto"
          transition="fade-transition"
        >
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              icon
              variant="text"
              size="small"
              class="component-menu-btn"
              @click.stop
            >
              <v-icon size="18">mdi-dots-vertical</v-icon>
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item @click.stop="handleToggleComponent()">
              <v-list-item-title>{{ signboardComponent.enabled ? 'Disable' : 'Enable' }}</v-list-item-title>
            </v-list-item>
            <v-divider class="component-menu-divider" inset />
            <v-list-item @click.stop="handleRemoveComponent()">
              <v-list-item-title>Remove</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </div>
    </v-expansion-panel-title>
    <v-expansion-panel-text>
      <div class="signboard-settings">
        <v-text-field
          :model-value="localLabel"
          label="Display Name"
          hint="Leave empty to use the node name"
          persistent-hint
          density="comfortable"
          variant="underlined"
          :disabled="!signboardComponent?.enabled"
          @update:modelValue="handleLabelInput"
          @blur="handleLabelSubmit"
          @keydown.enter.prevent="handleLabelSubmit"
        />
        <div class="signboard-image-field">
          <div class="signboard-image-copy">
            <div class="signboard-image-title">景点介绍图片</div>
            <div class="signboard-image-value">
              {{ signboardComponent?.props.scenicImageAssetId || '未选择图片资产' }}
            </div>
          </div>
          <v-btn
            size="small"
            variant="tonal"
            prepend-icon="mdi-image-outline"
            :disabled="!signboardComponent?.enabled"
            @click="imageDialogVisible = true"
          >
            选择图片
          </v-btn>
          <v-btn
            v-if="signboardComponent?.props.scenicImageAssetId"
            icon
            size="small"
            variant="text"
            title="清除景点介绍图片"
            :disabled="!signboardComponent?.enabled"
            @click="handleScenicImagePick(null)"
          >
            <v-icon size="18">mdi-close</v-icon>
          </v-btn>
        </div>
        <div class="signboard-display-section">
          <div class="signboard-display-title">Display</div>
          <v-text-field
            :model-value="localNearHideDistance"
            label="Near Hide Distance (m)"
            hint="0 = never hide; fades over the 6 m before this distance"
            :min="0"
            :max="SIGNBOARD_NEAR_HIDE_DISTANCE_MAX"
            step="0.5"
            type="number"
            persistent-hint
            density="compact"
            variant="underlined"
            :disabled="!signboardComponent?.enabled"
            @update:modelValue="handleNearHideInput"
            @blur="handleNearHideSubmit"
            @keydown.enter.prevent="handleNearHideSubmit"
          />
          <v-switch
            :model-value="signboardComponent?.props.showLabel !== false"
            label="Show Name"
            color="primary"
            density="compact"
            hide-details
            :disabled="!signboardComponent?.enabled"
            @update:model-value="handleDisplayToggle('showLabel', $event)"
          />
          <v-switch
            :model-value="signboardComponent?.props.showDistance !== false"
            label="Show Distance"
            color="primary"
            density="compact"
            hide-details
            :disabled="!signboardComponent?.enabled"
            @update:model-value="handleDisplayToggle('showDistance', $event)"
          />
          <v-switch
            :model-value="signboardComponent?.props.showPunchBadge !== false"
            label="Show Completion Badge"
            color="primary"
            density="compact"
            hide-details
            :disabled="!signboardComponent?.enabled"
            @update:model-value="handleDisplayToggle('showPunchBadge', $event)"
          />
          <v-switch
            :model-value="signboardComponent?.props.showDirectionGuidance !== false"
            label="Show Direction Guidance"
            color="primary"
            density="compact"
            hide-details
            :disabled="!signboardComponent?.enabled"
            @update:model-value="handleDisplayToggle('showDirectionGuidance', $event)"
          />
          <v-switch
            :model-value="signboardComponent?.props.hideWhenNotVisible !== false"
            label="Hide When Not Visible"
            messages="Hides all signboard content when the node leaves the view or is occluded."
            persistent-hint
            color="primary"
            density="compact"
            :disabled="!signboardComponent?.enabled"
            @update:model-value="handleDisplayToggle('hideWhenNotVisible', $event)"
          />
        </div>
      </div>
      <AssetPickerDialog
        v-model="imageDialogVisible"
        :asset-id="signboardComponent?.props.scenicImageAssetId ?? ''"
        asset-type="image,texture"
        title="选择景点介绍图片"
        @update:asset="handleScenicImagePick"
        @cancel="imageDialogVisible = false"
      />
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<style scoped>
.signboard-panel-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
}

.signboard-panel-title {
  font-weight: 600;
  letter-spacing: 0.02em;
}

.component-menu-btn {
  color: rgba(233, 236, 241, 0.82);
}

.component-menu-divider {
  margin-inline: 0.6rem;
}

.signboard-settings {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding-inline: 0.4rem;
}

.signboard-display-section {
  display: flex;
  flex-direction: column;
  margin-top: 0.35rem;
}

.signboard-image-field {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.55rem 0;
}

.signboard-image-copy {
  min-width: 0;
  flex: 1;
}

.signboard-image-title {
  font-size: 0.8rem;
  color: rgba(233, 236, 241, 0.9);
}

.signboard-image-value {
  overflow: hidden;
  color: rgba(233, 236, 241, 0.58);
  font-size: 0.7rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.signboard-display-title {
  color: rgba(233, 236, 241, 0.72);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
</style>
