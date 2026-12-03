// Боты. Четыре уровня: 0 лёгкий, 1 нормальный, 2 сложный, 3 эксперт (считает ходы вперёд).
import { N, TEAM, TURN, VAL } from './config.js';
import { moves, attacks, isPromotion, targets, inside } from './rules.js';
import { HP, DAMAGE, WEAPON, bombReady } from './war.js';

const LEVELS = [
  { noise: 4, care: 0.3 },
  { noise: 0.6, care: 0.9 },
  { noise: 0.15, care: 1 },
];

export function pickMove(s, color, rnd = Math.random, budget = 300) {
  if (s.mode === 'war') return warMove(s, color, rnd);
  if (s.level === 3) return searchMove(s, color, rnd, budget);
  return heuristicMove(s, color, rnd);
}

/** Оценка ходов «сложных» ботов; если передан all, туда складываются все ходы с оценкой. */
function heuristicMove(s, color, rnd, all = null, levelOverride = null) {
  const team = TEAM[color], b = s.b;
  const level = levelOverride ?? (LEVELS[s.level] ? s.level : 1);
  const { noise, care } = LEVELS[level];
  const hard = level === 2;
  const enemyKings = [];
  forEach(b, (p, r, c) => { if (p.t === 'K' && TEAM[p.c] !== team) enemyKings.push([r, c]); });

  let best = null, bestScore = -Infinity;
  forEach(b, (p, r, c) => {
    if (p.c !== color) return;
    for (const [y, x] of moves(b, r, c)) {
      const q = b[y][x];
      const blocked = !!(q && q.s);          // удар по щиту: фигура не сдвинется
      let score = 0;
      if (blocked) score += q.t === 'K' ? 6 : VAL[q.t] * 0.35;
      else if (q) score += q.t === 'K' ? 10000 : VAL[q.t];

      const [ey, ex] = blocked ? [r, c] : [y, x]; // где окажется фигура
      if (!blocked) { b[y][x] = p; b[r][c] = null; }
      const danger = attacks(b, 1 - team);
      const cover = hard ? attacks(b, team) : null;
      let hanging = 0, threat = 0;

      forEach(b, (k, i, j) => {
        const key = i * N + j;
        if (TEAM[k.c] === team) {
          if (k.t === 'K' && danger.has(key)) score -= k.s ? 200 : 2000;
          if (hard && k.t !== 'K' && !(i === ey && j === ex) && danger.has(key)) {
            hanging = Math.max(hanging, VAL[k.t] * (cover.has(key) ? 0.25 : 0.7));
          }
        } else if (hard && cover.has(key)) {
          if (k.t === 'K') score += 2.5;
          else threat = Math.max(threat, VAL[k.t] * 0.2);
        }
      });

      const dest = ey * N + ex;
      if (danger.has(dest) && p.t !== 'K') {
        let risk = VAL[p.t] * care;
        if (hard && cover.has(dest)) risk *= 0.75; // фигуру защищают, часть цены вернётся
        if (p.s) risk *= 0.2;
        score -= risk;
      }
      score += threat - hanging;
      if (!blocked) {
        if (isPromotion(p, y, x)) score += 8;
        if (s.bonuses.some((z) => z.r === y && z.c === x)) score += 2.5;
        if (hard && enemyKings.length && p.t !== 'K') {
          const near = (a, d) => Math.min(...enemyKings.map(([i, j]) => Math.max(Math.abs(a - i), Math.abs(d - j))));
          score += (near(r, c) - near(y, x)) * 0.08;
        }
        b[r][c] = p; b[y][x] = q;
      }
      if (p.t === 'P') score += 0.15;
      score -= (Math.abs(y - 6.5) + Math.abs(x - 6.5)) * 0.03;
      score += rnd() * noise;
      if (all) all.push({ r, c, y, x, h: score });
      if (score > bestScore) { bestScore = score; best = [[r, c], [y, x]]; }
    }
  });
  return best;
}

function forEach(b, fn) {
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (b[r][c]) fn(b[r][c], r, c);
}

// ---------- Эксперт: перебор ходов вперёд ----------
// Команда ботов выбирает ход, который лучше всего при лучших ответах соперников
// (минимакс с отсечением, углубление по времени). Учитывает щиты, превращение
// пешки и угрозу королю. Бонусы и заморозку внутри перебора не считает.
const WIN = 100000;
const CANDIDATES = 12;   // сколько ходов проверяет поиск
const HEUR = 0.65;       // вес эвристики рядом с результатом поиска

function evaluate(b) {
  const att = [attacks(b, 0), attacks(b, 1)];
  let score = 0;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = b[r][c];
    if (!p) continue;
    const team = TEAM[p.c], sign = team === 1 ? 1 : -1;
    const hit = att[1 - team].has(r * N + c), guarded = att[team].has(r * N + c);
    if (p.t === 'K') { if (hit) score -= sign * (p.s ? 3 : guarded ? 12 : 20); continue; }
    score += sign * VAL[p.t] * (p.s ? 1.25 : 1);
    if (p.t === 'P') score += sign * 0.05;
    if (p.t !== 'K' && p.t !== 'R') score -= sign * (Math.abs(r - 6.5) + Math.abs(c - 6.5)) * 0.02; // ближе к центру
  }
  return score;
}

/** Все ходы цвета, сначала взятия дорогих фигур. */
function listMoves(b, color) {
  const out = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = b[r][c];
    if (!p || p.c !== color) continue;
    for (const [y, x] of moves(b, r, c)) {
      const q = b[y][x];
      out.push({ r, c, y, x, key: q ? (q.t === 'K' ? 1e6 : VAL[q.t] * 10 - (p.t === 'K' ? 1 : VAL[p.t])) : isPromotion(p, y, x) ? 50 : 0 });
    }
  }
  return out.sort((a, d) => d.key - a.key);
}

function play(b, m) {
  const p = b[m.r][m.c], q = b[m.y][m.x];
  const undo = { p, q, t: p.t, shield: q && q.s };
  if (q && q.s) { delete q.s; undo.blocked = true; return undo; }
  b[m.y][m.x] = p; b[m.r][m.c] = null;
  if (isPromotion(p, m.y, m.x)) p.t = 'Q';
  return undo;
}

function unplay(b, m, u) {
  if (u.blocked) { u.q.s = u.shield; return; }
  u.p.t = u.t;
  b[m.r][m.c] = u.p; b[m.y][m.x] = u.q;
}

function searchMove(s, color, rnd, budget) {
  const b = s.b, start = TURN.indexOf(color), deadline = performance.now() + budget;
  // кандидаты: лучшие ходы по оценке «сложных» ботов, поиск проверяет их на тактику
  const all = [];
  heuristicMove(s, color, () => 0, all, 2);
  if (!all.length) return null;
  all.sort((a, d) => d.h - a.h);
  const root = all.slice(0, CANDIDATES).map((m) => ({ ...m, key: 0 }));
  const weight = new Map(root.map((m) => [`${m.r},${m.c},${m.y},${m.x}`, m.h]));
  let best = root[0], nodes = 0;
  class Timeout {}

  // score: с точки зрения команды ботов (1); ходят по кругу
  function go(turn, depth, alpha, beta) {
    if (++nodes % 256 === 0 && performance.now() > deadline) throw new Timeout();
    if (depth <= 0) return quiet(turn, depth, alpha, beta);
    const col = TURN[turn], max = TEAM[col] === 1, next = (turn + 1) % 4;
    const list = listMoves(b, col);
    if (!list.length) return go(next, depth - 1, alpha, beta);
    let val = max ? -Infinity : Infinity;
    for (const m of list) {
      const target = b[m.y][m.x];
      let v;
      if (target && target.t === 'K' && !target.s) v = (max ? 1 : -1) * (WIN + depth);
      else {
        const u = play(b, m);
        try { v = go(next, depth - 1, alpha, beta); } finally { unplay(b, m, u); }
      }
      if (max) { if (v > val) val = v; if (val > alpha) alpha = val; } else { if (v < val) val = v; if (val < beta) beta = val; }
      if (alpha >= beta) break;
    }
    return val;
  }

  // доводим до спокойной позиции: дальше считаем только взятия (до одного круга)
  function quiet(turn, depth, alpha, beta) {
    const stand = evaluate(b);
    if (depth <= -4) return stand;
    const col = TURN[turn], max = TEAM[col] === 1, next = (turn + 1) % 4;
    let val = stand;
    if (max ? val > alpha : false) alpha = val;
    if (!max && val < beta) beta = val;
    if (alpha >= beta) return val;
    for (const m of listMoves(b, col)) {
      const target = b[m.y][m.x];
      if (!target || target.s) { if (m.key < 1) break; else continue; }
      let v;
      if (target.t === 'K') v = (max ? 1 : -1) * (WIN + 10 + depth);
      else {
        const u = play(b, m);
        try { v = quiet(next, depth - 1, alpha, beta); } finally { unplay(b, m, u); }
      }
      if (max) { if (v > val) val = v; if (val > alpha) alpha = val; } else { if (v < val) val = v; if (val < beta) beta = val; }
      if (alpha >= beta) break;
    }
    return val;
  }

  for (let depth = 1; depth <= 8; depth++) {
    let top = -Infinity, pick = null;
    const scored = [];
    try {
      for (const m of root) {
        const target = b[m.y][m.x];
        let v;
        if (target && target.t === 'K' && !target.s) v = WIN + 50 + 1;
        else {
          const u = play(b, m);
          try { v = go((start + 1) % 4, depth - 1, -Infinity, Infinity) + rnd() * 0.02; } finally { unplay(b, m, u); }
          v += weight.get(`${m.r},${m.c},${m.y},${m.x}`) * HEUR;
        }
        scored.push([m, v]);
        if (v > top) { top = v; pick = m; }
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      break; // время вышло: берём результат прошлой глубины (доска уже восстановлена)
    }
    best = pick;
    if (top >= WIN) break;
    // лучшие ходы вперёд для следующей глубины
    scored.sort((a, d) => d[1] - a[1]);
    root.splice(0, root.length, ...scored.map((x) => x[0]));
  }
  return [[best.r, best.c], [best.y, best.x]];
}

// ---------- «Бой» ----------
// Боты оценивают каждое действие: сколько ХП (с поправкой на цену фигуры) они снимут у соперников,
// сколько потеряют своих, не попадут ли под удар, и стоит ли бросить бомбу.
const WAR_NOISE = [3, 0.8, 0.25, 0.1];

function warMove(s, color, rnd) {
  const team = TEAM[color], b = s.b, lv = Math.min(3, Math.max(0, s.level | 0));
  const noise = WAR_NOISE[lv], care = lv === 0 ? 0.2 : 1;
  const foe = attacks(b, 1 - team);
  const worth = (q, dmg) => (q.t === 'K' ? 60 : VAL[q.t]) * Math.min(dmg, q.h || HP[q.t]) / HP[q.t] +
    ((q.h || HP[q.t]) <= dmg && !q.s ? (q.t === 'K' ? 1000 : VAL[q.t] * 0.5) : 0);
  const hitValue = (y, x, dmg) => {
    const q = b[y]?.[x];
    if (!q) return 0;
    if (q.s) return 0.3 * (TEAM[q.c] === team ? -1 : 1);
    return (TEAM[q.c] === team ? -1.4 : 1) * worth(q, dmg);
  };
  const kings = [];
  b.forEach((row, r) => row.forEach((p, c) => { if (p && p.t === 'K' && TEAM[p.c] !== team) kings.push([r, c]); }));
  const near = (y, x) => Math.min(...kings.map(([r, c]) => Math.abs(r - y) + Math.abs(c - x)), 99);

  let best = null, top = -Infinity;
  const consider = (act, score) => {
    score += rnd() * noise;
    if (score > top) { top = score; best = act; }
  };
  b.forEach((row, r) => row.forEach((p, c) => {
    if (!p || p.c !== color) return;
    for (const t of targets(s, r, c)) {
      const q = b[t.r][t.c];
      let score = 0;
      if (q && t.kind === 's') {
        const bz = WEAPON[p.t] === 'bazooka';
        score = hitValue(t.r, t.c, bz ? DAMAGE.bazooka : DAMAGE.pistol) * 1.2;
        if (bz) for (let y = t.r - 1; y <= t.r + 1; y++) for (let x = t.c - 1; x <= t.c + 1; x++) {
          if ((y !== t.r || x !== t.c) && inside(y, x)) score += hitValue(y, x, DAMAGE.splash);
        }
        if (bz) score -= 0.4; // базука перезаряжается долго
      } else {
        if (q) {
          const dmg = WEAPON[p.t] === 'knife' ? DAMAGE.knife : DAMAGE.melee + 1;
          score = hitValue(t.r, t.c, dmg) * 1.1;
          if (!(q.h <= dmg) || q.s) score -= 0.2; // остались на месте под ответом
        }
        const exposed = foe.has(t.r * N + t.c) && !(q && !q.s && q.h <= DAMAGE.knife);
        if (exposed) score -= VAL[p.t] * 0.45 * care;
        if (foe.has(r * N + c)) score += VAL[p.t] * 0.3 * care; // уходим из-под удара
        score += (near(r, c) - near(t.r, t.c)) * 0.05;
        if (isPromotion(p, t.r, t.c)) score += 6;
        if (s.bonuses.some((z) => z.r === t.r && z.c === t.c)) score += 1;
        if (p.t === 'K') score -= 0.3;
      }
      consider([[r, c], [t.r, t.c]], score);
    }
  }));
  if (bombReady(s, color) && lv > 0) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (!inside(y, x) || s.bombs.some((z) => z.r === y && z.c === x)) continue;
      let score = hitValue(y, x, DAMAGE.bomb);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dy || dx) score += hitValue(y + dy, x + dx, DAMAGE.blast);
      consider([null, [y, x]], score * 0.55 - 0.8); // фигуры успеют уйти, поэтому осторожнее
    }
  }
  return best;
}
