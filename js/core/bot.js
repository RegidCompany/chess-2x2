// Боты. Три уровня: 0 лёгкий, 1 нормальный, 2 сложный.
import { N, TEAM, VAL } from './config.js';
import { moves, attacks, isPromotion } from './rules.js';

const LEVELS = [
  { noise: 4, care: 0.3 },
  { noise: 0.6, care: 0.9 },
  { noise: 0.15, care: 1 },
];

export function pickMove(s, color, rnd = Math.random) {
  const team = TEAM[color], b = s.b;
  const level = LEVELS[s.level] ? s.level : 1;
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
      if (score > bestScore) { bestScore = score; best = [[r, c], [y, x]]; }
    }
  });
  return best;
}

function forEach(b, fn) {
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (b[r][c]) fn(b[r][c], r, c);
}
