<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'

import type { SceneNodeComponentState } from '@schema/core'
import {
  CAMERA_ZONE_COMPONENT_TYPE,
  clampCameraZoneComponentProps,
  type CameraZoneComponentProps,
} from '@schema/components'
import { useSceneStore } from '@/stores/sceneStore'

const sceneStore = useSceneStore()
const { selectedNode, selectedNodeId } = storeToRefs(sceneStore)
const component = computed(() => (
  selectedNode.value?.components?.[CAMERA_ZONE_COMPONENT_TYPE] as
    | SceneNodeComponentState<CameraZoneComponentProps>
    | undefined
))
const enabled = computed(() => component.value?.enabled !== false)
const props = computed(() => clampCameraZoneComponentProps(component.value?.props ?? null))

function update(patch: Partial<CameraZoneComponentProps>): void {
  if (component.value && selectedNodeId.value) {
    sceneStore.updateNodeComponentProps(selectedNodeId.value, component.value.id, patch)
  }
}

function toggle(): void {
  if (component.value && selectedNodeId.value) {
    sceneStore.toggleNodeComponentEnabled(selectedNodeId.value, component.value.id)
  }
}

function remove(): void {
  if (component.value && selectedNodeId.value) {
    sceneStore.removeNodeComponent(selectedNodeId.value, component.value.id)
  }
}
</script>

<template>
  <v-expansion-panel :value="CAMERA_ZONE_COMPONENT_TYPE">
    <v-expansion-panel-title>
      <div class="camera-zone-panel__header">
        <span>Camera Zone</span>
        <v-spacer />
        <v-menu v-if="component" location="bottom end">
          <template #activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" icon variant="text" size="small" @click.stop>
              <v-icon size="18">mdi-dots-vertical</v-icon>
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item @click.stop="toggle">
              <v-list-item-title>{{ enabled ? 'Disable' : 'Enable' }}</v-list-item-title>
            </v-list-item>
            <v-list-item @click.stop="remove">
              <v-list-item-title>Remove</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </div>
    </v-expansion-panel-title>
    <v-expansion-panel-text>
      <div class="camera-zone-panel__content">
        <v-switch
          :model-value="props.fastFollowEnabled"
          label="Fast follow"
          color="primary"
          density="compact"
          hide-details
          inset
          :disabled="!enabled"
          @update:model-value="update({ fastFollowEnabled: Boolean($event) })"
        />
        <div class="camera-zone-panel__ratio-row">
          <span>Obstacle pull-in</span>
          <strong>{{ Math.round(props.obstaclePullInRatio * 100) }}%</strong>
        </div>
        <v-slider
          :model-value="props.obstaclePullInRatio"
          min="0.1"
          max="1"
          step="0.01"
          color="primary"
          hide-details
          :disabled="!enabled"
          @update:model-value="update({ obstaclePullInRatio: Number($event) })"
        />
        <v-text-field
          :model-value="props.cameraDistance"
          label="Follow distance (m)"
          type="number"
          density="compact"
          variant="underlined"
          step="0.1"
          hide-details
          :disabled="!enabled"
          @update:model-value="update({ cameraDistance: Number($event) })"
        />
        <v-text-field
          :model-value="props.cameraHeight"
          label="Follow height (m)"
          type="number"
          density="compact"
          variant="underlined"
          step="0.1"
          hide-details
          :disabled="!enabled"
          @update:model-value="update({ cameraHeight: Number($event) })"
        />
      </div>
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<style scoped>
.camera-zone-panel__header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
  font-weight: 600;
}

.camera-zone-panel__content {
  display: grid;
  gap: 0.7rem;
}

.camera-zone-panel__ratio-row {
  display: flex;
  justify-content: space-between;
  font-size: 0.82rem;
}
</style>
