import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { verifyInstall } from './verify-public-install.mjs';

test('npm installation checks exact package identity and removes its temporary directory', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'install-test-'));
  try {
    const target = { sdk: 'veiled.js', kind: 'npm', package: '@veiled-org/js', version: '2.1.1' };
    const calls = [];
    const run = async (command, args) => {
      calls.push([command, args]);
      if (args.includes('install')) {
        const directory = args[args.indexOf('--prefix') + 1];
        const pkg = path.join(directory, 'node_modules', target.package);
        await fs.mkdir(pkg, { recursive: true });
        await fs.writeFile(path.join(pkg, 'package.json'), JSON.stringify({ name: target.package, version: target.version }));
      }
    };
    assert.equal((await verifyInstall(target, { run, tempRoot: root })).status, 'installed');
    assert.equal(calls.length, 2);
    assert.deepEqual(await fs.readdir(root), []);
    await assert.rejects(verifyInstall({ ...target, kind: 'unknown' }, { run, tempRoot: root }));
    assert.deepEqual(await fs.readdir(root), []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('registry probes generate isolated exact-version manifests', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'install-test-'));
  try {
    for (const target of [
      { sdk: 'veiled.go', kind: 'go', package: 'github.com/veiled-official/veiled.go', version: '0.1.0' },
      { sdk: 'veiled.rs', kind: 'cargo', package: 'veiled-rs', version: '0.1.0' },
      { sdk: 'veiled_ex', kind: 'hex', package: 'veiled', version: '0.2.0' },
    ]) {
      const run = async (command, args, options) => {
        const file = { go: 'go.mod', cargo: 'Cargo.toml', hex: 'mix.exs' }[target.kind];
        const manifest = await fs.readFile(path.join(options.cwd, file), 'utf8');
        assert.ok(manifest.includes(target.version));
        assert.ok(manifest.includes(String.fromCharCode(10)));
        return { stdout: '' };
      };
      assert.equal((await verifyInstall(target, { run, tempRoot: root })).status, 'installed');
      assert.deepEqual(await fs.readdir(root), []);
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
