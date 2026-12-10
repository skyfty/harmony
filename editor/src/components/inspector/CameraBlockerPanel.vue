<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import type { SceneNodeComponentState } from '@schema/core'
import {
  CAMERA_BLOCKER_COMPONENT_TYPE,
  type CameraBlockerComponentProps,
} from '@schema/components'
import { useSceneStore } from '@/stores/sceneStore'

const sceneStore = useSceneStore()
const { selectedNode, selectedNodeId } = storeToRefs(sceneStore)

const component = computed(
  () =>
    selectedNode.value?.components?.[CAMERA_BLOCKER_COMPONENT_TYPE] as
      | SceneNodeComponentState<CameraBlockerComponentProps>
      | undefined,
)

const componentEnabled = computed(() => component.value?.enabled !== false)

function handleToggleComponent() {
  const nodeId = selectedNodeId.value
  const current = component.value
  if (!nodeId || !current) {
    return
  }
  sceneStore.toggleNodeComponentEnabled(nodeId, current.id)
}

function handleRemoveComponent() {
  const nodeId = selectedNodeId.value
  const current = component.value
  if (!nodeId || !current) {
    return
  }
  sceneStore.removeNodeComponent(nodeId, current.id)
}
</script>

<template>
  <v-expansion-panel :value="CAMERA_BLOCKER_COMPONENT_TYPE">
    <v-expansion-panel-title>
      <div class="camera-blocker-panel__header">
        <span class="camera-blocker-panel__title">Camera Blocker</span>
        <v-spacer />
        <v-menu
          v-if="component"
          location="bottom end"
          origin="auto"
          transition="fade-transition"
        >
          <template #activator="{ props: menuProps }">
            <v-btn
              v-bind="menuProps"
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
              <v-list-item-title>{{ componentEnabled ? 'Disable' : 'Enable' }}</v-list-item-title>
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
      <p class="camera-blocker-panel__hint">
        Only nodes with this enabled component obstruct character follow cameras and Camera Shot collision checks.
      </p>
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<style scoped>
.camera-blocker-panel__header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
}

.camera-blocker-panel__title {
  font-weight: 600;
  letter-spacing: 0.02em;
}

.component-menu-btn {
  color: rgba(233, 236, 241, 0.82);
}

.component-menu-divider {
  margin-inline: 0.6rem;
}

.camera-blocker-panel__hint {
  margin: 0;
  opacity: 0.82;
  font-size: 0.9rem;
  line-height: 1.3rem;
}
</style>
