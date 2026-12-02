import { test } from 'node:test';
import assert from 'node:assert/strict';
import { N, TURN } from '../js/core/config.js';
import { createState, applyMove, spawnBonus, attacks, isValidState, inside } from '../js/core/rules.js';
import { pickMove } from '../js/core/bot.js';

/** Пустая доска с заданными фигурами: [r, c, цвет, тип, щит] */
function setup(list, extra = {}) {
  const s = createState();
  s.b = Array.from({ length: N }, () => Array(N).fill(null));
  list.forEach(([r, c, color, t, shield], i) => {
    s.b[r][c] = { id: i + 1, c: color, t, ...(shield ? { s: 1 } : {}) };
  });
  return Object.assign(s, { phase: 'play' }, extra);
}
// у каждого цвета есть хотя бы один ход
const kings = [[13, 7, 'R', 'K'], [7, 0, 'B', 'K'], [0, 6, 'Y', 'K'], [6, 13, 'G', 'K']];

test('начальная позиция: 64 фигуры, состояние корректно', () => {
  const s = createState();
  assert.equal(s.b.flat().filter(Boolean).length, 64);
  assert.ok(isValidState(structuredClone(s)));
});

test('проверка состояния: этапы партии', () => {
  const s = createState();
  assert.ok(isValidState({ ...s, phase: 'countdown' }));
  assert.ok(!isValidState({ ...s, phase: 'other' }));
  assert.ok(!isValidState({ ...s, paused: undefined }));
});

test('ход пешкой на две клетки и очередь', () => {
  const s = createState();
  const ev = applyMove(s, [12, 6], [10, 6]);
  assert.equal(ev.n, 1);
  assert.equal(TURN[s.turn], 'B');
  assert.equal(s.b[12][6], null);
});

test('чужой и недопустимый ход отклоняются', () => {
  const s = createState();
  assert.equal(applyMove(s, [1, 6], [2, 6]), null);
  assert.equal(applyMove(s, [12, 6], [9, 6]), null);
  assert.equal(applyMove(s, null, [9, 6]), null);
  assert.equal(s.n, 0);
});

test('съеденный король бота даёт победу', () => {
  const s = setup([...kings, [7, 3, 'R', 'R']]);
  applyMove(s, [7, 3], [7, 0]);
  assert.equal(s.winner, 0);
  assert.deepEqual(s.lost[1], ['K']);
});

test('пешка превращается в ферзя', () => {
  const s = setup([...kings, [4, 5, 'R', 'P']]);
  assert.ok(applyMove(s, [4, 5], [3, 5]).promo);
  assert.equal(s.b[3][5].t, 'Q');
});

test('щит выдерживает один удар', () => {
  const s = setup([...kings, [7, 3, 'R', 'R'], [7, 5, 'B', 'N', true]]);
  const ev = applyMove(s, [7, 3], [7, 5]);
  assert.ok(ev.blocked);
  assert.equal(s.b[7][3].t, 'R');
  assert.equal(s.b[7][5].t, 'N');
  assert.equal(s.b[7][5].s, undefined);
});

test('бонус «щит» достаётся фигуре', () => {
  const s = setup([...kings, [7, 3, 'R', 'R']], { bonuses: [{ r: 7, c: 5, type: 'shield' }] });
  applyMove(s, [7, 3], [7, 5]);
  assert.equal(s.b[7][5].s, 1);
  assert.equal(s.bonuses.length, 0);
});

test('заморозка: следующий соперник пропускает ход', () => {
  const s = setup([...kings, [7, 3, 'R', 'R']], { bonuses: [{ r: 7, c: 5, type: 'freeze' }] });
  const ev = applyMove(s, [7, 3], [7, 5]);
  assert.deepEqual(ev.skipped, [{ c: 'B', why: 'freeze' }]);
  assert.equal(TURN[s.turn], 'Y');
  assert.deepEqual(s.frozen, {});
});

test('бонус «время» добавляет 30 секунд', () => {
  const s = setup([...kings, [7, 3, 'R', 'R']], { bonuses: [{ r: 7, c: 5, type: 'time' }] });
  applyMove(s, [7, 3], [7, 5]);
  assert.equal(s.clock[0], 630000);
});

test('бонусы появляются только в свободных клетках и их не больше двух', () => {
  const s = createState();
  s.phase = 'play';
  for (const n of [3, 8, 13, 18]) { s.n = n; spawnBonus(s); }
  assert.equal(s.bonuses.length, 2);
  assert.ok(s.bonuses.every((b) => inside(b.r, b.c) && !s.b[b.r][b.c]));
});

test('пешка бьёт только по диагонали', () => {
  const s = setup([[8, 6, 'R', 'P']]);
  const hit = attacks(s.b, 0);
  assert.ok(hit.has(7 * N + 5) && hit.has(7 * N + 7));
  assert.ok(!hit.has(7 * N + 6));
});

test('нормальный бот забирает короля, когда может', () => {
  const s = setup([...kings, [13, 3, 'B', 'R']], { turn: 1 });
  s.b[13][7] = { id: 1, c: 'R', t: 'K' };
  assert.deepEqual(pickMove(s, 'B', () => 0), [[13, 3], [13, 7]]);
});

for (const level of [0, 1, 2, 3]) {
  test(`боты уровня ${level} играют партию без ошибок`, () => {
    let seed = 7 + level;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const s = createState(rnd);
    Object.assign(s, { phase: 'play', level });
    for (let i = 0; i < (level === 3 ? 80 : 500) && s.winner === null; i++) {
      const before = JSON.stringify(s.b);
      const mv = pickMove(s, TURN[s.turn], rnd, level === 3 ? 20 : undefined);
      assert.equal(JSON.stringify(s.b), before, 'поиск не должен менять доску');
      assert.ok(mv, 'бот должен найти ход');
      assert.ok(applyMove(s, mv[0], mv[1]), 'ход бота должен быть допустимым');
      spawnBonus(s, rnd);
      assert.ok(isValidState(s));
    }
  });
}

test('эксперт забирает короля и не подставляет ферзя под бой', () => {
  const s = setup([...kings, [13, 3, 'B', 'R']], { turn: 1, level: 3 });
  s.b[13][7] = { id: 1, c: 'R', t: 'K' };
  assert.deepEqual(pickMove(s, 'B', () => 0, 50), [[13, 3], [13, 7]]);

  // ферзь синих может взять пешку, но на этой клетке его заберёт жёлтая пешка
  const t = setup([...kings, [6, 3, 'B', 'Q'], [6, 5, 'R', 'P'], [5, 4, 'Y', 'P']], { turn: 1, level: 3 });
  const mv = pickMove(t, 'B', () => 0, 100);
  assert.ok(!(mv[1][0] === 6 && mv[1][1] === 5), 'ферзь не берёт защищённую пешку');
});
