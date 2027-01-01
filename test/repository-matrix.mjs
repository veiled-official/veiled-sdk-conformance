import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const matrix = JSON.parse(await fs.readFile(new URL('./sdk-matrix.json', import.meta.url), 'utf8'));

test('release matrix declares twelve distinct official SDK repositories', () => {
  assert.equal(matrix.length, 12);
  assert.equal(new Set(matrix.map((sdk) => sdk.repo)).size, 12);
  assert.ok(matrix.every((sdk) => sdk.repo.startsWith('veiled-official/')));
});

test('all official SDK repositories expose their declared source layout', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'veiled-sdk-matrix-'));
  try {
    for (const sdk of matrix) {
      const destination = path.join(root, sdk.name);
      await run('git', ['clone', '--depth', '1', `https://github.com/${sdk.repo}.git`, destination], { timeout: 120000 });
      const files = new Set(await fs.readdir(destination));
      for (const glob of sdk.globs) {
        const exact = glob.startsWith('*') ? [...files].some((file) => file.endsWith(glob.slice(1))) : files.has(glob);
        assert.equal(exact, true, `${sdk.name} is missing ${glob}`);
      }
      const head = (await run('git', ['-C', destination, 'rev-parse', 'HEAD'])).stdout.trim();
      assert.match(head, /^[0-9a-f]{40}$/);
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
