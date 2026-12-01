import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damp, moveFrame, sampleCount } from '../js/ui/motion.js';

test('перетаскивание одинаково на 30, 60 и 144 Гц', () => {
  const after = (hz) => {
    let x = 0;
    const frames = hz / 2; // полсекунды
    for (let i = 0; i < frames; i++) x = damp(x, 10, 500 / frames, 120);
    return x;
  };
  assert.ok(Math.abs(after(30) - after(144)) < 1e-9);
  assert.ok(Math.abs(after(60) - after(144)) < 1e-9);
});

for (const [name, extra] of [['обычный', {}], ['конь', { knight: true, lift: 110 }], ['щит', { blocked: true }], ['после перетаскивания', { dropped: true, lift: 0 }]]) {
  test(`ход «${name}» идёт без скачков`, () => {
    const o = { from: [2, 9], to: [6, 5], dist: 5.7, lift: 45, rise: 14, ...extra };
    let prev = moveFrame(0, o);
    for (let i = 1; i <= 1000; i++) {
      const f = moveFrame(i / 1000, o);
      for (const [key, max] of [['x', 0.05], ['y', 0.05], ['h', 2], ['sx', 0.02], ['sy', 0.02]]) {
        assert.ok(Number.isFinite(f[key]) && Math.abs(f[key] - prev[key]) <= max, `${key} на шаге ${i}`);
      }
      prev = f;
    }
    const end = o.blocked ? o.from : o.to;
    assert.ok(Math.abs(prev.x - end[0]) < 1e-9 && Math.abs(prev.y - end[1]) < 1e-9);
    assert.ok(Math.abs(prev.sx - 1) < 1e-9 && Math.abs(prev.h) < 1e-9);
  });
}

test('на длинную анимацию хватает точек для быстрых экранов', () => {
  assert.ok(sampleCount(800) >= 100);
});
