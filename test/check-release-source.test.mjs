import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkSource } from './check-release-source.mjs';

test('release target checks reject version and package identity drift', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'veiled-source-test-'));
  try {
    const manifest = path.join(root, 'package.json');
    await fs.writeFile(manifest, JSON.stringify({ name: '@veiled-org/js', version: '2.1.1' }));
    await checkSource('veiled.js', root);
    await fs.writeFile(manifest, JSON.stringify({ name: '@veiled-org/js', version: '2.1.0' }));
    await assert.rejects(checkSource('veiled.js', root));
    await fs.writeFile(manifest, JSON.stringify({ name: 'wrong/package', version: '2.1.1' }));
    await assert.rejects(checkSource('veiled.js', root));
    await fs.writeFile(path.join(root, 'composer.json'), JSON.stringify({ name: 'wrong/package' }));
    await assert.rejects(checkSource('veiled-php', root));
    await assert.rejects(checkSource('unknown', root));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
