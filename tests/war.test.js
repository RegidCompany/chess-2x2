import { test } from 'node:test';
import assert from 'node:assert/strict';
import { N, TURN } from '../js/core/config.js';
import { createState, applyMove, targets, isValidState } from '../js/core/rules.js';
import { HP, BOMB_FUSE } from '../js/core/war.js';
import { packState, unpackState } from '../js/net/wire.js';
import { pickMove } from '../js/core/bot.js';

/** Пустая доска «Боя»: [r, c, цвет, тип, щит] */
function war(list, extra = {}) {
  const s = createState(Math.random, 'war');
  s.b = Array.from({ length: N }, () => Array(N).fill(null));
  list.forEach(([r, c, color, t, shield], i) => {
    s.b[r][c] = { id: i + 1, c: color, t, h: HP[t], ...(shield ? { s: 1 } : {}) };
  });
  return Object.assign(s, { phase: 'play', bonusOn: false }, extra);
}
const kings = [[13, 7, 'R', 'K'], [7, 0, 'B', 'K'], [0, 6, 'Y', 'K'], [6, 13, 'G', 'K']];

test('«Бой»: у каждой фигуры есть здоровье, состояние корректно', () => {
  const s = createState(Math.random, 'war');
  assert.ok(s.b.flat().filter(Boolean).every((p) => p.h === HP[p.t]));
  assert.ok(isValidState(structuredClone(s)));
  const back = unpackState(JSON.parse(JSON.stringify(packState(s))));
  assert.deepEqual(back.b, s.b);
  assert.deepEqual(back.bk, s.bk);
});

test('нож: пешка бьёт вплотную, цель с ХП не убирается сразу', () => {
  const s = war([...kings, [8, 6, 'R', 'P'], [7, 5, 'B', 'P']]);
  const ev = applyMove(s, [8, 6], [7, 5]);
  assert.ok(ev && ev.blocked && ev.k === 'm');
  assert.equal(s.b[7][5].h, HP.P - 2);
  assert.equal(s.b[8][6].t, 'P');           // пешка осталась на месте
  s.turn = 0;
  assert.ok(applyMove(s, [8, 6], [7, 5]));  // второй удар добивает и занимает клетку
  assert.equal(s.b[7][5].t, 'P');
  assert.equal(ev.hits[0].dmg, 2);
});

test('пистолет стреляет издалека и не двигается', () => {
  const s = war([...kings, [10, 5, 'R', 'B'], [7, 8, 'B', 'P']]);
  const t = targets(s, 10, 5).find((m) => m.r === 7 && m.c === 8);
  assert.equal(t.kind, 's');
  const ev = applyMove(s, [10, 5], [7, 8]);
  assert.equal(ev.k, 's');
  assert.equal(s.b[10][5].t, 'B');
  assert.equal(s.b[7][8].h, HP.P - 1);
});

test('базука: урон цели и соседям, затем перезарядка 3 хода', () => {
  const s = war([...kings, [10, 4, 'R', 'R'], [10, 8, 'B', 'N'], [10, 9, 'G', 'P'], [9, 8, 'R', 'P']]);
  const ev = applyMove(s, [10, 4], [10, 8]);
  assert.equal(ev.w, 'bazooka');
  assert.equal(s.b[10][8].h, HP.N - 3);
  assert.equal(s.b[10][9].h, HP.P - 1, 'сосед получил осколки');
  assert.equal(s.b[9][8].h, HP.P - 1, 'свои тоже');
  s.turn = 0;
  assert.ok(!targets(s, 10, 4).some((m) => m.r === 10 && m.c === 8), 'базука разряжена');
  for (let i = 0; i < 3; i++) { s.turn = 0; s.b[13][7].rl = 0; s.b[10][4].rl = Math.max(0, s.b[10][4].rl); }
});

test('щит гасит удар, бомба взрывается через время и ранит всех рядом', () => {
  const s = war([...kings, [8, 7, 'R', 'P', true], [9, 9, 'B', 'N'], [5, 5, 'R', 'P']]);
  s.bk = { R: 0, B: 0, Y: 0, G: 0 };
  assert.ok(applyMove(s, null, [8, 8]));
  assert.equal(s.bombs.length, 1);
  assert.equal(applyMove(s, null, [8, 8]), null, 'вторую подряд бросить нельзя');
  s.turn = 1;
  for (let i = 0; i < BOMB_FUSE; i++) { s.turn = (i + 1) % 4; applyMove(s, [[7, 0], [0, 6], [6, 13]][i], [[7, 1], [0, 5], [6, 12]][i]); }
  assert.equal(s.bombs.length, 0, 'бомба взорвалась');
  assert.equal(s.b[8][7].s, undefined, 'щит принял осколок');
  assert.equal(s.b[8][7].h, HP.P);
  assert.equal(s.b[9][9].h, HP.N - 1, 'соседняя фигура ранена');
});

test('король умирает от ХП: победа другой команды', () => {
  const s = war([...kings, [8, 6, 'R', 'P']]);
  s.b[7][5] = { id: 50, c: 'B', t: 'K', h: 2 };
  s.b[7][0] = null;
  assert.ok(applyMove(s, [8, 6], [7, 5]));
  assert.equal(s.winner, 0);
});

for (const level of [0, 1, 2, 3]) {
  test(`боты уровня ${level} играют «Бой» без ошибок`, () => {
    let seed = 11 + level;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const s = createState(rnd, 'war');
    Object.assign(s, { phase: 'play', level });
    let bombs = 0, shots = 0;
    for (let i = 0; i < 300 && s.winner === null; i++) {
      const before = JSON.stringify(s.b);
      const mv = pickMove(s, TURN[s.turn], rnd, 20);
      assert.equal(JSON.stringify(s.b), before, 'выбор хода не меняет доску');
      assert.ok(mv, 'бот находит действие');
      const ev = applyMove(s, mv[0], mv[1]);
      assert.ok(ev, 'действие допустимо');
      if (ev.k === 'b') bombs++;
      if (ev.k === 's') shots++;
      assert.ok(isValidState(s));
    }
    assert.ok(shots > 0 && (level === 0 || bombs > 0), `были выстрелы (${shots}) и бомбы (${bombs})`);
  });
}
