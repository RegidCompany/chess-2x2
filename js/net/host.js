// Хост: главный судья партии. Только он меняет настоящее состояние.
//
// Как держится синхронизация:
//  • у каждого изменения есть номер (rev);
//  • друг раз в секунду присылает «hello»: какой rev он видит и что хочет сделать;
//  • если он отстал, хост присылает всё состояние заново;
//  • боты ждут, пока друг получит предыдущий ход;
//  • без напарника партия не начинается, а при обрыве встаёт на паузу.
import { VER, TURN, TEAM, OWNER, BOT_PAUSE, COUNTDOWN, HELLO_EVERY, OFFLINE_AFTER } from '../core/config.js';
import { createState, applyMove, spawnBonus, isValidState, isSquare } from '../core/rules.js';
import { pickAsync } from '../core/bot-async.js';
import { packState } from './wire.js';
import { app, local, now, isOnline, isPlaying, isRunning, timeLeft } from '../store.js';
import { receiveSocial } from './social.js';

const SAVE_KEY = 'c2x2.save.v9';
const epoch = now();   // номер этой загрузки страницы хоста
let rev = 0;           // номер последнего изменения
let ack = null;        // что подтвердил друг
let lastFull = 0;
let botTimer = null;

// ---------- сохранение ----------
export function savedGame() {
  try {
    const d = JSON.parse(local.get(SAVE_KEY));
    return d && typeof d.code === 'string' && isValidState(d.S) ? d : null;
  } catch { return null; }
}

const save = () => local.set(SAVE_KEY, JSON.stringify({ code: app.code, S: app.S }));

export function restore() {
  const d = savedGame();
  if (d && d.code === app.code) {
    app.S = d.S;
    app.S.ready = false;
    if (app.S.phase === 'countdown') app.S.phase = 'lobby';
    if (isPlaying()) app.S.paused = true; // продолжим, когда вернётся напарник
  }
  app.turnAt = now();
}

/** Списывает прошедшее время. Вызывать перед любым изменением состояния. */
function settle(at = now()) {
  const s = app.S;
  if (s.phase !== 'play') return; // во время отсчёта turnAt — начало отсчёта
  const until = Math.max(app.turnAt, Math.min(at, now()));
  if (s.limit && isRunning(s) && TEAM[TURN[s.turn]] === 0) {
    s.clock[0] = Math.max(0, s.clock[0] - (until - app.turnAt));
  }
  app.turnAt = now();
}

export function persist() {
  settle();
  save();
}

// ---------- отправка ----------
const isSynced = () => !!ack && ack.epoch === epoch && ack.rev === rev;

function transmit(full, extra = {}, via = null) {
  if (!app.net) return;
  const msg = { t: 'host', ver: VER, epoch, rev, el: now() - app.turnAt, seat: app.S.seat, ...extra };
  if (full) { msg.S = packState(app.S); lastFull = now(); }
  app.net.send(msg, { all: full || !!extra.busy || !isSynced(), via });
}

/** Подключились к серверу: сразу сообщаем о себе, чтобы друг нашёл игру без задержки. */
export const announce = (link) => transmit(true, {}, link);

function commit() {
  rev += 1;
  app.synced = false;
  save();
  transmit(true);
  app.render();
  botStep();
}

// ---------- лобби и старт ----------
function freshMatch(phase) {
  const { names, seat, limit, level, bonusOn, ready, mode } = app.S;
  app.S = createState(Math.random, mode);
  Object.assign(app.S, { names, seat, limit, level, bonusOn, clock: [limit * 1000, limit * 1000], phase });
  app.S.ready = phase === 'countdown' && ready;
  app.sel = null;
  app.targets = [];
  app.partner = null;
  app.turnAt = now();
  commit();
}

/** Начать можно только вдвоём: друг на связи, нажал «Готов» и у него та же версия. */
export const canStart = () => app.S.phase === 'lobby' && isOnline() && app.S.ready && !app.warn;

export function startGame() {
  if (canStart()) freshMatch('countdown');
}

export const toLobby = () => freshMatch('lobby');

export function setOptions({ limit, level, bonusOn, mode }) {
  if (app.S.phase !== 'lobby') return;
  if (mode && mode !== (app.S.mode || 'classic')) { // режим меняет расстановку: собираем новую партию
    const { names, seat, ready, phase } = app.S;
    app.S = Object.assign(createState(Math.random, mode), { names, seat, ready, phase });
  }
  Object.assign(app.S, { limit, level, bonusOn, clock: [limit * 1000, limit * 1000] });
  commit();
}

export function setHostName(name) {
  settle();
  app.S.names[0] = name;
  commit();
}

// ---------- ход игры ----------
/** Вызывается по таймеру и при каждом сообщении: отсчёт, пауза, окончание времени. */
export function supervise() {
  const s = app.S, online = isOnline();
  if (s.phase === 'countdown') {
    if (!online) { s.phase = 'lobby'; s.ready = false; commit(); }
    else if (now() - app.turnAt >= COUNTDOWN) {
      // стартуем, только если друг видит отсчёт и отзывался только что
      if (isSynced() && now() - app.seen < HELLO_EVERY * 2) { s.phase = 'play'; app.turnAt = now(); commit(); }
      else if (now() - app.turnAt >= COUNTDOWN * 2) { s.phase = 'lobby'; s.ready = false; commit(); }
    }
  } else if (s.phase === 'lobby') {
    if (!online && s.ready) { s.ready = false; commit(); }
  } else if (isPlaying(s)) {
    if (!online && !s.paused) {
      settle(app.seen + HELLO_EVERY); // время после обрыва не списываем
      s.paused = true;
      commit();
    } else if (online && s.paused) {
      s.paused = false;
      app.turnAt = now();
      commit();
    } else if (s.limit && isRunning(s) && timeLeft() <= 0) finish(1, 'time');
  }
}

export function botStep(wait) {
  clearTimeout(botTimer);
  const s = app.S;
  if (!isRunning(s) || OWNER[TURN[s.turn]] !== -1) return;
  const { gid, n } = s;
  // ждём, пока доиграет анимация предыдущего хода
  const delay = wait ?? app.view.busyFor() + BOT_PAUSE[0] + Math.random() * (BOT_PAUSE[1] - BOT_PAUSE[0]);
  botTimer = setTimeout(async () => {
    if (app.S.gid !== gid || app.S.n !== n || !isRunning()) return;
    if (!isOnline() || !isSynced()) { botStep(200); return; } // друг ещё не получил прошлый ход
    const snapshot = structuredClone(app.S);
    const mv = await pickAsync(snapshot, TURN[snapshot.turn]);
    if (app.S.gid !== gid || app.S.n !== n || !isRunning()) return; // пока бот думал, всё изменилось
    if (!mv || !move(mv[0], mv[1])) botStep(1500);          // не вышло: пробуем ещё раз чуть позже
  }, delay);
}

function move(from, to) {
  if (!isRunning()) return false;
  settle();
  if (app.S.limit && app.S.clock[0] <= 0) { finish(1, 'time'); return false; }
  if (!applyMove(app.S, from, to)) return false;
  spawnBonus(app.S);
  commit();
  return true;
}

export function hostMove(from, to) {
  if (isOnline() && OWNER[TURN[app.S.turn]] === 0) move(from, to);
}

export function finish(winner, reason) {
  if (!isPlaying()) return;
  settle();
  Object.assign(app.S, { winner, reason, paused: false });
  commit();
}

// ---------- сообщения от друга ----------
export function onGuest(m) {
  if (m.t === 'name') { // так здоровалась прошлая версия игры
    app.warn = 'У друга старая версия страницы: пусть нажмёт Ctrl+F5';
    app.render();
    return;
  }
  if (typeof m.sid !== 'string' || !m.sid) return;
  const seated = m.sid === app.S.seat;
  if (m.t === 'bye') {
    if (seated && m.inst === app.peerInst) { app.gone = true; supervise(); app.render(); }
    return;
  }
  if (m.t !== 'hello') { if (seated) receiveSocial(m); return; }

  // место напарника одно: чужому отвечаем «занято», пока хозяин места на связи
  const reserved = isOnline() || (!app.joined && now() - epoch < OFFLINE_AFTER);
  if (!seated && app.S.seat && reserved) { transmit(false, { busy: m.sid }); return; }

  const wasSynced = app.synced, wasOnline = isOnline(), wasWarn = app.warn;
  const before = rev;
  app.seen = now();
  app.gone = false;
  app.joined = true;
  app.peerInst = m.inst;
  app.rtt = Number(m.rtt) || 0;
  app.warn = m.ver === VER ? '' : 'У друга другая версия страницы: пусть нажмёт Ctrl+F5';
  ack = m.ack || null;

  const s = app.S;
  const name = String(m.name || '').slice(0, 16) || 'Игрок 2';
  const ready = s.phase === 'lobby' ? m.ready === s.gid && !app.warn : s.ready;
  if (!seated || name !== s.names[1] || ready !== s.ready) {
    settle();
    if (!seated) { s.seat = m.sid; app.partner = null; }
    s.names[1] = name;
    s.ready = ready;
    commit();
  }
  supervise();

  let reject = null;
  if (m.resign === app.S.gid) finish(1, 'resign');
  const mv = m.move;
  if (mv && mv.gid === app.S.gid && mv.n === app.S.n) {
    const allowed = OWNER[TURN[app.S.turn]] === 1 && (mv.from === null || isSquare(mv.from)) && isSquare(mv.to);
    if (!allowed || !move(mv.from, mv.to)) reject = mv.mid;
  }

  app.synced = isSynced();
  const behind = !app.synced && (rev === before ? now() - lastFull > 500 : false);
  transmit(behind || reject !== null, { to: m.sid, echo: m.t0, reject });
  if (app.synced !== wasSynced || !wasOnline || app.warn !== wasWarn) app.render();
}
