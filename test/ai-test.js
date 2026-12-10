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
  if (!validOutput(result)) valid.count++;
  F.hold = result.hold;
  if (result.press && F.buf.length < 6) F.buf.push({ k: result.press, t: G.tick });
}
function validOutput(result) {
  return !!result && Number.isInteger(result.hold) && result.hold >= 0 && result.hold <= 15 && [null, 'p', 'k', 'w', 's', '1', '2', '3', '4', 'l', 'r'].includes(result.press);
}

function botDriver(level, seed, valid) {
  const bot = AI.create(level, seed);
  return (G, idx) => apply(G, idx, bot.think(G, idx), valid);
}

function masherDriver(seed) {
  const random = rng(seed);
  let next = Math.floor(random() * 11);
  return (G, idx, frame) => {
    if (frame < next) return;
    next = frame + 11;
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

function beginnerDriver() {
  return (G, idx, frame) => {
    const F = G.f[idx], O = G.f[1 - idx];
    F.hold = O.x < F.x ? 1 : 2;
    if (frame % 28 === 0 && F.buf.length < 6) F.buf.push({ k: Math.floor(frame / 28) % 2 ? 'k' : 'p', t: G.tick });
  };
}

function blockerDriver() {
  return (G, idx) => {
    const F = G.f[idx], O = G.f[1 - idx];
    F.hold = O.x < F.x ? 2 : 1;
  };
}

function jumpInDriver(seed, attack) {
  const random = rng(seed);
  let jumpStart = null, attackDelay = 0, attacked = false;
  return (G, idx, frame) => {
    const F = G.f[idx], O = G.f[1 - idx], toward = O.x < F.x ? 1 : 2;
    F.hold = toward | 4;
    const jumping = F.s === 'jump' || (F.s === 'attack' && (F.atk === 'akick' || F.atk === 'aslash'));
    if (jumping) {
      if (jumpStart === null) {
        jumpStart = frame;
        attackDelay = 6 + Math.floor(random() * 9);
        attacked = false;
      }
      if (!attacked && frame - jumpStart >= attackDelay && F.buf.length < 6) {
        F.buf.push({ k: attack, t: G.tick });
        attacked = true;
      }
    } else if (jumpStart !== null) { jumpStart = null; attacked = false; }
  };
}

function sweepBeginnerDriver() {
  return (G, idx, frame) => {
    const F = G.f[idx], O = G.f[1 - idx];
    F.hold = O.x < F.x ? 1 : 2;
    if (frame % 27 === 0 && F.buf.length < 6) {
      F.hold |= 8;
      F.buf.push({ k: 'k', t: G.tick });
    }
  };
}

function idleDriver() {
  return (G, idx) => { G.f[idx].hold = 0; };
}

function runMatch(drivers, seed, maxTicks = 60000) {
  const G = S.newGame();
  S.startMatch(G);
  let rounds = 0, koRounds = 0, tick = 0;
  const sweeps = [0, 0];
  while (G.phase !== 'matchEnd' && tick < maxTicks) {
    if (G.phase === 'fight') for (let i = 0; i < 2; i++) if (drivers[i]) drivers[i](G, i, tick);
    S.step(G);
    for (const e of G.ev) {
      if (e.e === 'ko') { rounds++; if (e.why === 'ko') koRounds++; }
      if (e.e === 'sw' && e.a === 'sweep') sweeps[e.i]++;
    }
    G.ev.length = 0;
    tick++;
  }
  return { winner: G.mw, ticks: tick, rounds, koRounds, sweeps, wins: G.f.map(f => f.wins), ended: G.phase === 'matchEnd' };
}

const levels = AI.LEVELS;
const valid = { count: 0 };
let seedBase = 27011;
const lowerRates = [];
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
    const rate = wins / 30, min = hi === 3 && lo === 0 ? 0.9 : 0.65;
    lowerRates.push({ high: levels[hi], low: levels[lo], wins, rate });
    ok(rate >= min, `${levels[hi]} beats ${levels[lo]}: ${wins}/30${ties ? ` (${ties} ties)` : ''}`);
  }
}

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
  masherRates[levels[li]] = { wins, rate };
  if (li === 0) ok(rate <= 0.85, `weak vs random masher: ${wins}/30`);
  if (li === 3) ok(rate >= 0.9, `expert vs random masher: ${wins}/30`);
}

const idleRates = {};
for (const level of levels) {
  let wins = 0, koWins = 0;
  for (let m = 0; m < 12; m++) {
    const botIndex = m % 2, seed = seedBase++;
    const drivers = [];
    drivers[botIndex] = botDriver(level, seed * 17 + 1, valid);
    drivers[1 - botIndex] = idleDriver();
    const result = runMatch(drivers, seed);
    if (result.winner === botIndex) wins++;
    if (result.winner === botIndex && result.rounds > 0 && result.koRounds === result.rounds) koWins++;
    if (!result.ended) valid.count++;
  }
  idleRates[level] = { wins, koWins };
  ok(wins === 12 && koWins === 12, `${level} KOs idle dummy: ${koWins}/12 matches`);
}

const beginnerRates = {};
for (const level of ['weak', 'expert']) {
  let wins = 0;
  for (let m = 0; m < 30; m++) {
    const botIndex = m % 2, seed = seedBase++;
    const drivers = [];
    drivers[botIndex] = botDriver(level, seed * 7 + 1, valid);
    drivers[1 - botIndex] = beginnerDriver();
    const result = runMatch(drivers, seed);
    if (result.winner === 1 - botIndex) wins++;
    if (!result.ended) valid.count++;
  }
  const rate = wins / 30;
  beginnerRates[level] = { wins, rate };
  if (level === 'weak') ok(rate >= 0.7, `beginner beats weak: ${wins}/30`);
  else ok(rate <= 0.1, `expert beats beginner: ${30 - wins}/30`);
}

const blockerRates = {};
for (const level of ['medium', 'strong', 'expert']) {
  let wins = 0, rounds = 0, koRounds = 0, sweeps = 0;
  for (let m = 0; m < 30; m++) {
    const botIndex = m % 2, seed = seedBase++;
    const drivers = [];
    drivers[botIndex] = botDriver(level, seed * 11 + 1, valid);
    drivers[1 - botIndex] = blockerDriver();
    const result = runMatch(drivers, seed);
    if (result.winner === botIndex) wins++;
    rounds += result.rounds;
    koRounds += result.koRounds;
    sweeps += result.sweeps[botIndex];
    if (!result.ended) valid.count++;
  }
  const rate = wins / 30, koRate = rounds ? koRounds / rounds : 0;
  blockerRates[level] = { wins, rate, koRounds, rounds, koRate, sweeps };
  ok(rate >= 0.8, `${level} beats standing blocker: ${wins}/30`);
  ok(koRate >= 0.5, `${level} standing-blocker rounds end by KO: ${koRounds}/${rounds}`);
  ok(sweeps > 0, `${level} uses sweeps vs standing blocker: ${sweeps}`);
}

function blockTrial(level, atk, seed, distance = 95, attacksToRun = 50) {
  const G = S.newGame();
  S.startMatch(G);
  while (G.phase !== 'fight') S.step(G);
  const botIndex = 1, F = G.f[botIndex], attacker = G.f[0];
  let think = AI.create(level, seed);
  let attacks = 0, blocks = 0, hits = 0, ticks = 0;
  while (attacks < attacksToRun && ticks < 18000) {
    F.x = 600; attacker.x = 600 - distance;
    F.f = -1; attacker.f = 1;
    if (attacker.s !== 'attack') {
      F.s = 'idle'; F.st = 0; F.y = F.vy = F.vx = 0; F.hp = 100; F.en = 0; F.cr = false; F.back = false; F.inv = 0; F.atk = ''; F.hit = false; F.conn = false; F.chain = []; F.buf.length = 0; F.hold = 0;
      think = AI.create(level, seed + attacks);
      attacker.s = 'attack'; attacker.atk = atk; attacker.st = 0; attacker.hit = false; attacker.conn = false; attacker.chain = []; attacker.cr = atk === 'sweep'; attacker.inv = 0; attacker.vx = attacker.vy = 0;
      attacks++;
    }
    const r = think.think(G, botIndex);
    if (!validOutput(r)) valid.count++;
    F.hold = r.hold;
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

const reactionRates = {};
for (const [level, atk] of [['expert', 'punch'], ['expert', 'sweep'], ['weak', 'punch'], ['weak', 'sweep']]) {
  const result = blockTrial(level, atk, seedBase++, 95, 50);
  const rate = result.blocks / result.attacks;
  reactionRates[`${level}-${atk}`] = { blocks: result.blocks, rate };
  if (level === 'expert' && atk === 'punch') ok(rate <= 0.6, `expert reaction blocks isolated punches at 95px: ${result.blocks}/50`);
  if (level === 'expert' && atk === 'sweep') ok(rate >= 0.6, `expert reaction blocks isolated sweeps: ${result.blocks}/50`);
  if (level === 'weak') ok(rate <= 0.35, `weak reaction blocks isolated ${atk}s: ${result.blocks}/50`);
}

function projectileTrial(level, seed) {
  const G = S.newGame();
  S.startMatch(G);
  while (G.phase !== 'fight') S.step(G);
  const botIndex = 1, F = G.f[botIndex], O = G.f[0], bot = AI.create(level, seed);
  F.x = 840; F.f = -1; O.x = 430; O.f = 1;
  G.proj.push({ x: F.x - 350, vx: S.PROJ.v, o: 0, dead: false });
  let blocked = false, hit = false, ticks = 0;
  while (G.proj.length && ticks < 90 && !(G.proj[0].vx > 0 ? G.proj[0].x > F.x + S.PROJ.w + 20 : G.proj[0].x < F.x - S.PROJ.w - 20)) {
    const result = bot.think(G, botIndex);
    if (!validOutput(result)) valid.count++;
    F.hold = result.hold;
    S.step(G);
    for (const e of G.ev) {
      if (e.e === 'blk' && e.i === botIndex) blocked = true;
      if (e.e === 'hit' && e.i === botIndex) hit = true;
    }
    G.ev.length = 0;
    ticks++;
  }
  const passed = G.proj.length && (G.proj[0].vx > 0 ? G.proj[0].x > F.x + S.PROJ.w + 20 : G.proj[0].x < F.x - S.PROJ.w - 20);
  return !hit && (blocked || G.proj.length === 0 || passed);
}

const projectileRates = {};
for (const level of ['weak', 'expert']) {
  let avoided = 0;
  for (let i = 0; i < 100; i++) if (projectileTrial(level, seedBase++)) avoided++;
  const rate = avoided / 100;
  projectileRates[level] = { avoided, rate };
  if (level === 'weak') ok(rate <= 0.4, `weak blocks/avoids isolated orbs: ${avoided}/100`);
  else ok(rate >= 0.6, `expert blocks/avoids isolated orbs: ${avoided}/100`);
}

const jumpRates = {};
for (const attack of ['w', 'k']) {
  jumpRates[attack] = {};
  for (const level of ['medium', 'strong', 'expert']) {
    let wins = 0;
    for (let m = 0; m < 30; m++) {
      const botIndex = m % 2, seed = seedBase++;
      const drivers = [];
      drivers[botIndex] = botDriver(level, seed * 13 + 1, valid);
      drivers[1 - botIndex] = jumpInDriver(seed * 17 + 7, attack);
      const result = runMatch(drivers, seed);
      if (result.winner === botIndex) wins++;
      if (!result.ended) valid.count++;
    }
    const rate = wins / 30;
    jumpRates[attack][level] = { wins, rate };
    const minimum = level === 'medium' ? 0.4 : level === 'strong' ? 0.7 : 0.85;
    ok(rate >= minimum, `${level} beats ${attack === 'w' ? 'L' : 'K'} jump-in spammer: ${wins}/30`);
  }
}

for (const level of levels) {
  const G = S.newGame();
  S.startMatch(G);
  while (G.phase !== 'fight') S.step(G);
  const F = G.f[1], O = G.f[0], bot = AI.create(level, seedBase++);
  let sweeps = 0;
  for (let i = 0; i < 300; i++) {
    F.x = 600; F.y = F.vx = F.vy = 0; F.s = 'idle'; F.st = 0; F.f = -1;
    O.x = 500; O.y = 80; O.s = 'jump'; O.st = 12; O.f = 1;
    G.tick = i * 20;
    const result = bot.think(G, 1);
    if (!validOutput(result)) valid.count++;
    if (O.y > 0 && result.press === 'k' && (result.hold & 8)) sweeps++;
  }
  ok(sweeps === 0, `${level} never starts a sweep while opponent is airborne`);
}

let sweepBeginnerWins = 0;
for (let m = 0; m < 30; m++) {
  const botIndex = m % 2, seed = seedBase++;
  const drivers = [];
  drivers[botIndex] = botDriver('weak', seed * 19 + 3, valid);
  drivers[1 - botIndex] = sweepBeginnerDriver();
  const result = runMatch(drivers, seed);
  if (result.winner === 1 - botIndex) sweepBeginnerWins++;
  if (!result.ended) valid.count++;
}
ok(sweepBeginnerWins / 30 >= 0.5, `sweep-spammer beginner beats weak: ${sweepBeginnerWins}/30`);

{
  const G = S.newGame();
  S.startMatch(G);
  while (G.phase !== 'fight') S.step(G);
  const bot = AI.create('expert', seedBase++);
  let awayTicks = 0;
  for (let i = 0; i < 300; i++) {
    const F = G.f[1], O = G.f[0];
    F.x = 850; F.f = -1; F.y = F.vx = F.vy = 0; F.s = 'idle'; F.st = 0;
    O.x = 150; O.f = 1;
    if (i % 12 === 0 && O.buf.length < 6) O.buf.push({ k: 'w', t: G.tick });
    const r = bot.think(G, 1);
    if (!validOutput(r)) valid.count++;
    F.hold = r.hold;
    if (r.hold & 2) awayTicks++;
    S.step(G);
    G.ev.length = 0;
  }
  ok(awayTicks <= 10, `far whiff causes back-holds on ${awayTicks}/300 ticks`);
}

{
  const seed = 880013;
  const first = AI.create('expert', seed), second = AI.create('expert', seed);
  const G = S.newGame();
  S.startMatch(G);
  while (G.phase !== 'fight') S.step(G);
  first.think(G, 1);
  first.reset();
  const b = first.think(G, 1), c = second.think(G, 1);
  ok(JSON.stringify(b) === JSON.stringify(c), 'bot reset reproduces its seeded decision');
}
const deterministicSeed = 880017;
const d1 = runMatch([botDriver('expert', deterministicSeed, valid), masherDriver(deterministicSeed + 1)], deterministicSeed);
const d2 = runMatch([botDriver('expert', deterministicSeed, valid), masherDriver(deterministicSeed + 1)], deterministicSeed);
ok(JSON.stringify(d1) === JSON.stringify(d2), 'same AI and opponent seeds produce identical match results');
ok(valid.count === 0, `all matches ended and bot outputs stayed valid (invalid=${valid.count})`);

console.log('\nWin rates vs lower difficulty:');
console.log('Higher      Lower       Wins   Rate');
for (const row of lowerRates) console.log(`${row.high.padEnd(12)}${row.low.padEnd(12)}${String(row.wins).padStart(2)} / 30  ${(row.rate * 100).toFixed(1)}%`);
console.log('\nWin rates vs random masher:');
for (const level of levels) console.log(`${level.padEnd(12)}${String(masherRates[level].wins).padStart(2)} / 30  ${(masherRates[level].rate * 100).toFixed(1)}%`);
console.log('\nIdle-dummy KO results:');
for (const level of levels) console.log(`${level.padEnd(12)}${idleRates[level].koWins}/12 matches by KO`);
console.log('\nBeginner win rates against bots:');
for (const level of ['weak', 'expert']) console.log(`${level.padEnd(12)}${String(beginnerRates[level].wins).padStart(2)} / 30  ${(beginnerRates[level].rate * 100).toFixed(1)}%`);
console.log('\nStanding-blocker results:');
for (const level of ['medium', 'strong', 'expert']) {
  const r = blockerRates[level];
  console.log(`${level.padEnd(12)}${String(r.wins).padStart(2)} / 30  KO rounds ${r.koRounds}/${r.rounds} (${(r.koRate * 100).toFixed(1)}%), sweeps ${r.sweeps}`);
}
console.log('\nReaction block rates:');
for (const [key, value] of Object.entries(reactionRates)) console.log(`${key.padEnd(18)}${value.blocks}/50 (${(value.rate * 100).toFixed(1)}%)`);
console.log('\nProjectile avoidance rates:');
for (const level of ['weak', 'expert']) console.log(`${level.padEnd(12)}${projectileRates[level].avoided}/100 (${(projectileRates[level].rate * 100).toFixed(1)}%)`);
console.log('\nJump-in win rates:');
for (const attack of ['w', 'k']) {
  console.log(`${attack === 'w' ? 'L' : 'K'} variant:`);
  for (const level of ['medium', 'strong', 'expert']) {
    const rate = jumpRates[attack][level];
    console.log(`${level.padEnd(12)}${String(rate.wins).padStart(2)} / 30  ${(rate.rate * 100).toFixed(1)}%`);
  }
}
console.log(`Sweep-spammer beginner vs weak: ${sweepBeginnerWins}/30`);
