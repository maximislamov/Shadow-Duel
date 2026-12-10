const S = require('../public/sim.js');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function fight() { const G = S.newGame(); S.startMatch(G); while (G.phase !== 'fight') S.step(G); return G; }
function run(G, n, fn) { const ev = {}; for (let i = 0; i < n; i++) { fn && fn(i); S.step(G); G.ev.forEach(e => ev[e.e] = (ev[e.e] || 0) + 1); G.ev = []; } return ev; }
// 1) spam slash midscreen, defender holds back from first hit
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 560; b.x = 680; let first = false, hits = 0;
  run(G, 600, i => { if (i % 6 === 0) a.buf.push({ k: 'w', t: G.tick }); if (b.hp < 100) first = true; b.hold = first ? 2 : 0; });
  ok(b.hp > 40, `slash spam w/ block after 1st hit: hpB=${b.hp}`); }
// 2) corner punch spam vs holding block -> gaps exist & no chip KO
{ const G = fight(), a = G.f[0], b = G.f[1]; b.x = 1210; a.x = 1130;
  let gaps = 0, wasStun = false;
  run(G, 900, i => { if (i % 3 === 0) a.buf.push({ k: 'p', t: G.tick }); b.hold = 2; const st = b.s === 'bstun'; if (wasStun && !st) gaps++; wasStun = st; });
  ok(b.hp >= 1 && G.phase === 'fight', `corner blockstring no chip KO: hpB=${b.hp}`); ok(gaps > 3, `blockstring has gaps: ${gaps}`); }
// 3) corner punch spam no block -> limited combo
{ const G = fight(), a = G.f[0], b = G.f[1]; b.x = 1210; a.x = 1130; let maxC = 0;
  run(G, 400, i => { if (i % 3 === 0) a.buf.push({ k: ['p', 'k', 'w'][i % 9 / 3 | 0], t: G.tick }); maxC = Math.max(maxC, b.combo); });
  ok(maxC <= 4, `combo length capped: max combo ${maxC + 1}`); }
// 4) trade
{ const G = fight(), a = G.f[0], b = G.f[1]; a.x = 600; b.x = 660; a.hp = b.hp = 5;
  a.buf.push({ k: 'p', t: G.tick + 1 }); b.buf.push({ k: 'p', t: G.tick + 1 }); run(G, 40);
  ok(a.hp <= 0 && b.hp <= 0 && G.rw === -1, `simultaneous punch trades: hpA=${a.hp} hpB=${b.hp} rw=${G.rw}`); }
// 5) SOCD
{ const G = fight(), a = G.f[0]; const x0 = a.x; run(G, 30, () => { a.hold = 3; }); ok(a.x === x0 && !a.back, 'L+R neutral'); }
// 6) projectile cleared after round end
{ const G = fight(), a = G.f[0], b = G.f[1]; a.en = 100; a.buf.push({ k: 's', t: G.tick }); run(G, 16); b.hp = 0; run(G, 2);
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
