(function (root) {
  'use strict';
  const SIM = typeof module !== 'undefined' && module.exports ? require('./sim.js') : root.SIM;
  const { C, ATK } = SIM;
  const LEVELS = ['weak', 'medium', 'strong', 'expert'];
  const LABELS = { weak: 'Schwach', medium: 'Mittel', strong: 'Stark', expert: 'Sehr stark' };
  const PARAMS = {
    weak: { react: 8, blockChance: 0.49, correctBlock: 0.4, aggression: 0.42, spacing: 60, comboChance: 0, punishChance: 0.05, useSpecial: false, mistake: 0.2, interval: 12 },
    medium: { react: 7, blockChance: 0.5, correctBlock: 0.7, aggression: 0.45, spacing: 35, comboChance: 0.3, punishChance: 0.35, useSpecial: true, mistake: 0.15, interval: 8 },
    strong: { react: 6, blockChance: 0.78, correctBlock: 0.9, aggression: 0.65, spacing: 15, comboChance: 0.7, punishChance: 0.75, useSpecial: true, mistake: 0.05, interval: 5 },
    expert: { react: 5, blockChance: 0.93, correctBlock: 0.98, aggression: 0.8, spacing: 6, comboChance: 0.95, punishChance: 0.95, useSpecial: true, mistake: 0.02, interval: 3 }
  };

  function mulberry32(seed) {
    let state = seed >>> 0;
    return function () {
      state += 0x6D2B79F5;
      let x = state;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function create(level, seed) {
    const selectedLevel = LEVELS.indexOf(level) < 0 ? 'weak' : level;
    const p = PARAMS[selectedLevel];
    const isWeak = selectedLevel === 'weak';
    const random = mulberry32(seed === undefined ? 1 : seed);
    const seenProjectiles = new WeakMap();
    let hold = 0, nextDecision = 0, seenAttack = '', blockAttack = '', lastWasDown = false;

    function directionToward(F, O) { return O.x < F.x ? 1 : 2; }
    function directionAway(F, O) { return directionToward(F, O) === 1 ? 2 : 1; }
    function attackFor(F, O, distance) {
      if (F.y > 0) return distance > 140 ? 'w' : random() < 0.45 ? 'w' : 'k';
      if (O.y > 45) return distance < 170 ? 'k' : null;
      if (distance > 135) return distance <= 188 ? 'w' : null;
      if (distance > 102) {
        if (isWeak && distance <= 130) return random() < 0.68 ? 'p' : 'k';
        return random() < 0.62 ? 'k' : 'w';
      }
      if (distance > 65) return random() < 0.63 ? 'p' : 'k';
      if (O.cr && random() < 0.45) return 'k';
      return random() < 0.72 ? 'p' : 'k';
    }
    function reactToAttack(G, F, O, idx) {
      if (O.s !== 'attack' || !ATK[O.atk]) { seenAttack = ''; blockAttack = ''; return null; }
      const key = `${G.tick - O.st}:${O.atk}`;
      if (key !== seenAttack) { seenAttack = key; blockAttack = ''; }
      const A = ATK[O.atk];
      if (O.st + 1 < p.react || O.st >= A.su + A.ac || F.y > 0) return null;
      if (blockAttack !== key) {
        blockAttack = key;
        if (random() >= p.blockChance) return null;
        const correct = random() < p.correctBlock;
        const low = A.lvl === 'low' ? correct : A.lvl === 'high' || A.lvl === 'air' ? !correct : false;
        hold = directionAway(F, O) | (low ? 8 : 0);
      }
      return { hold, press: null };
    }
    function reactToProjectile(G, F, idx) {
      for (const P of G.proj) {
        if (P.dead || P.o === idx || (F.x - P.x) * P.vx <= 0) continue;
        if (!seenProjectiles.has(P)) seenProjectiles.set(P, G.tick);
        if (G.tick - seenProjectiles.get(P) < p.react) continue;
        const frames = Math.abs(F.x - P.x) / Math.max(1, Math.abs(P.vx));
        if (frames <= p.react + 12) {
          hold = directionAway(F, G.f[1 - idx]);
          return { hold, press: null };
        }
      }
      return null;
    }

    return {
      think(G, idx) {
        const F = G.f[idx], O = G.f[1 - idx];
        if (G.phase !== 'fight' || !F || !O) return { hold, press: null };
        const distance = Math.abs(O.x - F.x);
        const incoming = reactToAttack(G, F, O, idx);
        if (incoming) return incoming;
        const projectile = reactToProjectile(G, F, idx);
        if (projectile) return projectile;

        if (blockAttack && (O.s !== 'attack' || !ATK[O.atk] || O.st >= ATK[O.atk].su + ATK[O.atk].ac)) blockAttack = '';
        const attackData = O.s === 'attack' && ATK[O.atk];
        const recovering = !!(attackData && O.st >= attackData.su + attackData.ac);
        const inPunishRange = recovering && O.st >= p.react && distance <= Math.max(170, (attackData.rng && attackData.rng[1] + 25) || 170);
        if (inPunishRange && random() < p.punishChance && F.s !== 'attack') {
          const press = attackFor(F, O, distance) || (distance > 135 ? 'w' : 'k');
          hold = 0;
          return { hold, press };
        }

        if (F.s === 'attack' && F.conn && F.st >= (ATK[F.atk] ? ATK[F.atk].su + ATK[F.atk].ac : Infinity) && F.chain.length < 2 && random() < p.comboChance) {
          const press = attackFor(F, O, distance);
          if (press && (press === 'p' ? 'punch' : press === 'k' ? ((F.hold & 8) ? 'sweep' : 'kick') : 'slash') !== F.atk) {
            hold = 0;
            return { hold, press };
          }
        }

        if (G.tick < nextDecision) return { hold, press: null };
        nextDecision = G.tick + p.interval;
        if (random() < p.mistake) {
          const toward = directionToward(F, O), away = toward === 1 ? 2 : 1;
          hold = random() < 0.5 ? 0 : random() < 0.5 ? away : toward;
          return { hold, press: null };
        }

        const toward = directionToward(F, O), away = toward === 1 ? 2 : 1;
        const target = Math.max(65, Math.min(160, (isWeak ? 132 : 118) + (random() * 2 - 1) * p.spacing * 0.45));
        const cornered = (F.x < C.L + 75 && toward === 2) || (F.x > C.R - 75 && toward === 1);
        let press = null;

        if (p.useSpecial && F.en >= 100 && distance > 145 && random() < p.aggression) {
          hold = 0;
          press = 's';
        } else if (F.s === 'down' && F.st >= 52) {
          hold = 4 | (cornered ? toward : 0);
        } else if (F.s === 'jump') {
          hold = 0;
          const attackHeight = O.cr ? C.CROUCH + 10 : C.STAND + 10;
          if (F.y <= attackHeight && distance < 178 && random() < p.aggression) press = attackFor(F, O, distance);
        } else if (distance > target + 28) {
          hold = cornered ? 4 | toward : toward;
          if (distance > 235 && random() < p.aggression * 0.16) hold |= 4;
        } else {
          const canHit = distance <= 188 && F.s !== 'attack';
          if (canHit && random() < p.aggression) press = attackFor(F, O, distance);
          if (!press && distance < (isWeak ? 78 : 73) && !cornered && random() < (isWeak ? 0.55 : 0.24 * p.aggression)) hold = away;
          else if (!press && distance < 165 && (F.x < C.L + 55 || F.x > C.R - 55)) hold = 4 | toward;
          else hold = 0;
        }
        if (press) hold = 0;
        if (F.s === 'down' && lastWasDown && F.st < 52) hold = 0;
        lastWasDown = F.s === 'down';
        return { hold, press };
      }
    };
  }

  const API = { LEVELS, LABELS, create };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.AI = API;
})(typeof window !== 'undefined' ? window : this);
