const S = require('../public/sim.js');
const AI = require('../public/ai.js');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const rng = seed => {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
};

function apply(G, idx, result, valid) {
  const F = G.f[idx];
  if (!result || !Number.isInteger(result.hold) || result.hold < 0 || result.hold > 15 || ![null, 'p', 'k', 'w', 's'].includes(result.press)) valid.count++;
  F.hold = result.hold;
  if (result.press && F.buf.length < 6) F.buf.push({ k: result.press, t: G.tick });
}

function botDriver(level, seed, valid) {
  const bot = AI.create(level, seed);
  return (G, idx) => apply(G, idx, bot.think(G, idx), valid);
}

function masherDriver(seed) {
  const random = rng(seed);
  let next = null;
  return (G, idx) => {
    if (next === null) {
      next = G.tick + Math.floor(random() * 11);
      if (G.tick < next) return;
    }
    if (G.tick < next) return;
    next = G.tick + 11;
    const F = G.f[idx], O = G.f[1 - idx], distance = Math.abs(F.x - O.x), r = random();
    const toward = O.x < F.x ? 1 : 2, away = toward === 1 ? 2 : 1;
    if (distance > 140) F.hold = r < 0.15 ? 4 : toward;
    else if (r < 0.25) F.hold = away;
    else if (r < 0.35) F.hold = away | 8;
    else {
      F.hold = 0;
      if (F.buf.length < 6) F.buf.push({ k: 'pkkws'[Math.floor(random() * 5)], t: G.tick });
    }
  };
}

function runMatch(drivers, seed) {
  const G = S.newGame();
  S.startMatch(G);
  let timeoutRounds = 0, rounds = 0, tick = 0;
  while (G.phase !== 'matchEnd' && tick < 60000) {
    if (G.phase === 'fight') {
      for (let i = 0; i < 2; i++) if (drivers[i]) drivers[i](G, i);
    }
    S.step(G);
    for (const e of G.ev) if (e.e === 'ko') { rounds++; if (e.why !== 'ko') timeoutRounds++; }
    G.ev.length = 0;
    tick++;
  }
  return { winner: G.mw, ticks: tick, rounds, timeoutRounds, wins: G.f.map(f => f.wins), ended: G.phase === 'matchEnd' };
}

const lowerRates = [];
const valid = { count: 0 };
const levels = AI.LEVELS;
let seedBase = 17001;
for (let hi = 1; hi < levels.length; hi++) {
  for (let lo = 0; lo < hi; lo++) {
    let wins = 0, ties = 0;
    for (let m = 0; m < 30; m++) {
      const highIndex = m % 2, lowIndex = 1 - highIndex, seed = seedBase++;
      const drivers = [];
      drivers[highIndex] = botDriver(levels[hi], seed * 3 + 1, valid);
      drivers[lowIndex] = botDriver(levels[lo], seed * 3 + 2, valid);
      const result = runMatch(drivers, seed);
      if (result.winner === highIndex) wins++;
      else if (result.winner < 0) ties++;
      if (!result.ended) valid.count++;
    }
    const rate = wins / 30;
    lowerRates.push({ high: levels[hi], low: levels[lo], wins, ties, rate });
    const min = hi === 3 && lo === 0 ? 0.9 : 0.65;
    ok(rate >= min, `${levels[hi]} beats ${levels[lo]}: ${wins}/30${ties ? ` (${ties} ties)` : ''}`);
  }
}
console.log('\nWin rates vs lower difficulty:');
console.log('Higher      Lower       Wins   Rate');
for (const row of lowerRates) console.log(`${row.high.padEnd(12)}${row.low.padEnd(12)}${String(row.wins).padStart(2)} / 30  ${(row.rate * 100).toFixed(1)}%`);

const masherRates = {};
for (let li = 0; li < levels.length; li++) {
  let wins = 0;
  for (let m = 0; m < 30; m++) {
    const botIndex = m % 2, seed = seedBase++;
    const drivers = [];
    drivers[botIndex] = botDriver(levels[li], seed * 5 + 1, valid);
    drivers[1 - botIndex] = masherDriver(seed * 5 + 2);
    const result = runMatch(drivers, seed);
    if (result.winner === botIndex) wins++;
    if (!result.ended) valid.count++;
  }
  const rate = wins / 30;
  masherRates[levels[li]] = rate;
  if (li === 0) ok(rate >= 0.25 && rate <= 0.85, `weak vs random masher: ${wins}/30`);
  if (li === 3) ok(rate >= 0.95, `expert vs random masher: ${wins}/30`);
}
console.log('\nWin rates vs random masher:');
for (const level of levels) console.log(`${level.padEnd(12)}${(masherRates[level] * 100).toFixed(1)}%`);

for (let li = 0; li < levels.length; li++) {
  for (let m = 0; m < 3; m++) {
    const botIndex = m % 2, seed = seedBase++;
    const drivers = [];
    drivers[botIndex] = botDriver(levels[li], seed * 7, valid);
    drivers[1 - botIndex] = G => { G.f[1 - botIndex].hold = 0; };
    const result = runMatch(drivers, seed);
    ok(result.ended && result.winner === botIndex && result.timeoutRounds === 0, `${levels[li]} KOs idle dummy: ${result.rounds} rounds, ${result.ticks} ticks`);
  }
}

function blockTrial(level, atk, seed) {
  const G = S.newGame(); S.startMatch(G);
  while (G.phase !== 'fight') S.step(G);
  const botIndex = 1, F = G.f[botIndex], attacker = G.f[0], think = AI.create(level, seed);
  let attacks = 0, blocks = 0, hits = 0, cooldown = 0, ticks = 0;
  while ((attacks < 50 || attacker.s === 'attack') && ticks < 12000) {
    F.x = 600; attacker.x = 500;
    F.f = -1; attacker.f = 1;
    if (attacker.s !== 'attack' && cooldown <= 0 && F.inv === 0 && ['idle', 'walk', 'crouch', 'bstun'].includes(F.s)) {
      attacker.s = 'attack'; attacker.atk = atk; attacker.st = 0; attacker.hit = false; attacker.conn = false; attacker.chain = [];
      attacker.cr = atk === 'sweep'; attacks++; cooldown = 8;
    }
    const r = think.think(G, botIndex);
    if (!r || !Number.isInteger(r.hold) || r.hold < 0 || r.hold > 15 || ![null, 'p', 'k', 'w', 's'].includes(r.press)) valid.count++;
    F.hold = r.hold;
    if (attacker.s !== 'attack' && cooldown > 0) cooldown--;
    S.step(G);
    for (const e of G.ev) {
      if (e.e === 'blk' && e.i === botIndex) blocks++;
      if (e.e === 'hit' && e.i === botIndex) hits++;
    }
    G.ev.length = 0;
    ticks++;
  }
  return { blocks, hits, attacks, ticks };
}

const expertSweep = blockTrial('expert', 'sweep', 901);
const expertPunch = blockTrial('expert', 'punch', 902);
const weakSweep = blockTrial('weak', 'sweep', 903);
const weakPunch = blockTrial('weak', 'punch', 904);
ok(expertSweep.blocks >= 40, `expert blocks sweeps: ${expertSweep.blocks}/50 (hits ${expertSweep.hits})`);
ok(expertPunch.blocks >= 40, `expert blocks punches: ${expertPunch.blocks}/50 (hits ${expertPunch.hits})`);
ok(weakSweep.blocks <= 20, `weak blocks sweeps: ${weakSweep.blocks}/50`);
ok(weakPunch.blocks <= 20, `weak blocks punches: ${weakPunch.blocks}/50`);

const deterministicSeed = 880013;
const d1 = runMatch([botDriver('expert', deterministicSeed, valid), masherDriver(deterministicSeed + 1)], deterministicSeed);
const d2 = runMatch([botDriver('expert', deterministicSeed, valid), masherDriver(deterministicSeed + 1)], deterministicSeed);
ok(JSON.stringify(d1) === JSON.stringify(d2), 'same AI and opponent seeds produce identical match results');
ok(valid.count === 0, `all matches ended and bot outputs stayed valid (invalid=${valid.count})`);
