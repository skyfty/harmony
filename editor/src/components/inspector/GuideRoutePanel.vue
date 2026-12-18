<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useSceneStore } from '@/stores/sceneStore'
import type { SceneNodeComponentState } from '@schema/core'
import {
  BEHAVIOR_COMPONENT_TYPE,
  GUIDE_ROUTE_COMPONENT_TYPE,
  PROCEDURAL_LANDSCAPE_COMPONENT_TYPE,
  clampGuideRouteComponentProps,
  createGuidePathRouteLeg,
  createGuideRoadRouteLeg,
  type GuidePathRouteLeg,
  type GuideRouteComponentProps,
  type GuideRouteLeg,
  type GuideRouteTransition,
} from '@schema/components'
import { collectPerformSequenceOptions } from '@schema/behaviors/sequenceOptions'
import {
  buildGuideRouteInputDraftKey,
} from '@/utils/guideRouteInputDraft'

const sceneStore = useSceneStore()
const {
  selectedNode,
  selectedGuideRouteLegId,
  selectedGuideRouteStop,
  guideRouteStopSelectionRequestId,
} = storeToRefs(sceneStore)
const stopCardElements = new Map<string, HTMLElement>()
const legItemElements = new Map<string, HTMLElement>()
const deleteStopDialogVisible = ref(false)
const pendingDeleteStopId = ref<string | null>(null)
const snackbarVisible = ref(false)
const snackbarText = ref('')
const fieldDrafts = reactive(new Map<string, string>())

const guideRouteComponent = computed(() => {
  const component = selectedNode.value?.components?.[GUIDE_ROUTE_COMPONENT_TYPE]
  return component as SceneNodeComponentState<GuideRouteComponentProps> | undefined
})

const guideRouteProps = computed(() => (
  guideRouteComponent.value?.props
    ? clampGuideRouteComponentProps(guideRouteComponent.value.props)
    : null
))

const componentEnabled = computed(() => guideRouteComponent.value?.enabled !== false)
const selectedStop = computed(() => {
  const selection = selectedGuideRouteStop.value
  if (!selection || selection.nodeId !== selectedNode.value?.id) {
    return null
  }
  return guideRouteProps.value?.stops.find((stop) => stop.id === selection.stopId) ?? null
})
const selectedLegId = computed(() => {
  const legId = selectedGuideRouteLegId.value
  if (!legId || selectedGuideRouteStop.value || !guideRouteProps.value?.legs.some((leg) => leg.id === legId)) {
    return null
  }
  return legId
})

function routeLegDisplayName(leg: GuideRouteLeg, index: number): string {
  const legs = guideRouteProps.value?.legs ?? []
  const sameKindIndex = legs.slice(0, index + 1).filter((entry) => entry.kind === leg.kind).length
  return `${leg.kind === 'road' ? '公路段' : '路径段'} ${sameKindIndex}`
}

function setLegItemElement(legId: string, element: Element | null): void {
  if (element instanceof HTMLElement) {
    legItemElements.set(legId, element)
  } else {
    legItemElements.delete(legId)
  }
}

function selectLeg(legId: string): void {
  const nodeId = selectedNode.value?.id
  if (!nodeId) {
    return
  }
  sceneStore.selectNode(nodeId)
  sceneStore.setSelectedGuideRouteLeg(nodeId, legId)
}
function fieldDraftKey(owner: readonly (string | number)[], field: string): string {
  return buildGuideRouteInputDraftKey(
    selectedNode.value?.id ?? '',
    guideRouteComponent.value?.id ?? '',
    owner,
    field,
  )
}

function clearFieldInputValue(key: string): void {
  fieldDrafts.delete(key)
}

const landscapeNodeOptions = computed(() => sceneStore.nodes
  .filter((node) => node.components?.[PROCEDURAL_LANDSCAPE_COMPONENT_TYPE])
  .map((node) => ({ title: node.name?.trim() || node.id, value: node.id })))

const behaviorNodeOptions = computed(() => sceneStore.nodes
  .filter((node) => (
    node.components?.[BEHAVIOR_COMPONENT_TYPE]
    && collectPerformSequenceOptions(sceneStore.nodes, node.id).length > 0
  ))
  .map((node) => ({ title: node.name?.trim() || node.id, value: node.id })))

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function updateProps(patch: Partial<GuideRouteComponentProps>): void {
  const component = guideRouteComponent.value
  if (!component?.id || !componentEnabled.value) {
    return
  }
  const current = guideRouteProps.value ?? clampGuideRouteComponentProps(null)
  const nextProps = clampGuideRouteComponentProps({
    ...current,
    ...patch,
  })
  sceneStore.updateNodeComponentProps(
    selectedNode.value!.id,
    component.id,
    nextProps as unknown as Partial<Record<string, unknown>>,
  )
}

function removeLeg(legId: string): void {
  const props = guideRouteProps.value
  if (!props || props.legs.length <= 1) {
    return
  }
  for (const field of [
    'speed-cruiseSpeedMps',
    'speed-lateralAccelLimitMps2',
    'startT',
    'endT',
    'laneOffsetM',
    'sampleSpacingM',
  ]) {
    clearFieldInputValue(legFieldKey(legId, field))
  }
  updateProps({
    legs: props.legs.filter((leg) => leg.id !== legId),
    stops: props.stops.filter((stop) => stop.legId !== legId),
    transitions: props.transitions.filter((transition) => transition.afterLegId !== legId),
  })
}

function addRoadLeg(): void {
  const providerNodeId = landscapeNodeOptions.value[0]?.value
  if (!providerNodeId) {
    return
  }
  const props = guideRouteProps.value
  if (!props) {
    return
  }
  updateProps({
    legs: [
      ...props.legs,
      createGuideRoadRouteLeg({
        id: createId('road'),
        providerNodeId,
        travelMode: 'vehicle',
      }),
    ],
  })
}

function addPathLeg(): void {
  const props = guideRouteProps.value
  if (!props) {
    return
  }
  const nodePosition = selectedNode.value?.position ?? { x: 0, y: 0, z: 0 }
  const providerNodeId = landscapeNodeOptions.value[0]?.value ?? null
  const pathLeg = createGuidePathRouteLeg({
    id: createId('path'),
    travelMode: 'character',
    surfaceProviderNodeId: providerNodeId,
    preserveAuthoredY: !providerNodeId,
    anchors: [
      { x: nodePosition.x, y: nodePosition.y, z: nodePosition.z },
      { x: nodePosition.x + 10, y: nodePosition.y, z: nodePosition.z },
    ],
  })
  updateProps({
    legs: [
      ...props.legs,
      pathLeg,
    ],
  })
  updatePathAnchors(pathLeg, pathLeg.anchors)
}

function legFieldKey(legId: string, field: string): string {
  return fieldDraftKey(['leg', legId], field)
}

function stopFieldKey(stopId: string, field: string): string {
  return fieldDraftKey(['stop', stopId], field)
}

function updatePathAnchors(
  leg: GuidePathRouteLeg,
  anchors: GuidePathRouteLeg['anchors'],
): void {
  const node = selectedNode.value
  if (!node?.id || !componentEnabled.value) {
    return
  }
  const origin = node.position ?? { x: 0, y: 0, z: 0 }
  sceneStore.updateGuideRouteWaypoints(node.id, {
    legId: leg.id,
    anchors,
    vertices: anchors.map((anchor) => ({
      x: anchor.x - origin.x,
      y: anchor.y - origin.y,
      z: anchor.z - origin.z,
    })),
  })
}

function selectStop(stopId: string): void {
  const nodeId = selectedNode.value?.id
  if (!nodeId) {
    return
  }
  sceneStore.setSelectedGuideRouteStop(nodeId, stopId)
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
  for (const field of ['x', 'y', 'z']) {
    clearFieldInputValue(stopFieldKey(stopId, field))
  }
  if (sceneStore.removeGuideRouteStopWithLinks(nodeId, stopId)) {
    snackbarText.value = '停靠点已删除。'
    snackbarVisible.value = true
  }
}

function addTransition(afterLegId: string): void {
  const props = guideRouteProps.value
  if (!props) {
    return
  }
  const behaviorNodeId = behaviorNodeOptions.value[0]?.value
  const behaviorOptions = collectPerformSequenceOptions(sceneStore.nodes, behaviorNodeId ?? null)
  if (!behaviorNodeId || !behaviorOptions[0]) {
    return
  }
  updateProps({
    transitions: [
      ...props.transitions,
      {
        id: createId('transition'),
        afterLegId,
        behavior: {
          nodeId: behaviorNodeId,
          sequenceId: behaviorOptions[0].sequenceId,
        },
      },
    ],
  })
}

function addTransitionForSelectedLeg(): void {
  const legId = selectedLegId.value ?? guideRouteProps.value?.legs[0]?.id
  if (legId) {
    addTransition(legId)
  }
}

function updateTransition(transitionId: string, patch: Partial<GuideRouteTransition>): void {
  const props = guideRouteProps.value
  if (!props) {
    return
  }
  updateProps({
    transitions: props.transitions.map((transition) => (
      transition.id === transitionId ? { ...transition, ...patch } : transition
    )),
  })
}

function setTransitionBehaviorNode(transition: GuideRouteTransition, nodeId: string): void {
  const options = collectPerformSequenceOptions(sceneStore.nodes, nodeId || null)
  if (!nodeId || !options[0]) {
    return
  }
  updateTransition(transition.id, {
    behavior: { nodeId, sequenceId: options[0].sequenceId },
  })
}

function removeTransition(transitionId: string): void {
  const props = guideRouteProps.value
  if (!props) {
    return
  }
  updateProps({
    transitions: props.transitions.filter((transition) => transition.id !== transitionId),
  })
}

function handleStopKeyboardDelete(event: KeyboardEvent): void {
  if (event.key !== 'Delete' && event.key !== 'Backspace') {
    return
  }
  const target = event.target as HTMLElement | null
  if (
    target
    && (
      target.isContentEditable
      || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    )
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
  () => [
    guideRouteStopSelectionRequestId.value,
    selectedGuideRouteStop.value?.stopId ?? null,
    selectedLegId.value,
  ] as const,
  async ([, stopId, legId]) => {
    if (!stopId) {
      if (legId) {
        await nextTick()
        legItemElements.get(legId)?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        })
      }
      return
    }
    await nextTick()
    stopCardElements.get(stopId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    })
  },
)

watch(
  () => [selectedNode.value?.id ?? '', guideRouteComponent.value?.id ?? ''] as const,
  ([nodeId, componentId], previous) => {
    if (nodeId !== previous?.[0] || componentId !== previous?.[1]) {
      fieldDrafts.clear()
      sceneStore.clearSelectedGuideRouteLeg()
    }
  },
)

onMounted(() => {
  window.addEventListener('keydown', handleStopKeyboardDelete)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleStopKeyboardDelete)
  fieldDrafts.clear()
})

function transitionBehaviorOptions(transition: GuideRouteTransition) {
  return collectPerformSequenceOptions(sceneStore.nodes, transition.behavior.nodeId)
}

</script>

<template>
  <v-expansion-panel value="guide-route">
    <v-expansion-panel-title>
      <div class="gr-header">
        <span>Guide Route</span>
        <v-spacer />
        <span class="gr-meta">{{ guideRouteProps?.legs.length ?? 0 }} legs</span>
      </div>
    </v-expansion-panel-title>
    <v-expansion-panel-text>
      <v-alert
        v-if="!guideRouteProps"
        type="warning"
        variant="tonal"
        density="compact"
        class="mb-3"
      >
        旧版 GuideRoute 不再支持，请删除后重建。
      </v-alert>
      <template v-else>
        <div class="gr-toolbar">
          <v-switch
            label="Loop"
            density="compact"
            hide-details
            :model-value="guideRouteProps.loop"
            :disabled="!componentEnabled"
            @update:model-value="(value) => updateProps({ loop: value === true })"
          />
          <v-menu>
            <template #activator="{ props: menuProps }">
              <v-btn v-bind="menuProps" size="small" variant="tonal" :disabled="!componentEnabled">
                Add leg
              </v-btn>
            </template>
            <v-list density="compact">
              <v-list-item @click="addRoadLeg">生成公路段</v-list-item>
              <v-list-item @click="addPathLeg">绘线路径段</v-list-item>
            </v-list>
          </v-menu>
        </div>
        <div v-if="guideRouteProps.origin" class="gr-source-note">
          自动公路路线 · {{ guideRouteProps.origin.providerNodeId }} · rev {{ guideRouteProps.origin.sourceRevision }}
        </div>
        <div v-if="guideRouteProps.branchOrigin" class="gr-source-note">
          分支来源 · {{ guideRouteProps.branchOrigin.routeNodeId }} / {{ guideRouteProps.branchOrigin.stopId }}
        </div>

        <div class="gr-section-title">Route legs</div>
        <div class="gr-compact-list" role="list">
          <div
            v-for="(leg, legIndex) in guideRouteProps.legs"
            :key="leg.id"
            :ref="(element) => setLegItemElement(leg.id, element as Element | null)"
            class="gr-card gr-compact-item"
            :class="{ 'is-selected': selectedLegId === leg.id }"
            role="button"
            tabindex="0"
            @click="selectLeg(leg.id)"
            @keydown.enter.prevent="selectLeg(leg.id)"
          >
            <v-icon size="18" :color="leg.kind === 'road' ? 'primary' : 'secondary'">
              {{ leg.kind === 'road' ? 'mdi-road-variant' : 'mdi-vector-polyline' }}
            </v-icon>
            <span class="gr-compact-name">{{ routeLegDisplayName(leg, legIndex) }}</span>
            <v-spacer />
            <v-btn
              icon
              size="x-small"
              variant="text"
              title="删除路线段及其停靠点和转移"
              :disabled="guideRouteProps.legs.length <= 1"
              @click.stop="removeLeg(leg.id)"
            >
              <v-icon size="18">mdi-delete-outline</v-icon>
            </v-btn>
          </div>
        </div>

        <div class="gr-section-title">Stops</div>
        <div v-if="!guideRouteProps.stops.length" class="gr-empty">Stop 仅表示导览移动的目标位置。</div>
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

        <div class="gr-section-title">Transitions</div>
        <div class="gr-inline-actions">
          <v-btn
            size="small"
            variant="text"
            :disabled="!componentEnabled || !behaviorNodeOptions.length"
            @click="addTransitionForSelectedLeg"
          >
            Add transition
          </v-btn>
        </div>

        <div v-for="transition in guideRouteProps.transitions" :key="transition.id" class="gr-card">
          <div class="gr-card-head">
            <span>After {{ transition.afterLegId }}</span>
            <v-spacer />
            <v-btn icon size="x-small" variant="text" @click="removeTransition(transition.id)">
              <v-icon>mdi-delete</v-icon>
            </v-btn>
          </div>
          <v-select
            label="Behavior node"
            density="compact"
            variant="underlined"
            hide-details
            :model-value="transition.behavior.nodeId"
            :items="behaviorNodeOptions"
            :disabled="!componentEnabled"
            @update:model-value="(value) => setTransitionBehaviorNode(transition, String(value))"
          />
          <v-select
            label="Perform sequence"
            density="compact"
            variant="underlined"
            hide-details
            :model-value="transition.behavior.sequenceId"
            :items="transitionBehaviorOptions(transition).map((option) => ({ title: option.label, value: option.sequenceId }))"
            :disabled="!componentEnabled"
            @update:model-value="(value) => updateTransition(transition.id, { behavior: { ...transition.behavior, sequenceId: String(value) } })"
          />
          <v-switch
            label="Require arrival at transfer exit"
            color="primary"
            density="compact"
            hide-details
            :model-value="Boolean(transition.arrival)"
            :disabled="!componentEnabled"
            @update:model-value="(value) => updateTransition(transition.id, {
              arrival: value
                ? { point: { x: 0, y: 0, z: 0 }, toleranceM: 0.75 }
                : null,
            })"
          />
          <template v-if="transition.arrival">
            <div class="gr-tool-hint">
              The sequence must move the character to this world-space exit. The tour waits for success and verifies the distance before continuing.
            </div>
            <div class="gr-grid gr-grid--four">
              <v-text-field
                v-for="axis in (['x', 'y', 'z'] as const)"
                :key="axis"
                :label="`Exit ${axis.toUpperCase()}`"
                type="number"
                density="compact"
                variant="underlined"
                hide-details
                :model-value="transition.arrival.point[axis]"
                :disabled="!componentEnabled"
                @update:model-value="(value) => updateTransition(transition.id, {
                  arrival: {
                    ...transition.arrival!,
                    point: {
                      ...transition.arrival!.point,
                      [axis]: Number(value) || 0,
                    },
                  },
                })"
              />
              <v-text-field
                label="Exit radius (m)"
                type="number"
                step="0.05"
                density="compact"
                variant="underlined"
                hide-details
                :model-value="transition.arrival.toleranceM"
                :disabled="!componentEnabled"
                @update:model-value="(value) => updateTransition(transition.id, {
                  arrival: {
                    ...transition.arrival!,
                    toleranceM: Number(value) || 0.75,
                  },
                })"
              />
              <v-text-field
                label="Timeout (ms, optional)"
                type="number"
                step="1000"
                density="compact"
                variant="underlined"
                hide-details
                :model-value="transition.timeoutMs ?? ''"
                :disabled="!componentEnabled"
                @update:model-value="(value) => updateTransition(transition.id, {
                  timeoutMs: value === '' || value == null ? null : Number(value) || null,
                })"
              />
            </div>
          </template>
        </div>
      </template>

      <v-dialog v-model="deleteStopDialogVisible" max-width="440">
        <v-card title="删除停靠点">
          <v-card-text>
            确定删除停靠点“{{ pendingDeleteStopId }}”吗？路径锚点会单独保留，引用该停靠点的分支路线会保留并解除来源关联。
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
.gr-card-head,
.gr-toolbar,
.gr-inline-actions,
.gr-surface-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.gr-header {
  width: 100%;
}

.gr-meta,
.gr-leg-id,
.gr-surface-row,
.gr-empty {
  font-size: 0.76rem;
  opacity: 0.72;
}

.gr-toolbar {
  justify-content: space-between;
  margin-bottom: 0.8rem;
  flex-wrap: wrap;
}

.gr-inline-actions,
.gr-stop-actions {
  flex-wrap: wrap;
}

.gr-source-note {
  margin: 0.35rem 0 0.55rem;
  color: rgba(121, 224, 255, 0.86);
  font-size: 0.74rem;
}

.gr-tool-hint {
  margin-bottom: 0.7rem;
  color: rgba(255, 255, 255, 0.66);
  font-size: 0.72rem;
  line-height: 1.45;
}

.gr-stop-card {
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}

.gr-stop-card.is-selected {
  border-color: rgba(86, 223, 255, 0.82);
  background: rgba(32, 112, 136, 0.2);
  box-shadow: 0 0 0 1px rgba(86, 223, 255, 0.25) inset;
}

.gr-stop-card.is-drop-target,
.gr-thumb.is-drop-target {
  border-color: rgba(255, 215, 92, 0.95);
  box-shadow: 0 0 0 2px rgba(255, 215, 92, 0.28);
}

.gr-stop-actions {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.gr-stop-anchor {
  margin-left: auto;
  color: rgba(255, 255, 255, 0.56);
  font-size: 0.7rem;
}

.gr-stop-punch-status {
  margin-top: 4px;
  color: #f0b76a;
  font-size: 0.7rem;
  line-height: 1.4;
}

.gr-stop-punch-picker {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
}

.gr-stop-punch-picker__label {
  color: rgba(255, 255, 255, 0.72);
  font-size: 0.72rem;
}

.gr-stop-punch-status.is-valid {
  color: rgba(255, 255, 255, 0.62);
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

.gr-stop-card .gr-card-head :deep(.v-selection-control) {
  flex: 0 0 auto;
}

.gr-stop-name-field {
  flex: 1 1 auto;
  min-width: 0;
}

.gr-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}

.gr-grid--four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.gr-anchor-list {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.gr-anchor-row {
  display: grid;
  grid-template-columns: 2rem repeat(3, minmax(0, 1fr)) 2rem;
  gap: 0.4rem;
  align-items: center;
}

.gr-inline-actions {
  flex-wrap: wrap;
}

.gr-thumb {
  display: grid;
  place-items: center;
  min-height: 36px;
  border: 1px dashed rgba(255, 255, 255, 0.2);
  border-radius: 8px;
  background: transparent;
  padding: 0;
  cursor: pointer;
  overflow: hidden;
}

.gr-thumb img {
  width: 100%;
  height: 44px;
  object-fit: cover;
}

.gr-compact-list {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.gr-card.gr-compact-item {
  display: flex;
  flex-direction: row;
  flex-wrap: nowrap;
  align-items: center;
  gap: 0.4rem;
  min-height: 1.9rem;
  margin-bottom: 0;
  padding: 0.1rem 0.2rem 0.1rem 0.55rem;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 0.4rem;
  transition: border-color 120ms ease, background-color 120ms ease;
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
  line-height: 1.2;
  overflow: hidden;
  color: rgba(238, 243, 248, 0.92);
  font-size: 0.82rem;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gr-compact-item > .v-icon {
  flex: 0 0 auto;
}

.gr-compact-item > .v-btn {
  flex: 0 0 auto;
  margin-left: auto;
}

@media (max-width: 720px) {
  .gr-grid,
  .gr-grid--four {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
