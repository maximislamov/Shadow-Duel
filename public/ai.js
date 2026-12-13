(function (root) {
  'use strict';
  const SIM = typeof module !== 'undefined' && module.exports ? require('./sim.js') : root.SIM;
  const { C, ATK, CH } = SIM;
  const LEVELS = ['weak', 'medium', 'strong', 'expert'];
  const LABELS = { weak: 'Schwach', medium: 'Mittel', strong: 'Stark', expert: 'Sehr stark' };
  const PARAMS = {
    weak: { react: 20, blockChance: 0.2, correctBlock: 0.35, aggression: 0.24, spacing: 60, mistake: 0.45, interval: 18, comboChance: 0, punishChance: 0.05, guard: 0, sweepChance: 0.14, antiAir: 0, jumpProj: 0, useSpecial: false, abilityChance: 0.12, counterChance: 0, smart: 0, evade: 0, throwChance: 0.1, read: 0, panic: 0.7, fidget: 0.65, safe: 0, maxString: 2, rest: 60 },
    medium: { react: 13, blockChance: 0.45, correctBlock: 0.65, aggression: 0.45, spacing: 35, mistake: 0.15, interval: 8, comboChance: 0.3, punishChance: 0.35, guard: 0.1, sweepChance: 0.15, antiAir: 0.65, jumpProj: 0.2, useSpecial: true, abilityChance: 0.25, counterChance: 0.1, smart: 0, evade: 0.05, throwChance: 0.28, read: 0.45, panic: 0.15, fidget: 0.12, safe: 0.1, maxString: 3, rest: 70 },
    strong: { react: 9, blockChance: 0.7, correctBlock: 0.85, aggression: 0.3, spacing: 15, mistake: 0.05, interval: 6, comboChance: 0.65, punishChance: 0.7, guard: 0.2, sweepChance: 0.25, antiAir: 0.85, jumpProj: 0.4, useSpecial: true, abilityChance: 0.45, counterChance: 0.3, smart: 0.3, evade: 0.05, throwChance: 0.42, read: 0.55, panic: 0.05, fidget: 0.03, safe: 0.75, maxString: 3, rest: 50 },
    expert: { react: 6, blockChance: 0.8, correctBlock: 0.95, aggression: 0.3, spacing: 10, mistake: 0.02, interval: 5, comboChance: 0.95, punishChance: 1, guard: 0.15, sweepChance: 0.3, antiAir: 0.95, jumpProj: 0.5, useSpecial: true, abilityChance: 0.8, counterChance: 0.6, smart: 0.5, evade: 0.1, throwChance: 0.5, read: 0.7, panic: 0, fidget: 0, safe: 0.95, maxString: 3, rest: 40 }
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
    const initialSeed = seed === undefined ? 1 : seed;
    let random = mulberry32(initialSeed);
    let seenProjectiles = new WeakMap();
    let hold = 0, nextDecision = 0, seenAttack = '', blockAttack = '', blockHold = null, lastWasDown = false;
    let antiAirTarget = null, antiAirBlock = true, antiAirPressSent = false;

    function directionToward(F, O) { return O.x < F.x ? 1 : 2; }
    function directionAway(F, O) { return directionToward(F, O) === 1 ? 2 : 1; }
    function standingBlocker(O) { return (O.back && !O.cr) || (O.s === 'bstun' && !O.cr); }

    function weaponReach(F) { const A = ATK['slash' + (F.wp || 0)]; return A ? A.rng[1] : 160; }
    function abilityReady(F, i) { const ab = CH[F.ch || 0].ab[i]; return ab && F.cd && F.cd[i] === 0 && F.en >= ab.cost ? ab : null; }

    function lowPress(F) {
      const abs = CH[F.ch || 0].ab;
      for (let i = 0; i < abs.length; i++) if (ATK[abs[i].atk].lvl === 'low' && !ATK[abs[i].atk].act && abilityReady(F, i)) return String(i + 1);
      const W = ATK['slash' + (F.wp || 0)];
      return W && W.lvl === 'low' ? 'w' : 'k';
    }

    function chooseAbility(F, O, distance, cornered) {
      if (F.y > 0 || !F.cd || F.s === 'attack') return null;
      const smart = random() < p.smart;
      const order = [3, 0, 1, 2].filter(i => CH[F.ch || 0].ab[i]);
      for (const i of order) {
        const ab = abilityReady(F, i);
        if (!ab) continue;
        const A = ATK[ab.atk];
        let use = false;
        if (A.act === 'proj') use = distance > 230;
        else if (A.act === 'tele' && A.rng) use = distance > 150 && distance < 440 && O.s !== 'down' && O.s !== 'ko' && O.y <= 0;
        else if (A.act === 'tele') use = cornered || (!smart && distance > 200 && distance < 420 && random() < 0.4);
        else if (A.act === 'buff') {
          if (A.b === 'bh') use = F.hp < 75 && distance > 300;
          else use = !F[A.b] && distance < 360 && distance > 150;
        }
        else if (A.act === 'smoke') use = cornered || (distance < 110 && O.s === 'attack');
        else if (A.ctr) use = false;
        else if (A.roll && !A.rng) use = cornered && distance < 120;
        else if (A.roll) use = (cornered && distance < 120) || (distance > 60 && distance < 150 && O.s === 'attack');
        else if (A.lvl === 'high' && A.h && A.h[1] > 220) use = O.y > 40 && distance < 150;
        else if (A.leap) use = distance > 170 && distance < 300 && O.y <= 0;
        else if (A.rng) use = (A.lvl !== 'low' || standingBlocker(O) || random() < 0.4) && distance <= A.rng[1] + (A.lunge || 0) * A.su - 10 && O.s !== 'down' && O.s !== 'ko' && (!smart || !(O.back || O.s === 'bstun'));
        if (use) return String(i + 1);
      }
      return null;
    }

    function attackFor(F, O, distance) {
      let press;
      const reach = weaponReach(F);
      const toward = directionToward(F, O);
      if (F.y <= 0 && O.y <= 0 && O.back && O.s !== 'bstun' && random() < Math.min(1, p.read + 0.3)) {
        if (distance < 86 && random() < Math.min(0.9, p.throwChance * 2 + 0.2)) return { press: 'p', hold: toward };
        if (!O.cr && distance <= 125) { const lp = lowPress(F); if (lp !== 'k') return { press: lp, hold: lp === 'w' ? 0 : 0 }; }
        if (O.cr) return distance > 150 && distance < 260 && random() < 0.5 ? { press: null, hold: 4 | toward } : { press: null, hold: toward };
        if (distance < 220) return { press: null, hold: toward };
      }
      if (F.y <= 0 && O.y <= 0 && distance < 86 && O.back && O.s !== 'attack' && random() < p.throwChance) return { press: 'p', hold: toward };
      if (F.y <= 0 && O.y <= 0 && O.back && distance >= 86 && distance < 200 && random() < p.safe) return { press: null, hold: toward };
      if (F.y > 0) press = distance > 140 ? 'w' : random() < 0.45 ? 'w' : 'k';
      else if (O.y > 45) press = distance < 170 ? 'k' : null;
      else if (distance > 135) press = distance <= reach + 28 ? 'w' : null;
      else if (distance > 102) press = random() < 0.62 ? 'k' : 'w';
      else if (distance > 65) press = random() < 0.7 ? 'k' : 'w';
      else if (O.cr && random() < 0.45) press = 'k';
      else press = random() < 0.6 ? 'k' : 'w';

      if (F.y <= 0 && O.y <= 0 && distance <= 125 && random() < p.sweepChance * (standingBlocker(O) ? 2 : 1)) {
        const lp = lowPress(F); if (lp !== 'k') return { press: lp, hold: 0 };
      }
      if (press === 'w' && distance <= 135 && O.s !== 'attack' && O.s !== 'hit' && O.s !== 'down' && F.y <= 0 && O.y <= 0) {
        const A = ATK['slash' + (F.wp || 0)];
        if (A && A.su > 8 && random() < p.safe) press = 'k';
      }
      return press ? { press, hold: 0 } : null;
    }

    function reactToAttack(G, F, O, idx) {
      if (O.s !== 'attack' || !ATK[O.atk]) {
        seenAttack = ''; blockAttack = ''; blockHold = null;
        return null;
      }
      const A = ATK[O.atk];
      if (!A.rng) return null;
      if (Math.abs(O.x - F.x) > A.rng[1] + (A.lunge || 0) * A.su + 60) return null;
      const key = `${G.tick - O.st}:${O.atk}`;
      if (key !== seenAttack) {
        seenAttack = key; blockAttack = ''; blockHold = null;
      }
      if (blockAttack === key) return blockHold === null ? null : { hold: blockHold, press: null };
      if (O.st + 1 < p.react || O.st >= A.su + A.ac || F.y > 0) return null;
      blockAttack = key;
      if (F.cd && random() < p.counterChance && !A.air) {
        for (let i = 0; i < 4; i++) {
          const ab = abilityReady(F, i);
          if (ab && ATK[ab.atk].ctr && O.st + ATK[ab.atk].su + 1 < A.su + A.ac) {
            blockHold = null; hold = 0;
            return { hold: 0, press: String(i + 1) };
          }
        }
      }
      const isAbility = !/^(punch|kick|sweep|a?slash\d)$/.test(O.atk);
      if (isAbility && !F.hc && (F.s === 'idle' || F.s === 'walk' || F.s === 'crouch') && random() < p.evade) {
        blockHold = null; hold = 0;
        return { hold: 0, press: directionAway(F, O) === 1 ? 'l' : 'r' };
      }
      if (random() >= p.blockChance) {
        blockHold = null;
        hold = 0;
        if (random() < p.panic) return { hold: 0, press: random() < 0.5 ? 'w' : 'k' };
        return null;
      }
      const correct = random() < p.correctBlock;
      const low = A.lvl === 'low' ? correct : A.lvl === 'high' || A.lvl === 'air' ? !correct : false;
      blockHold = 16 | (low ? 8 : 0);
      hold = blockHold;
      return { hold: blockHold, press: null };
    }

    function reactToProjectile(G, F, idx) {
      for (const P of G.proj) {
        if (P.dead || P.o === idx || (F.x - P.x) * P.vx <= 0) continue;
        let decision = seenProjectiles.get(P);
        if (!decision) {
          decision = { seenAt: G.tick, block: random() < p.blockChance, jump: random() < p.jumpProj };
          seenProjectiles.set(P, decision);
        }
        const action = decision.jump && F.y <= 0 ? 'jump' : decision.block ? 'block' : null;
        if (!action) continue;
        const frames = Math.abs(F.x - P.x) / Math.max(1, Math.abs(P.vx - F.vx));
        if (action === 'jump' && frames > 16) return null;
        if (G.tick - decision.seenAt < p.react) return null;
        if (action === 'jump') {
          hold = 4 | directionToward(F, G.f[1 - idx]);
        } else {
          if (F.y > 0) continue;
          hold = 16 | ((SIM.PJ[P.t] || SIM.PJ[0]).atk.lvl === 'low' ? 8 : 0);
        }
        return { hold, press: null };
      }
      return null;
    }

    let allow = false, streak = 0, lastAtk = -999, restUntil = 0, restFrom = 0;
    function pace(G, F, O, r) {
      if (!r || G.phase !== 'fight' || G.cs > 0) return r;
      const resting = G.tick < restUntil;
      if (r.press && !allow && resting) r = { hold: r.hold, press: null };
      if ((r.press === 'k' || r.press === 'w') && !allow && O.back && O.s !== 'bstun' && O.y <= 0 && F.y <= 0 && random() < p.safe * 0.8) {
        const toward = directionToward(F, O);
        r = Math.abs(O.x - F.x) < 86 ? { hold: toward, press: 'p' } : { hold: toward, press: null };
      }
      if (r.press) {
        if (r.hold & 16) { hold = r.hold & ~16; r = { hold, press: r.press }; }
        if (G.tick - lastAtk > 75) streak = 0;
        streak++; lastAtk = G.tick;
        if (streak >= p.maxString) { streak = 0; restFrom = G.tick; restUntil = G.tick + p.rest; }
        return r;
      }
      if (resting && F.y <= 0 && !(r.hold & 4)) {
        const toward = directionToward(F, O), away = toward === 1 ? 2 : 1;
        const wall = away === 1 ? F.x < C.L + 90 : F.x > C.R - 90;
        if (r.hold & 16) return r;
        hold = (r.hold & 8) | (G.tick - restFrom < p.rest * 0.5 && Math.abs(O.x - F.x) < 220 && !wall ? away : 0);
        return { hold, press: null };
      }
      return r;
    }

    function noWalkThrough(G, F, O, r) {
      if (!r || r.press === 'p' || F.y > 0 || (r.hold & 4) || Math.abs(O.x - F.x) >= 64) return r;
      const toward = directionToward(F, O), wallBehind = toward === 2 ? F.x < C.L + 75 : F.x > C.R - 75;
      if (wallBehind || !(r.hold & toward)) return r;
      hold = r.hold & ~toward;
      return { hold, press: r.press };
    }

    const bot = {
      reset() {
        random = mulberry32(initialSeed);
        seenProjectiles = new WeakMap();
        hold = 0; nextDecision = 0; seenAttack = ''; allow = false; streak = 0; lastAtk = -999; restUntil = 0; restFrom = 0; blockAttack = ''; blockHold = null; lastWasDown = false;
        antiAirTarget = null; antiAirBlock = true; antiAirPressSent = false;
      },
      think(G, idx) {
        const F0 = G.f[idx], O0 = G.f[1 - idx];
        allow = false;
        const r = F0 && O0 ? noWalkThrough(G, F0, O0, bot.decide(G, idx)) : bot.decide(G, idx);
        return F0 && O0 ? pace(G, F0, O0, r) : r;
      },
      decide(G, idx) {
        const F = G.f[idx], O = G.f[1 - idx];
        if (G.phase !== 'fight' || !F || !O) return { hold, press: null };
        if (O.y <= 0 && antiAirTarget === O) {
          antiAirTarget = null; antiAirBlock = true; antiAirPressSent = false;
        }
        const distance = Math.abs(O.x - F.x);
        const incoming = reactToAttack(G, F, O, idx);
        if (incoming) { allow = true; return incoming; }
        const projectile = reactToProjectile(G, F, idx);
        if (projectile) return projectile;
        const OA = O.s === 'attack' && ATK[O.atk];
        if (O.s === 'walk' && O.dir > 0 && O.y <= 0 && F.y <= 0 && distance < 100 && (F.s === 'idle' || F.s === 'walk') && random() < p.safe * 0.15) { hold = 0; allow = true; return { hold, press: 'k' }; }
        if (OA && OA.rng && !OA.air && !OA.ub && O.st >= Math.ceil(p.react / 2) && O.st < OA.su && F.s !== 'attack' && F.y <= 0 && distance < 230 && random() < p.safe) {
          hold = 16 | (OA.lvl === 'low' && random() < p.correctBlock ? 8 : 0);
          return { hold, press: null };
        }

        if (blockAttack && (O.s !== 'attack' || !ATK[O.atk] || O.st >= ATK[O.atk].su + ATK[O.atk].ac)) {
          blockAttack = ''; blockHold = null;
        }
        const attackData = O.s === 'attack' && ATK[O.atk];
        const recovering = !!(attackData && O.st >= attackData.su + attackData.ac);
        const inPunishRange = recovering && O.st >= p.react && (random() > p.safe || attackData.su + attackData.ac + (attackData.rc || 0) - O.st > ATK.kick.su + 1) && distance <= Math.max(170, (attackData.rng && attackData.rng[1] + 25) || 170);
        if (inPunishRange && random() < p.punishChance && F.s !== 'attack') {
          if (random() < p.smart) {
            for (let i = 0; i < 4; i++) {
              const ab = abilityReady(F, i), A = ab && ATK[ab.atk];
              if (A && A.rng && !A.air && distance <= A.rng[1] + (A.lunge || 0) * A.su - 10) { hold = 0; allow = true; return { hold, press: String(i + 1) }; }
            }
          }
          const attack = distance <= 130 ? { press: 'k', hold: 0 } : attackFor(F, O, distance) || { press: distance > 135 ? 'w' : 'k', hold: 0 };
          hold = attack.hold; allow = true;
          return { hold: attack.hold, press: attack.press };
        }

        if (O.s === 'land' && O.st <= 2 && distance <= 158 && random() < p.punishChance &&
          (F.s === 'idle' || F.s === 'walk' || F.s === 'crouch')) {
          hold = 0; allow = true;
          return { hold, press: 'k' };
        }

        const toward = directionToward(F, O), away = toward === 1 ? 2 : 1;
        const antiAirRange = (O.y > 45 || (O.s === 'jump' && O.y > 0)) && F.y <= 0 && distance < 210;
        if (antiAirRange && antiAirTarget === O) {
          if (antiAirBlock || distance >= 165 || O.y <= 45 || O.s !== 'attack' || O.atk !== 'akick') {
            if (!antiAirBlock && O.s === 'attack' && O.atk.indexOf('aslash') === 0) antiAirBlock = true;
            hold = 16;
          } else {
            hold = 0;
            if (!antiAirPressSent) {
              antiAirPressSent = true; allow = true;
              return { hold, press: 'k' };
            }
          }
          return { hold, press: null };
        }

        if (F.s === 'attack' && F.conn && O.s !== 'down' && O.s !== 'ko' &&
          F.st >= (ATK[F.atk] ? ATK[F.atk].su + ATK[F.atk].ac : Infinity) && F.chain.length < 2 && random() < p.comboChance) {
          const attack = attackFor(F, O, distance);
          const nx = attack && (attack.press === 'k' ? 'kick' : /^[1-4]$/.test(attack.press) ? (CH[F.ch || 0].ab[+attack.press - 1] || {}).atk : (F.y > 0 ? 'aslash' : 'slash') + (F.wp || 0));
          if (attack && nx !== F.atk && F.chain.indexOf(nx) < 0) {
            hold = attack.hold;
            return { hold: attack.hold, press: attack.press };
          }
        }

        if (G.tick < nextDecision) return { hold, press: null };
        nextDecision = G.tick + p.interval;
        if (random() < p.mistake) {
          hold = random() < 0.5 ? 0 : random() < 0.5 ? away : toward;
          return { hold, press: null };
        }

        const cornered = (F.x < C.L + 75 && toward === 2) || (F.x > C.R - 75 && toward === 1);
        if (F.y <= 0 && O.y <= 0 && F.s !== 'attack' && F.s !== 'down' && random() < p.fidget) {
          const r = random();
          if (r < 0.2) { hold = 4 | (random() < 0.5 ? toward : 0); return { hold, press: null }; }
          hold = r < 0.45 ? 8 : 0;
          return { hold, press: 'pkw'[Math.floor(random() * 3)] };
        }
        let attack = null;

        if (antiAirRange && O.y > 40 && distance < 150 && random() < p.antiAir * 0.6) {
          const abs = CH[F.ch || 0].ab;
          for (let i = 0; i < 3; i++) { const A = abs[i] && ATK[abs[i].atk]; if (A && A.lvl === 'high' && A.h && A.h[1] > 220 && abilityReady(F, i)) { hold = 0; allow = true; return { hold, press: String(i + 1) }; } }
        }
        if (antiAirRange && random() < p.antiAir) {
          antiAirTarget = O;
          antiAirBlock = distance >= 165 || random() < 0.8;
          antiAirPressSent = false;
          if (antiAirBlock || O.y <= 45 || O.s !== 'attack' || O.atk !== 'akick') hold = 16;
          else {
            hold = 0;
            antiAirPressSent = true; allow = true;
            return { hold, press: 'k' };
          }
          return { hold, press: null };
        }
        if (antiAirRange) {
          hold = 16;
          return { hold, press: null };
        }

        if (O.s !== 'attack' && distance <= 150 && F.y <= 0 && random() < p.guard) {
          if (distance < 128 && O.y <= 0) { hold = 0; allow = true; return { hold, press: 'k' }; }
          hold = 16 | (random() < 0.3 ? 8 : 0);
          return { hold, press: null };
        }

        const abil = F.s !== 'down' && random() < p.abilityChance ? chooseAbility(F, O, distance, cornered) : null;
        if (abil) {
          attack = { press: abil, hold: 0 };
        } else if (F.s === 'down' && F.st >= 52) {
          hold = 4 | (cornered ? toward : 0);
        } else if (F.s === 'jump') {
          hold = 0;
          const attackHeight = O.cr ? C.CROUCH + 10 : C.STAND + 10;
          if (F.y <= attackHeight && distance < 178 && random() < p.aggression) attack = attackFor(F, O, distance);
        } else if (distance > 118 + p.spacing * 0.45 + 28) {
          hold = cornered && O.y <= 0 ? 4 | toward : toward;
          if (distance > 235 && O.y <= 0 && random() < p.aggression * 0.16) hold |= 4;
        } else {
          const canHit = distance <= weaponReach(F) + 28 && F.s !== 'attack' && O.s !== 'down' && O.s !== 'ko';
          if (canHit && random() < p.aggression) attack = attackFor(F, O, distance);
          if (!attack && distance < 73 && !cornered && random() < 0.24 * p.aggression) hold = away;
          else if (!attack && distance < 165 && O.y <= 0 && (F.x < C.L + 55 || F.x > C.R - 55)) hold = 4 | toward;
          else if (!attack) hold = 0;
        }
        if (attack) {
          hold = attack.hold;
          if (attack.hold !== 8 && F.s === 'down' && lastWasDown && F.st < 52) hold = 0;
          lastWasDown = F.s === 'down';
          return { hold, press: attack.press };
        }
        if (F.s === 'down' && lastWasDown && F.st < 52) hold = 0;
        lastWasDown = F.s === 'down';
        return { hold, press: null };
      }
    };
    return bot;
  }

  const API = { LEVELS, LABELS, PARAMS, create };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.AI = API;
})(typeof window !== 'undefined' ? window : this);
