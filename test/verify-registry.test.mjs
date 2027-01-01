import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { endpoint, validateArtifact, validateResponse, verifyTarget } from './verify-registry.mjs';

const targets = JSON.parse(await fs.readFile(new URL('./registry-targets.json', import.meta.url), 'utf8'));

test('registry targets cover the twelve SDKs and Presence without duplicate coordinates', () => {
  assert.equal(new Set(targets.map(x => x.sdk)).size, 16);
  assert.equal(new Set(targets.map(x => `${x.kind}:${x.package ?? x.repo}`)).size, targets.length);
  for (const target of targets) {
    assert.match(target.version, /^\d+\.\d+\.\d+(?:[a-zA-Z0-9.-]+)?$/);
    assert.equal(new URL(endpoint(target)).protocol, 'https:');
  }
});

test('metadata checks reject wrong versions and incomplete artifacts', () => {
  const npm = targets.find(x => x.kind === 'npm');
  assert.equal(validateResponse(npm, { name: npm.package, version: npm.version, dist: { tarball: 'url' } }), true);
  assert.equal(validateResponse(npm, { name: npm.package, version: '0.0.0', dist: { tarball: 'url' } }), false);
  const python = targets.find(x => x.kind === 'pypi');
  assert.equal(validateResponse(python, { info: { version: python.version }, urls: [{ packagetype: 'sdist' }] }), false);
  const github = targets.find(x => x.kind === 'github');
  assert.equal(validateResponse(github, { tag_name: `v${github.version}`, assets: [] }), false);
  const maven = targets.find(x => x.kind === 'maven');
  assert.equal(validateArtifact(maven, new TextEncoder().encode('<project><groupId>lol.veiled</groupId><artifactId>veiled-java</artifactId><version>1.0.0</version></project>')), true);
  assert.equal(validateArtifact(maven, new TextEncoder().encode('<project><version>0.0.0</version></project>')), false);
  assert.equal(validateArtifact(targets.find(x => x.kind === 'nuget'), new Uint8Array([80, 75])), false);
  const vsx = targets.find(x => x.kind === 'openvsx');
  assert.equal(validateResponse(vsx, { namespace: 'veiled-official', name: 'veiled-presence', version: vsx.version, files: { download: 'url' } }), true);
});

test('unavailable, network errors, and successful metadata remain distinct', async () => {
  const target = targets.find(x => x.kind === 'npm');
  assert.equal((await verifyTarget(target, async () => ({ status: 404 }))).status, 'unavailable');
  assert.equal((await verifyTarget(target, async () => ({ status: 503 }))).status, 'error');
  assert.equal((await verifyTarget(target, async () => { throw Error('offline'); })).status, 'error');
  const response = { ok: true, json: async () => ({ name: target.package, version: target.version, dist: { tarball: 'url' } }) };
  assert.equal((await verifyTarget(target, async () => response)).status, 'verified');
});
