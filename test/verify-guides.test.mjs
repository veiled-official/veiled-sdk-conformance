import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyGuide } from './verify-guides.mjs';

test('guide checks distinguish missing, wrong and matching pages', async () => {
  const sdk = { name: 'veiled.js' };
  assert.equal((await verifyGuide(sdk, async () => ({ status: 404 }))).status, 'unavailable');
  assert.equal((await verifyGuide(sdk, async () => ({ ok: true, text: async () => '<title>Other</title>' }))).status, 'error');
  assert.equal((await verifyGuide(sdk, async () => ({ ok: true, text: async () => '<title>Veiled.js Guide</title>' }))).status, 'verified');
  assert.equal((await verifyGuide(sdk, async () => { throw Error('offline'); })).status, 'error');
});
