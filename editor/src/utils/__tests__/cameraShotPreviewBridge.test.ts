import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CAMERA_SHOT_PREVIEW_EVENT,
  addCameraShotPreviewListener,
  dispatchCameraShotPreview,
  type CameraShotPreviewCommand,
} from '@/utils/cameraShotPreviewBridge'
import { createDefaultCameraShotBehaviorParams } from '@schema/behaviors/cameraShotRuntime'

class TestCustomEvent {
  type: string
  detail: unknown

  constructor(type: string, options?: { detail?: unknown }) {
    this.type = type
    this.detail = options?.detail
  }
}

function createTestWindow() {
  const listeners = new Map<string, Set<(event: Event) => void>>()
  return {
    addEventListener(type: string, listener: (event: Event) => void) {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type: string, listener: (event: Event) => void) {
      listeners.get(type)?.delete(listener)
    },
    dispatchEvent(event: Event) {
      listeners.get(event.type)?.forEach((listener) => listener(event))
      return true
    },
  }
}

describe('Camera Shot preview bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('forwards typed playback commands and unsubscribes cleanly', () => {
    const targetWindow = createTestWindow()
    vi.stubGlobal('window', targetWindow)
    vi.stubGlobal('CustomEvent', TestCustomEvent)
    const commands: CameraShotPreviewCommand[] = []
    const unsubscribe = addCameraShotPreviewListener((command) => {
      commands.push(command)
    })

    const params = createDefaultCameraShotBehaviorParams()
    dispatchCameraShotPreview({ type: 'play', params, timeSeconds: 0.5 })
    dispatchCameraShotPreview({ type: 'pause' })
    dispatchCameraShotPreview({ type: 'seek', params, timeSeconds: 1.25 })
    dispatchCameraShotPreview({ type: 'stop', restore: true })

    expect(commands.map((command) => command.type)).toEqual(['play', 'pause', 'seek', 'stop'])
    expect((commands[0] as Extract<CameraShotPreviewCommand, { type: 'play' }>).timeSeconds).toBe(0.5)
    expect((commands[2] as Extract<CameraShotPreviewCommand, { type: 'seek' }>).timeSeconds).toBe(1.25)

    unsubscribe()
    dispatchCameraShotPreview({ type: 'pause' })
    expect(commands).toHaveLength(4)
    expect(CAMERA_SHOT_PREVIEW_EVENT).toBe('harmony:camera-shot-preview')
  })
})
