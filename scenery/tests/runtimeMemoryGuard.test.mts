import assert from 'node:assert/strict'
import test from 'node:test'

import {
  registerRuntimeMemoryWarning,
  unregisterRuntimeMemoryWarning,
  type RuntimeMemoryWarningEvent,
} from '../common/utils/runtimeMemoryWarning.ts'

type MemoryWarningListener = (event: RuntimeMemoryWarningEvent) => void

test('reports unsupported when onMemoryWarning throws', () => {
  const registered = registerRuntimeMemoryWarning({
    onMemoryWarning() {
      throw new Error("method 'uni.onMemoryWarning' not supported")
    },
  }, () => {})

  assert.equal(registered, false)
})

test('does not call onMemoryWarning when canIUse reports it unsupported', () => {
  let registrationCount = 0
  const registered = registerRuntimeMemoryWarning({
    canIUse: () => false,
    onMemoryWarning() {
      registrationCount += 1
    },
  }, () => {})

  assert.equal(registrationCount, 0)
  assert.equal(registered, false)
})

test('skips the compatibility facade in web runtimes before invoking its unsupported API', () => {
  let registrationCount = 0
  const registered = registerRuntimeMemoryWarning({
    getSystemInfoSync: () => ({ uniPlatform: 'web', platform: 'windows' }),
    canIUse: () => true,
    onMemoryWarning() {
      registrationCount += 1
    },
  }, () => {})

  assert.equal(registrationCount, 0)
  assert.equal(registered, false)
})

test('registers and removes a supported memory warning listener', () => {
  let registered: MemoryWarningListener | null = null
  let removed: MemoryWarningListener | null = null
  const host = {
    canIUse: () => true,
    onMemoryWarning(listener: MemoryWarningListener) {
      registered = listener
    },
    offMemoryWarning(listener: MemoryWarningListener) {
      removed = listener
    },
  }
  const listener: MemoryWarningListener = () => {}

  assert.equal(registerRuntimeMemoryWarning(host, listener), true)
  assert.equal(registered, listener)

  unregisterRuntimeMemoryWarning(host, listener)
  assert.equal(removed, listener)
})

test('cleanup tolerates unsupported offMemoryWarning facades', () => {
  const host = {
    offMemoryWarning() {
      throw new Error("method 'uni.offMemoryWarning' not supported")
    },
  }
  const listener: MemoryWarningListener = () => {}

  assert.doesNotThrow(() => unregisterRuntimeMemoryWarning(host, listener))
})
