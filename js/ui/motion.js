// Математика движения. Всё считается от прошедшего времени, а не от номера кадра,
// поэтому на 30, 60 и 144 Гц фигуры движутся одинаково. Без DOM, есть тесты.

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOut = (t) => 1 - (1 - t) ** 3;

/**
 * Плавное догоняние цели. dt и tau в мс: за время tau остаётся 37% пути.
 * Результат не зависит от того, на сколько кадров разбито это время.
 */
export const damp = (current, target, dt, tau) => target + (current - target) * Math.exp(-dt / tau);

/** Сколько ключевых точек нужно: около 120 в секунду, чтобы было гладко и на быстрых экранах. */
export const sampleCount = (duration) => Math.max(24, Math.ceil(duration / 8));

/**
 * Положение фигуры в момент p (0..1) одного хода.
 * Возвращает x, y в клетках, высоту h в % клетки и масштаб sx, sy.
 */
export function moveFrame(p, { from, to, dist, lift = 0, rise = 0, knight = false, blocked = false, dropped = false }) {
  const [x0, y0] = from, [x1, y1] = to;
  const A = dropped ? 0 : 0.16;               // фигура приподнимается
  const B = blocked ? 0.64 : 0.9;             // долетела
  const hop = knight ? 0.22 : 0.08;
  const at = (t, h, sx, sy = sx) => ({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, h, sx, sy });

  if (p < A) {
    const k = easeInOut(p / A);
    return at(0, rise * k, 1 + 0.14 * k);
  }
  if (p < B) {
    const u = (p - A) / (B - A);
    const t = (dropped ? easeOut : easeInOut)(u);
    const arc = Math.sin(Math.PI * t);
    const held = dropped ? 0 : 1 - easeInOut(u);
    return at(t, (dropped ? rise * (1 - t) : rise * held) + lift * arc, 1 + 0.14 * held + (dropped ? 0 : hop * arc));
  }
  if (!blocked) {                             // мягкая посадка
    const s = Math.sin(Math.PI * clamp01((p - B) / (1 - B)));
    return at(1, -4 * s, 1 + 0.16 * s, 1 - 0.16 * s);
  }
  const R = 0.72;                             // удар о щит и отскок назад
  if (p < R) return at(1, 0, 1 - 0.14 * Math.sin((Math.PI * (p - B)) / (R - B)));
  const v = clamp01((p - R) / (1 - R));
  const arc = Math.sin(Math.PI * easeInOut(v));
  // dist нужен, чтобы дальний отскок был чуть выше
  return at(1 - easeInOut(v), (14 + dist) * arc, 1 + 0.08 * arc);
}
