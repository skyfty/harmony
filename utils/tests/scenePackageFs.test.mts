import assert from 'node:assert/strict';
import test from 'node:test';

import { clearScenePackageCacheSync } from '../src/scenePackageFs.ts';

class FakeWxFileSystem {
  readonly directories = new Set<string>(['/user', '/user/harmony', '/user/other']);
  readonly files = new Map<string, string>([
    ['/user/harmony/scene-packages/a.zip', 'a'],
    ['/user/harmony/scene-packages/a.zip.meta.json', '{}'],
    ['/user/harmony/scene-packages/orphan.tmp', 'tmp'],
    ['/user/harmony/scene-packages/nested/b.zip', 'b'],
    ['/user/harmony/unrelated.txt', 'keep'],
    ['/user/other/settings.json', '{}'],
  ]);
  failUnlinkFor: string | null = null;

  statSync(path: string): { isDirectory: () => boolean } {
    if (this.directories.has(path)) {
      return { isDirectory: () => true };
    }
    if (this.files.has(path)) {
      return { isDirectory: () => false };
    }
    throw new Error(`statSync:fail no such file or directory, ${path}`);
  }

  readdirSync(path: string): string[] {
    if (!this.directories.has(path)) {
      throw new Error(`readdirSync:fail no such file or directory, ${path}`);
    }
    const prefix = `${path}/`;
    const children = new Set<string>();
    for (const entry of [...this.directories, ...this.files.keys()]) {
      if (!entry.startsWith(prefix)) {
        continue;
      }
      children.add(entry.slice(prefix.length).split('/')[0]);
    }
    return [...children];
  }

  rmdirSync(path: string): void {
    if (!this.directories.has(path)) {
      throw new Error(`rmdirSync:fail no such file or directory, ${path}`);
    }
    if (this.readdirSync(path).length) {
      throw new Error(`rmdirSync:fail directory not empty, ${path}`);
    }
    this.directories.delete(path);
  }

  unlinkSync(path: string): void {
    if (this.failUnlinkFor === path) {
      throw new Error(`unlinkSync:fail permission denied, ${path}`);
    }
    if (!this.files.delete(path)) {
      throw new Error(`unlinkSync:fail no such file or directory, ${path}`);
    }
  }
}

function installWx(filesystem: FakeWxFileSystem): void {
  (globalThis as typeof globalThis & { wx?: unknown }).wx = {
    env: { USER_DATA_PATH: '/user' },
    getFileSystemManager: () => filesystem,
  };
}

test('removes every scene package artifact without touching neighboring data', () => {
  const filesystem = new FakeWxFileSystem();
  filesystem.directories.add('/user/harmony/scene-packages');
  filesystem.directories.add('/user/harmony/scene-packages/nested');
  installWx(filesystem);

  clearScenePackageCacheSync();

  assert.equal(filesystem.directories.has('/user/harmony/scene-packages'), false);
  assert.deepEqual(
    [...filesystem.files.keys()].sort(),
    ['/user/harmony/unrelated.txt', '/user/other/settings.json'],
  );
});

test('throws when a cached package cannot be removed', () => {
  const filesystem = new FakeWxFileSystem();
  filesystem.directories.add('/user/harmony/scene-packages');
  filesystem.directories.add('/user/harmony/scene-packages/nested');
  filesystem.failUnlinkFor = '/user/harmony/scene-packages/orphan.tmp';
  installWx(filesystem);

  assert.throws(() => clearScenePackageCacheSync(), /permission denied/);
  assert.equal(filesystem.files.has('/user/harmony/scene-packages/orphan.tmp'), true);
});
