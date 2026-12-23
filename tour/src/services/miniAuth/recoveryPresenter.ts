import type {
  MiniAuthRecoveryOptions,
  MiniAuthRecoveryPresenter,
  MiniAuthRecoveryResult,
} from './types'

let presenter: MiniAuthRecoveryPresenter | null = null

export function setMiniAuthRecoveryPresenter(nextPresenter: MiniAuthRecoveryPresenter | null): void {
  presenter = nextPresenter
}

export async function requestMiniAuthRecovery(
  options: MiniAuthRecoveryOptions = {},
): Promise<MiniAuthRecoveryResult> {
  const activePresenter = presenter
  if (!activePresenter) {
    throw new Error('Mini auth recovery presenter unavailable')
  }

  return await activePresenter(options)
}
