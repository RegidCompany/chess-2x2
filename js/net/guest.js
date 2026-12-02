// Друг: показывает состояние хоста и сообщает ему о своих действиях.
// Все действия (готовность, ход, сдача) повторяются в каждом «hello»,
// пока хост их не подтвердит, поэтому потерянное сообщение ничего не ломает.
import { VER, OFFLINE_AFTER, HELLO_EVERY, HELLO_FAST } from '../core/config.js';
import { applyMove } from '../core/rules.js';
import { unpackState } from './wire.js';
import { app, now, isOnline } from '../store.js';
import { receiveSocial } from './social.js';

let epoch = 0;
let rev = -1;
let epochHeard = 0;
let helloAt = 0;

export function sendHello(via = null) {
  if (!app.net) return;
  const p = app.pend;
  helloAt = now();
  app.net.send({
    t: 'hello', ver: VER, name: app.myName, rtt: app.rtt, t0: now(),
    ack: { epoch, rev },
    ready: app.readyFor,
    resign: app.resignFor,
    move: p ? { mid: p.mid, gid: p.gid, n: p.n, from: p.from, to: p.to } : null,
  }, { all: !app.synced || !!p || !isOnline(), via });
}

/** Вызывается по таймеру: пока связи нет, стучимся чаще. */
export function helloTick() {
  const settled = app.synced && !app.pend && isOnline();
  if (now() - helloAt >= (settled ? HELLO_EVERY : HELLO_FAST)) sendHello();
}

export function onHost(m) {
  if (m.t === 'bye') {
    if (m.inst === app.peerInst) { app.gone = true; app.synced = false; app.render(); }
    return;
  }
  if (m.t !== 'host') { if (!app.busy) receiveSocial(m); return; }
  if (m.busy) {
    if (m.busy === app.sid && !app.busy) { app.busy = true; app.pend = null; app.render(); }
    return;
  }
  if ((m.to && m.to !== app.sid) || (m.seat && m.seat !== app.sid)) return; // это не нам
  if (m.ver !== VER) { // другая версия: позицию не разобрать, просим обновиться
    app.warn = 'Версии игры различаются. Обоим обновить страницу (Ctrl+F5).';
    app.render();
    return;
  }
  if (!Number.isFinite(m.epoch) || !Number.isInteger(m.rev)) return;
  if (m.epoch < epoch && now() - epochHeard < OFFLINE_AFTER) return; // запоздавшее от старой загрузки
  const fresh = !!m.S && (m.epoch !== epoch || m.rev > rev);
  const incoming = fresh ? unpackState(m.S) : null;
  if (fresh && !incoming) return;

  const wasOnline = isOnline(), wasSynced = app.synced, wasBusy = app.busy;
  app.seen = now();
  app.gone = false;
  app.busy = false;
  app.joined = true;
  app.peerInst = m.inst;
  app.warn = '';
  if (m.to && m.echo) app.rtt = Math.max(0, now() - m.echo);

  let changed = false;
  if (fresh) {
    const s = incoming;
    changed = app.S.gid !== s.gid || app.S.n !== s.n || app.S.phase !== s.phase || app.S.winner !== s.winner;
    app.S = s;
    epoch = m.epoch;
    rev = m.rev;
    if (app.readyFor !== null && s.gid !== app.readyFor) app.readyFor = null;
    if (app.resignFor !== null && (s.gid !== app.resignFor || s.winner !== null)) app.resignFor = null;
    const p = app.pend;
    if (p && (s.gid !== p.gid || s.n !== p.n || s.winner !== null)) app.pend = null; // ход принят
    if (changed) { app.sel = null; app.targets = []; }
  }
  const rejected = !!app.pend && m.reject === app.pend.mid;
  if (rejected) app.pend = null;

  if (m.epoch === epoch) {
    epochHeard = now();
    // часы подстраиваем с поправкой на задержку сети
    if (m.rev === rev) app.turnAt = now() - (Number(m.el) || 0) - Math.min(app.rtt / 2, 1500);
  }
  app.synced = m.epoch === epoch && m.rev === rev;

  if (fresh) sendHello(); // сразу подтверждаем получение
  if (fresh || rejected || !wasOnline || wasBusy || app.synced !== wasSynced) app.render();
}

/** Свой ход показываем сразу, не дожидаясь ответа хоста. */
export function guestMove(from, to) {
  const predicted = structuredClone(app.S);
  if (!applyMove(predicted, from, to)) return;
  app.pend = { mid: 1 + Math.floor(Math.random() * 1e9), from, to, gid: app.S.gid, n: app.S.n, at: now(), predicted };
  sendHello();
  app.render();
}

export function setReady(on) {
  app.readyFor = on ? app.S.gid : null;
  sendHello();
  app.render();
}

export function guestResign() {
  app.resignFor = app.S.gid;
  sendHello();
}
