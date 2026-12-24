/**
 * Coordinates reward presentation without delaying reward confirmation.
 *
 * A reward that belongs behind a heart animation is held until every active
 * heart activation reaches its natural completion. Completing an activation
 * returns a deferred notice for the caller to display, at most once.
 */
export class RewardPresentationGate<T> {
  private nextActivationToken = 1
  private readonly activeActivationTokens = new Set<number>()
  private deferredNotice: T | null = null

  beginHeartActivation(): number {
    const token = this.nextActivationToken++
    this.activeActivationTokens.add(token)
    return token
  }

  cancelHeartActivation(token: number): void {
    this.activeActivationTokens.delete(token)
  }

  completeHeartActivation(token: number): T | null {
    if (!this.activeActivationTokens.delete(token)) {
      return null
    }
    if (this.activeActivationTokens.size > 0) {
      return null
    }
    const notice = this.deferredNotice
    this.deferredNotice = null
    return notice
  }

  requestPresentation(notice: T, waitForHeartActivation: boolean): T | null {
    if (waitForHeartActivation && this.activeActivationTokens.size > 0) {
      this.deferredNotice = notice
      return null
    }
    return notice
  }

  reset(): void {
    this.activeActivationTokens.clear()
    this.deferredNotice = null
  }
}
