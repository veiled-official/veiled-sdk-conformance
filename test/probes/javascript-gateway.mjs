import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const require = createRequire(path.join(process.env.SDK_DIR, 'package.json'));
const { Server } = require('socket.io');
const { Client, Events, GatewayIntentBits } = await import(pathToFileURL(path.join(process.env.SDK_PACKAGE_DIR || process.env.SDK_DIR, 'dist/index.js')));
const requests = [];
const server = createServer((request, response) => {
  response.setHeader('content-type', 'application/json');
  if (request.method === 'POST' && request.url?.startsWith('/api/v1/interactions/')) {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      requests.push({ path: request.url, body });
      response.end(JSON.stringify({ acknowledged: true, ephemeral: true, interactionId: 'i1' }));
    });
  } else if (request.url === '/api/v1/bots/@me') {
    response.end(JSON.stringify({ user: { id: '100001', username: 'contract', isBot: true }, application: { id: '100001', name: 'contract' } }));
  } else if (request.url === '/api/v1/bots/@me/rooms') {
    response.end(JSON.stringify({ rooms: [] }));
  } else {
    response.statusCode = 404;
    response.end('{}');
  }
});
const io = new Server(server);
const connections = [];
const acknowledgements = [];
const intents = GatewayIntentBits.Rooms | GatewayIntentBits.Messages;
io.use((socket, next) => {
  const auth = socket.handshake.auth;
  if (auth.token !== `Bot ${process.env.BOT_TOKEN}` || auth.intents !== intents || JSON.stringify(auth.shard) !== '[0,1]') {
    return next(new Error('Invalid gateway identify'));
  }
  next();
});
io.on('connection', (socket) => {
  connections.push(socket);
  socket.on('gateway:ack', (data, callback) => {
    acknowledgements.push(data.eventId);
    callback({ success: true });
  });
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
const url = `http://127.0.0.1:${address.port}`;
const client = new Client({ apiUrl: url, gatewayUrl: url, intents });
const deadline = AbortSignal.timeout(20000);
try {
  await client.login(process.env.BOT_TOKEN);
  assert.equal(client.isReady(), true);
  assert.equal(connections.length, 1);
  const raw = once(client, Events.Raw, { signal: deadline });
  connections[0].emit('CONTRACT_EVENT', { gateway_event_id: 'event-1', gateway_event_replayed: true });
  assert.equal((await raw)[0].event, 'CONTRACT_EVENT');
  for (let i = 0; i < 200 && !acknowledgements.includes('event-1'); i++) await delay(10);
  assert.deepEqual(acknowledgements, ['event-1']);
  const resumed = once(client, Events.ShardResume, { signal: deadline });
  connections[0].conn.close();
  await resumed;
  assert.equal(connections.length, 2);
  connections[1].emit('CONTRACT_EVENT', { gateway_event_id: 'event-2', gateway_event_replayed: true });
  for (let i = 0; i < 200 && !acknowledgements.includes('event-2'); i++) await delay(10);
  assert.deepEqual(acknowledgements, ['event-1', 'event-2']);
  const received = once(client, Events.InteractionCreate, { signal: deadline });
  const user = { id: 'user-2', username: 'mara', global_name: 'Mara', avatar: null };
  connections[1].emit('INTERACTION_CREATE', {
    id: 'i1', interaction_id: 'i1', application_id: 'app-1', type: 2,
    issued_at: '2026-01-02T03:04:05.000Z', token: 'private-token',
    channel_id: 'lane-1', guild_id: 'room-1', user,
    member: { user, nick: 'M', roles: [], joined_at: '2026-01-01T00:00:00.000Z' },
    data: { id: 'c1', name: 'ping', type: 1, options: [] },
  });
  const [interaction] = await received;
  assert.equal(interaction.isChatInputCommand(), true);
  assert.equal(interaction.commandName, 'ping');
  assert.equal(JSON.stringify(interaction).includes('private-token'), false);
  await interaction.deferReply({ ephemeral: true });
  await interaction.editReply('done');
  await assert.rejects(interaction.reply('duplicate'));
  const receive = async (id, type, data, extra = {}) => {
    const next = once(client, Events.InteractionCreate, { signal: deadline });
    connections[1].emit('INTERACTION_CREATE', {
      id, application_id: 'app-1', type, issued_at: '2026-01-02T03:04:05.000Z',
      channel_id: 'lane-1', guild_id: 'room-1', user,
      member: { user, roles: [], joined_at: '2026-01-01T00:00:00.000Z' }, data, ...extra,
    });
    return (await next)[0];
  };
  const button = await receive('i2', 3, { component_type: 2, custom_id: 'go' },
    { message: { id: 'm1', channel_id: 'lane-1' } });
  assert.equal(button.isButton(), true);
  assert.equal(button.customId, 'go');
  await button.deferUpdate();
  const select = await receive('i3', 3, { component_type: 3, custom_id: 'pick', values: ['a'] },
    { message: { id: 'm1', channel_id: 'lane-1' } });
  assert.equal(select.isStringSelectMenu(), true);
  assert.deepEqual(select.values, ['a']);
  const modal = await receive('i4', 5, { custom_id: 'form',
    components: [{ type: 18, component: { type: 4, custom_id: 'text', value: 'hello' } }] });
  assert.equal(modal.isModalSubmit(), true);
  assert.equal(modal.fields.getTextInputValue('text'), 'hello');
  await modal.reply({ content: 'saved', ephemeral: true });
  const autocomplete = await receive('i5', 4, { id: 'c1', name: 'ping', type: 1,
    options: [{ name: 'query', type: 3, value: 'he', focused: true }] });
  assert.equal(autocomplete.isAutocomplete(), true);
  assert.equal(autocomplete.options.getFocused(), 'he');
  await autocomplete.respond([{ name: 'Hello', value: 'hello' }]);
  await assert.rejects(autocomplete.respond([]));
  assert.deepEqual(requests.map(item => item.path), [
    '/api/v1/interactions/commands/i1/callback',
    '/api/v1/interactions/commands/i1/callback',
    '/api/v1/interactions/i2/callback',
    '/api/v1/interactions/commands/i4/callback',
    '/api/v1/interactions/commands/i5/callback',
  ]);
  assert.deepEqual(requests.map(item => item.body), [
    { type: 'defer', ephemeral: true },
    { type: 'reply', content: 'done', ephemeral: true },
    { type: 'defer', ephemeral: false },
    { type: 'reply', content: 'saved', ephemeral: true },
    { type: 'autocomplete', choices: [{ name: 'Hello', value: 'hello' }] },
  ]);
} finally {
  client.destroy();
  await new Promise((resolve) => io.close(resolve));
}
