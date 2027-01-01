import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
const matrix = JSON.parse(await fs.readFile(new URL('./sdk-matrix.json', import.meta.url), 'utf8'));
const targets = JSON.parse(await fs.readFile(new URL('./registry-targets.json', import.meta.url), 'utf8'));

export function releasePlan(sdk, versions, pr, tags, defaultHead) {
  const problems = [];
  const unique = [...new Set(versions)];
  if (unique.length !== 1 || !/^[0-9]+\.[0-9]+\.[0-9]+(?:a[0-9]+)?$/.test(unique[0] || '')) {
    problems.push('Expected one valid release version');
  }
  if (pr.state !== 'MERGED' || !/^[a-f0-9]{40}$/.test(pr.mergeCommit?.oid || '')) {
    problems.push('PR must be merged and have a merge commit');
  }
  const sha = pr.mergeCommit?.oid;
  if (sha !== sdk.sha) problems.push('Pin and retest the merged commit');
  if (defaultHead !== sha) problems.push('Default branch must point at the reviewed merge commit');
  const tag = 'v' + unique[0];
  if (tags.includes(tag)) problems.push('Tag already exists');
  if (problems.length) return { sdk: sdk.name, problems };
  const command = ['veiled.js', 'veiled.py'].includes(sdk.name)
    ? ['gh', 'release', 'create', tag, '--repo', sdk.repo, '--target', sha, '--title', tag, '--notes', 'SDK release ' + tag]
    : ['git', '-C', '<SDK_CHECKOUT>', 'push', 'https://github.com/' + sdk.repo + '.git', sha + ':refs/tags/' + tag];
  const fetch = ['veiled.js', 'veiled.py'].includes(sdk.name) ? undefined : ['git', '-C', '<SDK_CHECKOUT>', 'fetch', 'https://github.com/' + sdk.repo + '.git', sha];
  return { sdk: sdk.name, problems, fetch, command };
}

async function inspect(sdk) {
  const { stdout: raw } = await run('gh', ['pr', 'view', String(sdk.pr), '--repo', sdk.repo, '--json', 'state,mergeCommit']);
  const { stdout: tags } = await run('gh', ['api', '--paginate', 'repos/' + sdk.repo + '/tags', '--jq', '.[].name']);
  const { stdout: head } = await run('gh', ['api', 'repos/' + sdk.repo + '/commits/HEAD', '--jq', '.sha']);
  return releasePlan(sdk, targets.filter(t => t.repo === sdk.name).map(t => t.version),
    JSON.parse(raw), tags.split(/\r?\n/).filter(Boolean), head.trim());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selected = process.argv[2] ? matrix.filter(s => s.name === process.argv[2]) : matrix;
  if (!selected.length) throw new Error('Unknown SDK');
  const plans = [];
  for (const sdk of selected) {
    try { plans.push(await inspect(sdk)); }
    catch (error) { plans.push({ sdk: sdk.name, problems: ['GitHub inspection failed: ' + error.message] }); }
  }
  console.log(JSON.stringify(plans, null, 2));
  if (plans.some(p => p.problems.length)) process.exitCode = 1;
}
