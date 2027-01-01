import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { validateArtifact } from './verify-registry.mjs';

const run = promisify(execFile);
const targets = JSON.parse(await fs.readFile(new URL('./registry-targets.json', import.meta.url), 'utf8'));

export async function verifyInstall(target, options = {}) {
  const execute = options.run || run;
  const directory = await fs.mkdtemp(path.join(options.tempRoot || os.tmpdir(), 'veiled-install-'));
  const invoke = (command, args, extra = {}) => {
    const batch = process.platform === 'win32' && ['code', 'codium', 'mvn', 'composer', 'mix', 'gem'].includes(command);
    return execute(batch ? 'cmd.exe' : command, batch ? ['/d', '/c', command + '.cmd', ...args] : args, {
      cwd: directory, timeout: 300000, maxBuffer: 8 * 1024 * 1024, ...extra
    });
  };
  const write = (file, content) => fs.writeFile(path.join(directory, file), content);
  try {
    if (target.kind === 'npm') {
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const command = process.platform === 'win32' ? 'cmd.exe' : npm;
      const args = ['install', '--prefix', directory, '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org', target.package + '@' + target.version];
      await execute(command, process.platform === 'win32' ? ['/d', '/c', npm, ...args] : args, { timeout: 180000 });
      const manifest = JSON.parse(await fs.readFile(path.join(directory, 'node_modules', target.package, 'package.json'), 'utf8'));
      assert.equal(manifest.name, target.package);
      assert.equal(manifest.version, target.version);
      await execute(process.execPath, ['--input-type=module', '-e',
        "const m = await import(process.argv[1]); if (!m.Client || !m.REST) throw Error('Missing exports')",
        pathToFileURL(path.join(directory, 'node_modules', target.package, 'dist/index.js')).href], { timeout: 30000 });
    } else if (target.kind === 'pypi') {
      const python = options.python || process.env.PYTHON || 'python';
      const venv = path.join(directory, 'venv');
      await execute(python, ['-m', 'venv', venv], { timeout: 180000 });
      const executable = path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
      await execute(executable, ['-m', 'pip', 'install', '--index-url', 'https://pypi.org/simple', '--pre', target.package + '==' + target.version], { timeout: 180000 });
      await execute(executable, ['-c', 'import veiled, sys; assert veiled.__version__ == sys.argv[1]; assert veiled.Client', target.version], { timeout: 30000 });
    } else if (target.kind === 'cargo') {
      await fs.mkdir(path.join(directory, 'src'));
      await write('Cargo.toml', '[package]\nname = "veiled-install-probe"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\n' + target.package + ' = "=' + target.version + '"\n');
      await fs.writeFile(path.join(directory, 'src/main.rs'), 'fn main() { let _ = veiled_rs::VeiledCompatConfig::default(); }');
      await invoke('cargo', ['check'], { env: { ...process.env, CARGO_TARGET_DIR: path.join(directory, 'target') } });
    } else if (target.kind === 'go') {
      await write('go.mod', 'module contract-probe\n\ngo 1.23\n\nrequire ' + target.package + ' v' + target.version + '\n');
      await write('main.go', 'package main\nimport veiled "' + target.package + '"\nfunc main() { _ = veiled.NewClient("test") }\n');
      await invoke('go', ['mod', 'download', target.package + '@v' + target.version], {
        env: { ...process.env, GOPROXY: 'https://proxy.golang.org', GOMODCACHE: path.join(directory, 'modcache'), GOFLAGS: '-modcacherw' }
      });
      await invoke('go', ['build', '-mod=mod', './...'], {
        env: { ...process.env, GOPROXY: 'https://proxy.golang.org', GOMODCACHE: path.join(directory, 'modcache'), GOFLAGS: '-modcacherw' }
      });
    } else if (target.kind === 'nuget') {
      await write('probe.csproj', '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Library</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="' + target.package + '" Version="' + target.version + '" /></ItemGroup></Project>');
      await write('Probe.cs', target.sdk === 'Veiled.Net.DiscordCompat'
        ? 'public class Probe { public string Run() => Veiled.Net.DiscordCompat.VeiledDiscordCompat.GetGatewayUrl(); }'
        : 'public class Probe { public string Run() => Veiled.Net.VeiledRestClient.DefaultApiBase; }');
      await invoke('dotnet', ['build', '--source', 'https://api.nuget.org/v3/index.json'], {
        env: { ...process.env, NUGET_PACKAGES: path.join(directory, 'packages') }
      });
    } else if (target.kind === 'maven') {
      const [group, artifact] = target.package.split(':');
      await write('pom.xml', '<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>test</groupId><artifactId>probe</artifactId><version>1</version><dependencies><dependency><groupId>' + group + '</groupId><artifactId>' + artifact + '</artifactId><version>' + target.version + '</version></dependency></dependencies></project>');
      await invoke('mvn', ['-B', '-ntp', '-Dmaven.repo.local=' + path.join(directory, 'm2'),
        'dependency:build-classpath', '-Dmdep.outputFile=classpath.txt']);
      const classpath = (await fs.readFile(path.join(directory, 'classpath.txt'), 'utf8')).trim();
      const entry = artifact === 'veiled-java' ? 'lol/veiled/sdk/VeiledRestClient.class' : 'lol/veiled/kt/VeiledRestClient.class';
      const jar = classpath.split(path.delimiter).find(item => item.includes(artifact + '-' + target.version + '.jar'));
      assert.ok(jar, 'Missing SDK JAR');
      await invoke('jar', ['tf', jar]).then(result => assert.ok(result.stdout.split(/\r?\n/).includes(entry)));
    } else if (target.kind === 'rubygems') {
      const gemHome = path.join(directory, 'gems');
      await invoke('gem', ['install', target.package, '--version', target.version, '--install-dir', gemHome, '--no-document', '--source', 'https://rubygems.org']);
      await invoke('ruby', ['-rveiled', '-e', 'abort unless defined?(Veiled::RestClient)'], {
        env: { ...process.env, GEM_HOME: gemHome, GEM_PATH: gemHome }
      });
    } else if (target.kind === 'composer') {
      await write('composer.json', JSON.stringify({ require: { [target.package]: target.version } }));
      await invoke('composer', ['install', '--no-interaction', '--no-dev']);
      await fs.access(path.join(directory, 'vendor/autoload.php'));
    } else if (target.kind === 'hex') {
      await write('mix.exs', 'defmodule Probe.MixProject do\n use Mix.Project\n def project, do: [app: :probe, version: "0.1.0", deps: [{:' + target.package + ', "== ' + target.version + '"}]]\nend\n');
      await invoke('mix', ['deps.get']);
      await invoke('mix', ['compile']);
    } else if (target.kind === 'github' && ['veiled.c', 'veiled.cpp'].includes(target.sdk)) {
      assert.equal(process.platform, 'linux', 'Native release archives require Linux');
      assert.equal(process.arch, 'x64', 'Native release archives require x86-64');
      const response = await (options.fetch || fetch)('https://api.github.com/repos/veiled-official/' + target.repo + '/releases/tags/v' + target.version);
      assert.ok(response.ok, 'GitHub release unavailable');
      const release = await response.json();
      assert.equal(release.tag_name, 'v' + target.version);
      const name = target.assets[0].replaceAll('{version}', target.version);
      const download = async (assetName) => {
        const asset = release.assets.find(item => item.name === assetName);
        assert.ok(asset, 'Missing release asset ' + assetName);
        const result = await (options.fetch || fetch)(asset.browser_download_url);
        assert.ok(result.ok, 'Download failed');
        return Buffer.from(await result.arrayBuffer());
      };
      const archive = await download(name);
      const sums = (await download('SHA256SUMS.txt')).toString('utf8');
      const hash = createHash('sha256').update(archive).digest('hex');
      assert.ok(sums.split('\n').some(line => line.trim() === hash + '  ' + name), 'Checksum mismatch');
      await write(name, archive);
      const prefix = path.join(directory, 'prefix');
      await fs.mkdir(prefix);
      await invoke('tar', ['-xzf', path.join(directory, name), '-C', prefix, '--strip-components=' + (target.sdk === 'veiled.c' ? '1' : '0')]);
      await write('CMakeLists.txt', 'cmake_minimum_required(VERSION 3.16)\nproject(probe LANGUAGES ' + (target.sdk === 'veiled.c' ? 'C' : 'CXX') + ')\nfind_package(veiled CONFIG REQUIRED)\nadd_executable(probe main.' + (target.sdk === 'veiled.c' ? 'c' : 'cpp') + ')\ntarget_link_libraries(probe PRIVATE veiled::veiled)\n');
      await write(target.sdk === 'veiled.c' ? 'main.c' : 'main.cpp', target.sdk === 'veiled.c'
        ? '#include <veiled/veiled.h>\nint main(void) { return veiled_global_init(); }'
        : '#include <veiled/veiled.hpp>\nint main() { return 0; }');
      await invoke('cmake', ['-S', '.', '-B', 'build', '-DCMAKE_PREFIX_PATH=' + prefix]);
      await invoke('cmake', ['--build', 'build']);
    } else if (target.kind === 'vscode' || target.kind === 'openvsx') {
      const editor = options.editor || (target.kind === 'vscode' ? 'code' : 'codium');
      const extensions = path.join(directory, 'extensions');
      const profile = path.join(directory, 'profile');
      const id = 'veiled-official.veiled-presence';
      const args = ['--extensions-dir', extensions, '--user-data-dir', profile];
      await invoke(editor, [...args, '--install-extension', id + '@' + target.version, '--force']);
      const listed = await invoke(editor, [...args, '--list-extensions', '--show-versions']);
      assert.ok(listed.stdout.split(/\r?\n/).some(line => line.toLowerCase() === id + '@' + target.version));
    } else if (target.kind === 'github' && target.sdk === 'veiled-presence') {
      const fetcher = options.fetch || fetch;
      const response = await fetcher('https://api.github.com/repos/veiled-official/veiled-presence/releases/tags/v' + target.version);
      assert.ok(response.ok, 'GitHub release unavailable');
      const release = await response.json();
      assert.equal(release.tag_name, 'v' + target.version);
      const asset = release.assets.find(item => item.name === 'veiled-presence-' + target.version + '.vsix');
      assert.ok(asset, 'Missing Presence VSIX');
      const result = await fetcher(asset.browser_download_url);
      assert.ok(result.ok, 'VSIX download failed');
      const bytes = new Uint8Array(await result.arrayBuffer());
      assert.ok(validateArtifact({ kind: 'vscode', package: 'veiled-official.veiled-presence', version: target.version }, bytes), 'Invalid VSIX');
      const file = path.join(directory, asset.name);
      await fs.writeFile(file, bytes);
      const editor = options.editor || 'code';
      const args = ['--extensions-dir', path.join(directory, 'extensions'), '--user-data-dir', path.join(directory, 'profile')];
      await invoke(editor, [...args, '--install-extension', file, '--force']);
      const listed = await invoke(editor, [...args, '--list-extensions', '--show-versions']);
      assert.ok(listed.stdout.split(/\r?\n/).some(line => line.toLowerCase() === 'veiled-official.veiled-presence@' + target.version));
    } else if (target.kind === 'github') {
      throw new Error('Unsupported GitHub release artifact ' + target.sdk);
    } else {
      throw new Error('No clean-install verifier for ' + target.kind);
    }
    return { sdk: target.sdk, status: 'installed', version: target.version };
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sdk = process.argv[2];
  const target = targets.find(entry => entry.sdk === sdk);
  assert.ok(target, 'Usage: node test/verify-public-install.mjs SDK');
  console.log(JSON.stringify(await verifyInstall(target)));
}
