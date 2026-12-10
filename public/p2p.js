(() => {
  'use strict';
  const SIM = window.SIM;
  const AI = window.AI;
  const TICK = 1000 / 60, GRACE = 20000, PAUSE_BUDGET = 30000;
  const LIVE = { countdown: 1, fight: 1, roundEnd: 1, matchEnd: 1 };
  const ICE = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  };
  const PREFIX = 'sd2-';
  function cleanName(n) {
    return (typeof n === 'string' ? n : '').replace(/[^\p{L}\p{N} _\-.]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Kämpfer';
  }
  function startLocalRoomLoop(room, sendSnapshot, onMatchEnd, pauseWhenHidden, bot) {
    let last = performance.now(), acc = 0;
    const reset = () => { last = performance.now(); acc = 0; };
    if (pauseWhenHidden) document.addEventListener('visibilitychange', reset);
    const timer = setInterval(() => {
      if (room.closed || room.paused || (pauseWhenHidden && document.hidden)) {
        reset(); return;
      }
      const now = performance.now();
      acc += now - last; last = now;
      let n = 0;
      while (acc >= TICK && n < 6) {
        acc -= TICK; n++;
        room.fr++;
        if (bot && room.G.phase === 'fight') {
          const F = room.G.f[1], r = bot.think(room.G, 1);
          F.hold = r.hold;
          if (r.press && F.buf.length < 6) F.buf.push({ k: r.press, t: room.G.tick });
        }
        try { SIM.step(room.G); } catch { SIM.toLobby(room.G); }
        if (room.G.ev.length) { room.ev.push(...room.G.ev); room.G.ev.length = 0; }
        if (room.G.phase !== room.lastPhase) {
          room.lastPhase = room.G.phase;
          if (room.G.phase === 'matchEnd') onMatchEnd();
        }
        if ((room.G.phase === 'lobby' || room.G.phase === 'matchEnd') && !room.ev.length && room.fr % 30) continue;
        const snap = SIM.pack(room.G);
        snap.n = room.fr;
        if (room.ev.length) { snap.e = room.ev; room.ev = []; }
        sendSnapshot(snap);
      }
      if (acc > TICK * 6) acc = 0;
    }, 8);
    return () => {
      clearInterval(timer);
      if (pauseWhenHidden) document.removeEventListener('visibilitychange', reset);
    };
  }
  function mkCode() {
    const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 6; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  }
  function mkToken() {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  }

  window.createP2PSocket = function createP2PSocket() {
    let peer = null, guestConn = null, hostConn = null, mode = null;
    let stopTicks = null, graceId = 0, connectTimer = 0, closed = false;
    let room = null;

    const sock = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      send(raw) {
        if (closed) return;
        let m;
        try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
        if (!mode) {
          if (m.t === 'create') startHost(m.name);
          else if (m.t === 'join') startGuest(String(m.room || '').toUpperCase().slice(0, 8), m.name, m.token);
          return;
        }
        if (mode === 'host') handleHostMsg(0, m);
        else if (mode === 'guest') {
          if (hostConn && hostConn.open) {
            try { hostConn.send(typeof raw === 'string' ? raw : JSON.stringify(m)); } catch {}
          }
        }
      },
      close(code = 1000, reason = '') {
        if (closed) return;
        closed = true;
        sock.readyState = 3;
        if (stopTicks) stopTicks();
        clearInterval(graceId); clearTimeout(connectTimer);
        if (guestConn) { try { guestConn.close(); } catch {} guestConn = null; }
        if (hostConn) { try { hostConn.close(); } catch {} hostConn = null; }
        if (peer) { try { peer.destroy(); } catch {} peer = null; }
        if (sock.onclose) sock.onclose({ code, reason });
      }
    };

    function emitLocal(obj) {
      if (closed || !sock.onmessage) return;
      sock.onmessage({ data: typeof obj === 'string' ? obj : JSON.stringify(obj) });
    }
    function sendTo(idx, obj) {
      const s = typeof obj === 'string' ? obj : JSON.stringify(obj);
      if (idx === 0) emitLocal(s);
      else if (guestConn && guestConn.open) { try { guestConn.send(s); } catch {} }
    }
    function broadcast(obj) {
      const s = typeof obj === 'string' ? obj : JSON.stringify(obj);
      emitLocal(s);
      if (guestConn && guestConn.open) { try { guestConn.send(s); } catch {} }
    }
    function lobbyMsg() {
      return {
        t: 'lobby', room: room.id, phase: room.G.phase, mw: room.G.mw,
        wins: room.G.f.map(f => f.wins), paused: room.paused,
        players: room.players.map(p => p ? { name: p.name, ready: p.ready, dc: !!p.dc } : null)
      };
    }
    function sendLobby() { broadcast(lobbyMsg()); }

    function dropGuest() {
      if (!room || !room.players[1]) return;
      const name = room.players[1].name;
      room.players[1] = null;
      room.paused = false;
      if (guestConn) { try { guestConn.close(); } catch {} guestConn = null; }
      if (room.G.phase !== 'lobby') SIM.toLobby(room.G);
      if (room.players[0]) {
        room.players[0].ready = false;
        sendTo(0, { t: 'info', msg: `${name} hat die Lobby verlassen.` });
      }
      room.lastPhase = room.G.phase;
      sendLobby();
    }

    function handleHostMsg(idx, m) {
      if (!room || !m || typeof m !== 'object') return;
      const p = room.players[idx];
      if (!p) return;
      if (idx === 1) p.lastMsg = Date.now();
      switch (m.t) {
        case 'ready': {
          if (room.paused) return;
          const ph = room.G.phase;
          if (ph !== 'lobby' && ph !== 'matchEnd') return;
          const now = Date.now();
          if (now - (p.lastReady || 0) < 200) return;
          p.lastReady = now;
          p.ready = !p.ready;
          if (room.players[0] && room.players[1] && room.players[0].ready && room.players[1].ready) {
            SIM.startMatch(room.G);
            room.players.forEach(o => { o.pauseUsed = 0; });
            room.lastPhase = room.G.phase;
          }
          sendLobby();
          break;
        }
        case 'in':
          if (typeof m.h !== 'number' || !Number.isFinite(m.h)) return;
          p.lastIn = Date.now();
          room.G.f[idx].hold = (m.h | 0) & 15;
          break;
        case 'pr': {
          if (room.paused || typeof m.k !== 'string' || 'pkws'.indexOf(m.k) < 0 || m.k.length !== 1) return;
          const F = room.G.f[idx];
          if (F.buf.length < 6) F.buf.push({ k: m.k, t: room.G.tick });
          break;
        }
        case 'leave':
          if (idx === 1) dropGuest();
          break;
        case 'ping':
          if (typeof m.c === 'number') sendTo(idx, { t: 'pong', c: m.c });
          break;
      }
    }

    function startHost(name) {
      mode = 'host';
      if (typeof window.Peer !== 'function') {
        emitLocal({ t: 'error', code: 'nop2p', msg: 'Peer-to-Peer-Bibliothek konnte nicht geladen werden.' });
        return;
      }
      const code = mkCode();
      const hostTok = mkToken();
      room = {
        id: code, G: SIM.newGame(), fr: 0, ev: [], lastPhase: 'lobby', paused: false,
        players: [{ name: cleanName(name), ready: false, token: hostTok, dc: false, dcAt: 0, pauseUsed: 0, lastIn: Date.now() }, null]
      };
      peer = new window.Peer(PREFIX + code, { config: ICE });
      peer.on('open', () => {
        if (closed) return;
        emitLocal({ t: 'joined', room: code, you: 0, token: hostTok });
        sendLobby();
        stopTicks = startLocalRoomLoop(room, broadcast, () => {
          room.players.forEach(o => o && (o.ready = false));
          sendLobby();
        }, false, null);
        graceId = setInterval(() => {
          if (closed || !room) return;
          const now = Date.now(), g = room.players[1];
          if (g && !g.dc && now - g.lastIn > 1000) room.G.f[1].hold = 0;
          if (g && g.dc && now - g.dcAt > Math.min(GRACE, PAUSE_BUDGET - g.pauseUsed)) dropGuest();
        }, 1000);
      });
      peer.on('connection', conn => {
        if (closed) { try { conn.close(); } catch {} return; }
        let accepted = false;
        conn.on('data', raw => {
          let m;
          try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
          if (!m || typeof m !== 'object') return;
          if (!accepted) {
            if (m.t !== 'join') return;
            const g = room.players[1];
            if (g && typeof m.token === 'string' && g.token === m.token) {
              if (guestConn && guestConn !== conn) {
                try { guestConn.send(JSON.stringify({ t: 'kicked' })); guestConn.close(); } catch {}
              }
              if (g.dcAt) g.pauseUsed += Math.max(3000, Date.now() - g.dcAt);
              g.dc = false; g.dcAt = 0; g.lastIn = Date.now();
              guestConn = conn; accepted = true;
              room.paused = false;
              room.G.f.forEach(F => { F.buf.length = 0; });
              sendTo(1, { t: 'joined', room: room.id, you: 1, token: g.token });
              sendLobby();
              sendTo(0, { t: 'info', msg: `${g.name} ist wieder da!` });
              return;
            }
            if (g) {
              try { conn.send(JSON.stringify({ t: 'error', code: 'full', msg: 'Diese Lobby ist schon voll.' })); } catch {}
              setTimeout(() => { try { conn.close(); } catch {} }, 100);
              return;
            }
            const tok = mkToken();
            room.players[1] = { name: cleanName(m.name), ready: false, token: tok, dc: false, dcAt: 0, pauseUsed: 0, lastIn: Date.now() };
            guestConn = conn; accepted = true;
            sendTo(1, { t: 'joined', room: room.id, you: 1, token: tok });
            sendLobby();
            return;
          }
          if (conn === guestConn) handleHostMsg(1, m);
        });
        const onDrop = () => {
          if (conn !== guestConn || !room) return;
          guestConn = null;
          const g = room.players[1];
          if (!g) return;
          if (LIVE[room.G.phase] && g.pauseUsed < PAUSE_BUDGET) {
            g.dc = true; g.dcAt = Date.now();
            room.G.f[1].hold = 0; room.G.f[1].buf.length = 0;
            room.paused = true;
            const rem = Math.ceil(Math.min(GRACE, PAUSE_BUDGET - g.pauseUsed) / 1000);
            sendTo(0, { t: 'info', msg: `${g.name} hat die Verbindung verloren – warte bis zu ${rem} s…` });
            sendLobby();
          } else dropGuest();
        };
        conn.on('close', onDrop);
        conn.on('error', onDrop);
      });
      peer.on('error', err => {
        if (closed) return;
        if (err && err.type === 'unavailable-id') { try { peer.destroy(); } catch {} startHost(name); return; }
        emitLocal({ t: 'error', code: 'p2p', msg: 'Verbindung zum Vermittlungs-Server fehlgeschlagen. Bitte nochmal versuchen.' });
      });
    }

    function startGuest(roomCode, name, token) {
      mode = 'guest';
      if (typeof window.Peer !== 'function') {
        emitLocal({ t: 'error', code: 'nop2p', msg: 'Peer-to-Peer-Bibliothek konnte nicht geladen werden.' });
        return;
      }
      if (!roomCode) {
        emitLocal({ t: 'error', code: 'noroom', msg: 'Lobby nicht gefunden oder abgelaufen.' });
        return;
      }
      peer = new window.Peer({ config: ICE });
      connectTimer = setTimeout(() => {
        if (!closed && (!hostConn || !hostConn.open)) {
          emitLocal({ t: 'error', code: 'noroom', msg: 'Lobby nicht gefunden oder Verbindung blockiert.' });
        }
      }, 10000);
      peer.on('open', () => {
        if (closed) return;
        hostConn = peer.connect(PREFIX + roomCode, { reliable: true });
        hostConn.on('open', () => {
          clearTimeout(connectTimer);
          if (closed) return;
          hostConn.send(JSON.stringify({ t: 'join', room: roomCode, name, token }));
        });
        hostConn.on('data', raw => {
          if (closed) return;
          let m;
          try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
          if (m && m.t === 'kicked') { sock.close(4001, 'otherTab'); return; }
          emitLocal(typeof raw === 'string' ? raw : JSON.stringify(m));
        });
        hostConn.on('close', () => { if (!closed) sock.close(1006, ''); });
        hostConn.on('error', () => { if (!closed) sock.close(1006, ''); });
      });
      peer.on('error', err => {
        if (closed) return;
        clearTimeout(connectTimer);
        if (err && err.type === 'peer-unavailable') {
          emitLocal({ t: 'error', code: 'noroom', msg: 'Lobby nicht gefunden oder abgelaufen.' });
        } else {
          emitLocal({ t: 'error', code: 'p2p', msg: 'Verbindung zur Lobby fehlgeschlagen.' });
        }
      });
    }

    setTimeout(() => {
      if (closed) return;
      sock.readyState = 1;
      if (sock.onopen) sock.onopen();
    }, 0);
    return sock;
  };
  window.createBotSocket = function createBotSocket(level) {
    let closed = false, stopTicks = null, room = null;
    const sock = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      send(raw) {
        if (closed) return;
        let m;
        try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
        if (!room) {
          if (m.t === 'create') startBot(m.name);
        } else handleBotMsg(m);
      },
      close(code = 1000, reason = '') {
        if (closed) return;
        closed = true;
        if (room) room.closed = true;
        if (stopTicks) stopTicks();
        sock.readyState = 3;
        if (sock.onclose) sock.onclose({ code, reason });
      }
    };

    function emitLocal(obj) {
      if (closed || !sock.onmessage) return;
      sock.onmessage({ data: typeof obj === 'string' ? obj : JSON.stringify(obj) });
    }
    function broadcast(obj) { emitLocal(obj); }
    function sendLobby() {
      broadcast({
        t: 'lobby', room: room.id, phase: room.G.phase, mw: room.G.mw,
        wins: room.G.f.map(f => f.wins), paused: room.paused,
        players: room.players.map(p => p ? { name: p.name, ready: p.ready, dc: !!p.dc } : null)
      });
    }
    function startBot(name) {
      if (typeof AI !== 'object' || typeof AI.create !== 'function') {
        emitLocal({ t: 'error', code: 'noai', msg: 'Bot konnte nicht geladen werden.' });
        return;
      }
      const selected = AI.LEVELS.indexOf(level) >= 0 ? level : 'weak';
      room = {
        id: 'BOT', G: SIM.newGame(), fr: 0, ev: [], lastPhase: 'lobby', paused: false, closed: false,
        players: [{ name: cleanName(name), ready: false }, { name: `Bot (${AI.LABELS[selected]})`, ready: true }]
      };
      emitLocal({ t: 'joined', room: room.id, you: 0, bot: true, level: selected });
      sendLobby();
      SIM.startMatch(room.G);
      room.lastPhase = room.G.phase;
      sendLobby();
      const bot = AI.create(selected, (Math.random() * 4294967296) >>> 0);
      stopTicks = startLocalRoomLoop(room, broadcast, () => {
        room.players[0].ready = false;
        sendLobby();
      }, true, bot);
    }
    function handleBotMsg(m) {
      if (!room || !m || typeof m !== 'object') return;
      switch (m.t) {
        case 'ready':
          if (room.G.phase === 'lobby' || room.G.phase === 'matchEnd') {
            SIM.startMatch(room.G);
            room.players[0].ready = false;
            room.players[1].ready = true;
            room.lastPhase = room.G.phase;
            sendLobby();
          }
          break;
        case 'in':
          if (typeof m.h === 'number' && Number.isFinite(m.h)) room.G.f[0].hold = (m.h | 0) & 15;
          break;
        case 'pr': {
          if (typeof m.k !== 'string' || 'pkws'.indexOf(m.k) < 0 || m.k.length !== 1) return;
          const F = room.G.f[0];
          if (F.buf.length < 6) F.buf.push({ k: m.k, t: room.G.tick });
          break;
        }
        case 'leave':
          sock.close();
          break;
        case 'ping':
          if (typeof m.c === 'number') emitLocal({ t: 'pong', c: m.c });
          break;
      }
    }
    setTimeout(() => {
      if (closed) return;
      sock.readyState = 1;
      if (sock.onopen) sock.onopen();
    }, 0);
    return sock;
  };
})();
