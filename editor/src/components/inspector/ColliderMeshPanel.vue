<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import type { SceneNodeComponentState } from '@schema/core'
import {
  COLLIDER_MESH_COMPONENT_TYPE,
  type ColliderComponentProps,
} from '@schema/components'
import { getRuntimeObject, useSceneStore } from '@/stores/sceneStore'
import ColliderTargetSection from './ColliderTargetSection.vue'

const emit = defineEmits<{
  (event: 'open-scene-collider-editor'): void
}>()

const sceneStore = useSceneStore()
const { selectedNode, selectedNodeId } = storeToRefs(sceneStore)

const colliderMeshComponent = computed(() =>
  selectedNode.value?.components?.[COLLIDER_MESH_COMPONENT_TYPE] as
    | SceneNodeComponentState<ColliderComponentProps>
    | undefined,
)

const canOpenSceneColliderEditor = computed(() => {
  void sceneStore.sceneGraphStructureVersion
  void sceneStore.sceneNodePropertyVersion
  const component = colliderMeshComponent.value
  if (!component?.enabled) {
    return false
  }
  const targetId = component.props.targetNodeId?.trim() || selectedNodeId.value
  if (!targetId) {
    return false
  }
  const targetNode = sceneStore.getNodeById(targetId)
  if (!targetNode) {
    return false
  }
  return targetNode.nodeType === 'Group' || Boolean(getRuntimeObject(targetId))
})

function updateTargetNode(nodeId: string | null): void {
  const component = colliderMeshComponent.value
  const ownerNodeId = selectedNodeId.value
  if (!component || !ownerNodeId) {
    return
  }
  const normalized = typeof nodeId === 'string' ? nodeId.trim() : ''
  sceneStore.updateNodeComponentProps(ownerNodeId, component.id, {
    targetNodeId: normalized || null,
  })
}

function handleToggleComponent(): void {
  const component = colliderMeshComponent.value
  const ownerNodeId = selectedNodeId.value
  if (!component || !ownerNodeId) {
    return
  }
  sceneStore.toggleNodeComponentEnabled(ownerNodeId, component.id)
}

function handleRemoveComponent(): void {
  const component = colliderMeshComponent.value
  const ownerNodeId = selectedNodeId.value
  if (!component || !ownerNodeId) {
    return
  }
  sceneStore.removeNodeComponent(ownerNodeId, component.id)
}
</script>

<template>
  <v-expansion-panel value="collider-mesh">
    <v-expansion-panel-title>
      <div class="collider-mesh-panel__header">
        <span class="collider-mesh-panel__title">Collider Mesh</span>
        <v-spacer />
        <v-menu
          v-if="colliderMeshComponent"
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
              <v-list-item-title>{{ colliderMeshComponent.enabled ? 'Disable' : 'Enable' }}</v-list-item-title>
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
      <div class="collider-mesh-panel__body">
        <ColliderTargetSection
          :component="colliderMeshComponent"
          :enabled="Boolean(colliderMeshComponent?.enabled)"
          owner="collider-mesh-target"
          pick-hint="Select a node whose mesh should define this collider"
          selection-hint="Click any scene node to reuse its geometry when baking the collider."
          placeholder="Collision Node"
          :can-open-editor="canOpenSceneColliderEditor"
          @update-target="updateTargetNode"
          @open-editor="emit('open-scene-collider-editor')"
        />
      </div>
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<style scoped>
.collider-mesh-panel__header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
}

.collider-mesh-panel__title {
  font-weight: 600;
  letter-spacing: 0.02em;
}

.collider-mesh-panel__body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding-inline: 0.4rem;
}

.component-menu-btn {
  color: rgba(233, 236, 241, 0.82);
}

.component-menu-divider {
  margin-inline: 0.6rem;
}
</style>
