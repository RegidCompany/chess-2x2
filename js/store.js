// Общее состояние приложения и мелкие помощники.
import { OWNER, TURN, TEAM } from './core/config.js';
import { createState } from './core/rules.js';

const safe = (kind) => ({
  get: (k) => { try { return window[kind].getItem(k); } catch { return null; } },
  set: (k, v) => { try { window[kind].setItem(k, v); } catch { /* приватный режим */ } },
});
export const local = safe('localStorage');
export const session = safe('sessionStorage');

export const app = {
  S: createState(),
  me: 0,               // 0 = хост, 1 = друг
  mode: '',            // 'host' | 'guest' | ''
  code: '',
  link: '',
  myName: '',
  turnAt: Date.now(),  // с какого момента идёт отсчёт часов
  seen: 0,             // когда последний раз слышали друга
  joined: false,
  warn: '',
  sel: null,           // выбранная клетка
  targets: [],
  pend: null,          // ход друга, ещё не подтверждённый хостом
  partner: null,       // что сейчас выбирает напарник
  pingMode: false,
  settings: {
    snd: local.get('c2x2.snd') !== '0',
    hints: local.get('c2x2.hints') !== '0',
    speed: local.get('c2x2.speed') || 'normal',
  },
  net: null,
  view: null,
  render() {},
};

export const now = () => Date.now();

/** Состояние, которое видит игрок: у друга свой ход показывается сразу. */
export const shown = () => (app.pend ? app.pend.predicted : app.S);

export function isOnline() {
  const on = !!(app.net && app.net.up() && now() - app.seen < 12000);
  if (on) app.joined = true;
  return on;
}

export const isPlaying = (s = app.S) => s.phase === 'play' && s.winner === null;
export const isMyTurn = () => !app.pend && isPlaying() && OWNER[TURN[app.S.turn]] === app.me;

/** Сколько времени осталось у команды людей, мс. */
export function timeLeft() {
  const s = app.S;
  let v = s.clock[0];
  if (s.limit && isPlaying(s) && TEAM[TURN[s.turn]] === 0) v -= now() - app.turnAt;
  return Math.max(0, v);
}
