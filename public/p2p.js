(() => {
  'use strict';
  const store = n => { let s = null; try { s = window[n]; } catch { } return {
    getItem: k => { try { return s ? s.getItem(k) : null; } catch { return null; } },
    setItem: (k, v) => { try { if (s) s.setItem(k, v); } catch { } },
    removeItem: k => { try { if (s) s.removeItem(k); } catch { } } }; };
  const LS = store('localStorage'), SS = store('sessionStorage');
  const SIM = window.SIM;
  const AI = window.AI;
  const TICK = 1000 / 60, GRACE = 20000, PAUSE_BUDGET = 30000;
  const LIVE = { countdown: 1, fight: 1, roundEnd: 1, matchEnd: 1 };
  const ACTIVE = { countdown: 1, fight: 1, roundEnd: 1 };
  const ICE = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  };
  const PREFIX = 'sd2-';
  const HOST_KEY = code => `sd_p2p_host_${code}`;
  function cleanName(n) {
    return (typeof n === 'string' ? n : '').replace(/[^\p{L}\p{N} _\-.]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Kämpfer';
  }
  function startLocalRoomLoop(room, sendSnapshot, onMatchEnd, pauseWhenHidden, bot) {
    let last = performance.now(), acc = 0;
    const reset = () => { last = performance.now(); acc = 0; };
    const orientation = pauseWhenHidden ? matchMedia('(orientation:portrait) and (pointer:coarse)') : null;
    let paused = !!(pauseWhenHidden && (document.hidden || orientation.matches || room.manualPaused));
    let resumeAt = 0;
    const syncPause = () => {
      const next = !!(pauseWhenHidden && (document.hidden || orientation.matches || room.manualPaused));
      if (next === paused) return;
      paused = next;
      reset();
      if (paused) resumeAt = 0;
      else if (ACTIVE[room.G.phase]) {
        resumeAt = performance.now() + 1000;
        sendSnapshot({ t: 'info', msg: 'Weiter…' });
      } else resumeAt = 0;
    };
    if (pauseWhenHidden) document.addEventListener('visibilitychange', syncPause);
    if (orientation) {
      if (orientation.addEventListener) orientation.addEventListener('change', syncPause);
      else orientation.addListener(syncPause);
    }
    const timer = setInterval(() => {
      const ending = room.G.phase === 'roundEnd' && (room.G.f.some(f => f.wins >= SIM.C.WINS) || room.G.round >= SIM.C.MAX_ROUNDS);
      if (room.closed || (room.paused && !ending)) {
        reset(); return;
      }
      const now = performance.now();
      if (pauseWhenHidden) {
        syncPause();
        if (paused || now < resumeAt) { reset(); return; }
      }
      acc += now - last; last = now;
      let n = 0;
      while (acc >= TICK && n < 6) {
        acc -= TICK; n++;
        room.fr++;
        const activeBot = typeof bot === 'function' ? bot() : bot;
        if (activeBot && room.G.phase === 'fight') {
          const F = room.G.f[1];
          let r;
          try { r = activeBot.think(room.G, 1); } catch {}
          const hold = r && Number.isInteger(r.hold) && r.hold >= 0 && r.hold <= 31 ? r.hold : 0;
          const press = r && (r.press === null || (typeof r.press === 'string' && r.press.length === 1 && SIM.KEYS.includes(r.press))) ? r.press : null;
          F.hold = hold;
          if (press && F.buf.length < 6) F.buf.push({ k: press, t: room.G.tick });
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
      if (pauseWhenHidden) document.removeEventListener('visibilitychange', syncPause);
      if (orientation) {
        if (orientation.removeEventListener) orientation.removeEventListener('change', syncPause);
        else orientation.removeListener(syncPause);
      }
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
    let room = null, hostLeave = false;
    function warnBeforeUnload(e) {
      if (mode === 'host' && room && room.players[1] && ACTIVE[room.G.phase]) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    }
    window.addEventListener('beforeunload', warnBeforeUnload);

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
          if (m.t === 'create') startHost(m.name, null, m.lo);
          else if (m.t === 'join') startGuest(String(m.room || '').toUpperCase().slice(0, 8), m.name, m.token, m.lo);
          else if (m.t === 'rehost') startRehost(m);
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
        window.removeEventListener('beforeunload', warnBeforeUnload);
        if (stopTicks) stopTicks();
        clearInterval(graceId); clearTimeout(connectTimer);
        if (guestConn) { try { guestConn.close(); } catch {} guestConn = null; }
        if (hostConn) { try { hostConn.close(); } catch {} hostConn = null; }
        if (peer) { try { peer.destroy(); } catch {} peer = null; }
        if (mode === 'host' && room && hostLeave) SS.removeItem(HOST_KEY(room.id));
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
        players: room.players.map((p, i) => p ? { name: p.name, ready: p.ready, dc: !!p.dc, lo: room.G.lo[i] } : null)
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
            room.players.forEach(o => { if (o) { o.pauseUsed = 0; o.ready = false; } });
            room.lastPhase = room.G.phase;
          }
          sendLobby();
          break;
        }
        case 'load': {
          const ph = room.G.phase;
          if (!Array.isArray(m.lo) || (ph !== 'lobby' && ph !== 'matchEnd')) return;
          const now = Date.now();
          if (now - (p.lastLoad || 0) < 150) return;
          p.lastLoad = now;
          const prev = room.G.lo[idx], next = SIM.cleanLoad(m.lo[0], m.lo[1]);
          if (prev[0] === next[0] && prev[1] === next[1]) return;
          SIM.setLoadout(room.G, idx, next[0], next[1]);
          p.ready = false;
          sendLobby();
          break;
        }
        case 'in':
          if (typeof m.h !== 'number' || !Number.isFinite(m.h)) return;
          p.lastIn = Date.now();
          room.G.f[idx].hold = (m.h | 0) & 31;
          break;
        case 'pr': {
          if (room.paused || typeof m.k !== 'string' || SIM.KEYS.indexOf(m.k) < 0 || m.k.length !== 1) return;
          const F = room.G.f[idx];
          if (F.buf.length < 6) F.buf.push({ k: m.k, t: room.G.tick });
          break;
        }
        case 'leave':
          if (idx === 1) dropGuest();
          else hostLeave = true;
          break;
        case 'ping':
          if (typeof m.c === 'number') sendTo(idx, { t: 'pong', c: m.c });
          break;
      }
    }

    function startHost(name, restored, lo) {
      mode = 'host';
      if (typeof window.Peer !== 'function') {
        emitLocal({ t: 'error', code: 'nop2p', msg: 'Peer-to-Peer-Bibliothek konnte nicht geladen werden.' });
        return;
      }
      const code = restored ? String(restored.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : mkCode();
      const hostTok = restored ? String(restored.hostTok || '') : mkToken();
      if (restored && (!/^[A-Z0-9]{6}$/.test(code) || !hostTok)) {
        emitLocal({ t: 'error', code: 'rehost', msg: 'Lobby konnte nicht wiederhergestellt werden' });
        return;
      }
      room = {
        id: code, G: SIM.newGame(), fr: 0, ev: [], lastPhase: 'lobby', paused: false,
        players: [{ name: cleanName(name), ready: false, token: hostTok, dc: false, dcAt: 0, pauseUsed: 0, lastIn: Date.now() }, null]
      };
      if (Array.isArray(lo)) SIM.setLoadout(room.G, 0, lo[0], lo[1]);
      const retryStarted = Date.now();
      function openPeer() {
        if (closed) return;
        if (restored && Date.now() - retryStarted >= 20000) {
          emitLocal({ t: 'error', code: 'rehost', msg: 'Lobby konnte nicht wiederhergestellt werden' });
          return;
        }
        const candidate = new window.Peer(PREFIX + code, { config: ICE });
        peer = candidate;
        candidate.on('open', () => {
          if (closed || peer !== candidate) return;
          if (stopTicks) stopTicks();
          clearInterval(graceId);
          SS.setItem(HOST_KEY(code), JSON.stringify({ code, hostTok, name: cleanName(name) }));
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
        candidate.on('connection', conn => {
          if (closed || peer !== candidate) { try { conn.close(); } catch {} return; }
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
                  const old = guestConn; guestConn = conn;
                  try { old.send(JSON.stringify({ t: 'kicked' })); old.close(); } catch {}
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
              SIM.setLoadout(room.G, 1, Array.isArray(m.lo) ? m.lo[0] : 0, Array.isArray(m.lo) ? m.lo[1] : 0);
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
        candidate.on('error', err => {
          if (closed || peer !== candidate) return;
          if (err && err.type === 'unavailable-id') {
            try { candidate.destroy(); } catch {}
            peer = null;
            if (restored) {
              if (Date.now() - retryStarted < 20000) setTimeout(openPeer, 2000);
              else emitLocal({ t: 'error', code: 'rehost', msg: 'Lobby konnte nicht wiederhergestellt werden' });
            } else startHost(name, null, lo);
            return;
          }
          emitLocal({ t: 'error', code: 'p2p', msg: 'Verbindung zum Vermittlungs-Server fehlgeschlagen. Bitte nochmal versuchen.' });
        });
      }
      openPeer();
    }

    function startRehost(m) {
      startHost(m.name, { code: m.room, hostTok: m.token }, m.lo);
    }

    function startGuest(roomCode, name, token, lo) {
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
          hostConn.send(JSON.stringify({ t: 'join', room: roomCode, name, token, lo }));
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
    let closed = false, stopTicks = null, room = null, bot = null, botLevel = 'weak';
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
          if (m.t === 'create') startBot(m.name, m.lo);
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
        players: room.players.map((p, i) => p ? { name: p.name, ready: p.ready, dc: !!p.dc, lo: room.G.lo[i] } : null)
      });
    }
    function startBot(name, lo) {
      if (typeof AI !== 'object' || typeof AI.create !== 'function') {
        emitLocal({ t: 'error', code: 'noai', msg: 'Bot konnte nicht geladen werden.' });
        return;
      }
      const selected = AI.LEVELS.indexOf(level) >= 0 ? level : 'weak';
      botLevel = selected;
      room = {
        id: 'BOT', G: SIM.newGame(), fr: 0, ev: [], lastPhase: 'lobby', paused: false, manualPaused: false, closed: false,
        players: [{ name: cleanName(name), ready: false }, { name: `Bot (${AI.LABELS[selected]})`, ready: true }]
      };
      if (Array.isArray(lo)) SIM.setLoadout(room.G, 0, lo[0], lo[1]);
      pickBotLoadout();
      emitLocal({ t: 'joined', room: room.id, you: 0, bot: true, level: selected });
      sendLobby();
      SIM.startMatch(room.G);
      room.lastPhase = room.G.phase;
      sendLobby();
      bot = AI.create(selected, (Math.random() * 4294967296) >>> 0);
      stopTicks = startLocalRoomLoop(room, broadcast, () => {
        room.players[0].ready = false;
        sendLobby();
      }, true, () => bot);
    }
    function pickBotLoadout() {
      SIM.setLoadout(room.G, 1, Math.floor(Math.random() * SIM.CH.length), Math.floor(Math.random() * SIM.WP.length));
    }
    function handleBotMsg(m) {
      if (!room || !m || typeof m !== 'object') return;
      switch (m.t) {
        case 'ready':
          if (room.G.phase === 'lobby' || room.G.phase === 'matchEnd') {
            pickBotLoadout();
            SIM.startMatch(room.G);
            room.manualPaused = false;
            bot = AI.create(botLevel, (Math.random() * 4294967296) >>> 0);
            room.players[0].ready = false;
            room.players[1].ready = true;
            room.lastPhase = room.G.phase;
            sendLobby();
          }
          break;
        case 'in':
          if (!room.manualPaused && typeof m.h === 'number' && Number.isFinite(m.h)) room.G.f[0].hold = (m.h | 0) & 31;
          break;
        case 'load':
          if (Array.isArray(m.lo) && (room.G.phase === 'lobby' || room.G.phase === 'matchEnd')) { SIM.setLoadout(room.G, 0, m.lo[0], m.lo[1]); sendLobby(); }
          break;
        case 'pause':
          if (typeof m.on === 'boolean') {
            room.manualPaused = m.on;
            if (m.on) { room.G.f[0].hold = 0; room.G.f[0].buf.length = 0; }
          }
          break;
        case 'pr': {
          if (room.manualPaused) return;
          if (typeof m.k !== 'string' || SIM.KEYS.indexOf(m.k) < 0 || m.k.length !== 1) return;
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
