// Balance harness: node test/balance.js [matches]  — bot-vs-bot rates per level, character and weapon.
const S = require('../public/sim.js');
const AI = require('../public/ai.js');
const N = Number(process.argv[2]) || 60;
function run(lv, lo, seed) {
  const G = S.newGame();
  for (let i = 0; i < 2; i++) S.setLoadout(G, i, lo[i][0], lo[i][1]);
  S.startMatch(G);
  const bots = [AI.create(lv[0], seed * 3 + 1), AI.create(lv[1], seed * 3 + 2)];
  const ab = [0, 0];
  for (let t = 0; G.phase !== 'matchEnd' && t < 60000; t++) {
    if (G.phase === 'fight') for (let i = 0; i < 2; i++) { const r = bots[i].think(G, i); const F = G.f[i]; F.hold = r.hold; if (r.press && F.buf.length < 6) F.buf.push({ k: r.press, t: G.tick }); }
    S.step(G);
    for (const e of G.ev) if (e.e === 'sw' && e.ab !== undefined) ab[e.i]++;
    G.ev.length = 0;
  }
  return { w: G.mw, ab };
}
const L = AI.LEVELS;
const mode = process.argv[3] || 'all', LV = process.env.LV || 'strong';
if (mode === 'all' || mode === 'lv') {
  for (let hi = 1; hi < 4; hi++) for (let lo = 0; lo < hi; lo++) {
    let w = 0;
    for (let m = 0; m < N; m++) { const h = m % 2, lv = []; lv[h] = L[hi]; lv[1 - h] = L[lo]; if (run(lv, [[0, 0], [0, 0]], 1000 + m).w === h) w++; }
    console.log(`${L[hi]} vs ${L[lo]}: ${(100 * w / N).toFixed(0)}%`);
  }
}
if (mode === 'all' || mode === 'ch') {
  const nC = S.CH.length, sc = Array(nC).fill(0), gm = Array(nC).fill(0);
  for (let a = 0; a < nC; a++) for (let b = 0; b < nC; b++) if (a !== b) {
    let w = 0;
    for (let m = 0; m < N; m++) { const h = m % 2, lo = []; lo[h] = [a, 0]; lo[1 - h] = [b, 0]; if (run([LV, LV], lo, 5000 + m).w === h) w++; }
    sc[a] += w; gm[a] += N;
    if (a < b) console.log(`${S.CH[a].name} vs ${S.CH[b].name}: ${(100 * w / N).toFixed(0)}%`);
  }
  sc.forEach((s, i) => console.log(`CH ${S.CH[i].name}: ${(100 * s / gm[i]).toFixed(0)}%`));
}
if (mode === 'all' || mode === 'wp') {
  const nW = S.WP.length, sc = Array(nW).fill(0), gm = Array(nW).fill(0);
  for (let a = 0; a < nW; a++) for (let b = 0; b < nW; b++) if (a !== b) {
    let w = 0;
    for (let m = 0; m < N; m++) { const h = m % 2, lo = []; lo[h] = [m % 4, a]; lo[1 - h] = [m % 4, b]; if (run([LV, LV], lo, 9000 + m).w === h) w++; }
    sc[a] += w; gm[a] += N;
  }
  sc.forEach((s, i) => console.log(`WP ${S.WP[i].name}: ${(100 * s / gm[i]).toFixed(0)}%`));
}
