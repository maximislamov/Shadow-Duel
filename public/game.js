(() => {
  'use strict';
  const store = n => { let s = null; try { s = window[n]; } catch { } return {
    getItem: k => { try { return s ? s.getItem(k) : null; } catch { return null; } },
    setItem: (k, v) => { try { if (s) s.setItem(k, v); } catch { } },
    removeItem: k => { try { if (s) s.removeItem(k); } catch { } } }; };
  const LS = store('localStorage'), SS = store('sessionStorage');
  const S = window.SIM, ATK = S.ATK, C = S.C, CH = S.CH, WP = S.WP, PJ = S.PJ;
  const cv = document.getElementById('c');
  let ctx = cv.getContext('2d');
  const prog = PROG.load();
  let vign = null, lastNet = null;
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
      const saved = JSON.parse(SS.getItem(hostKey(r)) || 'null');
      return saved && saved.code === r && saved.hostTok && saved.name ? saved : null;
    } catch { return null; }
  }

  // ---------- UI ----------
  const nameEl = $('name');
  nameEl.value = LS.getItem('sd_name') || '';
  if (urlRoom) {
    $('btnJoin').classList.remove('hidden');
    $('btnJoin').textContent = savedHost(urlRoom) ? `Lobby ${urlRoom} wiederherstellen` : `Lobby ${urlRoom} beitreten`;
    $('btnCreate').classList.replace('primary', 'secondary');
  }
  function getName() { const n = nameEl.value.trim().slice(0, 16) || 'Kämpfer'; LS.setItem('sd_name', n); return n; }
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
  const botPick = $('botPick'), savedBotLevel = LS.getItem('sd_bot_level');
  const pauseMenu = $('pauseMenu');
  function setConnecting(on) {
    [$('btnCreate'), $('btnJoin'), $('btnBot'), ...document.querySelectorAll('#botPick [data-level]')].forEach(b => { b.disabled = on; });
  }
  $('btnCreate').onclick = () => {
    botLevel = null; botMode = false; inviteRoom = null; urlRoom = '';
    history.replaceState(null, '', `${location.pathname}${p2pSuffix ? '?p2p=1' : ''}`);
    $('btnJoin').classList.add('hidden'); $('btnCreate').classList.replace('secondary', 'primary');
    unlockAudio(); resetZoom(); myName = getName(); connect(() => send({ t: 'create', name: myName, lo: prog.sel }));
  };
  function selectBotLevel(level) {
    unlockAudio(); resetZoom(); myName = getName(); botLevel = level;
    LS.setItem('sd_bot_level', level);
    document.querySelectorAll('#botPick [data-level]').forEach(b => b.classList.toggle('selected', b.dataset.level === level));
    connect(() => send({ t: 'create', name: myName, lo: prog.sel }));
  }
  $('btnBot').onclick = () => botPick.classList.toggle('hidden');
  document.querySelectorAll('#botPick [data-level]').forEach(b => {
    b.classList.toggle('selected', b.dataset.level === savedBotLevel);
    b.onclick = () => selectBotLevel(b.dataset.level);
  });
  const tokKey = r => 'sd_tok_' + r;
  function joinMsg(r) { return { t: 'join', room: r, name: myName, lo: prog.sel, token: SS.getItem(tokKey(r)) || undefined }; }
  $('btnJoin').onclick = () => {
    botLevel = null; botMode = false;
    unlockAudio(); resetZoom(); myName = getName();
    const host = useP2P ? savedHost(urlRoom) : null;
    connect(() => send(host ? { t: 'rehost', room: host.code, name: host.name, token: host.hostTok, lo: prog.sel } : joinMsg(urlRoom)));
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
    abCut = null;
    fin = null; resultAt = 0;
    const restoreInvite = botMode && inviteRoom;
    if (roomId) SS.removeItem(tokKey(roomId));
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
      resetTouchUI();
      send({ t: 'pause', on: true });
      pauseMenu.classList.remove('hidden');
      $('btnPause').classList.add('paused-hide');
      $('touch').classList.add('hidden');
    } else {
      send({ t: 'pause', on: false });
      pauseMenu.classList.add('hidden'); $('btnPause').classList.remove('paused-hide');
      $('touch').classList.toggle('hidden', !(isTouch && document.body.classList.contains('ingame')));
    }
  }
  function toggleBotPause() { if (pauseMenu.classList.contains('hidden')) pauseBot(true); else pauseBot(false); }
  $('btnPause').onclick = toggleBotPause;
  $('btnPauseResume').onclick = () => pauseBot(false);
  $('btnPauseLevel').onclick = changeBotDifficulty;
  $('btnPauseHome').onclick = leaveLobby;
  if (innerHeight <= 500) document.querySelector('.keysHelp').removeAttribute('open');

  // ---------- armory / progression ----------
  let armTab = 'ch', matchLive = false, lastReward = 0;
  const armory = $('armory'), armGrid = $('armGrid');
  const loadoutText = lo => `${(CH[lo && lo[0]] || CH[0]).name} · ${(WP[lo && lo[1]] || WP[0]).name}`;
  function refreshLoadUI() {
    document.querySelectorAll('[data-tokens]').forEach(e => { e.textContent = `${prog.tok} Tokens`; });
    document.querySelectorAll('[data-loadout]').forEach(e => { e.textContent = loadoutText(prog.sel); });
  }
  let loadTimer = 0;
  function sendLoadout() {
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => { if (you >= 0 && lobby && (lobby.phase === 'lobby' || lobby.phase === 'matchEnd')) send({ t: 'load', lo: prog.sel }); }, 160);
  }
  function syncProg() { const s = prog.sel.slice(); Object.assign(prog, PROG.load()); if (PROG.owned(prog, 'ch', s[0]) && PROG.owned(prog, 'wp', s[1])) prog.sel = s; }
  window.addEventListener('storage', e => {
    if (e.key !== 'sd_prog_v1') return;
    syncProg(); refreshLoadUI();
    if (!armory.classList.contains('hidden')) renderArmory();
  });
  function openArmory() { resetZoom(); renderArmory(); armory.classList.remove('hidden'); armGrid.scrollTop = 0; }
  function closeArmory() { armory.classList.add('hidden'); }
  function drawPreview(cvs, ch, wp, wpCard) {
    const c2 = cvs.getContext('2d'), old = ctx;
    ctx = c2;
    try {
      c2.save(); c2.scale(cvs.width / 480, cvs.height / 240); c2.translate(-400, -(GY - 222));
      const F = { i: 0, x: 640, y: 0, f: 1, s: 'idle', st: 0, ch, wp, fx: 0, inv: 0, en: 0, atk: '', dir: 0 };
      drawFighter(F, wpCard ? (PO['slash' + wp + '_s'] || PO.idle) : PO.idle, 0, false, '', 0, true);
    } catch { } finally { c2.restore(); ctx = old; }
  }
  function statRow(label, v) { return `<div class="stat"><span>${label}</span><i style="--v:${Math.round(Math.max(0.08, Math.min(1, v)) * 100)}%"></i></div>`; }
  function renderArmory() {
    armory.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === armTab));
    armGrid.textContent = '';
    const items = armTab === 'ch' ? CH : WP, si = armTab === 'ch' ? 0 : 1;
    items.forEach((it, i) => {
      const owned = PROG.owned(prog, armTab, i), sel = prog.sel[si] === i;
      const card = document.createElement('div');
      card.className = 'card' + (sel ? ' sel' : '') + (owned ? '' : ' locked');
      const cvs = document.createElement('canvas'); cvs.width = 240; cvs.height = 120;
      card.appendChild(cvs);
      const h3 = document.createElement('h3'); h3.textContent = it.name;
      const sm = document.createElement('small'); sm.textContent = armTab === 'ch' ? it.role : 'Waffe'; h3.appendChild(sm);
      card.appendChild(h3);
      const d = document.createElement('div'); d.className = 'desc'; d.textContent = it.desc; card.appendChild(d);
      if (armTab === 'ch') {
        const ul = document.createElement('ul');
        it.ab.forEach((ab, k) => {
          const li = document.createElement('li');
          li.innerHTML = `<b></b> <em></em><br><span></span>`;
          li.querySelector('b').textContent = `${ab.sup ? 'Super' : 'Fähigkeit ' + (k + 1)}: ${ab.n}`;
          li.querySelector('em').textContent = `${ab.cost} E · ${Math.round(ab.cd / 60)} s`;
          li.querySelector('span').textContent = ab.d;
          ul.appendChild(li);
        });
        card.appendChild(ul);
      } else {
        const A = it.slash, tot = A.su + A.ac + A.rc;
        const st = document.createElement('div');
        st.innerHTML = statRow('Schaden', A.dmg / 19) + statRow('Tempo', (60 - tot) / 33) + statRow('Reichweite', A.rng[1] / 195);
        card.appendChild(st);
      }
      const b = document.createElement('button');
      if (sel) { b.textContent = 'Ausgewählt ✔'; b.className = 'cur'; }
      else if (owned) b.textContent = 'Auswählen';
      else if (PROG.canBuy(prog, armTab, i)) { b.textContent = `Freischalten · ◆ ${it.price}`; b.className = 'buy'; }
      else { b.textContent = `◆ ${it.price} (dir fehlen ${it.price - prog.tok})`; b.className = 'cant'; }
      b.onclick = () => {
        syncProg();
        if (!PROG.owned(prog, armTab, i)) {
          if (!PROG.buy(prog, armTab, i)) { toast(`Du brauchst noch ${it.price - prog.tok} Tokens. Spiel weiter Kämpfe!`); return; }
          toast(`${it.name} freigeschaltet!`);
        }
        PROG.select(prog, armTab, i); PROG.save(prog); sendLoadout(); renderArmory();
      };
      card.appendChild(b);
      armGrid.appendChild(card);
      drawPreview(cvs, armTab === 'ch' ? i : prog.sel[0], armTab === 'wp' ? i : prog.sel[1], armTab === 'wp');
    });
    refreshLoadUI();
  }
  document.querySelectorAll('[data-armory]').forEach(b => { b.onclick = openArmory; });
  armory.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => { armTab = b.dataset.tab; renderArmory(); armGrid.scrollTop = 0; }; });
  $('armClose').onclick = closeArmory;
  armory.addEventListener('click', e => { if (e.target === armory) closeArmory(); });

  let toastT = 0;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }

  function show(id) {
    abCut = null;
    ['home', 'lobby', 'result'].forEach(p => $(p).classList.toggle('hidden', p !== id));
    if (id === 'result') { announce = null; const r = $('result'); r.style.pointerEvents = 'none'; setTimeout(() => { r.style.pointerEvents = ''; }, 450); }
    if (id !== null) document.body.classList.remove('finishing');
    const inGame = id === null;
    if (resetTouchUI) resetTouchUI();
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
        el.innerHTML = p ? `<div class="n"></div><div class="lo"></div><div class="s">${p.ready ? '✔ Bereit' : 'Nicht bereit'}</div>` : `<div class="n" style="color:#7a6656">Wartet…</div><div class="s">Link teilen!</div>`;
        if (p) { el.querySelector('.n').textContent = p.name; el.querySelector('.lo').textContent = loadoutText(p.lo); }
      }
      const rb = $('btnReady');
      rb.classList.toggle('on', !!(me && me.ready));
      rb.textContent = me && me.ready ? 'Bereit ✔ (klicken zum Abbrechen)' : 'Bereit!';
      $('lobbyInfo').textContent = !op ? 'Warte auf deinen Gegner…' : (me && me.ready && !op.ready) ? `Warte bis ${op.name} bereit ist…` : (me && !me.ready && op.ready) ? `${op.name} ist bereit!` : '';
    } else if (ph === 'matchEnd') {
      $('btnPause').classList.add('hidden');
      pauseMenu.classList.add('hidden');
      const last = snaps.length ? snaps[snaps.length - 1].d : null;
      const w = typeof lobby.mw === 'number' ? lobby.mw : last ? last.mw : -1;
      $('resTitle').textContent = w === you ? 'SIEG!' : w >= 0 ? 'NIEDERLAGE' : 'UNENTSCHIEDEN';
      $('resTitle').style.color = w === you ? '#ffcf4a' : '#ff6b5b';
      const wins = lobby.wins || (last ? [last.f[0][11], last.f[1][11]] : [0, 0]);
      if (matchLive) {
        matchLive = false;
        syncProg();
        lastReward = PROG.grant(prog, { won: w === you, rounds: wins[you] || 0, played: last ? last.r : wins[0] + wins[1], bot: botMode ? (botLevel || 'weak') : null });
        PROG.save(prog); refreshLoadUI();
      }
      $('resReward').classList.toggle('hidden', !lastReward);
      $('resReward').textContent = `+${lastReward} Tokens  (insgesamt ${prog.tok})`;
      $('resSub').textContent = `${lobby.players[0] ? lobby.players[0].name : '?'} ${wins[0]} : ${wins[1]} ${lobby.players[1] ? lobby.players[1].name : '?'}`;
      $('btnRematch').classList.toggle('on', !!(me && me.ready));
      $('btnRematch').textContent = botMode ? 'Nochmal' : me && me.ready ? 'Revanche angefragt ✔' : 'Revanche';
      $('btnRematch').disabled = botMode ? false : !!lobby.paused;
      $('btnLeave2').textContent = botMode ? 'Hauptmenü' : 'Lobby verlassen';
      $('btnBotLevel').classList.toggle('hidden', !botMode);
      $('rematchInfo').textContent = botMode ? '' : lobby.paused && op ? `Warte auf ${op.name} (Verbindung unterbrochen)…` : op && op.ready ? `${op.name} will eine Revanche!` : me && me.ready ? 'Warte auf Gegner…' : '';
      if (!resultAt) resultAt = performance.now() + 900;
    } else { resultAt = 0; matchLive = true; lastReward = 0; closeArmory(); show(null); }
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
        if (roomId) SS.removeItem(tokKey(roomId));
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
        if (m.token) SS.setItem(tokKey(m.room), m.token);
        if (m.bot) {
          botLevel = m.level || botLevel;
          SS.removeItem(tokKey(m.room));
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
  const HOLD = { KeyE: 16, ShiftLeft: 16, ShiftRight: 16, Numpad0: 16, KeyA: 1, ArrowLeft: 1, KeyD: 2, ArrowRight: 2, KeyW: 4, ArrowUp: 4, Space: 4, KeyS: 8, ArrowDown: 8 };
  const PRESS = { KeyJ: 'k', KeyK: 'w', KeyL: 'w', KeyU: '1', KeyI: '2', KeyO: '3', KeyP: '4', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Numpad1: '1', Numpad2: '2', Numpad3: '3', Numpad4: '4' };
  const DTAP = 260;
  let lastTap = { d: 0, t: 0 }, padTap = { h: 0, t: 0 };
  let sentHeld = -1;
  function sendHeld() { if (held !== sentHeld) { sentHeld = held; send({ t: 'in', h: held }); } }
  function inGame() { return lobby && lobby.phase !== 'lobby' && lobby.phase !== 'matchEnd'; }
  function pauseUiTarget(e) { return !!(e.target.closest && e.target.closest('#btnPause, #pauseMenu')); }
  function touchInputPaused() { return botMode && !pauseMenu.classList.contains('hidden'); }
  addEventListener('pointerdown', e => { if (fin && !(e.target.closest && e.target.closest('#touch, #btnPause, #pauseMenu'))) skipFinisher(); });
  const keysDown = new Set();
  addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (fin && !finDone(performance.now())) { if (!e.repeat && !PRESS[e.code] && !HOLD[e.code]) skipFinisher(); return; }
    if (!armory.classList.contains('hidden')) { if (e.code === 'Escape') closeArmory(); return; }
    if (botMode && e.code === 'Escape') {
      if (!e.repeat) toggleBotPause();
      e.preventDefault();
      return;
    }
    if (botMode && !pauseMenu.classList.contains('hidden')) return;
    if (!inGame()) return;
    if (HOLD[e.code]) {
      const d = HOLD[e.code];
      keysDown.add(e.code);
      if (!e.repeat && (d === 1 || d === 2) && !(held & 16)) {
        const now = performance.now();
        if (lastTap.d === d && now - lastTap.t < DTAP) { send({ t: 'pr', k: d === 1 ? 'l' : 'r' }); lastTap = { d: 0, t: 0 }; }
        else lastTap = { d, t: now };
      }
      held |= d; sendHeld(); e.preventDefault();
    }
    else if (PRESS[e.code]) { if (!e.repeat) send({ t: 'pr', k: PRESS[e.code] }); e.preventDefault(); }
  });
  addEventListener('keyup', e => { const b = HOLD[e.code]; if (b) { keysDown.delete(e.code); if (![...keysDown].some(c => HOLD[c] & b)) held &= ~b; sendHeld(); } });
  addEventListener('blur', () => { keysDown.clear(); if (resetTouchUI) resetTouchUI(); else { held = 0; sendHeld(); } });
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
  const pad = document.querySelector('#touch .pad'), knob = pad.querySelector('.knob');
  let padBits = 0, padPid = null, padFresh = false;
  function padSet(bits) {
    const nh = bits & 3, oh = padBits & 3;
    if (nh && nh !== 3 && nh !== oh && padFresh && inGame()) {
      padFresh = false;
      const now = performance.now();
      if (padTap.h === nh && now - padTap.t < DTAP + 60) { send({ t: 'pr', k: nh === 1 ? 'l' : 'r' }); padTap = { h: 0, t: 0 }; }
      else padTap = { h: nh, t: now };
    }
    padBits = bits; held = (held & ~11) | (bits & 11); sendHeld();
  }
  function padPos(e) {
    const r = pad.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dx = e.clientX - cx, dy = e.clientY - cy, R = r.width / 2, dz = R * 0.28, m = Math.hypot(dx, dy) || 1, k = Math.min(1, R * 0.62 / m);
    knob.style.transform = `translate(${dx * k}px,${dy * k}px)`;
    padSet(m < dz ? 0 : (dx < -dz * 0.8 ? 1 : 0) | (dx > dz * 0.8 ? 2 : 0) | (dy > R * 0.42 && Math.abs(dx) < dy * 1.6 ? 8 : 0));
  }
  var resetTouchUI = () => {
    held = 0; padPid = null; padSet(0); knob.style.transform = ''; sendHeld();
    document.querySelectorAll('#touch .tb.on').forEach(b => b.classList.remove('on'));
    document.querySelectorAll('#touch .tb').forEach(b => { b._pid = null; });
  };
  pad.addEventListener('pointerdown', e => { if (touchInputPaused() || padPid !== null) return; e.preventDefault(); unlockAudio(); padPid = e.pointerId; padFresh = true; try { pad.setPointerCapture(e.pointerId); } catch { } padPos(e); });
  pad.addEventListener('pointermove', e => { if (!touchInputPaused() && e.pointerId === padPid) padPos(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => pad.addEventListener(ev, e => { if (e.pointerId === padPid) { padPid = null; padSet(0); knob.style.transform = ''; } }));
  pad.addEventListener('contextmenu', e => e.preventDefault());
  document.querySelectorAll('#touch .acts .tb').forEach(b => {
    const h = Number(b.dataset.h || 0), k = b.dataset.k;
    b._pid = null;
    const down = e => { if (touchInputPaused()) return; e.preventDefault(); if (h && b._pid !== null) return; unlockAudio(); b.classList.add('on'); if (h) { b._pid = e.pointerId; try { b.setPointerCapture(e.pointerId); } catch { } held |= h; sendHeld(); } else send({ t: 'pr', k }); };
    const up = e => { if (h && b._pid !== null && e.pointerId !== b._pid) return; e.preventDefault(); b.classList.remove('on'); if (h) { b._pid = null; held &= ~h; sendHeld(); } };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener(h ? 'lostpointercapture' : 'pointerleave', up);
    b.addEventListener('contextmenu', e => e.preventDefault());
  });

  // ---------- audio ----------
  let AC = null;
  function unlockAudio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { } } if (AC && AC.state !== 'running' && AC.state !== 'closed') AC.resume().catch(() => { }); if (AC) musicStart(); }

  const OPT = { gore: false, music: true };
  try { OPT.gore = localStorage.getItem('sd_gore') === '1'; OPT.music = localStorage.getItem('sd_music') !== '0'; } catch { }
  const MUS = { g: null, bus: null, nb: null, timer: 0, next: 0, step: 0, deg: 7 };
  const SCALE = [146.83, 155.56, 196, 220, 233.08, 293.66, 311.13, 392, 440, 466.16, 587.33, 622.25, 783.99];
  function musicStart() {
    if (!AC || !OPT.music) return;
    if (MUS.g) { musicVol(); return; }
    try {
      MUS.g = AC.createGain(); MUS.g.gain.value = 0; MUS.g.connect(AC.destination);
      MUS.bus = AC.createGain(); MUS.bus.connect(MUS.g);
      const dl = AC.createDelay(1), fb = AC.createGain(), lp = AC.createBiquadFilter();
      dl.delayTime.value = 0.34; fb.gain.value = 0.38; lp.type = 'lowpass'; lp.frequency.value = 1600;
      MUS.bus.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(MUS.g);
      const n = AC.sampleRate * 2; MUS.nb = AC.createBuffer(1, n, AC.sampleRate);
      const d = MUS.nb.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      MUS.next = AC.currentTime + 0.3;
      musicVol();
    } catch { MUS.g = null; }
  }
  function musicVol() {
    if (!MUS.g) return;
    const on = OPT.music && !document.hidden;
    if (on && AC.state !== 'running' && AC.state !== 'closed') AC.resume().catch(() => { });
    MUS.g.gain.setTargetAtTime(on ? 0.32 : 0, AC.currentTime, 0.5);
    if (on && !MUS.timer) { MUS.next = AC.currentTime + 0.3; MUS.timer = setInterval(musicTick, 120); }
    else if (!on && MUS.timer) { clearInterval(MUS.timer); MUS.timer = 0; }
  }
  function koto(f, t, v) {
    const o = AC.createOscillator(), o2 = AC.createOscillator(), g = AC.createGain(), g2 = AC.createGain(), lp = AC.createBiquadFilter();
    o.type = 'triangle'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2.005; g2.gain.value = 0.3;
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(f * 9, t); lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + 0.9);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(MUS.bus);
    o.start(t); o2.start(t); o.stop(t + 2); o2.stop(t + 2);
  }
  function flute(f, t, dur, v) {
    const o = AC.createOscillator(), g = AC.createGain(), lfo = AC.createOscillator(), lg = AC.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(f * 0.96, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.28);
    lfo.frequency.value = 4.8; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.012, t + dur * 0.7);
    lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.35); g.gain.setValueAtTime(v, t + dur * 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(MUS.bus);
    const b = AC.createBufferSource(), bf = AC.createBiquadFilter(), bg2 = AC.createGain();
    b.buffer = MUS.nb; bf.type = 'bandpass'; bf.frequency.value = f * 2; bf.Q.value = 2;
    bg2.gain.setValueAtTime(0.0001, t); bg2.gain.exponentialRampToValueAtTime(v * 0.5, t + 0.12); bg2.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    b.connect(bf); bf.connect(bg2); bg2.connect(MUS.bus);
    o.start(t); lfo.start(t); b.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05); b.stop(t + dur + 0.05);
  }
  function taiko(t, v) {
    const o = AC.createOscillator(), g = AC.createGain();
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.35);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g); g.connect(MUS.g); o.start(t); o.stop(t + 0.55);
  }
  function musicTick() {
    if (!AC || !MUS.g) return;
    if (AC.state !== 'running' || !OPT.music || document.hidden) { MUS.next = AC.currentTime + 0.3; return; }
    const BEAT = 0.44, fight = curS && curS.p === 'fight';
    if (MUS.next < AC.currentTime) MUS.next = AC.currentTime + 0.05;
    while (MUS.next < AC.currentTime + 0.4) {
      const t = MUS.next, s = MUS.step++, bar = s % 16;
      if (bar === 0) { koto(SCALE[0], t, 0.13); koto(SCALE[3], t + 0.02, 0.07); }
      if (bar === 8) koto(SCALE[s % 32 < 16 ? 2 : 4], t, 0.1);
      if (Math.random() < (bar % 4 === 0 ? 0.85 : 0.4)) {
        MUS.deg = Math.max(5, Math.min(12, MUS.deg + [-2, -1, -1, 1, 1, 2][Math.random() * 6 | 0]));
        koto(SCALE[MUS.deg], t, 0.075);
        if (Math.random() < 0.12) koto(SCALE[Math.min(12, MUS.deg + 1)], t + BEAT * 0.5, 0.05);
      }
      if (bar === 4 && Math.random() < 0.45) flute(SCALE[7 + (Math.random() * 4 | 0)], t, BEAT * 7, 0.045);
      if (fight && bar % 8 === 0) taiko(t, 0.16);
      if (fight && bar % 8 === 6 && Math.random() < 0.5) taiko(t, 0.08);
      MUS.next += BEAT;
    }
  }
  document.addEventListener('visibilitychange', musicVol);
  addEventListener('pointerdown', () => unlockAudio(), { capture: true, passive: true });
  addEventListener('keydown', () => unlockAudio(), { capture: true });
  function saveOpt(k) { try { localStorage.setItem('sd_' + k, OPT[k] ? '1' : '0'); } catch { } }
  function renderOpts() {
    document.querySelectorAll('[data-opts]').forEach(el => {
      el.textContent = '';
      [['gore', 'Finisher', [['Normal', false], ['Brutal', true]]], ['music', 'Musik', [['An', true], ['Aus', false]]]].forEach(([k, lab, chs]) => {
        const row = document.createElement('div'); row.className = 'opt';
        const sp = document.createElement('span'); sp.textContent = lab; row.appendChild(sp);
        const seg = document.createElement('div'); seg.className = 'seg';
        chs.forEach(([txt, v]) => {
          const b = document.createElement('button'); b.type = 'button'; b.textContent = txt;
          b.className = (OPT[k] === v ? 'on' : '') + (k === 'gore' && v ? ' red' : '');
          b.setAttribute('aria-pressed', OPT[k] === v ? 'true' : 'false');
          if (k === 'gore') b.title = v ? 'Mit Blut und abgetrennten Körperteilen' : 'Ohne Blut';
          b.onclick = () => { OPT[k] = v; saveOpt(k); if (k === 'music') { unlockAudio(); musicVol(); } renderOpts(); };
          seg.appendChild(b);
        });
        row.appendChild(seg); el.appendChild(row);
      });
    });
  }
  renderOpts();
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
      else if (k === 'fall') { tone(75, 32, 0.32, 0.6); noise(0.18, 420, 'lowpass', 0.6); }
      else if (k === 'blk') { noise(0.06, 2500, 'highpass', 0.5); tone(900, 600, 0.12, 0.15, 'triangle'); }
      else if (k === 'sw') noise(big ? 0.22 : 0.12, big ? 900 : 1600, 'bandpass', big ? 0.5 : 0.3);
      else if (k === 'orb') { if (big === 3) noise(0.12, 3000, 'highpass', 0.35); else if (big === 1) { noise(0.4, 300, 'lowpass', 0.8); tone(80, 40, 0.4, 0.4); } else { tone(big === 2 ? 400 : 200, big === 2 ? 1000 : 600, 0.4, 0.25, 'sawtooth'); tone(100, 300, 0.4, 0.2); } }
      else if (k === 'ko') { tone(120, 30, 1.2, 0.9); noise(0.5, 500, 'lowpass', 0.8); }
      else if (k === 'gong') { tone(196, 190, 1.8, 0.35); tone(392, 385, 1.4, 0.15); tone(587, 580, 1.0, 0.08); }
      else if (k === 'ab') { tone(300, 720, 0.18, 0.18, 'triangle'); tone(120, 40, 0.7, 0.26, 'sine'); tone(900, 1900, 0.3, 0.05, 'triangle'); }
      else if (k === 'buff') { tone(420, 900, 0.35, 0.2); tone(630, 1300, 0.3, 0.08, 'triangle'); }
      else if (k === 'smoke') noise(0.35, 600, 'lowpass', 0.5);
      else if (k === 'clash') { noise(0.3, 800, 'bandpass', 0.7); tone(300, 80, 0.3, 0.4); }
    } catch { }
  }

  // ---------- background ----------
  const BGS = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; });
  let bg = BGS[0];
  (function drawBg() {
    const b = BGS[0].getContext('2d');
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

  const MAP_NAMES = ['Pagode im Abendrot', 'Bambuswald bei Mondlicht', 'Burg im Schnee'];
  let curMap = 0;
  const cleanMap = v => Number.isInteger(v) && v >= 0 && v < BGS.length ? v : 0;
  const seeded = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  (function drawBamboo() {
    const b = BGS[1].getContext('2d'), R = seeded(7);
    const g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#020a08'); g.addColorStop(0.45, '#0b2620'); g.addColorStop(0.75, '#1c4a3c'); g.addColorStop(1, '#04100c');
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) { b.fillStyle = `rgba(220,255,240,${0.2 + R() * 0.5})`; b.fillRect(R() * W, R() * 300, 1.5, 1.5); }
    const mg = b.createRadialGradient(930, 170, 20, 930, 170, 300);
    mg.addColorStop(0, 'rgba(225,255,235,.55)'); mg.addColorStop(1, 'rgba(160,230,200,0)');
    b.fillStyle = mg; b.fillRect(0, 0, W, H);
    b.fillStyle = '#eef8e8'; b.beginPath(); b.arc(930, 170, 78, 0, 7); b.fill();
    b.fillStyle = 'rgba(190,215,200,.35)'; [[905, 150, 16], [955, 195, 11], [940, 140, 7]].forEach(c => { b.beginPath(); b.arc(c[0], c[1], c[2], 0, 7); b.fill(); });
    const ridge = (col, base, amp, seed) => { b.fillStyle = col; b.beginPath(); b.moveTo(0, H); for (let x = 0; x <= W; x += 6) b.lineTo(x, base - Math.abs(Math.sin(x * 0.005 + seed)) * amp - Math.sin(x * 0.017 + seed) * amp * 0.2); b.lineTo(W, H); b.fill(); };
    ridge('rgba(14,48,38,.7)', 520, 130, 2.2);
    const stalk = (x, w, col, lean, top) => {
      b.strokeStyle = col; b.lineWidth = w; b.lineCap = 'butt';
      b.beginPath(); b.moveTo(x, GY + 10); b.lineTo(x + lean, top); b.stroke();
      b.lineWidth = Math.max(1, w * 0.18); b.strokeStyle = 'rgba(0,0,0,.45)';
      for (let y = GY - 40 - R() * 40; y > top; y -= 55 + R() * 40) { const xx = x + lean * (GY + 10 - y) / (GY + 10 - top); b.beginPath(); b.moveTo(xx - w * 0.6, y); b.lineTo(xx + w * 0.6, y); b.stroke(); }
      b.fillStyle = col;
      for (let k = 0; k < 5; k++) { const y = top + 30 + R() * 260, xx = x + lean * (GY + 10 - y) / (GY + 10 - top), s = R() < 0.5 ? -1 : 1;
        for (let q = 0; q < 3; q++) { b.save(); b.translate(xx, y); b.rotate(s * (0.5 + q * 0.35) + (R() - 0.5) * 0.3); b.beginPath(); b.ellipse(s * 26, 0, 30, 4.5, 0, 0, 7); b.fill(); b.restore(); } }
    };
    for (let i = 0; i < 26; i++) stalk(R() * W, 7 + R() * 6, 'rgba(30,80,62,.55)', (R() - 0.5) * 30, -20);
    b.fillStyle = 'rgba(8,24,20,.9)';
    const tx = 640, ty = 572;
    b.fillRect(tx - 95, ty - 150, 14, 150); b.fillRect(tx + 81, ty - 150, 14, 150);
    b.fillRect(tx - 112, ty - 122, 224, 11);
    b.beginPath(); b.moveTo(tx - 140, ty - 165); b.quadraticCurveTo(tx, ty - 150, tx + 140, ty - 165); b.lineTo(tx + 128, ty - 150); b.quadraticCurveTo(tx, ty - 138, tx - 128, ty - 150); b.closePath(); b.fill();
    ridge('rgba(6,22,17,.95)', 598, 30, 5.1);
    for (let i = 0; i < 16; i++) { const x = i < 8 ? R() * 300 : W - R() * 300; stalk(x, 14 + R() * 10, '#04120d', (R() - 0.5) * 50, -40); }
    const lantern = x => { b.fillStyle = '#050f0c'; b.fillRect(x - 6, GY - 70, 12, 70); b.fillRect(x - 22, GY - 92, 44, 10); b.fillRect(x - 15, GY - 118, 30, 26); b.beginPath(); b.moveTo(x - 28, GY - 118); b.lineTo(x, GY - 138); b.lineTo(x + 28, GY - 118); b.fill(); b.fillStyle = 'rgba(255,210,120,.85)'; b.fillRect(x - 8, GY - 112, 16, 14); const lg = b.createRadialGradient(x, GY - 105, 4, x, GY - 105, 90); lg.addColorStop(0, 'rgba(255,200,110,.28)'); lg.addColorStop(1, 'rgba(255,200,110,0)'); b.fillStyle = lg; b.fillRect(x - 90, GY - 195, 180, 180); };
    lantern(150); lantern(1130);
    const gg = b.createLinearGradient(0, GY - 40, 0, H);
    gg.addColorStop(0, '#0a1f18'); gg.addColorStop(0.35, '#06130e'); gg.addColorStop(1, '#020604');
    b.fillStyle = gg; b.fillRect(0, GY - 40, W, H - GY + 40);
    b.fillStyle = 'rgba(160,255,210,.10)'; b.fillRect(0, GY - 40, W, 2);
    for (let i = 0; i < 80; i++) { b.fillStyle = 'rgba(0,0,0,.4)'; const x = i * 16 + R() * 8; b.beginPath(); b.moveTo(x, GY + 2); b.lineTo(x + 2, GY - 10 - R() * 12); b.lineTo(x + 5, GY + 2); b.fill(); }
  })();
  (function drawSnow() {
    const b = BGS[2].getContext('2d'), R = seeded(11);
    const g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#161d30'); g.addColorStop(0.4, '#3e4c6c'); g.addColorStop(0.72, '#9aa8c0'); g.addColorStop(1, '#2a3346');
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    const sg = b.createRadialGradient(330, 230, 10, 330, 230, 240);
    sg.addColorStop(0, 'rgba(255,250,240,.55)'); sg.addColorStop(1, 'rgba(255,250,240,0)');
    b.fillStyle = sg; b.fillRect(0, 0, W, H);
    const mtn = (col, cap, base, amp, seed, step) => {
      const pts = []; for (let x = 0; x <= W; x += step) pts.push([x, base - Math.abs(Math.sin(x * 0.0042 + seed)) * amp - Math.sin(x * 0.011 + seed * 2) * amp * 0.3]);
      b.fillStyle = col; b.beginPath(); b.moveTo(0, H); pts.forEach(p => b.lineTo(p[0], p[1])); b.lineTo(W, H); b.fill();
      b.fillStyle = cap; b.beginPath(); pts.forEach((p, i) => i ? b.lineTo(p[0], p[1]) : b.moveTo(p[0], p[1])); for (let i = pts.length - 1; i >= 0; i--) b.lineTo(pts[i][0], pts[i][1] + 10 + Math.max(0, (base - pts[i][1]) * 0.35)); b.closePath(); b.fill();
    };
    mtn('rgba(70,84,112,.8)', 'rgba(235,242,255,.75)', 440, 200, 0.8, 8);
    mtn('rgba(44,54,76,.9)', 'rgba(220,230,248,.6)', 520, 120, 3.3, 6);
    const cx = 960, base = 560;
    b.fillStyle = '#141824';
    b.beginPath(); b.moveTo(cx - 150, base); b.lineTo(cx - 120, base - 70); b.lineTo(cx + 120, base - 70); b.lineTo(cx + 150, base); b.fill();
    for (let i = 0; i < 4; i++) {
      const y = base - 70 - i * 52, w = 120 - i * 24;
      b.fillStyle = '#1b2030'; b.fillRect(cx - w * 0.72, y - 40, w * 1.44, 40);
      b.fillStyle = '#10131d'; b.beginPath(); b.moveTo(cx - w - 22, y - 34); b.quadraticCurveTo(cx - w * 0.5, y - 40, cx - w * 0.4, y - 58); b.lineTo(cx + w * 0.4, y - 58); b.quadraticCurveTo(cx + w * 0.5, y - 40, cx + w + 22, y - 34); b.closePath(); b.fill();
      b.strokeStyle = 'rgba(240,246,255,.85)'; b.lineWidth = 3; b.beginPath(); b.moveTo(cx - w - 20, y - 36); b.quadraticCurveTo(cx - w * 0.5, y - 42, cx - w * 0.4, y - 59); b.lineTo(cx + w * 0.4, y - 59); b.quadraticCurveTo(cx + w * 0.5, y - 42, cx + w + 20, y - 36); b.stroke();
      b.fillStyle = 'rgba(255,220,150,.5)'; for (let k = 0; k < 3; k++) b.fillRect(cx - w * 0.5 + k * w * 0.42, y - 30, 8, 12);
    }
    const pine = (x, s) => {
      b.fillStyle = '#0d121c'; b.fillRect(x - 4 * s, GY - 60 * s, 8 * s, 60 * s);
      for (let k = 0; k < 4; k++) { const y = GY - 50 * s - k * 38 * s, w = (62 - k * 13) * s; b.fillStyle = '#0d121c'; b.beginPath(); b.moveTo(x - w, y); b.lineTo(x, y - 52 * s); b.lineTo(x + w, y); b.fill(); b.fillStyle = 'rgba(235,242,255,.8)'; b.beginPath(); b.moveTo(x - w * 0.9, y - 2); b.lineTo(x, y - 46 * s); b.lineTo(x + w * 0.3, y - 30 * s); b.lineTo(x - w * 0.2, y - 6 * s); b.fill(); }
    };
    pine(90, 1.25); pine(220, 0.9); pine(1200, 1.1); pine(560, 0.7);
    const gg = b.createLinearGradient(0, GY - 40, 0, H);
    gg.addColorStop(0, '#c9d4e6'); gg.addColorStop(0.25, '#8b97ae'); gg.addColorStop(1, '#2a3142');
    b.fillStyle = gg; b.fillRect(0, GY - 40, W, H - GY + 40);
    b.fillStyle = 'rgba(255,255,255,.7)'; b.fillRect(0, GY - 40, W, 3);
    for (let i = 0; i < 40; i++) { b.fillStyle = 'rgba(255,255,255,.35)'; b.beginPath(); b.ellipse(R() * W, GY - 30 + R() * 70, 20 + R() * 40, 2 + R() * 3, 0, 0, 7); b.fill(); }
  })();
  const amb = Array.from({ length: 60 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 0.4 + Math.random() * 0.8, p: Math.random() * 6, s: 2 + Math.random() * 3 }));
  const FOG = ['rgba(255,190,130,.06)', 'rgba(120,230,190,.05)', 'rgba(235,242,255,.10)'];
  function drawAmbient(now, dt, m) {
    const k = dt / 16;
    ctx.fillStyle = FOG[m];
    for (let q = 0; q < 3; q++) { ctx.beginPath(); ctx.ellipse((now / (40 + q * 25) + q * 400) % (W + 600) - 300, 560 - q * 30, 360, 40, 0, 0, 7); ctx.fill(); }
    if (m === 1) {
      for (let i = 0; i < 28; i++) {
        const l = amb[i]; l.x += Math.sin(now / 900 + l.p * 3) * 0.6 * k; l.y += Math.cos(now / 1100 + l.p * 2) * 0.4 * k;
        if (l.x < 0) l.x = W; if (l.x > W) l.x = 0; if (l.y < 200) l.y = GY - 20; if (l.y > GY) l.y = 220;
        const a = 0.35 + 0.35 * Math.sin(now / 300 + l.p * 5);
        ctx.fillStyle = `rgba(215,255,140,${a * 0.25})`; ctx.beginPath(); ctx.arc(l.x, l.y, 7, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(235,255,180,${a})`; ctx.beginPath(); ctx.arc(l.x, l.y, 2, 0, 7); ctx.fill();
      }
    } else if (m === 2) {
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (const l of amb) {
        l.y += (0.6 + l.v) * k; l.x -= (0.5 + Math.sin(now / 1300 + l.p) * 0.4) * k * l.v;
        if (l.y > GY + 30) { l.y = -5; l.x = Math.random() * (W + 200); } if (l.x < -10) l.x = W + 10;
        ctx.beginPath(); ctx.arc(l.x, l.y, l.s * 0.6, 0, 7); ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(20,6,4,.8)';
      for (let i = 0; i < 26; i++) {
        const l = amb[i]; l.x -= l.v * k * 1.4; l.y += l.v * k * 0.6 + Math.sin(now / 600 + l.p) * 0.3;
        if (l.x < -10) { l.x = W + 10; l.y = Math.random() * H * 0.8; } if (l.y > GY) l.y = 0;
        ctx.beginPath(); ctx.ellipse(l.x, l.y, l.s * 1.6, l.s * 0.7, now / 500 + l.p, 0, 7); ctx.fill();
      }
    }
  }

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
    throw_w: P({ lean: 12, head: 4, fA: 80, fE: 30, bA: 70, bE: 40, fL: 30, fK: -15, bL: -25, bK: -10 }),
    throw_s: P({ lean: -28, head: -12, fA: 150, fE: 20, bA: 130, bE: 30, fL: 15, fK: -30, bL: -45, bK: -20, sw: 110 }),
    kick_w: P({ lean: -5, fA: 50, fE: 90, bA: -10, bE: 80, fL: 78, fK: -120, bL: -15, bK: -10, sw: 140 }),
    kick_s: P({ lean: -22, head: -6, fA: 40, fE: 70, bA: -40, bE: 60, fL: 98, fK: -4, bL: -12, bK: -6, sw: 130 }),
    sweep_s: P({ lean: 35, head: -10, fA: 60, fE: 60, bA: 10, bE: 90, fL: 88, fK: -2, bL: 30, bK: -140, sw: 110 }),
    slash0_w: P({ lean: -10, head: -5, fA: 172, fE: 30, bA: 60, bE: 100, sw: 235 }),
    slash0_s: P({ lean: 25, head: 5, fA: 78, fE: 4, bA: -20, bE: 80, fL: 42, fK: -35, bL: -36, bK: -5, sw: 82 }),
    slash1_w: P({ lean: -6, fA: -30, fE: 50, bA: 40, bE: 100, sw: 200 }),
    slash1_s: P({ lean: 16, head: 4, fA: 95, fE: 0, bA: -30, bE: 80, fL: 34, fK: -25, bL: -30, bK: -5, sw: 100 }),
    slash2_w: P({ lean: -8, fA: 30, fE: 110, bA: 50, bE: 100, sw: 95 }),
    slash2_s: P({ lean: 22, fA: 88, fE: 0, bA: 70, bE: 20, fL: 40, fK: -30, bL: -40, bK: -5, sw: 92 }),
    slash3_w: P({ lean: -5, fA: 140, fE: 60, bA: 120, bE: 70, sw: 200 }),
    slash3_s: P({ lean: 38, head: -8, fA: 40, fE: 10, bA: 20, bE: 40, fL: 70, fK: -90, bL: 10, bK: -100, sw: 20 }),
    slash4_w: P({ lean: -18, head: -8, fA: 190, fE: 10, bA: 170, bE: 20, fL: 20, bL: -30, sw: 195 }),
    slash4_s: P({ lean: 35, head: 8, fA: 75, fE: 0, bA: 60, bE: 10, fL: 50, fK: -55, bL: -40, bK: -5, sw: 60 }),
    akick_s: P({ lean: -10, fA: 70, fE: 60, bA: -30, bE: 60, fL: 86, fK: -8, bL: 10, bK: -110, sw: 140 }),
    aslash0_w: P({ lean: 0, fA: 170, fE: 20, bA: -20, bE: 60, fL: 70, fK: -110, bL: 25, bK: -100, sw: 225 }),
    aslash0_s: P({ lean: 22, fA: 82, fE: 0, bA: -30, bE: 60, fL: 60, fK: -100, bL: 15, bK: -90, sw: 60 }),
    aslash1_w: P({ lean: 0, fA: 160, fE: 20, bA: -20, bE: 60, fL: 70, fK: -110, bL: 25, bK: -100, sw: 220 }),
    aslash1_s: P({ lean: 18, fA: 70, fE: 0, bA: -30, bE: 60, fL: 60, fK: -100, bL: 15, bK: -90, sw: 40 }),
    aslash2_w: P({ lean: 0, fA: 150, fE: 20, bA: 20, bE: 60, fL: 70, fK: -110, bL: 25, bK: -100, sw: 200 }),
    aslash2_s: P({ lean: 20, fA: 75, fE: 0, bA: 40, bE: 40, fL: 60, fK: -100, bL: 15, bK: -90, sw: 70 }),
    aslash3_w: P({ lean: 0, fA: 170, fE: 20, bA: 150, bE: 30, fL: 70, fK: -110, bL: 25, bK: -100, sw: 220 }),
    aslash3_s: P({ lean: 25, fA: 70, fE: 0, bA: 60, bE: 20, fL: 60, fK: -100, bL: 15, bK: -90, sw: 30 }),
    aslash4_w: P({ lean: -10, fA: 190, fE: 10, bA: 170, bE: 20, fL: 70, fK: -110, bL: 25, bK: -100, sw: 210 }),
    aslash4_s: P({ lean: 30, fA: 70, fE: 0, bA: 60, bE: 10, fL: 60, fK: -100, bL: 15, bK: -90, sw: 40 }),
    kage_shadow_w: P({ lean: 22, head: -12, fA: 45, fE: 90, bA: 25, bE: 110, fL: 85, fK: -120, bL: 15, bK: -125, sw: 130 }),
    kage_shadow_s: P({ lean: 30, head: 4, fA: 92, fE: 2, bA: -40, bE: 50, fL: 50, fK: -40, bL: -45, bK: -5, sw: 88 }),
    kage_step_w: P({ lean: 22, head: -12, fA: 45, fE: 90, bA: 25, bE: 110, fL: 85, fK: -120, bL: 15, bK: -125, sw: 130 }),
    kage_step_s: P({ lean: 22, head: -12, fA: 45, fE: 90, bA: 25, bE: 110, fL: 85, fK: -120, bL: 15, bK: -125, sw: 130 }),
    kage_spin_w: P({ lean: -8, fA: 90, fE: 40, bA: -60, bE: 40, fL: 40, fK: -60, sw: 160 }),
    kage_spin_s: P({ lean: -30, head: -8, fA: 120, fE: 20, bA: -80, bE: 20, fL: 100, fK: -2, bL: -10, bK: -6, sw: 200 }),
    kage_smoke_w: P({ lean: 10, fA: 100, fE: 130, bA: 100, bE: 130, fL: 50, fK: -80, bL: 5, bK: -85, sw: 120 }),
    kage_smoke_s: P({ lean: -5, head: 10, fA: 150, fE: 10, bA: 140, bE: 10, sw: 175 }),
    ronin_iaido_w: P({ lean: 25, head: -5, fA: -10, fE: 80, bA: 10, bE: 100, sw: 250, fL: 60, fK: -90, bL: -10, bK: -60 }),
    ronin_iaido_s: P({ lean: 32, head: 5, fA: 92, fE: 0, bA: -40, bE: 40, sw: 92, fL: 65, fK: -50, bL: -55, bK: -5 }),
    ronin_roar_w: P({ lean: 15, head: -15, fA: 40, fE: 120, bA: 40, bE: 120 }),
    ronin_roar_s: P({ lean: -12, head: 20, fA: 150, fE: 20, bA: 140, bE: 30, fL: 30, bL: -30, sw: 175 }),
    ronin_ctr_w: P({ lean: -4, head: -4, fA: 70, fE: 100, bA: 60, bE: 110, sw: 175, fL: 35, fK: -55, bL: -30, bK: -40 }),
    ronin_ctr_s: P({ lean: -4, head: -4, fA: 70, fE: 100, bA: 60, bE: 110, sw: 175, fL: 35, fK: -55, bL: -30, bK: -40 }),
    ronin_wave_w: P({ lean: -10, head: 5, fA: 175, fE: 5, bA: 165, bE: 10, sw: 185 }),
    ronin_wave_s: P({ lean: 38, head: -5, fA: 60, fE: 5, bA: 55, bE: 10, sw: 40, fL: 70, fK: -90, bL: -20, bK: -50 }),
    monk_heal_w: P({ lean: 5, head: -12, fA: 60, fE: 90, bA: 60, bE: 90, fL: 50, fK: -90, bL: -10, bK: -80 }),
    monk_heal_s: P({ lean: 5, head: -18, fA: 70, fE: 75, bA: 70, bE: 75, fL: 50, fK: -90, bL: -10, bK: -80 }),
    monk_dive_s: P({ lean: 25, fA: 40, fE: 50, bA: -40, bE: 50, fL: 120, fK: -5, bL: 30, bK: -110 }),
    monk_iron_w: P({ lean: 10, fA: 60, fE: 140, bA: 60, bE: 140, fL: 40, fK: -60, bL: -40, bK: -40 }),
    monk_iron_s: P({ lean: -6, head: 5, fA: 95, fE: 150, bA: 95, bE: 150, fL: 38, fK: -40, bL: -38, bK: -40 }),
    asn_knife_w: P({ lean: -10, fA: -40, fE: 60, bA: 60, bE: 80, sw: 150 }),
    asn_knife_s: P({ lean: 20, fA: 95, fE: 0, bA: -30, bE: 70, fL: 36, fK: -25, bL: -36, bK: -5, sw: 150 }),
    asn_poison_w: P({ fA: 120, fE: 110, bA: 110, bE: 120, sw: 10 }),
    asn_poison_s: P({ head: 5, fA: 130, fE: 100, bA: 110, bE: 120, sw: 0 }),
    asn_blitz_w: P({ lean: 20, fA: 10, fE: 110, sw: 240, fL: 60, fK: -90, bL: -10, bK: -60 }),
    asn_blitz_s: P({ lean: 35, fA: 92, fE: 0, bA: -50, bE: 40, sw: 92, fL: 70, fK: -50, bL: -60, bK: -5 }),
    kage_shur_w: P({ lean: -12, fA: -50, fE: 70, bA: 60, bE: 80, sw: 150 }),
    kage_shur_s: P({ lean: 22, head: 4, fA: 100, fE: 0, bA: -35, bE: 70, fL: 36, fK: -25, bL: -36, bK: -5, sw: 150 }),
    kage_sweep_w: P({ lean: 22, head: -12, fA: 45, fE: 90, bA: 25, bE: 110, fL: 85, fK: -120, bL: 15, bK: -125, sw: 130 }),
    kage_sweep_s: P({ lean: 40, head: -12, fA: 70, fE: 50, bA: 10, bE: 90, fL: 92, fK: -2, bL: 30, bK: -145, sw: 110 }),
    ronin_dash_w: P({ lean: 22, fA: 0, fE: 110, bA: 10, bE: 100, sw: 245, fL: 60, fK: -90, bL: -10, bK: -60 }),
    ronin_dash_s: P({ lean: 34, head: 4, fA: 90, fE: 0, bA: -50, bE: 40, sw: 90, fL: 70, fK: -50, bL: -60, bK: -5 }),
    ronin_cross_w: P({ lean: -16, head: -6, fA: 185, fE: 10, bA: 170, bE: 20, fL: 25, fK: -20, bL: -30, bK: -15, sw: 190 }),
    ronin_cross_s: P({ lean: 40, head: 6, fA: 60, fE: 0, bA: 50, bE: 10, fL: 62, fK: -80, bL: -30, bK: -20, sw: 30 }),
    monk_palm_w: P({ lean: -8, head: -4, fA: 20, fE: 140, bA: 15, bE: 140, fL: 30, fK: -35, bL: -28, bK: -20 }),
    monk_palm_s: P({ lean: 24, head: 6, fA: 90, fE: 0, bA: 84, bE: 6, fL: 45, fK: -20, bL: -42, bK: -5, sw: 100 }),
    monk_crane_w: P({ lean: 10, head: -6, fA: 150, fE: 30, bA: 140, bE: 30, fL: 70, fK: -120, bL: -10, bK: -20 }),
    monk_crane_s: P({ lean: -30, head: -12, fA: 160, fE: 20, bA: 150, bE: 20, fL: 165, fK: -4, bL: -12, bK: -8 }),
    monk_quake_w: P({ lean: -10, head: 5, fA: 175, fE: 5, bA: 165, bE: 10, fL: 80, fK: -100, bL: -10, bK: -20 }),
    monk_quake_s: P({ lean: 42, head: -8, fA: 70, fE: 5, bA: 65, bE: 10, fL: 75, fK: -100, bL: -25, bK: -60 }),
    monk_chi_w: P({ lean: -14, head: -4, fA: 40, fE: 130, bA: 45, bE: 130, fL: 45, fK: -60, bL: -35, bK: -40 }),
    monk_chi_s: P({ lean: 20, head: 5, fA: 92, fE: 0, bA: 88, bE: 4, fL: 50, fK: -45, bL: -45, bK: -10, sw: 105 }),
    asn_venom_w: P({ lean: -8, fA: -35, fE: 60, bA: 50, bE: 100, sw: 200 }),
    asn_venom_s: P({ lean: 20, head: 4, fA: 95, fE: 0, bA: -30, bE: 80, fL: 38, fK: -28, bL: -32, bK: -5, sw: 95 }),
    asn_flip_s: P({ lean: 32, fA: 92, fE: 0, bA: -50, bE: 40, sw: 92, fL: 70, fK: -50, bL: -60, bK: -5 }),
    asn_storm_w: P({ lean: 24, fA: 5, fE: 110, sw: 245, fL: 62, fK: -95, bL: -12, bK: -60 }),
    asn_storm_s: P({ lean: 38, head: 4, fA: 94, fE: 0, bA: -55, bE: 40, sw: 92, fL: 72, fK: -50, bL: -62, bK: -5 }),
    tuck: P({ lean: 40, head: -20, fA: 70, fE: 120, bA: 60, bE: 120, fL: 120, fK: -150, bL: 110, bK: -150, sw: 120 }),
    special_w: P({ lean: -10, fA: 30, fE: 130, bA: 30, bE: 130, sw: 160 }),
    special_s: P({ lean: 15, fA: 90, fE: 0, bA: 86, bE: 4, fL: 36, fK: -25, bL: -36, bK: -5, sw: 105 }),
    hit: P({ lean: -28, head: -25, fA: 20, fE: 40, bA: -40, bE: 30, fL: 14, fK: -25, bL: -26, bK: -10, sw: 120 }),
    hitHead: P({ lean: -38, head: -42, fA: -20, fE: 30, bA: -65, bE: 20, fL: 32, fK: -20, bL: -36, bK: -14, sw: 110 }),
    hitHead2: P({ lean: -20, head: -16, fA: 40, fE: 60, bA: -30, bE: 40, fL: 20, fK: -26, bL: -28, bK: -12, sw: 125 }),
    hitBody: P({ lean: 44, head: 26, fA: 22, fE: 122, bA: 18, bE: 128, fL: 42, fK: -72, bL: -26, bK: -52, sw: 120 }),
    hitBody2: P({ lean: 26, head: 12, fA: 38, fE: 110, bA: 28, bE: 115, fL: 32, fK: -56, bL: -22, bK: -40, sw: 130 }),
    hitLegs: P({ lean: 20, head: -12, fA: 85, fE: 30, bA: -75, bE: 20, fL: -6, fK: -78, bL: -32, bK: -52, sw: 120 }),
    fall: P({ lean: -66, head: -26, fA: 152, fE: 20, bA: 122, bE: 30, fL: 60, fK: -30, bL: 30, bK: -42, sw: 100 }),
    fallLegs: P({ lean: -76, head: 12, fA: 140, fE: 20, bA: 162, bE: 10, fL: 112, fK: -10, bL: 96, bK: -30, sw: 95 }),
    getup: P({ lean: 34, head: -8, fA: 30, fE: 50, bA: 8, bE: 60, fL: 82, fK: -112, bL: -38, bK: -100, sw: 130 }),
    down: P({ lean: -88, head: -5, fA: 150, fE: 10, bA: 100, bE: 20, fL: 88, fK: -5, bL: 80, bK: -25, sw: 90 }),
    win: P({ lean: 0, head: 12, fA: 168, fE: 10, bA: 12, bE: 30, fL: 15, fK: -10, bL: -15, bK: -10, sw: 182 })
  };
  const KEYS = Object.keys(PO.idle);
  const lerpP = (a, b, u) => { const o = {}; for (const k of KEYS) o[k] = a[k] + (b[k] - a[k]) * u; return o; };
  const ease = u => u * u * (3 - 2 * u);
  const bOut = u => { const c = 1.4, v = u - 1; return 1 + (c + 1) * v * v * v + c * v * v; };

  function atkPose(a, st) {
    const A = ATK[a];
    if (!A) return PO.idle;
    const base = a === 'sweep' || A.crouch ? PO.crouch : A.air ? PO.jump : PO.idle;
    if (a === 'asn_roll' || (a === 'asn_flip' && st < A.su - 2)) return PO.tuck;
    const Wp = PO[a + '_w'] || (a === 'sweep' || A.crouch ? PO.crouch : A.air ? base : PO.special_w), Sp = PO[a + '_s'] || PO.special_s;
    if (st < A.su) {
      const u = st / A.su, w = ease(Math.min(1, u / 0.6)), p = u < 0.6 ? lerpP(base, Wp, w) : lerpP(Wp, Sp, bOut((u - 0.6) / 0.4));
      p.lean += u < 0.6 ? -6 * w : -6 + 14 * ease((u - 0.6) / 0.4); return p;
    }
    if (st < A.su + A.ac || A.rc === 0) { const p = Object.assign({}, Sp); p.lean += 8; return p; }
    const v = ease(Math.min(1, (st - A.su - A.ac) / A.rc)), p = lerpP(Sp, base, v);
    p.lean += 8 * (1 - v); return p;
  }
  function targetPose(F, O, ph) {
    const t = performance.now() / 1000;
    let p;
    switch (F.s) {
      case 'attack': return atkPose(F.atk, F.st);
      case 'crouch': p = F.back ? lerpP(PO.crouch, PO.block, 0.5) : PO.crouch; p = Object.assign({}, p, { fL: 85, fK: -120, bL: 15, bK: -125 }); break;
      case 'walk': {
        const blocking = F.back;
        p = Object.assign({}, blocking ? PO.block : PO.idle);
        const ph2 = F.st * 0.2 * (F.dir || 1), s = Math.sin(ph2);
        p.fL = 22 + 22 * s; p.bL = -20 - 22 * s;
        p.fK = -24 - 30 * Math.max(0, -Math.cos(ph2)); p.bK = -16 - 30 * Math.max(0, Math.cos(ph2));
        p.lean += 3;
        break;
      }
      case 'jump': p = PO.jump; break;
      case 'hop': p = F.st < 18 ? PO.tuck : PO.jump; break;
      case 'land': p = PO.land; break;
      case 'bstun': p = F.cr ? Object.assign({}, PO.block, { lean: 18, fL: 85, fK: -120, bL: 15, bK: -125 }) : PO.block; break;
      case 'hit': {
        const z = F.hz === 1 ? ['hitHead', 'hitHead2'] : F.hz === 3 ? ['hitLegs', 'hitLegs'] : ['hitBody', 'hitBody2'];
        p = lerpP(PO[z[0]], PO[z[1]], ease(Math.max(0, Math.min(1, (F.st - 4) / 14))));
        break;
      }
      case 'down': case 'ko':
        p = F.y > 2 ? (F.hz === 3 ? PO.fallLegs : PO.fall) : F.s === 'down' && F.st >= 40 ? lerpP(PO.down, PO.getup, ease(Math.min(1, (F.st - 40) / 10))) : PO.down;
        break;
      case 'win': p = Object.assign({}, PO.win, { fA: 168 + Math.sin(t * 6) * 6 }); break;
      default: {
        const blocking = F.back;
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
  const TRAIL = [
    { c: 'rgba(255,230,200,.55)', w: 3, r: 120 },
    { c: 'rgba(255,210,150,.5)', w: 2, r: 100, multi: 3 },
    { c: 'rgba(230,220,255,.5)', w: 4, thrust: 200 },
    { c: 'rgba(200,255,190,.5)', w: 3, r: 105, low: true },
    { c: 'rgba(255,150,60,.65)', w: 7, r: 140 }
  ];
  const WP_TR = ['255,244,214', '255,214,150', '226,216,255', '170,255,150', '255,160,70'];
  const trails = [[], []], ptsOf = [null, null];
  function drawTrail(tr, now) {
    while (tr.length && now - tr[0].t > 160) tr.shift();
    if (tr.length < 2) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.shadowBlur = 0;
    for (let k = 1; k < tr.length; k++) {
      const a = tr[k - 1], b = tr[k], al = (1 - (now - b.t) / 160) * (k / tr.length);
      if (al <= 0) continue;
      ctx.strokeStyle = `rgba(${tr.c},${al * 0.8})`; ctx.lineWidth = 1 + tr.w * al;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${al * 0.7})`; ctx.lineWidth = 1 + tr.w * al * 0.25;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();
  }
  function fighterRot(F) {
    if (F.s === 'attack' && F.atk === 'asn_roll') return Math.min(1, F.st / 22) * Math.PI * 2 * F.f;
    if (F.s === 'attack' && F.atk === 'asn_flip') return Math.min(1, F.st / 12) * Math.PI * 2 * F.f;
    if (F.s === 'hop') return Math.min(1, F.st / 21) * Math.PI * 2 * F.f * (F.dir < 0 ? -1 : 1);
    return 0;
  }
  function drawFighter(F, pose, idx, isMe, name, t, noTag) {
    const f = F.f, ch = F.ch || 0, wp = F.wp || 0, fx = F.fx || 0;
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
    const slim = ch === 3 ? 0.86 : ch === 1 ? 1.06 : 1, cut = F.cut || 0;
    let tipP = null;

    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath(); ctx.ellipse(F.x, GY + 2, Math.max(20, 46 - F.y * 0.12), 7, 0, 0, 7); ctx.fill();

    ctx.save();
    const rot = F.rot !== undefined ? F.rot : fighterRot(F);
    if (rot) { const cy = GY - F.y - 70; ctx.translate(F.x, cy); ctx.rotate(rot); ctx.translate(-F.x, -cy); }
    if (F.inv && Math.floor(t / 70) % 2) ctx.globalAlpha = 0.45;
    const ctrOn = F.s === 'attack' && F.atk === 'ronin_ctr' && F.st >= 2 && F.st < 42;
    if (F.glow) { ctx.shadowColor = F.glow; ctx.shadowBlur = 20; }
    else if (F.s === 'hit' && F.st < 8) { ctx.shadowColor = '#fff'; ctx.shadowBlur = 22; }
    else if (fx & 2) { ctx.shadowColor = '#ffcf4a'; ctx.shadowBlur = 14 + Math.sin(t / 140) * 5; }
    else if (fx & 1) { ctx.shadowColor = '#ff3b2f'; ctx.shadowBlur = 14 + Math.sin(t / 90) * 6; }
    else if (ctrOn) { ctx.shadowColor = '#e8f4ff'; ctx.shadowBlur = 16; }
    else if (fx & 4) { ctx.shadowColor = '#5dff8a'; ctx.shadowBlur = 12; }
    const col = '#060507', pc = PCOL[idx];
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const seg = (a, b, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
    const limb = (a, b, c, w1, w2) => { seg(a, b, w1 * slim); seg(b, c, w2 * slim); };
    const ribbon = (from, n, step, drop, w) => {
      ctx.save(); ctx.shadowBlur = 0; ctx.strokeStyle = pc; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(from[0], from[1]);
      for (let k = 1; k <= n; k++) ctx.lineTo(from[0] - f * k * step, from[1] + k * drop + Math.sin(t / 110 + k * 0.9) * (2 + k));
      ctx.stroke(); ctx.restore();
    };
    // back decorations
    if (ch === 0 && !(cut & 1)) ribbon([head[0] - f * 6, head[1] - 5], 5, 9, 2.5, 4);
    else if (ch === 1) ribbon([hip[0] - f * 8, hip[1] + 2], 4, 7, 5, 4);
    else if (ch === 3) ribbon([sh[0] - f * 4, sh[1] - 4], 7, 9, 1.5, 5);

    const glow = ctx.shadowBlur > 0;
    function weapon() {
      ctx.save(); ctx.shadowBlur = 0;
      if (fx & 8) { ctx.shadowColor = '#5dff6a'; ctx.shadowBlur = 12; }
      const dark = '#1a1a20', edge = fx & 8 ? 'rgba(140,255,150,.8)' : 'rgba(210,210,230,.4)';
      const line = (a, b, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
      const atkT = F.s === 'attack' ? F.st : 0;
      if (wp === 0) {
        const tip = add(haF, dv(pose.sw, 96)), butt = add(haF, dv(pose.sw, -16)), g0 = add(haF, dv(pose.sw, 12));
        line(butt, tip, 5, dark); line(g0, tip, 1.5, edge); tipP = tip;
        const gd = dv(pose.sw + 90, 9); line([g0[0] - gd[0], g0[1] - gd[1]], [g0[0] + gd[0], g0[1] + gd[1]], 5, pc);
      } else if (wp === 1) {
        const a1 = add(haF, dv(pose.sw, 34)), b0 = add(haF, dv(pose.sw, -4));
        line(b0, a1, 6, dark);
        const swing = F.s === 'attack' && /slash/.test(F.atk) ? pose.sw + atkT * 38 : pose.sw + 160 + Math.sin(t / 160) * 25;
        const c1 = add(a1, dv(swing, 14)), c2 = add(c1, dv(swing, 32));
        line(a1, c1, 1.5, '#55555f'); line(c1, c2, 6, dark); line(c1, c2, 1.5, pc); tipP = c2;
        line(add(haF, dv(pose.sw, 6)), add(haF, dv(pose.sw, 14)), 6, pc);
      } else if (wp === 2) {
        const a = add(haF, dv(pose.sw, 112)), b = add(haF, dv(pose.sw, -72));
        tipP = a; line(b, a, 6, '#20140c'); line(add(haF, dv(pose.sw, 96)), a, 6, pc); line(add(haF, dv(pose.sw, -60)), b, 6, pc);
      } else if (wp === 3) {
        const sickle = (hand, ang, len) => {
          const tip = add(hand, dv(ang, len)), butt = add(hand, dv(ang, -6));
          line(butt, tip, 5, dark); if (hand === haF) tipP = tip;
          ctx.strokeStyle = dark; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(tip[0], tip[1]);
          const m = add(tip, dv(ang + 70, 18)), e = add(tip, dv(ang + 150, 28));
          ctx.quadraticCurveTo(m[0], m[1], e[0], e[1]); ctx.stroke();
          ctx.strokeStyle = edge; ctx.lineWidth = 1.2; ctx.stroke();
          line(add(hand, dv(ang, 4)), add(hand, dv(ang, 10)), 6, pc);
        };
        sickle(haF, pose.sw, 40); sickle(haB, pose.bA + pose.bE + 40, 34);
      } else {
        const tip = add(haF, dv(pose.sw, 92)), butt = add(haF, dv(pose.sw, -14));
        line(butt, tip, 6, '#20140c'); tipP = tip;
        ctx.save(); ctx.translate(tip[0], tip[1]); ctx.rotate(Math.atan2(tip[1] - haF[1], tip[0] - haF[0]));
        ctx.fillStyle = dark; ctx.fillRect(-12, -24, 30, 48); ctx.fillStyle = pc; ctx.fillRect(-12, -24, 30, 5); ctx.fillRect(-12, 19, 30, 5);
        ctx.restore();
      }
      // swing trails
      if (F.s === 'attack') {
        const A = ATK[F.atk] || {}, act = F.st >= (A.su || 0) - 2 && F.st < (A.su || 0) + (A.ac || 0) + 3;
        if (act && /slash/.test(F.atk) && TRAIL[wp].thrust) {
          const T = TRAIL[wp]; ctx.strokeStyle = T.c; ctx.lineWidth = T.w;
          if (T.thrust) { for (let q = 0; q < 3; q++) { const y = sh[1] + 4 + q * 8; line([sh[0] + f * 30, y], [sh[0] + f * T.thrust, y], T.w - q, T.c); } }
          else if (T.low) { ctx.beginPath(); ctx.arc(hip[0], hip[1], T.r, f > 0 ? -0.2 : Math.PI - 1.2, f > 0 ? 1.2 : Math.PI + 0.2); ctx.stroke(); }
          else for (let q = 0; q < (T.multi || 1); q++) { ctx.beginPath(); ctx.arc(sh[0], sh[1], T.r - q * 14, f > 0 ? -1.2 + q * 0.3 : Math.PI - 0.6 - q * 0.3, f > 0 ? 0.6 + q * 0.3 : Math.PI + 1.2 - q * 0.3); ctx.stroke(); }
        } else if (act && F.atk === 'kage_spin') { ctx.strokeStyle = 'rgba(200,160,255,.55)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(hip[0], hip[1] - 30, 105, 0, 7); ctx.stroke(); }
        else if (act && /^(ronin_iaido|ronin_dash|asn_blitz|asn_storm|asn_venom)$/.test(F.atk)) {
          const c = /^ronin/.test(F.atk) ? 'rgba(255,255,255,.75)' : 'rgba(150,255,160,.7)';
          line([sh[0] - f * 120, sh[1] + 6], [sh[0] + f * 150, sh[1] + 6], 3, c); line([sh[0] - f * 80, sh[1] + 18], [sh[0] + f * 110, sh[1] + 18], 1.5, c);
        }
      }
      ctx.restore();
    }
    const body = () => {
      if (!(cut & 4)) limb(sh, elB, haB, 12, 10);
      limb(hip, kneeB, footB, 17, 13);
      seg(footB, add(footB, dv(pose.bL + pose.bK + 90, 14)), 8);
      ctx.lineWidth = 24 * slim; ctx.beginPath(); ctx.moveTo(hip[0], hip[1]);
      const mid = [(hip[0] + sh[0]) / 2 + f * 3, (hip[1] + sh[1]) / 2];
      ctx.quadraticCurveTo(mid[0], mid[1], sh[0], sh[1]); ctx.stroke();
      ctx.beginPath(); ctx.arc(sh[0] - f * 1, sh[1] + 6, 15 * slim, 0, 7); ctx.fill();
      if (ch === 2) {
        ctx.beginPath(); ctx.moveTo(hip[0] - 15, hip[1] - 6); ctx.lineTo(hip[0] + 15, hip[1] - 6);
        ctx.lineTo(kneeF[0] + f * 10, kneeF[1] + 8); ctx.lineTo(kneeB[0] - f * 10, kneeB[1] + 8); ctx.closePath(); ctx.fill();
      }
      if (!(cut & 1)) { seg(sh, head, 10);
      ctx.beginPath(); ctx.arc(head[0], head[1], BL.hr, 0, 7); ctx.fill(); }
      ctx.save(); ctx.shadowBlur = 0; ctx.strokeStyle = pc; ctx.fillStyle = pc;
      if (cut & 1) { }
      else if (ch === 0) { ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(head[0], head[1], BL.hr - 1, ha - Math.PI * 0.9, ha - Math.PI * 0.1); ctx.stroke(); }
      else if (ch === 1) {
        const knot = add(head, [Math.sin(ha) * f * (BL.hr + 2) - f * 7, -Math.cos(ha) * (BL.hr + 2)]);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(knot[0], knot[1], 6, 0, 7); ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = pc; ctx.beginPath(); ctx.arc(sh[0] - f * 2, sh[1] + 4, 19, -Math.PI * 0.95, -Math.PI * 0.05); ctx.stroke();
        ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(hip[0] - 13, hip[1] - 4); ctx.lineTo(hip[0] + 13, hip[1] - 4); ctx.stroke();
      } else if (ch === 2) {
        for (let k = 0; k < 6; k++) { const a = Math.PI * (0.15 + k * 0.14); ctx.beginPath(); ctx.arc(sh[0] + Math.cos(a) * 13 * f, sh[1] - 2 + Math.sin(a) * 9, 2.6, 0, 7); ctx.fill(); }
        ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(hip[0] - 14, hip[1] - 6); ctx.lineTo(hip[0] + 14, hip[1] - 6); ctx.stroke();
      } else {
        ctx.fillStyle = col; ctx.beginPath();
        const hb = add(head, [Math.sin(ha - 0.5) * -f * 28, -Math.cos(ha - 0.5) * 16]);
        ctx.moveTo(head[0] + f * 6, head[1] - BL.hr - 1); ctx.lineTo(hb[0], hb[1]); ctx.lineTo(head[0] - f * 4, head[1] + BL.hr); ctx.closePath(); ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = pc; ctx.beginPath(); ctx.moveTo(head[0] - f * 2, head[1] + 5); ctx.lineTo(head[0] + f * 15, head[1] + 4); ctx.stroke();
      }
      ctx.restore();
      limb(hip, kneeF, footF, 17, 13);
      seg(footF, add(footF, dv(pose.fL + pose.fK + 90, 14)), 8);
      if (!(cut & 2)) { weapon();
      limb(sh, elF, haF, 12, 10);
      ctx.beginPath(); ctx.arc(haF[0], haF[1], 6, 0, 7); ctx.fill(); }
    };
    body();
    if (glow) { ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; body(); }
    if (cut) {
      ctx.save(); ctx.shadowBlur = 0; ctx.fillStyle = '#b0101a';
      const nk = add(sh, [Math.sin(ha) * f * 9, -Math.cos(ha) * 9]);
      if (cut & 1) { ctx.beginPath(); ctx.ellipse(nk[0], nk[1], 7, 5, ha, 0, 7); ctx.fill(); }
      if (cut & 6) { ctx.beginPath(); ctx.arc(sh[0], sh[1] + 2, 7, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    if (!noTag) {
      const tr = trails[idx];
      if (F.s === 'attack') {
        const A = ATK[F.atk] || {}, a0 = (A.su || 0) - 3, a1 = (A.su || 0) + (A.ac || 0) + 3;
        if (F.st >= a0 && F.st < a1) {
          const isW = /slash|iaido|blitz|shadow|dash|cross|venom|storm|flip/.test(F.atk), isK = /kick|sweep|spin|dive|crane/.test(F.atk);
          const pnt = isW ? tipP : isK ? footF : /punch|ctr|chi|palm/.test(F.atk) ? haF : null;
          if (pnt) {
            if (tr.length && (t - tr[tr.length - 1].t > 70 || tr.atk !== F.atk)) tr.length = 0;
            tr.atk = F.atk; tr.c = isW ? (fx & 8 ? '140,255,150' : WP_TR[wp]) : '255,236,214'; tr.w = isW ? (wp === 4 ? 18 : 12) : 9;
            tr.push({ x: pnt[0], y: pnt[1], t });
          }
        }
      }
      drawTrail(tr, t);
    }
    if (!noTag || F.s === 'fin') ptsOf[idx] = { head, sh, elF, haF, elB, haB, f, pc };
    ctx.save(); ctx.shadowColor = '#fff'; ctx.shadowBlur = 8; ctx.fillStyle = (fx & 1) ? '#ffb0a0' : '#fff';
    const ex = head[0] + Math.cos(ha) * f * 8 + Math.sin(ha) * f * 2, ey = head[1] - 1;
    if (F.s !== 'ko' && !(cut & 1)) { ctx.beginPath(); ctx.ellipse(ex, ey, 3.2, 1.6, 0, 0, 7); ctx.fill(); }
    ctx.restore();
    ctx.restore();
    if (noTag) return;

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
    for (const s of snaps) if (!s.fired && s.n <= rf) { s.fired = true; if (s.d.e && s.n >= rf - 30) { curMap = cleanMap(s.d.m); s.d.e.forEach(fireEvent); } }
    if (!a) a = snaps[0];
    if (!b) return unpack(a.d, null, 0);
    const u = Math.max(0, Math.min(1, (rf - a.n) / (b.n - a.n)));
    return unpack(a.d, b.d, u);
  }
  function unpack(d, d2, u) {
    const fs = d.f.map((a, i) => {
      const F = { i, x: a[0], y: a[1], f: a[2], s: a[3], st: a[4], hp: a[5], en: a[6], atk: a[7], cr: !!a[8], dir: a[9], back: !!a[10], wins: a[11], inv: a[12], combo: a[13], ch: a[14] || 0, wp: a[15] || 0, cd: a[16] || [0, 0, 0, 0], fx: a[17] || 0, hz: a[18] || 0 };
      if (d2) {
        const b = d2.f[i];
        if (Math.abs(b[0] - a[0]) < 80) { F.x += (b[0] - a[0]) * u; F.y += (b[1] - a[1]) * u; }
        if (b[3] === a[3] && b[7] === a[7] && b[4] >= a[4]) F.st = a[4] + (b[4] - a[4]) * u;
      }
      return F;
    });
    const js = d.j.map((p, k) => { const q = d2 && d2.j[k]; return { x: q && q[2] === p[2] ? p[0] + (q[0] - p[0]) * u : p[0], d: p[1], o: p[2], t: p[3] || 0 }; });
    return { m: d.m || 0, cs: d.cs || 0, p: d.p, pt: d.pt, r: d.r, tm: d.tm, rw: d.rw, mw: d.mw, f: fs, j: js };
  }

  const MAXP = 360;
  function pushP(pt) { if (particles.length >= MAXP) { const k = particles.findIndex(p => !p.limb); particles.splice(k < 0 ? 0 : k, 1); } particles.push(pt); }
  function blood(x, y, n, sp, dir) { for (let k = 0; k < n; k++) pushP({ blood: 1, x, y, vx: (Math.random() - 0.5) * sp + (dir || 0) * Math.random() * sp * 0.7, vy: -(0.15 + Math.random() * 0.85) * sp * 0.85, l: 1.6, s: 1.5 + Math.random() * 3.2, dk: Math.random() < 0.35 }); }
  function addSplat(x, s) {
    if (!fin || !fin.splats) return;
    const o = fin.splats.find(p => Math.abs(p.x - x) < 22);
    if (o) { o.w = Math.min(110, o.w + s * 0.8); return; }
    if (fin.splats.length < 40) fin.splats.push({ x, w: 6 + s * 3 });
  }
  function fireEvent(e) {
    const name = i => (lobby && lobby.players[i] && lobby.players[i].name) || ('Spieler ' + (i + 1));
    switch (e.e) {
      case 'hit': {
        sfx('hit', e.d >= 12); shake = Math.min(14, 4 + e.d * 0.6);
        for (let k = 0; k < 14 + e.d; k++) pushP({ x: e.x, y: GY - e.y, vx: (Math.random() - 0.5) * 10, vy: (Math.random() - 0.7) * 9, l: 1, c: e.ps ? (Math.random() < 0.5 ? '#9dff8a' : '#2fd04a') : Math.random() < 0.5 ? '#fff4d0' : '#ff9a3c', s: 2 + Math.random() * 3 });
        pushP({ ring: true, x: e.x, y: GY - e.y, r: 6, l: 1 });
        { const A = curS && curS.f[1 - e.i]; if (A && /slash|iaido|blitz|shadow/.test(A.atk)) pushP({ cut: 1, x: e.x, y: GY - e.y, a: (A.f > 0 ? -0.55 : 0.55) + (Math.random() - 0.5) * 0.5, l: 1, len: 80 + e.d * 4, c: WP_TR[A.wp || 0] });
          if (OPT.gore && A && e.d >= 6) blood(e.x, GY - e.y, 4 + (e.d >> 1), 7, A.f); }
        if (e.z === 1) { for (let k = 0; k < 6; k++) pushP({ x: e.x, y: GY - e.y, vx: (Math.random() - 0.5) * 5 - (curS && curS.f[e.i] ? curS.f[e.i].f * 3 : 0), vy: -2 - Math.random() * 3, l: 0.8, c: '#ffffff', s: 2.5 }); pushP({ ring: true, x: e.x, y: GY - e.y, r: 14, l: 0.7 }); shake = Math.max(shake, 9); }
        else if (e.z === 3) for (let k = 0; k < 8; k++) pushP({ x: e.x + (Math.random() - 0.5) * 30, y: GY - 4, vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 2.5, l: 0.9, c: 'rgba(190,170,140,.7)', s: 3 + Math.random() * 4 });
        if (e.c >= 1) pushP({ text: `${e.c + 1} HIEBE!`, x: e.x, y: GY - e.y - 60, l: 1.4 });
        break;
      }
      case 'blk':
        sfx('blk'); shake = 3;
        for (let k = 0; k < 8; k++) pushP({ x: e.x, y: GY - e.y, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, l: 0.7, c: '#9fd8ff', s: 2 });
        break;
      case 'sw': {
        sfx('sw', /slash/.test(e.a));
        const F = curS && curS.f[e.i];
        if (F && e.ab !== undefined) {
          const ab = (CH[F.ch] || CH[0]).ab[e.ab];
          if (ab && ab.sup && !abCut) { sfx('ab'); abCut = { i: e.i, ch: F.ch || 0, n: ab.n, t: performance.now(), dur: C.CS * TICKMS }; shake = Math.max(shake, 8); }
        }
        break;
      }
      case 'hop': {
        sfx('sw'); const F = curS && curS.f[e.i];
        if (F) for (let k = 0; k < 8; k++) pushP({ x: F.x, y: GY - 2, vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 3, l: 0.6, c: 'rgba(60,30,20,.8)', s: 3 });
        break;
      }
      case 'smoke':
        sfx('smoke');
        for (let k = 0; k < (e.big ? 22 : 12); k++) pushP({ smoke: true, x: e.x + (Math.random() - 0.5) * 50, y: GY - e.y + (Math.random() - 0.5) * 80, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 1.2, r: 12 + Math.random() * 14, l: 1 });
        break;
      case 'gb':
        sfx('clash'); shake = 12;
        pushP({ ring: true, x: e.x, y: GY - e.y, r: 14, l: 1 });
        pushP({ text: 'DECKUNG GEBROCHEN!', x: Math.max(150, Math.min(W - 150, e.x)), y: GY - e.y - 80, l: 1.5, col: '#ffb070' });
        break;
      case 'ctr':
        sfx('clash'); shake = 10;
        pushP({ ring: true, x: e.x, y: GY - e.y, r: 10, l: 1 });
        pushP({ text: 'KONTER!', x: e.x, y: GY - e.y - 70, l: 1.4, col: '#e8f4ff' });
        break;
      case 'buff': {
        sfx('buff'); const F = curS && curS.f[e.i];
        const c = e.b === 'bd' ? '#ff5a3c' : e.b === 'ba' ? '#ffcf4a' : e.b === 'bh' ? '#5dff8a' : '#7dff6a';
        if (F) for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2; pushP({ x: F.x + Math.cos(a) * 40, y: GY - F.y - 90 + Math.sin(a) * 60, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2 - 1, l: 0.9, c, s: 3 }); }
        break;
      }
      case 'orb': sfx('orb', e.t); break;
      case 'fall':
        sfx('fall'); shake = Math.max(shake, 7);
        for (let k = 0; k < 16; k++) pushP({ x: e.x + (Math.random() - 0.5) * 90, y: GY - 3, vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 3.2, l: 1.1, c: k & 1 ? 'rgba(200,180,150,.65)' : 'rgba(140,125,105,.6)', s: 3 + Math.random() * 5 });
        break;
      case 'clash': sfx('clash'); shake = 8; for (let k = 0; k < 30; k++) pushP({ x: e.x, y: GY - e.y, vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 0.5) * 14, l: 1, c: '#c58bff', s: 3 }); break;
      case 'round': lastAnnRound = e.r; announce = { txt: `RUNDE ${e.r}`, sub: e.r === 1 ? MAP_NAMES[curMap] : '', t: performance.now(), dur: 2300 }; sfx('gong'); break;
      case 'fight': announce = { txt: 'KÄMPFT!', t: performance.now(), dur: 900, col: '#ff7a2f' }; sfx('gong'); break;
      case 'ko': if (e.fin >= 0) { startFinisher(e); sfx('ko'); shake = 14; announce = null; break; } sfx('ko'); shake = 18; announce = { txt: e.why === 'time' ? 'ZEIT!' : 'K.O.!', sub: e.w >= 0 ? `${name(e.w)} gewinnt die Runde` : 'Unentschieden', t: performance.now(), dur: 2600, col: '#ff3b2f' }; break;
      case 'match': if (fin) { sfx('gong'); break; } announce = { txt: e.w < 0 ? 'UNENTSCHIEDEN' : e.w === you ? 'SIEG!' : 'NIEDERLAGE', sub: e.w < 0 ? `Kein Sieger nach ${C.MAX_ROUNDS} Runden` : `${name(e.w)} gewinnt das Match`, t: performance.now(), dur: 3000, col: e.w === you ? '#ffcf4a' : '#ff6b5b' }; break;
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
  const AB_KEYS = ['U / 1', 'I / 2', 'O / 3', 'P / 4'];
  function glyph(A, x, y) {
    ctx.beginPath();
    if (A.act === 'proj') { ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.moveTo(x - 8, y); ctx.lineTo(x - 14, y); }
    else if (A.act === 'buff') { if (A.b === 'bh') { ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y); ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7); } else { ctx.moveTo(x - 7, y + 4); ctx.lineTo(x, y - 6); ctx.lineTo(x + 7, y + 4); } }
    else if (A.act === 'tele' || A.roll) { ctx.arc(x, y, 7, 0.4, 5.6); ctx.moveTo(x + 7, y - 4); ctx.lineTo(x + 9, y + 2); }
    else if (A.ctr) { ctx.moveTo(x - 7, y - 7); ctx.lineTo(x + 7, y - 7); ctx.lineTo(x + 6, y + 2); ctx.lineTo(x, y + 8); ctx.lineTo(x - 6, y + 2); ctx.closePath(); }
    else if (A.leap) { ctx.moveTo(x - 6, y - 8); ctx.lineTo(x + 6, y + 6); ctx.lineTo(x + 6, y - 1); ctx.moveTo(x + 6, y + 6); ctx.lineTo(x - 1, y + 6); }
    else if (A.act === 'smoke') { ctx.arc(x - 3, y + 2, 5, 0, 7); ctx.moveTo(x + 9, y - 2); ctx.arc(x + 4, y - 2, 5, 0, 7); }
    else { ctx.moveTo(x - 8, y + 7); ctx.lineTo(x + 8, y - 7); }
    ctx.stroke();
  }
  function abilityIcons(F, i, flip, t) {
    const chd = CH[F.ch] || CH[0];
    for (let k = 0; k < chd.ab.length; k++) {
      const ab = chd.ab[k], A = ATK[ab.atk], x = flip ? 1240 - 34 - k * 42 : 40 + k * 42, y = 102, sz = 34;
      const cd = (F.cd[k] || 0) * 6, ready = cd <= 0 && F.en >= ab.cost;
      ctx.fillStyle = ready ? 'rgba(90,40,140,.85)' : 'rgba(30,20,40,.7)'; ctx.fillRect(x, y, sz, sz);
      ctx.strokeStyle = ready ? '#d6a8ff' : 'rgba(255,255,255,.5)'; ctx.lineWidth = ready ? 2 : 1; ctx.strokeRect(x, y, sz, sz);
      ctx.strokeStyle = ctx.fillStyle = ready ? '#fff' : '#9a8aa8'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      glyph(A, x + sz / 2, y + sz / 2);
      if (cd > 0) {
        ctx.fillStyle = 'rgba(0,0,0,.6)'; const fr = Math.min(1, cd / ab.cd);
        ctx.fillRect(x, y + sz * (1 - fr), sz, sz * fr);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(Math.ceil(cd / 60)), x + sz / 2, y + sz / 2 + 5);
      } else if (F.en < ab.cost) { ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(x, y, sz, sz); ctx.fillStyle = '#ffd36b'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'right'; ctx.fillText(String(ab.cost), x + sz - 2, y + sz - 3); }
      if (i === you && !isTouch) { ctx.fillStyle = '#ffcf9a'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(AB_KEYS[k], x + sz / 2, y + sz + 12); }
    }
  }
  const abBtns = [...document.querySelectorAll('#touch .ab')];
  let abLabelCh = -1;
  const abState = ['', '', '', ''];
  function updateAbilityButtons(F) {
    if (!isTouch || !F) return;
    const chd = CH[F.ch] || CH[0];
    if (abLabelCh !== F.ch) { abLabelCh = F.ch; abBtns.forEach((b, k) => { b.querySelector('span').textContent = chd.ab[k].s || chd.ab[k].n; }); }
    abBtns.forEach((b, k) => {
      const ab = chd.ab[k], cd = (F.cd[k] || 0) * 6, fr = cd > 0 ? Math.min(1, cd / ab.cd) : 0;
      const st = `${fr.toFixed(2)}|${F.en >= ab.cost ? 1 : 0}`;
      if (st === abState[k]) return;
      abState[k] = st;
      b.style.setProperty('--cd', fr.toFixed(2));
      b.classList.toggle('nores', F.en < ab.cost);
      b.classList.toggle('ready', fr === 0 && F.en >= ab.cost);
    });
  }
  function hud(s, t) {
    if (you >= 0) updateAbilityButtons(s.f[you]);
    const names = [0, 1].map(i => (lobby && lobby.players[i] && lobby.players[i].name) || (i === 0 ? 'Spieler 1' : 'Spieler 2'));
    for (let i = 0; i < 2; i++) {
      const F = s.f[i], flip = i === 1, x = flip ? 740 : 40;
      const fr = F.hp / C.HP;
      ghostHp[i] = Math.max(fr, ghostHp[i] - 0.004); if (ghostHp[i] < fr) ghostHp[i] = fr;
      const hc = fr > 0.5 ? ['#ffe14d', '#e8a41a'] : fr > 0.25 ? ['#ffb03b', '#e06a12'] : ['#ff5a3c', '#b8200f'];
      bar(x, 26, 500, 24, fr, ghostHp[i], flip, hc);
      const ef = F.en / 100;
      bar(flip ? 740 + 500 - 300 : 40, 58, 300, 9, ef, ef, flip, ['#c08bff', '#6a2fb0']);
      abilityIcons(F, i, flip, t);
      ctx.font = 'bold 18px "Trebuchet MS",sans-serif'; ctx.textAlign = flip ? 'right' : 'left';
      ctx.fillStyle = PCOL[i]; ctx.fillText(names[i] + (i === you ? ' (Du)' : ''), flip ? 1240 : 40, 92);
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
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineJoin = 'round'; ctx.strokeText(announce.txt, 0, 0);
    ctx.fillStyle = announce.col || '#fff'; ctx.fillText(announce.txt, 0, 0);
    if (announce.sub) { ctx.font = 'bold 30px "Trebuchet MS",sans-serif'; ctx.lineWidth = 6; ctx.strokeText(announce.sub, 0, 56); ctx.fillStyle = '#fff'; ctx.fillText(announce.sub, 0, 56); }
    ctx.restore();
  }

  function drawProj(p, now) {
    const T = PJ[p.t] || PJ[0], y = GY - T.y;
    if (p.t === 1) {
      ctx.fillStyle = 'rgba(255,140,50,.85)';
      for (let q = 0; q < 5; q++) { const x = p.x - p.d * q * 14; ctx.beginPath(); ctx.moveTo(x - 9, GY); ctx.lineTo(x + p.d * 4, GY - 42 + q * 7 + Math.sin(now / 50 + q) * 4); ctx.lineTo(x + 9, GY); ctx.fill(); }
      ctx.fillStyle = 'rgba(40,16,8,.9)';
      for (let q = 0; q < 4; q++) ctx.fillRect(p.x - p.d * q * 18 + Math.sin(now / 40 + q) * 6, GY - 10 - ((now / 6 + q * 13) % 30), 5, 5);
    } else if (p.t === 4) {
      ctx.save(); ctx.translate(p.x, y); ctx.rotate(now / 25 * p.d);
      ctx.fillStyle = '#c9c4dc'; ctx.strokeStyle = '#2a2238'; ctx.lineWidth = 1.5; ctx.beginPath();
      for (let q = 0; q < 8; q++) { const r = q % 2 ? 4 : 13, a = q * Math.PI / 4; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#2a2238'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, 7); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(180,140,255,.4)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x - p.d * 46, y); ctx.lineTo(p.x - p.d * 14, y); ctx.stroke();
    } else if (p.t === 3) {
      ctx.save(); ctx.translate(p.x, y); ctx.rotate(now / 30 * p.d);
      ctx.strokeStyle = '#d8dde8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(12, 0); ctx.stroke();
      ctx.strokeStyle = '#111'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-5, 0); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(220,230,255,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x - p.d * 50, y); ctx.lineTo(p.x - p.d * 14, y); ctx.stroke();
    } else {
      const chi = p.t === 2 || p.t === 5, r = p.t === 5 ? 46 + Math.sin(now / 70) * 4 : chi ? 28 : 36;
      const g = ctx.createRadialGradient(p.x, y, 2, p.x, y, r);
      g.addColorStop(0, chi ? '#f2fbff' : '#f6e6ff'); g.addColorStop(0.3, chi ? '#4fc3ff' : '#9b3dff'); g.addColorStop(1, chi ? 'rgba(0,80,160,0)' : 'rgba(60,0,120,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, y, r, 0, 7); ctx.fill();
      ctx.fillStyle = chi ? 'rgba(80,190,255,.22)' : 'rgba(120,40,200,.25)';
      for (let q = 1; q < 5; q++) { ctx.beginPath(); ctx.arc(p.x - p.d * q * 16, y + Math.sin(now / 60 + q) * 4, r * 0.55 - q * 3, 0, 7); ctx.fill(); }
      if (chi) { ctx.strokeStyle = 'rgba(220,245,255,.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, y, 14 + (now / 20) % 14, 0, 7); ctx.stroke(); }
    }
  }
  function statusParticles(F, dt) {
    const ch = dt / 16.7;
    if ((F.fx & 4) && Math.random() < 0.3 * ch) pushP({ text: '+', x: F.x + (Math.random() - 0.5) * 50, y: GY - F.y - 40 - Math.random() * 110, l: 0.8, col: '#7dff9a', sz: 18 });
    if ((F.fx & 16) && Math.random() < 0.3 * ch) pushP({ x: F.x + (Math.random() - 0.5) * 40, y: GY - F.y - 30 - Math.random() * 120, vx: (Math.random() - 0.5), vy: -1.5, l: 0.8, c: '#5dff6a', s: 4 });
  }

  // ---------- finisher ----------
  const FIN = { A: 650, B: 2350, C: 3050, IMP: 2630, FRZ: 170, END: 4600 };
  const FIN_NAMES = ['SCHATTEN-HINRICHTUNG', 'LETZTER SCHNITT', 'HIMMELSFAUST', 'TODESKUSS'];
  const FIN_COL = ['#b77bff', '#f4f8ff', '#5cc8ff', '#6dff7a'];
  const FIN_RGB = ['150,80,255', '255,255,255', '70,190,255', '80,255,110'];
  const WP_COL = ['#fff4d0', '#ffd08a', '#e6dcff', '#9dff8a', '#ff9a3c'];
  let fin = null, resultAt = 0;
  const finDemo = params.get('findemo');
  const cl01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const mix = (a, b, u) => a + (b - a) * u;
  const eOut = u => 1 - (1 - u) * (1 - u);
  function startFinisher(e) {
    if (!curS || !curS.f[e.fin]) return;
    const Wf = curS.f[e.fin], Lf = curS.f[1 - e.fin];
    const lx = Math.max(380, Math.min(900, Lf.x));
    const d = Wf.x < Lf.x ? 1 : Wf.x > Lf.x ? -1 : (Wf.f || 1);
    const gap = Math.max(90, Math.min(420, Math.abs(Wf.x - Lf.x)));
    fin = { gore: OPT.gore, cut: OPT.gore ? FIN_CUT[Wf.wp || 0] : 0, splats: [], t0: performance.now(), w: e.fin, d, lx, wx0: lx - d * gap, ch: Wf.ch || 0, wp: Wf.wp || 0, lch: Lf.ch || 0, lwp: Lf.wp || 0, done: {}, cx: (Wf.x + Lf.x) / 2, cy: GY - 170, flash: 0.6, last: null };
    particles.length = 0;
  }
  function finRaw(now) { return now - fin.t0; }
  function finDone(now) { return !fin || finRaw(now) >= FIN.END + FIN.FRZ; }
  function finTime(now) { const r = finRaw(now); return r > FIN.IMP + FIN.FRZ ? r - FIN.FRZ : r > FIN.IMP ? FIN.IMP : r; }
  function skipFinisher() { if (fin && !finDone(performance.now()) && finRaw(performance.now()) > 1200) { fin.done.imp = 1; fin.flash = 0; shake = 0; fin.t0 = performance.now() - FIN.END - FIN.FRZ; particles.length = 0; if (resultAt) resultAt = Math.max(resultAt - 900, performance.now() + 220); } }
  function once(k, fn) { if (!fin.done[k]) { fin.done[k] = 1; fn(); } }
  function sparks(x, y, n, c, sp) { for (let k = 0; k < n; k++) pushP({ x, y, vx: (Math.random() - 0.5) * (sp || 12), vy: (Math.random() - 0.75) * (sp || 12), l: 1, c: Math.random() < 0.5 ? '#fff' : c, s: 2 + Math.random() * 3 }); if (fin && fin.gore) blood(x, y, Math.round(n * 0.8), (sp || 12) * 0.9, fin.d); }
  const FIN_CUT = [1, 2, 1, 6, 3];
  function goreImpact(kd) {
    const P = ptsOf[1 - fin.w]; if (!P) return;
    const cut = fin.cut;
    if (cut & 1) { pushP({ limb: 'head', x: P.head[0], y: P.head[1], vx: kd * (5 + Math.random() * 4), vy: -13 - Math.random() * 4, r: 0, vr: kd * 0.32, rad: BL.hr, l: 3, pc: P.pc }); blood(P.sh[0], P.sh[1] - 10, 50, 13, kd); }
    if (cut & 2) { pushP({ limb: 'arm', x: P.elF[0], y: P.elF[1], vx: kd * (7 + Math.random() * 3), vy: -11 - Math.random() * 3, r: 0, vr: kd * 0.4, rad: 12, bend: P.f, l: 3 }); blood(P.sh[0], P.sh[1], 30, 11, kd); }
    if (cut & 4) { pushP({ limb: 'arm', x: P.elB[0], y: P.elB[1], vx: -kd * (4 + Math.random() * 3), vy: -12 - Math.random() * 3, r: 0, vr: -kd * 0.35, rad: 12, bend: -P.f, l: 3 }); blood(P.sh[0], P.sh[1], 24, 10, -kd); }
    blood(P.sh[0], P.sh[1] + 30, 40, 16, kd);
  }
  function puff(x, y, n, g, sp) { for (let k = 0; k < n; k++) pushP({ smoke: true, g, x: x + (Math.random() - 0.5) * 70, y: y + (Math.random() - 0.5) * 110, vx: (Math.random() - 0.5) * (sp || 2), vy: -Math.random() * 1.4, r: 12 + Math.random() * 16, l: 1 }); }
  function bEnd(ch) {
    const d = fin.d, lx = fin.lx;
    return ch === 0 ? { x: lx - d * 95, y: 0, f: d, ly: 0 } : ch === 2 ? { x: lx - d * 80, y: 330, f: d, ly: 290 } : { x: lx + d * 95, y: 0, f: -d, ly: 0 };
  }
  function finState(t, now) {
    const d = fin.d, lx = fin.lx, ch = fin.ch, wp = fin.wp, rgb = FIN_RGB[ch];
    const bs = lx - d * (ch === 0 ? 130 : ch === 1 ? 250 : ch === 2 ? 95 : 170);
    const sway = Math.sin(t / 95);
    const W = { x: fin.wx0, y: 0, f: d, pose: PO.idle, rot: 0, alpha: 1, glow: '' };
    const L = { x: lx, y: 0, f: -d, pose: lerpP(PO.hit, PO.idle, 0.3 + 0.25 * sway), rot: 0, alpha: 1, glow: '' };
    const ex = [], fx = [];
    const chest = () => [L.x, GY - L.y - 140];
    if (t < FIN.A) {
      const u = ease(cl01(t / FIN.A));
      W.x = mix(fin.wx0, bs, u);
      if (Math.abs(fin.wx0 - bs) > 20 && u < 1) { const p = Object.assign({}, PO.idle), s = Math.sin(t / 55); p.fL = 22 + 24 * s; p.bL = -20 - 24 * s; p.lean += 8; W.pose = p; }
    } else if (t < FIN.B) {
      const u = (t - FIN.A) / (FIN.B - FIN.A);
      W.x = bs;
      if (ch === 0) {
        if (u < 0.16) { W.pose = lerpP(PO.idle, PO.kage_smoke_s, ease(u / 0.16)); W.alpha = 1 - u / 0.16; once('k0', () => { sfx('smoke'); puff(W.x, GY - 110, 18, 0, 3); }); }
        else if (u < 0.82) {
          W.alpha = 0;
          const q = (u - 0.16) / 0.66 * 3, k = Math.min(2, Math.floor(q)), v = q - k;
          const spots = [[-d * 110, 0], [d * 110, 0], [-d * 70, 130]], sp = spots[k];
          const C0 = { x: lx + sp[0], y: sp[1] * (1 - cl01((v - 0.25) / 0.3)), f: sp[0] > 0 ? -1 : 1, pose: lerpP(PO.kage_spin_w, k === 2 ? PO.aslash0_s : PO.slash0_s, ease(cl01((v - 0.2) / 0.25))), rot: 0, alpha: v < 0.2 ? v / 0.2 : v > 0.75 ? (1 - v) / 0.25 : 1, glow: '#b070ff' };
          ex.push(C0);
          if (v > 0.45) { L.f = -C0.f; L.pose = lerpP(PO.hit, PO.down, 0.12 * k); L.x = lx - C0.f * 8 * Math.min(1, (v - 0.45) * 6); once('kh' + k, () => { sfx('hit', true); shake = 10; const c = chest(); sparks(c[0], c[1], 26, '#c58bff'); pushP({ ring: true, x: c[0], y: c[1], r: 8, l: 1 }); fin.flash = 0.25; }); }
          if (v < 0.25) once('ks' + k, () => { sfx('sw', true); puff(C0.x, GY - C0.y - 100, 5, 0, 1); });
        } else { const v = (u - 0.82) / 0.18; W.x = lx - d * 95; W.alpha = cl01(v * 2); W.y = 160 * (1 - ease(v)); W.pose = v < 0.7 ? PO.jump : PO.land; W.glow = '#b070ff'; once('k3', () => puff(W.x, GY - 260, 8, 0, 1)); }
      } else if (ch === 1) {
        if (u < 0.38) { const v = u / 0.38; W.pose = lerpP(PO.idle, PO.ronin_iaido_w, ease(cl01(v * 1.6))); W.glow = v > 0.3 ? '#ffffff' : ''; once('r0', () => sfx('buff')); if (Math.random() < 0.4) pushP({ x: W.x + (Math.random() - 0.5) * 60, y: GY - Math.random() * 200, vx: 0, vy: -2.5, l: 0.6, c: '#fff', s: 2 }); }
        else if (u < 0.5) {
          const v = (u - 0.38) / 0.12; W.x = mix(bs, lx + d * 230, ease(v)); W.pose = PO.ronin_iaido_s; W.glow = '#fff';
          for (let g = 1; g <= 4; g++) ex.push({ x: mix(bs, lx + d * 230, ease(Math.max(0, v - g * 0.09))), y: 0, f: d, pose: PO.ronin_iaido_s, rot: 0, alpha: 0.32 - g * 0.06, glow: '#fff' });
          once('r1', () => { sfx('sw', true); sfx('clash'); fin.flash = 0.7; shake = 8; fin.dash = t; });
        } else if (u < 0.88) { W.x = lx + d * 230; W.pose = lerpP(PO.ronin_iaido_s, PO.ronin_ctr_w, ease(cl01((u - 0.5) / 0.25))); L.pose = PO.hit; fx.push('cuts'); }
        else { const v = (u - 0.88) / 0.12; W.f = -d; W.x = mix(lx + d * 230, lx + d * 95, ease(v)); W.pose = PO.ronin_ctr_w; L.pose = PO.hit; fx.push('cuts'); }
        if (u > 0.5) once('r2', () => { const c = chest(); sparks(c[0], c[1], 30, '#ffffff', 16); shake = 14; sfx('hit', true); });
      } else if (ch === 2) {
        W.glow = '#4fc3ff';
        if (u < 0.5) {
          const n = Math.floor(u / 0.0625), seq = [PO.punch_s, PO.kick_s, PO.punch_w, PO.slash2_s];
          W.pose = lerpP(seq[(n + 3) % 4], seq[n % 4], ease(cl01((u % 0.0625) / 0.03)));
          ex.push({ x: W.x - d * 6, y: 0, f: d, pose: seq[(n + 1) % 4], rot: 0, alpha: 0.28, glow: '#4fc3ff' }, { x: W.x + d * 8, y: 0, f: d, pose: seq[(n + 2) % 4], rot: 0, alpha: 0.2, glow: '#4fc3ff' });
          L.x = lx + d * (n % 2 ? 7 : -3); L.pose = PO.hit;
          once('m' + n, () => { const c = chest(); sfx('hit', n % 2 === 0); shake = 5; sparks(c[0] - d * 20, c[1] + (n % 3 - 1) * 30, 12, '#4fc3ff', 9); });
        } else if (u < 0.62) {
          const v = (u - 0.5) / 0.12; W.pose = Object.assign({}, PO.punch_s, { fA: 172, fE: 4, lean: -10, head: 10 }); L.y = 290 * eOut(v); L.pose = PO.hit; L.rot = -d * 0.5 * v;
          once('m9', () => { sfx('clash'); sfx('orb', 2); shake = 14; fin.flash = 0.4; const c = chest(); sparks(c[0], c[1] + 40, 34, '#4fc3ff', 14); pushP({ ring: true, x: c[0], y: GY - 40, r: 10, l: 1 }); });
        } else {
          const v = (u - 0.62) / 0.38; L.y = 290 + 12 * Math.sin(t / 120); L.pose = PO.hit; L.rot = -d * 0.5;
          W.y = 330 * eOut(v); W.x = mix(bs, lx - d * 80, v); W.pose = v < 0.85 ? PO.tuck : PO.jump; W.rot = v < 0.85 ? -d * Math.PI * 2 * ease(v / 0.85) : 0;
          once('mj', () => sfx('sw', true));
        }
      } else {
        W.glow = u > 0.3 ? '#5dff6a' : '';
        if (u < 0.3) { const v = u / 0.3; W.x = mix(bs, lx + d * 110, ease(v)); W.y = 40 * Math.sin(Math.PI * v); W.pose = PO.tuck; W.rot = d * Math.PI * 4 * ease(v); once('a0', () => sfx('sw', true)); }
        else if (u < 0.55) { W.x = lx + d * 110; W.f = -d; W.pose = PO.asn_poison_s; L.pose = lerpP(PO.hit, PO.crouch, 0.45); L.glow = '#5dff6a'; once('a1', () => { sfx('smoke'); puff(lx, GY - 120, 22, 1, 2.5); }); }
        else if (u < 0.85) {
          const v = (u - 0.55) / 0.3, k = Math.min(2, Math.floor(v * 3)), kv = v * 3 - k;
          W.x = lx + d * 110; W.f = -d; W.pose = lerpP(PO.asn_knife_w, PO.asn_knife_s, ease(cl01(kv / 0.35))); L.pose = lerpP(PO.hit, PO.crouch, 0.45); L.glow = '#5dff6a';
          if (kv < 0.5) fx.push(['knife', mix(W.x - d * 40, lx + d * 10, kv / 0.5), GY - 150 + k * 22]);
          else once('ah' + k, () => { sfx('hit'); shake = 7; sparks(lx + d * 10, GY - 150 + k * 22, 16, '#5dff6a'); });
        } else { W.x = lx + d * 110 - d * 15 * ease((u - 0.85) / 0.15); W.f = -d; W.pose = PO.asn_blitz_w; L.pose = lerpP(PO.hit, PO.crouch, 0.45); L.glow = '#5dff6a'; }
      }
    } else {
      const e = bEnd(ch), uC = cl01((t - FIN.B) / (FIN.C - FIN.B)), ui = (FIN.IMP - FIN.B) / (FIN.C - FIN.B), kd = e.f;
      const pre = cl01(uC / ui), wind = cl01(uC / (ui * 0.75)), strike = cl01((uC - ui * 0.75) / (ui * 0.25));
      W.x = e.x; W.f = e.f; W.y = e.y * (1 - ease(pre)); W.glow = FIN_COL[ch];
      const Pw = PO['slash' + wp + '_w'], Ps = PO['slash' + wp + '_s'];
      W.pose = lerpP(lerpP(PO.idle, Pw, ease(wind)), Ps, ease(strike));
      if (wp === 1 && uC > ui * 0.3 && uC < ui) W.pose = Math.floor(uC / 0.045) % 2 ? Pw : Ps;
      if (wp === 2) W.x += kd * 70 * ease(strike);
      if (wp === 3) { W.rot = kd * Math.PI * 4 * ease(cl01((uC - 0.08) / (ui - 0.08))); W.pose = PO.slash3_s; }
      if (wp === 4 && uC < ui) W.y = Math.max(W.y, 150 * Math.sin(Math.PI * pre));
      const ly0 = e.ly * (1 - ease(pre));
      L.y = ly0; L.f = -kd; L.x = lx; L.pose = e.ly ? PO.hit : L.pose;
      if (wp === 1 && uC < ui) [0.45, 0.7].forEach((q, n) => { if (uC > ui * q) once('nh' + n, () => { const c = chest(); sfx('hit'); shake = 9; sparks(c[0], c[1], 14, WP_COL[1]); pushP({ ring: true, x: c[0], y: c[1], r: 6, l: 1 }); }); });
      if (uC < ui && uC > ui * 0.5) once('ws', () => sfx('sw', true));
      if (t >= FIN.IMP && (t < FIN.END || fin.done.imp)) {
        once('imp', () => {
          const c = chest(); sfx('ko'); sfx('hit', true); if (wp === 4) sfx('orb', 1);
          shake = wp === 4 ? 36 : 26; fin.flash = 1;
          sparks(c[0], c[1], 60, WP_COL[wp], wp === 4 ? 22 : 18);
          pushP({ ring: true, x: c[0], y: c[1], r: 10, l: 1 }); pushP({ ring: true, x: c[0], y: c[1], r: 30, l: 0.8 });
          if (wp === 4) for (let k = 0; k < 26; k++) pushP({ x: lx + (Math.random() - 0.5) * 160, y: GY - 4, vx: (Math.random() - 0.5) * 14, vy: -4 - Math.random() * 12, l: 1.2, c: Math.random() < 0.5 ? '#3a2416' : '#5a3a22', s: 4 + Math.random() * 6 });
          if (wp === 3) puff(lx, GY - 140, 10, 1, 4);
          if (fin.gore) goreImpact(kd);
        });
        const tau = t - FIN.IMP;
        L.y = 0; L.pose = PO.hit;
        if (wp === 0) { const v = cl01((tau - 380) / 520); L.pose = lerpP(PO.hit, PO.down, ease(v)); L.x = lx + kd * 30 * v; }
        else if (wp === 1) { const v = cl01(tau / 800); L.x = lx + kd * 280 * eOut(v); L.y = 130 * Math.sin(Math.PI * v); L.rot = v < 1 ? kd * Math.PI * 2 * v : 0; L.pose = v < 1 ? PO.tuck : PO.down; }
        else if (wp === 2) { const v = cl01(tau / 950); L.x = lx + kd * 420 * eOut(v); L.y = 100 * Math.sin(Math.PI * v); L.rot = v < 1 ? kd * tau / 200 : 0; L.pose = v < 1 ? PO.hit : PO.down; }
        else if (wp === 3) { const v = cl01(tau / 1000); L.x = lx + kd * 140 * v; L.y = 230 * Math.sin(Math.PI * v); L.rot = v < 1 ? kd * Math.PI * 3 * eOut(v) : 0; L.pose = v < 1 ? PO.hit : PO.down; }
        else { L.pose = PO.down; L.y = 46 * Math.abs(Math.sin(tau / 110)) * Math.exp(-tau / 260); L.x = lx + kd * 20; }
        if (L.rot && Math.abs(L.x - lx) > 1) L.x = Math.max(C.L - 40, Math.min(C.R + 40, L.x));
        const wv = cl01((tau - 650) / 450);
        if (wv > 0) { W.pose = lerpP(W.pose, Object.assign({}, PO.win, { fA: 168 + Math.sin(now / 160) * 6 }), ease(wv)); W.rot = 0; }
        if (fin.gore && tau < 1600 && ptsOf[1 - fin.w] && Math.random() < 0.85) { const P = ptsOf[1 - fin.w], q = 1 - tau / 1600; for (let k = 0; k < 2; k++) pushP({ blood: 1, x: P.sh[0], y: P.sh[1] - 6, vx: kd * Math.random() * 4 * q + (Math.random() - 0.5) * 2, vy: -(3 + Math.random() * 7) * q, l: 1.2, s: 1.5 + Math.random() * 2.5, dk: Math.random() < 0.3 }); }
        const dv = fin.gore ? 0 : cl01((tau - 1000) / 750);
        L.alpha = 1 - dv; L.glow = dv > 0 ? 'rgba(' + rgb + ',1)' : L.glow;
        if (dv > 0 && dv < 1 && Math.random() < 0.7) { pushP({ smoke: true, x: L.x + (Math.random() - 0.5) * 80, y: GY - L.y - Math.random() * 140, vx: (Math.random() - 0.5), vy: -1.6 - Math.random(), r: 8 + Math.random() * 10, l: 1 }); pushP({ x: L.x + (Math.random() - 0.5) * 70, y: GY - L.y - Math.random() * 150, vx: 0, vy: -2.5, l: 0.8, c: FIN_COL[ch], s: 3 }); }
        fx.push('blow');
      }
    }
    return { W, L, ex, fx };
  }
  function drawFinisher(now, dt) {
    const t = finTime(now), raw = finRaw(now), st = finState(t, now), ch = fin.ch, wp = fin.wp, rgb = FIN_RGB[ch];
    const { W: Wa, L: La } = st;
    fin.last = st;
    const tcx = Math.max(420, Math.min(860, (Wa.x + La.x) / 2)), tcy = GY - 170 - Math.min(110, Math.max(Wa.y, La.y) * 0.4);
    const kk = 1 - Math.pow(0.88, dt / 16.7);
    fin.cx += (tcx - fin.cx) * kk; fin.cy += (tcy - fin.cy) * kk;
    let z = t < FIN.A ? mix(1, 1.32, ease(t / FIN.A)) : t < FIN.B ? mix(1.32, 1.48, (t - FIN.A) / (FIN.B - FIN.A)) : t < FIN.IMP ? mix(1.48, 1.62, (t - FIN.B) / (FIN.IMP - FIN.B)) : mix(1.62, 1.22, ease(cl01((t - FIN.IMP) / 1400)));
    if (raw >= FIN.IMP) z += 0.28 * Math.exp(-(raw - FIN.IMP) / 220);
    const yaw = (0.36 * Math.sin(t / 1000 + 0.6) + (t > FIN.IMP ? 0.24 * ease(cl01((t - FIN.IMP) / 1300)) : 0)) * fin.d, cy = Math.cos(yaw);
    // background with parallax depth
    ctx.save();
    const zb = 1 + (z - 1) * 0.35;
    ctx.translate(640, 360); ctx.scale(zb * (0.97 + 0.03 * cy), zb); ctx.translate(-640 - (fin.cx - 640) * 0.12 - yaw * 120, -360 - (fin.cy - (GY - 170)) * 0.1);
    ctx.drawImage(bg, -40, -20, W + 80, H + 40);
    ctx.restore();
    ctx.fillStyle = `rgba(6,2,10,${0.35 + 0.25 * cl01(t / 900)})`; ctx.fillRect(0, 0, W, H);
    // world camera
    ctx.save();
    ctx.translate(640, 390);
    ctx.transform(z * cy, 0, z * Math.sin(yaw) * 0.16, z, 0, 0);
    ctx.translate(-fin.cx, -fin.cy);
    const spot = ctx.createRadialGradient(La.x, GY - 120, 10, La.x, GY - 120, 460);
    spot.addColorStop(0, `rgba(${rgb},${0.22 + 0.12 * Math.sin(now / 200)})`); spot.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = spot; ctx.fillRect(La.x - 470, GY - 600, 940, 720);
    ctx.strokeStyle = `rgba(${rgb},.13)`; ctx.lineWidth = 1.5;
    for (let q = -7; q <= 7; q++) { ctx.beginPath(); ctx.moveTo(La.x + q * 50 + yaw * 260, GY - 26); ctx.lineTo(La.x + q * 170 - yaw * 240, GY + 150); ctx.stroke(); }
    [GY - 12, GY + 14, GY + 52, GY + 110].forEach((y, q) => { const hw = 380 + q * 260; ctx.beginPath(); ctx.moveTo(La.x - hw, y); ctx.lineTo(La.x + hw, y); ctx.stroke(); });
    if (fin.splats) for (const p of fin.splats) { ctx.fillStyle = 'rgba(80,2,8,.92)'; ctx.beginPath(); ctx.ellipse(p.x, GY + 3, p.w, p.w * 0.16, 0, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(190,30,40,.35)'; ctx.beginPath(); ctx.ellipse(p.x - p.w * 0.2, GY + 2, p.w * 0.4, p.w * 0.05, 0, 0, 7); ctx.fill(); }
    // perspective floor rings
    ctx.strokeStyle = `rgba(${rgb},.35)`; ctx.lineWidth = 2;
    for (let k = 0; k < 3; k++) { const r = 80 + k * 70 + ((now / 12) % 70); ctx.globalAlpha = 1 - r / 300; ctx.beginPath(); ctx.ellipse(La.x, GY + 2, r, r * 0.18, 0, 0, 7); ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (t >= FIN.IMP && wp === 4) { const r = (t - FIN.IMP) * 0.9; ctx.strokeStyle = `rgba(255,150,60,${cl01(1 - r / 700)})`; ctx.lineWidth = 10; ctx.beginPath(); ctx.ellipse(fin.lx, GY + 2, r, r * 0.16, 0, 0, 7); ctx.stroke(); ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(fin.lx, GY + 2, r * 0.6, r * 0.1, 0, 0, 7); ctx.stroke(); }
    const drawA = (A, idx) => {
      if (A.alpha <= 0.01) return;
      ctx.save(); ctx.globalAlpha = A.alpha;
      drawFighter({ i: idx, x: A.x, y: A.y, f: A.f, s: 'fin', st: 0, ch: idx === fin.w ? fin.ch : fin.lch, wp: idx === fin.w ? fin.wp : fin.lwp, fx: 0, inv: 0, rot: A.rot, glow: A.glow, cut: A === La && fin.done.imp ? fin.cut : 0 }, A.pose, idx, idx === you, '', now, true);
      ctx.restore();
    };
    drawA(La, 1 - fin.w);
    for (const E of st.ex) drawA(E, fin.w);
    drawA(Wa, fin.w);
    drawParticles(dt);
    // effect overlays in world space
    for (const f of st.fx) {
      if (f === 'cuts') {
        const v = cl01((t - FIN.A - (FIN.B - FIN.A) * 0.5) / 400), cx = La.x, cyy = GY - 130;
        ctx.save(); ctx.shadowColor = '#fff'; ctx.shadowBlur = 16; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineCap = 'round';
        [[-1, -1, 1, 1], [-1, 1, 1, -1], [-1.3, 0.1, 1.3, -0.1]].forEach((c, k) => { const q = cl01(v * 3 - k); if (q <= 0) return; ctx.lineWidth = 4 - k; ctx.beginPath(); ctx.moveTo(cx + c[0] * 70, cyy + c[1] * 70); ctx.lineTo(cx + mix(c[0], c[2], q) * 70, cyy + mix(c[1], c[3], q) * 70); ctx.stroke(); });
        ctx.restore();
      } else if (Array.isArray(f) && f[0] === 'knife') {
        ctx.save(); ctx.translate(f[1], f[2]); ctx.strokeStyle = '#d8ffd8'; ctx.lineWidth = 3; ctx.shadowColor = '#5dff6a'; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.stroke(); ctx.strokeStyle = 'rgba(120,255,140,.45)'; ctx.beginPath(); ctx.moveTo(fin.d * 14, 0); ctx.lineTo(fin.d * 70, 0); ctx.stroke(); ctx.restore();
      } else if (f === 'blow') {
        const tau = t - FIN.IMP, a = cl01(1 - tau / 650);
        if (a > 0) {
          const kd = bEnd(ch).f, cx = fin.lx, cyy = GY - 140;
          ctx.save(); ctx.lineCap = 'round'; ctx.shadowColor = WP_COL[wp]; ctx.shadowBlur = 24; ctx.strokeStyle = WP_COL[wp]; ctx.globalAlpha = a;
          if (wp === 0) { ctx.lineWidth = 12 * a + 2; ctx.beginPath(); ctx.arc(cx - kd * 90, cyy + 10, 190, kd > 0 ? -0.9 : Math.PI - 0.5, kd > 0 ? 0.5 : Math.PI + 0.9); ctx.stroke(); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx - 420, cyy + 40); ctx.lineTo(cx + 420, cyy - 40); ctx.stroke(); }
          else if (wp === 1) for (let q = 0; q < 3; q++) { ctx.lineWidth = 6 - q; ctx.beginPath(); ctx.arc(cx, cyy + (q - 1) * 30, 40 + tau * 0.25 + q * 18, 0, 7); ctx.stroke(); }
          else if (wp === 2) for (let q = 0; q < 6; q++) { const y = cyy - 50 + q * 22; ctx.lineWidth = 5 - q * 0.6; ctx.beginPath(); ctx.moveTo(cx - kd * 120, y); ctx.lineTo(cx + kd * (260 + tau * 0.8), y); ctx.stroke(); }
          else if (wp === 3) for (let q = 0; q < 3; q++) { ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cx, cyy, 70 + q * 34 + tau * 0.1, now / 60 + q * 2, now / 60 + q * 2 + 2.6); ctx.stroke(); }
          else { ctx.lineWidth = 8; for (let q = 0; q < 8; q++) { const an = -Math.PI / 2 + (q - 3.5) * 0.32; ctx.beginPath(); ctx.moveTo(cx + Math.cos(an) * 30, GY + Math.sin(an) * 30); ctx.lineTo(cx + Math.cos(an) * (90 + tau * 0.6), GY + Math.sin(an) * (90 + tau * 0.6)); ctx.stroke(); } }
          ctx.restore();
        }
      }
    }
    ctx.restore();
  }
  function finOverlay(now) {
    ctx.lineJoin = 'round';
    const t = finTime(now), raw = finRaw(now), ch = fin.ch;
    // speed lines around impact / dash
    const sl = t >= FIN.IMP - 120 && raw < FIN.IMP + FIN.FRZ + 380 ? 1 : fin.dash && t - fin.dash < 260 ? 0.7 : 0;
    if (sl) {
      ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 2;
      for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2 + (k * 7.3 % 1), r0 = 260 + (k * 37 % 90); ctx.beginPath(); ctx.moveTo(640 + Math.cos(a) * r0, 360 + Math.sin(a) * r0 * 0.7); ctx.lineTo(640 + Math.cos(a) * 900, 360 + Math.sin(a) * 630); ctx.stroke(); }
      ctx.restore();
    }
    if (fin.flash > 0.01) { ctx.fillStyle = `rgba(255,255,255,${fin.flash * 0.85})`; ctx.fillRect(0, 0, W, H); fin.flash *= 0.86; }
    const bh = 78 * ease(cl01(raw / 450));
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh);
    const name = (lobby && lobby.players[fin.w] && lobby.players[fin.w].name) || ('Spieler ' + (fin.w + 1));
    if (t < FIN.IMP && raw > 250) {
      ctx.save(); ctx.globalAlpha = cl01((raw - 250) / 300) * cl01((FIN.IMP - t) / 200);
      ctx.textAlign = 'center'; ctx.font = 'bold 30px "Trebuchet MS",sans-serif'; ctx.fillStyle = FIN_COL[ch]; ctx.lineWidth = 6; ctx.strokeStyle = '#000';
      const tx = `${name}: ${FIN_NAMES[ch]}`; ctx.strokeText(tx, 640, bh + 42); ctx.fillText(tx, 640, bh + 42); ctx.restore();
    }
    if (raw >= FIN.IMP) {
      const e = raw - FIN.IMP, sc = e < 160 ? 2.6 - 1.6 * (e / 160) : 1 + 0.03 * Math.sin(e / 90);
      ctx.save(); ctx.lineJoin = 'round'; ctx.translate(640, 175); ctx.rotate(-0.05); ctx.scale(sc, sc);
      ctx.textAlign = 'center'; ctx.font = 'bold 120px "Trebuchet MS",sans-serif';
      ctx.lineWidth = 14; ctx.strokeStyle = '#000'; ctx.strokeText('FINISH!', 0, 0);
      const g = ctx.createLinearGradient(0, -100, 0, 10); g.addColorStop(0, '#fff'); g.addColorStop(0.5, FIN_COL[ch]); g.addColorStop(1, '#ff3b2f');
      ctx.fillStyle = g; ctx.shadowColor = FIN_COL[ch]; ctx.shadowBlur = 30; ctx.fillText('FINISH!', 0, 0);
      ctx.restore();
      if (e > 350) {
        ctx.save(); ctx.globalAlpha = cl01((e - 350) / 300); ctx.textAlign = 'center';
        ctx.font = 'bold 30px "Trebuchet MS",sans-serif'; ctx.lineWidth = 6; ctx.strokeStyle = '#000';
        const s1 = `${FIN_NAMES[ch]} · ${(WP[fin.wp] || WP[0]).name.toUpperCase()}`; ctx.strokeText(s1, 640, 228); ctx.fillStyle = '#fff'; ctx.fillText(s1, 640, 228);
        const s2 = fin.w === you ? 'SIEG!' : you >= 0 ? 'NIEDERLAGE' : '';
        ctx.font = 'bold 26px "Trebuchet MS",sans-serif'; const s3 = `${s2}${s2 ? ' · ' : ''}${name} gewinnt das Match`;
        ctx.strokeText(s3, 640, 260); ctx.fillStyle = fin.w === you ? '#ffcf4a' : '#ff6b5b'; ctx.fillText(s3, 640, 260);
        ctx.restore();
      }
    }
    if (raw > 1200 && !finDone(now)) { ctx.textAlign = 'center'; ctx.font = '15px sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillText(isTouch ? 'Tippen zum Überspringen' : 'Klicken oder Taste zum Überspringen', 640, H - bh / 2 + 5); }
  }

  function drawParticles(dt) {
    particles = particles.filter(pt => (pt.l -= dt / 1000 * (pt.text ? 0.8 : pt.smoke ? 1.1 : pt.limb ? 0.3 : pt.blood ? 0.9 : pt.cut ? 3 : 2.2)) > 0);
    for (const pt of particles) {
      if (pt.blood) {
        pt.x += pt.vx * dt / 16; pt.y += pt.vy * dt / 16; pt.vy += 0.55 * dt / 16;
        if (pt.y >= GY + 2) { addSplat(pt.x, pt.s); pt.l = 0; continue; }
        const sp = Math.hypot(pt.vx, pt.vy);
        ctx.fillStyle = pt.dk ? '#5e0307' : '#a8101a'; ctx.globalAlpha = Math.min(1, pt.l);
        ctx.beginPath(); ctx.ellipse(pt.x, pt.y, pt.s * (1 + Math.min(2, sp * 0.12)), pt.s, Math.atan2(pt.vy, pt.vx), 0, 7); ctx.fill(); ctx.globalAlpha = 1;
        continue;
      }
      if (pt.limb) {
        pt.x += pt.vx * dt / 16; pt.y += pt.vy * dt / 16; pt.vy += 0.6 * dt / 16; pt.r += pt.vr * dt / 16;
        if (pt.x < C.L - 60 || pt.x > C.R + 60) { pt.vx *= -0.5; pt.x = Math.max(C.L - 60, Math.min(C.R + 60, pt.x)); }
        if (pt.y > GY - pt.rad) { pt.y = GY - pt.rad; if (pt.vy > 2) { pt.vy *= -0.3; blood(pt.x, GY - 4, 5, 5); } else pt.vy = 0; pt.vx *= 0.72; pt.vr *= 0.55; }
        if (Math.abs(pt.vx) + Math.abs(pt.vy) > 2 && Math.random() < 0.6) pushP({ blood: 1, x: pt.x, y: pt.y, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 2, l: 1, s: 1.5 + Math.random() * 2 });
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(pt.r); ctx.fillStyle = '#060507'; ctx.strokeStyle = '#060507'; ctx.lineCap = 'round';
        if (pt.limb === 'head') {
          ctx.beginPath(); ctx.arc(0, 0, BL.hr, 0, 7); ctx.fill();
          ctx.strokeStyle = pt.pc; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, 0, BL.hr - 1, -Math.PI * 0.9, -Math.PI * 0.1); ctx.stroke();
          ctx.fillStyle = '#b0101a'; ctx.beginPath(); ctx.ellipse(0, BL.hr - 2, 8, 4, 0, 0, 7); ctx.fill();
        } else {
          ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(0, -BL.ua / 2); ctx.lineTo(0, BL.ua / 2); ctx.stroke();
          ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, BL.ua / 2); ctx.lineTo(pt.bend * 16, BL.ua / 2 + BL.fa * 0.9); ctx.stroke();
          ctx.beginPath(); ctx.arc(pt.bend * 16, BL.ua / 2 + BL.fa * 0.9, 6, 0, 7); ctx.fill();
          ctx.fillStyle = '#b0101a'; ctx.beginPath(); ctx.arc(0, -BL.ua / 2, 6.5, 0, 7); ctx.fill();
        }
        ctx.restore();
        continue;
      }
      if (pt.cut) {
        const len = pt.len * Math.min(1, (1 - pt.l) * 7 + 0.2), w = 1 + 5 * pt.l;
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(pt.a); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(${pt.c},${Math.min(1, pt.l * 1.2)})`;
        ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.quadraticCurveTo(0, -w, len / 2, 0); ctx.quadraticCurveTo(0, w, -len / 2, 0); ctx.fill();
        ctx.restore();
        continue;
      }
      if (pt.ring) { pt.r += dt * 0.25; ctx.strokeStyle = `rgba(255,240,210,${pt.l})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.stroke(); }
      else if (pt.text) { pt.y -= dt * 0.03; ctx.font = `bold ${pt.sz || 26}px "Trebuchet MS",sans-serif`; ctx.textAlign = 'center'; ctx.globalAlpha = Math.min(1, pt.l); ctx.lineWidth = 5; ctx.strokeStyle = '#000'; ctx.strokeText(pt.text, pt.x, pt.y); ctx.fillStyle = pt.col || '#ffcf4a'; ctx.fillText(pt.text, pt.x, pt.y); ctx.globalAlpha = 1; }
      else if (pt.smoke) { pt.x += pt.vx * dt / 16; pt.y += pt.vy * dt / 16; pt.r += dt * 0.02; ctx.fillStyle = pt.g ? `rgba(60,190,80,${Math.min(0.4, pt.l * 0.4)})` : `rgba(70,62,72,${Math.min(0.7, pt.l * 0.7)})`; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill(); }
      else { pt.x += pt.vx * dt / 16; pt.y += pt.vy * dt / 16; pt.vy += 0.4 * dt / 16; ctx.fillStyle = pt.c; ctx.globalAlpha = Math.min(1, pt.l); ctx.fillRect(pt.x, pt.y, pt.s, pt.s); ctx.globalAlpha = 1; }
    }
  }
  // ---------- ability cutscene ----------
  const CUT_COL = ['178,140,255', '255,90,74', '255,194,74', '93,255,106'];
  let abCut = null, cutDone = false, camZ = 1.2, camX = 640;
  const dispV = [null, null];
  function springPose(i, tp, dt, K, D) {
    if (!disp[i] || !dispV[i]) { disp[i] = Object.assign({}, tp); dispV[i] = {}; for (const k of KEYS) dispV[i][k] = 0; return; }
    const x = disp[i], v = dispV[i], h = Math.min(3, dt / 16.7), n = Math.max(1, Math.ceil(h)), hh = h / n;
    for (let j = 0; j < n; j++) for (const k of KEYS) { v[k] += ((tp[k] - x[k]) * K - v[k] * D) * hh; x[k] += v[k] * hh; }
  }
  const glowCache = {};
  function cutGlow(ch) {
    if (glowCache[ch]) return glowCache[ch];
    const c = document.createElement('canvas'); c.width = c.height = 480;
    const x = c.getContext('2d'), col = CUT_COL[ch] || CUT_COL[0], g = x.createRadialGradient(240, 240, 10, 240, 240, 230);
    g.addColorStop(0, `rgba(${col},0.55)`); g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 480, 480);
    return (glowCache[ch] = c);
  }
  const cutEnv = u => u < 0.18 ? ease(u / 0.18) : u > 0.82 ? ease((1 - u) / 0.18) : 1;
  function cutU(now, dt) {
    if (!abCut) return -1;
    if ((lobby && lobby.paused) || !pauseMenu.classList.contains('hidden')) abCut.t += dt;
    const u = (now - abCut.t) / abCut.dur;
    if (u >= 1) { abCut = null; cutDone = true; return -1; }
    return Math.max(0, u);
  }
  function drawCutBg(F, u, e, now) {
    const col = CUT_COL[abCut.ch] || CUT_COL[0], cx = F.x, cy = GY - F.y - 110;
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${0.6 * e})`; ctx.fillRect(-80, -80, W + 160, H + 160);
    ctx.globalAlpha = e; ctx.drawImage(cutGlow(abCut.ch), cx - 240, cy - 240); ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(${col},${0.32 * e})`; ctx.lineWidth = 4; ctx.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2 + now / 900, r0 = 150 + ((k * 37 + now * 0.9) % 120), r1 = r0 + 260 + (k % 3) * 90;
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    }
    ctx.stroke();
    ctx.restore();
  }
  function drawCutOverlay(F, u, e, now) {
    const col = CUT_COL[abCut.ch] || CUT_COL[0], chd = CH[abCut.ch] || CH[0], dir = F.x < 640 ? 1 : -1;
    ctx.save();
    if (u < 0.1) { ctx.fillStyle = `rgba(255,255,255,${(0.1 - u) / 0.1 * 0.55})`; ctx.fillRect(0, 0, W, H); }
    const bh = 70 * e;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh);
    ctx.globalAlpha = e;
    const ex = 640 - dir * 330, rr = 120 + 30 * ease(Math.min(1, u / 0.3));
    ctx.strokeStyle = `rgba(${col},0.35)`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(ex, 300, rr, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(ex, 300, rr * 0.78, now / 300, now / 300 + Math.PI * 1.5); ctx.stroke();
    const sl = 1 - ease(Math.min(1, u / 0.22)), ox = -dir * 760 * sl, y0 = isTouch ? 160 : 470;
    ctx.translate(ox, 0);
    const gr = ctx.createLinearGradient(dir > 0 ? 0 : W, 0, dir > 0 ? W : 0, 0);
    gr.addColorStop(0, `rgba(${col},0.95)`); gr.addColorStop(0.55, `rgba(${col},0.55)`); gr.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = gr; ctx.beginPath();
    ctx.moveTo(dir > 0 ? -40 : W + 40, y0); ctx.lineTo(dir > 0 ? 900 : W - 900, y0); ctx.lineTo(dir > 0 ? 840 : W - 840, y0 + 92); ctx.lineTo(dir > 0 ? -40 : W + 40, y0 + 92); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(dir > 0 ? -40 : W - 900, y0 - 4, 940, 3);
    ctx.textAlign = dir > 0 ? 'left' : 'right'; ctx.textBaseline = 'alphabetic';
    const tx = dir > 0 ? 70 : W - 70;
    ctx.font = 'bold 22px "Trebuchet MS",sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillText(chd.name.toUpperCase() + ' · ' + chd.role, tx, y0 + 28);
    ctx.font = 'italic bold 52px "Trebuchet MS",sans-serif'; ctx.lineWidth = 6; ctx.strokeStyle = `rgba(${col},0.9)`; ctx.fillStyle = '#fff';
    const nx = tx + dir * 12 * Math.sin(now / 60) * (u < 0.3 ? 1 : 0), nt = abCut.n.toUpperCase() + '!';
    ctx.strokeText(nt, nx, y0 + 80); ctx.fillText(nt, nx, y0 + 80);
    ctx.restore();
  }
  // ---------- main loop ----------
  const preview = S.newGame();
  let curS = null;
  let lastNow = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(50, now - lastNow); lastNow = now;
    let s = sample(now);
    if (!s) { S.step(preview); s = unpack(S.pack(preview), null, 0); }
    curS = s;
    if (!s.cs) cutDone = false;
    if (!abCut && !cutDone && s.cs > 0 && s.p === 'fight') {
      const supOf = F => (CH[F.ch] || CH[0]).ab.find(a => a.sup);
      const ci = s.f.findIndex(F => F.s === 'attack' && supOf(F).atk === F.atk);
      if (ci >= 0) abCut = { i: ci, ch: s.f[ci].ch || 0, n: supOf(s.f[ci]).n, t: now - (C.CS - s.cs) * TICKMS, dur: C.CS * TICKMS };
    }
    const cu = cutU(now, dt), ce = cu >= 0 ? cutEnv(cu) : 0, cF = cu >= 0 && s.p === 'fight' && s.f[abCut.i] && s.f[abCut.i].s === 'attack' ? s.f[abCut.i] : null;
    curMap = cleanMap(s.m);
    if (!snaps.length && params.has('map')) curMap = cleanMap(Number(params.get('map')));
    bg = BGS[curMap];

    ctx.save();
    if (shake > 0.3) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= Math.pow(0.86, dt / 16.7); } else shake = 0;
    if (finDemo && you < 0 && (!fin || finRaw(now) > FIN.END + FIN.FRZ + 1200)) {
      const q = finDemo.split('.').map(v => parseInt(v, 10)), dch = q[0] >= 0 && q[0] < CH.length ? q[0] : Math.floor(Math.random() * CH.length), dwp = q[1] >= 0 && q[1] < WP.length ? q[1] : Math.floor(Math.random() * WP.length);
      curS = { f: [{ x: 420, y: 0, f: 1, ch: dch, wp: dwp }, { x: 700, y: 0, f: -1, ch: (dch + 1) % CH.length, wp: (dwp + 2) % WP.length }] };
      startFinisher({ fin: 0 }); curS = s;
    }
    const finOn = fin && ((finDemo && you < 0) || s.p === 'roundEnd' || s.p === 'matchEnd');
    if (fin && !finOn) fin = null;
    if (finOn) drawFinisher(now, dt);
    else {
    {
      const fa = s.f[0], fb = s.f[1], tz = Math.min(1.34, Math.max(1.12, 1280 / (Math.abs(fa.x - fb.x) + 380)));
      const k = 1 - Math.pow(0.9, dt / 16.7);
      camZ += (tz - camZ) * k;
      const lim = 640 / camZ - 60, cl = v => Math.max(lim, Math.min(W - lim, v));
      camX = cl(camX + (cl((fa.x + fb.x) / 2) - camX) * k);
      ctx.translate(640, GY + 20); ctx.scale(camZ, camZ); ctx.translate(-camX, -GY - 20);
    }
    if (cF) {
      const z = 1 + 0.3 * ce, tx = Math.max(640 / z, Math.min(W - 640 / z, cF.x)), ty = Math.max(360 / z, Math.min(H - 360 / z, GY - cF.y - 120));
      ctx.translate(640, 360); ctx.scale(z, z); ctx.translate(-(640 + (tx - 640) * ce), -(360 + (ty - 360) * ce));
    }
    ctx.drawImage(bg, -60, 0, W + 120, H);
    drawAmbient(now, dt, curMap);
    if (cF) drawCutBg(cF, cu, ce, now);

    // fighters (draw opponent first so "me" is on top)
    const order = you === 1 ? [0, 1] : [1, 0];
    for (const i of order) {
      const F = s.f[i], O = s.f[1 - i];
      let tp = targetPose(F, O, s.p);
      if (cF && i === abCut.i) { tp = lerpP(tp, PO.special_w, 0.65 * ce); tp.lean += Math.sin(now / 90) * 2 * ce; }
      const hurt = F.s === 'hit' || F.s === 'down' || F.s === 'ko';
      springPose(i, tp, dt, F.s === 'attack' ? 0.6 : F.s === 'hit' ? 0.7 : hurt ? 0.42 : 0.22, F.s === 'attack' ? 1.15 : F.s === 'hit' ? 1.2 : hurt ? 1.0 : 0.78);
      const nm = lobby && lobby.players[i] ? lobby.players[i].name : (snaps.length ? '' : (i ? 'Gegner' : 'Du'));
      labLift[i] = Math.abs(F.x - O.x) < 180 && i !== (you >= 0 ? you : 0) ? 26 : 0;
      drawFighter(F, disp[i], i, i === you, nm, now, !!cF);
      if (F.fx) statusParticles(F, dt);
    }
    // projectiles
    for (const p of s.j) drawProj(p, now);
    // particles
    drawParticles(dt);
    }
    ctx.restore();

    if (cF && !finOn) drawCutOverlay(cF, cu, ce, now);
    if (document.body.classList.contains('cutscene') !== !!(cF && !finOn)) document.body.classList.toggle('cutscene', !!(cF && !finOn));
    if (document.body.classList.contains('finishing') !== !!finOn) document.body.classList.toggle('finishing', !!finOn);
    if (finOn) { finOverlay(now); ctx.lineJoin = 'miter'; }
    else if (you >= 0 && lobby && lobby.phase !== 'lobby') hud(s, now);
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
    if (!finOn) drawAnnounce(now);
    if (resultAt && now >= resultAt && finDone(now)) { resultAt = 0; fin = null; if (lobby && lobby.phase === 'matchEnd') show('result'); }
    if (!vign || vign.c !== ctx) { vign = { c: ctx, g: ctx.createRadialGradient(640, 360, 300, 640, 360, 800) }; vign.g.addColorStop(0, 'rgba(0,0,0,0)'); vign.g.addColorStop(1, 'rgba(0,0,0,.45)'); }
    ctx.fillStyle = vign.g; ctx.fillRect(0, 0, W, H);
    const nt = !connected ? '' : botMode ? `Bot: ${AI.LABELS[botLevel] || AI.LABELS.weak}` : `Ping ${ping} ms${roomId ? ' · Lobby ' + roomId : ''}`;
    if (nt !== lastNet) { lastNet = nt; $('net').textContent = nt; }
  }
  requestAnimationFrame(frame);
  refreshLoadUI();
  updateUI();
  if (urlRoom && SS.getItem(tokKey(urlRoom))) $('btnJoin').click();
})();
