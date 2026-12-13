(function (root) {
  'use strict';
  const C = { L: 70, R: 1210, GRAV: 0.85, JUMP: 16, WALK: 4.4, BACK: 3.0, JX: 5.4, ROUND: 60 * 60, WINS: 2, MAX_ROUNDS: 7, HP: 100, CD: 150, RE: 180, STAND: 175, CROUCH: 105, GAP: 48, EN_REGEN: 0.05, HOP_VY: 9.5, HOP_VX: 7.5, HOP_CD: 50, HOP_INV: 8, BSF: 0.65, CS: 48, KDC: 2, KDH: 10, GB_N: 6, GB_WIN: 120, GB_STUN: 42 };
  const ATK = {
    punch: { su: 5, ac: 4, rc: 10, dmg: 6, rng: [10, 102], h: [110, 170], kb: 4, hs: 15, bs: 9, en: 7, lvl: 'high' },
    kick: { su: 8, ac: 5, rc: 15, dmg: 9, rng: [10, 130], h: [50, 125], kb: 7, hs: 19, bs: 11, en: 9, lvl: 'mid' },
    throw: { su: 5, ac: 3, rc: 26, dmg: 12, rng: [0, 92], h: [0, 190], kb: 9, hs: 22, bs: 0, en: 10, lvl: 'mid', ub: true, kd: true },
    sweep: { su: 9, ac: 5, rc: 20, dmg: 8, rng: [10, 135], h: [0, 40], kb: 5, hs: 0, bs: 12, en: 9, lvl: 'low', kd: true },
    akick: { su: 4, ac: 40, rc: 0, dmg: 8, rng: [0, 112], h: [-10, 110], kb: 6, hs: 16, bs: 10, en: 8, lvl: 'air', air: true }
  };

  // Weapons: each defines the ground slash (L) and the air slash. slashN / aslashN live in ATK.
  const WP = [
    { id: 'katana', name: 'Katana', price: 0, desc: 'Ausgewogen: gute Reichweite, solider Schaden.',
      slash: { su: 13, ac: 6, rc: 20, dmg: 14, rng: [10, 160], h: [40, 185], kb: 11, hs: 22, bs: 14, en: 12, lvl: 'mid', lunge: 3 },
      aslash: { su: 6, ac: 12, rc: 30, dmg: 11, rng: [0, 150], h: [-30, 150], kb: 8, hs: 18, bs: 10, en: 10, lvl: 'air', air: true } },
    { id: 'nunchaku', name: 'Nunchaku', price: 100, desc: 'Sehr schnell und gut für Kombos, aber wenig Schaden.',
      slash: { su: 11, ac: 5, rc: 15, dmg: 10, rng: [10, 135], h: [60, 175], kb: 6, hs: 18, bs: 11, en: 8, lvl: 'mid' },
      aslash: { su: 4, ac: 10, rc: 24, dmg: 8, rng: [0, 128], h: [-20, 150], kb: 6, hs: 16, bs: 9, en: 9, lvl: 'air', air: true } },
    { id: 'bo', name: 'Kampfstab', price: 150, desc: 'Größte Reichweite, hält Gegner auf Abstand.',
      slash: { su: 12, ac: 6, rc: 19, dmg: 12, rng: [10, 195], h: [70, 150], kb: 13, hs: 20, bs: 12, en: 11, lvl: 'mid', lunge: 2 },
      aslash: { su: 6, ac: 12, rc: 28, dmg: 9, rng: [0, 175], h: [-30, 140], kb: 8, hs: 16, bs: 10, en: 9, lvl: 'air', air: true } },
    { id: 'kama', name: 'Sicheln', price: 200, desc: 'Tiefer Hakenschlag: muss geduckt geblockt werden.',
      slash: { su: 11, ac: 6, rc: 21, dmg: 9, rng: [10, 140], h: [0, 70], kb: 7, hs: 18, bs: 12, en: 11, lvl: 'low', lunge: 1 },
      aslash: { su: 5, ac: 12, rc: 28, dmg: 9, rng: [0, 135], h: [-30, 140], kb: 7, hs: 16, bs: 10, en: 9, lvl: 'air', air: true } },
    { id: 'hammer', name: 'Kriegshammer', price: 300, desc: 'Langsam, steckt beim Ausholen einen Treffer weg, starker Rückstoß und wirft um.',
      slash: { su: 13, ac: 7, rc: 21, dmg: 12, armor: 1, armorFrom: 8, rng: [10, 170], h: [30, 200], kb: 15, hs: 26, bs: 16, en: 15, lvl: 'mid', kd: true, lunge: 2 },
      aslash: { su: 9, ac: 12, rc: 32, dmg: 12, rng: [0, 150], h: [-30, 150], kb: 10, hs: 20, bs: 12, en: 12, lvl: 'air', air: true, kd: true } }
  ];
  WP.forEach((w, i) => { ATK['slash' + i] = w.slash; ATK['aslash' + i] = w.aslash; });

  // Projectile types
  const PJ = [
    { id: 'orb', v: 10.5, w: 26, h: [60, 120], y: 90, atk: { lvl: 'mid', kb: 9, bs: 14, en: 0, kd: true, dmg: 15 } },
    { id: 'wave', v: 8, w: 30, h: [0, 45], y: 18, atk: { lvl: 'low', kb: 8, bs: 14, en: 0, kd: true, dmg: 13 } },
    { id: 'chi', v: 12, w: 24, h: [60, 125], y: 92, atk: { lvl: 'mid', kb: 10, bs: 12, hs: 22, en: 0, dmg: 12 } },
    { id: 'knife', v: 16, w: 14, h: [115, 150], y: 132, atk: { lvl: 'high', kb: 4, bs: 8, hs: 16, en: 0, dmg: 7 } },
    { id: 'shur', v: 15, w: 14, h: [100, 140], y: 120, atk: { lvl: 'high', kb: 3, bs: 7, hs: 13, en: 0, dmg: 6 } },
    { id: 'chiS', v: 12, w: 34, h: [40, 150], y: 92, atk: { lvl: 'mid', kb: 12, bs: 16, hs: 24, en: 0, dmg: 19, kd: true, chip: 0.15 } }
  ];
  const PROJ = PJ[0];

  // Abilities: k = kind; atk = attack state used while casting (see ATK entries below)
  // Abilities 0-2 (U/I/O): own cooldowns, cheap. Ability 3 (P) = super: full cutscene, expensive.
  const CH = [
    { id: 'kage', name: 'Kage', role: 'Schatten-Ninja', price: 0, walk: 4.6, back: 3.2, dmg: 1.12, desc: 'Schnell und vielseitig, +12 % Schaden.',
      ab: [{ n: 'Shuriken', s: 'Stern', d: 'Schneller Wurfstern, wenig Schaden, hohe Reichweite.', cost: 8, cd: 150, atk: 'kage_shur' },
        { n: 'Rauchsprung', s: 'Rauch', d: 'Verschwindet im Rauch, kurz unverwundbar, stößt den Gegner weg.', cost: 12, cd: 300, atk: 'kage_smoke' },
        { n: 'Schattenfeger', s: 'Feger', d: 'Tiefer Schattentritt, wirft um. Nur geduckt blockbar.', cost: 15, cd: 360, atk: 'kage_sweep' },
        { n: 'Schattenklon-Sturm', s: 'SUPER', d: 'Taucht hinter dem Gegner auf, Schattenklone schlagen mit zu.', cost: 60, cd: 900, atk: 'kage_shadow', sup: true }] },
    { id: 'ronin', name: 'Ronin', role: 'Samurai', price: 150, walk: 4.4, back: 3.0, dmg: 1.15, desc: 'Schwere Hiebe, +15 % Schaden.',
      ab: [{ n: 'Sturmschnitt', s: 'Sturm', d: 'Stürmt nach vorne und schneidet.', cost: 10, cd: 240, atk: 'ronin_dash' },
        { n: 'Konterhaltung', s: 'Konter', d: 'Fängt einen Nahkampfangriff ab und kontert.', cost: 12, cd: 360, atk: 'ronin_ctr' },
        { n: 'Kreuzhieb', s: 'Kreuz', d: 'Langsamer, schwerer Hieb, steckt einen Treffer weg und wirft um.', cost: 18, cd: 420, atk: 'ronin_cross' },
        { n: 'Iaido', s: 'SUPER', d: 'Blitzschneller Sprint-Schnitt über die halbe Arena.', cost: 60, cd: 900, atk: 'ronin_iaido', sup: true }] },
    { id: 'monk', name: 'Mönch', role: 'Chi-Meister', price: 250, walk: 4.2, back: 3.0, def: 0.84, desc: 'Zäh: nimmt 16 % weniger Schaden.',
      ab: [{ n: 'Handflächenstoß', s: 'Stoß', d: 'Kurzer Stoß, schleudert den Gegner weit weg.', cost: 10, cd: 210, atk: 'monk_palm' },
        { n: 'Kranich-Tritt', s: 'Kranich', d: 'Steigender Tritt, holt Springer aus der Luft.', cost: 12, cd: 300, atk: 'monk_crane' },
        { n: 'Erdstampfer', s: 'Erde', d: 'Bodenwelle, nur geduckt blockbar.', cost: 15, cd: 360, atk: 'monk_quake' },
        { n: 'Chi-Welle', s: 'SUPER', d: 'Riesige Energiewelle, wirft um.', cost: 55, cd: 900, atk: 'monk_chi', sup: true }] },
    { id: 'assassin', name: 'Assassine', role: 'Giftmischerin', price: 400, walk: 4.6, back: 3.3, desc: 'Schnell, flink und giftig.',
      ab: [{ n: 'Wurfmesser', s: 'Messer', d: 'Schnelles Messer auf Kopfhöhe.', cost: 8, cd: 150, atk: 'asn_knife' },
        { n: 'Giftschnitt', s: 'Gift', d: 'Schneller Schnitt, vergiftet 4 s lang.', cost: 12, cd: 300, atk: 'asn_venom' },
        { n: 'Salto-Dolch', s: 'Salto', d: 'Salto durch den Gegner, sticht beim Landen zu.', cost: 18, cd: 450, atk: 'asn_flip' },
        { n: 'Giftsturm', s: 'SUPER', d: 'Rasender Ansturm, schwerer Treffer und starkes Gift.', cost: 55, cd: 900, atk: 'asn_storm', sup: true }] }
  ];
  Object.assign(ATK, {
    kage_shadow: { su: 13, actAt: 10, ac: 6, rc: 23, act: 'tele', dmg: 18, rng: [0, 125], h: [30, 175], kb: 10, hs: 24, bs: 16, en: 0, lvl: 'mid', kd: true, chip: 0.15 },
    kage_shur: { su: 8, ac: 2, rc: 14, act: 'proj', pj: 4 },
    kage_smoke: { su: 4, ac: 6, rc: 16, dmg: 5, rng: [-70, 130], h: [0, 200], kb: 13, hs: 26, bs: 14, en: 3, lvl: 'mid', act: 'smoke' },
    kage_sweep: { su: 9, ac: 6, rc: 18, dmg: 10, rng: [10, 150], h: [0, 45], kb: 6, hs: 0, bs: 12, en: 4, lvl: 'low', kd: true, crouch: true },
    ronin_iaido: { su: 10, ac: 5, rc: 22, dmg: 20, rng: [10, 150], h: [60, 175], kb: 11, hs: 26, bs: 18, en: 0, lvl: 'mid', lunge: 9, kd: true, chip: 0.15 },
    ronin_dash: { su: 9, ac: 5, rc: 20, dmg: 10, rng: [10, 130], h: [60, 170], kb: 8, hs: 20, bs: 13, en: 4, lvl: 'mid', lunge: 7 },
    ronin_ctr: { su: 2, ac: 40, rc: 18, ctr: true },
    ronin_cross: { su: 16, ac: 6, rc: 24, dmg: 16, rng: [10, 165], h: [40, 190], kb: 12, hs: 26, bs: 16, en: 4, lvl: 'mid', kd: true, armor: 1, armorFrom: 6 },
    monk_chi: { su: 12, ac: 2, rc: 20, act: 'proj', pj: 5 },
    monk_palm: { su: 7, ac: 4, rc: 16, dmg: 8, rng: [10, 115], h: [90, 170], kb: 16, hs: 22, bs: 12, en: 4, lvl: 'mid', kd: true },
    monk_crane: { su: 6, ac: 7, rc: 20, dmg: 10, rng: [0, 115], h: [90, 270], kb: 8, hs: 20, bs: 10, en: 4, lvl: 'high', kd: true },
    monk_quake: { su: 16, ac: 2, rc: 20, act: 'proj', pj: 1 },
    asn_knife: { su: 8, ac: 2, rc: 16, act: 'proj', pj: 3 },
    asn_venom: { su: 7, ac: 4, rc: 16, dmg: 6, rng: [10, 120], h: [70, 165], kb: 5, hs: 18, bs: 10, en: 4, lvl: 'mid', poison: 240 },
    asn_flip: { su: 14, ac: 5, rc: 20, roll: 8, inv: 10, pass: true, dmg: 8, rng: [0, 110], h: [40, 170], kb: 9, hs: 22, bs: 12, en: 4, lvl: 'mid' },
    asn_storm: { su: 10, ac: 6, rc: 22, dmg: 16, rng: [10, 140], h: [50, 175], kb: 10, hs: 24, bs: 16, en: 0, lvl: 'mid', lunge: 10, poison: 360, kd: true, chip: 0.15 }
  });
  const CTR_HIT = { dmg: 12, lvl: 'mid', kb: 9, kd: true, en: 6 };
  const ABK = '1234';

  function cleanLoad(ch, wp) {
    const c = Number.isInteger(ch) && ch >= 0 && ch < CH.length ? ch : 0;
    const w = Number.isInteger(wp) && wp >= 0 && wp < WP.length ? wp : 0;
    return [c, w];
  }
  function newFighter(i, lo) {
    const [ch, wp] = cleanLoad(lo && lo[0], lo && lo[1]);
    return { i, ch, wp, x: i ? 840 : 440, y: 0, vx: 0, vy: 0, f: i ? -1 : 1, hp: C.HP, en: 0, s: 'idle', st: 0, atk: '', hit: false, stun: 0, cr: false, dir: 0, back: false, inv: 0, combo: 0, wins: 0, hold: 0, buf: [], conn: false, chain: [],
      cd: [0, 0, 0, 0], bd: 0, ba: 0, bh: 0, bp: 0, ps: 0, hc: 0, hz: 0 };
  }
  function newGame() {
    return { phase: 'lobby', pt: 0, round: 1, timer: C.ROUND, tick: 0, hs: 0, cs: 0, lo: [[0, 0], [0, 0]], f: [newFighter(0), newFighter(1)], proj: [], ev: [], rw: -1, mw: -1, map: 0 };
  }
  function resetRound(G) {
    for (let i = 0; i < 2; i++) {
      const o = G.f[i], n = newFighter(i, G.lo[i]);
      n.wins = o.wins; n.hold = o.hold; n.en = Math.round(o.en * 0.5); G.f[i] = n;
    }
    G.proj = []; G.timer = C.ROUND; G.phase = 'countdown'; G.pt = C.CD; G.rw = -1; G.hs = 0; G.cs = 0;
    G.ev.push({ e: 'round', r: G.round });
  }
  function setLoadout(G, i, ch, wp) { G.lo[i] = cleanLoad(ch, wp); G.f[i].ch = G.lo[i][0]; G.f[i].wp = G.lo[i][1]; }
  const MAPS = 3;
  function startMatch(G, map) {
    G.round = 1; G.mw = -1;
    G.map = Number.isInteger(map) && map >= 0 && map < MAPS ? map : Math.floor(Math.random() * MAPS);
    G.f.forEach(f => { f.wins = 0; f.en = 0; });
    resetRound(G);
  }
  function toLobby(G) {
    const lo = G.lo, n = newGame(); n.tick = G.tick; n.lo = lo; n.map = G.map; Object.assign(G, n);
    for (let i = 0; i < 2; i++) G.f[i] = newFighter(i, lo[i]);
  }

  function take(F, keys) {
    for (let j = 0; j < F.buf.length; j++) {
      if (keys.indexOf(F.buf[j].k) >= 0) { const k = F.buf[j].k; F.buf.splice(j, 1); return k; }
    }
    return null;
  }
  function normalFor(F, p, D) { return p === 'k' ? 'kick' : F.thr && !D ? 'throw' : 'slash' + F.wp; }
  const abIndex = p => p === 's' ? 3 : ABK.indexOf(p);
  function begin(G, F, a, extra) {
    if (F.s === 'attack') F.chain.push(F.atk); else F.chain = [];
    F.s = 'attack'; F.atk = a; F.st = 0; F.hit = false; F.conn = false; F.dir = 0;
    const A = ATK[a]; F.cr = !!A.crouch;
    if (A.leap) { F.vy = A.leap[0]; F.vx = F.f * A.leap[1]; }
    if (A.inv) F.inv = Math.max(F.inv, A.inv);
    G.ev.push(Object.assign({ e: 'sw', i: F.i, a }, extra || {}));
    return true;
  }
  function start(G, F, p, D) {
    if (p === 'l' || p === 'r') {
      if (F.hc > 0 || F.s === 'attack') return false;
      const dx = p === 'r' ? 1 : -1, backHop = dx !== F.f;
      F.s = 'hop'; F.st = 0; F.vy = C.HOP_VY; F.vx = dx * C.HOP_VX; F.cr = false; F.dir = backHop ? -1 : 1; F.hc = C.HOP_CD;
      if (backHop) F.inv = Math.max(F.inv, C.HOP_INV);
      G.ev.push({ e: 'hop', i: F.i, b: backHop ? 1 : 0 });
      return true;
    }
    const ai = abIndex(p);
    if (ai >= 0) {
      const ab = CH[F.ch].ab[ai];
      if (!ab || F.cd[ai] > 0 || F.en < ab.cost) return false;
      F.en -= ab.cost; F.cd[ai] = ab.cd;
      if (ab.sup) { G.cs = C.CS; G.csi = F.i; }
      return begin(G, F, ab.atk, { ab: ai });
    }
    return begin(G, F, normalFor(F, p, D));
  }

  function doAct(G, F, O, A) {
    switch (A.act) {
      case 'proj': spawnProj(G, F, A.pj); break;
      case 'tele': {
        const side = O.x >= F.x ? 1 : -1;
        let nx = Math.abs(O.x - F.x) < 460 ? O.x + side * 70 : F.x + side * 200;
        if (nx < C.L || nx > C.R) nx = O.x - side * 70;
        nx = Math.max(C.L, Math.min(C.R, nx));
        G.ev.push({ e: 'smoke', x: Math.round(F.x), y: 90 });
        F.x = nx; F.inv = Math.max(F.inv, 12);
        G.ev.push({ e: 'smoke', x: Math.round(F.x), y: 90 });
        F.f = O.x > F.x ? 1 : -1;
        break;
      }
      case 'smoke':
        F.inv = Math.max(F.inv, 22);
        G.ev.push({ e: 'smoke', x: Math.round(F.x), y: 80, big: 1 });
        break;
      case 'buff':
        F[A.b] = A.dur;
        G.ev.push({ e: 'buff', i: F.i, b: A.b });
        break;
    }
  }

  function statusStep(G, F) {
    for (let k = 0; k < F.cd.length; k++) if (F.cd[k] > 0) F.cd[k]--;
    if (F.hc > 0) F.hc--;
    if (F.bd > 0) F.bd--;
    if (F.ba > 0) F.ba--;
    if (F.bp > 0) F.bp--;
    if (F.bh > 0) { F.bh--; if (F.bh % 8 === 0 && F.hp > 0 && F.hp < C.HP) F.hp++; }
    if (F.ps > 0) { F.ps--; if (F.ps % 12 === 0 && F.hp > 1) F.hp--; }
    if (F.s !== 'ko') F.en = Math.min(100, F.en + C.EN_REGEN);
  }

  function fstep(G, F, O, ctl) {
    F.st++;
    if (F.inv > 0) F.inv--;
    if (ctl) statusStep(G, F);
    const onG = F.y <= 0;
    const h = ctl ? F.hold : 0;
    const L = (h & 1) && !(h & 2), R = (h & 2) && !(h & 1), U = h & 4, D = h & 8, B = h & 16;
    const back = F.f > 0 ? !!L : !!R, fwd = F.f > 0 ? !!R : !!L;
    F.thr = fwd && onG && O.y <= 0 && Math.abs(O.x - F.x) < 92;
    if (!ctl) F.buf.length = 0; else F.buf = F.buf.filter(p => G.tick - p.t <= 10);
    if (B && onG && BLK_S[F.s]) F.buf.length = 0;
    const CHD = CH[F.ch] || CH[0];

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
        if (F.st >= 5 || (ctl && B)) { F.s = 'idle'; F.st = 0; }
        break;
      case 'attack': {
        const A = ATK[F.atk];
        if (A.air) {
          if (onG && F.st > 1) { F.s = 'land'; F.st = 0; F.atk = ''; }
        } else {
          if (A.act && F.st === (A.actAt || A.su)) doAct(G, F, O, A);
          if (F.st >= A.su + A.ac + A.rc) {
            F.s = A.crouch && D ? 'crouch' : 'idle'; F.st = 0; F.atk = ''; F.cr = F.s === 'crouch';
          } else if (B) {
            F.buf.length = 0;
          } else if (F.conn && F.st >= A.su + A.ac && ctl && F.chain.length < 2) {
            const p = take(F, 'pkw1234');
            if (p) {
              const ai = abIndex(p);
              const nx = ai >= 0 ? (CHD.ab[ai] || CHD.ab[0]).atk : normalFor(F, p, D);
              if (nx !== F.atk && F.chain.indexOf(nx) < 0) start(G, F, p, D);
            }
          }
        }
        break;
      }
    }

    if (ctl && onG && (F.s === 'idle' || F.s === 'walk' || F.s === 'crouch')) {
      if (B) F.buf.length = 0;
      const p = B ? null : take(F, 'pkws1234lr');
      if (!(p && start(G, F, p, D))) {
        if (B) { const s = D ? 'crouch' : 'idle'; if (F.s !== s) { F.s = s; F.st = 0; } F.cr = !!D; F.dir = 0; }
        else if (U) {
          let jd = fwd ? 1 : back ? -1 : 0;
          const wallBehind = F.f > 0 ? F.x < C.L + 60 : F.x > C.R - 60;
          if (!jd && wallBehind && Math.abs(O.x - F.x) < 160) jd = 1;
          F.s = 'jump'; F.st = 0; F.vy = C.JUMP; F.vx = jd * F.f * C.JX; F.cr = false; F.dir = 0;
        }
        else if (D) { if (F.s !== 'crouch') { F.s = 'crouch'; F.st = 0; } F.cr = true; F.dir = 0; }
        else if (fwd || back) { const d = fwd ? 1 : -1; if (F.s !== 'walk' || F.dir !== d) { F.s = 'walk'; F.st = 0; } F.dir = d; F.cr = false; }
        else { if (F.s !== 'idle') { F.s = 'idle'; F.st = 0; } F.cr = false; F.dir = 0; }
      }
    }
    if (ctl && (F.s === 'jump' || (F.s === 'attack' && ATK[F.atk].air)) && !onG && (L || R)) {
      const tv = (R ? 1 : -1) * C.JX, dv = tv - F.vx;
      F.vx += Math.sign(dv) * Math.min(0.35, Math.abs(dv));
    }
    if (ctl && F.s === 'jump') {
      const p = take(F, 'kwp');
      if (p) { F.s = 'attack'; F.atk = p === 'w' ? 'aslash' + F.wp : 'akick'; F.st = 0; F.hit = false; F.conn = false; F.chain = []; G.ev.push({ e: 'sw', i: F.i, a: F.atk }); }
    }
    if (!ctl && onG && (F.s === 'walk' || F.s === 'crouch')) { F.s = 'idle'; F.st = 0; F.cr = false; F.dir = 0; }
    const winner = (G.phase === 'roundEnd' && G.rw === F.i && G.pt < C.RE - 50) || (G.phase === 'matchEnd' && G.mw === F.i);
    if (winner && onG && (F.s === 'idle' || F.s === 'land')) { F.s = 'win'; F.st = 0; }

    if (onG && F.s !== 'jump' && F.s !== 'hop') {
      if (F.s === 'walk') F.vx = F.dir > 0 ? F.f * CHD.walk : -F.f * CHD.back;
      else if (F.s === 'attack') {
        const A = ATK[F.atk];
        if (A.roll) F.vx = (A.rng ? F.st < A.su : F.st < A.rc - 6) ? F.f * A.roll : 0;
        else if (!A.air) F.vx = (A.lunge && F.st < A.su) ? F.f * A.lunge : 0;
        if (A.pass && A.rng && F.st >= A.su - 2 && F.st <= A.su && Math.abs(O.x - F.x) > 4) F.f = O.x > F.x ? 1 : -1;
      }
      else if (F.s === 'hit' || F.s === 'bstun' || F.s === 'down' || F.s === 'ko') { F.vx *= 0.82; if (Math.abs(F.vx) < 0.1) F.vx = 0; }
      else F.vx = 0;
    }
    F.x += F.vx;
    if (!onG || F.vy > 0) {
      F.vy -= C.GRAV; F.y += F.vy;
      if (F.y <= 0) {
        F.y = 0; F.vy = 0;
        if (F.s === 'jump' || F.s === 'hop') { F.s = 'land'; F.st = 0; }
        else if (F.s === 'hit') { F.s = 'down'; F.st = 20; G.ev.push({ e: 'fall', x: Math.round(F.x), i: F.i }); }
        else if (F.s === 'down' || F.s === 'ko') G.ev.push({ e: 'fall', x: Math.round(F.x), i: F.i });
      }
    }
    if (F.x < C.L) F.x = C.L;
    if (F.x > C.R) F.x = C.R;
    if (B && F.s === 'land' && F.y <= 0) { F.s = 'idle'; F.st = 0; }
    F.back = F.y <= 0 && !!B && !!BLK_S[F.s];
  }

  const BLK_S = { idle: 1, walk: 1, crouch: 1, bstun: 1 };
  function canBlock(O, lvl, dir) {
    if (!O.back || O.y > 0 || (dir && O.f !== -dir)) return false;
    if (!BLK_S[O.s]) return false;
    if (lvl === 'low') return O.cr;
    if (lvl === 'air') return !O.cr;
    return true;
  }

  function applyHit(G, F, O, A, dir, hy, isProj) {
    if (!isProj && !A.ub && O.s === 'attack' && ATK[O.atk] && ATK[O.atk].ctr && O.st >= ATK[O.atk].su && O.st < ATK[O.atk].su + ATK[O.atk].ac && O.y <= 0) {
      O.s = 'idle'; O.st = 0; O.atk = ''; O.inv = Math.max(O.inv, 10);
      G.ev.push({ e: 'ctr', x: Math.round((F.x + O.x) / 2), y: Math.round(hy), i: O.i });
      F.s = 'idle'; F.atk = ''; F.back = false; F.cr = false;
      applyHit(G, O, F, CTR_HIT, -dir, hy, true);
      return false;
    }
    if (!A.ub && canBlock(O, A.lvl, dir)) {
      const d = A.chip ? Math.max(1, Math.round(A.dmg * A.chip)) : 0;
      O.hp = Math.max(1, O.hp - d); O.s = 'bstun'; O.st = 0; O.stun = Math.round(A.bs * C.BSF); O.vx = dir * A.kb * 0.8;
      O.en = Math.min(100, O.en + 4); F.en = Math.min(100, F.en + 2);
      G.hs = 3; G.ev.push({ e: 'blk', x: Math.round(O.x - dir * 22), y: Math.round(hy), i: O.i });
      if (G.tick - (O.gbt || 0) > C.GB_WIN) O.gb = 0;
      O.gb = (O.gb || 0) + 1; O.gbt = G.tick;
      if (O.gb >= C.GB_N) {
        O.gb = 0; O.s = 'hit'; O.st = 0; O.stun = C.GB_STUN; O.back = false; O.cr = false; O.vx = dir * 3;
        G.ev.push({ e: 'gb', x: Math.round(O.x), y: 150, i: O.i });
      }
      return false;
    } else {
      if (O.s === 'hit' || O.s === 'down') O.combo++; else O.combo = 0;
      let m = Math.max(0.5, 1 - 0.12 * O.combo);
      if (F.bd > 0) m *= 1.25;
      m *= CH[F.ch].dmg || 1;
      if (O.ba > 0) m *= 0.75;
      m *= CH[O.ch].def || 1;
      const d = Math.max(1, Math.round(A.dmg * m));
      O.hp -= d; O.en = Math.min(100, O.en + (A.en || 0) * 0.6); F.en = Math.min(100, F.en + (A.en || 0));
      O.bh = 0;
      if (F.bp > 0 && !isProj) O.ps = 150;
      if (A.poison) O.ps = Math.max(O.ps, A.poison);
      const air = O.y > 0, rel = (hy - O.y) / (O.cr ? C.CROUCH : C.STAND);
      O.hz = A.lvl === 'low' || rel < 0.3 ? 3 : rel > 0.66 ? 1 : 2;
      if (A.kd || air || O.combo >= C.KDC || (O.hz === 1 && A.dmg >= C.KDH)) { O.s = 'down'; O.st = 0; O.vy = air ? 6 : 5; O.vx = dir * (A.kb + 2); O.cr = false; O.atk = ''; }
      else if (O.ba > 0 || (O.s === 'attack' && ATK[O.atk] && ATK[O.atk].armor && O.st >= (ATK[O.atk].armorFrom || 11) && O.st < ATK[O.atk].su)) { O.vx = dir * A.kb * 0.4; }
      else { O.s = 'hit'; O.st = 0; O.stun = Math.max(8, (A.hs || 18) - O.combo * 3); O.vx = dir * A.kb; O.cr = false; O.atk = ''; }
      G.hs = A.dmg >= 12 ? 7 : 5;
      G.ev.push({ e: 'hit', x: Math.round(O.x - dir * 20), y: Math.round(hy), d, i: O.i, c: O.combo, z: O.hz, ps: (F.bp > 0 && !isProj) || A.poison ? 1 : 0 });
    }
    if (O.hp < 0) O.hp = 0;
    return true;
  }

  function hits(G, F, O) {
    if (F.s !== 'attack' || F.hit) return null;
    const A = ATK[F.atk];
    if (!A.rng) return null;
    if (F.st < A.su || F.st >= A.su + A.ac) return null;
    if (O.inv > 0 || O.s === 'down' || O.s === 'ko') return null;
    if (A.ub && (O.y > 0 || O.s === 'hit' || O.s === 'hop')) return null;
    const x1 = F.x + F.f * A.rng[0], x2 = F.x + F.f * A.rng[1];
    const ax0 = Math.min(x1, x2), ax1 = Math.max(x1, x2);
    if (ax1 < O.x - 28 || ax0 > O.x + 28) return null;
    const ay0 = F.y + A.h[0], ay1 = F.y + A.h[1];
    const top = O.y + (O.cr ? C.CROUCH : C.STAND);
    if (ay1 < O.y || ay0 > top) return null;
    F.hit = true;
    const dir = A.rng[0] < 0 ? (O.x >= F.x ? 1 : -1) : F.f;
    return { F, O, A, dir, hy: (Math.max(ay0, O.y) + Math.min(ay1, top)) / 2 };
  }

  function spawnProj(G, F, t) {
    G.proj.push({ x: F.x + F.f * 60, vx: F.f * PJ[t || 0].v, o: F.i, t: t || 0, dead: false });
    G.ev.push({ e: 'orb', i: F.i, t: t || 0 });
  }
  function projStep(G) {
    for (const P of G.proj) {
      const T = PJ[P.t] || PJ[0];
      P.x += P.vx;
      const O = G.f[1 - P.o];
      if (!P.dead && O.inv === 0 && O.s !== 'down' && O.s !== 'ko' && Math.abs(O.x - P.x) < T.w + 20) {
        const top = O.y + (O.cr ? C.CROUCH : C.STAND);
        if (T.h[1] >= O.y && T.h[0] <= top) { P.dead = true; applyHit(G, G.f[P.o], O, T.atk, P.vx > 0 ? 1 : -1, T.y, true); }
      }
      if (P.x < 0 || P.x > 1280) P.dead = true;
    }
    for (let a = 0; a < G.proj.length; a++) for (let b = a + 1; b < G.proj.length; b++) {
      const A = G.proj[a], B = G.proj[b], TA = PJ[A.t] || PJ[0], TB = PJ[B.t] || PJ[0];
      if (!A.dead && !B.dead && A.o !== B.o && Math.abs(A.x - B.x) < TA.w + TB.w && TA.h[0] <= TB.h[1] && TB.h[0] <= TA.h[1]) {
        if ((A.t === 5) !== (B.t === 5)) (A.t === 5 ? B : A).dead = true; else A.dead = B.dead = true;
        G.ev.push({ e: 'clash', x: Math.round((A.x + B.x) / 2), y: Math.round((TA.y + TB.y) / 2) });
      }
    }
    G.proj = G.proj.filter(p => !p.dead);
  }

  const airborne = F => F.y > 20 && (F.s === 'jump' || (F.s === 'attack' && ATK[F.atk] && ATK[F.atk].air));
  const passing = F => (F.s === 'attack' && ATK[F.atk] && ATK[F.atk].pass) || airborne(F) || (F.s === 'walk' && F.dir > 0 && F.y <= 0);
  function separate(G) {
    const a = G.f[0], b = G.f[1];
    if (a.s === 'ko' || b.s === 'ko' || Math.abs(a.y - b.y) >= 120 || passing(a) || passing(b)) return;
    const dx = b.x - a.x;
    if (Math.abs(dx) >= C.GAP) return;
    const s = dx > 0 ? 1 : dx < 0 ? -1 : a.f;
    const push = Math.min(3, (C.GAP - Math.abs(dx)) / 2), ax = a.x, bx = b.x;
    a.x -= s * push; b.x += s * push;
    const cl = F => { if (F.x < C.L) F.x = C.L; if (F.x > C.R) F.x = C.R; };
    cl(a); cl(b);
    const la = push - Math.abs(a.x - ax), lb = push - Math.abs(b.x - bx);
    if (la > 0.001) { b.x += s * la; cl(b); }
    if (lb > 0.001) { a.x -= s * lb; cl(a); }
  }
  function face(F, O) {
    if (F.s === 'walk' && F.dir > 0 && F.y <= 0 && O.y <= 0 && Math.abs(O.x - F.x) < C.GAP) return;
    if ((F.y <= 0 && (F.s === 'idle' || F.s === 'walk' || F.s === 'crouch' || F.s === 'land')) || (F.s === 'jump' && Math.abs(O.x - F.x) > 6)) F.f = O.x > F.x ? 1 : O.x < F.x ? -1 : F.f;
  }

  function endRound(G, w, why) {
    G.phase = 'roundEnd'; G.pt = C.RE; G.rw = w; G.cs = 0;
    if (w >= 0) G.f[w].wins++;
    for (const F of G.f) if (F.hp <= 0) { F.s = 'ko'; F.st = 0; F.vy = Math.max(F.vy, 7); F.vx = -F.f * 6; F.atk = ''; }
    const [a, b] = G.f.map(f => f.wins), over = a >= C.WINS || b >= C.WINS || G.round >= C.MAX_ROUNDS;
    G.ev.push({ e: 'ko', w, why, fin: w >= 0 && over && a !== b ? (a > b ? 0 : 1) : -1 });
  }

  function step(G) {
    if (G.cs > 0) { G.cs--; for (const F of G.f) F.buf.length = 0; return; }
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
    if (G.cs > 0 && (G.phase !== 'fight' || !G.f[G.csi] || G.f[G.csi].s !== 'attack')) G.cs = 0;
  }

  const r1 = v => Math.round(v * 10) / 10;
  function pack(G) {
    return {
      t: 's', m: G.map, cs: G.cs || 0, p: G.phase, pt: G.pt, r: G.round, tm: G.timer, rw: G.rw, mw: G.mw,
      f: G.f.map(F => [r1(F.x), r1(F.y), F.f, F.s, F.st, F.hp, Math.floor(F.en), F.atk, F.cr ? 1 : 0, F.dir, F.back ? 1 : 0, F.wins, F.inv > 0 ? 1 : 0, F.combo,
        F.ch, F.wp, F.cd.map(c => Math.ceil(c / 6)), (F.bd > 0 ? 1 : 0) | (F.ba > 0 ? 2 : 0) | (F.bh > 0 ? 4 : 0) | (F.bp > 0 ? 8 : 0) | (F.ps > 0 ? 16 : 0), F.hz]),
      j: G.proj.map(P => [r1(P.x), P.vx > 0 ? 1 : -1, P.o, P.t])
    };
  }

  const API = { C, MAPS, ATK, PROJ, PJ, CH, WP, newGame, step, startMatch, resetRound, toLobby, pack, cleanLoad, setLoadout, KEYS: 'pkws1234lr' };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.SIM = API;
})(typeof window !== 'undefined' ? window : this);
