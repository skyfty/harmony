import assert from 'node:assert/strict';
import test from 'node:test';

import {
  loadScenePackageZip,
  saveScenePackageZip,
} from '../src/scenePackageStorage.ts';

class FakeWxFileSystem {
  readonly directories = new Set<string>(['wxfile://usr']);
  readonly files = new Map<string, ArrayBuffer | string>();

  mkdirSync(path: string): void {
    this.directories.add(path);
  }

  readdirSync(path: string): string[] {
    if (!this.directories.has(path)) {
      throw new Error(`readdirSync:fail no such file or directory, ${path}`);
    }
    return [];
  }

  rmdirSync(path: string): void {
    this.directories.delete(path);
  }

  writeFileSync(path: string, data: ArrayBuffer | string): void {
    this.files.set(
      path,
      typeof data === 'string' ? data : data.slice(0),
    );
  }

  readFileSync(path: string, encoding?: string): ArrayBuffer | string {
    const value = this.files.get(path);
    if (value === undefined) {
      throw new Error(`readFileSync:fail no such file or directory, ${path}`);
    }
    if (encoding && typeof value === 'string') {
      return value;
    }
    return typeof value === 'string' ? value : value.slice(0);
  }

  statSync(path: string): { isDirectory: () => boolean; size?: number } {
    if (this.directories.has(path)) {
      return { isDirectory: () => true };
    }
    const value = this.files.get(path);
    if (value !== undefined) {
      return {
        isDirectory: () => false,
        size: typeof value === 'string' ? value.length : value.byteLength,
      };
    }
    throw new Error(`statSync:fail no such file or directory, ${path}`);
  }

  unlinkSync(path: string): void {
    if (!this.files.delete(path)) {
      throw new Error(`unlinkSync:fail no such file or directory, ${path}`);
    }
  }
}

test('a freshly imported project survives first-run cache initialization', async () => {
  const filesystem = new FakeWxFileSystem();
  const storage = new Map<string, unknown>();
  const originalWx = (globalThis as typeof globalThis & { wx?: unknown }).wx;
  (globalThis as typeof globalThis & { wx?: unknown }).wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getFileSystemManager: () => filesystem,
    getStorageSync: (key: string) => storage.get(key),
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
  };

  try {
    const source = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const pointer = await saveScenePackageZip(source, 'project-imported');

    assert.equal(pointer.kind, 'wxfs');
    assert.equal(storage.get('HARMONY_SCENE_PACKAGE_CACHE_MANAGED_V1'), '1');
    assert.equal(
      filesystem.files.has('wxfile://usr/harmony/scene-packages/project-imported.zip'),
      true,
    );

    const loaded = await loadScenePackageZip(pointer);
    assert.deepEqual(new Uint8Array(loaded), source);
  } finally {
    (globalThis as typeof globalThis & { wx?: unknown }).wx = originalWx;
  }
});
