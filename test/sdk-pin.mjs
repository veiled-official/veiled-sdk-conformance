import assert from 'node:assert/strict';
import fs from 'node:fs';

const matrix = JSON.parse(fs.readFileSync(new URL('./sdk-matrix.json', import.meta.url), 'utf8'));
assert.equal(matrix.length, 12);
assert.equal(new Set(matrix.map((sdk) => sdk.name)).size, 12);
assert.equal(new Set(matrix.map((sdk) => sdk.repo)).size, 12);
for (const sdk of matrix) {
  assert.equal(sdk.repo, `veiled-official/${sdk.name}`);
  assert.match(sdk.sha, /^[0-9a-f]{40}$/);
  assert.ok(Number.isInteger(sdk.pr) && sdk.pr > 0);
}

if (process.argv[2]) {
  const sdk = matrix.find((entry) => entry.name === process.argv[2]);
  assert.ok(sdk, `Unknown SDK ${process.argv[2]}`);
  if (process.argv[3]) assert.equal(process.argv[3], sdk.sha, 'Checkout does not match pinned SDK SHA');
  process.stdout.write(sdk.sha + '\n');
}
