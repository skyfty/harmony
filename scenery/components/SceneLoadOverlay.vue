<template>
  <view
    v-if="overlayVisible"
    class="scene-load-overlay"
    :class="{ 'is-departing': isDeparting, 'has-error': errorActive }"
  >
    <view
      v-if="sceneSwitchOverlayVisible"
      class="scene-load-overlay__flash"
      :class="{ 'is-active': sceneSwitchFlashActive }"
    ></view>
    <view v-if="showSceneCard" class="scene-load-overlay__backdrop" aria-hidden="true"></view>
    <view v-if="showSceneCard" class="scene-load-overlay__content">
      <SceneLoadingVignette
        :progress="displayedProgress"
        :stage="displayedStage"
        :error="errorActive ? errorMessage : ''"
      />
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import SceneLoadingVignette from './SceneLoadingVignette.vue';

type SceneLoadPhase =
  | 'download'
  | 'parse'
  | 'read-cache'
  | 'unzip'
  | 'manifest'
  | 'resource-map'
  | 'project-meta'
  | 'scene-documents'
  | 'scene-runtime'
  | 'bundle'
  | 'render';

type SceneDownloadState = {
  active: boolean;
  phase: SceneLoadPhase;
  loaded: number;
  total: number;
  percent: number;
  label: string;
  detail: string;
  currentIndex: number;
  currentTotal: number;
  currentLabel: string;
  indeterminate: boolean;
};

type SceneInitStage =
  | 'idle'
  | 'preparing'
  | 'preparingAppearance'
  | 'preparingAnimations'
  | 'preloadingLargeAssets'
  | 'preloadingTextures'
  | 'building'
  | 'mounting'
  | 'syncingPreviewIndex'
  | 'initializingLandscape'
  | 'syncingPhysics'
  | 'syncingScatter'
  | 'finalizing'
  | 'ready'
  | 'cancelled'
  | 'error';

type SceneInitState = {
  active: boolean;
  stage: SceneInitStage;
  label: string;
  percent: number;
  currentIndex: number;
  currentTotal: number;
  indeterminate: boolean;
};

type ResourcePreloadState = {
  active: boolean;
  loaded: number;
  total: number;
  loadedBytes: number;
  totalBytes: number;
  label: string;
};

type SceneLoadingStage = 0 | 1 | 2 | 3;

const props = withDefaults(
  defineProps<{
    loading: boolean;
    sceneSwitchOverlayVisible: boolean;
    sceneSwitchFlashActive: boolean;
    sceneInit: SceneInitState;
    sceneDownload: SceneDownloadState;
    resourcePreload: ResourcePreloadState;
    errorMessage?: string | null;
  }>(),
  {
    errorMessage: '',
  },
);

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

// Loading stages drive the illustration; they are intentionally not exposed as UI copy.
function resolveSceneInitStage(stage: SceneInitStage): SceneLoadingStage {
  switch (stage) {
    case 'preparing':
    case 'preparingAppearance':
    case 'preparingAnimations':
    case 'preloadingLargeAssets':
    case 'preloadingTextures':
      return 1;
    case 'building':
    case 'mounting':
    case 'syncingPreviewIndex':
    case 'initializingLandscape':
    case 'syncingPhysics':
    case 'syncingScatter':
      return 2;
    case 'finalizing':
    case 'ready':
      return 3;
    default:
      return 0;
  }
}

const errorActive = computed(() => typeof props.errorMessage === 'string' && props.errorMessage.trim().length > 0);
const sceneCardActive = computed(
  () => props.loading || props.sceneInit.active || props.sceneDownload.active || props.resourcePreload.active,
);

const sceneProgressPercent = computed<number | null>(() => {
  const init = props.sceneInit;
  if (init.active) {
    return init.indeterminate ? null : clampPercent(init.percent);
  }

  const load = props.sceneDownload;
  if (load.active) {
    if (load.phase === 'download' && load.total > 0) {
      return clampPercent((load.loaded / load.total) * 100);
    }
    return load.indeterminate ? null : clampPercent(load.percent);
  }

  const preload = props.resourcePreload;
  if (preload.active) {
    if (preload.totalBytes > 0) {
      return clampPercent((preload.loadedBytes / preload.totalBytes) * 100);
    }
    if (preload.total > 0) {
      return clampPercent((preload.loaded / preload.total) * 100);
    }
    return null;
  }

  return null;
});

const activeVisualStage = computed<SceneLoadingStage>(() => {
  if (props.sceneInit.active) {
    return resolveSceneInitStage(props.sceneInit.stage);
  }
  if (props.sceneDownload.active) {
    return props.sceneDownload.phase === 'render' ? 2 : 0;
  }
  if (props.resourcePreload.active) {
    return 1;
  }
  return 0;
});

const settledProgress = ref<number | null>(null);
const settledStage = ref<SceneLoadingStage>(0);
const isDeparting = ref(false);
let departureTimer: ReturnType<typeof setTimeout> | null = null;

function clearDepartureTimer(): void {
  if (departureTimer !== null) {
    clearTimeout(departureTimer);
    departureTimer = null;
  }
}

watch(
  [sceneCardActive, sceneProgressPercent],
  ([active, percent]) => {
    if (!active) {
      settledProgress.value = null;
      return;
    }
    if (percent !== null) {
      settledProgress.value = Math.max(settledProgress.value ?? 0, Math.min(96, percent));
    }
  },
  { immediate: true },
);

watch(
  [sceneCardActive, activeVisualStage],
  ([active, stage]) => {
    if (!active) {
      settledStage.value = 0;
      return;
    }
    if (stage > settledStage.value) {
      settledStage.value = stage;
    }
  },
  { immediate: true },
);

watch(
  sceneCardActive,
  (active, wasActive) => {
    clearDepartureTimer();
    if (active) {
      isDeparting.value = false;
      return;
    }
    if (!wasActive || errorActive.value) {
      isDeparting.value = false;
      return;
    }

    isDeparting.value = true;
    departureTimer = setTimeout(() => {
      isDeparting.value = false;
      departureTimer = null;
      settledStage.value = 0;
    }, 340);
  },
  { flush: 'sync' },
);

watch(errorActive, (hasError) => {
  if (!hasError) {
    return;
  }
  clearDepartureTimer();
  isDeparting.value = false;
});

onBeforeUnmount(clearDepartureTimer);

const displayedProgress = computed<number | null>(() => {
  if (isDeparting.value) {
    return 100;
  }
  return sceneCardActive.value ? settledProgress.value : null;
});

const displayedStage = computed<SceneLoadingStage>(() => {
  if (isDeparting.value) {
    return 3;
  }
  return errorActive.value ? 2 : settledStage.value;
});

const showSceneCard = computed(() => sceneCardActive.value || isDeparting.value || errorActive.value);
const overlayVisible = computed(
  () => showSceneCard.value || props.sceneSwitchOverlayVisible,
);
</script>

<style scoped>
.scene-load-overlay {
  position: absolute;
  inset: 0;
  z-index: 1600;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 16px;
}

.scene-load-overlay__backdrop {
  position: absolute;
  inset: 0;
  z-index: 0;
  background:
    radial-gradient(circle at 24% 20%, rgba(127, 216, 202, 0.16), transparent 34%),
    radial-gradient(circle at 82% 82%, rgba(255, 188, 124, 0.13), transparent 32%),
    rgba(21, 45, 42, 0.34);
  animation: viewer-overlay-backdrop-in 0.36s ease both;
  pointer-events: none;
}

.scene-load-overlay__content {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  animation: viewer-overlay-card-in 0.46s cubic-bezier(0.2, 0.9, 0.3, 1) both;
}

.scene-load-overlay.is-departing .scene-load-overlay__backdrop {
  animation: viewer-overlay-backdrop-out 0.34s ease both;
}

.scene-load-overlay.is-departing .scene-load-overlay__content {
  animation: viewer-overlay-card-out 0.34s cubic-bezier(0.3, 0, 0.2, 1) both;
}

.scene-load-overlay__flash {
  position: absolute;
  inset: 0;
  z-index: 0;
  background: rgba(255, 255, 255, 0.28);
  opacity: 0;
  transition: opacity 0.18s ease;
  pointer-events: none;
}

.scene-load-overlay__flash.is-active {
  opacity: 1;
}

@keyframes viewer-overlay-backdrop-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes viewer-overlay-backdrop-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes viewer-overlay-card-in {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.96);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes viewer-overlay-card-out {
  0% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  42% {
    opacity: 1;
    transform: translateY(-2px) scale(1.035);
  }
  100% {
    opacity: 0;
    transform: translateY(-7px) scale(1.055);
  }
}

@media (max-height: 560px) {
  .scene-load-overlay {
    padding: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .scene-load-overlay__backdrop,
  .scene-load-overlay__content,
  .scene-load-overlay.is-departing .scene-load-overlay__backdrop,
  .scene-load-overlay.is-departing .scene-load-overlay__content {
    animation: none;
  }
}
</style>
