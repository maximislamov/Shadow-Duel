(function (root) {
  'use strict';
  const C = { L: 70, R: 1210, GRAV: 0.85, JUMP: 16, WALK: 4.4, BACK: 3.0, JX: 5.4, ROUND: 60 * 60, WINS: 2, MAX_ROUNDS: 7, HP: 100, CD: 150, RE: 180, STAND: 175, CROUCH: 105, GAP: 48 };
  const ATK = {
    punch: { su: 5, ac: 4, rc: 10, dmg: 6, rng: [10, 102], h: [110, 170], kb: 4, hs: 15, bs: 9, en: 7, lvl: 'high' },
    kick: { su: 8, ac: 5, rc: 15, dmg: 9, rng: [10, 130], h: [50, 125], kb: 7, hs: 19, bs: 11, en: 9, lvl: 'mid' },
    sweep: { su: 9, ac: 5, rc: 20, dmg: 8, rng: [10, 135], h: [0, 40], kb: 5, hs: 0, bs: 12, en: 9, lvl: 'low', kd: true },
    slash: { su: 13, ac: 6, rc: 20, dmg: 14, rng: [10, 160], h: [40, 185], kb: 11, hs: 22, bs: 14, en: 12, lvl: 'mid', lunge: 3 },
    akick: { su: 4, ac: 40, rc: 0, dmg: 8, rng: [0, 112], h: [-10, 110], kb: 6, hs: 16, bs: 10, en: 8, lvl: 'air', air: true },
    aslash: { su: 6, ac: 12, rc: 30, dmg: 11, rng: [0, 150], h: [-30, 150], kb: 8, hs: 18, bs: 10, en: 10, lvl: 'air', air: true },
    special: { su: 14, ac: 2, rc: 22, dmg: 0, proj: true }
  };
  const PROJ = { v: 10.5, dmg: 16, h: [60, 120], w: 26, atk: { lvl: 'mid', kb: 9, bs: 14, en: 0, kd: true, dmg: 16 } };

  function newFighter(i) {
    return { i, x: i ? 840 : 440, y: 0, vx: 0, vy: 0, f: i ? -1 : 1, hp: C.HP, en: 0, s: 'idle', st: 0, atk: '', hit: false, stun: 0, cr: false, dir: 0, back: false, inv: 0, combo: 0, wins: 0, hold: 0, buf: [], conn: false, chain: [] };
  }
  function newGame() {
    return { phase: 'lobby', pt: 0, round: 1, timer: C.ROUND, tick: 0, hs: 0, f: [newFighter(0), newFighter(1)], proj: [], ev: [], rw: -1, mw: -1 };
  }
  function resetRound(G) {
    for (let i = 0; i < 2; i++) {
      const o = G.f[i], n = newFighter(i);
      n.wins = o.wins; n.hold = o.hold; n.en = Math.round(o.en * 0.5); G.f[i] = n;
    }
    G.proj = []; G.timer = C.ROUND; G.phase = 'countdown'; G.pt = C.CD; G.rw = -1; G.hs = 0;
    G.ev.push({ e: 'round', r: G.round });
  }
  function startMatch(G) {
    G.round = 1; G.mw = -1;
    G.f.forEach(f => { f.wins = 0; f.en = 0; });
    resetRound(G);
  }
  function toLobby(G) {
    const n = newGame(); n.tick = G.tick; Object.assign(G, n);
  }

  function take(F, keys) {
    for (let j = 0; j < F.buf.length; j++) {
      if (keys.indexOf(F.buf[j].k) >= 0) { const k = F.buf[j].k; F.buf.splice(j, 1); return k; }
    }
    return null;
  }
  function start(G, F, p, D) {
    const a = p === 'p' ? 'punch' : p === 'k' ? (D ? 'sweep' : 'kick') : p === 'w' ? 'slash' : 'special';
    if (a === 'special') { if (F.en < 100) return false; F.en = 0; }
    if (F.s === 'attack') F.chain.push(F.atk); else F.chain = [];
    F.s = 'attack'; F.atk = a; F.st = 0; F.hit = false; F.conn = false; F.cr = a === 'sweep'; F.dir = 0;
    G.ev.push({ e: 'sw', i: F.i, a });
    return true;
  }

  function fstep(G, F, O, ctl) {
    F.st++;
    if (F.inv > 0) F.inv--;
    const onG = F.y <= 0;
    const h = ctl ? F.hold : 0;
    const L = (h & 1) && !(h & 2), R = (h & 2) && !(h & 1), U = h & 4, D = h & 8;
    const back = F.f > 0 ? !!L : !!R, fwd = F.f > 0 ? !!R : !!L;
    F.back = back;
    if (!ctl) F.buf.length = 0; else F.buf = F.buf.filter(p => G.tick - p.t <= 10);

    switch (F.s) {
      case 'bstun':
        if (ctl) F.cr = !!D;
        if (F.st >= F.stun && onG) { F.s = F.cr ? 'crouch' : 'idle'; F.st = 0; F.combo = 0; }
        break;
      case 'hit':
        if (F.st >= F.stun && onG) { F.s = F.cr ? 'crouch' : 'idle'; F.st = 0; F.combo = 0; }
        break;
      case 'down':
        if (onG && F.st >= 55) { F.s = 'idle'; F.st = 0; F.inv = 24; F.combo = 0; }
        break;
      case 'land':
        if (F.st >= 5) { F.s = 'idle'; F.st = 0; }
        break;
      case 'attack': {
        const A = ATK[F.atk];
        if (A.air) {
          if (onG && F.st > 1) { F.s = 'land'; F.st = 0; F.atk = ''; }
        } else {
          if (A.proj && F.st === A.su) spawnProj(G, F);
          if (F.st >= A.su + A.ac + A.rc) {
            F.s = F.atk === 'sweep' && D ? 'crouch' : 'idle'; F.st = 0; F.atk = ''; F.cr = F.s === 'crouch';
          } else if (F.conn && F.st >= A.su + A.ac && ctl && F.chain.length < 2) {
            const p = take(F, 'pkw');
            if (p) {
              const nx = p === 'p' ? 'punch' : p === 'k' ? (D ? 'sweep' : 'kick') : 'slash';
              if (nx !== F.atk && F.chain.indexOf(nx) < 0) start(G, F, p, D);
            }
          }
        }
        break;
      }
    }

    if (ctl && onG && (F.s === 'idle' || F.s === 'walk' || F.s === 'crouch')) {
      const p = take(F, 'pkws');
      if (!(p && start(G, F, p, D))) {
        if (U) { F.s = 'jump'; F.st = 0; F.vy = C.JUMP; F.vx = (fwd ? 1 : back ? -1 : 0) * F.f * C.JX; F.cr = false; F.dir = 0; }
        else if (D) { if (F.s !== 'crouch') { F.s = 'crouch'; F.st = 0; } F.cr = true; F.dir = 0; }
        else if (fwd || back) { const d = fwd ? 1 : -1; if (F.s !== 'walk' || F.dir !== d) { F.s = 'walk'; F.st = 0; } F.dir = d; F.cr = false; }
        else { if (F.s !== 'idle') { F.s = 'idle'; F.st = 0; } F.cr = false; F.dir = 0; }
      }
    }
    if (ctl && F.s === 'jump') {
      const p = take(F, 'kwp');
      if (p) { F.s = 'attack'; F.atk = p === 'w' ? 'aslash' : 'akick'; F.st = 0; F.hit = false; G.ev.push({ e: 'sw', i: F.i, a: F.atk }); }
    }
    if (!ctl && onG && (F.s === 'walk' || F.s === 'crouch')) { F.s = 'idle'; F.st = 0; F.cr = false; F.dir = 0; }
    const winner = (G.phase === 'roundEnd' && G.rw === F.i && G.pt < C.RE - 50) || (G.phase === 'matchEnd' && G.mw === F.i);
    if (winner && onG && (F.s === 'idle' || F.s === 'land')) { F.s = 'win'; F.st = 0; }

    if (onG && F.s !== 'jump') {
      if (F.s === 'walk') F.vx = F.dir > 0 ? F.f * C.WALK : -F.f * C.BACK;
      else if (F.s === 'attack') { const A = ATK[F.atk]; if (!A.air) F.vx = (A.lunge && F.st < A.su) ? F.f * A.lunge : 0; }
      else if (F.s === 'hit' || F.s === 'bstun' || F.s === 'down' || F.s === 'ko') { F.vx *= 0.82; if (Math.abs(F.vx) < 0.1) F.vx = 0; }
      else F.vx = 0;
    }
    F.x += F.vx;
    if (!onG || F.vy > 0) {
      F.vy -= C.GRAV; F.y += F.vy;
      if (F.y <= 0) {
        F.y = 0; F.vy = 0;
        if (F.s === 'jump') { F.s = 'land'; F.st = 0; }
        else if (F.s === 'hit') { F.s = 'down'; F.st = 20; }
      }
    }
    if (F.x < C.L) F.x = C.L;
    if (F.x > C.R) F.x = C.R;
  }

  function canBlock(O, lvl) {
    if (O.y > 0 || !O.back) return false;
    if (!(O.s === 'idle' || O.s === 'walk' || O.s === 'crouch' || O.s === 'bstun')) return false;
    if (lvl === 'low') return O.cr;
    if (lvl === 'air' || lvl === 'high') return !O.cr;
    return true;
  }

  function applyHit(G, F, O, A, dir, hy) {
    if (canBlock(O, A.lvl)) {
      const d = Math.max(1, Math.round(A.dmg * 0.15));
      O.hp = Math.max(1, O.hp - d); O.s = 'bstun'; O.st = 0; O.stun = A.bs; O.vx = dir * A.kb * 0.8;
      O.en = Math.min(100, O.en + 4); F.en = Math.min(100, F.en + 2);
      G.hs = 3; G.ev.push({ e: 'blk', x: Math.round(O.x - dir * 22), y: Math.round(hy), i: O.i });
      return false;
    } else {
      if (O.s === 'hit' || O.s === 'down') O.combo++; else O.combo = 0;
      const d = Math.max(1, Math.round(A.dmg * Math.max(0.5, 1 - 0.12 * O.combo)));
      O.hp -= d; O.en = Math.min(100, O.en + A.en * 0.6); F.en = Math.min(100, F.en + A.en);
      const air = O.y > 0;
      if (A.kd || air) { O.s = 'down'; O.st = 0; O.vy = air ? 6 : 5; O.vx = dir * (A.kb + 2); O.cr = false; }
      else { O.s = 'hit'; O.st = 0; O.stun = Math.max(8, A.hs - O.combo * 3); O.vx = dir * A.kb; O.cr = false; }
      O.atk = '';
      G.hs = A.dmg >= 12 ? 7 : 5;
      G.ev.push({ e: 'hit', x: Math.round(O.x - dir * 20), y: Math.round(hy), d, i: O.i, c: O.combo });
    }
    if (O.hp < 0) O.hp = 0;
    return true;
  }

  function hits(G, F, O) {
    if (F.s !== 'attack' || F.hit) return null;
    const A = ATK[F.atk];
    if (A.proj) return null;
    if (F.st < A.su || F.st >= A.su + A.ac) return null;
    if (O.inv > 0 || O.s === 'down' || O.s === 'ko') return null;
    const x1 = F.x + F.f * A.rng[0], x2 = F.x + F.f * A.rng[1];
    const ax0 = Math.min(x1, x2), ax1 = Math.max(x1, x2);
    if (ax1 < O.x - 28 || ax0 > O.x + 28) return null;
    const ay0 = F.y + A.h[0], ay1 = F.y + A.h[1];
    const top = O.y + (O.cr ? C.CROUCH : C.STAND);
    if (ay1 < O.y || ay0 > top) return null;
    F.hit = true;
    return { F, O, A, dir: F.f, hy: (Math.max(ay0, O.y) + Math.min(ay1, top)) / 2 };
  }

  function spawnProj(G, F) {
    G.proj.push({ x: F.x + F.f * 60, vx: F.f * PROJ.v, o: F.i, dead: false });
    G.ev.push({ e: 'orb', i: F.i });
  }
  function projStep(G) {
    for (const P of G.proj) {
      P.x += P.vx;
      const O = G.f[1 - P.o];
      if (!P.dead && O.inv === 0 && O.s !== 'down' && O.s !== 'ko' && Math.abs(O.x - P.x) < PROJ.w + 20) {
        const top = O.y + (O.cr ? C.CROUCH : C.STAND);
        if (PROJ.h[1] >= O.y && PROJ.h[0] <= top) { P.dead = true; applyHit(G, G.f[P.o], O, PROJ.atk, P.vx > 0 ? 1 : -1, 90); }
      }
      if (P.x < 0 || P.x > 1280) P.dead = true;
    }
    for (let a = 0; a < G.proj.length; a++) for (let b = a + 1; b < G.proj.length; b++) {
      const A = G.proj[a], B = G.proj[b];
      if (!A.dead && !B.dead && A.o !== B.o && Math.abs(A.x - B.x) < PROJ.w * 2) {
        A.dead = B.dead = true; G.ev.push({ e: 'clash', x: Math.round((A.x + B.x) / 2), y: 90 });
      }
    }
    G.proj = G.proj.filter(p => !p.dead);
  }

  function separate(G) {
    const a = G.f[0], b = G.f[1];
    if (a.s === 'ko' || b.s === 'ko' || Math.abs(a.y - b.y) >= 120) return;
    const dx = b.x - a.x;
    if (Math.abs(dx) >= C.GAP) return;
    const s = dx > 0 ? 1 : dx < 0 ? -1 : a.f;
    const push = (C.GAP - Math.abs(dx)) / 2;
    a.x -= s * push; b.x += s * push;
    const cl = F => { if (F.x < C.L) F.x = C.L; if (F.x > C.R) F.x = C.R; };
    cl(a); cl(b);
    if (Math.abs(b.x - a.x) < C.GAP - 0.01) {
      if (a.x <= C.L || a.x >= C.R) b.x = a.x + s * C.GAP; else a.x = b.x - s * C.GAP;
      cl(a); cl(b);
    }
  }
  function face(F, O) {
    if (F.y <= 0 && (F.s === 'idle' || F.s === 'walk' || F.s === 'crouch' || F.s === 'land')) F.f = O.x > F.x ? 1 : O.x < F.x ? -1 : F.f;
  }

  function endRound(G, w, why) {
    G.phase = 'roundEnd'; G.pt = C.RE; G.rw = w;
    if (w >= 0) G.f[w].wins++;
    for (const F of G.f) if (F.hp <= 0) { F.s = 'ko'; F.st = 0; F.vy = Math.max(F.vy, 7); F.vx = -F.f * 6; F.atk = ''; }
    G.ev.push({ e: 'ko', w, why });
  }

  function step(G) {
    if (G.hs > 0) { G.hs--; return; }
    G.tick++;
    const ctl = G.phase === 'fight';
    if (G.phase === 'countdown') {
      if (--G.pt <= 0) { G.phase = 'fight'; G.ev.push({ e: 'fight' }); }
    } else if (G.phase === 'fight') {
      if (G.timer > 0) G.timer--;
    } else if (G.phase === 'roundEnd') {
      if (--G.pt <= 0) {
        if (G.f.some(f => f.wins >= C.WINS) || G.round >= C.MAX_ROUNDS) {
          const [a, b] = G.f.map(f => f.wins);
          G.phase = 'matchEnd'; G.mw = a === b ? -1 : a > b ? 0 : 1; G.ev.push({ e: 'match', w: G.mw });
        }
        else { G.round++; resetRound(G); }
      }
    }
    for (let i = 0; i < 2; i++) fstep(G, G.f[i], G.f[1 - i], ctl);
    if (G.phase === 'fight') {
      const hs = [hits(G, G.f[0], G.f[1]), hits(G, G.f[1], G.f[0])];
      for (const h of hs) if (h) h.F.conn = applyHit(G, h.F, h.O, h.A, h.dir, h.hy);
      projStep(G);
    } else G.proj.length = 0;
    separate(G);
    for (let i = 0; i < 2; i++) face(G.f[i], G.f[1 - i]);
    if (G.phase === 'fight') {
      const a = G.f[0], b = G.f[1];
      if (a.hp <= 0 || b.hp <= 0) endRound(G, a.hp <= 0 && b.hp <= 0 ? -1 : a.hp <= 0 ? 1 : 0, 'ko');
      else if (G.timer <= 0) endRound(G, a.hp === b.hp ? -1 : a.hp > b.hp ? 0 : 1, 'time');
    }
  }

  const r1 = v => Math.round(v * 10) / 10;
  function pack(G) {
    return {
      t: 's', p: G.phase, pt: G.pt, r: G.round, tm: G.timer, rw: G.rw, mw: G.mw,
      f: G.f.map(F => [r1(F.x), r1(F.y), F.f, F.s, F.st, F.hp, Math.floor(F.en), F.atk, F.cr ? 1 : 0, F.dir, F.back ? 1 : 0, F.wins, F.inv > 0 ? 1 : 0, F.combo]),
      j: G.proj.map(P => [r1(P.x), P.vx > 0 ? 1 : -1, P.o])
    };
  }

  const API = { C, ATK, PROJ, newGame, step, startMatch, resetRound, toLobby, pack };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.SIM = API;
})(typeof window !== 'undefined' ? window : this);
