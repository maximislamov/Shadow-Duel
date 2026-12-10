const WebSocket = require('ws');
const [,, url, room, secs = '60'] = process.argv;
const ws = new WebSocket(url); let last = null, phase = '';
const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m));
ws.on('open', () => send({ t: 'join', room, name: 'Bot' }));
ws.on('message', d => { const m = JSON.parse(d); if (m.t === 's') last = m; if (m.t === 'lobby') { phase = m.phase; const me = m.players[1]; if ((phase === 'lobby' || phase === 'matchEnd') && me && !me.ready) setTimeout(() => send({ t: 'ready' }), 1500); } if (m.t === 'error') { console.log(m); process.exit(1); } });
setInterval(() => {
  if (!last || last.p !== 'fight') return;
  const me = last.f[1], op = last.f[0], dist = Math.abs(me[0] - op[0]);
  const r = Math.random();
  const toward = op[0] < me[0] ? 1 : 2, away = toward === 1 ? 2 : 1;
  if (dist > 140) send({ t: 'in', h: r < 0.15 ? 4 : toward });
  else if (r < 0.25) send({ t: 'in', h: away });
  else if (r < 0.35) send({ t: 'in', h: 8 | away });
  else { send({ t: 'in', h: 0 }); send({ t: 'pr', k: 'pkkws'[Math.floor(Math.random() * 5)] }); }
}, 180);
setTimeout(() => process.exit(0), Number(secs) * 1000);
