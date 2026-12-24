import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveAppCleanupTarget } from '../bootstrap.mjs';

test('cleans only the selected Tour platform output', () => {
  assert.equal(resolveAppCleanupTarget('tour', 'h5', 'build'), 'dist/build/h5');
  assert.equal(resolveAppCleanupTarget('tour', 'mp-weixin', 'dev'), 'dist/dev/mp-weixin');
});

test('cleans concrete Viewer platform outputs without guessing for generic mp builds', () => {
  assert.equal(resolveAppCleanupTarget('viewer', 'h5', 'build'), 'dist/build/h5');
  assert.equal(resolveAppCleanupTarget('viewer', 'mp-weixin', 'build'), 'dist/build/mp-weixin');
  assert.equal(resolveAppCleanupTarget('viewer', 'mp', 'build'), undefined);
});

test('keeps whole-dist cleanup for builds without a platform-owned output', () => {
  assert.equal(resolveAppCleanupTarget('editor'), undefined);
  assert.equal(resolveAppCleanupTarget('exhibition'), undefined);
  assert.equal(resolveAppCleanupTarget('tour', 'shared', 'build'), undefined);
});
