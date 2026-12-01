export const SKIN_SELECTION_READY_TIMEOUT_MS = 8000

export function shouldWaitForSkinSelection(
  skinsReady: boolean | undefined,
  gateTimedOut: boolean,
): boolean {
  return skinsReady === false && !gateTimedOut
}
