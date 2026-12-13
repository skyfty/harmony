<script setup lang="ts">
import { onLaunch } from "@dcloudio/uni-app";
import { ensureMiniRuntimeConfig } from '@/platform/runtime';

onLaunch(() => {
  void ensureMiniRuntimeConfig();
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
