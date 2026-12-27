import { getMiniPlatformAdapter } from '@/platform/adapter'
import { hasMiniCapability } from '@/platform/runtime'
import { prepareWechatScenePackageCacheForUpdate } from '@harmony/utils/scene-package-storage'

let miniProgramUpdateRuntimeInstalled = false

export function installMiniProgramUpdateRuntime(): void {
  if (miniProgramUpdateRuntimeInstalled) {
    return
  }

  if (!hasMiniCapability('update')) {
    return
  }

  miniProgramUpdateRuntimeInstalled = true
  const adapter = getMiniPlatformAdapter()
  const isWechat = adapter.platform === 'wechat'

  adapter.installUpdateManager?.({
    onUpdateReady: isWechat
      ? () => {
          prepareWechatScenePackageCacheForUpdate()
        }
      : undefined,
    modal: isWechat
      ? {
          title: '发现新版本',
          content: '新版本会清除旧版场景包缓存，重启后将自动重新下载。',
          confirmText: '立即重启',
        }
      : undefined,
  })
}
