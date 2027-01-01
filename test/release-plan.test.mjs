import test from 'node:test';
import assert from 'node:assert/strict';
import { releasePlan } from './release-plan.mjs';

const sha = 'a'.repeat(40);
const sdk = { name: 'veiled.js', repo: 'veiled-official/veiled.js', sha };
const pr = { state: 'MERGED', mergeCommit: { oid: sha } };

test('release plan requires merged and pinned default head', () => {
  assert.ok(releasePlan(sdk, ['2.1.1'], { ...pr, state: 'OPEN' }, [], sha).problems.length);
  assert.ok(releasePlan(sdk, ['2.1.1'], pr, [], 'b'.repeat(40)).problems.length);
  assert.ok(releasePlan({ ...sdk, sha: 'b'.repeat(40) }, ['2.1.1'], pr, [], sha).problems.length);
});

test('release plan rejects existing tags and inconsistent versions', () => {
  assert.ok(releasePlan(sdk, ['2.1.1'], pr, ['v2.1.1'], sha).problems.length);
  assert.ok(releasePlan(sdk, ['2.1.1', '2.1.2'], pr, [], sha).problems.length);
});

test('plans are data and distinguish release events from tag events', () => {
  assert.deepEqual(releasePlan(sdk, ['2.1.1'], pr, [], sha).command.slice(0, 3), ['gh', 'release', 'create']);
  assert.deepEqual(releasePlan({ ...sdk, name: 'veiled.rs' }, ['0.1.0'], pr, [], sha).command.slice(0, 5), ['git', '-C', '<SDK_CHECKOUT>', 'push', 'https://github.com/veiled-official/veiled.js.git']);
});
