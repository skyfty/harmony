import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ScenePackageCacheLifecycle,
  type ScenePackageCacheLifecycleHost,
} from '../src/scenePackageCacheLifecycle.ts';

type SharedStorage = {
  journal: string | null;
  managed: boolean;
  files: string[];
  clearCalls: number;
  failJournalWrite: boolean;
  failClear: boolean;
};

function createHost(storage: SharedStorage, runtimeId: string): ScenePackageCacheLifecycleHost {
  return {
    runtimeId,
    now: () => 1_234,
    readInvalidationJournal: () => storage.journal,
    writeInvalidationJournal: (value) => {
      if (storage.failJournalWrite) {
        throw new Error('storage unavailable');
      }
      storage.journal = value;
    },
    removeInvalidationJournal: () => {
      storage.journal = null;
    },
    clearCache: () => {
      storage.clearCalls += 1;
      if (storage.failClear) {
        throw new Error('file busy');
      }
      storage.files = [];
    },
    isManagedCacheInitialized: () => storage.managed,
    markManagedCacheInitialized: () => {
      storage.managed = true;
    },
  };
}

function createStorage(): SharedStorage {
  return {
    journal: null,
    managed: false,
    files: ['legacy.zip', 'legacy.zip.meta.json'],
    clearCalls: 0,
    failJournalWrite: false,
    failClear: false,
  };
}

test('clears legacy cache once before exposing the managed cache', () => {
  const storage = createStorage();
  const lifecycle = new ScenePackageCacheLifecycle(createHost(storage, 'runtime-a'));

  lifecycle.ensureReady();
  assert.deepEqual(storage.files, []);
  assert.equal(storage.managed, true);

  lifecycle.ensureReady();
  assert.equal(storage.clearCalls, 1);
});

test('keeps a completed update invalidation closed in the old runtime', () => {
  const storage = createStorage();
  storage.managed = true;
  storage.files = ['old.zip'];
  const oldRuntime = new ScenePackageCacheLifecycle(createHost(storage, 'old-runtime'));

  assert.deepEqual(oldRuntime.prepareForUpdate(), { marked: true, cleared: true });
  assert.deepEqual(storage.files, []);
  assert.notEqual(storage.journal, null);
  assert.throws(() => oldRuntime.ensureReady(), /更新|重新下载/);

  const newRuntime = new ScenePackageCacheLifecycle(createHost(storage, 'new-runtime'));
  newRuntime.ensureReady();
  assert.equal(storage.journal, null);
  newRuntime.ensureReady();
});

test('retains the durable barrier when cleanup fails and recovers in a new runtime', () => {
  const storage = createStorage();
  storage.managed = true;
  storage.files = ['old.zip'];
  const oldRuntime = new ScenePackageCacheLifecycle(createHost(storage, 'old-runtime'));

  storage.failClear = true;
  assert.deepEqual(oldRuntime.prepareForUpdate(), { marked: true, cleared: false });
  assert.deepEqual(storage.files, ['old.zip']);
  assert.notEqual(storage.journal, null);
  assert.throws(() => oldRuntime.ensureReady(), /失效|更新/);

  const blockedNewRuntime = new ScenePackageCacheLifecycle(createHost(storage, 'new-runtime'));
  assert.throws(() => blockedNewRuntime.ensureReady(), /尚未清理/);
  assert.deepEqual(storage.files, ['old.zip']);
  assert.notEqual(storage.journal, null);

  storage.failClear = false;
  blockedNewRuntime.ensureReady();
  assert.deepEqual(storage.files, []);
  assert.equal(storage.journal, null);
});

test('does not clear an update barrier when its journal cannot be persisted', () => {
  const storage = createStorage();
  storage.managed = true;
  storage.files = ['old.zip'];
  storage.failJournalWrite = true;
  const lifecycle = new ScenePackageCacheLifecycle(createHost(storage, 'old-runtime'));

  assert.throws(() => lifecycle.prepareForUpdate(), /storage unavailable/);
  assert.deepEqual(storage.files, ['old.zip']);
  assert.equal(storage.journal, null);
});
