(() => {
  'use strict';
  const S = window.SIM, ATK = S.ATK, C = S.C;
  const cv = document.getElementById('c'), ctx = cv.getContext('2d');
  const W = 1280, H = 720, GY = 640, TICKMS = 1000 / 60;
  let DELAY = 60, jit = 8, lastPong = 0, lastAnnRound = -1;
  const PCOL = ['#e0412f', '#3b8fe8'];
  const $ = id => document.getElementById(id);

  // ---------- state ----------
  let ws = null, you = -1, roomId = null, lobby = null, myName = '', botLevel = null, botMode = false;
  let snaps = [], baseT = null, ping = 0, connected = false, reconnectTries = 0, reconnectStartedAt = 0, reconnectRoom = null, reconnectTimer = 0, reconnectDeadlineTimer = 0;
  let livePhase = null;
  let held = 0, announce = null, shake = 0, particles = [], ghostHp = [1, 1];
  const disp = [null, null], labLift = [0, 0];
  const params = new URLSearchParams(location.search);
  let urlRoom = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  let inviteRoom = urlRoom;
  const useP2P = location.hostname.endsWith('.github.io') || location.protocol === 'file:' || params.get('p2p') === '1';
  const hostKey = r => 'sd_p2p_host_' + r;
  const p2pSuffix = params.get('p2p') === '1' ? '&p2p=1' : '';
  function savedHost(r) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(hostKey(r)) || 'null');
      return saved && saved.code === r && saved.hostTok && saved.name ? saved : null;
    } catch { return null; }
  }

  // ---------- UI ----------
  const nameEl = $('name');
  nameEl.value = localStorage.getItem('sd_name') || '';
  if (urlRoom) {
    $('btnJoin').classList.remove('hidden');
    $('btnJoin').textContent = savedHost(urlRoom) ? `Lobby ${urlRoom} wiederherstellen` : `Lobby ${urlRoom} beitreten`;
    $('btnCreate').classList.replace('primary', 'secondary');
  }
  function getName() { const n = nameEl.value.trim().slice(0, 16) || 'Kämpfer'; localStorage.setItem('sd_name', n); return n; }
  function resetZoom() {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
    window.scrollTo(0, 0);
    if (window.visualViewport && window.visualViewport.scale > 1.01) {
      const vp = document.querySelector('meta[name=viewport]');
      if (vp) {
        vp.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover');
        setTimeout(() => vp.setAttribute('content', 'width=device-width,initial-scale=1,viewport-fit=cover'), 300);
      }
    }
  }
  const botPick = $('botPick'), savedBotLevel = localStorage.getItem('sd_bot_level');
  const pauseMenu = $('pauseMenu');
  function setConnecting(on) {
    [$('btnCreate'), $('btnJoin'), $('btnBot'), ...document.querySelectorAll('#botPick [data-level]')].forEach(b => { b.disabled = on; });
  }
  $('btnCreate').onclick = () => {
    botLevel = null; botMode = false; inviteRoom = null; urlRoom = '';
    history.replaceState(null, '', `${location.pathname}${p2pSuffix ? '?p2p=1' : ''}`);
    $('btnJoin').classList.add('hidden'); $('btnCreate').classList.replace('secondary', 'primary');
    unlockAudio(); resetZoom(); myName = getName(); connect(() => send({ t: 'create', name: myName }));
  };
  function selectBotLevel(level) {
    unlockAudio(); resetZoom(); myName = getName(); botLevel = level;
    localStorage.setItem('sd_bot_level', level);
    document.querySelectorAll('#botPick [data-level]').forEach(b => b.classList.toggle('selected', b.dataset.level === level));
    connect(() => send({ t: 'create', name: myName }));
  }
  $('btnBot').onclick = () => botPick.classList.toggle('hidden');
  document.querySelectorAll('#botPick [data-level]').forEach(b => {
    b.classList.toggle('selected', b.dataset.level === savedBotLevel);
    b.onclick = () => selectBotLevel(b.dataset.level);
  });
  const tokKey = r => 'sd_tok_' + r;
  function joinMsg(r) { return { t: 'join', room: r, name: myName, token: sessionStorage.getItem(tokKey(r)) || undefined }; }
  $('btnJoin').onclick = () => {
    botLevel = null; botMode = false;
    unlockAudio(); resetZoom(); myName = getName();
    const host = useP2P ? savedHost(urlRoom) : null;
    connect(() => send(host ? { t: 'rehost', room: host.code, name: host.name, token: host.hostTok } : joinMsg(urlRoom)));
  };
  nameEl.addEventListener('keydown', e => { if (e.key === 'Enter') (urlRoom ? $('btnJoin') : $('btnCreate')).click(); });
  $('btnCopy').onclick = async () => {
    const v = $('link').value;
    try { await navigator.clipboard.writeText(v); } catch { $('link').select(); document.execCommand('copy'); $('link').blur(); }
    resetZoom();
    toast('Link kopiert! Schick ihn deinem Freund.');
  };
  if (navigator.share) {
    $('btnShare').classList.remove('hidden');
    $('btnShare').onclick = () => navigator.share({ title: 'Shadow Duel', text: 'Kämpf gegen mich in Shadow Duel!', url: $('link').value }).catch(() => {});
  }
  $('btnReady').onclick = () => { unlockAudio(); resetZoom(); send({ t: 'ready' }); };
  $('btnRematch').onclick = () => { unlockAudio(); resetZoom(); send({ t: 'ready' }); };
  function restoreBotControls() {
    $('btnRematch').textContent = 'Revanche';
    $('btnLeave2').textContent = 'Lobby verlassen';
    $('btnBotLevel').classList.add('hidden');
    $('btnPause').classList.add('hidden');
    pauseMenu.classList.add('hidden');
  }
  function leaveLobby() {
    const restoreInvite = botMode && inviteRoom;
    if (roomId) sessionStorage.removeItem(tokKey(roomId));
    if (ws) { const w = ws; w.onclose = null; send({ t: 'leave' }); connected = false; ws = null; w.close(); }
    roomId = null; you = -1; lobby = null; snaps = []; baseT = null; botLevel = null; botMode = false; livePhase = null;
    reconnectStartedAt = 0; reconnectRoom = null; clearTimeout(reconnectTimer); clearTimeout(reconnectDeadlineTimer); reconnectTimer = reconnectDeadlineTimer = 0; reconnectTries = 0;
    setConnecting(false);
    if (restoreInvite) {
      urlRoom = restoreInvite;
      history.replaceState(null, '', `${location.pathname}?room=${urlRoom}${p2pSuffix}`);
      $('btnJoin').classList.remove('hidden');
      $('btnJoin').textContent = `Lobby ${urlRoom} beitreten`;
      $('btnCreate').classList.replace('primary', 'secondary');
    } else {
      urlRoom = '';
      history.replaceState(null, '', location.pathname + (p2pSuffix ? '?p2p=1' : ''));
      $('btnJoin').classList.add('hidden');
      $('btnCreate').classList.replace('secondary', 'primary');
    }
    botPick.classList.add('hidden'); restoreBotControls();
    show('home');
  }
  $('btnLeave').onclick = leaveLobby; $('btnLeave2').onclick = leaveLobby;
  function changeBotDifficulty() {
    leaveLobby();
    botPick.classList.remove('hidden');
  }
  $('btnBotLevel').onclick = changeBotDifficulty;
  function pauseBot(on) {
    if (!botMode || livePhase !== 'fight') return;
    if (on) {
      held = 0; padPid = null; padSet(0);
      sendHeld();
      document.querySelectorAll('#touch .tb.on').forEach(b => b.classList.remove('on'));
      send({ t: 'pause', on: true });
      pauseMenu.classList.remove('hidden');
      $('touch').classList.add('hidden');
    } else {
      send({ t: 'pause', on: false });
      pauseMenu.classList.add('hidden');
      $('touch').classList.toggle('hidden', !(isTouch && document.body.classList.contains('ingame')));
    }
  }
  function toggleBotPause() { if (pauseMenu.classList.contains('hidden')) pauseBot(true); else pauseBot(false); }
  $('btnPause').onclick = toggleBotPause;
  $('btnPauseResume').onclick = () => pauseBot(false);
  $('btnPauseLevel').onclick = changeBotDifficulty;
  $('btnPauseHome').onclick = leaveLobby;
  if (innerHeight <= 500) document.querySelector('.keysHelp').removeAttribute('open');

  let toastT = 0;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }

  function show(id) {
    ['home', 'lobby', 'result'].forEach(p => $(p).classList.toggle('hidden', p !== id));
    if (id === 'result') announce = null;
    const inGame = id === null;
    document.body.classList.toggle('ingame', inGame);
    $('touch').classList.toggle('hidden', !(inGame && isTouch));
    $('rotate').classList.toggle('game', inGame);
    if (!inGame) {
      $('btnPause').classList.add('hidden');
      pauseMenu.classList.add('hidden');
    }
    if (inGame) resetZoom();
    else { held = 0; sendHeld(); }
  }
  function updateUI() {
    if (you < 0 || !lobby) return show('home');
    const ph = lobby.phase;
    const me = lobby.players[you], op = lobby.players[1 - you];
    if (ph === 'lobby') {
      show('lobby');
      $('roomCode').textContent = roomId;
      $('link').value = `${location.origin}${location.pathname}?room=${roomId}${p2pSuffix}`;
      for (let i = 0; i < 2; i++) {
        const p = lobby.players[i], el = $('slot' + i);
        el.classList.toggle('ready', !!(p && p.ready));
        el.classList.toggle('me', i === you);
        el.innerHTML = p ? `<div class="n"></div><div class="s">${p.ready ? '✔ Bereit' : 'Nicht bereit'}</div>` : `<div class="n" style="color:#7a6656">Wartet…</div><div class="s">Link teilen!</div>`;
        if (p) el.querySelector('.n').textContent = p.name;
      }
      const rb = $('btnReady');
      rb.classList.toggle('on', !!(me && me.ready));
      rb.textContent = me && me.ready ? 'Bereit ✔ (klicken zum Abbrechen)' : 'Bereit!';
      $('lobbyInfo').textContent = !op ? 'Warte auf deinen Gegner…' : (me && me.ready && !op.ready) ? `Warte bis ${op.name} bereit ist…` : (!me.ready && op.ready) ? `${op.name} ist bereit!` : '';
    } else if (ph === 'matchEnd') {
      $('btnPause').classList.add('hidden');
      pauseMenu.classList.add('hidden');
      const last = snaps.length ? snaps[snaps.length - 1].d : null;
      const w = typeof lobby.mw === 'number' ? lobby.mw : last ? last.mw : -1;
      $('resTitle').textContent = w === you ? 'SIEG!' : w >= 0 ? 'NIEDERLAGE' : 'UNENTSCHIEDEN';
      $('resTitle').style.color = w === you ? '#ffcf4a' : '#ff6b5b';
      const wins = lobby.wins || (last ? [last.f[0][11], last.f[1][11]] : [0, 0]);
      $('resSub').textContent = `${lobby.players[0] ? lobby.players[0].name : '?'} ${wins[0]} : ${wins[1]} ${lobby.players[1] ? lobby.players[1].name : '?'}`;
      $('btnRematch').classList.toggle('on', !!(me && me.ready));
      $('btnRematch').textContent = botMode ? 'Nochmal' : me && me.ready ? 'Revanche angefragt ✔' : 'Revanche';
      $('btnRematch').disabled = botMode ? false : !!lobby.paused;
      $('btnLeave2').textContent = botMode ? 'Hauptmenü' : 'Lobby verlassen';
      $('btnBotLevel').classList.toggle('hidden', !botMode);
      $('rematchInfo').textContent = botMode ? '' : lobby.paused && op ? `Warte auf ${op.name} (Verbindung unterbrochen)…` : op && op.ready ? `${op.name} will eine Revanche!` : me && me.ready ? 'Warte auf Gegner…' : '';
      setTimeout(() => { if (lobby && lobby.phase === 'matchEnd') show('result'); }, 900);
    } else show(null);
  }

  // ---------- network ----------
  function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
  function connect(onOpen) {
    setConnecting(true);
    if (ws && ws.readyState <= 1) { if (ws.readyState === 1) onOpen(); return; }
    ws = botLevel && window.createBotSocket ? window.createBotSocket(botLevel) : useP2P && window.createP2PSocket ? window.createP2PSocket() : new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onopen = () => { connected = true; lastPong = performance.now(); onOpen(); };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
    ws.onclose = e => {
      const wasIn = (connected || reconnectTries > 0) && roomId;
      connected = false; ws = null;
      if (botMode) {
        roomId = null; you = -1; lobby = null; snaps = []; reconnectTries = 0; botLevel = null; botMode = false;
        livePhase = null; setConnecting(false);
        clearTimeout(reconnectTimer); clearTimeout(reconnectDeadlineTimer); reconnectTimer = reconnectDeadlineTimer = 0; reconnectStartedAt = 0; reconnectRoom = null;
        history.replaceState(null, '', location.pathname + (p2pSuffix ? '?p2p=1' : ''));
        restoreBotControls(); show('home');
      } else if (e.code === 1013) {
        setConnecting(false);
        const rid = roomId;
        $('homeErr').textContent = e.reason === 'ip' ? 'Zu viele Verbindungen von deinem Netzwerk. Schließe andere Tabs und versuche es gleich nochmal.' : 'Server ist gerade voll. Bitte gleich nochmal versuchen.';
        roomId = null; you = -1; lobby = null; snaps = []; reconnectTries = 0; show('home');
        if (rid) { urlRoom = rid; $('btnJoin').classList.remove('hidden'); $('btnJoin').textContent = `Lobby ${rid} beitreten`; $('btnCreate').classList.replace('primary', 'secondary'); }
      } else if (e.code === 4001) {
        setConnecting(false);
        if (roomId) sessionStorage.removeItem(tokKey(roomId));
        roomId = null; you = -1; lobby = null; snaps = [];
        history.replaceState(null, '', location.pathname + (p2pSuffix ? '?p2p=1' : ''));
        show('home'); $('homeErr').textContent = 'Das Spiel läuft jetzt in einem anderen Tab.';
      } else if (wasIn && useP2P) {
        const rid = roomId; snaps = []; baseT = null;
        retryP2P(rid);
      } else if (wasIn && reconnectTries < 8) {
        setConnecting(true);
        reconnectTries++;
        toast('Verbindung verloren – verbinde neu…');
        const rid = roomId; snaps = []; baseT = null;
        setTimeout(() => connect(() => send(joinMsg(rid))), 500 * reconnectTries);
      } else if (!roomId) { setConnecting(false); botLevel = null; botMode = false; restoreBotControls(); $('homeErr').textContent = 'Server nicht erreichbar.'; }
      else { setConnecting(false); you = -1; lobby = null; updateUI(); $('homeErr').textContent = 'Verbindung verloren. Seite neu laden.'; }
    };
  }
  function retryP2P(rid) {
    setConnecting(true);
    if (!reconnectStartedAt) {
      reconnectStartedAt = performance.now(); reconnectRoom = rid;
      reconnectDeadlineTimer = setTimeout(finishP2PReconnect, 20000);
    }
    if (performance.now() - reconnectStartedAt >= 20000) {
      finishP2PReconnect();
      return;
    }
    reconnectTries++;
    toast('Verbindung verloren – verbinde neu…');
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (performance.now() - reconnectStartedAt >= 20000) { finishP2PReconnect(); return; }
      if (!ws && reconnectRoom) connect(() => send(joinMsg(reconnectRoom)));
    }, Math.min(2000, reconnectTries * 500));
  }
  function finishP2PReconnect() {
    const rid = reconnectRoom || roomId;
    clearTimeout(reconnectTimer); clearTimeout(reconnectDeadlineTimer); reconnectTimer = reconnectDeadlineTimer = 0; reconnectStartedAt = 0; reconnectRoom = null; reconnectTries = 0;
    if (ws) { const current = ws; ws = null; current.onclose = null; current.close(); }
    connected = false; roomId = null; you = -1; lobby = null; snaps = []; livePhase = null;
    setConnecting(false);
    if (rid) {
      urlRoom = rid;
      history.replaceState(null, '', `${location.pathname}?room=${urlRoom}${p2pSuffix}`);
      $('btnJoin').classList.remove('hidden');
      $('btnJoin').textContent = `Lobby ${urlRoom} beitreten`;
      $('btnCreate').classList.replace('primary', 'secondary');
    }
    show('home');
    $('homeErr').textContent = 'Der Host hat die Lobby verlassen.';
  }
  setInterval(() => {
    send({ t: 'ping', c: performance.now() });
    if (ws && ws.readyState === 1 && roomId && performance.now() - lastPong > 6500) { toast('Verbindung instabil…'); ws.close(); }
  }, 2000);
  setInterval(() => { if (inGame()) send({ t: 'in', h: held }); }, 250);

  function onMsg(m) {
    switch (m.t) {
      case 'joined':
        you = m.you; roomId = m.room; reconnectTries = 0; botMode = !!m.bot; livePhase = null; $('homeErr').textContent = '';
        clearTimeout(reconnectTimer); clearTimeout(reconnectDeadlineTimer); reconnectTimer = reconnectDeadlineTimer = 0; reconnectStartedAt = 0; reconnectRoom = null;
        setConnecting(false);
        if (m.token) sessionStorage.setItem(tokKey(m.room), m.token);
        if (m.bot) {
          botLevel = m.level || botLevel;
          sessionStorage.removeItem(tokKey(m.room));
        } else {
          botLevel = null; inviteRoom = null; urlRoom = roomId;
          history.replaceState(null, '', `${location.pathname}?room=${roomId}${p2pSuffix}`);
        }
        break;
      case 'lobby':
        if (lobby && lobby.paused && !m.paused) { baseT = null; jit = 8; DELAY = 60; snaps = []; }
        lobby = m; updateUI(); break;
      case 's': {
        livePhase = m.p;
        $('btnPause').classList.toggle('hidden', !(botMode && m.p === 'fight'));
        if (m.p !== 'fight') pauseMenu.classList.add('hidden');
        const t = performance.now();
        const est = t - m.n * TICKMS;
        if (!snaps.length) ghostHp = m.f.map(x => Math.max(0, Math.min(1, x[5] / C.HP)));
        if (baseT === null || est - baseT > 350) { baseT = est; jit = 8; }
        else { jit = jit * 0.97 + Math.min(200, Math.max(0, est - baseT)) * 0.03; baseT = Math.min(est, baseT + 0.4); }
        DELAY = Math.max(34, Math.min(130, 18 + jit * 2.5));
        snaps.push({ n: m.n, d: m, fired: false });
        if (snaps.length > 90) snaps.shift();
        break;
      }
      case 'error':
        if (useP2P && reconnectStartedAt && ['noroom', 'p2p', 'nop2p'].includes(m.code)) {
          const current = ws;
          ws = null; connected = false;
          if (current) { current.onclose = null; current.close(); }
          retryP2P(reconnectRoom || roomId);
          break;
        }
        botLevel = null; botMode = false; livePhase = null;
        setConnecting(false);
        restoreBotControls();
        $('homeErr').textContent = m.msg; you = -1; lobby = null; snaps = [];
        if (ws) { connected = false; const w = ws; ws = null; w.onclose = null; w.close(); }
        if (m.code === 'noroom' || m.code === 'full') { urlRoom = ''; history.replaceState(null, '', `${location.pathname}${p2pSuffix ? '?p2p=1' : ''}`); $('btnJoin').classList.add('hidden'); $('btnCreate').classList.replace('secondary', 'primary'); roomId = null; }
        show('home');
        break;
      case 'info': toast(m.msg); break;
      case 'pong': lastPong = performance.now(); ping = Math.round(lastPong - m.c); break;
    }
  }

  // ---------- input ----------
  const isTouch = ('ontouchstart' in window) || matchMedia('(pointer:coarse)').matches;
  const HOLD = { KeyA: 1, ArrowLeft: 1, KeyD: 2, ArrowRight: 2, KeyW: 4, ArrowUp: 4, Space: 4, KeyS: 8, ArrowDown: 8 };
  const PRESS = { KeyJ: 'p', KeyK: 'k', KeyL: 'w', KeyI: 's', KeyU: 's' };
  let sentHeld = -1;
  function sendHeld() { if (held !== sentHeld) { sentHeld = held; send({ t: 'in', h: held }); } }
  function inGame() { return lobby && lobby.phase !== 'lobby' && lobby.phase !== 'matchEnd'; }
  function pauseUiTarget(e) { return !!(e.target.closest && e.target.closest('#btnPause, #pauseMenu')); }
  function touchInputPaused() { return botMode && !pauseMenu.classList.contains('hidden'); }
  addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (botMode && (e.code === 'Escape' || e.code === 'KeyP')) {
      if (!e.repeat) toggleBotPause();
      e.preventDefault();
      return;
    }
    if (botMode && !pauseMenu.classList.contains('hidden')) return;
    if (!inGame()) return;
    if (HOLD[e.code]) { held |= HOLD[e.code]; sendHeld(); e.preventDefault(); }
    else if (PRESS[e.code]) { if (!e.repeat) send({ t: 'pr', k: PRESS[e.code] }); e.preventDefault(); }
  });
  addEventListener('keyup', e => { if (HOLD[e.code]) { held &= ~HOLD[e.code]; sendHeld(); } });
  addEventListener('blur', () => { held = 0; sendHeld(); });
  const zoomed = () => !!(window.visualViewport && window.visualViewport.scale > 1.05);
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => { if (inGame() && !zoomed()) e.preventDefault(); }, { passive: false }));
  $('touch').addEventListener('touchstart', e => { if (inGame() && !pauseUiTarget(e) && !touchInputPaused()) e.preventDefault(); }, { passive: false });
  $('touch').addEventListener('touchmove', e => { if (inGame() && !pauseUiTarget(e) && !touchInputPaused()) e.preventDefault(); }, { passive: false });
  $('touch').addEventListener('dblclick', e => e.preventDefault());
  $('stage').addEventListener('touchstart', e => { if (inGame() && !pauseUiTarget(e) && !(zoomed() && e.touches.length > 1)) e.preventDefault(); }, { passive: false });
  $('stage').addEventListener('touchmove', e => { if (inGame() && !pauseUiTarget(e) && !(zoomed() && e.touches.length > 1)) e.preventDefault(); }, { passive: false });
  $('stage').addEventListener('dblclick', e => e.preventDefault());
  addEventListener('orientationchange', () => setTimeout(resetZoom, 100));
  if (matchMedia) try { matchMedia('(orientation: landscape)').addEventListener('change', () => setTimeout(resetZoom, 100)); } catch { }
  nameEl.addEventListener('blur', () => setTimeout(resetZoom, 50));
  $('link').addEventListener('blur', () => setTimeout(resetZoom, 50));
  if (isTouch) document.body.classList.add('touch');
  const pad = document.querySelector('#touch .pad');
  let padBits = 0, padPid = null;
  function padSet(bits) {
    padBits = bits; held = (held & ~15) | bits; sendHeld();
    pad.querySelectorAll('.tb').forEach(b => b.classList.toggle('on', !!(bits & Number(b.dataset.h))));
  }
  function padPos(e) {
    const r = pad.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dx = e.clientX - cx, dy = e.clientY - cy, dz = r.height * 0.16;
    padSet((dx < -dz ? 1 : 0) | (dx > dz ? 2 : 0) | (dy < -dz ? 4 : 0) | (dy > dz ? 8 : 0));
  }
  pad.addEventListener('pointerdown', e => { if (touchInputPaused()) return; e.preventDefault(); unlockAudio(); padPid = e.pointerId; try { pad.setPointerCapture(e.pointerId); } catch { } padPos(e); });
  pad.addEventListener('pointermove', e => { if (!touchInputPaused() && e.pointerId === padPid) padPos(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => pad.addEventListener(ev, e => { if (e.pointerId === padPid) { padPid = null; padSet(0); } }));
  pad.addEventListener('contextmenu', e => e.preventDefault());
  document.querySelectorAll('#touch .acts .tb').forEach(b => {
    const h = Number(b.dataset.h || 0), k = b.dataset.k;
    const down = e => { if (touchInputPaused()) return; e.preventDefault(); unlockAudio(); b.classList.add('on'); if (h) { held |= h; sendHeld(); } else send({ t: 'pr', k }); };
    const up = e => { e.preventDefault(); b.classList.remove('on'); if (h) { held &= ~h; sendHeld(); } };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    b.addEventListener('contextmenu', e => e.preventDefault());
  });

  // ---------- audio ----------
  let AC = null;
  function unlockAudio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { } } if (AC && AC.state === 'suspended') AC.resume(); }
  function noise(dur, freq, type, vol) {
    const n = AC.sampleRate * dur, b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = AC.createBufferSource(); s.buffer = b;
    const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = AC.createGain(); g.gain.value = vol;
    s.connect(f).connect(g).connect(AC.destination); s.start();
  }
  function tone(f0, f1, dur, vol, type) {
    const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
    o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(AC.destination); o.start(); o.stop(t + dur);
  }
  function sfx(k, big) {
    if (!AC || AC.state !== 'running') return;
    try {
      if (k === 'hit') { noise(big ? 0.22 : 0.14, 1400, 'lowpass', 0.9); tone(140, 50, 0.18, 0.7); }
      else if (k === 'blk') { noise(0.06, 2500, 'highpass', 0.5); tone(900, 600, 0.12, 0.15, 'triangle'); }
      else if (k === 'sw') noise(big ? 0.22 : 0.12, big ? 900 : 1600, 'bandpass', big ? 0.5 : 0.3);
      else if (k === 'orb') { tone(200, 600, 0.4, 0.25, 'sawtooth'); tone(100, 300, 0.4, 0.2); }
      else if (k === 'ko') { tone(120, 30, 1.2, 0.9); noise(0.5, 500, 'lowpass', 0.8); }
      else if (k === 'gong') { tone(196, 190, 1.8, 0.35); tone(392, 385, 1.4, 0.15); tone(587, 580, 1.0, 0.08); }
      else if (k === 'clash') { noise(0.3, 800, 'bandpass', 0.7); tone(300, 80, 0.3, 0.4); }
    } catch { }
  }

  // ---------- background ----------
  const bg = document.createElement('canvas'); bg.width = W; bg.height = H;
  (function drawBg() {
    const b = bg.getContext('2d');
    const g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2a0d0a'); g.addColorStop(0.35, '#8a2f14'); g.addColorStop(0.62, '#e2793a'); g.addColorStop(0.8, '#f2b26a'); g.addColorStop(1, '#3a1a10');
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    const sg = b.createRadialGradient(820, 300, 10, 820, 300, 260);
    sg.addColorStop(0, 'rgba(255,240,200,1)'); sg.addColorStop(0.25, 'rgba(255,215,150,.9)'); sg.addColorStop(1, 'rgba(255,160,80,0)');
    b.fillStyle = sg; b.fillRect(0, 0, W, H);
    b.fillStyle = '#fff3d6'; b.beginPath(); b.arc(820, 300, 70, 0, 7); b.fill();
    const ridge = (col, base, amp, seed, step) => {
      b.fillStyle = col; b.beginPath(); b.moveTo(0, H);
      for (let x = 0; x <= W; x += step) b.lineTo(x, base - Math.abs(Math.sin(x * 0.004 + seed)) * amp - Math.sin(x * 0.013 + seed * 2) * amp * 0.25 - Math.sin(x * 0.05 + seed) * 8);
      b.lineTo(W, H); b.fill();
    };
    ridge('rgba(120,45,25,.55)', 470, 170, 1.3, 8);
    ridge('rgba(80,28,16,.75)', 520, 120, 4.1, 6);
    // pagoda
    b.fillStyle = 'rgba(40,14,8,.9)';
    const px = 230, py = 560;
    b.fillRect(px - 6, py - 200, 12, 200);
    for (let i = 0; i < 5; i++) {
      const y = py - 30 - i * 38, w = 110 - i * 16;
      b.beginPath(); b.moveTo(px - w, y); b.quadraticCurveTo(px - w * 0.5, y - 6, px - w * 0.35, y - 22); b.lineTo(px + w * 0.35, y - 22); b.quadraticCurveTo(px + w * 0.5, y - 6, px + w, y); b.closePath(); b.fill();
      b.fillRect(px - w * 0.3, y - 22, w * 0.6, 26);
    }
    ridge('rgba(45,16,9,.95)', 585, 50, 7.7, 5);
    // trees
    const tree = (x, s) => {
      b.strokeStyle = '#140604'; b.lineCap = 'round';
      b.lineWidth = 10 * s; b.beginPath(); b.moveTo(x, 640); b.quadraticCurveTo(x + 30 * s, 520, x - 10 * s, 420 * (1 / s) * s + (1 - s) * 400); b.stroke();
      b.fillStyle = '#140604';
      for (let i = 0; i < 9; i++) { b.beginPath(); b.ellipse(x - 10 * s + Math.cos(i * 1.7) * 70 * s, 430 + (1 - s) * 120 + Math.sin(i * 2.3) * 30 * s, 60 * s, 18 * s, Math.sin(i) * 0.3, 0, 7); b.fill(); }
    };
    tree(1160, 1); tree(60, 0.8);
    // ground
    const gg = b.createLinearGradient(0, GY - 40, 0, H);
    gg.addColorStop(0, '#2a0f08'); gg.addColorStop(0.3, '#160805'); gg.addColorStop(1, '#070302');
    b.fillStyle = gg; b.fillRect(0, GY - 40, W, H - GY + 40);
    b.fillStyle = 'rgba(255,170,90,.12)'; b.fillRect(0, GY - 40, W, 2);
    for (let i = 0; i < 70; i++) { b.fillStyle = 'rgba(0,0,0,.35)'; b.beginPath(); b.moveTo(i * 19 + (i % 3) * 5, GY + 2); b.lineTo(i * 19 + 3, GY - 12 - (i * 7 % 13)); b.lineTo(i * 19 + 6, GY + 2); b.fill(); }
  })();
  const leaves = Array.from({ length: 26 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 0.4 + Math.random() * 0.8, p: Math.random() * 6, s: 2 + Math.random() * 3 }));

  // ---------- poses ----------
  const P = (o) => Object.assign({ lean: 6, head: 0, fA: 35, fE: 95, bA: 15, bE: 110, fL: 24, fK: -28, bL: -20, bK: -18, sw: 150 }, o);
  const PO = {
    idle: P({}),
    crouch: P({ lean: 22, head: -12, fA: 45, fE: 90, bA: 25, bE: 110, fL: 85, fK: -120, bL: 15, bK: -125, sw: 130 }),
    block: P({ lean: -6, head: -6, fA: 72, fE: 118, bA: 55, bE: 125, fL: 18, fK: -25, bL: -24, bK: -14, sw: 178 }),
    jump: P({ lean: 10, fA: 60, fE: 70, bA: -20, bE: 60, fL: 70, fK: -110, bL: 25, bK: -100, sw: 140 }),
    land: P({ lean: 16, fL: 55, fK: -80, bL: 0, bK: -85, sw: 135 }),
    punch_w: P({ lean: 0, fA: 20, fE: 120, bA: 40, bE: 90 }),
    punch_s: P({ lean: 18, head: 5, fA: 88, fE: 4, bA: -25, bE: 80, fL: 32, fK: -18, bL: -30, bK: -5, sw: 100 }),
    kick_w: P({ lean: -5, fA: 50, fE: 90, bA: -10, bE: 80, fL: 78, fK: -120, bL: -15, bK: -10, sw: 140 }),
    kick_s: P({ lean: -22, head: -6, fA: 40, fE: 70, bA: -40, bE: 60, fL: 98, fK: -4, bL: -12, bK: -6, sw: 130 }),
    sweep_s: P({ lean: 35, head: -10, fA: 60, fE: 60, bA: 10, bE: 90, fL: 88, fK: -2, bL: 30, bK: -140, sw: 110 }),
    slash_w: P({ lean: -10, head: -5, fA: 172, fE: 30, bA: 60, bE: 100, sw: 235 }),
    slash_s: P({ lean: 25, head: 5, fA: 78, fE: 4, bA: -20, bE: 80, fL: 42, fK: -35, bL: -36, bK: -5, sw: 82 }),
    akick_s: P({ lean: -10, fA: 70, fE: 60, bA: -30, bE: 60, fL: 86, fK: -8, bL: 10, bK: -110, sw: 140 }),
    aslash_w: P({ lean: 0, fA: 170, fE: 20, bA: -20, bE: 60, fL: 70, fK: -110, bL: 25, bK: -100, sw: 225 }),
    aslash_s: P({ lean: 22, fA: 82, fE: 0, bA: -30, bE: 60, fL: 60, fK: -100, bL: 15, bK: -90, sw: 60 }),
    special_w: P({ lean: -10, fA: 30, fE: 130, bA: 30, bE: 130, sw: 160 }),
    special_s: P({ lean: 15, fA: 90, fE: 0, bA: 86, bE: 4, fL: 36, fK: -25, bL: -36, bK: -5, sw: 105 }),
    hit: P({ lean: -28, head: -25, fA: 20, fE: 40, bA: -40, bE: 30, fL: 14, fK: -25, bL: -26, bK: -10, sw: 120 }),
    down: P({ lean: -88, head: -5, fA: 150, fE: 10, bA: 100, bE: 20, fL: 88, fK: -5, bL: 80, bK: -25, sw: 90 }),
    win: P({ lean: 0, head: 12, fA: 168, fE: 10, bA: 12, bE: 30, fL: 15, fK: -10, bL: -15, bK: -10, sw: 182 })
  };
  const KEYS = Object.keys(PO.idle);
  const lerpP = (a, b, u) => { const o = {}; for (const k of KEYS) o[k] = a[k] + (b[k] - a[k]) * u; return o; };
  const ease = u => u * u * (3 - 2 * u);

  function atkPose(a, st) {
    const A = ATK[a];
    const base = a === 'sweep' ? PO.crouch : A.air ? PO.jump : PO.idle;
    const Wp = PO[a + '_w'] || (a === 'sweep' ? PO.crouch : base), Sp = PO[a + '_s'];
    if (st < A.su) { const u = st / A.su; return u < 0.6 ? lerpP(base, Wp, ease(u / 0.6)) : lerpP(Wp, Sp, ease((u - 0.6) / 0.4)); }
    if (st < A.su + A.ac || A.rc === 0) return Sp;
    return lerpP(Sp, base, ease(Math.min(1, (st - A.su - A.ac) / A.rc)));
  }
  function targetPose(F, O, ph) {
    const t = performance.now() / 1000;
    let p;
    switch (F.s) {
      case 'attack': return atkPose(F.atk, F.st);
      case 'crouch': p = F.back && O && O.s === 'attack' ? lerpP(PO.crouch, PO.block, 0.5) : PO.crouch; p = Object.assign({}, p, { fL: 85, fK: -120, bL: 15, bK: -125 }); break;
      case 'walk': {
        const blocking = F.dir < 0 && O && (O.s === 'attack') && Math.abs(O.x - F.x) < 260;
        p = Object.assign({}, blocking ? PO.block : PO.idle);
        const ph2 = F.st * 0.2 * (F.dir || 1), s = Math.sin(ph2);
        p.fL = 22 + 22 * s; p.bL = -20 - 22 * s;
        p.fK = -24 - 30 * Math.max(0, -Math.cos(ph2)); p.bK = -16 - 30 * Math.max(0, Math.cos(ph2));
        p.lean += 3;
        break;
      }
      case 'jump': p = PO.jump; break;
      case 'land': p = PO.land; break;
      case 'bstun': p = F.cr ? Object.assign({}, PO.block, { lean: 18, fL: 85, fK: -120, bL: 15, bK: -125 }) : PO.block; break;
      case 'hit': p = PO.hit; break;
      case 'down': case 'ko': p = PO.down; break;
      case 'win': p = Object.assign({}, PO.win, { fA: 168 + Math.sin(t * 6) * 6 }); break;
      default: {
        const blocking = F.back && O && O.s === 'attack' && Math.abs(O.x - F.x) < 260;
        p = Object.assign({}, blocking ? PO.block : PO.idle);
        const b = Math.sin(t * 2.6 + F.i);
        p.lean += b * 2; p.fA += b * 3; p.bA += b * 2; p.fK -= b * 3; p.bK -= b * 3;
      }
    }
    return p;
  }

  // ---------- fighter drawing ----------
  const BL = { th: 46, sh: 46, to: 64, ua: 36, fa: 34, hr: 16, nk: 7 };
  const D2R = Math.PI / 180;
  function drawFighter(F, pose, idx, isMe, name, t) {
    const f = F.f;
    const dv = (a, len) => [Math.sin(a * D2R) * f * len, Math.cos(a * D2R) * len];
    const legH = (a, k) => BL.th * Math.cos(a * D2R) + BL.sh * Math.cos((a + k) * D2R);
    const hipH = Math.max(12, legH(pose.fL, pose.fK), legH(pose.bL, pose.bK));
    const hx = F.x, hy = GY - F.y - hipH;
    const add = (p, v) => [p[0] + v[0], p[1] + v[1]];
    const hip = [hx, hy];
    const kneeF = add(hip, dv(pose.fL, BL.th)), footF = add(kneeF, dv(pose.fL + pose.fK, BL.sh));
    const kneeB = add(hip, dv(pose.bL, BL.th)), footB = add(kneeB, dv(pose.bL + pose.bK, BL.sh));
    const sh = add(hip, [Math.sin(pose.lean * D2R) * f * BL.to, -Math.cos(pose.lean * D2R) * BL.to]);
    const ha = (pose.lean + pose.head) * D2R;
    const head = add(sh, [Math.sin(ha) * f * (BL.nk + BL.hr), -Math.cos(ha) * (BL.nk + BL.hr)]);
    const elF = add(sh, dv(pose.fA, BL.ua)), haF = add(elF, dv(pose.fA + pose.fE, BL.fa));
    const elB = add(sh, dv(pose.bA, BL.ua)), haB = add(elB, dv(pose.bA + pose.bE, BL.fa));

    // ground shadow
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath(); ctx.ellipse(F.x, GY + 2, Math.max(20, 46 - F.y * 0.12), 7, 0, 0, 7); ctx.fill();

    ctx.save();
    if (F.inv && Math.floor(t / 70) % 2) ctx.globalAlpha = 0.45;
    const full = F.en >= 100;
    if (F.s === 'hit' && F.st < 8) { ctx.shadowColor = '#fff'; ctx.shadowBlur = 22; }
    else if (full) { ctx.shadowColor = '#b05cff'; ctx.shadowBlur = 16 + Math.sin(t / 120) * 8; }
    const col = '#060507';
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const seg = (a, b, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
    const limb = (a, b, c, w1, w2) => { seg(a, b, w1); seg(b, c, w2); };

    // ribbon (headband)
    ctx.save(); ctx.shadowBlur = 0;
    ctx.strokeStyle = PCOL[idx]; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(head[0] - f * 6, head[1] - 5);
    for (let k = 1; k <= 5; k++) ctx.lineTo(head[0] - f * (6 + k * 9), head[1] - 5 + k * 2.5 + Math.sin(t / 110 + k * 0.9) * (2 + k));
    ctx.stroke(); ctx.restore();

    const glow = ctx.shadowBlur > 0;
    const body = () => {
    limb(sh, elB, haB, 12, 10);
    limb(hip, kneeB, footB, 17, 13);
    seg(footB, add(footB, dv(pose.bL + pose.bK + 90, 14)), 8);
    // torso
    ctx.lineWidth = 24; ctx.beginPath(); ctx.moveTo(hip[0], hip[1]);
    const mid = [(hip[0] + sh[0]) / 2 + f * 3, (hip[1] + sh[1]) / 2];
    ctx.quadraticCurveTo(mid[0], mid[1], sh[0], sh[1]); ctx.stroke();
    ctx.beginPath(); ctx.arc(sh[0] - f * 1, sh[1] + 6, 15, 0, 7); ctx.fill();
    seg(sh, head, 10);
    ctx.beginPath(); ctx.arc(head[0], head[1], BL.hr, 0, 7); ctx.fill();
    // headband
    ctx.save(); ctx.shadowBlur = 0; ctx.strokeStyle = PCOL[idx]; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(head[0], head[1], BL.hr - 1, ha - Math.PI * 0.9, ha - Math.PI * 0.1); ctx.stroke(); ctx.restore();
    limb(hip, kneeF, footF, 17, 13);
    seg(footF, add(footF, dv(pose.fL + pose.fK + 90, 14)), 8);
    // sword
    const tip = add(haF, dv(pose.sw, 96)), butt = add(haF, dv(pose.sw, -16));
    ctx.save(); ctx.shadowBlur = 0;
    ctx.strokeStyle = '#1a1a20'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(butt[0], butt[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
    ctx.strokeStyle = 'rgba(210,210,230,.35)'; ctx.lineWidth = 1.5;
    const g0 = add(haF, dv(pose.sw, 12)); ctx.beginPath(); ctx.moveTo(g0[0], g0[1]); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
    const gd = dv(pose.sw + 90, 9); ctx.strokeStyle = col; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(g0[0] - gd[0], g0[1] - gd[1]); ctx.lineTo(g0[0] + gd[0], g0[1] + gd[1]); ctx.stroke();
    if (F.s === 'attack' && (F.atk === 'slash' || F.atk === 'aslash')) {
      const A = ATK[F.atk];
      if (F.st >= A.su - 2 && F.st < A.su + A.ac + 3) {
        ctx.strokeStyle = 'rgba(255,230,200,.5)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(sh[0], sh[1], 120, f > 0 ? -1.2 : Math.PI - 0.6, f > 0 ? 0.6 : Math.PI + 1.2); ctx.stroke();
      }
    }
    ctx.restore();
    limb(sh, elF, haF, 12, 10);
    ctx.beginPath(); ctx.arc(haF[0], haF[1], 6, 0, 7); ctx.fill();
    };
    body();
    if (glow) { ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; body(); }
    // eyes
    ctx.save(); ctx.shadowColor = '#fff'; ctx.shadowBlur = 8; ctx.fillStyle = '#fff';
    const ex = head[0] + Math.cos(ha) * f * 8 + Math.sin(ha) * f * 2, ey = head[1] + Math.sin(ha) * 8 * 0 - 1;
    if (F.s !== 'ko') { ctx.beginPath(); ctx.ellipse(ex, ey, 3.2, 1.6, 0, 0, 7); ctx.fill(); }
    ctx.restore();
    ctx.restore();

    // name tag
    ctx.save();
    ctx.font = 'bold 15px "Trebuchet MS",sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    const ty = Math.min(head[1], hy - 40) - 34 - labLift[idx];
    const label = (name || ('Spieler ' + (idx + 1))) + (isMe ? ' (Du)' : '');
    const tw = ctx.measureText(label).width + 14;
    ctx.fillRect(F.x - tw / 2, ty - 15, tw, 21);
    ctx.fillStyle = PCOL[idx]; ctx.fillText(label, F.x, ty);
    if (isMe) { ctx.beginPath(); ctx.moveTo(F.x - 6, ty + 9); ctx.lineTo(F.x + 6, ty + 9); ctx.lineTo(F.x, ty + 16); ctx.fill(); }
    ctx.restore();
  }

  // ---------- interpolation ----------
  function sample(now) {
    if (!snaps.length || baseT === null) return null;
    const rf = (now - DELAY - baseT) / TICKMS;
    let a = null, b = null;
    for (let i = 0; i < snaps.length; i++) {
      if (snaps[i].n <= rf) a = snaps[i]; else { b = snaps[i]; break; }
    }
    for (const s of snaps) if (!s.fired && s.n <= rf) { s.fired = true; if (s.d.e && s.n >= rf - 30) s.d.e.forEach(fireEvent); }
    if (!a) a = snaps[0];
    if (!b) return unpack(a.d, null, 0);
    const u = Math.max(0, Math.min(1, (rf - a.n) / (b.n - a.n)));
    return unpack(a.d, b.d, u);
  }
  function unpack(d, d2, u) {
    const fs = d.f.map((a, i) => {
      const F = { i, x: a[0], y: a[1], f: a[2], s: a[3], st: a[4], hp: a[5], en: a[6], atk: a[7], cr: !!a[8], dir: a[9], back: !!a[10], wins: a[11], inv: a[12], combo: a[13] };
      if (d2) {
        const b = d2.f[i];
        if (Math.abs(b[0] - a[0]) < 80) { F.x += (b[0] - a[0]) * u; F.y += (b[1] - a[1]) * u; }
        if (b[3] === a[3] && b[7] === a[7] && b[4] >= a[4]) F.st = a[4] + (b[4] - a[4]) * u;
      }
      return F;
    });
    const js = d.j.map((p, k) => { const q = d2 && d2.j[k]; return { x: q && q[2] === p[2] ? p[0] + (q[0] - p[0]) * u : p[0], d: p[1], o: p[2] }; });
    return { p: d.p, pt: d.pt, r: d.r, tm: d.tm, rw: d.rw, mw: d.mw, f: fs, j: js };
  }

  function fireEvent(e) {
    const name = i => (lobby && lobby.players[i] && lobby.players[i].name) || ('Spieler ' + (i + 1));
    switch (e.e) {
      case 'hit': {
        sfx('hit', e.d >= 12); shake = Math.min(14, 4 + e.d * 0.6);
        for (let k = 0; k < 14 + e.d; k++) particles.push({ x: e.x, y: GY - e.y, vx: (Math.random() - 0.5) * 10, vy: (Math.random() - 0.7) * 9, l: 1, c: Math.random() < 0.5 ? '#fff4d0' : '#ff9a3c', s: 2 + Math.random() * 3 });
        particles.push({ ring: true, x: e.x, y: GY - e.y, r: 6, l: 1 });
        if (e.c >= 1) particles.push({ text: `${e.c + 1} HIEBE!`, x: e.x, y: GY - e.y - 60, l: 1.4 });
        break;
      }
      case 'blk':
        sfx('blk'); shake = 3;
        for (let k = 0; k < 8; k++) particles.push({ x: e.x, y: GY - e.y, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, l: 0.7, c: '#9fd8ff', s: 2 });
        break;
      case 'sw': sfx('sw', e.a === 'slash' || e.a === 'aslash'); break;
      case 'orb': sfx('orb'); break;
      case 'clash': sfx('clash'); shake = 8; for (let k = 0; k < 30; k++) particles.push({ x: e.x, y: GY - e.y, vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 14, l: 1, c: '#c58bff', s: 3 }); break;
      case 'round': lastAnnRound = e.r; announce = { txt: `RUNDE ${e.r}`, t: performance.now(), dur: 2300 }; sfx('gong'); break;
      case 'fight': announce = { txt: 'KÄMPFT!', t: performance.now(), dur: 900, col: '#ff7a2f' }; sfx('gong'); break;
      case 'ko': sfx('ko'); shake = 18; announce = { txt: e.why === 'time' ? 'ZEIT!' : 'K.O.!', sub: e.w >= 0 ? `${name(e.w)} gewinnt die Runde` : 'Unentschieden', t: performance.now(), dur: 2600, col: '#ff3b2f' }; break;
      case 'match': announce = { txt: e.w < 0 ? 'UNENTSCHIEDEN' : e.w === you ? 'SIEG!' : 'NIEDERLAGE', sub: e.w < 0 ? `Kein Sieger nach ${C.MAX_ROUNDS} Runden` : `${name(e.w)} gewinnt das Match`, t: performance.now(), dur: 3000, col: e.w === you ? '#ffcf4a' : '#ff6b5b' }; break;
    }
  }

  // ---------- HUD ----------
  function bar(x, y, w, h, frac, ghost, flip, cols) {
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    ctx.fillStyle = '#3a0c08'; ctx.fillRect(x, y, w, h);
    const gw = w * Math.min(1, Math.max(0, ghost)), fw = w * Math.min(1, Math.max(0, frac));
    ctx.fillStyle = '#ffe2b0'; ctx.fillRect(flip ? x + w - gw : x, y, gw, h);
    const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
    ctx.fillStyle = g; ctx.fillRect(flip ? x + w - fw : x, y, fw, h);
  }
  function hud(s, t) {
    const names = [0, 1].map(i => (lobby && lobby.players[i] && lobby.players[i].name) || (i === 0 ? 'Spieler 1' : 'Spieler 2'));
    for (let i = 0; i < 2; i++) {
      const F = s.f[i], flip = i === 1, x = flip ? 740 : 40;
      const fr = F.hp / C.HP;
      ghostHp[i] = Math.max(fr, ghostHp[i] - 0.004); if (ghostHp[i] < fr) ghostHp[i] = fr;
      const hc = fr > 0.5 ? ['#ffe14d', '#e8a41a'] : fr > 0.25 ? ['#ffb03b', '#e06a12'] : ['#ff5a3c', '#b8200f'];
      bar(x, 26, 500, 24, fr, ghostHp[i], flip, hc);
      const ef = F.en / 100;
      if (i === you) a4.classList.toggle('ready', ef >= 1);
      bar(flip ? 740 + 500 - 300 : 40, 58, 300, 9, ef, ef, flip, ef >= 1 ? ['#e3b5ff', '#9b3dff'] : ['#a26bd1', '#5e2a8f']);
      ctx.font = 'bold 18px "Trebuchet MS",sans-serif'; ctx.textAlign = flip ? 'right' : 'left';
      ctx.fillStyle = PCOL[i]; ctx.fillText(names[i] + (i === you ? ' (Du)' : ''), flip ? 1240 : 40, 92);
      if (ef >= 1) { ctx.font = 'bold 13px sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; const tx = flip ? 1240 - 300 - 16 - C.WINS * 22 - 10 : 40 + 300 + 16 + C.WINS * 22 + 10, txt = isTouch ? 'SCHATTEN BEREIT' : 'SCHATTEN BEREIT [I]'; ctx.textAlign = flip ? 'right' : 'left'; ctx.strokeText(txt, tx, 68); ctx.fillStyle = `rgba(220,170,255,${0.72 + Math.sin(t / 150) * 0.28})`; ctx.fillText(txt, tx, 68); }
      for (let k = 0; k < C.WINS; k++) {
        const cx = flip ? 740 + 500 - 300 - 16 - k * 22 : 40 + 300 + 16 + k * 22;
        ctx.beginPath(); ctx.arc(cx, 63, 7, 0, 7); ctx.fillStyle = k < F.wins ? '#ffcf4a' : 'rgba(0,0,0,.6)'; ctx.fill();
        ctx.strokeStyle = '#ffcf4a'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.beginPath(); ctx.arc(640, 40, 30, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ff9a4f'; ctx.lineWidth = 2; ctx.stroke();
    const secs = Math.ceil(s.tm / 60);
    ctx.fillStyle = secs <= 10 && s.p === 'fight' ? '#ff5a3c' : '#fff'; ctx.font = 'bold 28px "Trebuchet MS",sans-serif'; ctx.fillText(String(secs), 640, 50);
    ctx.font = '12px sans-serif'; ctx.fillStyle = '#e8c9a8'; ctx.fillText(`RUNDE ${s.r}`, 640, 86);
  }

  function drawAnnounce(now) {
    if (!announce) return;
    const e = now - announce.t;
    if (e > announce.dur) { announce = null; return; }
    const u = e / announce.dur;
    const sc = e < 180 ? 2 - e / 180 : 1;
    const al = u > 0.8 ? (1 - u) / 0.2 : 1;
    ctx.save(); ctx.globalAlpha = al; ctx.translate(640, 330); ctx.scale(sc, sc);
    ctx.textAlign = 'center'; ctx.font = 'bold 96px "Trebuchet MS",sans-serif';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(announce.txt, 0, 0);
    ctx.fillStyle = announce.col || '#fff'; ctx.fillText(announce.txt, 0, 0);
    if (announce.sub) { ctx.font = 'bold 30px "Trebuchet MS",sans-serif'; ctx.lineWidth = 6; ctx.strokeText(announce.sub, 0, 56); ctx.fillStyle = '#fff'; ctx.fillText(announce.sub, 0, 56); }
    ctx.restore();
  }

  // ---------- main loop ----------
  const preview = S.newGame(), a4 = document.querySelector('#touch .a4');
  let lastNow = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(50, now - lastNow); lastNow = now;
    let s = sample(now);
    if (!s) { S.step(preview); s = unpack(S.pack(preview), null, 0); }

    ctx.save();
    if (shake > 0.3) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= Math.pow(0.86, dt / 16.7); } else shake = 0;
    ctx.drawImage(bg, 0, 0);
    // fog + leaves
    ctx.fillStyle = 'rgba(255,190,130,.06)';
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.ellipse((now / (40 + k * 25) + k * 400) % (W + 600) - 300, 560 - k * 30, 360, 40, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = 'rgba(20,6,4,.8)';
    for (const l of leaves) {
      l.x -= l.v * dt / 16 * 1.4; l.y += l.v * dt / 16 * 0.6 + Math.sin(now / 600 + l.p) * 0.3;
      if (l.x < -10) { l.x = W + 10; l.y = Math.random() * H * 0.8; } if (l.y > GY) l.y = 0;
      ctx.beginPath(); ctx.ellipse(l.x, l.y, l.s * 1.6, l.s * 0.7, now / 500 + l.p, 0, 7); ctx.fill();
    }

    // fighters (draw opponent first so "me" is on top)
    const order = you === 1 ? [0, 1] : [1, 0];
    const k = 1 - Math.pow(0.55, dt / 16.7), ka = 1 - Math.pow(0.15, dt / 16.7);
    for (const i of order) {
      const F = s.f[i], O = s.f[1 - i];
      const tp = targetPose(F, O, s.p);
      if (!disp[i]) disp[i] = tp;
      disp[i] = lerpP(disp[i], tp, F.s === 'attack' ? ka : k);
      const nm = lobby && lobby.players[i] ? lobby.players[i].name : (snaps.length ? '' : (i ? 'Gegner' : 'Du'));
      labLift[i] = Math.abs(F.x - O.x) < 180 && i !== (you >= 0 ? you : 0) ? 26 : 0;
      drawFighter(F, disp[i], i, i === you, nm, now);
    }
    // projectiles
    for (const p of s.j) {
      const y = GY - 90;
      const g = ctx.createRadialGradient(p.x, y, 2, p.x, y, 36);
      g.addColorStop(0, '#f6e6ff'); g.addColorStop(0.3, '#9b3dff'); g.addColorStop(1, 'rgba(60,0,120,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, y, 36, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(120,40,200,.25)';
      for (let q = 1; q < 5; q++) { ctx.beginPath(); ctx.arc(p.x - p.d * q * 16, y + Math.sin(now / 60 + q) * 4, 20 - q * 3, 0, 7); ctx.fill(); }
    }
    // particles
    particles = particles.filter(pt => (pt.l -= dt / 1000 * (pt.text ? 0.8 : 2.2)) > 0);
    for (const pt of particles) {
      if (pt.ring) { pt.r += dt * 0.25; ctx.strokeStyle = `rgba(255,240,210,${pt.l})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.stroke(); }
      else if (pt.text) { pt.y -= dt * 0.03; ctx.font = 'bold 26px "Trebuchet MS",sans-serif'; ctx.textAlign = 'center'; ctx.globalAlpha = Math.min(1, pt.l); ctx.lineWidth = 5; ctx.strokeStyle = '#000'; ctx.strokeText(pt.text, pt.x, pt.y); ctx.fillStyle = '#ffcf4a'; ctx.fillText(pt.text, pt.x, pt.y); ctx.globalAlpha = 1; }
      else { pt.x += pt.vx * dt / 16; pt.y += pt.vy * dt / 16; pt.vy += 0.4 * dt / 16; ctx.fillStyle = pt.c; ctx.globalAlpha = Math.min(1, pt.l); ctx.fillRect(pt.x, pt.y, pt.s, pt.s); ctx.globalAlpha = 1; }
    }
    ctx.restore();

    if (you >= 0 && lobby && lobby.phase !== 'lobby') hud(s, now);
    else if (you < 0) {
      ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,230,200,.5)'; ctx.font = '14px sans-serif';
    }
    if (lobby && lobby.phase === 'countdown' && !announce && s.p === 'countdown' && lastAnnRound !== s.r) { lastAnnRound = s.r; announce = { txt: `RUNDE ${s.r}`, t: now, dur: 1200 }; }
    const dcP = lobby && inGame() && lobby.players.find(p => p && p.dc);
    if (dcP || (roomId && !connected)) {
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 280, W, 110);
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffcf4a'; ctx.font = 'bold 34px "Trebuchet MS",sans-serif';
      ctx.fillText(connected ? 'PAUSE' : 'VERBINDE NEU…', 640, 325);
      ctx.fillStyle = '#fff'; ctx.font = '20px sans-serif';
      ctx.fillText(connected ? `Warte auf ${dcP.name} (Verbindung unterbrochen)…` : 'Deine Verbindung ist unterbrochen.', 640, 362);
    }
    drawAnnounce(now);
    const vign = ctx.createRadialGradient(640, 360, 300, 640, 360, 800);
    vign.addColorStop(0, 'rgba(0,0,0,0)'); vign.addColorStop(1, 'rgba(0,0,0,.45)');
    ctx.fillStyle = vign; ctx.fillRect(0, 0, W, H);
    $('net').textContent = !connected ? '' : botMode ? `Bot: ${AI.LABELS[botLevel] || AI.LABELS.weak}` : `Ping ${ping} ms${roomId ? ' · Lobby ' + roomId : ''}`;
  }
  requestAnimationFrame(frame);
  updateUI();
  if (urlRoom && sessionStorage.getItem(tokKey(urlRoom))) $('btnJoin').click();
})();
