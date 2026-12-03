// Режим «Бой»: здоровье, оружие и бомбы. Без DOM и сети, покрыто тестами.
// Фигуры бьют не сразу: у каждой есть ХП. Оружие зависит от типа фигуры:
//   нож (пешка, король)  удар вплотную, урон 2, фигура встаёт на место убитого;
//   пистолет (конь, слон) стреляет по любой цели на расстоянии 2+, урон 1, без перезарядки;
//   базука (ладья, ферзь) стреляет так же, урон 3 и 1 соседним клеткам, перезарядка 3 хода.
// Раз в несколько ходов цвет может бросить бомбу: она взрывается через несколько ходов.
import { N, TURN, TEAM } from './config.js';

export const HP = { P: 3, N: 5, B: 5, R: 6, Q: 7, K: 10 };
export const WEAPON = { P: 'knife', K: 'knife', N: 'pistol', B: 'pistol', R: 'bazooka', Q: 'bazooka' };
export const WEAPON_NAMES = { knife: 'Нож', pistol: 'Пистолет', bazooka: 'Базука' };
export const DAMAGE = { knife: 2, melee: 1, pistol: 1, bazooka: 3, splash: 1, bomb: 3, blast: 1 };
export const RELOAD = 3;          // ходов цвета до нового выстрела базуки
export const BOMB_FUSE = 3;       // сколько ходов (всех цветов) горит фитиль
export const BOMB_START = 4;      // ходов цвета до первой бомбы
export const BOMB_EVERY = 8;      // ходов цвета между бомбами

const inside = (r, c) => r >= 0 && c >= 0 && r < N && c < N && !((r < 3 || r > 10) && (c < 3 || c > 10));
export const reach = (r1, c1, r2, c2) => Math.max(Math.abs(r1 - r2), Math.abs(c1 - c2));

/** Здоровье для расстановки в начале партии. */
export const maxHp = (t) => HP[t];

/** Что делает фигура с цели на расстоянии: стреляет (s) или бьёт вплотную (m). */
export function kindOf(p, from, to) {
  const gun = WEAPON[p.t] !== 'knife';
  return gun && reach(from[0], from[1], to[0], to[1]) >= 2 ? 's' : 'm';
}

export const canFire = (p) => !p.rl;

export function newWar(s) {
  s.mode = 'war';
  s.bombs = [];
  s.bk = { R: BOMB_START, B: BOMB_START, Y: BOMB_START, G: BOMB_START };
  for (const row of s.b) for (const p of row) if (p) p.h = HP[p.t];
}

export const bombReady = (s, color) => s.mode === 'war' && !s.bk[color];

/**
 * Наносит урон фигуре. Щит гасит один удар целиком.
 * Возвращает запись для анимации и показывает, жива ли фигура.
 */
export function strike(s, r, c, dmg, hits) {
  const p = s.b[r][c];
  if (!p) return null;
  const hit = { id: p.id, c: p.c, t: p.t, r, col: c, dmg, hp: p.h, dead: false, shield: false };
  if (p.s) { delete p.s; hit.dmg = 0; hit.shield = true; } else {
    p.h = Math.max(0, p.h - dmg);
    hit.hp = p.h;
    if (p.h <= 0) {
      hit.dead = true;
      s.b[r][c] = null;
      s.lost[TEAM[p.c]].push(p.t);
      if (p.t === 'K' && s.winner === null) { s.winner = 1 - TEAM[p.c]; s.reason = 'king'; }
    }
  }
  hits.push(hit);
  return hit;
}

/** Урон по клеткам вокруг (c шагом 1), своим и чужим. */
export function splash(s, r, c, dmg, hits, skipCenter = true) {
  for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) {
    if ((skipCenter && y === r && x === c) || !inside(y, x)) continue;
    strike(s, y, x, dmg, hits);
  }
}

/** Фитили горят на ход: возвращает взорвавшиеся бомбы. */
export function tickBombs(s) {
  const boom = [];
  for (const b of s.bombs) b.f -= 1;
  for (const b of s.bombs.filter((x) => x.f <= 0)) {
    const hits = [];
    strike(s, b.r, b.c, DAMAGE.bomb, hits);
    splash(s, b.r, b.c, DAMAGE.blast, hits);
    boom.push({ r: b.r, c: b.c, hits });
  }
  s.bombs = s.bombs.filter((x) => x.f > 0);
  return boom;
}

/** Остывает оружие цвета, который только что сходил. */
export function cooldown(s, color) {
  for (const row of s.b) for (const p of row) if (p && p.c === color && p.rl) p.rl -= 1;
  if (s.bk[color] > 0) s.bk[color] -= 1;
}

export const isWar = (s) => s.mode === 'war';
export const TURNS = TURN;
