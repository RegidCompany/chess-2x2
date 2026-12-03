// Общее состояние приложения и мелкие помощники.
import { OWNER, TURN, TEAM, OFFLINE_AFTER } from './core/config.js';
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
  mode: '',            // 'host' | 'guest' | '' (стартовый экран)
  code: '',
  link: '',
  myName: '',
  sid: '',             // постоянный номер вкладки (переживает перезагрузку)
  inst: '',            // номер текущей загрузки страницы
  turnAt: Date.now(),  // с какого момента идёт отсчёт часов или стартового таймера

  // связь с напарником
  seen: 0,             // когда последний раз слышали напарника
  gone: false,         // напарник сам сообщил, что уходит
  joined: false,
  peerInst: '',
  synced: false,       // у обоих игроков одна и та же позиция
  rtt: 0,              // задержка туда-обратно, мс
  busy: false,         // место напарника занято другим человеком
  pend: null,          // ход друга, ещё не подтверждённый хостом
  readyFor: null,      // друг: в каком лобби нажал «Готов»
  resignFor: null,     // друг: в какой партии нажал «Сдаться»
  warn: '',
  since: Date.now(),   // когда открыли страницу (для подсказок о связи)

  sel: null,           // выбранная клетка
  targets: [],
  partner: null,       // что сейчас выбирает напарник
  pingMode: false,
  bombMode: false,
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
export const randomId = () => Math.random().toString(36).slice(2, 10);

/** Состояние, которое видит игрок: у друга свой ход показывается сразу. */
export const shown = () => (app.pend ? app.pend.predicted : app.S);

/** Напарник на связи прямо сейчас. */
export const isOnline = () =>
  !!(app.net && app.net.up() && !app.gone && app.seen && now() - app.seen < OFFLINE_AFTER);

export const isPlaying = (s = app.S) => s.phase === 'play' && s.winner === null;
/** Партия идёт и не стоит на паузе. */
export const isRunning = (s = app.S) => isPlaying(s) && !s.paused;
export const isMyTurn = () => !app.pend && !app.busy && isRunning() && isOnline() &&
  OWNER[TURN[app.S.turn]] === app.me;

/** Сколько времени осталось у команды людей, мс. */
export function timeLeft() {
  const s = app.S;
  let v = s.clock[0];
  if (s.limit && isRunning(s) && TEAM[TURN[s.turn]] === 0) {
    // без связи часы на экране замирают
    const until = isOnline() ? now() : Math.max(app.seen, app.turnAt);
    v -= until - app.turnAt;
  }
  return Math.max(0, v);
}
