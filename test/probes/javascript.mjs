import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { REST, VeiledApiError } = await import(pathToFileURL(path.join(process.env.SDK_PACKAGE_DIR || process.env.SDK_DIR, 'dist/index.js')));
const rest = new REST({ apiUrl: process.env.SERVER_URL }).setToken(process.env.BOT_TOKEN);
const me = await rest.get('api/v10/users/@me');
assert.equal(me.id, '100001');
assert.equal((await rest.get('api/v10/guilds/200001')).id, '200001');
assert.equal((await rest.get('api/v10/channels/400001')).id, '400001');
const message = await rest.post('api/v10/channels/400001/messages', { content: 'contract' });
assert.ok(message.id);
assert.equal((await rest.patch(`api/v10/channels/400001/messages/${message.id}`, { content: 'edited' })).content, 'edited');
assert.equal(await rest.delete(`api/v10/channels/400001/messages/${message.id}`), null);
assert.deepEqual(await rest.get('api/v10/test/ratelimit'), { ok: true });
rest.setToken('100000002.abcdefghijklmnopqrstuvwxyz');
await assert.rejects(rest.get('api/v10/users/@me'), (error) => error instanceof VeiledApiError && error.status === 401);

await import('./javascript-gateway.mjs');
