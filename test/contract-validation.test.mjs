import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

const OPENAPI_PATH = new URL('../spec/bot-v10.openapi.json', import.meta.url);
const GATEWAY_PATH = new URL('../spec/gateway-v10.schema.json', import.meta.url);
const SERVER_PATH = new URL('../server/conformance-server.mjs', import.meta.url);
const CONTRACT_PATH = new URL('./behavioral-contract.json', import.meta.url);
const MATRIX_PATH = new URL('./sdk-matrix.json', import.meta.url);

const VALID_HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

function resolveJsonPointer(root, pointer) {
  if (!pointer.startsWith('#/')) return undefined;
  const parts = pointer.slice(2).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur = root;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object' || !(part in cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function collectRefs(node, found = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, found);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === '$ref' && typeof v === 'string') found.push(v);
      else collectRefs(v, found);
    }
  }
  return found;
}

function normalizeRouteTemplate(route) {
  return route.replace(/\{[^}]+\}/g, '{}');
}

test('spec/bot-v10.openapi.json is valid OpenAPI 3.1 with 95 paths, 162 operations, valid responses, and zero broken $refs', async () => {
  const spec = JSON.parse(await fs.readFile(OPENAPI_PATH, 'utf8'));

  assert.match(spec.openapi, /^3\.1\.\d+$/, 'Expected OpenAPI 3.1.x');
  assert.equal(typeof spec.info?.title, 'string');
  assert.ok(spec.info.title.length > 0);
  assert.equal(typeof spec.info?.version, 'string');
  assert.ok(Array.isArray(spec.servers) && spec.servers.length >= 1);
  assert.ok(spec.components?.securitySchemes?.BotToken, 'BotToken security scheme must be defined');
  assert.ok(spec.paths && typeof spec.paths === 'object');

  const pathEntries = Object.entries(spec.paths);
  assert.equal(pathEntries.length, 95, `Expected 95 paths, got ${pathEntries.length}`);

  let operationCount = 0;
  const operationIds = new Set();

  for (const [pathKey, pathItem] of pathEntries) {
    assert.ok(pathKey.startsWith('/api/v10/'), `Path must start with /api/v10/: ${pathKey}`);
    const placeholders = [...pathKey.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);

    const methods = Object.keys(pathItem).filter((k) => !['summary', 'description', 'servers', 'parameters'].includes(k));
    assert.ok(methods.length > 0, `Path ${pathKey} has no operations`);

    for (const method of methods) {
      assert.ok(VALID_HTTP_METHODS.has(method), `Invalid HTTP method "${method}" on ${pathKey}`);
      const op = pathItem[method];
      operationCount += 1;

      assert.equal(typeof op.operationId, 'string', `Missing operationId on ${method.toUpperCase()} ${pathKey}`);
      assert.ok(!operationIds.has(op.operationId), `Duplicate operationId: ${op.operationId}`);
      operationIds.add(op.operationId);

      assert.equal(typeof op.summary, 'string', `Missing summary on ${method.toUpperCase()} ${pathKey}`);
      assert.ok(op.responses && typeof op.responses === 'object', `Missing responses on ${method.toUpperCase()} ${pathKey}`);

      const statusCodes = Object.keys(op.responses);
      assert.ok(statusCodes.length > 0, `Empty responses on ${method.toUpperCase()} ${pathKey}`);
      assert.ok(statusCodes.some((c) => /^2\d\d$/.test(c)), `No 2xx response on ${method.toUpperCase()} ${pathKey}`);
      for (const code of statusCodes) {
        assert.match(code, /^([1-5]\d\d|default)$/, `Invalid response status code "${code}" on ${method.toUpperCase()} ${pathKey}`);
        assert.equal(typeof op.responses[code]?.description, 'string', `Missing description for ${code} on ${method.toUpperCase()} ${pathKey}`);
      }

      // Check path parameters cover all {placeholders}
      const declaredPathParams = new Set(
        [...(pathItem.parameters || []), ...(op.parameters || [])]
          .filter((p) => p.in === 'path')
          .map((p) => p.name),
      );
      for (const placeholder of placeholders) {
        assert.ok(
          declaredPathParams.has(placeholder),
          `Path parameter {${placeholder}} missing from ${method.toUpperCase()} ${pathKey}`,
        );
      }
    }
  }

  assert.equal(operationCount, 162, `Expected 162 operations, got ${operationCount}`);

  // Verify every $ref resolves cleanly
  const refs = collectRefs(spec);
  for (const ref of refs) {
    assert.ok(resolveJsonPointer(spec, ref) !== undefined, `Broken $ref in OpenAPI spec: ${ref}`);
  }
});

test('spec/gateway-v10.schema.json defines canonical Gateway v10 opcodes, close codes, intents, and dispatch events', async () => {
  const schema = JSON.parse(await fs.readFile(GATEWAY_PATH, 'utf8'));

  assert.equal(schema.version, 10);
  assert.match(schema.url, /^wss:\/\//);
  assert.deepEqual(schema.encodings, ['json', 'etf']);
  assert.deepEqual(schema.compressions, ['zlib-stream']);

  const requiredOpcodes = {
    DISPATCH: 0,
    HEARTBEAT: 1,
    IDENTIFY: 2,
    PRESENCE_UPDATE: 3,
    VOICE_STATE_UPDATE: 4,
    RESUME: 6,
    RECONNECT: 7,
    REQUEST_GUILD_MEMBERS: 8,
    INVALID_SESSION: 9,
    HELLO: 10,
    HEARTBEAT_ACK: 11,
  };
  for (const [name, code] of Object.entries(requiredOpcodes)) {
    assert.equal(schema.opcodes[name], code, `Opcode ${name} should be ${code}`);
  }
  const opValues = Object.values(schema.opcodes);
  assert.equal(new Set(opValues).size, opValues.length, 'Opcode values must be unique');

  // Close codes must be valid 4xxx values and unique
  const closeValues = Object.values(schema.closeCodes);
  assert.ok(closeValues.length >= 10);
  assert.equal(new Set(closeValues).size, closeValues.length, 'Close code values must be unique');
  for (const [name, code] of Object.entries(schema.closeCodes)) {
    assert.ok(Number.isInteger(code) && code >= 4000 && code < 5000, `Invalid close code ${name}: ${code}`);
  }

  // Intents must all be distinct powers of 2
  const intentValues = Object.values(schema.intents);
  assert.ok(intentValues.length >= 15);
  assert.equal(new Set(intentValues).size, intentValues.length, 'Intent bit values must be unique');
  for (const [name, bit] of Object.entries(schema.intents)) {
    assert.ok(Number.isInteger(bit) && bit > 0 && (bit & (bit - 1)) === 0, `Intent ${name} (${bit}) must be a power of 2`);
  }

  // Dispatch events
  assert.ok(Array.isArray(schema.dispatchEvents) && schema.dispatchEvents.length >= 20);
  assert.equal(new Set(schema.dispatchEvents).size, schema.dispatchEvents.length, 'Dispatch events must be unique');
  for (const ev of ['READY', 'RESUMED', 'MESSAGE_CREATE', 'INTERACTION_CREATE', 'GUILD_MEMBERS_CHUNK']) {
    assert.ok(schema.dispatchEvents.includes(ev), `Missing required dispatch event ${ev}`);
  }
  for (const ev of schema.dispatchEvents) {
    assert.match(ev, /^[A-Z][A-Z0-9_]+$/, `Dispatch event must be UPPER_SNAKE_CASE: ${ev}`);
  }
});

test('every REST v10 endpoint implemented in server/conformance-server.mjs is declared in spec/bot-v10.openapi.json', async () => {
  const spec = JSON.parse(await fs.readFile(OPENAPI_PATH, 'utf8'));
  const serverSource = await fs.readFile(SERVER_PATH, 'utf8');

  const specByNormPath = new Map();
  for (const [p, item] of Object.entries(spec.paths)) {
    const methods = new Set(Object.keys(item).filter((k) => VALID_HTTP_METHODS.has(k)));
    specByNormPath.set(normalizeRouteTemplate(p), { path: p, methods });
  }

  // Routes intentionally outside botRoutePolicy.ts (synthetic test harness route
  // and unauthenticated token-based webhook execution route).
  const HARNESS_ALLOWLIST = new Set([
    'GET /api/v10/test/ratelimit',
    'POST /api/v10/webhooks/{}/{}',
  ]);

  // Explicit manifest of every /api/v10 route implemented in conformance-server.mjs
  const serverRoutes = [
    ['GET', '/api/v10/users/@me'],
    ['PATCH', '/api/v10/users/@me'],
    ['GET', '/api/v10/guilds/{guild_id}'],
    ['GET', '/api/v10/guilds/{guild_id}/roles'],
    ['POST', '/api/v10/guilds/{guild_id}/roles'],
    ['GET', '/api/v10/guilds/{guild_id}/channels'],
    ['POST', '/api/v10/guilds/{guild_id}/channels'],
    ['GET', '/api/v10/channels/{channel_id}'],
    ['GET', '/api/v10/channels/{channel_id}/messages'],
    ['POST', '/api/v10/channels/{channel_id}/messages'],
    ['GET', '/api/v10/channels/{channel_id}/messages/{message_id}'],
    ['PATCH', '/api/v10/channels/{channel_id}/messages/{message_id}'],
    ['DELETE', '/api/v10/channels/{channel_id}/messages/{message_id}'],
    ['POST', '/api/v10/interactions/{interaction_id}/{interaction_token}/callback'],
    ['GET', '/api/v10/webhooks/{application_id}/{interaction_token}/messages/@original'],
    ['PATCH', '/api/v10/webhooks/{application_id}/{interaction_token}/messages/@original'],
    ['DELETE', '/api/v10/webhooks/{application_id}/{interaction_token}/messages/@original'],
    ['GET', '/api/v10/channels/{channel_id}/polls/{message_id}/answers/{answer_id}'],
    ['POST', '/api/v10/channels/{channel_id}/polls/{message_id}/expire'],
    ['POST', '/api/v10/applications/{application_id}/commands'],
    ['PUT', '/api/v10/applications/{application_id}/commands'],
    ['PUT', '/api/v10/applications/{application_id}/guilds/{guild_id}/commands/{command_id}/permissions'],
    ['PUT', '/api/v10/guilds/{guild_id}/members/{user_id}'],
    ['PATCH', '/api/v10/guilds/{guild_id}/members/{user_id}'],
    ['POST', '/api/v10/guilds/{guild_id}/bulk-ban'],
    ['GET', '/api/v10/guilds/{guild_id}/prune'],
    ['POST', '/api/v10/guilds/{guild_id}/prune'],
    ['GET', '/api/v10/soundboard-default-sounds'],
    ['GET', '/api/v10/guilds/{guild_id}/soundboard-sounds'],
    ['POST', '/api/v10/guilds/{guild_id}/soundboard-sounds'],
    ['POST', '/api/v10/channels/{channel_id}/send-soundboard-sound'],
    ['POST', '/api/v10/guilds/{guild_id}/auto-moderation/rules'],
    ['GET', '/api/v10/guilds/{guild_id}/auto-moderation/rules'],
    ['GET', '/api/v10/guilds/{guild_id}/audit-logs'],
    ['POST', '/api/v10/stage-instances'],
    ['POST', '/api/v10/channels/{channel_id}/webhooks'],
    ['POST', '/api/v10/webhooks/{webhook_id}/{webhook_token}'],
    ['PUT', '/api/v10/applications/{application_id}/role-connections/metadata'],
    ['POST', '/api/v10/applications/{application_id}/entitlements'],
  ];

  for (const [method, route] of serverRoutes) {
    const norm = normalizeRouteTemplate(route);
    const key = `${method} ${norm}`;
    if (HARNESS_ALLOWLIST.has(key)) continue;
    const entry = specByNormPath.get(norm);
    assert.ok(entry, `Server route ${method} ${route} is not declared in spec/bot-v10.openapi.json`);
    assert.ok(
      entry.methods.has(method.toLowerCase()),
      `Method ${method} for ${route} is not declared on OpenAPI path ${entry.path}`,
    );
  }

  // Static check: ensure no undeclared literal '/api/v10/...' route slipped into conformance-server.mjs
  const literalMatches = [...serverSource.matchAll(/p === '(\/api\/v10\/[^']+)'/g)].map((m) => m[1]);
  for (const literalPath of literalMatches) {
    const templatized = literalPath
      .replace(/\/(100001|200001|300002|400001|910001)\b/g, '/{}')
      .replace(/\/wh_tok_1\b/g, '/{}');
    if (literalPath === '/api/v10/test/ratelimit' || templatized === '/api/v10/webhooks/{}/{}') continue;
    assert.ok(
      specByNormPath.has(templatized),
      `Literal route ${literalPath} (normalized: ${templatized}) in conformance-server.mjs is missing from OpenAPI spec`,
    );
  }
});

test('behavioral-contract.json defines all 18 required contract areas and sdk-matrix.json covers all 12 SDKs', async () => {
  const contract = JSON.parse(await fs.readFile(CONTRACT_PATH, 'utf8'));
  const matrix = JSON.parse(await fs.readFile(MATRIX_PATH, 'utf8'));

  assert.equal(contract.areas.length, 18, 'Behavioral contract must define exactly 18 areas');
  const ids = new Set(contract.areas.map((a) => a.id));
  assert.equal(ids.size, 18, 'Behavioral contract area IDs must be unique');
  for (let i = 1; i <= 18; i += 1) {
    const id = `B${String(i).padStart(2, '0')}`;
    assert.ok(ids.has(id), `Missing contract area ${id}`);
  }

  assert.equal(matrix.length, 12, 'SDK matrix must cover all 12 official SDKs');
  for (const sdk of matrix) {
    assert.ok(sdk.name && sdk.repo && sdk.language && sdk.runner, `Incomplete SDK matrix entry: ${JSON.stringify(sdk)}`);
    assert.ok(Array.isArray(sdk.runner.commands) && sdk.runner.commands.length > 0, `${sdk.name} must define executable runner commands`);
  }
});
