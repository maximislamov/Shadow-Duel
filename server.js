'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const SIM = require('./public/sim.js');

const PORT = Number(process.env.PORT) || 3000;
const PUB = path.join(__dirname, 'public');
const TICK = 1000 / 60;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json' };
const rooms = new Map();
const MAX_ROOMS = 500, GRACE = 20000, PAUSE_BUDGET = 30000, MAX_CLIENTS = 2000, IP_WS = 12, IP_CREATES = 8;
const ipConns = new Map(), ipCreates = new Map();
const HDR = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss: https://0.peerjs.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:" };
const LIVE = { countdown: 1, fight: 1, roundEnd: 1, matchEnd: 1 };

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: wss.clients.size })); }
  if (p.includes('\0')) { res.writeHead(400); return res.end(); }
  if (p === '/') p = '/index.html';
  const fp = path.normalize(path.join(PUB, p));
  if (!fp.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  try {
    fs.readFile(fp, (e, d) => {
      if (e) { res.writeHead(404, { 'content-type': 'text/plain', ...HDR }); return res.end('Not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream', 'cache-control': 'no-cache', ...HDR });
      res.end(d);
    });
  } catch { res.writeHead(400); res.end(); }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });

function rid() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s;
  do { s = ''; for (let i = 0; i < 6; i++) s += c[Math.floor(Math.random() * c.length)]; } while (rooms.has(s));
  return s;
}
function send(ws, m) {
  if (!ws || ws.readyState !== 1) return;
  if (ws.bufferedAmount > 262144) return ws.terminate();
  if (ws.bufferedAmount > 65536) return;
  ws.send(typeof m === 'string' ? m : JSON.stringify(m));
}
function cleanName(n) { return (typeof n === 'string' ? n : '').replace(/[^\p{L}\p{N} _\-.]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Kämpfer'; }

function mkRoom() {
  const r = { id: rid(), players: [null, null], G: SIM.newGame(), fr: 0, ev: [], emptySince: Date.now(), lastPhase: 'lobby', hadTwo: false, paused: false };
  rooms.set(r.id, r);
  return r;
}
function broadcast(r, m) { const s = JSON.stringify(m); r.players.forEach(p => p && send(p.ws, s)); }
function lobbyMsg(r) {
  return { t: 'lobby', room: r.id, phase: r.G.phase, mw: r.G.mw, wins: r.G.f.map(f => f.wins), paused: r.paused,
    players: r.players.map((p, i) => p ? { name: p.name, ready: p.ready, dc: !p.ws, lo: r.G.lo[i] } : null) };
}
function sendLobby(r) { broadcast(r, lobbyMsg(r)); }

function join(ws, r, name, lo) {
  const idx = r.players[0] ? 1 : 0;
  SIM.setLoadout(r.G, idx, Array.isArray(lo) ? lo[0] : 0, Array.isArray(lo) ? lo[1] : 0);
  const token = crypto.randomBytes(12).toString('hex');
  r.players[idx] = { ws, name: cleanName(name), ready: false, token, dcAt: 0, pauseUsed: 0 };
  r.emptySince = 0;
  if (r.players[0] && r.players[1]) r.hadTwo = true;
  ws.room = r; ws.idx = idx;
  send(ws, { t: 'joined', room: r.id, you: idx, token });
  sendLobby(r);
  const other = r.players[1 - idx];
  if (other) send(other.ws, { t: 'info', msg: `${r.players[idx].name} ist beigetreten!` });
}
function resume(ws, r, idx) {
  const p = r.players[idx];
  if (p.ws && p.ws !== ws) { p.ws.room = null; p.ws.idx = -1; send(p.ws, { t: 'kicked' }); try { p.ws.close(4001, 'otherTab'); } catch {} }
  if (p.dcAt) p.pauseUsed += Math.max(3000, Date.now() - p.dcAt);
  p.ws = ws; p.dcAt = 0;
  ws.room = r; ws.idx = idx;
  r.paused = r.players.some(o => o && !o.ws);
  r.G.f.forEach(F => { F.buf.length = 0; });
  send(ws, { t: 'joined', room: r.id, you: idx, token: p.token });
  sendLobby(r);
  const other = r.players[1 - idx];
  if (other) send(other.ws, { t: 'info', msg: `${p.name} ist wieder da!` });
}
function leave(ws) {
  const r = ws.room;
  if (!r) return;
  const p = r.players[ws.idx];
  if (p && p.ws === ws && LIVE[r.G.phase] && p.pauseUsed < PAUSE_BUDGET) {
    p.ws = null; p.dcAt = Date.now();
    const F = r.G.f[ws.idx]; F.hold = 0; F.buf.length = 0;
    r.paused = true;
    r.players.forEach(o => o && o.ws && send(o.ws, { t: 'info', msg: `${p.name} hat die Verbindung verloren – warte bis zu ${Math.ceil(Math.min(GRACE, PAUSE_BUDGET - p.pauseUsed) / 1000)} s…` }));
    sendLobby(r);
  } else if (p && p.ws === ws) dropPlayer(r, ws.idx);
  ws.room = null; ws.idx = -1;
}
function dropPlayer(r, idx) {
  const p = r.players[idx];
  {
    r.players[idx] = null;
    r.paused = false;
    if (r.G.phase !== 'lobby') SIM.toLobby(r.G);
    r.players.forEach(o => { if (o) { o.ready = false; send(o.ws, { t: 'info', msg: `${p.name} hat die Lobby verlassen.` }); } });
    r.lastPhase = r.G.phase;
    sendLobby(r);
    if (!r.players[0] && !r.players[1]) r.emptySince = Date.now();
  }
}

function handle(ws, m) {
  const r = ws.room;
  switch (m.t) {
    case 'create':
      if (r) return;
      {
        const now = Date.now(), c = (ipCreates.get(ws.ip) || []).filter(t => now - t < 60000);
        if (c.length >= IP_CREATES) return send(ws, { t: 'error', code: 'busy', msg: 'Zu viele Lobbys erstellt. Bitte kurz warten.' });
        c.push(now); ipCreates.set(ws.ip, c);
      }
      if (rooms.size >= MAX_ROOMS) {
        let oldest = null;
        for (const o of rooms.values()) if (o.emptySince && (!oldest || o.emptySince < oldest.emptySince)) oldest = o;
        if (!oldest) return send(ws, { t: 'error', code: 'busy', msg: 'Server ist gerade voll. Bitte gleich nochmal versuchen.' });
        rooms.delete(oldest.id);
      }
      join(ws, mkRoom(), m.name, m.lo);
      break;
    case 'join': {
      if (r) return;
      if (typeof m.room !== 'string') return;
      const room = rooms.get(m.room.toUpperCase().slice(0, 8));
      if (!room) return send(ws, { t: 'error', code: 'noroom', msg: 'Lobby nicht gefunden oder abgelaufen.' });
      const ti = typeof m.token === 'string' ? room.players.findIndex(p => p && p.token === m.token) : -1;
      if (ti >= 0) return resume(ws, room, ti);
      if (room.players[0] && room.players[1]) return send(ws, { t: 'error', code: 'full', msg: 'Diese Lobby ist schon voll.' });
      join(ws, room, m.name, m.lo);
      break;
    }
    case 'ready': {
      if (!r || r.paused) return;
      { const now = Date.now(); if (now - (ws.lastReady || 0) < 200) return; ws.lastReady = now; }
      const ph = r.G.phase;
      if (ph !== 'lobby' && ph !== 'matchEnd') return;
      const p = r.players[ws.idx];
      p.ready = !p.ready;
      if (r.players[0] && r.players[1] && r.players[0].ready && r.players[1].ready) {
        r.players.forEach(o => { o.ready = false; });
        SIM.startMatch(r.G);
        r.players.forEach(p => { p.pauseUsed = 0; });
        r.lastPhase = r.G.phase;
      }
      sendLobby(r);
      break;
    }
    case 'load': {
      if (!r || !Array.isArray(m.lo)) return;
      const ph = r.G.phase;
      if (ph !== 'lobby' && ph !== 'matchEnd') return;
      const now = Date.now();
      if (now - (ws.lastLoad || 0) < 150) return;
      ws.lastLoad = now;
      const prev = r.G.lo[ws.idx], next = SIM.cleanLoad(m.lo[0], m.lo[1]);
      if (prev[0] === next[0] && prev[1] === next[1]) return;
      SIM.setLoadout(r.G, ws.idx, next[0], next[1]);
      if (r.players[ws.idx]) r.players[ws.idx].ready = false;
      sendLobby(r);
      break;
    }
    case 'in':
      if (!r) return;
      ws.lastIn = Date.now();
      if (typeof m.h !== 'number' || !Number.isFinite(m.h)) return;
      r.G.f[ws.idx].hold = (m.h | 0) & 31;
      break;
    case 'pr': {
      if (!r || r.paused || typeof m.k !== 'string' || SIM.KEYS.indexOf(m.k) < 0 || m.k.length !== 1) return;
      const F = r.G.f[ws.idx];
      if (F.buf.length < 6) F.buf.push({ k: m.k, t: r.G.tick });
      break;
    }
    case 'leave':
      if (r) { const i = ws.idx; ws.room = null; ws.idx = -1; dropPlayer(r, i); }
      break;
    case 'ping':
      if (typeof m.c === 'number') send(ws, { t: 'pong', c: m.c });
      break;
  }
}

wss.on('connection', (ws, req) => {
  const ra = req.socket.remoteAddress || '';
  const fromLocal = ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
  ws.ip = String((fromLocal && req.headers['cf-connecting-ip']) || ra);
  const nIp = (ipConns.get(ws.ip) || 0) + 1;
  if (nIp > IP_WS || wss.clients.size > MAX_CLIENTS) return ws.close(1013, nIp > IP_WS ? 'ip' : 'full');
  ipConns.set(ws.ip, nIp);
  ws.alive = true; ws.room = null; ws.idx = -1; ws.msgs = 0; ws.lastMsg = ws.lastIn = Date.now();
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (data, isBin) => {
    if (isBin || ++ws.msgs > 240) return;
    ws.lastMsg = Date.now();
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    try { handle(ws, m); } catch (e) { console.error('handle error', e); }
  });
  ws.on('close', () => { leave(ws); const n = (ipConns.get(ws.ip) || 1) - 1; if (n > 0) ipConns.set(ws.ip, n); else ipConns.delete(ws.ip); });
  ws.on('error', () => {});
});

setInterval(() => {
  const now = Date.now();
  wss.clients.forEach(ws => {
    ws.msgs = 0;
    if (now - ws.lastMsg > (ws.room ? 120000 : 20000)) return ws.terminate();
    if (ws.room && now - ws.lastIn > 1000) ws.room.G.f[ws.idx].hold = 0;
  });
  for (const r of rooms.values()) r.players.forEach((p, i) => { if (p && !p.ws && now - p.dcAt > Math.min(GRACE, PAUSE_BUDGET - p.pauseUsed)) dropPlayer(r, i); });
}, 1000);
setInterval(() => {
  wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch {} });
  const now = Date.now();
  for (const [id, r] of rooms) if (r.emptySince && now - r.emptySince > (r.hadTwo ? 10 * 60 * 1000 : 5 * 60 * 1000)) rooms.delete(id);
  for (const [ip, c] of ipCreates) if (!c.some(t => now - t < 60000)) ipCreates.delete(ip);
}, 15000);

function tickRoom(r) {
  const ending = r.G.phase === 'roundEnd' && (r.G.f.some(f => f.wins >= SIM.C.WINS) || r.G.round >= SIM.C.MAX_ROUNDS);
  if (r.paused && !ending) return;
  r.fr++;
  try { SIM.step(r.G); } catch (e) { console.error('sim error', e); SIM.toLobby(r.G); }
  if (r.G.ev.length) { r.ev.push(...r.G.ev); r.G.ev.length = 0; }
  if (r.G.phase !== r.lastPhase) {
    r.lastPhase = r.G.phase;
    if (r.G.phase === 'matchEnd') { r.players.forEach(p => p && (p.ready = false)); sendLobby(r); }
  }
  if ((r.G.phase === 'lobby' || r.G.phase === 'matchEnd') && !r.ev.length && r.fr % 30) return;
  {
    const m = SIM.pack(r.G);
    m.n = r.fr;
    if (r.ev.length) { m.e = r.ev; r.ev = []; }
    broadcast(r, m);
  }
}
let last = performance.now(), acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += now - last; last = now;
  let n = 0;
  while (acc >= TICK && n < 6) { acc -= TICK; n++; for (const r of rooms.values()) if (r.players[0] || r.players[1]) tickRoom(r); }
  if (acc > TICK * 6) acc = 0;
}, 4);

server.listen(PORT, () => console.log(`Shadow Duel läuft auf http://localhost:${PORT}`));
