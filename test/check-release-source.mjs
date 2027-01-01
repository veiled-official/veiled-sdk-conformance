import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const targets = JSON.parse(await fs.readFile(new URL('./registry-targets.json', import.meta.url), 'utf8'));

export async function checkSource(sdk, root) {
  const read = file => fs.readFile(path.join(root, file), 'utf8');
  const match = async (file, pattern) => {
    const value = (await read(file)).match(pattern)?.[1];
    assert.ok(value, sdk + ': missing version or identity in ' + file);
    return value;
  };
  const expected = targets.filter(target => target.repo === sdk && target.kind !== 'github' &&
    target.kind !== 'openvsx' && target.kind !== 'vscode');
  if (sdk === 'veiled.c' || sdk === 'veiled.cpp') {
    const version = await match('CMakeLists.txt', /\bVERSION\s+(\d+\.\d+\.\d+)/);
    assert.equal(targets.find(t => t.repo === sdk && t.kind === 'github')?.version, version);
    return;
  }
  if (sdk === 'veiled.go') {
    const module = await match('go.mod', /^module\s+(\S+)/m);
    assert.equal(expected[0]?.package, module);
    return;
  }
  if (sdk === 'veiled-php') {
    const pkg = JSON.parse(await read('composer.json'));
    assert.equal(expected[0]?.package, pkg.name);
    return;
  }
  const specs = {
    'veiled.js': ['package.json', /"version"\s*:\s*"([^"]+)"/],
    'veiled.py': ['src/veiled/_version.py', /__version__\s*=\s*"([^"]+)"/],
    'veiled.rs': ['Cargo.toml', /^version\s*=\s*"([^"]+)"/m],
    'Veiled.Net': ['src/Veiled.Net/Veiled.Net.csproj', /<Version>([^<]+)<\/Version>/],
    'veiled-java': ['pom.xml', /<version>([^<]+)<\/version>/],
    'veiled.rb': ['lib/veiled/version.rb', /VERSION\s*=\s*"([^"]+)"/],
    'veiled.kt': ['build.gradle.kts', /^version\s*=\s*"([^"]+)"/m],
    'veiled_ex': ['mix.exs', /@version\s*"([^"]+)"/],
  };
  const identities = {
    'veiled.js': async () => JSON.parse(await read('package.json')).name,
    'veiled.py': async () => await match('pyproject.toml', /^name\s*=\s*"([^"]+)"/m),
    'veiled.rs': async () => await match('Cargo.toml', /^name\s*=\s*"([^"]+)"/m),
    'Veiled.Net': async () => 'veiled.net',
    'veiled-java': async () => (await match('pom.xml', /<groupId>([^<]+)<\/groupId>/)) + ':' + (await match('pom.xml', /<artifactId>([^<]+)<\/artifactId>/)),
    'veiled.rb': async () => await match('veiled.gemspec', /spec\.name\s*=\s*"([^"]+)"/),
    'veiled.kt': async () => (await match('build.gradle.kts', /^group\s*=\s*"([^"]+)"/m)) + ':' + (await match('build.gradle.kts', /artifactId\s*=\s*"([^"]+)"/)),
    'veiled_ex': async () => await match('mix.exs', /name:\s*"([^"]+)"/),
  };
  const spec = specs[sdk];
  assert.ok(spec && expected.length, 'Missing source specification or target for ' + sdk);
  const identity = await identities[sdk]();
  assert.equal(expected[0].package, identity, sdk + ': registry package differs from source');
  const version = await match(...spec);
  for (const target of expected) assert.equal(target.version, version, sdk + ': registry version differs from source');
  if (sdk === 'Veiled.Net') {
    const compat = await match('compat/Veiled.Net.DiscordCompat/Veiled.Net.DiscordCompat.csproj', /<Version>([^<]+)<\/Version>/);
    assert.equal(compat, version, 'NuGet package versions differ');
    const packageId = async (file, fallback) => (await read(file)).match(/<PackageId>([^<]+)<\/PackageId>/)?.[1] ?? fallback;
    assert.equal((await packageId('src/Veiled.Net/Veiled.Net.csproj', 'Veiled.Net')).toLowerCase(), expected[0].package);
    assert.equal((await packageId('compat/Veiled.Net.DiscordCompat/Veiled.Net.DiscordCompat.csproj', 'Veiled.Net.DiscordCompat')).toLowerCase(), targets.find(t => t.sdk === 'Veiled.Net.DiscordCompat').package);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , sdk, root] = process.argv;
  assert.ok(sdk && root, 'Usage: node test/check-release-source.mjs SDK CHECKOUT');
  await checkSource(sdk, root);
  console.log(sdk + ': source version matches release targets');
}
