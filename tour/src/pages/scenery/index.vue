<template>
  <view class="page">
    <view
      class="floating-back"
      :style="{ top: `${backButtonTop}px` }"
      @tap="handleBack"
    >
      <text class="floating-back__icon">
        ‹
      </text>
    </view>

    <view
      class="floating-title"
      :style="{ top: `${backButtonTop}px` }"
    >
      <text class="floating-title__text">
        {{ scenicTitle || '未命名景区' }}
      </text>
    </view>

    <SceneryViewer
      v-if="sceneryVisible"
      :project-id="projectId"
      :package-url="packageUrl"
      :package-cache-key="packageCacheKey"
      :multiuser-identity="multiuserIdentity"
      :nominate-state-map="nominateStateMap"
      :default-steer-identifier="selectedVehicleIdentifier"
      :default-steer-target-type="selectedControllableType"
      actor-resolution-mode="player"
      :controllable-assets="controllableAssets"
      :skins="selectedSkins"
      :skins-ready="skinSelectionsReady"
      :runtime-prefab-spawns="runtimePrefabSpawns"
      :server-asset-base-url="serverAssetBaseUrl"
      :debug-console-enabled="false"
      :debug-console-default-expanded="true"
      :debug-console-max-entries="200"
      :initial-punched-node-ids="initialPunchedNodeIds"
      :reward-reporter="rewardReporter"
      :reward-spot-id="rewardSpotId"
      :reward-package-id="rewardPackageId"
      @loaded="handleViewerLoaded"
      @error="handleViewerError"
      @punch="handlePunch"
      @coupon="handleCoupon"
      @reward-failed="handleRewardFailed"
      @open-wallet="openRewardWallet"
      @watch-snapshot-saved="handleWatchSnapshotSaved"
    />

    <view v-if="showRuntimePreparation" class="scenery-runtime-loading">
      <SceneLoadOverlay
        :loading="true"
        :scene-switch-overlay-visible="false"
        :scene-switch-flash-active="false"
        :scene-init="runtimePreparationSceneInit"
        :scene-download="runtimePreparationSceneDownload"
        :resource-preload="runtimePreparationResourcePreload"
      />
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import SceneryViewer from './uni_modules/scenery/components/SceneryViewer.vue';
import SceneLoadOverlay from './uni_modules/scenery/components/SceneLoadOverlay.vue';
import { getProfile } from '@/api/mini/profile';
import {
  canAttemptAutomaticRealSceneCheckin,
  getCurrentLocation,
  getLocationPermissionState,
  REAL_SCENE_CHECKIN_UPDATED_EVENT,
  requestLocationPermission,
  submitRealSceneCheckin,
} from '@/services/realSceneCheckin';
import { getDownloadCdnBaseUrl } from '@harmony/utils/http';
import {
  completeTravelLeaveRecord,
  createPunchRecord,
  createTravelEnterRecord,
  getPunchProgress,
  trackAnalyticsEvent,
} from '@harmony/utils/mini-client';
import { parseQueryString } from '@harmony/utils';
import { getTopSafeAreaMetrics } from '@/utils/safeArea';
import { getSelectedControllable, type ControllableType } from '@/utils/controllableSelection';
import {
  normalizeSceneryControllableType,
  resolveSceneryControllableSelection,
} from '@/utils/sceneryControllableSelection';
import { listControllableAssets, type ControllableAsset } from '@/api/mini/controllableAssets';
import { listUserSkinSelections } from '@/api/mini/skins';
import { clearSceneryShareContext, setSceneryShareContext } from '@/services/share';
import { ensureMiniCapability } from '@/platform/runtime';
import type { ExternalSkin } from '@harmony/schema/core';
import { ensureSchemaRuntime } from './uni_modules/scenery/common/schemaRuntime';
import type { RewardReportFailure } from '@harmony/schema/rewardProtocol';
import { getRewardRuntimeContext } from '@/api/mini/rewards';
import { createTourRewardReporter } from '@/services/rewardReporter';

defineOptions({
  name: 'SceneryPage',
});

type RuntimePrefabPlacementAlignment = 'origin' | 'bottom-to-anchor' | 'center-to-anchor' | 'place-on-surface' | 'custom-offset';

const projectId = ref<string>('');
const packageUrl = ref<string>('');
const packageCacheKey = ref<string>('');
const scenicTitle = ref<string>('');
const sceneSpotId = ref<string>('');
const rewardSpotId = ref<string>('');
const rewardPackageId = ref<string>('');
const rewardReporter = createTourRewardReporter();
const sceneId = ref<string>('');
const enterAt = ref<number>(0);
const selectedVehicleIdentifier = ref<string>('');
const selectedVehiclePrefabUrl = ref<string>('');
const selectedControllableType = ref<ControllableType>('vehicle');
const selectedControllablePrefabUrl = ref<string>('');
const controllableAssets = ref<ControllableAsset[]>([]);
const selectedSkins = ref<ExternalSkin[]>([]);
const skinSelectionsReady = ref(false);
let skinSelectionsReadyTimer: ReturnType<typeof setTimeout> | null = null;
let skinSelectionsRefreshTimer: ReturnType<typeof setInterval> | null = null;
const explicitPrefabUrl = ref<string>('');
const explicitPrefabTargetNodeId = ref<string>('');
const explicitPrefabTargetNodeName = ref<string>('');
const explicitPrefabPosition = ref<{ x: number; y: number; z: number } | null>(null);
const explicitPrefabRotation = ref<{ x: number; y: number; z: number } | null>(null);
const explicitPrefabPlacementAlignment = ref<RuntimePrefabPlacementAlignment | null>(null);
const explicitPrefabPlacementOffset = ref<{ x: number; y: number; z: number } | null>(null);
const backButtonTop = ref<number>(8);
const initialPunchedNodeIds = ref<string[]>([]);
const serverAssetBaseUrl = getDownloadCdnBaseUrl();
const multiuserIdentity = ref<{ userId: string; displayName?: string | null } | null>(null);
const sceneryEnabled = ref(false);
const sceneryRuntimeLoading = ref(false);
const sceneryLoadError = ref('');
const latestWatchSnapshotShareImageUrl = ref('');

const hasRenderableSceneInput = computed(() => Boolean(projectId.value.trim() || packageUrl.value.trim()));
const sceneryVisible = computed(() => (
  hasRenderableSceneInput.value && !sceneryLoadError.value && sceneryEnabled.value
));
const showRuntimePreparation = computed(() => (
  hasRenderableSceneInput.value
  && sceneryRuntimeLoading.value
  && !sceneryEnabled.value
  && !sceneryLoadError.value
));
const showSceneryFallback = computed(() => !sceneryVisible.value && !showRuntimePreparation.value);
const sceneryFallbackMessage = computed(() => (
  sceneryLoadError.value
  || '当前场景暂时无法预览，请返回后重试。其他景区信息和账户功能仍可正常使用。'
));

const runtimePreparationSceneInit = {
  active: true,
  stage: 'preparing' as const,
  label: '',
  percent: 0,
  currentIndex: 0,
  currentTotal: 0,
  indeterminate: true,
};
const runtimePreparationSceneDownload = {
  active: false,
  phase: 'download' as const,
  loaded: 0,
  total: 0,
  percent: 0,
  label: '',
  detail: '',
  currentIndex: 0,
  currentTotal: 0,
  currentLabel: '',
  indeterminate: false,
};
const runtimePreparationResourcePreload = {
  active: false,
  loaded: 0,
  total: 0,
  loadedBytes: 0,
  totalBytes: 0,
  label: '',
};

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

const runtimePrefabSpawns = computed(() => {
  const prefabUrl = explicitPrefabUrl.value.trim() || selectedVehiclePrefabUrl.value.trim();
  const controllablePrefabUrl = selectedControllablePrefabUrl.value.trim();
  if (!prefabUrl && !controllablePrefabUrl) {
    return [];
  }
  return [{
    requestId: explicitPrefabUrl.value.trim().length
      ? `route-prefab:${prefabUrl}`
      : `vehicle-prefab:${selectedVehicleIdentifier.value.trim() || prefabUrl}`,
    assetUrl: prefabUrl || controllablePrefabUrl || null,
    controllableIdentifier: selectedVehicleIdentifier.value || null,
    controllableType: selectedControllableType.value,
    preloadPolicy: 'before-entry' as const,
    targetNodeId: explicitPrefabTargetNodeId.value.trim() || null,
    targetNodeName: explicitPrefabTargetNodeName.value.trim() || null,
    position: explicitPrefabPosition.value,
    rotation: explicitPrefabRotation.value,
    initializationMode: 'full' as const,
    placement: {
      alignment: explicitPrefabPlacementAlignment.value ?? 'place-on-surface',
      offset: explicitPrefabPlacementOffset.value,
    },
  }];
});

function decodePlacementAlignment(value: unknown): RuntimePrefabPlacementAlignment | null {
  const decoded = decodeQueryValue(value);
  if (
    decoded === 'origin'
    || decoded === 'bottom-to-anchor'
    || decoded === 'center-to-anchor'
    || decoded === 'place-on-surface'
    || decoded === 'custom-offset'
  ) {
    return decoded;
  }
  return null;
}

function decodeNumericQueryValue(value: unknown): number | null {
  const decoded = decodeQueryValue(value);
  if (!decoded.length) {
    return null;
  }
  const numeric = Number(decoded);
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizePrefabUrl(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) {
    return '';
  }
  if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) {
    return raw;
  }
  const base = serverAssetBaseUrl;
  let path = raw.replace(/^\/+/, '');
  const baseLeaf = base.split('/').filter(Boolean).pop() ?? '';
  if (baseLeaf && path.startsWith(`${baseLeaf}/`)) {
    path = path.slice(baseLeaf.length + 1);
  } else if (baseLeaf && path === baseLeaf) {
    path = '';
  }
  return path ? `${base}/${path}` : base;
}

function decodeVector3QueryValue(record: Record<string, unknown>, prefix: string): { x: number; y: number; z: number } | null {
  const x = decodeNumericQueryValue(record[`${prefix}X`]);
  const y = decodeNumericQueryValue(record[`${prefix}Y`]);
  const z = decodeNumericQueryValue(record[`${prefix}Z`]);
  if (x === null && y === null && z === null) {
    return null;
  }
  return {
    x: x ?? 0,
    y: y ?? 0,
    z: z ?? 0,
  };
}

function syncBackButtonTop(): void {
  const metrics = getTopSafeAreaMetrics();
  backButtonTop.value = metrics.topInset + Math.max((metrics.navBarHeight - 32) / 2, 6);
}

function syncSceneryShareContext(): void {
  setSceneryShareContext({
    title: scenicTitle.value || '景区导览',
    imageUrl: latestWatchSnapshotShareImageUrl.value || undefined,
    query: {
      projectId: projectId.value,
      packageUrl: packageUrl.value,
      packageCacheKey: packageCacheKey.value,
      scenicTitle: scenicTitle.value,
      sceneSpotId: sceneSpotId.value,
      sceneId: sceneId.value,
      vehicleIdentifier: selectedVehicleIdentifier.value,
      prefabUrl: explicitPrefabUrl.value,
      prefabTargetNodeId: explicitPrefabTargetNodeId.value,
      prefabTargetNodeName: explicitPrefabTargetNodeName.value,
      prefabPlacement: explicitPrefabPlacementAlignment.value ?? '',
    },
  });
}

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

type CouponEventPayload = {
  eventName: 'coupon';
  sceneId: string;
  clientCouponTime: string;
  behaviorCouponTime: string;
  eventNameId: string;
  location: {
    nodeId: string;
    nodeName: string;
  };
};

type WatchSnapshotSavedPayload = {
  fileName: string;
  platform: 'wechat-mini-program' | 'web';
  source: 'watch-snapshot';
  tempFilePath?: string;
  blob?: Blob | null;
};

function handlePunch(payload: PunchEventPayload): void {
  if (!sceneSpotId.value) {
    return;
  }

  void createPunchRecord({
    sceneId: payload.sceneId,
    sceneName: scenicTitle.value || payload.sceneId,
    scenicId: sceneSpotId.value,
    vehicleIdentifier: selectedVehicleIdentifier.value || undefined,
    clientPunchTime: payload.clientPunchTime,
    behaviorPunchTime: payload.behaviorPunchTime,
    location: {
      nodeId: payload.location.nodeId,
      nodeName: payload.location.nodeName,
    },
    source: 'tour-miniapp',
    path: '/pages/scenery/index',
  });
}

function handleWatchSnapshotSaved(payload: WatchSnapshotSavedPayload): void {
  const tempFilePath = typeof payload.tempFilePath === 'string' ? payload.tempFilePath.trim() : '';
  if (!tempFilePath) {
    return;
  }

  latestWatchSnapshotShareImageUrl.value = tempFilePath;
  syncSceneryShareContext();
}

function handleCoupon(payload: CouponEventPayload): void {
  // The viewer has already handed the named event to the host reporter.
  // Rewards are presented only when the server returns newly issued coupons.
  void payload;
}

function handleRewardFailed(payload: RewardReportFailure): void {
  if (payload.reason === 'package-stale') {
    void loadRewardRuntimeContext();
  }
  // Server and database failures are operational diagnostics. Never surface
  // raw backend messages such as MongoDB deployment errors in the viewer UI.
  const title = payload.reason === 'unauthorized'
    ? '登录后才可以记录打卡'
    : payload.reason === 'network'
      ? '网络不可用，请稍后重试'
      : payload.reason === 'package-stale'
        ? '活动配置已更新，请稍后重试'
        : '活动服务暂不可用'
  void uni.showToast({
    title,
    icon: 'none',
  });
}

function openRewardWallet(): void {
  void uni.navigateTo({ url: '/pages/rewards/wallet' });
}

async function loadRewardRuntimeContext(): Promise<void> {
  if (!rewardSpotId.value) {
    rewardPackageId.value = '';
    return;
  }
  try {
    const context = await getRewardRuntimeContext(rewardSpotId.value);
    rewardPackageId.value = context?.packageId ?? '';
  } catch {
    rewardPackageId.value = '';
  }
}

function handleViewerLoaded(): void {
  sceneryLoadError.value = '';
  viewerLoaded.value = true;
  void attemptAutomaticRealSceneCheckin();
}

function handleViewerError(message: string): void {
  sceneryLoadError.value = message || '当前场景预览加载失败';
  viewerLoaded.value = false;
}

const viewerLoaded = ref(false);
let realSceneCheckinAttempting = false;
let realSceneCheckinSettled = false;
let locationPermissionPromptedThisEntry = false;

async function attemptAutomaticRealSceneCheckin(): Promise<void> {
  if (
    !viewerLoaded.value
    || realSceneCheckinAttempting
    || realSceneCheckinSettled
    || !sceneId.value
    || !sceneSpotId.value
  ) {
    return;
  }

  realSceneCheckinAttempting = true;
  try {
    const profile = await getProfile();
    if (profile.realSceneCheckinEnabled === false) {
      realSceneCheckinSettled = true;
      return;
    }
    if (!await canAttemptAutomaticRealSceneCheckin()) {
      realSceneCheckinSettled = true;
      return;
    }

    let permission = await getLocationPermissionState();
    if (permission === 'not_requested' && !locationPermissionPromptedThisEntry) {
      locationPermissionPromptedThisEntry = true;
      permission = await requestLocationPermission();
    }
    if (permission !== 'granted') return;

    const location = await getCurrentLocation();
    const result = await submitRealSceneCheckin({
      sceneId: sceneId.value,
      sceneSpotId: sceneSpotId.value,
      location,
    });
    if (result.checkedIn) {
      uni.$emit(REAL_SCENE_CHECKIN_UPDATED_EVENT, { sceneSpotId: sceneSpotId.value });
    }
    realSceneCheckinSettled = true;
  } catch {
    // Automatic check-in is silent. A failed request can retry after returning to foreground.
  } finally {
    realSceneCheckinAttempting = false;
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
      ? progress.punchedNodeIds.filter((nodeId) => nodeId.trim().length > 0)
      : [];
  } catch {
    initialPunchedNodeIds.value = [];
  }
}

async function loadMultiuserIdentity(): Promise<void> {
  try {
    const profile = await getProfile();
    const userId = typeof profile.id === 'string' ? profile.id.trim() : '';
    if (!userId) {
      multiuserIdentity.value = null;
      return;
    }
    const displayName = typeof profile.displayName === 'string' ? profile.displayName.trim() : '';
    multiuserIdentity.value = {
      userId,
      displayName: displayName || userId,
    };
  } catch {
    multiuserIdentity.value = null;
  }
}

function handleBack(): void {
  uni.showModal({
    title: '确认离开',
    content: '确定要离开景区吗？',
    confirmText: '离开',
    cancelText: '取消',
    success: (result) => {
      if (!result.confirm) {
        return;
      }

      uni.navigateBack({
        fail: () => {
          void uni.reLaunch({ url: '/pages/home/index' });
        },
      });
    },
  });
}

function extractQueryFromQrLink(q: string): Record<string, string> {
  return parseQueryString(q);
}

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

let sceneryRuntimeLoadToken = 0;

async function initializeSceneryRuntime(): Promise<void> {
  const loadToken = ++sceneryRuntimeLoadToken;
  sceneryRuntimeLoading.value = true;
  sceneryLoadError.value = '';
  try {
    // #ifdef MP-WEIXIN
    const enabled = await ensureMiniCapability('scenery');
    if (!enabled) {
      return;
    }
    // #endif
    await ensureSchemaRuntime();
    if (loadToken === sceneryRuntimeLoadToken) {
      sceneryEnabled.value = true;
    }
  } catch (error) {
    if (loadToken !== sceneryRuntimeLoadToken) {
      return;
    }
    sceneryEnabled.value = false;
    sceneryLoadError.value = '场景运行环境加载失败，请检查网络后重新进入。';
    console.error('[SceneryPage] Failed to initialize scene runtime', error);
  } finally {
    if (loadToken === sceneryRuntimeLoadToken) {
      sceneryRuntimeLoading.value = false;
    }
  }
}

async function refreshSelectedSkins() {
  try {
    const skins = await listUserSkinSelections();
    const next = skins
      .filter((skin) => Boolean(skin.slotKey && skin.prefabUrl))
      .map((skin) => ({
        id: skin.id,
        categoryId: skin.categoryId,
        slotKey: skin.slotKey as ExternalSkin['slotKey'],
        prefabUrl: normalizePrefabUrl(skin.prefabUrl),
        name: skin.name,
        identifier: skin.identifier,
        sortOrder: skin.sortOrder,
      }));
    if (JSON.stringify(next) !== JSON.stringify(selectedSkins.value)) {
      selectedSkins.value = next;
    }
  } catch {
    // An expired or incompatible cached outfit must not remain visible while
    // the server cannot confirm the current character's effective selection.
    selectedSkins.value = [];
  }
}

function stopSkinSelectionPolling() {
  if (skinSelectionsRefreshTimer) {
    clearInterval(skinSelectionsRefreshTimer);
    skinSelectionsRefreshTimer = null;
  }
}

function startSkinSelectionPolling() {
  stopSkinSelectionPolling();
  skinSelectionsRefreshTimer = setInterval(() => {
    void refreshSelectedSkins();
  }, 2000);
}

onLoad((query: Record<string, unknown> | undefined) => {
  syncBackButtonTop();
  sceneryLoadError.value = '';
  void listControllableAssets({ ownedOnly: true }).then((assets) => {
    controllableAssets.value = assets.map((asset) => ({
      ...asset,
      prefabUrl: normalizePrefabUrl(asset.prefabUrl),
    }));
  }).catch(() => {
    controllableAssets.value = [];
  });
  skinSelectionsReadyTimer = setTimeout(() => {
    skinSelectionsReady.value = true;
  }, 8000);
  void refreshSelectedSkins().finally(() => {
    if (skinSelectionsReadyTimer) {
      clearTimeout(skinSelectionsReadyTimer);
      skinSelectionsReadyTimer = null;
    }
    skinSelectionsReady.value = true;
  });
  startSkinSelectionPolling();
  void initializeSceneryRuntime();

  const record: Record<string, unknown> = query ?? {};
  const qrQuery = typeof record.q === 'string' ? extractQueryFromQrLink(record.q) : {};
  const mergedRecord = {
    ...qrQuery,
    ...Object.fromEntries(
      Object.entries(record).filter(([, value]) => typeof value === 'string' && value.length > 0)
    ),
  };

  projectId.value = decodeQueryValue(mergedRecord.projectId);
  packageUrl.value = decodeQueryValue(mergedRecord.packageUrl);
  packageCacheKey.value = decodeQueryValue(mergedRecord.packageCacheKey);
  scenicTitle.value = typeof mergedRecord.scenicTitle === 'string'
    ? decodeQueryValue(mergedRecord.scenicTitle)
        : typeof mergedRecord.sceneName === 'string'
          ? decodeQueryValue(mergedRecord.sceneName)
      : '';
  sceneSpotId.value = decodeQueryValue(mergedRecord.sceneSpotId);
  sceneId.value = decodeQueryValue(mergedRecord.sceneId);
  rewardSpotId.value = decodeQueryValue(mergedRecord.rewardSpotId) || sceneSpotId.value;
  rewardPackageId.value = decodeQueryValue(mergedRecord.rewardPackageId);
  if (rewardSpotId.value && !rewardPackageId.value) {
    void loadRewardRuntimeContext();
  }
  const requestedControllableType = normalizeSceneryControllableType(
    decodeQueryValue(mergedRecord.controllableType),
  );
  const selection = resolveSceneryControllableSelection({
    requestedType: requestedControllableType,
    requestedIdentifier: decodeQueryValue(mergedRecord.controllableIdentifier),
    storedSelections: {
      vehicle: getSelectedControllable('vehicle'),
      character: getSelectedControllable('character'),
      ship: getSelectedControllable('ship'),
      aircraft: getSelectedControllable('aircraft'),
    },
  });
  selectedControllableType.value = selection.type as ControllableType;
  selectedVehicleIdentifier.value = selection.identifier;
  const selectedPrefabUrl = selection.selectedAsset?.prefabUrl;
  selectedVehiclePrefabUrl.value = normalizePrefabUrl(selectedPrefabUrl);
  selectedControllablePrefabUrl.value = normalizePrefabUrl(selectedPrefabUrl);
  explicitPrefabUrl.value = decodeQueryValue(mergedRecord.prefabUrl);
  explicitPrefabTargetNodeId.value = decodeQueryValue(mergedRecord.prefabTargetNodeId);
  explicitPrefabTargetNodeName.value = decodeQueryValue(mergedRecord.prefabTargetNodeName);
  explicitPrefabPosition.value = decodeVector3QueryValue(mergedRecord, 'prefabPosition');
  explicitPrefabRotation.value = decodeVector3QueryValue(mergedRecord, 'prefabRotation');
  explicitPrefabPlacementAlignment.value = decodePlacementAlignment(mergedRecord.prefabPlacement);
  explicitPrefabPlacementOffset.value = decodeVector3QueryValue(mergedRecord, 'prefabOffset');
  syncSceneryShareContext();

  enterAt.value = Date.now();
  void loadPunchProgress();
  void loadMultiuserIdentity();

  if (sceneId.value && sceneSpotId.value) {
    void createTravelEnterRecord({
      sceneId: sceneId.value,
      scenicId: sceneSpotId.value,
      vehicleIdentifier: selectedVehicleIdentifier.value || undefined,
      enterTime: new Date(enterAt.value).toISOString(),
      source: 'tour-miniapp',
      path: '/pages/scenery/index',
      metadata: {
        projectId: projectId.value,
        packageUrl: packageUrl.value,
        packageCacheKey: packageCacheKey.value,
        vehicleIdentifier: selectedVehicleIdentifier.value || '',
      },
    });
  }

  void trackAnalyticsEvent({
    eventType: 'enter_scene',
    sceneId: sceneId.value || undefined,
    sceneSpotId: sceneSpotId.value || undefined,
    vehicleIdentifier: selectedVehicleIdentifier.value || undefined,
    source: 'tour-miniapp',
    path: '/pages/scenery/index',
    metadata: {
      projectId: projectId.value,
      vehicleIdentifier: selectedVehicleIdentifier.value || '',
    },
  });
});

onShow(() => {
  syncBackButtonTop();
  startSkinSelectionPolling();
  void attemptAutomaticRealSceneCheckin();
});

onHide(() => {
  stopSkinSelectionPolling();
});

onUnload(() => {
  sceneryRuntimeLoadToken += 1;
  if (skinSelectionsReadyTimer) {
    clearTimeout(skinSelectionsReadyTimer);
    skinSelectionsReadyTimer = null;
  }
  stopSkinSelectionPolling();
  const dwellMs = enterAt.value > 0 ? Math.max(Date.now() - enterAt.value, 0) : 0;
  clearSceneryShareContext();
  latestWatchSnapshotShareImageUrl.value = '';

  if (sceneId.value && sceneSpotId.value) {
    void completeTravelLeaveRecord({
      sceneId: sceneId.value,
      scenicId: sceneSpotId.value,
      vehicleIdentifier: selectedVehicleIdentifier.value || undefined,
      leaveTime: new Date().toISOString(),
      source: 'tour-miniapp',
      path: '/pages/scenery/index',
      metadata: {
        projectId: projectId.value,
        dwellMs,
        vehicleIdentifier: selectedVehicleIdentifier.value || '',
      },
    });
  }

  void trackAnalyticsEvent({
    eventType: 'leave_scene',
    sceneId: sceneId.value || undefined,
    sceneSpotId: sceneSpotId.value || undefined,
    vehicleIdentifier: selectedVehicleIdentifier.value || undefined,
    source: 'tour-miniapp',
    path: '/pages/scenery/index',
    dwellMs,
    metadata: {
      projectId: projectId.value,
      vehicleIdentifier: selectedVehicleIdentifier.value || '',
    },
  });
});
</script>

<style scoped>
.page {
  position: relative;
  width: 100%;
  height: 100vh;
}

.scenery-runtime-loading {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1500;
  background: #e9eef5;
}

.scenery-fallback {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: 24px;
  background: linear-gradient(160deg, #eef7f3 0%, #f8faf9 100%);
}

.scenery-fallback__card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: 420px;
  padding: 28px 24px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 12px 36px rgba(25, 74, 55, 0.12);
}

.scenery-fallback__title {
  color: #173d30;
  font-size: 22px;
  font-weight: 600;
}

.scenery-fallback__message {
  color: #5f716a;
  font-size: 15px;
  line-height: 1.7;
}

.scenery-fallback__description {
  display: none;
}

.scenery-fallback__button {
  width: 100%;
  margin: 4px 0 0;
  color: #ffffff;
  background: #1d8f63;
}

.floating-back {
  position: fixed;
  left: 12px;
  width: 32px;
  height: 32px;
  border-radius: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2200;
}

.floating-back__icon {
  font-size: 44px;
  color: #ffffff;
  line-height: 1;
  margin-top: -8px;
}

.floating-title {
  position: fixed;
  left: 56px;
  right: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2200;
  pointer-events: none;
}

.floating-title__text {
  max-width: 100%;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.32);
  color: #ffffff;
  font-size: 14px;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
}

</style>
