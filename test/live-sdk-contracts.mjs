import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createConformanceServer } from '../server/conformance-server.mjs';

const exec = promisify(execFile);

async function run(...args) {
  try {
    return await exec(...args);
  } catch (error) {
    const output = [error.stdout, error.stderr].filter(Boolean).join('\n').slice(-12000);
    if (output) error.message += '\n' + output;
    throw error;
  }
}
const matrix = JSON.parse(await fs.readFile(new URL('./sdk-matrix.json', import.meta.url), 'utf8'));
const probes = {
  javascript: { command: process.execPath, file: 'javascript.mjs' },
  python: { command: process.env.PYTHON || 'python', file: 'python.py' },
  go: { command: 'go', file: 'go.go', args: ['run'] },
  php: { command: 'php', file: 'php.php' },
  ruby: { command: 'ruby', file: 'ruby.rb' },
  elixir: { command: 'mix', file: 'elixir.exs', args: ['run', '--no-start'] },
  java: { command: 'java', file: 'JavaProbe.java', prepare: 'maven' },
  rust: { command: 'cargo', file: 'rust.rs', prepare: 'cargo' },
  dotnet: { command: 'dotnet', file: 'dotnet.cs', prepare: 'dotnet' },
  cpp: { command: 'g++', file: 'cpp.cpp', prepare: 'native' },
  c: { command: 'gcc', file: 'c.c', prepare: 'native' },
  kotlin: { command: process.env.GRADLE || 'gradle', file: 'KotlinProbe.kt', prepare: 'kotlin' },
};
const root = process.env.SDK_ROOT;
const names = process.env.SDK_NAMES?.split(',');
const required = process.env.REQUIRE_LIVE_SDK === '1';

async function prepare(probe, sdkDir, file, temp) {
  if (process.env.SDK_PACKAGED === '1' && probe.file === 'elixir.exs') {
    const source = path.join(temp, 'source');
    const archive = path.join(temp, 'source.tar');
    await fs.mkdir(source);
    await run('git', ['archive', '--format=tar', '-o', archive, 'HEAD'], { cwd: sdkDir });
    await run('tar', ['-xf', archive, '-C', source]);
    await run('mix', ['local.hex', '--force'], { cwd: source, timeout: 180000 });
    await run('mix', ['hex.build'], { cwd: source, timeout: 180000 });
    const unpack = path.join(temp, 'unpacked');
    await fs.mkdir(unpack);
    const contents = path.join(temp, 'hex-contents');
    await fs.mkdir(contents);
    const tarFile = (await fs.readdir(source)).find((name) => /^veiled-.*\.tar$/.test(name));
    assert.ok(tarFile, 'expected mix hex.build to produce a veiled-*.tar archive');
    await run('tar', ['-xf', path.join(source, tarFile), '-C', contents]);
    await run('tar', ['-xzf', path.join(contents, 'contents.tar.gz'), '-C', unpack]);
    const project = path.join(temp, 'project');
    await fs.mkdir(project);
    await fs.writeFile(path.join(project, 'mix.exs'), `defmodule Contract.MixProject do
  use Mix.Project
  def project, do: [app: :contract, version: "0.1.0", deps: [{:veiled, path: ${JSON.stringify(unpack.replaceAll('\\', '/'))}}]]
end
`);
    return { executable: 'mix', args: ['run', '--no-start', file], workingDir: project };
  }
  if (process.env.SDK_PACKAGED === '1' && probe.file === 'ruby.rb') {
    const gems = path.join(temp, 'gems');
    await fs.mkdir(gems);
    await run('gem', ['build', 'veiled.gemspec', '--output', path.join(temp, 'veiled.gem')], { cwd: sdkDir, timeout: 180000 });
    await run('gem', ['install', '--local', '--no-document', '--install-dir', gems, path.join(temp, 'veiled.gem')], { timeout: 180000 });
    const gemDir = (await fs.readdir(path.join(gems, 'gems'))).find((name) => name.startsWith('veiled-'));
    assert.ok(gemDir, 'expected gem install to produce a veiled-* directory');
    return { executable: 'ruby', args: ['-I', path.join(gems, 'gems', gemDir, 'lib'), file] };
  }
  if (process.env.SDK_PACKAGED === '1' && probe.file === 'php.php') {
    const archive = path.join(temp, 'source.tar');
    const source = path.join(temp, 'source');
    await fs.mkdir(source);
    await run('git', ['archive', '--format=tar', '-o', archive, 'HEAD'], { cwd: sdkDir });
    await run('tar', ['-xf', archive, '-C', source]);
    await run('composer', ['install', '--no-interaction', '--no-dev'], { cwd: source, timeout: 180000 });
    return { executable: 'php', args: [file], packageDir: source };
  }
  if (process.env.SDK_PACKAGED === '1' && probe.file === 'go.go') {
    const proxy = path.join(temp, 'proxy');
    const module = 'github.com/veiled-official/veiled.go';
    const versions = path.join(proxy, module, '@v');
    await fs.mkdir(versions, { recursive: true });
    await run('git', ['archive', '--format=zip', '--prefix=' + module + '@v0.1.0/',
      '-o', path.join(versions, 'v0.1.0.zip'), 'HEAD'], { cwd: sdkDir });
    await fs.copyFile(path.join(sdkDir, 'go.mod'), path.join(versions, 'v0.1.0.mod'));
    await fs.writeFile(path.join(versions, 'v0.1.0.info'), JSON.stringify({ Version: 'v0.1.0', Time: '2026-01-01T00:00:00Z' }));
    await fs.writeFile(path.join(temp, 'go.mod'), 'module contract-probe\n\ngo 1.23\n\nrequire ' + module + ' v0.1.0\n');
    return { executable: 'go', args: ['-C', temp, 'run', '-mod=mod', file], goProxy: proxy };
  }
  if (probe.prepare === 'native') {
    const cpp = probe.command === 'g++';
    const sources = cpp ? ['rest.cpp', 'gateway.cpp', 'ed25519.cpp'] : ['veiled.c', 'gateway.c', 'ed25519.c', 'compat_concord.c'];
    const binary = path.join(temp, 'probe');
    if (process.env.SDK_PACKAGED === '1' && process.platform === 'linux') {
      const build = path.join(temp, 'build');
      const prefix = path.join(temp, 'installed');
      const consumer = path.join(temp, 'consumer');
      await run('cmake', ['-S', sdkDir, '-B', build, '-DVEILED_BUILD_EXAMPLES=OFF', '-DVEILED_BUILD_TESTS=OFF', '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_INSTALL_PREFIX=' + prefix], { timeout: 180000 });
      await run('cmake', ['--build', build, '--parallel', '2'], { timeout: 180000 });
      await run('cmake', ['--install', build], { timeout: 180000 });
      await fs.mkdir(consumer);
      await fs.writeFile(path.join(consumer, 'CMakeLists.txt'), `cmake_minimum_required(VERSION 3.16)
project(probe LANGUAGES ${cpp ? 'CXX' : 'C'})
find_package(veiled 0.1 CONFIG REQUIRED)
add_executable(probe "${file}")
${cpp ? 'target_compile_features(probe PRIVATE cxx_std_20)' : 'target_compile_features(probe PRIVATE c_std_11)'}
target_link_libraries(probe PRIVATE veiled::veiled ZLIB::ZLIB)
set_target_properties(probe PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${temp.replaceAll('\\', '/')}")
`);
      const consumerBuild = path.join(temp, 'consumer-build');
      await run('cmake', ['-S', consumer, '-B', consumerBuild, '-DCMAKE_PREFIX_PATH=' + prefix], { timeout: 180000 });
      await run('cmake', ['--build', consumerBuild, '--parallel', '2'], { timeout: 180000 });
      return { executable: binary, args: [] };
    }
    await run(probe.command, [cpp ? '-std=c++20' : '-std=c11', '-I', path.join(sdkDir, 'include'),
      ...sources.map((source) => path.join(sdkDir, 'src', source)), file, '-lcurl', '-lz', '-lcrypto', '-lm', '-pthread', '-o', binary], { timeout: 180000 });
    return { executable: binary, args: [] };
  }
  if (probe.prepare === 'kotlin') {
    await fs.mkdir(path.join(temp, 'src/main/kotlin'), { recursive: true });
    await fs.copyFile(file, path.join(temp, 'src/main/kotlin/KotlinProbe.kt'));
    await fs.copyFile(new URL('./probes/GatewayContract.kt', import.meta.url), path.join(temp, 'src/main/kotlin/GatewayContract.kt'));
    const src = path.join(sdkDir, 'src/main/kotlin').replaceAll('\\', '/').replaceAll('"', '\\"');
    await fs.writeFile(path.join(temp, 'settings.gradle.kts'), 'rootProject.name = "veiled-probe"\n');
    let dependency = `kotlin { jvmToolchain(21); sourceSets["main"].kotlin.srcDir("${src}") }`;
    let repositories = 'mavenCentral()';
    if (process.env.SDK_PACKAGED === '1') {
      const repo = path.join(temp, 'maven');
      await run(process.env.GRADLE || 'gradle', ['publishToMavenLocal', '--no-daemon',
        '-Dmaven.repo.local=' + repo], { cwd: sdkDir, timeout: 300000 });
      dependency = 'kotlin { jvmToolchain(21) }\n dependencies { implementation("lol.veiled:veiled-kt:1.0.0") }';
      repositories = `maven { url = uri(${JSON.stringify(repo.replaceAll('\\', '/'))}) }; mavenCentral()`;
    }
    await fs.writeFile(path.join(temp, 'build.gradle.kts'), `plugins { kotlin("jvm") version "2.3.20"; application }\nrepositories { ${repositories} }\n${dependency}\napplication { mainClass.set("KotlinProbeKt") }\n`);
    return ['--no-daemon', '-p', temp, 'run'];
  }
  if (probe.prepare === 'maven') {
    let classpath = temp;
    if (process.env.SDK_PACKAGED === '1') {
      await run('mvn', ['-B', '-ntp', 'clean', 'package'], { cwd: sdkDir, timeout: 300000 });
      classpath = path.join(sdkDir, 'target/veiled-java-1.0.0.jar');
      await fs.access(classpath);
      await run('javac', ['-cp', classpath, '-d', temp, file], { cwd: sdkDir, timeout: 180000 });
      return ['--class-path', [temp, classpath].join(path.delimiter), 'JavaProbe'];
    }
    await run('javac', ['-d', temp, '-sourcepath', path.join(sdkDir, 'src/main/java'), file], { cwd: sdkDir, timeout: 180000 });
    return ['--class-path', classpath, 'JavaProbe'];
  }
  if (probe.prepare === 'cargo') {
    await fs.mkdir(path.join(temp, 'src'));
    await fs.copyFile(file, path.join(temp, 'src/main.rs'));
    let dependency = sdkDir;
    if (process.env.SDK_PACKAGED === '1') {
      const output = path.join(temp, 'crate');
      await fs.mkdir(output);
      await run('cargo', ['package', '--locked', '--allow-dirty', '--target-dir', output], { cwd: sdkDir, timeout: 300000 });
      await run('tar', ['-xzf', path.join(output, 'package/veiled-rs-0.1.0.crate'), '-C', output]);
      dependency = path.join(output, 'veiled-rs-0.1.0');
    }
    await fs.writeFile(path.join(temp, 'Cargo.toml'), `[package]\nname = "veiled-contract-probe"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\nveiled-rs = { path = ${JSON.stringify(dependency)} }\nreqwest = "0.12"\nserde_json = "1"\ntokio = { version = "1", features = ["macros", "rt-multi-thread"] }\n`);
    return ['run', '--quiet', '--manifest-path', path.join(temp, 'Cargo.toml')];
  }
  if (probe.prepare === 'dotnet') {
    await fs.copyFile(file, path.join(temp, 'Program.cs'));
    const project = path.join(sdkDir, 'src/Veiled.Net/Veiled.Net.csproj').replaceAll('&', '&amp;').replaceAll('"', '&quot;');
    let dependency = `<ProjectReference Include="${project}" />`;
    if (process.env.SDK_PACKAGED === '1') {
      const feed = path.join(temp, 'feed');
      await fs.mkdir(feed);
      await run('dotnet', ['pack', path.join(sdkDir, 'src/Veiled.Net/Veiled.Net.csproj'),
        '-c', 'Release', '-o', feed], { timeout: 180000 });
      await run('dotnet', ['pack', path.join(sdkDir, 'compat/Veiled.Net.DiscordCompat/Veiled.Net.DiscordCompat.csproj'),
        '-c', 'Release', '-o', feed], { timeout: 180000 });
      dependency = `<PackageReference Include="Veiled.Net" Version="1.0.0" /><PackageReference Include="Veiled.Net.DiscordCompat" Version="1.0.0" />`;
      await fs.writeFile(path.join(temp, 'NuGet.Config'), `<configuration><packageSources><clear /><add key="local" value="${feed.replaceAll('\\', '/').replaceAll('&', '&amp;').replaceAll('"', '&quot;')}" /><add key="nuget" value="https://api.nuget.org/v3/index.json" /></packageSources></configuration>`);
    }
    await fs.writeFile(path.join(temp, 'probe.csproj'), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable></PropertyGroup><ItemGroup>${dependency}</ItemGroup></Project>`);
    return ['run', '--project', path.join(temp, 'probe.csproj')];
  }
  return [...(probe.args || []), file];
}

test('every declared live probe has an implementation', () => {
  if (required) {
    assert.ok(root, 'SDK_ROOT is required for live CI');
    assert.ok(names?.length && names.every(Boolean), 'SDK_NAMES is required for live CI');
  }
  assert.equal(matrix.length, 12);
  assert.ok(matrix.every((sdk) => sdk.probe), 'Every SDK must declare a live probe');
  if (names) for (const name of names) assert.ok(matrix.some((sdk) => sdk.name === name && sdk.probe), `No live probe for ${name}`);
  for (const sdk of matrix.filter((entry) => entry.probe)) assert.ok(probes[sdk.probe], sdk.name);
  assert.equal(new Set(matrix.filter((entry) => entry.probe).map((entry) => entry.probe)).size,
    matrix.filter((entry) => entry.probe).length);
});

for (const sdk of matrix.filter((entry) => entry.probe && (!names || names.includes(entry.name)))) {
  test(`live SDK contract: ${sdk.name}`, { skip: !root && 'Set SDK_ROOT to the directory containing SDK checkouts' }, async () => {
    const sdkDir = path.resolve(root, sdk.name);
    await fs.access(sdkDir);
    const probe = probes[sdk.probe];
    const token = '100000001.abcdefghijklmnopqrstuvwxyz';
    const server = createConformanceServer({ token });
    const { baseUrl, port } = await server.start();
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'veiled-probe-'));
    try {
      const file = fileURLToPath(new URL(`./probes/${probe.file}`, import.meta.url));
      const prepared = await prepare(probe, sdkDir, file, temp);
      const command = Array.isArray(prepared) ? probe.command : prepared.executable;
      const args = Array.isArray(prepared) ? prepared : prepared.args;
      const shellCommand = process.platform === 'win32' && /\.bat$/i.test(command);
      await run(shellCommand ? 'cmd.exe' : command, shellCommand ? ['/d', '/c', command, ...args] : args, {
        cwd: prepared.workingDir || sdkDir,
        timeout: 600000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          ...process.env, SDK_DIR: sdkDir,
          ...(prepared.packageDir ? { SDK_PACKAGE_DIR: prepared.packageDir } : {}),
          ...(prepared.goProxy ? { GOPROXY: 'file://' + prepared.goProxy, GOSUMDB: 'off', GOFLAGS: '-modcacherw',
            GOMODCACHE: path.join(temp, 'go-mod-cache') } : {}),
          SERVER_URL: `http://127.0.0.1:${port}`,
          ...(probe.prepare === 'dotnet' ? { DOTNET_ROLL_FORWARD: 'Major',
            ...(process.env.SDK_PACKAGED === '1' ? { NUGET_PACKAGES: path.join(temp, 'nuget-packages') } : {}) } : {}),
          ...(probe.prepare === 'cargo' ? { CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR || path.join(temp, 'target'), CARGO_PROFILE_DEV_DEBUG: '0' } : {}),
          GATEWAY_URL: `ws://127.0.0.1:${port}/?v=10&encoding=json&compress=zlib-stream`, BOT_TOKEN: token,
          PYTHONPATH: process.env.SDK_PACKAGED === '1' ? '' :
            [path.join(sdkDir, 'src'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
        },
      });
      assert.ok(baseUrl.endsWith('/api/v10'));
      for (const scenario of ['auth', 'unauthorized', 'get_me', 'get_guild', 'get_channel', 'create_message', 'edit_message', 'delete_message', 'rate_limit_retry']) {
        assert.ok(server.hits.has(scenario), `${sdk.name} did not exercise ${scenario}`);
      }
      if (['go', 'java', 'dotnet', 'python', 'rust', 'php', 'ruby', 'kotlin', 'elixir'].includes(sdk.probe)) {
        for (const scenario of ['gateway_zlib_stream', 'gateway_identify', 'gateway_heartbeat', 'gateway_resume']) {
          assert.ok(server.hits.has(scenario), `${sdk.name} did not exercise ${scenario}`);
        }
      }
    } finally {
      await server.stop();
      await fs.rm(temp, { recursive: true, force: true });
    }
  });
}
