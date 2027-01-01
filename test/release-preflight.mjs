import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const matrix = JSON.parse(await fs.readFile(new URL('./sdk-matrix.json', import.meta.url), 'utf8'));
const targets = JSON.parse(await fs.readFile(new URL('./registry-targets.json', import.meta.url), 'utf8'));

export function assess(sdk, target, pr, tags) {
  const problems = [];
  if (pr.state !== 'OPEN') problems.push('PR is ' + pr.state);
  if (pr.headRefOid !== sdk.sha) problems.push('PR head differs from pinned commit');
  if (pr.mergeable !== 'MERGEABLE') problems.push('PR mergeability: ' + pr.mergeable);
  const checks = pr.statusCheckRollup || [];
  if (!checks.some(check => (check.conclusion || check.state) === 'SUCCESS')) problems.push('No successful CI checks reported');
  for (const check of checks) {
    const state = check.conclusion || check.state || check.status;
    if (!['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(state)) {
      problems.push('CI ' + (check.name || check.context || 'check') + ': ' + state);
    }
  }
  for (const version of new Set(target.map(item => item.version))) {
    if (tags.includes('v' + version)) problems.push('Tag already exists: v' + version);
  }
  return { sdk: sdk.name, pr: sdk.pr, head: pr.headRefOid, problems };
}

export const requiredSecrets = {
  'veiled.js': ['NPM_TOKEN'],
  'veiled.py': [],
  'veiled.rs': ['CARGO_REGISTRY_TOKEN'],
  'Veiled.Net': ['NUGET_API_KEY'],
  'veiled-java': ['MAVEN_CENTRAL_USERNAME', 'MAVEN_CENTRAL_PASSWORD', 'MAVEN_GPG_PRIVATE_KEY', 'MAVEN_GPG_PASSPHRASE'],
  'veiled.go': [],
  'veiled.cpp': [],
  'veiled.c': [],
  'veiled-php': [],
  'veiled.rb': ['RUBYGEMS_API_KEY'],
  'veiled.kt': ['MAVEN_CENTRAL_USERNAME', 'MAVEN_CENTRAL_PASSWORD', 'MAVEN_GPG_PRIVATE_KEY', 'MAVEN_GPG_PASSPHRASE'],
  'veiled_ex': ['HEX_API_KEY'],
};

export async function inspectCredentials(sdk, api = run) {
  const required = requiredSecrets[sdk.name];
  if (!required) throw new Error('Unknown credential policy');
  if (!required.length) return { required, repository: [], organization: 'not needed' };
  const { stdout } = await api('gh', ['api', '--paginate', 'repos/' + sdk.repo + '/actions/secrets', '--jq', '.secrets[].name']);
  const repository = stdout.split(/\r?\n/).filter(Boolean);
  return { required, repository, organization: 'unverified' };
}

export async function preflight(sdk, api = run) {
  const repo = sdk.repo;
  const { stdout: raw } = await api('gh', ['pr', 'view', String(sdk.pr), '--repo', repo,
    '--json', 'state,headRefOid,mergeable,statusCheckRollup']);
  const { stdout: tagList } = await api('gh', ['api', '--paginate', 'repos/' + repo + '/tags', '--jq', '.[].name']);
  const result = assess(sdk, targets.filter(target => target.repo === sdk.name),
    JSON.parse(raw), tagList.split(/\r?\n/).filter(Boolean));
  const credentials = await inspectCredentials(sdk, api);
  return { ...result, credentials: {
    required: credentials.required,
    repositoryConfigured: credentials.required.filter(name => credentials.repository.includes(name)),
    unverified: credentials.required.filter(name => !credentials.repository.includes(name)),
    organization: credentials.organization,
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selected = process.argv[2] ? matrix.filter(sdk => sdk.name === process.argv[2]) : matrix;
  if (!selected.length) throw new Error('Unknown SDK');
  const results = [];
  for (const sdk of selected) {
    try { results.push(await preflight(sdk)); }
    catch (error) { results.push({ sdk: sdk.name, problems: ['Unable to inspect GitHub: ' + error.message] }); }
  }
  console.log(JSON.stringify(results, null, 2));
  if (results.some(result => result.problems.length)) process.exitCode = 1;
}
