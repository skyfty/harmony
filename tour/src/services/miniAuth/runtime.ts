import { setMiniAuthRecoveryHandler } from '@harmony/utils'
import { recoverMiniAuthSession } from './sessionManager'
import { miniAuthRecoveryDialogController } from './recoveryDialogController'
import { setMiniAuthRecoveryPresenter } from './recoveryPresenter'

let miniAuthRuntimeInstalled = false

export type { MiniAuthRecoveryOptions, MiniAuthRecoveryResult } from './types'

export function installMiniAuthRuntime(): void {
  if (miniAuthRuntimeInstalled) {
    return
  }

  miniAuthRuntimeInstalled = true
  setMiniAuthRecoveryPresenter((options) => miniAuthRecoveryDialogController.open(options))
  setMiniAuthRecoveryHandler(async () => {
    try {
      return await recoverMiniAuthSession()
    } catch (error) {
      console.error('Error during mini auth recovery:', error)
      return false
    }
  })
}
