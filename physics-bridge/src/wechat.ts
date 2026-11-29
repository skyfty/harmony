import type {
  PhysicsAddRuntimeBodiesCommand,
  PhysicsBodyTransformCommand,
  PhysicsBodyVelocityCommand,
  PhysicsCameraProbeCommand,
  PhysicsCameraProbeHit,
  PhysicsCharacterInputCommand,
  PhysicsBridge,
  PhysicsBridgeInitResult,
  PhysicsInitOptions,
  PhysicsRaycastCommand,
  PhysicsRaycastHit,
  PhysicsRemoveRuntimeBodiesCommand,
  PhysicsSceneAsset,
  PhysicsStepFrame,
  PhysicsVehicleInputCommand,
  PhysicsWorkerRequest,
  PhysicsWorkerResponse,
} from '@harmony/physics-core'
import { attachPhysicsWorkerRuntime, createNoopPhysicsWorkerController, type PhysicsWorkerController } from './runtime'

export type WechatWorkerLike = {
  postMessage: (message: PhysicsWorkerRequest) => void
  terminate: () => void
  onMessage: (callback: (event: { data: PhysicsWorkerResponse }) => void) => void
}

export type CreateWechatPhysicsBridgeOptions = {
  subpackageName: string
  loadSubpackage: (name: string) => Promise<void>
  createWorker: () => WechatWorkerLike
}

type InMemoryWorkerScope = {
  onmessage: ((event: MessageEvent<PhysicsWorkerRequest>) => void) | null
  postMessage: (message: PhysicsWorkerResponse, transferables?: Transferable[]) => void
}

type PendingRequest<TPayload = unknown> = {
  resolve: (value: TPayload) => void
  reject: (error: Error) => void
}

class WechatPhysicsBridge implements PhysicsBridge {
  private readonly options: CreateWechatPhysicsBridgeOptions
  private worker: WechatWorkerLike | null = null
  private nextRequestId = 1
  private pendingRequests = new Map<number, PendingRequest>()

  constructor(options: CreateWechatPhysicsBridgeOptions) {
    this.options = options
  }

  async init(options: PhysicsInitOptions): Promise<PhysicsBridgeInitResult> {
    if (!this.worker) {
      await this.options.loadSubpackage(this.options.subpackageName)
      this.worker = this.options.createWorker()
      this.worker.onMessage((event) => this.handleWorkerMessage(event.data))
    }
    return this.request('init', options) as Promise<PhysicsBridgeInitResult>
  }

  async loadScene(asset: PhysicsSceneAsset): Promise<void> {
    await this.request('load-scene', asset)
  }

  async step(deltaMs: number): Promise<PhysicsStepFrame> {
    return this.request('step', { deltaMs }) as Promise<PhysicsStepFrame>
  }

  async setBodyTransform(command: PhysicsBodyTransformCommand): Promise<void> {
    await this.request('set-body-transform', command)
  }

  async setBodyVelocity(command: PhysicsBodyVelocityCommand): Promise<void> {
    await this.request('set-body-velocity', command)
  }

  async setBodyCollisionEnabled(
    command: Extract<PhysicsWorkerRequest, { type: 'set-body-collision' }>['payload'],
  ): Promise<void> {
    await this.request('set-body-collision', command)
  }

  async setVehicleInput(command: PhysicsVehicleInputCommand): Promise<void> {
    await this.request('set-vehicle-input', command)
  }

  async setCharacterInput(command: PhysicsCharacterInputCommand): Promise<void> {
    await this.request('set-character-input', command)
  }

  async addRuntimeBodies(command: PhysicsAddRuntimeBodiesCommand): Promise<void> {
    await this.request('add-runtime-bodies', command)
  }

  async removeRuntimeBodies(command: PhysicsRemoveRuntimeBodiesCommand): Promise<void> {
    await this.request('remove-runtime-bodies', command)
  }

  async raycast(command: PhysicsRaycastCommand): Promise<PhysicsRaycastHit | null> {
    return this.request('raycast', command) as Promise<PhysicsRaycastHit | null>
  }

  async cameraProbe(command: PhysicsCameraProbeCommand): Promise<PhysicsCameraProbeHit | null> {
    return this.request('camera-probe', command) as Promise<PhysicsCameraProbeHit | null>
  }

  async disposeScene(): Promise<void> {
    await this.request('dispose-scene', null)
  }

  async destroy(): Promise<void> {
    if (!this.worker) {
      return
    }
    await this.request('destroy', null)
    this.worker.terminate()
    this.worker = null
  }

  private request<TRequest extends PhysicsWorkerRequest['type']>(
    type: TRequest,
    payload: Extract<PhysicsWorkerRequest, { type: TRequest }>['payload'],
  ): Promise<unknown> {
    if (!this.worker) {
      return Promise.reject(new Error('Physics wechat bridge is not initialized'))
    }
    const id = this.nextRequestId++
    return new Promise<unknown>((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject })
      this.worker?.postMessage({ id, type, payload } as Extract<PhysicsWorkerRequest, { type: TRequest }>)
    })
  }

  private handleWorkerMessage(response: PhysicsWorkerResponse): void {
    const pending = this.pendingRequests.get(response.id)
    if (!pending) {
      return
    }
    this.pendingRequests.delete(response.id)
    if (!response.ok) {
      pending.reject(new Error(response.error.message))
      return
    }
    pending.resolve(response.payload as never)
  }
}

export function createWechatPhysicsBridge(options: CreateWechatPhysicsBridgeOptions): PhysicsBridge {
  return new WechatPhysicsBridge(options)
}

export function createInMemoryWechatPhysicsWorker(
  controller: PhysicsWorkerController = createNoopPhysicsWorkerController(),
): WechatWorkerLike {
  let terminated = false
  let hostListener: ((event: { data: PhysicsWorkerResponse }) => void) | null = null
  const host: WechatWorkerLike = {
    postMessage(message) {
      if (terminated || !scope.onmessage) {
        return
      }
      queueMicrotask(() => {
        if (!terminated) {
          scope.onmessage?.({ data: message } as MessageEvent<PhysicsWorkerRequest>)
        }
      })
    },
    terminate() {
      terminated = true
      hostListener = null
      scope.onmessage = null
    },
    onMessage(callback) {
      hostListener = callback
    },
  }

  const scope: InMemoryWorkerScope = {
    onmessage: null,
    postMessage(message) {
      if (terminated || !hostListener) {
        return
      }
      queueMicrotask(() => {
        if (!terminated) {
          hostListener?.({ data: message })
        }
      })
    },
  }

  attachPhysicsWorkerRuntime(scope, controller)
  return host
}

export function createNoopWechatPhysicsBridge(subpackageName = 'physics'): PhysicsBridge {
  return createWechatPhysicsBridge({
    subpackageName,
    async loadSubpackage() {},
    createWorker: () => createInMemoryWechatPhysicsWorker(),
  })
}
