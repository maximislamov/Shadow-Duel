(function (root) {
  'use strict';
  const SIM = typeof module !== 'undefined' && module.exports ? require('./sim.js') : root.SIM;
  const KEY = 'sd_prog_v1';
  const BOT_MUL = { weak: 0.5, medium: 1, strong: 1.4, expert: 1.8 };

  function fresh() { return { tok: 0, ch: [0], wp: [0], sel: [0, 0], games: 0, wins: 0 }; }
  function sanitize(o) {
    const p = fresh();
    if (!o || typeof o !== 'object') return p;
    const ids = (a, n) => Array.isArray(a) ? [...new Set([0, ...a.filter(v => Number.isInteger(v) && v >= 0 && v < n)])].sort((x, y) => x - y) : [0];
    p.tok = Number.isFinite(o.tok) ? Math.max(0, Math.min(999999, Math.floor(o.tok))) : 0;
    p.ch = ids(o.ch, SIM.CH.length);
    p.wp = ids(o.wp, SIM.WP.length);
    p.games = Number.isInteger(o.games) && o.games >= 0 ? o.games : 0;
    p.wins = Number.isInteger(o.wins) && o.wins >= 0 ? Math.min(o.wins, p.games) : 0;
    const s = Array.isArray(o.sel) ? o.sel : [0, 0];
    p.sel = [p.ch.indexOf(s[0]) >= 0 ? s[0] : 0, p.wp.indexOf(s[1]) >= 0 ? s[1] : 0];
    return p;
  }
  function load(storage) {
    try { return sanitize(JSON.parse((storage || root.localStorage).getItem(KEY) || 'null')); } catch { return fresh(); }
  }
  function save(p, storage) { try { (storage || root.localStorage).setItem(KEY, JSON.stringify(p)); } catch {} }

  // won: true/false, rounds: rounds the player won, played: total rounds, bot: level or null
  function reward(o) {
    const mul = o.bot ? (BOT_MUL[o.bot] || 1) : 1.2;
    const base = 10 + 8 * Math.max(0, o.rounds | 0) + 3 * Math.max(0, o.played | 0) + (o.won ? 20 : 0);
    return Math.max(1, Math.round(base * mul));
  }
  function grant(p, o) {
    const n = reward(o);
    p.tok = Math.min(999999, p.tok + n); p.games++; if (o.won) p.wins++;
    return n;
  }
  const list = kind => kind === 'ch' ? SIM.CH : SIM.WP;
  function owned(p, kind, i) { return !!p && Array.isArray(p[kind]) && p[kind].indexOf(i) >= 0; }
  function price(kind, i) { const it = list(kind)[i]; return it ? it.price : Infinity; }
  function canBuy(p, kind, i) { return !!list(kind)[i] && !owned(p, kind, i) && p.tok >= price(kind, i); }
  function buy(p, kind, i) {
    if (!canBuy(p, kind, i)) return false;
    p.tok -= price(kind, i); p[kind].push(i); p[kind].sort((x, y) => x - y);
    return true;
  }
  function select(p, kind, i) {
    if (!owned(p, kind, i)) return false;
    p.sel[kind === 'ch' ? 0 : 1] = i;
    return true;
  }

  const API = { KEY, BOT_MUL, fresh, sanitize, load, save, reward, grant, owned, price, canBuy, buy, select };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.PROG = API;
})(typeof window !== 'undefined' ? window : this);
