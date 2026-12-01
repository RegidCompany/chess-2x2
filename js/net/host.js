// Хост: главный судья партии. Только он меняет настоящее состояние.
import { VER, TURN, TEAM, OWNER, BOT_PAUSE } from '../core/config.js';
import { createState, applyMove, spawnBonus, isValidState } from '../core/rules.js';
import { pickMove } from '../core/bot.js';
import { app, local, now, isOnline, isPlaying } from '../store.js';
import { receiveSocial } from './social.js';

const SAVE_KEY = 'c2x2.state.v8';
let seq = 0;
let botTimer = null;

export function restore() {
  try {
    const saved = JSON.parse(local.get(SAVE_KEY));
    if (isValidState(saved)) app.S = saved;
  } catch { /* нет сохранения */ }
  app.turnAt = now();
}

/** Списывает прошедшее время. Вызывать перед любым изменением состояния. */
function settle() {
  const s = app.S, t = now();
  if (s.limit && isPlaying(s) && TEAM[TURN[s.turn]] === 0) s.clock[0] = Math.max(0, s.clock[0] - (t - app.turnAt));
  app.turnAt = t;
}

export function sendState() {
  if (!app.net.up()) return;
  seq = Math.max(seq + 1, now());
  app.net.send({ t: 's', S: app.S, el: now() - app.turnAt, ver: VER, seq });
}

function commit() {
  local.set(SAVE_KEY, JSON.stringify(app.S));
  sendState();
  app.render();
  botStep();
}

export function botStep() {
  clearTimeout(botTimer);
  const s = app.S;
  if (!isPlaying(s) || OWNER[TURN[s.turn]] !== -1) return;
  const { gid, n } = s;
  const pause = BOT_PAUSE[0] + Math.random() * (BOT_PAUSE[1] - BOT_PAUSE[0]);
  botTimer = setTimeout(() => {
    if (app.S.gid !== gid || app.S.n !== n || !isPlaying()) return;
    const mv = pickMove(app.S, TURN[app.S.turn]);
    if (mv) move(mv[0], mv[1]);
  }, app.view.busyFor() + pause); // ждём, пока доиграет анимация предыдущего хода
}

function move(from, to) {
  if (!isPlaying()) return;
  settle();
  if (app.S.limit && app.S.clock[0] <= 0) { finish(1, 'time'); return; }
  if (!applyMove(app.S, from, to)) return;
  spawnBonus(app.S);
  commit();
}

export function hostMove(from, to) {
  if (OWNER[TURN[app.S.turn]] === 0) move(from, to);
}

export function finish(winner, reason) {
  if (!isPlaying()) return;
  settle();
  app.S.winner = winner;
  app.S.reason = reason;
  commit();
}

export function newGame({ limit, level, bonusOn }) {
  const names = app.S.names;
  app.S = createState();
  Object.assign(app.S, { names, level, limit, bonusOn, clock: [limit * 1000, limit * 1000], phase: 'play' });
  app.sel = null;
  app.targets = [];
  app.turnAt = now();
  commit();
}

export function setHostName(name) {
  settle();
  app.S.names[0] = name;
  commit();
}

export function onGuest(m) {
  const wasOnline = isOnline();
  app.seen = now();
  if (receiveSocial(m)) return;
  const s = app.S;
  if (m.t === 'move') {
    if (m.gid === s.gid && m.n === s.n && OWNER[TURN[s.turn]] === 1) move(m.from, m.to);
    else sendState(); // дубль или устаревший ход: напоминаем, что сейчас на доске
  } else if (m.t === 'name') {
    const name = String(m.v).slice(0, 16) || 'Игрок 2';
    const warn = m.ver === VER ? '' : 'Внимание: у друга другая версия страницы, пусть нажмёт Ctrl+F5';
    if (!wasOnline || name !== s.names[1] || warn !== app.warn) {
      app.warn = warn;
      settle();
      s.names[1] = name;
      commit();
    }
  } else if (m.t === 'resign') {
    finish(1, 'resign');
  }
}
