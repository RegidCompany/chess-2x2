// Поток для долгого счёта эксперта: страница не замирает, пока бот думает.
import { pickMove } from './bot.js';

self.onmessage = (e) => {
  const { id, s, color, budget } = e.data;
  try {
    self.postMessage({ id, mv: pickMove(s, color, Math.random, budget) });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
