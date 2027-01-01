import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export function createConformanceServer({ token = '100001.test-secret', port = 0 } = {}) {
  const hits = new Set();
  let rateLimitTripped = false;
  let seq = 0;
  let nextSession = 0;
  const gatewaySessions = new Map();
  const gatewaySockets = new Set();

  const state = {
    botUser: { id: '100001', username: 'veiled_test_bot', discriminator: '0', bot: true, avatar: null },
    guild: { id: '200001', name: 'Conformance Guild', owner_id: '300001', roles: [], channels: [], emojis: [] },
    channel: { id: '400001', guild_id: '200001', type: 0, name: 'general' },
    messages: new Map(),
    commands: new Map(),
    webhooks: new Map(),
    soundboard: new Map(),
    automod: new Map(),
    stages: new Map(),
    polls: new Map(),
    entitlements: new Map(),
    roleConnectionMeta: [],
    memberFlags: 0,
  };

  function record(scenario) {
    hits.add(scenario);
  }

  function sendJson(res, status, body, extraHeaders = {}) {
    const raw = status === 204 ? '' : JSON.stringify(body);
    res.writeHead(status, {
      'content-type': 'application/json',
      'x-ratelimit-bucket': 'veiled-conformance-bucket',
      'x-ratelimit-limit': '50',
      'x-ratelimit-remaining': '49',
      'x-ratelimit-reset-after': '1.0',
      ...extraHeaders,
    });
    res.end(raw);
  }

  async function readBody(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const ct = req.headers['content-type'] || '';
    if (ct.includes('application/json') && raw.length) {
      try { return JSON.parse(raw.toString('utf8')); } catch { return {}; }
    }
    return { _raw: raw, _contentType: ct };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const p = url.pathname;
    const m = req.method || 'GET';

    if (p === '/__conformance/report') {
      return sendJson(res, 200, { scenarios: [...hits].sort(), count: hits.size });
    }
    if (p === '/health') {
      return sendJson(res, 200, { status: 'ok' });
    }

    if (p.startsWith('/api/v10/')) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bot ${token}`) {
        record('unauthorized');
        return sendJson(res, 401, { message: '401: Unauthorized', code: 0 });
      }
      record('auth');
      if (req.headers['x-audit-log-reason']) record('audit_log_reason');
    }

    if (p === '/api/v10/test/ratelimit') {
      if (!rateLimitTripped) {
        rateLimitTripped = true;
        return sendJson(res, 429, { message: 'You are being rate limited.', retry_after: 0.05, global: false }, { 'retry-after': '0.05' });
      }
      record('rate_limit_retry');
      return sendJson(res, 200, { ok: true });
    }

    const body = await readBody(req);

    const idMatch = p.match(/\/(\d{21,})(\/|$)/);
    if (idMatch) {
      record('oversized_id_400');
      return sendJson(res, 400, { message: 'Invalid Form Body', code: 50035 });
    }

    if (p === '/api/v10/users/@me' && m === 'GET') {
      record('get_me');
      return sendJson(res, 200, state.botUser);
    }
    if (p === '/api/v10/users/@me' && m === 'PATCH') {
      if (body.username) state.botUser.username = body.username;
      if (typeof body.avatar === 'string' && body.avatar.startsWith('data:image/')) {
        state.botUser.avatar = 'avatar_hash_1';
        record('data_uri_avatar');
      }
      return sendJson(res, 200, state.botUser);
    }

    if (p === '/api/v10/guilds/200001' && m === 'GET') {
      record('get_guild');
      return sendJson(res, 200, state.guild);
    }
    if (p === '/api/v10/channels/400001' && m === 'GET') {
      record('get_channel');
      return sendJson(res, 200, state.channel);
    }

    if (p === '/api/v10/channels/400001/messages' && m === 'POST') {
      const id = String(500000 + state.messages.size + 1);
      const msg = {
        id,
        channel_id: '400001',
        content: body.content ?? '',
        embeds: body.embeds ?? [],
        components: body.components ?? [],
        author: state.botUser,
      };
      state.messages.set(id, msg);
      record('create_message');
      if (body._contentType?.includes('multipart/form-data')) record('multipart_upload');
      if (body.poll) {
        state.polls.set(id, { ...body.poll, expired: false, voters: [state.botUser] });
        record('create_poll');
      }
      return sendJson(res, 200, msg);
    }
    const msgMatch = p.match(/^\/api\/v10\/channels\/400001\/messages\/(\d+)$/);
    if (msgMatch) {
      const id = msgMatch[1];
      if (m === 'PATCH') {
        const msg = state.messages.get(id) || { id, channel_id: '400001', content: '' };
        Object.assign(msg, body);
        state.messages.set(id, msg);
        record('edit_message');
        return sendJson(res, 200, msg);
      }
      if (m === 'DELETE') {
        state.messages.delete(id);
        record('delete_message');
        return sendJson(res, 204, null);
      }
    }

    const pollVoters = p.match(/^\/api\/v10\/channels\/400001\/polls\/(\d+)\/answers\/(\d+)$/);
    if (pollVoters && m === 'GET') {
      record('poll_voters');
      return sendJson(res, 200, { users: [state.botUser] });
    }
    const pollExpire = p.match(/^\/api\/v10\/channels\/400001\/polls\/(\d+)\/expire$/);
    if (pollExpire && m === 'POST') {
      record('poll_expire');
      return sendJson(res, 200, { id: pollExpire[1], channel_id: '400001', poll: { results: { is_finalized: true } } });
    }

    if (p === '/api/v10/applications/100001/commands' && (m === 'POST' || m === 'PUT')) {
      record('register_commands');
      const list = Array.isArray(body) ? body : [body];
      const out = list.map((cmd, idx) => ({ id: String(600000 + idx + 1), application_id: '100001', ...cmd }));
      for (const c of out) state.commands.set(c.id, c);
      return sendJson(res, 200, Array.isArray(body) ? out : out[0]);
    }
    if (p.match(/^\/api\/v10\/applications\/100001\/guilds\/200001\/commands\/\d+\/permissions$/) && m === 'PUT') {
      record('command_permissions_v2');
      return sendJson(res, 200, { id: '600001', application_id: '100001', guild_id: '200001', permissions: body.permissions ?? [] });
    }

    if (p === '/api/v10/guilds/200001/members/300002' && m === 'PUT') {
      record('guilds_join');
      return sendJson(res, 201, { user: { id: '300002', username: 'joined_user', discriminator: '0' }, nick: body.nick ?? null, roles: body.roles ?? [], flags: 0 });
    }
    if (p === '/api/v10/guilds/200001/members/300002' && m === 'PATCH') {
      if (typeof body.flags === 'number') state.memberFlags = body.flags;
      record('patch_member');
      return sendJson(res, 200, { user: { id: '300002', username: 'joined_user', discriminator: '0' }, nick: body.nick ?? null, flags: state.memberFlags, communication_disabled_until: body.communication_disabled_until ?? null });
    }
    if (p === '/api/v10/guilds/200001/bulk-ban' && m === 'POST') {
      record('bulk_ban');
      return sendJson(res, 200, { banned_users: body.user_ids ?? [], failed_users: [] });
    }
    if (p === '/api/v10/guilds/200001/prune' && (m === 'GET' || m === 'POST')) {
      record('guild_prune');
      return sendJson(res, 200, { pruned: 2 });
    }

    if (p === '/api/v10/soundboard-default-sounds' && m === 'GET') {
      record('soundboard_defaults');
      return sendJson(res, 200, [{ sound_id: '1', name: 'quack', volume: 1.0, available: true }]);
    }
    if (p === '/api/v10/guilds/200001/soundboard-sounds' && m === 'GET') {
      record('soundboard_list');
      return sendJson(res, 200, { items: [...state.soundboard.values()] });
    }
    if (p === '/api/v10/guilds/200001/soundboard-sounds' && m === 'POST') {
      const sound = { sound_id: '700001', guild_id: '200001', name: body.name ?? 'airhorn', volume: body.volume ?? 1.0, available: true };
      state.soundboard.set(sound.sound_id, sound);
      record('soundboard_create');
      return sendJson(res, 201, sound);
    }
    if (p === '/api/v10/channels/400001/send-soundboard-sound' && m === 'POST') {
      record('soundboard_send');
      return sendJson(res, 204, null);
    }

    if (p === '/api/v10/guilds/200001/auto-moderation/rules' && m === 'POST') {
      const rule = { id: '800001', guild_id: '200001', ...body };
      state.automod.set(rule.id, rule);
      record('automod_create');
      return sendJson(res, 200, rule);
    }
    if (p === '/api/v10/guilds/200001/auto-moderation/rules' && m === 'GET') {
      record('automod_list');
      return sendJson(res, 200, [...state.automod.values()]);
    }

    if (p === '/api/v10/guilds/200001/audit-logs' && m === 'GET') {
      record('audit_logs');
      return sendJson(res, 200, { audit_log_entries: [], users: [], webhooks: [] });
    }

    if (p === '/api/v10/stage-instances' && m === 'POST') {
      const stage = { id: '900001', guild_id: '200001', channel_id: body.channel_id ?? '400002', topic: body.topic ?? 'Live' };
      state.stages.set(stage.channel_id, stage);
      record('stage_create');
      return sendJson(res, 200, stage);
    }

    if (p === '/api/v10/channels/400001/webhooks' && m === 'POST') {
      const wh = { id: '910001', token: 'wh_tok_1', channel_id: '400001', name: body.name ?? 'Hook' };
      state.webhooks.set(wh.id, wh);
      record('webhook_create');
      return sendJson(res, 200, wh);
    }
    if (p === '/api/v10/webhooks/910001/wh_tok_1' && m === 'POST') {
      record('webhook_execute');
      return sendJson(res, 200, { id: '920001', channel_id: '400001', content: body.content ?? '' });
    }

    if (p === '/api/v10/applications/100001/role-connections/metadata' && m === 'PUT') {
      state.roleConnectionMeta = Array.isArray(body) ? body : [];
      record('role_connections_meta');
      return sendJson(res, 200, state.roleConnectionMeta);
    }
    if (p === '/api/v10/applications/100001/entitlements' && m === 'POST') {
      const ent = { id: '950001', application_id: '100001', sku_id: body.sku_id, type: 8, deleted: false, consumed: false };
      state.entitlements.set(ent.id, ent);
      record('entitlement_create');
      return sendJson(res, 200, ent);
    }

    return sendJson(res, 404, { message: `Unknown route: ${m} ${p}`, code: 0 });
  });

  server.on('upgrade', (req, socket) => {
    gatewaySockets.add(socket);
    socket.on('close', () => gatewaySockets.delete(socket));
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const useZlib = url.searchParams.get('compress') === 'zlib-stream';
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    const deflater = useZlib ? zlib.createDeflate() : null;
    function writeWsFrame(opcode, payloadBuf) {
      if (socket.destroyed || socket.writableEnded) return;
      const len = payloadBuf.length;
      let header;
      if (len < 126) {
        header = Buffer.from([0x80 | opcode, len]);
      } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x80 | opcode;
        header[1] = 126;
        header.writeUInt16BE(len, 2);
      } else {
        header = Buffer.alloc(10);
        header[0] = 0x80 | opcode;
        header[1] = 127;
        header.writeBigUInt64BE(BigInt(len), 2);
      }
      socket.write(Buffer.concat([header, payloadBuf]));
    }

    const outgoing = [];
    let compressing = false;
    function flushGateway() {
      if (compressing || !outgoing.length || socket.destroyed) return;
      const json = outgoing.shift();
      if (!deflater) {
        writeWsFrame(0x1, Buffer.from(json, 'utf8'));
        flushGateway();
        return;
      }
      compressing = true;
      const chunks = [];
      const collect = chunk => chunks.push(chunk);
      deflater.on('data', collect);
      deflater.write(Buffer.from(json, 'utf8'));
      deflater.flush(zlib.constants.Z_SYNC_FLUSH, () => {
        deflater.off('data', collect);
        compressing = false;
        if (!socket.destroyed) writeWsFrame(0x2, Buffer.concat(chunks));
        flushGateway();
      });
    }
    function sendGateway(obj) {
      outgoing.push(JSON.stringify(obj));
      flushGateway();
    }

    record(useZlib ? 'gateway_zlib_stream' : 'gateway_json');
    sendGateway({ op: 10, d: { heartbeat_interval: 45000 }, s: null, t: null });

    let authenticated = false;
    let reconnectRequested = false;
    let sessionId = null;
    function closeGateway(code, reason) {
      const message = Buffer.from(reason, 'utf8');
      const payload = Buffer.alloc(2 + message.length);
      payload.writeUInt16BE(code);
      message.copy(payload, 2);
      writeWsFrame(0x8, payload);
      socket.end();
    }

    let recvBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      while (recvBuf.length >= 2) {
        const opcode = recvBuf[0] & 0x0f;
        const masked = (recvBuf[1] & 0x80) !== 0;
        let len = recvBuf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (recvBuf.length < 4) return;
          len = recvBuf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (recvBuf.length < 10) return;
          len = Number(recvBuf.readBigUInt64BE(2));
          off = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (recvBuf.length < off + maskLen + len) return;
        const mask = masked ? recvBuf.subarray(off, off + 4) : null;
        off += maskLen;
        const payload = Buffer.from(recvBuf.subarray(off, off + len));
        recvBuf = recvBuf.subarray(off + len);
        if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i & 3];
        if (opcode === 0x8) { socket.end(); return; }
        if (opcode === 0x1 || opcode === 0x2) {
          let frame;
          try { frame = JSON.parse(payload.toString('utf8')); } catch { continue; }
          if (frame.op === 1) {
            if (frame.d !== null && (!Number.isSafeInteger(frame.d) || frame.d < 0)) {
              closeGateway(4002, 'Invalid heartbeat sequence'); return;
            }
            record('gateway_heartbeat');
            sendGateway({ op: 11, d: null, s: null, t: null });
            if (authenticated && !reconnectRequested && url.searchParams.get('reconnect_on_heartbeat') === '1') {
              reconnectRequested = true;
              sendGateway({ op: 7, d: null, s: null, t: null });
            }
          } else if (frame.op === 2) {
            if (authenticated) { closeGateway(4005, 'Already authenticated'); return; }
            if (frame.d?.token !== token) { closeGateway(4004, 'Authentication failed'); return; }
            if (!Number.isSafeInteger(frame.d?.intents) || frame.d.intents < 0 ||
                !frame.d.properties || typeof frame.d.properties !== 'object') {
              closeGateway(4002, 'Invalid identify payload'); return;
            }
            authenticated = true;
            record('gateway_identify');
            seq += 1;
            sessionId = 'conformance-session-' + (++nextSession);
            gatewaySessions.set(sessionId, seq);
            sendGateway({
              op: 0,
              s: seq,
              t: 'READY',
              d: {
                v: 10,
                user: state.botUser,
                guilds: [{ id: state.guild.id, unavailable: true }],
                session_id: sessionId,
                resume_gateway_url: `ws://127.0.0.1:${server.address().port}/?v=10&encoding=json&compress=zlib-stream`,
                application: { id: '100001', flags: 0 },
              },
            });
          } else if (frame.op === 6) {
            if (frame.d?.token !== token) { closeGateway(4004, 'Authentication failed'); return; }
            if (authenticated) { closeGateway(4005, 'Already authenticated'); return; }
            const previousSequence = gatewaySessions.get(frame.d?.session_id);
            if (previousSequence === undefined || !Number.isSafeInteger(frame.d?.seq) ||
                frame.d.seq < 0 || frame.d.seq !== previousSequence) {
              closeGateway(4007, 'Invalid resume sequence'); return;
            }
            authenticated = true;
            sessionId = frame.d.session_id;
            record('gateway_resume');
            seq += 1;
            gatewaySessions.set(sessionId, seq);
            sendGateway({ op: 0, s: seq, t: 'RESUMED', d: {} });
          } else if (frame.op === 4) {
            if (!authenticated) { closeGateway(4003, 'Not authenticated'); return; }
            record('gateway_voice_state');
          } else if (frame.op === 8) {
            if (!authenticated) { closeGateway(4003, 'Not authenticated'); return; }
            record('gateway_request_members');
            seq += 1;
            gatewaySessions.set(sessionId, seq);
            sendGateway({ op: 0, s: seq, t: 'GUILD_MEMBERS_CHUNK', d: { guild_id: '200001', members: [], chunk_index: 0, chunk_count: 1 } });
          }
        }
      }
    });
    socket.on('error', () => socket.destroy());
    socket.on('close', () => deflater?.destroy());
  });

  return {
    server,
    hits,
    async start() {
      await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
      const addr = server.address();
      return {
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}/api/v10`,
        gatewayUrl: `ws://127.0.0.1:${addr.port}/?v=10&encoding=json&compress=zlib-stream`,
        reportUrl: `http://127.0.0.1:${addr.port}/__conformance/report`,
      };
    },
    async stop() {
      for (const socket of gatewaySockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  const port = Number(process.env.PORT || 4910);
  const srv = createConformanceServer({ port });
  const info = await srv.start();
  console.log(`Veiled SDK Conformance Server listening at ${info.baseUrl} (WS: ${info.gatewayUrl})`);
}
