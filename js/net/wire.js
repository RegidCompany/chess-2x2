// Сжатие позиции для отправки по сети: сообщения получаются в несколько раз меньше.
import { N, WIRE_LOG } from '../core/config.js';
import { isValidState } from '../core/rules.js';

export function packState(s) {
  const pieces = [];
  s.b.forEach((row, r) => row.forEach((p, c) => {
    if (p) pieces.push(`${p.id}${p.c}${p.t}${p.s ? '!' : ''}${p.h ? ':' + p.h : ''}${p.rl ? '.' + p.rl : ''}@${r * N + c}`);
  }));
  const { b, log, ...rest } = s;
  return { ...rest, p: pieces.join(' '), log: log.slice(-WIRE_LOG) };
}

/** Возвращает позицию или null, если пришли испорченные данные. */
export function unpackState(w) {
  if (!w || typeof w.p !== 'string') return null;
  const b = Array.from({ length: N }, () => Array(N).fill(null));
  for (const token of w.p.split(' ').filter(Boolean)) {
    const m = /^(\d+)([RBYG])([PNBRQK])(!?)(?::(\d+))?(?:\.(\d+))?@(\d+)$/.exec(token);
    const at = m ? Number(m[7]) : -1;
    if (!m || at >= N * N) return null;
    b[Math.floor(at / N)][at % N] = { id: Number(m[1]), c: m[2], t: m[3], ...(m[4] ? { s: 1 } : {}), ...(m[5] ? { h: Number(m[5]) } : {}), ...(m[6] ? { rl: Number(m[6]) } : {}) };
  }
  const { p, ...rest } = w;
  const s = { ...rest, b };
  return isValidState(s) ? s : null;
}
