import type {
  MiniAuthRecoveryDialogState,
  MiniAuthRecoveryOptions,
  MiniAuthRecoveryResult,
} from './types'

type RecoveryDialogListener = (state: MiniAuthRecoveryDialogState) => void

function createDefaultState(): MiniAuthRecoveryDialogState {
  return {
    visible: false,
    options: {},
    activeHostId: null,
  }
}

class MiniAuthRecoveryDialogController {
  private state: MiniAuthRecoveryDialogState = createDefaultState()
  private listeners = new Set<RecoveryDialogListener>()
  private resolver: ((result: MiniAuthRecoveryResult) => void) | null = null
  private hostIds = new Set<number>()
  private nextHostId = 1

  registerHost(): number {
    const hostId = this.nextHostId++
    this.hostIds.add(hostId)
    if (this.state.activeHostId === null) {
      this.state = {
        ...this.state,
        activeHostId: hostId,
      }
      this.emit()
    }
    return hostId
  }

  unregisterHost(hostId: number): void {
    if (!this.hostIds.delete(hostId)) {
      return
    }

    if (this.state.activeHostId === hostId) {
      const nextActiveHostId = this.hostIds.values().next().value ?? null
      this.state = {
        ...this.state,
        activeHostId: nextActiveHostId,
      }
      this.emit()
    }
  }

  subscribe(listener: RecoveryDialogListener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot(): MiniAuthRecoveryDialogState {
    return this.state
  }

  async open(options: MiniAuthRecoveryOptions = {}): Promise<MiniAuthRecoveryResult> {
    if (this.resolver) {
      this.resolve({ action: 'skip' })
    }

    this.state = {
      visible: true,
      options: { ...options },
      activeHostId: this.state.activeHostId,
    }
    this.emit()

    return await new Promise<MiniAuthRecoveryResult>((resolve) => {
      this.resolver = resolve
    })
  }

  resolve(result: MiniAuthRecoveryResult): void {
    const activeResolver = this.resolver
    this.resolver = null
    this.state = {
      visible: false,
      options: {},
      activeHostId: this.state.activeHostId,
    }
    this.emit()
    if (activeResolver) {
      activeResolver(result)
    }
  }

  dismiss(): void {
    this.resolve({ action: 'skip' })
  }

  private emit(): void {
    this.listeners.forEach((listener) => {
      listener(this.state)
    })
  }
}

export const miniAuthRecoveryDialogController = new MiniAuthRecoveryDialogController()
