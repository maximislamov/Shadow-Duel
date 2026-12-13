const S = require('../public/sim.js');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function fight() { const G = S.newGame(); S.startMatch(G); while (G.phase !== 'fight') S.step(G); return G; }
function run(G, n, fn) { const ev = {}; for (let i = 0; i < n; i++) { fn && fn(i); S.step(G); G.ev.forEach(e => ev[e.e] = (ev[e.e] || 0) + 1); G.ev = []; } return ev; }
// 1) spam slash midscreen, defender holds back from first hit
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; let first = false, hits = 0;
  run(G, 600, i => { if (i % 6 === 0) a.buf.push({ k: 'w', t: G.tick }); if (b.hp < 100) first = true; b.hold = first ? 16 : 0; });
  ok(b.hp > 40, `slash spam w/ block after 1st hit: hpB=${b.hp}`); }
// 2) corner punch spam vs holding block -> gaps exist & no chip KO
{ const G = fight(), a = G.f[0], b = G.f[1]; b.x = 1210; a.x = 1130;
  let gaps = 0, wasStun = false;
  run(G, 900, i => { if (i % 3 === 0) a.buf.push({ k: 'k', t: G.tick }); b.hold = 16; const st = b.s === 'bstun'; if (wasStun && !st) gaps++; wasStun = st; });
  ok(b.hp >= 1 && G.phase === 'fight', `corner blockstring no chip KO: hpB=${b.hp}`); ok(gaps > 3, `blockstring has gaps: ${gaps}`); }
// 3) corner punch spam no block -> limited combo
{ const G = fight(), a = G.f[0], b = G.f[1]; b.x = 1210; a.x = 1130; let maxC = 0;
  run(G, 400, i => { if (i % 3 === 0) a.buf.push({ k: ['p', 'k', 'w'][i % 9 / 3 | 0], t: G.tick }); maxC = Math.max(maxC, b.combo); });
  ok(maxC <= 4, `combo length capped: max combo ${maxC + 1}`); }
// 4) trade
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 660; a.hp = b.hp = 5;
  a.buf.push({ k: 'k', t: G.tick + 1 }); b.buf.push({ k: 'k', t: G.tick + 1 }); run(G, 40);
  ok(a.hp <= 0 && b.hp <= 0 && G.rw === -1, `simultaneous punch trades: hpA=${a.hp} hpB=${b.hp} rw=${G.rw}`); }
// 5) SOCD
{ const G = fight(), a = G.f[0]; const x0 = a.x; run(G, 30, () => { a.hold = 3; }); ok(a.x === x0, 'L+R neutral'); }
// 6) projectile cleared after round end
{ const G = fight(), a = G.f[0], b = G.f[1]; a.ch = 2; a.en = 100; a.buf.push({ k: 's', t: G.tick }); run(G, 16 + S.C.CS); b.hp = 0; run(G, 2);
  ok(G.phase === 'roundEnd' && G.proj.length === 0, 'projectiles cleared on round end'); }
// 7) crouch toggle in blockstun
{ const G = fight(), a = G.f[0], b = G.f[1]; b.s = 'bstun'; b.stun = 20; b.st = 0; b.hold = 2 | 8; run(G, 1); ok(b.cr, 'can crouch during blockstun'); }
// 8) energy carry-over
{ const G = fight(), a = G.f[0], b = G.f[1]; a.en = 80; b.hp = 0; run(G, 400); ok(G.f[0].en >= 40 && G.f[0].en < 46, `energy carries 50% (+regen): ${G.f[0].en}`); }
// 9) soak: random inputs, no NaN, phases progress
{ let bad = 0, matches = 0; for (let m = 0; m < 30; m++) { const G = S.newGame(); S.startMatch(G);
  for (let t = 0; t < 60 * 400 && G.phase !== 'matchEnd'; t++) { for (const F of G.f) { if (t % 7 === 0) F.hold = Math.random() * 16 | 0; if (Math.random() < 0.08) F.buf.push({ k: 'pkws'[Math.random() * 4 | 0], t: G.tick }); }
    S.step(G); G.ev = []; for (const F of G.f) if (!isFinite(F.x) || !isFinite(F.y) || F.x < S.C.L - 1 || F.x > S.C.R + 1 || F.hp < 0) bad++; }
  if (G.phase === 'matchEnd') matches++; }
  ok(bad === 0 && matches === 30, `soak 30 random matches: finished=${matches} bad=${bad}`); }
// jump through opponent, auto-face after crossing
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 680; let minGap = 999;
  run(G, 60, i => { a.hold = i < 3 ? 6 : 0; minGap = Math.min(minGap, Math.abs(a.x - b.x)); });
  ok(a.x > b.x && a.f === -1 && b.f === 1, `jump crosses opponent and both turn: a.x=${a.x.toFixed(0)} b.x=${b.x.toFixed(0)} a.f=${a.f} b.f=${b.f}`); }
// hop does not pass through
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 660; a.buf.push({ k: 'r', t: G.tick }); run(G, 40);
  ok(a.x < b.x, `hop does not cross opponent: a.x=${a.x.toFixed(0)} b.x=${b.x.toFixed(0)}`); }
// exactly one ability per character, all ability keys map to it
ok(S.CH.every(c => c.ab.length === 4 && c.ab.filter(a => a.sup).length === 1 && c.ab[3].sup), 'every character has 3 abilities + 1 super');
ok(S.CH.every(c => new Set(c.ab.map(a => a.atk)).size === 4 && c.ab.every(a => S.ATK[a.atk])), 'abilities are distinct and defined');
for (let ch = 0; ch < 4; ch++) for (const k of ['1', '2', '3', '4']) { const G = fight(), a = G.f[0], i = +k - 1; a.ch = ch; a.en = 100; a.buf.push({ k, t: G.tick }); S.step(G);
  ok(a.atk === S.CH[ch].ab[i].atk && a.cd[i] > 0 && (G.cs > 0) === !!S.CH[ch].ab[i].sup, `char ${ch} key ${k} -> ${a.atk} (cutscene only for super)`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.ch = 3; a.en = 100; a.x = 600; b.x = 680; a.buf.push({ k: '2', t: G.tick }); run(G, 20); ok(b.ps > 0 && b.hp < 100, `Giftschnitt poisons: ps=${b.ps} hp=${b.hp}`); }
{ const G = fight(), a = G.f[0]; a.buf.push({ k: 'p', t: G.tick }); S.step(G); ok(a.atk === 'slash0', `no punch anymore, p maps to weapon: ${a.atk}`); }
{ const G = fight(), a = G.f[0]; a.hold = 8; a.buf.push({ k: 'k', t: G.tick }); S.step(G); ok(a.atk === 'kick', `no sweep anymore, crouch+kick = kick: ${a.atk}`); }
for (const gap of [46, 70, 100]) { const G = fight(), a = G.f[0], b = G.f[1]; a.ch = 3; a.en = 100; a.x = 600; b.x = 600 + gap; run(G, 30); a.x = 600; b.x = 600 + gap; a.buf.push({ k: '3', t: G.tick }); run(G, 40);
  ok(b.hp < 100, `Salto-Dolch hits standing opponent from gap ${gap}: hp=${b.hp} a.x=${a.x | 0} b.x=${b.x | 0}`); }
// random map, synced in pack, kept across rematch-lobby
{ const seen = new Set(); for (let i = 0; i < 60; i++) { const G = S.newGame(); S.startMatch(G); seen.add(G.map); ok(S.pack(G).m === G.map, 'map packed') || 0; }
  ok(seen.size === S.MAPS && [...seen].every(m => m >= 0 && m < S.MAPS), `random map covers all ${S.MAPS}: ${[...seen]}`);
  const G = S.newGame(); S.startMatch(G, 1); ok(G.map === 1, 'startMatch accepts explicit map'); S.startMatch(G, 9); ok(G.map >= 0 && G.map < S.MAPS, 'invalid map falls back to random'); }
// Shadow step: defender can block in the new direction, corner landing faces opponent
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 500; b.x = 700; a.ch = 0; a.en = 100;
  a.buf.push({ k: '4', t: G.tick }); const hp0 = b.hp;
  run(G, 30 + S.C.CS, () => { b.hold = 16; });
  ok(a.x > b.x && hp0 - b.hp <= 3, `shadow step blockable from new side: hpLoss=${hp0 - b.hp}`); }
for (const [bx, ax, slot] of [[1210, 1000, 0], [70, 300, 0], [1210, 1000, 1], [70, 300, 1]]) {
  const G = fight(), a = G.f[slot], b = G.f[1 - slot]; a.x = ax; b.x = bx; a.ch = 0; a.en = 100;
  a.buf.push({ k: '4', t: G.tick }); run(G, 12 + S.C.CS);
  ok(a.x !== b.x && a.f === (b.x > a.x ? 1 : -1), `corner shadow step faces opponent (slot ${slot}, O=${bx})`); }
// walking forward passes through the opponent (also out of a corner), walking back does not
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 660; run(G, 50, () => { a.hold = 2; });
  ok(a.x > b.x && a.f === -1, `walk forward passes through: a=${a.x | 0} b=${b.x | 0}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 70; b.x = 118; run(G, 40, () => { a.hold = 2; b.hold = 1; });
  ok(a.x > b.x, `cornered fighter walks out through pressing opponent: a=${a.x | 0} b=${b.x | 0}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 660; run(G, 30, () => { b.hold = 1; a.hold = 1; });
  ok(a.x < b.x, `walking back keeps sides: a=${a.x | 0} b=${b.x | 0}`); }
// Auto-block: standing/walking blocks, attacking/jumping does not, crouch needed for lows, throw ignores block
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; a.buf.push({ k: 'k', t: G.tick }); const ev = run(G, 30, () => { b.hold = 16; });
  ok(ev.blk && b.hp >= 98, `defender holding block blocks kick: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; a.buf.push({ k: 'k', t: G.tick }); const ev = run(G, 30);
  ok(ev.hit && b.hp < 95, `idle defender without block gets hit: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 680; const x0 = a.x; run(G, 20, () => { a.hold = 2 | 16 | 4; });
  ok(a.x === x0 && a.y === 0 && a.back, `holding block stops walking and jumping: x=${a.x} y=${a.y}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; a.buf.push({ k: 'k', t: G.tick }); const ev = run(G, 30, () => { b.hold = 1; });
  ok(ev.hit && b.hp < 95, `walking defender does not auto-block: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; a.buf.push({ k: 'k', t: G.tick }); b.buf.push({ k: 'w', t: G.tick }); const ev = run(G, 30, () => { b.hold = 16; });
  ok(!ev.hit && ev.blk && b.hp === 100, `holding block ignores attack presses and blocks: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; a.buf.push({ k: 'k', t: G.tick }); b.buf.push({ k: 'w', t: G.tick }); const ev = run(G, 30, () => { b.hold = 0; });
  ok(ev.hit && b.hp < 95, `attacking defender gets hit: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; b.s = 'land'; b.st = 0; a.buf.push({ k: 'k', t: G.tick }); const ev = run(G, 30, () => { b.hold = 16; });
  ok(!ev.hit && ev.blk, 'block cancels landing recovery'); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; a.buf.push({ k: 'w', t: G.tick }); const ev = run(G, 40, () => { b.hold = 16; });
  ok(ev.blk && b.hp === 100, `normal blocked hits cost no HP: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.ch = 0; a.en = 100; a.x = 500; b.x = 700; a.buf.push({ k: '1', t: G.tick }); const ev = run(G, 80, () => { b.hold = 16 | 8; });
  ok(ev.blk && !ev.hit, 'crouch block stops high projectiles'); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 660; a.en = 100; a.buf.push({ k: '3', t: G.tick }); run(G, 30, i => { b.hold = 16; });
  ok(b.hp < 95, `standing defender cannot block sweep: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 660; a.en = 100; a.buf.push({ k: '3', t: G.tick }); run(G, 30, i => { b.hold = 8 | 16; });
  ok(b.hp >= 98, `crouching defender blocks sweep: hp=${b.hp}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 670; run(G, 30, i => { a.hold = 2; b.hold = 16; if (i === 2) a.buf.push({ k: 'w', t: G.tick }); if (i > 3) a.hold = 0; });
  ok(b.hp < 92 && b.s === 'down', `throw beats auto-block: hp=${b.hp} s=${b.s}`); }
// Corner escape: neutral jump with back to wall goes over the opponent
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 70; b.x = 118; run(G, 60, i => { a.hold = i < 2 ? 4 : 0; });
  ok(a.x > b.x, `corner neutral jump crosses over: a=${a.x | 0} b=${b.x | 0}`); }
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 1210; b.x = 1162; a.f = -1; b.f = 1; run(G, 60, i => { a.hold = i < 2 ? 4 : 0; });
  ok(a.x < b.x, `right corner neutral jump crosses over: a=${a.x | 0} b=${b.x | 0}`); }

// Ability cutscene: freezes the simulation for C.CS ticks and drops buffered inputs
{ const G = fight(), a = G.f[0], b = G.f[1]; a.en = 100; a.buf.push({ k: '4', t: G.tick }); S.step(G);
  ok(G.cs === S.C.CS, `ability starts cutscene: cs=${G.cs}`);
  const ax = a.x, bx = b.x, tm = G.timer, st = a.st; b.hold = 2; b.buf.push({ k: 'p', t: G.tick });
  for (let i = 0; i < S.C.CS; i++) S.step(G);
  ok(G.cs === 0 && a.x === ax && b.x === bx && G.timer === tm && a.st === st && b.buf.length === 0, `cutscene freezes fighters and timer: st=${a.st} timer=${G.timer}`);
  S.step(G); ok(a.st === st + 1, 'simulation resumes after cutscene'); }
ok(S.CH.every(c => c.ab[3].cd >= 900 && c.ab[3].cost >= 55 && c.ab.slice(0, 3).every(a => a.cost <= 20 && a.cd < c.ab[3].cd)), 'super is rare (cd >= 15 s, cost >= 55), abilities cheap');

// Cutscene is cancelled when the caster is KO'd/interrupted in the same tick
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 500; b.x = 580; a.hp = 3; a.en = 100;
  b.buf.push({ k: 'k', t: G.tick }); for (let i = 0; i < 4; i++) S.step(G);
  a.buf.push({ k: '4', t: G.tick }); for (let i = 0; i < 6 && G.phase === 'fight'; i++) S.step(G);
  ok(!(G.cs > 0 && (G.phase !== 'fight' || a.s !== 'attack')), `no freeze for interrupted ability: cs=${G.cs} phase=${G.phase} s=${a.s}`); }
// Guard breaks after GB_N blocked hits in a row
{ const G = fight(), a = G.f[0], b = G.f[1]; let gb = 0;
  for (let n = 0; n < S.C.GB_N && !gb; n++) { a.x = 560; b.x = 660; a.buf.push({ k: 'k', t: G.tick }); const ev = run(G, 30, () => { b.hold = 16; }); gb += ev.gb || 0; }
  ok(gb === 1 && b.hp === 100, `guard break after ${S.C.GB_N} blocks: gb=${gb} hp=${b.hp}`); }
// Buffered attack never cancels a held block on the first idle tick after recovery
{ const G = fight(), a = G.f[0]; a.buf.push({ k: 'k', t: G.tick }); run(G, 25);
  a.buf.push({ k: 'k', t: G.tick }); run(G, 6, () => { a.hold = 16; });
  ok(a.s === 'idle' && a.back, `held block beats buffered attack after recovery: s=${a.s} back=${a.back}`); }
// Held block also stops combo-chaining out of a connected attack
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 660; a.buf.push({ k: 'k', t: G.tick }); run(G, 16);
  a.buf.push({ k: 'w', t: G.tick }); run(G, 30, () => { a.hold = 16; });
  ok(a.s === 'idle' && a.back, `held block stops combo chain: s=${a.s} atk=${a.atk} back=${a.back}`); }
