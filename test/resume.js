const WebSocket = require('ws');
const URL_ = process.argv[2] || 'ws://localhost:3000/ws';
const sleep = ms => new Promise(r => setTimeout(r, ms));
function cl(name) { const ws = new WebSocket(URL_); const c = { ws, msgs: [], last: null, lobby: null, joined: null };
  ws.on('message', d => { const m = JSON.parse(d); c.msgs.push(m); if (m.t === 's') c.last = m; if (m.t === 'lobby') c.lobby = m; if (m.t === 'joined') c.joined = m; });
  c.send = m => ws.send(JSON.stringify(m)); return new Promise(r => ws.on('open', () => r(c))); }
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
(async () => {
  const a = await cl('A'); a.send({ t: 'create', name: 'A' }); await sleep(200);
  const room = a.joined.room; let b = await cl('B'); b.send({ t: 'join', room, name: 'B' }); await sleep(200);
  const tok = b.joined.token; ok(typeof tok === 'string' && tok.length > 10, 'token issued');
  a.send({ t: 'ready' }); b.send({ t: 'ready' }); while (!a.last || a.last.p !== 'fight') await sleep(50);
  a.send({ t: 'in', h: 2 }); await sleep(600); a.send({ t: 'in', h: 0 }); await sleep(100);
  const hpBefore = a.last.f[1][5], tmBefore = a.last.tm;
  b.ws.terminate(); await sleep(800);
  ok(a.lobby.paused === true && a.lobby.players[1].dc === true, 'paused after drop');
  const n0 = a.last.n; await sleep(500); ok(a.last.n === n0, 'sim frozen while paused');
  const c3 = await cl('C'); c3.send({ t: 'join', room, name: 'C' }); await sleep(200);
  ok(c3.msgs.some(m => m.t === 'error' && m.code === 'full'), 'slot reserved for dropped player');
  b = await cl('B2'); b.send({ t: 'join', room, name: 'B', token: tok }); setInterval(() => b.send({ t: 'ping', c: 1 }), 2000); await sleep(300);
  ok(b.joined && b.joined.you === 1, 'resumed same slot');
  ok(a.lobby.paused === false && a.lobby.phase === 'fight', 'unpaused, still fighting');
  await sleep(300); ok(a.last.n > n0 && a.last.tm <= tmBefore, 'sim running again');
  // held-input timeout
  a.send({ t: 'in', h: 2 }); const x0 = a.last.f[0][0]; await sleep(2600); const x1 = a.last.f[0][0]; await sleep(600); const x2 = a.last.f[0][0];
  ok(x1 !== x0 && x2 === x1, 'stale hold cleared after 1s w/o input', x0, x1, x2);
  // match end mw in lobby
  a.ws.terminate(); await sleep(500);
  ok(b.lobby.paused === true, 'paused on A drop');
  console.log('waiting grace...'); await sleep(21500);
  ok(b.lobby.phase === 'lobby' && b.lobby.players[0] === null, 'dropped after grace');
  b.ws.close(); c3.ws.close(); process.exit();
})();
