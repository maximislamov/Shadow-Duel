const WebSocket = require('ws');
const URL_ = process.argv[2] || 'ws://localhost:3000/ws';
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(name) {
  const ws = new WebSocket(URL_); const c = { ws, msgs: [], last: null, lobby: null, ev: [] };
  ws.on('message', d => { const m = JSON.parse(d); if (m.t === 's') { c.last = m; if (m.e) c.ev.push(...m.e); } else { c.msgs.push(m); if (m.t === 'lobby') c.lobby = m; } });
  c.send = m => ws.send(JSON.stringify(m));
  c.open = new Promise(r => ws.on('open', r));
  return c;
}
(async () => {
  const a = client('A'); await a.open; a.send({ t: 'create', name: 'Alice<script>' });
  await sleep(500);
  const room = a.msgs.find(m => m.t === 'joined').room; console.log('room', room);
  const b = client('B'); await b.open; b.send({ t: 'join', room, name: 'Bob' });
  await sleep(500);
  console.log('lobby', JSON.stringify(a.lobby));
  const c3 = client('C'); await c3.open; c3.send({ t: 'join', room, name: 'X' }); await sleep(400); console.log('third:', JSON.stringify(c3.msgs));
  c3.ws.close();
  a.send({ t: 'ready' }); b.send({ t: 'ready' }); await sleep(300);
  console.log('phase after ready', a.lobby.phase);
  await sleep(2800);
  console.log('phase', a.last.p);
  // A walks right towards B; then spams punches, B idle
  a.send({ t: 'in', h: 2 }); await sleep(1200); a.send({ t: 'in', h: 0 });
  console.log('pos', a.last.f[0][0], a.last.f[1][0]);
  for (let i = 0; i < 60 && a.last.p === 'fight'; i++) { a.send({ t: 'pr', k: ['p', 'k', 'w'][i % 3] }); a.send({ t: 'in', h: 2 }); await sleep(120); }
  console.log('hp', a.last.f[0][5], a.last.f[1][5], 'phase', a.last.p, 'wins', a.last.f[0][11]);
  const counts = {}; a.ev.forEach(e => counts[e.e] = (counts[e.e] || 0) + 1); console.log('events', counts);
  // B blocks test
  await sleep(4000); console.log('phase now', a.last.p, 'round', a.last.r);
  while (a.last.p !== 'fight') await sleep(50);
  a.send({ t: 'in', h: 2 }); await sleep(1200); a.send({ t: 'in', h: 0 });
  b.send({ t: 'in', h: 2 }); // B faces left, holding right = back => block
  a.ev = [];
  for (let i = 0; i < 20; i++) { a.send({ t: 'pr', k: 'k' }); a.send({ t: 'in', h: 2 }); await sleep(150); }
  const c2 = {}; a.ev.forEach(e => c2[e.e] = (c2[e.e] || 0) + 1); console.log('block events', c2, 'hpB', a.last.f[1][5]);
  // malformed
  a.ws.send('garbage'); a.ws.send(JSON.stringify({ t: 'pr', k: 'pkws' })); a.ws.send(JSON.stringify([1])); a.ws.send(JSON.stringify({ t: 'in', h: 'x' }));
  await sleep(300);
  b.ws.close(); await sleep(500);
  console.log('after leave', JSON.stringify(a.lobby), a.msgs.filter(m => m.t === 'info').map(m => m.msg));
  a.ws.close(); process.exit(0);
})();
