import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import zlib from 'node:zlib';
import { createConformanceServer } from '../server/conformance-server.mjs';

const ZLIB_SUFFIX = Buffer.from([0x00, 0x00, 0xff, 0xff]);

/**
 * Minimal RFC 6455 WebSocket client supporting both plain JSON text frames
 * and Discord/Veiled continuous `zlib-stream` binary frames.
 */
function connectGateway(wsUrl) {
  const url = new URL(wsUrl);
  const useZlib = url.searchParams.get('compress') === 'zlib-stream';
  const key = crypto.randomBytes(16).toString('base64');

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: url.hostname, port: Number(url.port) }, () => {
      const pathAndQuery = `${url.pathname}${url.search}`;
      socket.write(
        `GET ${pathAndQuery} HTTP/1.1\r\n`
        + `Host: ${url.host}\r\n`
        + 'Upgrade: websocket\r\n'
        + 'Connection: Upgrade\r\n'
        + `Sec-WebSocket-Key: ${key}\r\n`
        + 'Sec-WebSocket-Version: 13\r\n\r\n',
      );
    });

    let upgraded = false;
    let rawBuf = Buffer.alloc(0);
    const queue = [];
    const waiters = [];
    let closeInfo = null;
    const closeWaiters = [];

    const inflater = useZlib ? zlib.createInflate() : null;
    let zlibChunks = [];
    let zlibPending = Buffer.alloc(0);
    let inflateChain = Promise.resolve();

    function pushMessage(msg) {
      if (waiters.length > 0) {
        const w = waiters.shift();
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        queue.push(msg);
      }
    }

    function notifyClose(info) {
      if (closeInfo) return;
      closeInfo = info;
      while (closeWaiters.length > 0) {
        const w = closeWaiters.shift();
        clearTimeout(w.timer);
        w.resolve(info);
      }
    }

    function sendFrame(opcode, payloadBuf) {
      const mask = crypto.randomBytes(4);
      const len = payloadBuf.length;
      let header;
      if (len < 126) {
        header = Buffer.from([0x80 | opcode, 0x80 | len]);
      } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(len, 2);
      } else {
        header = Buffer.alloc(10);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 127;
        header.writeBigUInt64BE(BigInt(len), 2);
      }
      const masked = Buffer.alloc(len);
      for (let i = 0; i < len; i += 1) masked[i] = payloadBuf[i] ^ mask[i & 3];
      socket.write(Buffer.concat([header, mask, masked]));
    }

    function decodeZlibChunk(payload) {
      zlibPending = Buffer.concat([zlibPending, payload]);
      if (zlibPending.length < 4 || !zlibPending.subarray(zlibPending.length - 4).equals(ZLIB_SUFFIX)) {
        return;
      }
      const compressedFrame = zlibPending;
      zlibPending = Buffer.alloc(0);

      inflateChain = inflateChain.then(() => new Promise((resInflate, rejInflate) => {
        const out = [];
        const onData = (c) => out.push(c);
        const onError = (err) => {
          inflater.off('data', onData);
          rejInflate(err);
        };
        inflater.on('data', onData);
        inflater.once('error', onError);
        inflater.write(compressedFrame);
        inflater.flush(zlib.constants.Z_SYNC_FLUSH, () => {
          inflater.off('data', onData);
          inflater.off('error', onError);
          const text = Buffer.concat(out).toString('utf8');
          zlibChunks.push({ compressedLength: compressedFrame.length, suffixValid: true });
          pushMessage(JSON.parse(text));
          resInflate();
        });
      }));
    }

    function parseWsFrames() {
      while (rawBuf.length >= 2) {
        const opcode = rawBuf[0] & 0x0f;
        const masked = (rawBuf[1] & 0x80) !== 0;
        let len = rawBuf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (rawBuf.length < 4) return;
          len = rawBuf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (rawBuf.length < 10) return;
          len = Number(rawBuf.readBigUInt64BE(2));
          off = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (rawBuf.length < off + maskLen + len) return;
        const mask = masked ? rawBuf.subarray(off, off + 4) : null;
        off += maskLen;
        const payload = Buffer.from(rawBuf.subarray(off, off + len));
        rawBuf = rawBuf.subarray(off + len);
        if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i & 3];

        if (opcode === 0x8) {
          const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
          const reason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
          notifyClose({ code, reason });
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          sendFrame(0xA, payload);
          continue;
        }
        if (opcode === 0x1) {
          pushMessage(JSON.parse(payload.toString('utf8')));
        } else if (opcode === 0x2) {
          if (useZlib) {
            decodeZlibChunk(payload);
          } else {
            pushMessage(JSON.parse(payload.toString('utf8')));
          }
        }
      }
    }

    socket.on('error', (err) => {
      if (!upgraded) reject(err);
    });

    socket.on('close', () => {
      inflater?.destroy();
      notifyClose({ code: 1006, reason: 'closed' });
    });

    socket.on('data', (chunk) => {
      rawBuf = Buffer.concat([rawBuf, chunk]);
      if (!upgraded) {
        const sep = rawBuf.indexOf('\r\n\r\n');
        if (sep === -1) return;
        const headerText = rawBuf.subarray(0, sep).toString('utf8');
        rawBuf = rawBuf.subarray(sep + 4);
        if (!headerText.startsWith('HTTP/1.1 101')) {
          reject(new Error(`WebSocket upgrade failed: ${headerText.split('\r\n')[0]}`));
          socket.destroy();
          return;
        }
        upgraded = true;
        resolve({
          send(obj) {
            sendFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
          },
          nextMessage(timeoutMs = 3000) {
            if (queue.length > 0) return Promise.resolve(queue.shift());
            return new Promise((resMsg, rejMsg) => {
              const timer = setTimeout(() => {
                const idx = waiters.findIndex((w) => w.resolve === resMsg);
                if (idx >= 0) waiters.splice(idx, 1);
                rejMsg(new Error(`Timed out after ${timeoutMs}ms waiting for Gateway frame`));
              }, timeoutMs);
              waiters.push({ resolve: resMsg, reject: rejMsg, timer });
            });
          },
          waitClose(timeoutMs = 3000) {
            if (closeInfo) return Promise.resolve(closeInfo);
            return new Promise((resClose, rejClose) => {
              const timer = setTimeout(() => {
                rejClose(new Error(`Timed out after ${timeoutMs}ms waiting for WS close`));
              }, timeoutMs);
              closeWaiters.push({ resolve: resClose, timer });
            });
          },
          getZlibStats() {
            return zlibChunks;
          },
          close(code = 1000) {
            const payload = Buffer.alloc(2);
            payload.writeUInt16BE(code, 0);
            if (!socket.destroyed && socket.writable) {
              sendFrame(0x8, payload);
              socket.end();
            }
          },
        });
        parseWsFrames();
        return;
      }
      parseWsFrames();
    });
  });
}

test('Gateway v10 JSON: HELLO -> IDENTIFY -> READY -> HEARTBEAT/ACK -> ordered dispatch & seq tracking', async () => {
  const srv = createConformanceServer();
  const { gatewayJsonUrl, controlUrl, reportUrl } = await srv.start();
  const ws = await connectGateway(gatewayJsonUrl);
  try {
    const hello = await ws.nextMessage();
    assert.equal(hello.op, 10);
    assert.equal(typeof hello.d.heartbeat_interval, 'number');
    assert.ok(hello.d.heartbeat_interval > 0);

    // Send IDENTIFY (op 2) with intents
    ws.send({
      op: 2,
      d: {
        token: '100001.test-secret',
        intents: 513,
        properties: { os: 'linux', browser: 'veiled-test', device: 'veiled-test' },
      },
    });
    const ready = await ws.nextMessage();
    assert.equal(ready.op, 0);
    assert.equal(ready.t, 'READY');
    assert.equal(ready.s, 1);
    assert.equal(ready.d.v, 10);
    assert.equal(ready.d.session_id, 'conformance-session-1');
    assert.equal(ready.d.user.id, '100001');
    assert.match(ready.d.resume_gateway_url, /^ws:\/\/127\.0\.0\.1:\d+$/);

    // Heartbeat (op 1) -> HEARTBEAT_ACK (op 11)
    ws.send({ op: 1, d: ready.s });
    const ack = await ws.nextMessage();
    assert.equal(ack.op, 11);

    // Request guild members (op 8) -> GUILD_MEMBERS_CHUNK (s = 2)
    ws.send({ op: 8, d: { guild_id: '200001', query: '', limit: 0 } });
    const chunk = await ws.nextMessage();
    assert.equal(chunk.op, 0);
    assert.equal(chunk.t, 'GUILD_MEMBERS_CHUNK');
    assert.equal(chunk.s, 2);

    // Server-pushed ordered dispatches via control endpoint
    for (const [idx, text] of ['first', 'second', 'third'].entries()) {
      const res = await fetch(`${controlUrl}/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ t: 'MESSAGE_CREATE', d: { id: String(7000 + idx), content: text } }),
      });
      assert.equal(res.status, 200);
    }

    const m1 = await ws.nextMessage();
    const m2 = await ws.nextMessage();
    const m3 = await ws.nextMessage();
    assert.deepEqual([m1.s, m2.s, m3.s], [3, 4, 5]);
    assert.deepEqual([m1.d.content, m2.d.content, m3.d.content], ['first', 'second', 'third']);

    const report = await (await fetch(reportUrl)).json();
    for (const expected of ['gateway_json', 'gateway_identify', 'gateway_intents', 'gateway_heartbeat', 'gateway_request_members', 'gateway_dispatch']) {
      assert.ok(report.scenarios.includes(expected), `Missing scenario ${expected}`);
    }
  } finally {
    ws.close();
    await srv.stop();
  }
});

test('Gateway v10 RESUME (op 6) replays missed dispatches and emits RESUMED, INVALID_SESSION (op 9) and RECONNECT (op 7)', async () => {
  const srv = createConformanceServer();
  const { gatewayJsonUrl, controlUrl, reportUrl } = await srv.start();
  let ws1;
  let ws2;
  let ws3;
  try {
    // 1. Initial session & READY
    ws1 = await connectGateway(gatewayJsonUrl);
    assert.equal((await ws1.nextMessage()).op, 10);
    ws1.send({ op: 2, d: { token: '100001.test-secret', intents: 513, properties: {} } });
    const ready = await ws1.nextMessage();
    assert.equal(ready.t, 'READY');
    assert.equal(ready.s, 1);

    // Server sends RECONNECT (op 7)
    const reconnRes = await fetch(`${controlUrl}/reconnect`, { method: 'POST' });
    assert.equal(reconnRes.status, 200);
    const reconnFrame = await ws1.nextMessage();
    assert.equal(reconnFrame.op, 7);

    // Disconnect client 1, then emit a missed event while disconnected
    ws1.close();
    await ws1.waitClose();

    await fetch(`${controlUrl}/dispatch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ t: 'MESSAGE_CREATE', d: { id: '8001', content: 'while-offline' } }),
    });

    // 2. Reconnect and RESUME (op 6) from seq 1 -> expects replayed s=2 then RESUMED s=3
    ws2 = await connectGateway(gatewayJsonUrl);
    assert.equal((await ws2.nextMessage()).op, 10);
    ws2.send({
      op: 6,
      d: { token: '100001.test-secret', session_id: ready.d.session_id, seq: ready.s },
    });
    const replayed = await ws2.nextMessage();
    assert.equal(replayed.op, 0);
    assert.equal(replayed.t, 'MESSAGE_CREATE');
    assert.equal(replayed.s, 2);
    assert.equal(replayed.d.content, 'while-offline');

    const resumed = await ws2.nextMessage();
    assert.equal(resumed.op, 0);
    assert.equal(resumed.t, 'RESUMED');
    assert.equal(resumed.s, 3);
    ws2.close();

    // 3. INVALID_SESSION (op 9) with d: false and d: true
    ws3 = await connectGateway(gatewayJsonUrl);
    assert.equal((await ws3.nextMessage()).op, 10);
    ws3.send({ op: 6, d: { token: '100001.test-secret', session_id: 'invalid-session', seq: 1 } });
    const invFalse = await ws3.nextMessage();
    assert.equal(invFalse.op, 9);
    assert.equal(invFalse.d, false);

    ws3.send({ op: 6, d: { token: '100001.test-secret', session_id: 'invalid-resumable', seq: 1 } });
    const invTrue = await ws3.nextMessage();
    assert.equal(invTrue.op, 9);
    assert.equal(invTrue.d, true);

    const report = await (await fetch(reportUrl)).json();
    for (const expected of ['gateway_reconnect', 'gateway_resume', 'gateway_invalid_session']) {
      assert.ok(report.scenarios.includes(expected), `Missing scenario ${expected}`);
    }
  } finally {
    ws1?.close();
    ws2?.close();
    ws3?.close();
    await srv.stop();
  }
});

test('Gateway v10 zlib-stream framing handles continuous deflate across rapid back-to-back frames', async () => {
  const srv = createConformanceServer();
  const { gatewayUrl, controlUrl, reportUrl } = await srv.start();
  const ws = await connectGateway(gatewayUrl);
  try {
    const hello = await ws.nextMessage();
    assert.equal(hello.op, 10);

    ws.send({ op: 2, d: { token: '100001.test-secret', intents: 513, properties: {} } });
    const ready = await ws.nextMessage();
    assert.equal(ready.t, 'READY');
    assert.equal(ready.s, 1);

    // Trigger rapid concurrent dispatches to verify serialized zlib-stream framing
    await Promise.all([
      fetch(`${controlUrl}/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ t: 'MESSAGE_CREATE', d: { id: '9001', content: 'burst-1' } }),
      }),
      fetch(`${controlUrl}/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ t: 'MESSAGE_CREATE', d: { id: '9002', content: 'burst-2' } }),
      }),
      fetch(`${controlUrl}/dispatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ t: 'MESSAGE_CREATE', d: { id: '9003', content: 'burst-3' } }),
      }),
    ]);

    const burst = [await ws.nextMessage(), await ws.nextMessage(), await ws.nextMessage()];
    assert.deepEqual(burst.map((f) => f.s), [2, 3, 4]);
    assert.deepEqual(burst.map((f) => f.d.content).sort(), ['burst-1', 'burst-2', 'burst-3']);

    // Heartbeat over zlib-stream
    ws.send({ op: 1, d: 4 });
    const ack = await ws.nextMessage();
    assert.equal(ack.op, 11);

    const zlibStats = ws.getZlibStats();
    assert.ok(zlibStats.length >= 6, `Expected >=6 zlib-stream frames, got ${zlibStats.length}`);
    assert.ok(zlibStats.every((s) => s.suffixValid && s.compressedLength > 4));

    const report = await (await fetch(reportUrl)).json();
    assert.ok(report.scenarios.includes('gateway_zlib_stream'));
  } finally {
    ws.close();
    await srv.stop();
  }
});

test('Gateway v10 rejects invalid IDENTIFY token with close code 4004', async () => {
  const srv = createConformanceServer();
  const { gatewayJsonUrl, reportUrl } = await srv.start();
  const ws = await connectGateway(gatewayJsonUrl);
  try {
    assert.equal((await ws.nextMessage()).op, 10);
    ws.send({ op: 2, d: { token: 'wrong-token', intents: 1, properties: {} } });
    const closed = await ws.waitClose();
    assert.equal(closed.code, 4004);

    const report = await (await fetch(reportUrl)).json();
    assert.ok(report.scenarios.includes('gateway_auth_failed'));
  } finally {
    ws.close();
    await srv.stop();
  }
});
