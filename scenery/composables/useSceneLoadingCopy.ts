import { computed, onScopeDispose, ref, watch } from 'vue';

export const SCENE_LOADING_TRAVEL_MESSAGES = [
  '旅行计划偷偷制定中',
  '行李已经塞到第三件',
  '行李箱表示还能再装一点',
  '地图上，路线慢慢清晰起来',
  '向导挑了一条最好看的路',
  '登机牌已经攥在手里',
  '航班钻进云层了',
  '云层外面，好风景正在靠近',
  '马上降落，记得看向窗外',
  '已经闻到目的地的风了',
] as const;

const COPY_ROTATION_INTERVAL_MS = 3000;

export function useSceneLoadingCopy(isActive: () => boolean) {
  const messageIndex = ref(0);
  let rotationTimer: ReturnType<typeof setInterval> | null = null;

  function stopRotation(): void {
    if (rotationTimer !== null) {
      clearInterval(rotationTimer);
      rotationTimer = null;
    }
  }

  function startRotation(): void {
    stopRotation();
    messageIndex.value = 0;
    rotationTimer = setInterval(() => {
      messageIndex.value = (messageIndex.value + 1) % SCENE_LOADING_TRAVEL_MESSAGES.length;
    }, COPY_ROTATION_INTERVAL_MS);
  }

  watch(
    isActive,
    (active) => {
      if (active) {
        startRotation();
      } else {
        stopRotation();
      }
    },
    { immediate: true },
  );

  onScopeDispose(stopRotation);

  return {
    message: computed(() => SCENE_LOADING_TRAVEL_MESSAGES[messageIndex.value]),
  };
}
