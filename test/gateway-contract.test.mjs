import assert from 'node:assert/strict';
import test from 'node:test';
import { createConformanceServer } from '../server/conformance-server.mjs';

function connect(url) {
  const socket = new WebSocket(url);
  const queue = [];
  const waiters = [];
  const closed = new Promise(resolve => socket.addEventListener('close', event => resolve(event.code)));
  socket.addEventListener('message', event => {
    const value = JSON.parse(event.data);
    const waiter = waiters.shift();
    if (waiter) waiter(value);
    else queue.push(value);
  });
  const next = () => queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiters.push(resolve));
  return { socket, next, closed, send: (op, d) => socket.send(JSON.stringify({ op, d })) };
}

test('gateway authenticates, acknowledges heartbeats and resumes a valid session', { timeout: 10000 }, async () => {
  const server = createConformanceServer();
  const { gatewayUrl } = await server.start();
  const url = gatewayUrl.replace('&compress=zlib-stream', '');
  const client = connect(url);
  try {
    assert.equal((await client.next()).op, 10);
    client.send(2, { token: '100001.test-secret', intents: 1, properties: { os: 'test' } });
    const ready = await client.next();
    assert.equal(ready.t, 'READY');
    client.send(1, ready.s);
    assert.equal((await client.next()).op, 11);
    client.socket.close();
    await client.closed;
    const resumed = connect(url);
    try {
      assert.equal((await resumed.next()).op, 10);
      resumed.send(6, { token: '100001.test-secret', session_id: ready.d.session_id, seq: ready.s });
      assert.equal((await resumed.next()).t, 'RESUMED');
    } finally {
      resumed.socket.close();
      await resumed.closed;
    }
  } finally {
    client.socket.close();
    await client.closed;
    await server.stop();
  }
});

test('gateway rejects invalid credentials, invalid identify and unknown resume', { timeout: 10000 }, async () => {
  const server = createConformanceServer();
  const { gatewayUrl } = await server.start();
  const url = gatewayUrl.replace('&compress=zlib-stream', '');
  try {
    for (const [op, data, code] of [
      [2, { token: 'wrong', intents: 1, properties: {} }, 4004],
      [2, { token: '100001.test-secret', intents: -1, properties: {} }, 4002],
      [6, { token: '100001.test-secret', session_id: 'unknown', seq: 1 }, 4007],
      [4, {}, 4003],
    ]) {
      const client = connect(url);
      assert.equal((await client.next()).op, 10);
      client.send(op, data);
      assert.equal(await client.closed, code);
    }
  } finally {
    await server.stop();
  }
});
test('gateway rejects stale resume and duplicate identify', { timeout: 10000 }, async () => {
  const server = createConformanceServer();
  const { gatewayUrl } = await server.start();
  const url = gatewayUrl.replace('&compress=zlib-stream', '');
  const identify = { token: '100001.test-secret', intents: 1, properties: { os: 'test' } };
  try {
    const first = connect(url);
    await first.next();
    first.send(2, identify);
    const ready = await first.next();
    first.send(2, identify);
    assert.equal(await first.closed, 4005);
    const second = connect(url);
    await second.next();
    second.send(6, { token: identify.token, session_id: ready.d.session_id, seq: ready.s + 1 });
    assert.equal(await second.closed, 4007);
  } finally {
    await server.stop();
  }
});
import { createInflate } from 'node:zlib';

test('compressed gateway frames remain separate during a burst', { timeout: 10000 }, async () => {
  const server = createConformanceServer();
  const { gatewayUrl } = await server.start();
  const socket = new WebSocket(gatewayUrl);
  socket.binaryType = 'arraybuffer';
  const inflate = createInflate();
  let chunks = [];
  inflate.on('data', chunk => chunks.push(chunk));
  const messages = [];
  const complete = new Promise((resolve, reject) => {
    inflate.on('error', reject);
    socket.addEventListener('error', reject);
    socket.addEventListener('message', event => {
      inflate.write(Buffer.from(event.data));
      inflate.flush(() => {
        try {
          const frame = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          chunks = [];
          messages.push(frame.op);
          if (frame.op === 10) {
            socket.send(JSON.stringify({ op: 2, d: { token: '100001.test-secret', intents: 1, properties: {} } }));
            socket.send(JSON.stringify({ op: 1, d: null }));
          }
          if (messages.length === 3) resolve();
        } catch (error) { reject(error); }
      });
    });
  });
  try {
    await complete;
    assert.deepEqual(messages, [10, 0, 11]);
  } finally {
    socket.close();
    inflate.destroy();
    await server.stop();
  }
});
