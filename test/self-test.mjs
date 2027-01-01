import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createConformanceServer } from '../server/conformance-server.mjs';

const execFileAsync = promisify(execFile);

test('Conformance server exercises REST v10 + RateLimit + Pagination + Interactions + Governance endpoints', async () => {
  const srv = createConformanceServer();
  const { baseUrl, reportUrl } = await srv.start();
  const headers = { authorization: 'Bot 100001.test-secret', 'content-type': 'application/json', 'x-audit-log-reason': 'conformance' };
  try {
    assert.equal((await fetch(`${baseUrl}/users/@me`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/users/@me`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/test/ratelimit`, { headers })).status, 429);
    assert.equal((await fetch(`${baseUrl}/test/ratelimit`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/12345678901234567890123`, { headers })).status, 400);

    // Roles & channels (including 64-bit permission bitfield string)
    const roles = await (await fetch(`${baseUrl}/guilds/200001/roles`, { headers })).json();
    assert.ok(Array.isArray(roles) && roles.length >= 1);
    const createdRole = await (await fetch(`${baseUrl}/guilds/200001/roles`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Moderator', permissions: '1099511627775' }),
    })).json();
    assert.equal(createdRole.permissions, '1099511627775');

    assert.equal((await fetch(`${baseUrl}/guilds/200001/channels`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/channels`, { method: 'POST', headers, body: JSON.stringify({ name: 'alerts', type: 0 }) })).status, 201);

    // Message CRUD + pagination
    const msg1 = await (await fetch(`${baseUrl}/channels/400001/messages`, { method: 'POST', headers, body: JSON.stringify({ content: 'first' }) })).json();
    const msg2 = await (await fetch(`${baseUrl}/channels/400001/messages`, { method: 'POST', headers, body: JSON.stringify({ content: 'second' }) })).json();
    assert.ok(msg1.id && msg2.id);

    const fetched = await (await fetch(`${baseUrl}/channels/400001/messages/${msg1.id}`, { headers })).json();
    assert.equal(fetched.content, 'first');

    const page = await (await fetch(`${baseUrl}/channels/400001/messages?limit=1&before=${msg2.id}`, { headers })).json();
    assert.equal(page.length, 1);
    assert.equal(page[0].id, msg1.id);

    assert.equal((await fetch(`${baseUrl}/channels/400001/messages/${msg1.id}`, { method: 'PATCH', headers, body: JSON.stringify({ content: 'edited' }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/channels/400001/messages/${msg1.id}`, { method: 'DELETE', headers })).status, 204);

    // Interactions ack/defer/edit/@original
    assert.equal((await fetch(`${baseUrl}/interactions/777001/tok_abc/callback`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 4, data: { content: 'ack' } }),
    })).status, 204);
    const orig = await (await fetch(`${baseUrl}/webhooks/100001/tok_abc/messages/@original`, { headers })).json();
    assert.equal(orig.content, 'ack');
    const editedOrig = await (await fetch(`${baseUrl}/webhooks/100001/tok_abc/messages/@original`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ content: 'updated-ack' }),
    })).json();
    assert.equal(editedOrig.content, 'updated-ack');
    assert.equal((await fetch(`${baseUrl}/webhooks/100001/tok_abc/messages/@original`, { method: 'DELETE', headers })).status, 204);

    // Governance & member endpoints
    assert.equal((await fetch(`${baseUrl}/guilds/200001/members/300002`, { method: 'PUT', headers, body: JSON.stringify({ access_token: 'tok', nick: 'Alice' }) })).status, 201);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/members/300002`, { method: 'PATCH', headers, body: JSON.stringify({ flags: 4 }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/soundboard-sounds`, { method: 'POST', headers, body: JSON.stringify({ name: 'airhorn', volume: 0.5 }) })).status, 201);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/auto-moderation/rules`, { method: 'POST', headers, body: JSON.stringify({ name: 'No Spam' }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/audit-logs`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/prune`, { headers })).status, 200);

    const report = await (await fetch(reportUrl)).json();
    assert.ok(report.count >= 20, `Expected >=20 scenarios hit, got ${report.count}`);
  } finally {
    await srv.stop();
  }
});

test('Importing conformance-server.mjs via node -e with its path in argv[1] does not auto-start twice', async () => {
  const serverPath = fileURLToPath(new URL('../server/conformance-server.mjs', import.meta.url));
  const script = [
    "import { pathToFileURL } from 'node:url';",
    'const mod = await import(pathToFileURL(process.argv[1]).href);',
    'const srv = mod.createConformanceServer({ port: 0 });',
    'const info = await srv.start();',
    'const res = await fetch(`http://127.0.0.1:${info.port}/health`);',
    'if (res.status !== 200) throw new Error(`unexpected ${res.status}`);',
    'await srv.stop();',
    'console.log("eval-import-ok");',
  ].join(' ');
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', script, serverPath], {
    env: { ...process.env, PORT: '0' },
    timeout: 10000,
  });
  assert.match(stdout, /eval-import-ok/);
});
