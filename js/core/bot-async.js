// Выбор хода ботом без остановки страницы. Эксперт считает в отдельном потоке,
// а если поток недоступен или завис, счёт идёт обычным путём с коротким бюджетом.
import { pickMove } from './bot.js';

let worker = null;
let broken = false;
let seq = 0;
const waiting = new Map();

function spawn() {
  if (broken || worker || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./bot-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const done = waiting.get(e.data.id);
      if (done) { waiting.delete(e.data.id); done(e.data); }
    };
    worker.onerror = () => { broken = true; worker = null; for (const done of waiting.values()) done({ error: 'worker' }); waiting.clear(); };
  } catch { broken = true; worker = null; }
  return worker;
}

/** Всегда возвращает ход (или null, если ходов нет); любые сбои гасит. */
export async function pickAsync(s, color, budget = 300) {
  const heavy = s.level === 3 && s.mode !== 'war';
  if (heavy && spawn()) {
    const id = ++seq;
    const answer = await new Promise((resolve) => {
      const timer = setTimeout(() => { waiting.delete(id); resolve({ error: 'timeout' }); }, budget + 2500);
      waiting.set(id, (m) => { clearTimeout(timer); resolve(m); });
      try { worker.postMessage({ id, s, color, budget }); } catch { clearTimeout(timer); waiting.delete(id); resolve({ error: 'post' }); }
    });
    if (!answer.error) return answer.mv;
  }
  try {
    return pickMove(s, color, Math.random, heavy ? 120 : budget);
  } catch {
    return fallbackMove(s, color);
  }
}

/** Последняя защита: любой допустимый ход, чтобы партия не встала. */
function fallbackMove(s, color) {
  const level = s.level;
  s.level = 0;
  try { return pickMove(s, color, Math.random); } catch { return null; } finally { s.level = level; }
}
