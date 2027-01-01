import assert from 'node:assert/strict';
import test from 'node:test';
import { assess, preflight, inspectCredentials } from './release-preflight.mjs';

const sdk = { name: 'example', repo: 'org/example', sha: 'abc', pr: 3 };
const target = [{ version: '1.2.3' }];
const pr = { state: 'OPEN', headRefOid: 'abc', mergeable: 'MERGEABLE', statusCheckRollup: [{ name: 'test', conclusion: 'SUCCESS' }] };

test('preflight detects stale heads, failed checks, conflicts and existing tags', () => {
  assert.deepEqual(assess(sdk, target, pr, []).problems, []);
  const result = assess(sdk, target, { ...pr, headRefOid: 'def', mergeable: 'CONFLICTING',
    statusCheckRollup: [{ name: 'test', conclusion: 'FAILURE' }] }, ['v1.2.3']);
  assert.equal(result.problems.length, 5);
  assert.ok(assess(sdk, target, { ...pr, statusCheckRollup: [] }, []).problems.length);
});

test('preflight reads paginated tags and propagates API errors', async () => {
  const candidate = { name: 'veiled.c', repo: 'veiled-official/veiled.c', sha: 'abc', pr: 1 };
  const api = async (_, args) => ({ stdout: args[0] === 'pr' ? JSON.stringify(pr) : 'v0.1.0\nother-tag\n' });
  assert.deepEqual((await preflight(candidate, api)).problems, ['Tag already exists: v0.1.0']);
  await assert.rejects(preflight(sdk, async () => { throw Error('offline'); }));
});

test('credential inspection reports names only and preserves unknown organization scope', async () => {
  const result = await inspectCredentials({ name: 'veiled.js', repo: 'veiled-official/veiled.js' },
    async () => ({ stdout: 'NPM_TOKEN\n' }));
  assert.deepEqual(result.required, ['NPM_TOKEN']);
  assert.deepEqual(result.repository, ['NPM_TOKEN']);
  assert.equal(result.organization, 'unverified');
  await assert.rejects(inspectCredentials({ name: 'unknown' }));
});
