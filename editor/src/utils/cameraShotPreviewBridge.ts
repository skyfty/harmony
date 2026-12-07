import type { CameraShotBehaviorParams } from '@schema/core'

export const CAMERA_SHOT_PREVIEW_EVENT = 'harmony:camera-shot-preview'

export type CameraShotPreviewCommand =
  | {
      type: 'play'
      params: CameraShotBehaviorParams
      timeSeconds?: number
    }
  | {
      type: 'pause'
    }
  | {
      type: 'resume'
    }
  | {
      type: 'seek'
      params: CameraShotBehaviorParams
      timeSeconds: number
    }
  | {
      type: 'stop'
      restore: boolean
    }

export function dispatchCameraShotPreview(command: CameraShotPreviewCommand): void {
  if (typeof window === 'undefined') {
    return
  }
  window.dispatchEvent(new CustomEvent<CameraShotPreviewCommand>(CAMERA_SHOT_PREVIEW_EVENT, {
    detail: command,
  }))
}

export function addCameraShotPreviewListener(
  listener: (command: CameraShotPreviewCommand) => void,
): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }
  const handle = (event: Event) => {
    const detail = (event as CustomEvent<CameraShotPreviewCommand>).detail
    if (detail) {
      listener(detail)
    }
  }
  window.addEventListener(CAMERA_SHOT_PREVIEW_EVENT, handle)
  return () => window.removeEventListener(CAMERA_SHOT_PREVIEW_EVENT, handle)
}
