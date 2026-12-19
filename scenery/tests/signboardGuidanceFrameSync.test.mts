import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const viewerUrl = new URL('../components/SceneryViewer.vue', import.meta.url)

test('signboard guidance follows every rendered camera frame instead of throttled overlay sync', async () => {
  const source = await readFile(viewerUrl, 'utf8')
  const frameStart = source.indexOf(
    'const shouldSyncOverlayUi = shouldRunOverlaySync(cameraFrameSnapshot);',
  )
  assert.ok(frameStart >= 0)

  const throttledStart = source.indexOf('if (shouldSyncOverlayUi) {', frameStart)
  assert.ok(throttledStart > frameStart)
  const throttledEnd = source.indexOf('}', throttledStart)
  assert.ok(throttledEnd > throttledStart)
  const throttledBlock = source.slice(throttledStart, throttledEnd + 1)

  assert.doesNotMatch(throttledBlock, /syncSceneSignboardsWithReference/)
  assert.doesNotMatch(throttledBlock, /resolvePunchBadgeReference/)

  const signboardSync = source.indexOf(
    'syncSceneSignboardsWithReference(overlayReference);',
    throttledEnd,
  )
  const performanceStage = source.indexOf(
    "markPerformanceStage('behaviorAndOverlayPlacement')",
    throttledEnd,
  )
  assert.ok(signboardSync > frameStart)
  assert.ok(performanceStage > signboardSync)
})
