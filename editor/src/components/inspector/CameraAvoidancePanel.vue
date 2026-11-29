<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import type { SceneNodeComponentState } from '@schema/core'
import {
  CAMERA_AVOIDANCE_COMPONENT_TYPE,
  clampCameraAvoidanceComponentProps,
  type CameraAvoidanceComponentProps,
} from '@schema/components'
import { useSceneStore } from '@/stores/sceneStore'

const sceneStore = useSceneStore()
const { selectedNode, selectedNodeId } = storeToRefs(sceneStore)

const component = computed(
  () =>
    selectedNode.value?.components?.[CAMERA_AVOIDANCE_COMPONENT_TYPE] as
      | SceneNodeComponentState<CameraAvoidanceComponentProps>
      | undefined,
)

const componentEnabled = computed(() => component.value?.enabled !== false)
const props = computed(() => clampCameraAvoidanceComponentProps(component.value?.props ?? null))

function updateProps(patch: Partial<CameraAvoidanceComponentProps>) {
  const nodeId = selectedNodeId.value
  const current = component.value
  if (!nodeId || !current) {
    return
  }
  const next = clampCameraAvoidanceComponentProps({
    ...props.value,
    ...patch,
  })
  sceneStore.updateNodeComponentProps(
    nodeId,
    current.id,
    next as unknown as Partial<Record<string, unknown>>,
  )
}

function updateNumber(key: keyof CameraAvoidanceComponentProps, value: unknown) {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) {
    return
  }
  updateProps({ [key]: numeric })
}

function updateBoolean(key: keyof CameraAvoidanceComponentProps, value: boolean | null) {
  if (value === null) {
    return
  }
  updateProps({ [key]: value })
}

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
  <v-expansion-panel :value="CAMERA_AVOIDANCE_COMPONENT_TYPE">
    <v-expansion-panel-title>
      <div class="camera-avoidance-panel__header">
        <span class="camera-avoidance-panel__title">Camera Avoidance</span>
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
      <div class="camera-avoidance-panel__content">
        <p class="camera-avoidance-panel__hint">
          Pulls this character or vehicle follow camera in front of Camera Blocker objects, then tries raised and shoulder views in tight spaces.
        </p>

        <div class="camera-avoidance-panel__section-title">Detection</div>
        <div class="camera-avoidance-panel__field-grid">
          <v-text-field
            type="number"
            label="Probe radius (m)"
            variant="underlined"
            density="compact"
            hide-details
            step="0.05"
            min="0.05"
            max="1"
            :disabled="!componentEnabled"
            :model-value="props.probeRadius"
            @update:modelValue="(value) => updateNumber('probeRadius', value)"
          />
          <v-text-field
            type="number"
            label="Minimum distance (m)"
            variant="underlined"
            density="compact"
            hide-details
            step="0.1"
            min="0.2"
            max="5"
            :disabled="!componentEnabled"
            :model-value="props.minimumDistance"
            @update:modelValue="(value) => updateNumber('minimumDistance', value)"
          />
        </div>

        <div class="camera-avoidance-panel__section-title">Tight spaces</div>
        <v-switch
          label="Raise camera"
          color="primary"
          density="compact"
          hide-details
          :disabled="!componentEnabled"
          :model-value="props.raiseEnabled"
          @update:modelValue="(value) => updateBoolean('raiseEnabled', value)"
        />
        <v-text-field
          v-if="props.raiseEnabled"
          type="number"
          label="Raise height (m)"
          variant="underlined"
          density="compact"
          hide-details
          step="0.1"
          min="0"
          max="3"
          :disabled="!componentEnabled"
          :model-value="props.raiseHeight"
          @update:modelValue="(value) => updateNumber('raiseHeight', value)"
        />
        <v-switch
          label="Use shoulder views"
          color="primary"
          density="compact"
          hide-details
          :disabled="!componentEnabled"
          :model-value="props.shoulderEnabled"
          @update:modelValue="(value) => updateBoolean('shoulderEnabled', value)"
        />
        <v-text-field
          v-if="props.shoulderEnabled"
          type="number"
          label="Shoulder offset (m)"
          variant="underlined"
          density="compact"
          hide-details
          step="0.05"
          min="0"
          max="3"
          :disabled="!componentEnabled"
          :model-value="props.shoulderOffset"
          @update:modelValue="(value) => updateNumber('shoulderOffset', value)"
        />

        <div class="camera-avoidance-panel__section-title">Response</div>
        <div class="camera-avoidance-panel__field-grid">
          <v-text-field
            type="number"
            label="Return delay (s)"
            variant="underlined"
            density="compact"
            hide-details
            step="0.05"
            min="0"
            max="2"
            :disabled="!componentEnabled"
            :model-value="props.returnDelaySeconds"
            @update:modelValue="(value) => updateNumber('returnDelaySeconds', value)"
          />
          <v-text-field
            type="number"
            label="Return speed"
            variant="underlined"
            density="compact"
            hide-details
            step="0.1"
            min="0.1"
            max="20"
            :disabled="!componentEnabled"
            :model-value="props.returnSpeed"
            @update:modelValue="(value) => updateNumber('returnSpeed', value)"
          />
        </div>

        <details class="camera-avoidance-panel__advanced">
          <summary>Advanced</summary>
          <v-text-field
            type="number"
            label="Pivot height (m)"
            variant="underlined"
            density="compact"
            hide-details
            step="0.1"
            min="0"
            max="4"
            :disabled="!componentEnabled"
            :model-value="props.pivotHeight"
            @update:modelValue="(value) => updateNumber('pivotHeight', value)"
          />
        </details>
      </div>
    </v-expansion-panel-text>
  </v-expansion-panel>
</template>

<style scoped>
.camera-avoidance-panel__header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
}

.camera-avoidance-panel__title {
  font-weight: 600;
  letter-spacing: 0.02em;
}

.component-menu-btn {
  color: rgba(233, 236, 241, 0.82);
}

.component-menu-divider {
  margin-inline: 0.6rem;
}

.camera-avoidance-panel__content {
  display: grid;
  gap: 0.55rem;
}

.camera-avoidance-panel__hint {
  margin: 0;
  opacity: 0.82;
  font-size: 0.9rem;
  line-height: 1.3rem;
}

.camera-avoidance-panel__section-title {
  margin-top: 0.15rem;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  opacity: 0.72;
  text-transform: uppercase;
}

.camera-avoidance-panel__field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.55rem;
}

.camera-avoidance-panel__advanced {
  opacity: 0.9;
}

.camera-avoidance-panel__advanced summary {
  cursor: pointer;
  font-size: 0.88rem;
  margin-bottom: 0.4rem;
}

@media (max-width: 700px) {
  .camera-avoidance-panel__field-grid {
    grid-template-columns: 1fr;
  }
}
</style>
