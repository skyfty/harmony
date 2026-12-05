import assert from 'node:assert/strict'
import test from 'node:test'
import {
  HARMONY_PERF_LOG_PREFIX,
  createScenePerformanceProbe,
  formatHarmonyPerfLog,
  resolveHarmonyPerfDebugEnabled,
  summarizeNumericSamples,
} from '../common/utils/scenePerformanceProbe.ts'

test('enables Harmony performance logs from query or stored debug flag', () => {
  assert.equal(resolveHarmonyPerfDebugEnabled({ hash: '#/pages/scenery?harmonyPerf=1' }), true)
  assert.equal(resolveHarmonyPerfDebugEnabled({ search: '?harmonyPerfDebug=1' }), true)
  assert.equal(resolveHarmonyPerfDebugEnabled({ storedFlag: '1' }), true)
  assert.equal(resolveHarmonyPerfDebugEnabled({ hash: '#/pages/scenery?harmonyPerf=0' }), false)
})

test('formats every performance sample as one copyable string', () => {
  const message = formatHarmonyPerfLog({ schema: 'test', fps: 24 })
  assert.ok(message.startsWith(`${HARMONY_PERF_LOG_PREFIX} `))
  assert.equal(message.includes('\n'), false)
  assert.deepEqual(JSON.parse(message.slice(HARMONY_PERF_LOG_PREFIX.length + 1)), {
    schema: 'test',
    fps: 24,
  })
})

test('summarizes frame distributions without mutating the samples', () => {
  const samples = [8, 16, 24, 40]
  assert.deepEqual(summarizeNumericSamples(samples), {
    avg: 22,
    p50: 16,
    p95: 40,
    max: 40,
  })
  assert.deepEqual(samples, [8, 16, 24, 40])
})

test('flushes aggregate stages and async measurements as a parseable string', () => {
  let clock = 0
  const messages: string[] = []
  const probe = createScenePerformanceProbe({
    enabled: true,
    windowMs: 250,
    now: () => clock,
    log: (message) => messages.push(message),
  })

  probe.setContext({ moving: true, nodeCount: 120 })
  probe.increment('physicsSteps')
  probe.recordStage('render', 5)
  probe.recordEvent('physics.step', 12, { bodies: 8 })
  probe.finishFrame(0, { drawCalls: 20 })
  clock = 50
  probe.recordStage('render', 9)
  probe.finishFrame(50, { drawCalls: 24 })
  clock = 251
  probe.finishFrame(70, { drawCalls: 22 })

  assert.equal(messages.length, 1)
  const payload = JSON.parse(messages[0].slice(HARMONY_PERF_LOG_PREFIX.length + 1))
  assert.equal(payload.context.moving, true)
  assert.equal(payload.context.nodeCount, 120)
  assert.equal(payload.counters.physicsSteps, 1)
  assert.equal(payload.stagesMs.render.p95, 9)
  assert.equal(payload.async['physics.step'].count, 1)
  assert.equal(payload.async['physics.step'].details.bodies, 8)
  assert.equal(payload.lastFrame.drawCalls, 22)
})

test('disabled probes do not accumulate or log data', () => {
  const messages: string[] = []
  const probe = createScenePerformanceProbe({
    enabled: false,
    windowMs: 1,
    now: () => 10,
    log: (message) => messages.push(message),
  })
  probe.recordStage('render', 10)
  probe.recordEvent('physics.step', 12)
  probe.finishFrame(0, { drawCalls: 20 })
  probe.flush()
  assert.deepEqual(messages, [])
})
