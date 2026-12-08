// THE RELAY: a small WebSocket server that lets the players in one city see each other. It never runs anybody: it checks
// what each browser sends, rate-limits it, puts players in copies of their city, and passes poses on.
//
//  - COPIES: a player joining a city goes into the fullest copy of it with room (RELAY_ROOM_MAX players), a new copy when
//    they're all full. A copy closes when its last player goes.
//  - INTEREST: each player gets, about ten times a second, the players in their copy within RELAY_SEE_M metres of them.
//  - LIMITS: a message size cap, a per-connection message rate, a per-network connection cap (ip.mjs), names cleaned.
//  - ORIGINS: only pages from RELAY_ORIGINS may connect (comma-separated, exact origins). Empty: http://localhost:* and
//    http://127.0.0.1:* only, so a relay started with no config is usable for local play and nothing else.
//
// The wire is src/engine/net/protocol.ts. Run: node relay/server.mjs (env: RELAY_PORT, RELAY_HOST, RELAY_ORIGINS,
// RELAY_ROOM_MAX, RELAY_SEE_M; see .env.example).
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { clientIp, ipBucket } from './ip.mjs';

const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const PORT = num(process.env.RELAY_PORT, 8787);
const HOST = process.env.RELAY_HOST || '127.0.0.1';
const ROOM_MAX = Math.max(2, num(process.env.RELAY_ROOM_MAX, 50));
const SEE_M = Math.max(10, num(process.env.RELAY_SEE_M, 200));
const ORIGINS = (process.env.RELAY_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const TICK_MS = 100;
const MAX_BYTES = 2048;
/** Messages a second per connection (a pose is 10): a burst over this closes it. */
const RATE = 30;
const PER_NETWORK = 8;
const CITY_RE = /^[a-z0-9-]{1,32}$/;

function originOk(origin) {
  if (!origin) return false;
  if (ORIGINS.length) return ORIGINS.includes(origin);
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function cleanNick(s) {
  const n = String(s ?? '')
    .replace(/[^A-Za-z0-9 _.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return n.length >= 2 ? n : 'PLAYER';
}

function cleanPose(p) {
  if (!Array.isArray(p) || p.length !== 6) return null;
  const out = [];
  for (let i = 0; i < 5; i++) {
    const v = Number(p[i]);
    if (!Number.isFinite(v) || Math.abs(v) > 1e6) return null;
    out.push(Math.round(v * 100) / 100);
  }
  out.push(p[5] ? 1 : 0);
  return out;
}

/** city -> copies; a copy: { name, players: Map<id, player> } */
const cities = new Map();
const perNetwork = new Map();
let copyN = 0;

function joinCopy(city, player) {
  let copies = cities.get(city);
  if (!copies) cities.set(city, (copies = []));
  let best = null;
  for (const c of copies) if (c.players.size < ROOM_MAX && (!best || c.players.size > best.players.size)) best = c;
  if (!best) {
    best = { name: `${city}-${++copyN}`, players: new Map() };
    copies.push(best);
  }
  best.players.set(player.id, player);
  return best;
}

function leaveCopy(player) {
  const c = player.copy;
  if (!c) return;
  c.players.delete(player.id);
  for (const o of c.players.values()) send(o, { t: 'bye', id: player.id });
  if (!c.players.size) {
    const copies = cities.get(player.city) ?? [];
    const i = copies.indexOf(c);
    if (i >= 0) copies.splice(i, 1);
    if (!copies.length) cities.delete(player.city);
  }
  player.copy = null;
}

function send(player, m) {
  if (player.ws.readyState === 1) player.ws.send(JSON.stringify(m));
}

const wss = new WebSocketServer({ host: HOST, port: PORT, maxPayload: MAX_BYTES });

wss.on('connection', (ws, req) => {
  if (!originOk(req.headers.origin)) {
    ws.close(1008, 'origin');
    return;
  }
  const bucket = ipBucket(clientIp(req.socket.remoteAddress, req.headers['x-real-ip']));
  if (bucket) {
    const n = perNetwork.get(bucket) ?? 0;
    if (n >= PER_NETWORK) {
      ws.close(1008, 'busy');
      return;
    }
    perNetwork.set(bucket, n + 1);
  }
  const player = { id: randomBytes(6).toString('hex'), ws, city: null, copy: null, nick: 'PLAYER', pose: null, n: 0, at: Date.now() };

  ws.on('message', (data, binary) => {
    const now = Date.now();
    if (now - player.at > 1000) {
      player.at = now;
      player.n = 0;
    }
    if (++player.n > RATE || binary) {
      ws.close(1008, 'rate');
      return;
    }
    let m;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      if (player.copy || typeof m.city !== 'string' || !CITY_RE.test(m.city)) return send(player, { t: 'error', text: 'bad hello' });
      player.city = m.city;
      player.nick = cleanNick(m.nick);
      player.copy = joinCopy(m.city, player);
      send(player, { t: 'welcome', id: player.id, room: player.copy.name });
    } else if (m.t === 'pose') {
      const p = cleanPose(m.p);
      if (p) player.pose = p;
    } else if (m.t === 'nick') player.nick = cleanNick(m.nick);
  });

  ws.on('close', () => {
    leaveCopy(player);
    if (bucket) {
      const n = (perNetwork.get(bucket) ?? 1) - 1;
      if (n > 0) perNetwork.set(bucket, n);
      else perNetwork.delete(bucket);
    }
  });
});

// Each tick, each player gets the players near them in their copy
setInterval(() => {
  const at = Date.now();
  for (const copies of cities.values()) {
    for (const c of copies) {
      const list = [...c.players.values()].filter((p) => p.pose);
      for (const me of c.players.values()) {
        if (!me.pose) continue;
        const near = [];
        for (const o of list) {
          if (o === me) continue;
          if (Math.hypot(o.pose[0] - me.pose[0], o.pose[1] - me.pose[1]) <= SEE_M) near.push({ id: o.id, nick: o.nick, p: o.pose });
        }
        send(me, { t: 'snap', at, players: near });
      }
    }
  }
}, TICK_MS);

wss.on('listening', () => {
  console.log(`relay listening on ${HOST}:${PORT} (copies of ${ROOM_MAX}, see ${SEE_M} m, origins: ${ORIGINS.length ? ORIGINS.join(' ') : 'localhost only'})`);
});
