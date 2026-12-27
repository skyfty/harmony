import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const viewer = readFileSync(new URL('../components/SceneryViewer.vue', import.meta.url), 'utf8')

test('scenery runtime has no solver bridge entry points', () => {
  assert.doesNotMatch(viewer, /@harmony\/physics-(core|bridge)|createPhysicsBridge|PhysicsBridge/)
  assert.doesNotMatch(viewer, /syncSceneryPhysicsBridge|stepSceneryPhysicsBridge|disposeSceneryPhysicsBridge/)
})

test('WeChat applications no longer ship inert bridge factories', () => {
  assert.equal(existsSync(new URL('../../tour/src/pages/scenery/createSceneryPhysicsBridge.ts', import.meta.url)), false)
  assert.equal(existsSync(new URL('../../viewer/src/pages/scenery/createSceneryPhysicsBridge.ts', import.meta.url)), false)
  assert.doesNotMatch(readFileSync(new URL('../../tour/src/pages/scenery/index.vue', import.meta.url), 'utf8'), /physicsEngine|createPhysicsBridge/)
  assert.doesNotMatch(readFileSync(new URL('../../viewer/src/pages/scenery/index.vue', import.meta.url), 'utf8'), /physicsEngine|createPhysicsBridge/)
})
