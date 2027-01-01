#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createConformanceServer } from '../server/conformance-server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFORMANCE_DIR = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(CONFORMANCE_DIR, 'server', 'conformance-server.mjs');
const MATRIX_PATH = path.join(CONFORMANCE_DIR, 'test', 'sdk-matrix.json');
const CONTRACT_PATH = path.join(CONFORMANCE_DIR, 'test', 'behavioral-contract.json');

function parseArgs(argv) {
  const args = { sdk: null, sdkDir: null, report: null, list: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--sdk') args.sdk = argv[++i];
    else if (a === '--sdk-dir') args.sdkDir = argv[++i];
    else if (a === '--report') args.report = argv[++i];
    else if (a === '--list') args.list = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: node runners/run-sdk.mjs --sdk <name> [--sdk-dir <dir>] [--report <file.json>]');
      console.log('       node runners/run-sdk.mjs --list');
      process.exit(0);
    }
  }
  return args;
}

function runShellCommand(command, cwd, env) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const isWin = process.platform === 'win32';
    const child = isWin
      ? spawn('powershell.exe', ['-NoProfile', '-Command', command], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn('bash', ['-euo', 'pipefail', '-c', command], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stdout += text;
      process.stdout.write(text);
    });
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stderr += text;
      process.stderr.write(text);
    });
    child.on('error', (err) => {
      resolve({
        command,
        exitCode: 1,
        durationMs: Date.now() - startedAt,
        error: err.message,
        stdoutTail: stdout.slice(-2000),
        stderrTail: stderr.slice(-2000),
      });
    });
    child.on('close', (code) => {
      resolve({
        command,
        exitCode: code ?? 1,
        durationMs: Date.now() - startedAt,
        stdoutTail: stdout.slice(-2000),
        stderrTail: stderr.slice(-2000),
      });
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const matrix = JSON.parse(await fs.readFile(MATRIX_PATH, 'utf8'));
  const contract = JSON.parse(await fs.readFile(CONTRACT_PATH, 'utf8'));

  if (args.list) {
    for (const entry of matrix) {
      console.log(`${entry.name.padEnd(14)} ${entry.language.padEnd(12)} ${entry.repo.padEnd(32)} [${entry.runner.serverMode}]`);
    }
    return;
  }

  if (!args.sdk) {
    console.error('Error: --sdk <name> is required. Use --list to see supported SDKs.');
    process.exit(2);
  }

  const sdk = matrix.find((entry) => entry.name === args.sdk || entry.language.toLowerCase() === args.sdk.toLowerCase());
  if (!sdk) {
    console.error(`Error: Unknown SDK "${args.sdk}". Supported: ${matrix.map((m) => m.name).join(', ')}`);
    process.exit(2);
  }

  const sdkDir = path.resolve(args.sdkDir || path.join(CONFORMANCE_DIR, '..', sdk.name));
  try {
    const stat = await fs.stat(sdkDir);
    if (!stat.isDirectory()) throw new Error('Not a directory');
  } catch {
    console.error(`Error: SDK checkout directory not found at ${sdkDir}`);
    process.exit(2);
  }

  const token = '100001.test-secret';
  const srv = createConformanceServer({ token, port: 0 });
  const info = await srv.start();
  const startedAt = new Date().toISOString();
  const t0 = Date.now();

  const env = {
    ...process.env,
    VEILED_CONFORMANCE_DIR: CONFORMANCE_DIR,
    VEILED_CONFORMANCE_SERVER: SERVER_PATH,
    VEILED_CONFORMANCE_BASE_URL: info.baseUrl,
    VEILED_CONFORMANCE_GATEWAY_URL: info.gatewayUrl,
    VEILED_CONFORMANCE_GATEWAY_JSON_URL: info.gatewayJsonUrl,
    VEILED_CONFORMANCE_REPORT_URL: info.reportUrl,
    VEILED_CONFORMANCE_CONTROL_URL: info.controlUrl,
    VEILED_CONFORMANCE_PORT: String(info.port),
    VEILED_CONFORMANCE_TOKEN: token,
  };

  console.log(`\n=== Running Behavioral Conformance: ${sdk.name} (${sdk.language}) ===`);
  console.log(`SDK directory:       ${sdkDir}`);
  console.log(`Conformance server:  ${info.baseUrl}`);
  console.log(`Gateway (zlib):      ${info.gatewayUrl}`);
  console.log(`Server mode:         ${sdk.runner.serverMode}\n`);

  const stepResults = [];
  let passed = true;

  try {
    for (const command of sdk.runner.commands) {
      console.log(`$ ${command}`);
      const res = await runShellCommand(command, sdkDir, env);
      stepResults.push(res);
      if (res.exitCode !== 0) {
        passed = false;
        break;
      }
    }

    const serverReport = await (await fetch(info.reportUrl)).json();
    const hitSet = new Set(serverReport.scenarios);
    const contractCoverage = contract.areas.map((area) => ({
      id: area.id,
      name: area.name,
      category: area.category,
      hitScenarios: area.scenarios.filter((s) => hitSet.has(s)),
      expectedScenarios: area.scenarios,
      observedOnRunnerServer: area.scenarios.some((s) => hitSet.has(s)),
    }));

    const report = {
      sdk: sdk.name,
      language: sdk.language,
      repo: sdk.repo,
      serverMode: sdk.runner.serverMode,
      passed,
      startedAt,
      durationMs: Date.now() - t0,
      steps: stepResults.map(({ command, exitCode, durationMs }) => ({ command, exitCode, durationMs })),
      runnerServerScenarios: serverReport.scenarios,
      runnerServerScenarioCount: serverReport.count,
      contractAreasTotal: contract.areas.length,
      contractAreasObservedOnRunnerServer: contractCoverage.filter((c) => c.observedOnRunnerServer).length,
      contractCoverage,
    };

    if (args.report) {
      await fs.mkdir(path.dirname(path.resolve(args.report)), { recursive: true });
      await fs.writeFile(path.resolve(args.report), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }

    console.log('\n=== Conformance Summary ===');
    console.log(`SDK:      ${sdk.name} (${sdk.language})`);
    console.log(`Status:   ${passed ? 'PASS' : 'FAIL'}`);
    console.log(`Duration: ${report.durationMs}ms`);
    console.log(`Runner-server scenarios hit: ${report.runnerServerScenarioCount} (${report.contractAreasObservedOnRunnerServer}/${report.contractAreasTotal} contract areas)`);
    if (sdk.runner.serverMode === 'sibling-spawn') {
      console.log('Note: This SDK spawns its own local conformance-server.mjs process from ../veiled-sdk-conformance.');
    }

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    await srv.stop();
  }
}

await main();
