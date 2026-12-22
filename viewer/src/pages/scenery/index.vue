<template>
  <view class="page">
    <SceneryViewer
      v-if="pageReady && !loadError"
      :project-id="projectId"
      :package-url="packageUrl"
      :package-cache-key="packageCacheKey"
      :nominate-state-map="nominateStateMap"
      :create-physics-bridge="createSceneryPhysicsBridge"
      :default-steer-identifier="selectedVehicleIdentifier"
      :actor-resolution-mode="actorResolutionMode"
      :controllable-assets="controllableAssets"
      :server-asset-base-url="serverAssetBaseUrl"
      :initial-punched-node-ids="initialPunchedNodeIds"
      :physics-engine="resolvedPhysicsEngine"
      :reward-reporter="rewardReporter"
      :reward-spot-id="rewardSpotId"
      :reward-scene-version-id="rewardSceneVersionId"
      @loaded="handleViewerLoaded"
      @error="handleViewerError"
      @punch="handlePunch"
      @reward-failed="handleRewardFailed"
    />

    <view v-else class="loading-state">
      <view class="loading-state__card">
        <text class="loading-state__title">
          {{ loadError ? '这次出发遇到了一点小状况' : loadingCopy }}
        </text>
        <text v-if="loadError" class="loading-state__desc">{{ loadError }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onUnload } from '@dcloudio/uni-app';
import type { ExternalControllableAsset } from './schema/core';
import { createPunchRecord, getPunchProgress, listControllableAssets } from './utils/miniClient';
import { getDownloadCdnBaseUrl } from './utils/http';
import SceneryViewer from './uni_modules/scenery/components/SceneryViewer.vue?async';
import { createSceneryPhysicsBridge } from './createSceneryPhysicsBridge';
import { ensureSchemaRuntime } from './uni_modules/scenery/common/schemaRuntime';
import { useSceneLoadingCopy } from './uni_modules/scenery/composables/useSceneLoadingCopy';
import type { RewardReportFailure } from '@harmony/schema/rewardProtocol';
import { getViewerRewardContext, viewerRewardReporter } from '@/services/rewardReporter';

const projectId = ref<string>('');
const packageUrl = ref<string>('');
const packageCacheKey = ref<string>('');
// sceneUrl removed: use packageUrl instead
const sceneSpotId = ref<string>('');
const sceneId = ref<string>('');
const rewardSpotId = ref<string>('');
const rewardSceneVersionId = ref<string>('');
const rewardReporter = viewerRewardReporter;
const selectedVehicleIdentifier = ref<string>('');
const controllableAssets = ref<ExternalControllableAsset[]>([]);
const initialPunchedNodeIds = ref<string[]>([]);
const serverAssetBaseUrl = getDownloadCdnBaseUrl();
const resolvedPhysicsEngine = ref<'ammo' | 'cannon' | 'auto' | undefined>(undefined);
const loadError = ref<string>('');
const pageReady = ref(false);
const actorResolutionMode = ref<'player' | 'local-debug'>('local-debug');
const { message: loadingCopy } = useSceneLoadingCopy(() => !pageReady.value && !loadError.value);

const nominateStateMap = computed(() => {
  const vehicleIdentifier = selectedVehicleIdentifier.value.trim();
  if (!vehicleIdentifier) {
    return undefined;
  }
  return {
    [vehicleIdentifier]: {
      visible: true,
    },
  };
});

type PunchEventPayload = {
  eventName: 'punch';
  sceneId: string;
  sceneName: string;
  clientPunchTime: string;
  behaviorPunchTime: string;
  location: {
    nodeId: string;
    nodeName: string;
  };
};

function decodeQueryValue(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed.includes('%')) {
    return trimmed;
  }
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

function resolvePhysicsEngineFromQuery(value: unknown): 'ammo' | 'cannon' | 'auto' | undefined {
  if (value === 'ammo' || value === 'cannon' || value === 'auto') {
    return value;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === 'ammo' || normalized === 'cannon' || normalized === 'auto') {
    return normalized;
  }
  return undefined;
}

function handlePunch(payload: PunchEventPayload): void {
  if (!sceneSpotId.value) {
    return;
  }

  void createPunchRecord({
    sceneId: payload.sceneId,
    scenicId: sceneSpotId.value,
    sceneName: payload.sceneName,
    vehicleIdentifier: selectedVehicleIdentifier.value || undefined,
    clientPunchTime: payload.clientPunchTime,
    behaviorPunchTime: payload.behaviorPunchTime,
    location: {
      nodeId: payload.location.nodeId,
      nodeName: payload.location.nodeName,
    },
    source: 'viewer-miniapp',
    path: '/pages/scenery/index',
  });
}

function handleViewerLoaded(): void {
  loadError.value = '';
}

function handleViewerError(message: string): void {
  loadError.value = message || '场景预览加载失败';
}

function handleRewardFailed(payload: RewardReportFailure): void {
  if (payload.reason === 'scene-version-stale' && rewardSpotId.value) {
    void loadRewardContext();
  }
  void uni.showToast({
    title: payload.reason === 'unauthorized' ? '登录后才可以记录打卡' : payload.message,
    icon: 'none',
  });
}

async function loadRewardContext(): Promise<void> {
  if (!rewardSpotId.value) {
    rewardSceneVersionId.value = '';
    return;
  }
  try {
    const context = await getViewerRewardContext(rewardSpotId.value);
    rewardSceneVersionId.value = context?.sceneVersionId ?? '';
  } catch {
    rewardSceneVersionId.value = '';
  }
}

async function loadPunchProgress(): Promise<void> {
  if (!sceneId.value || !sceneSpotId.value) {
    initialPunchedNodeIds.value = [];
    return;
  }

  try {
    const progress = await getPunchProgress({
      sceneId: sceneId.value,
      scenicId: sceneSpotId.value,
    });
    initialPunchedNodeIds.value = Array.isArray(progress.punchedNodeIds)
      ? (progress.punchedNodeIds as string[]).filter((nodeId: string) => nodeId.trim().length > 0)
      : [];
  } catch {
    initialPunchedNodeIds.value = [];
  }
}

async function loadControllableAssets(): Promise<void> {
  try {
    const assets = await listControllableAssets({ ownedOnly: true });
    controllableAssets.value = assets as ExternalControllableAsset[];
    if (!controllableAssets.value.length) {
      loadError.value = '未找到玩家可实例化资产；如需无账号调试，请使用 actorMode=local-debug。';
    }
  } catch {
    controllableAssets.value = [];
    loadError.value = '可实例化资产加载失败；如需无账号调试，请使用 actorMode=local-debug。';
  }
}

onLoad((query: Record<string, unknown> | undefined) => {
  pageReady.value = false;
  loadError.value = '';
  void (async () => {
    try {
      const record = (query ?? {}) as Record<string, unknown>;
      projectId.value = typeof record.projectId === 'string' ? record.projectId : '';
      packageUrl.value = decodeQueryValue(record.packageUrl);
      packageCacheKey.value = decodeQueryValue(record.packageCacheKey);
      sceneSpotId.value = typeof record.sceneSpotId === 'string' ? record.sceneSpotId : '';
      sceneId.value = typeof record.sceneId === 'string' ? record.sceneId : '';
      rewardSpotId.value = typeof record.rewardSpotId === 'string' ? record.rewardSpotId : '';
      rewardSceneVersionId.value = typeof record.rewardSceneVersionId === 'string' ? record.rewardSceneVersionId : '';
      if (rewardSpotId.value && !rewardSceneVersionId.value) await loadRewardContext();
      selectedVehicleIdentifier.value = typeof record.vehicleIdentifier === 'string' ? record.vehicleIdentifier : 'car1';
      resolvedPhysicsEngine.value = resolvePhysicsEngineFromQuery(record.physicsEngine);
      actorResolutionMode.value = record.actorMode === 'player' ? 'player' : 'local-debug';

      if (actorResolutionMode.value === 'player') {
        await loadControllableAssets();
        if (loadError.value) {
          return;
        }
      } else {
        controllableAssets.value = [];
      }

      await loadPunchProgress();
      if (loadError.value) {
        return;
      }

      await ensureSchemaRuntime();
      pageReady.value = true;
    } catch (error) {
      loadError.value = '场景运行环境加载失败，请检查网络后重试。';
      console.error('[SceneryPage] Failed to initialize scene runtime', error);
    }
  })();
});

onUnload(() => {
  pageReady.value = false;
});
</script>

<style scoped>
.page {
  width: 100%;
  height: 100vh;
}

.loading-state {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(180deg, #f5f7fb 0%, #eef3fa 100%);
}

.loading-state__card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
  padding: 20px 24px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 0 10px 30px rgba(31, 47, 77, 0.12);
}

.loading-state__title {
  font-size: 16px;
  font-weight: 600;
  color: #202531;
}

.loading-state__desc {
  font-size: 13px;
  color: #667085;
}
</style>


