// Правила игры. Без DOM и сети, поэтому покрыты тестами (tests/).
import {
  N, ORDER, TURN, TEAM, DIR, BONUS, BONUS_EVERY, MAX_BONUSES,
  TIME_BONUS, TIME_PENALTY, LOG_SIZE,
} from './config.js';

const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Клетка есть на крестообразной доске. */
export const inside = (r, c) =>
  r >= 0 && c >= 0 && r < N && c < N && !((r < 3 || r > 10) && (c < 3 || c > 10));

export const isSquare = (a) =>
  Array.isArray(a) && Number.isInteger(a[0]) && Number.isInteger(a[1]) && inside(a[0], a[1]);

export function createState(rnd = Math.random) {
  const b = Array.from({ length: N }, () => Array(N).fill(null));
  let id = 0;
  const put = (r, c, color, t) => { b[r][c] = { id: ++id, c: color, t }; };
  for (let i = 0; i < 8; i++) {
    const a = 3 + i, z = 10 - i, t = ORDER[i];
    put(13, a, 'R', t); put(12, a, 'R', 'P');
    put(0, z, 'Y', t);  put(1, z, 'Y', 'P');
    put(a, 0, 'B', t);  put(a, 1, 'B', 'P');
    put(z, 13, 'G', t); put(z, 12, 'G', 'P');
  }
  return {
    gid: Math.floor(rnd() * 1e9), b, turn: 0, n: 0,
    winner: null, reason: '',
    phase: 'lobby',   // lobby → countdown → play
    seat: '',         // кто из гостей занял место напарника
    ready: false,     // напарник нажал «Готов»
    paused: false,    // партия остановлена, пока напарника нет
   
    names: ['Игрок 1', 'Игрок 2'], limit: 600, clock: [600000, 600000], level: 1,
    bonusOn: true, bonuses: [], frozen: {}, lost: [[], []], log: [],
  };
}

/** Все допустимые ходы фигуры: [[r, c], ...]. */
export function moves(b, r, c) {
  const p = b[r][c], out = [];
  const add = (y, x) => {
    if (!inside(y, x)) return false;
    const q = b[y][x];
    if (q) { if (TEAM[q.c] !== TEAM[p.c]) out.push([y, x]); return false; }
    out.push([y, x]);
    return true;
  };
  if (p.t === 'P') {
    const [dr, dc] = DIR[p.c], y = r + dr, x = c + dc;
    if (inside(y, x) && !b[y][x]) {
      out.push([y, x]);
      const start = (p.c === 'R' && r === 12) || (p.c === 'Y' && r === 1) ||
        (p.c === 'B' && c === 1) || (p.c === 'G' && c === 12);
      const y2 = y + dr, x2 = x + dc;
      if (start && inside(y2, x2) && !b[y2][x2]) out.push([y2, x2]);
    }
    for (const [a, d] of pawnSides(p.c)) {
      const q = inside(r + a, c + d) && b[r + a][c + d];
      if (q && TEAM[q.c] !== TEAM[p.c]) out.push([r + a, c + d]);
    }
    return out;
  }
  if (p.t === 'N') { for (const [a, d] of KNIGHT) add(r + a, c + d); return out; }
  if (p.t === 'K') { for (const [a, d] of [...STRAIGHT, ...DIAGONAL]) add(r + a, c + d); return out; }
  for (const [a, d] of lines(p.t)) {
    let y = r + a, x = c + d;
    while (add(y, x)) { y += a; x += d; }
  }
  return out;
}

function pawnSides(color) {
  const [dr, dc] = DIR[color];
  return dr ? [[dr, -1], [dr, 1]] : [[-1, dc], [1, dc]];
}
function lines(t) {
  if (t === 'R') return STRAIGHT;
  if (t === 'B') return DIAGONAL;
  return [...STRAIGHT, ...DIAGONAL];
}

/** Клетки под боем команды (включая защищённые свои фигуры). Ключ = r * N + c. */
export function attacks(b, team) {
  const set = new Set();
  const mark = (y, x) => { if (inside(y, x)) set.add(y * N + x); };
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = b[r][c];
    if (!p || TEAM[p.c] !== team) continue;
    if (p.t === 'P') for (const [a, d] of pawnSides(p.c)) mark(r + a, c + d);
    else if (p.t === 'N') for (const [a, d] of KNIGHT) mark(r + a, c + d);
    else if (p.t === 'K') for (const [a, d] of [...STRAIGHT, ...DIAGONAL]) mark(r + a, c + d);
    else for (const [a, d] of lines(p.t)) {
      let y = r + a, x = c + d;
      while (inside(y, x)) { mark(y, x); if (b[y][x]) break; y += a; x += d; }
    }
  }
  return set;
}

export function hasMoves(b, color) {
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = b[r][c];
    if (p && p.c === color && moves(b, r, c).length) return true;
  }
  return false;
}

export const isPromotion = (p, r, c) => p.t === 'P' &&
  ((p.c === 'R' && r === 3) || (p.c === 'Y' && r === 10) ||
   (p.c === 'B' && c === 10) || (p.c === 'G' && c === 3));

/**
 * Делает ход. Возвращает «событие» (по нему все игроки рисуют анимацию)
 * или null, если ход недопустим.
 */
export function applyMove(s, from, to) {
  if (s.winner !== null || !isSquare(from) || !isSquare(to)) return null;
  const [r1, c1] = from, [r2, c2] = to;
  const p = s.b[r1][c1];
  if (!p || p.c !== TURN[s.turn]) return null;
  if (!moves(s.b, r1, c1).some((m) => m[0] === r2 && m[1] === c2)) return null;

  const q = s.b[r2][c2];
  s.n += 1;
  const ev = {
    n: s.n, c: p.c, id: p.id, t: p.t, from: [r1, c1], to: [r2, c2],
    cap: null, blocked: false, promo: false, bonus: null, frozen: null, skipped: [],
  };

  if (q && q.s) {          // щит принимает удар, атакующий остаётся на месте
    delete q.s;
    ev.blocked = true;
  } else {
    s.b[r2][c2] = p;
    s.b[r1][c1] = null;
    if (q) {
      ev.cap = { id: q.id, c: q.c, t: q.t };
      s.lost[TEAM[q.c]].push(q.t);
      if (q.t === 'K') { s.winner = TEAM[p.c]; s.reason = 'king'; }
    }
    if (isPromotion(p, r2, c2)) { p.t = 'Q'; ev.promo = true; }
    if (s.winner === null) takeBonus(s, p, r2, c2, ev);
  }
  if (s.winner === null) advanceTurn(s, ev);
  s.log.push(ev);
  while (s.log.length > LOG_SIZE) s.log.shift();
  return ev;
}

function takeBonus(s, p, r, c, ev) {
  const i = s.bonuses.findIndex((x) => x.r === r && x.c === c);
  if (i < 0) return;
  const { type } = s.bonuses.splice(i, 1)[0];
  ev.bonus = type;
  if (type === 'shield') p.s = 1;
  if (type === 'freeze') {
    const next = TURN[(TURN.indexOf(p.c) + 1) % 4]; // следующий по кругу всегда соперник
    s.frozen[next] = 1;
    ev.frozen = next;
  }
  if (type === 'time' && s.limit) {
    if (TEAM[p.c] === 0) s.clock[0] += TIME_BONUS;
    else s.clock[0] = Math.max(Math.min(s.clock[0], 5000), s.clock[0] - TIME_PENALTY);
  }
}

function advanceTurn(s, ev) {
  for (let i = 0; i < 8; i++) {
    s.turn = (s.turn + 1) % 4;
    const color = TURN[s.turn];
    if (s.frozen[color]) { delete s.frozen[color]; ev.skipped.push({ c: color, why: 'freeze' }); continue; }
    if (!hasMoves(s.b, color)) { ev.skipped.push({ c: color, why: 'stuck' }); continue; }
    return;
  }
}

/** Вызывает только хост после хода: иногда кладёт бонус в центр доски. */
export function spawnBonus(s, rnd = Math.random) {
  if (!s.bonusOn || s.winner !== null || s.n % BONUS_EVERY !== 3) return null;
  if (s.bonuses.length >= MAX_BONUSES) return null;
  const free = [];
  for (let r = 3; r <= 10; r++) for (let c = 3; c <= 10; c++) {
    if (!s.b[r][c] && !s.bonuses.some((x) => x.r === r && x.c === c)) free.push([r, c]);
  }
  if (!free.length) return null;
  const types = Object.keys(BONUS).filter((t) => t !== 'time' || s.limit);
  const [r, c] = free[Math.floor(rnd() * free.length)];
  const bonus = { r, c, type: types[Math.floor(rnd() * types.length)] };
  s.bonuses.push(bonus);
  return bonus;
}

/** Проверка состояния, пришедшего по сети или из памяти браузера. */
export function isValidState(s) {
  const piece = (p) => p === null ||
    (p && Number.isInteger(p.id) && TURN.includes(p.c) && 'PNBRQK'.includes(p.t) && p.t.length === 1);
  const event = (e) => e && Number.isInteger(e.n) && Number.isInteger(e.id) && TURN.includes(e.c) &&
    isSquare(e.from) && isSquare(e.to) && (e.cap === null || (piece(e.cap) && e.cap)) &&
    (e.bonus === null || Object.hasOwn(BONUS, e.bonus)) &&
    Array.isArray(e.skipped) && e.skipped.every((k) => TURN.includes(k.c));
  try {
    return !!s && Array.isArray(s.b) && s.b.length === N &&
      s.b.every((row) => Array.isArray(row) && row.length === N && row.every(piece)) &&
      [0, 1, 2, 3].includes(s.turn) && Number.isInteger(s.n) && Number.isInteger(s.gid) &&
      [null, 0, 1].includes(s.winner) && ['lobby', 'countdown', 'play'].includes(s.phase) &&
      typeof s.seat === 'string' && typeof s.ready === 'boolean' && typeof s.paused === 'boolean' &&
      Array.isArray(s.names) && s.names.length === 2 && s.names.every((x) => typeof x === 'string') &&
      Array.isArray(s.clock) && s.clock.every(Number.isFinite) && Number.isFinite(s.limit) &&
      Array.isArray(s.bonuses) && s.bonuses.every((x) => isSquare([x.r, x.c]) && Object.hasOwn(BONUS, x.type)) &&
      !!s.frozen && Array.isArray(s.lost) && s.lost.length === 2 &&
      s.lost.every((l) => Array.isArray(l) && l.every((t) => typeof t === 'string' && 'PNBRQK'.includes(t))) &&
      Array.isArray(s.log) && s.log.every(event);
  } catch {
    return false;
  }
}
