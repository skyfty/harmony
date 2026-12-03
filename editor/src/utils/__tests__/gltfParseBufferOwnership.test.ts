import { afterEach, describe, expect, it } from 'vitest'
import {
  configureGltfParseWorkerFactory,
  parseGltfWithWorker,
} from '@schema/gltfParse'

type WorkerMessage = {
  type: string
  requestId: number
  buffer?: ArrayBuffer
}

class TransferringWorker {
  receivedByteLength = 0
  private listeners = new Map<string, Array<(event: { data: unknown }) => void>>()

  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    const listeners = this.listeners.get(type) ?? []
    listeners.push(listener)
    this.listeners.set(type, listeners)
  }

  removeEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== listener))
  }

  postMessage(message: WorkerMessage, transfer?: Transferable[]): void {
    this.receivedByteLength = message.buffer?.byteLength ?? 0
    const cloned = structuredClone(message, { transfer }) as WorkerMessage
    queueMicrotask(() => {
      this.listeners.get('message')?.forEach((listener) => listener({
        data: {
          type: 'unsupported',
          requestId: cloned.requestId,
          reason: 'test',
        },
      }))
    })
  }

  terminate(): void {}
}

describe('worker GLB parse buffer ownership', () => {
  afterEach(() => {
    configureGltfParseWorkerFactory(null)
  })

  it('keeps the caller buffer alive when the worker asks for a fallback parse', async () => {
    const worker = new TransferringWorker()
    configureGltfParseWorkerFactory(() => worker as unknown as Worker)
    const source = new Uint8Array([0x67, 0x6c, 0x54, 0x46]).buffer

    await expect(parseGltfWithWorker(source)).resolves.toBeNull()

    expect(worker.receivedByteLength).toBe(4)
    expect(source.byteLength).toBe(4)
  })
})
