import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSpecs } from './verify-live-spec.mjs';

test('OpenAPI comparison detects operation and schema drift regardless of key order', () => {
  const a = { paths: { '/a': { get: { x: 1, y: 2 }, post: {} } }, components: { schemas: {} } };
  const b = { paths: { '/a': { get: { y: 2, x: 1 }, delete: {} } }, components: { schemas: { User: {} } } };
  assert.deepEqual(compareSpecs(a, b), {
    missing: ['delete /a'], extra: ['post /a'], changed: [], sections: ['components'],
  });
  b.paths['/a'].get.x = 2;
  assert.deepEqual(compareSpecs(a, b).changed, ['get /a']);
});
