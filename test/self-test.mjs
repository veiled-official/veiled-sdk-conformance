import assert from 'node:assert/strict';
import test from 'node:test';
import { createConformanceServer } from '../server/conformance-server.mjs';

test('Conformance server exercises REST v10 + RateLimit + Governance endpoints', async () => {
  const srv = createConformanceServer();
  const { baseUrl, reportUrl } = await srv.start();
  const headers = { authorization: 'Bot 100001.test-secret', 'content-type': 'application/json', 'x-audit-log-reason': 'conformance' };
  try {
    assert.equal((await fetch(`${baseUrl}/users/@me`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/test/ratelimit`, { headers })).status, 429);
    assert.equal((await fetch(`${baseUrl}/test/ratelimit`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/12345678901234567890123`, { headers })).status, 400);

    const msg = await (await fetch(`${baseUrl}/channels/400001/messages`, { method: 'POST', headers, body: JSON.stringify({ content: 'hi' }) })).json();
    assert.ok(msg.id);
    assert.equal((await fetch(`${baseUrl}/channels/400001/messages/${msg.id}`, { method: 'PATCH', headers, body: JSON.stringify({ content: 'edited' }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/channels/400001/messages/${msg.id}`, { method: 'DELETE', headers })).status, 204);

    assert.equal((await fetch(`${baseUrl}/guilds/200001/members/300002`, { method: 'PUT', headers, body: JSON.stringify({ access_token: 'tok', nick: 'Alice' }) })).status, 201);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/members/300002`, { method: 'PATCH', headers, body: JSON.stringify({ flags: 4 }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/soundboard-sounds`, { method: 'POST', headers, body: JSON.stringify({ name: 'airhorn', volume: 0.5 }) })).status, 201);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/auto-moderation/rules`, { method: 'POST', headers, body: JSON.stringify({ name: 'No Spam' }) })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/audit-logs`, { headers })).status, 200);
    assert.equal((await fetch(`${baseUrl}/guilds/200001/prune`, { headers })).status, 200);

    const report = await (await fetch(reportUrl)).json();
    assert.ok(report.count >= 12, `Expected >=12 scenarios hit, got ${report.count}`);
  } finally {
    await srv.stop();
  }
});
