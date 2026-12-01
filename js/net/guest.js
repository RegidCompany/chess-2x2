// Друг: получает состояние от хоста и отправляет ему свои ходы.
import { VER } from '../core/config.js';
import { applyMove, isValidState } from '../core/rules.js';
import { app, now } from '../store.js';
import { receiveSocial } from './social.js';

let lastSeq = 0;

export function onHost(m) {
  app.seen = now();
  if (receiveSocial(m)) return;
  if (m.t !== 's' || !(m.seq > lastSeq) || !isValidState(m.S)) return;
  lastSeq = m.seq;
  const s = m.S;
  const changed = app.S.gid !== s.gid || app.S.n !== s.n || app.S.phase !== s.phase || app.S.winner !== s.winner;
  app.S = s;
  app.turnAt = now() - (Number(m.el) || 0);
  app.warn = m.ver === VER ? '' : 'Внимание: версия страницы устарела, нажмите Ctrl+F5';
  const p = app.pend;
  if (p && (s.gid !== p.gid || s.n !== p.n || s.winner !== null)) app.pend = null; // хост ответил
  if (changed) { app.sel = null; app.targets = []; }
  app.render();
}

/** Свой ход показываем сразу, не дожидаясь ответа хоста. */
export function guestMove(from, to) {
  const predicted = structuredClone(app.S);
  if (!applyMove(predicted, from, to)) return;
  app.pend = { from, to, gid: app.S.gid, n: app.S.n, tries: 0, at: now(), predicted };
  sendPending();
  app.render();
}

function sendPending() {
  const { from, to, gid, n } = app.pend;
  app.net.send({ t: 'move', from, to, gid, n });
}

/** Если ответа нет, повторяем ход (хост отбросит дубль), потом откатываем. */
export function retryPending() {
  const p = app.pend;
  if (!p || now() - p.at < 2500) return;
  if (p.tries >= 3) { app.pend = null; app.render(); return; }
  p.tries += 1;
  p.at = now();
  sendPending();
}

export function sendHello() {
  app.net.send({ t: 'name', v: app.myName, ver: VER });
}
