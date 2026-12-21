import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const viewerUrl = new URL('../components/SceneryViewer.vue', import.meta.url)

test('scene entry starts the render loop before scheduling optional warmup', async () => {
  const source = await readFile(viewerUrl, 'utf8')
  const initializeStart = source.indexOf('async function initializeRenderer(')
  const initializeEnd = source.indexOf('\nconst handleResize:', initializeStart)
  assert.ok(initializeStart >= 0 && initializeEnd > initializeStart)
  const initializeSource = source.slice(initializeStart, initializeEnd)

  const renderLoopStart = initializeSource.indexOf('startRenderLoop(result, renderer, scene, camera, controls')
  const warmupStart = initializeSource.indexOf('startPostEntrySceneWarmup(resourceCache, token)')
  assert.ok(renderLoopStart >= 0)
  assert.ok(warmupStart > renderLoopStart)
  assert.doesNotMatch(initializeSource, /warmCompleteSceneGpuBeforeRenderLoop|precompileModelInstanceGroup/)
  assert.doesNotMatch(initializeSource, /warmDeferredInstancedAssetsBeforeRenderLoop|warmLodAssetsBeforeRenderLoop/)
  assert.doesNotMatch(initializeSource, /warmSceneEntryLargeAssetBytes/)
})

test('large optional assets are admitted by the post-entry queue instead of blocking scene entry', async () => {
  const source = await readFile(viewerUrl, 'utf8')
  const requiredStart = source.indexOf('async function warmRuntimePrefabAssetsForSceneEntry(')
  const requiredEnd = source.indexOf('\nfunction collectSceneExternalAnimationAssetIds(', requiredStart)
  assert.ok(requiredStart >= 0 && requiredEnd > requiredStart)
  assert.doesNotMatch(
    source.slice(requiredStart, requiredEnd),
    /warmSceneEntryLargeAssetBytes|collectDeferredEntryLargeAssetPlan/,
  )

  const postEntryStart = source.indexOf('function startPostEntrySceneWarmup(')
  const postEntryEnd = source.indexOf('\nfunction updateLazyPlaceholders(', postEntryStart)
  assert.ok(postEntryStart >= 0 && postEntryEnd > postEntryStart)
  const postEntrySource = source.slice(postEntryStart, postEntryEnd)
  assert.match(postEntrySource, /collectDeferredEntryLargeAssetPlan/)
  assert.match(postEntrySource, /entry-large-asset:/)
})

test('required asset verification does not compile or render the whole scene', async () => {
  const source = await readFile(viewerUrl, 'utf8')
  const verifyStart = source.indexOf('function verifySceneRuntimeAssetsReadyForEntry(')
  const verifyEnd = source.indexOf('\nasync function warmSceneEntrySkinAssets(', verifyStart)
  assert.ok(verifyStart >= 0 && verifyEnd > verifyStart)
  const verifySource = source.slice(verifyStart, verifyEnd)
  assert.doesNotMatch(verifySource, /renderer\.(compile|compileAsync|render)\s*\(/)
})
