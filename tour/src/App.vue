<template>
  <view class="app-root">
    <MiniPrivacyConsent />
    <slot />
  </view>
</template>

<script setup lang="ts">
import { onLaunch, onHide } from "@dcloudio/uni-app";
import { initializeMiniAuth } from '@/api/mini/session';
import { installMiniAuthRuntime } from '@/services/miniAuth/runtime'
import { ensureMiniRuntimeConfig } from '@/platform/runtime'
import MiniPrivacyConsent from '@/components/MiniPrivacyConsent.vue'
import { installMiniProgramUpdateRuntime } from '@/services/update/runtime'
import { reconcileWechatScenePackageCache } from '@harmony/utils/scene-package-storage'

installMiniAuthRuntime()

onLaunch(() => {
  try {
    reconcileWechatScenePackageCache()
  } catch (error) {
    // Cache access retries this barrier and stays blocked if cleanup still
    // cannot complete, so the app shell can continue to start.
    console.warn('[ScenePackageCache] Failed to reconcile cache on startup', error)
  }
  void ensureMiniRuntimeConfig().finally(() => {
    installMiniProgramUpdateRuntime()
  })
  initializeMiniAuth();
});
// Do not automatically prewarm auth on every app show to avoid
// unintended temporary account registrations when returning to home.
// onShow(() => {
//   void prewarmMiniAuth();
// });
onHide(() => {
  console.log("App Hide");
});
</script>
<style>
:root {
  --page-toolbar-offset: 64px;
}

.page-container {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

/* page-level padding handled by individual views */
</style>
