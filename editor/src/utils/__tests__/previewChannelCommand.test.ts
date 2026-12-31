import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  requestScenePreviewCommand,
  type ScenePreviewCommandMethod,
} from '@/utils/previewChannel'

const channels: BroadcastChannel[] = []

function createPeerChannel(): BroadcastChannel {
  const peer = new BroadcastChannel('harmony-scene-preview')
  channels.push(peer)
  return peer
}

function closePeerChannels(): void {
  channels.splice(0).forEach((channel) => channel.close())
}

describe('Preview command channel', () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: globalThis,
    })
  })

  afterEach(() => {
    closePeerChannels()
  })

  afterAll(() => {
    closePeerChannels()
    Reflect.deleteProperty(globalThis, 'window')
  })

  it('rejects commands outside the allowlist', async () => {
    await expect(requestScenePreviewCommand('preview.unsafe' as ScenePreviewCommandMethod))
      .rejects.toThrow('Unsupported Preview command')
  })

  it('times out when no Preview client responds', async () => {
    await expect(requestScenePreviewCommand('preview.get_performance', { action: 'snapshot' }, 100))
      .resolves.toBeNull()
  })

  it('resolves a typed Preview response', async () => {
    const peer = createPeerChannel()
    peer.onmessage = (event) => {
      if (event.data?.type !== 'command-request') {
        return
      }
      peer.postMessage({
        type: 'command-response',
        requestId: event.data.requestId,
        result: { ok: true },
      })
    }

    await expect(requestScenePreviewCommand('preview.control', { action: 'pause' }, 1000))
      .resolves.toEqual({ ok: true })
  })

  it('propagates a Preview command error', async () => {
    const peer = createPeerChannel()
    peer.onmessage = (event) => {
      if (event.data?.type !== 'command-request') {
        return
      }
      peer.postMessage({
        type: 'command-response',
        requestId: event.data.requestId,
        error: 'Preview rejected the command',
      })
    }

    await expect(requestScenePreviewCommand('preview.screenshot', {}, 1000))
      .rejects.toThrow('Preview rejected the command')
  })

})
