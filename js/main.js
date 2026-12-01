// Точка входа: связывает модули между собой.
import { VER, TURN, OWNER, HELLO_EVERY, COUNTDOWN } from './core/config.js';
import { app, local, session, now, randomId, shown, isOnline, isMyTurn, isRunning } from './store.js';
import { createNet } from './net/net.js';
import { restore, persist, onGuest, supervise, botStep } from './net/host.js';
import { onHost, sendHello } from './net/guest.js';
import { installGradients } from './ui/pieces.js';
import { createBoardView } from './ui/board-view.js';
import { bindInput, clearSelection } from './ui/input.js';
import { $ } from './ui/dom.js';
import { renderHud, renderClock, dangerSet, buildSocialBar } from './ui/hud.js';
import { bindLobby, renderLobby, showStart } from './ui/lobby.js';
import { bindMenu } from './ui/menu.js';
import { sfx } from './ui/audio.js';

// ---------- кто мы ----------
const param = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const join = /^[A-Z0-9]{4,8}$/.test(param) ? param : '';
const hosting = !join && session.get('c2x2.mode') === 'host' && !!session.get('c2x2.code');
app.mode = join ? 'guest' : hosting ? 'host' : '';
app.me = join ? 1 : 0;
app.code = join || (hosting ? session.get('c2x2.code') : '');
app.link = `${location.origin}${location.pathname}?join=${app.code}`;
app.myName = (local.get('c2x2.name') || '').slice(0, 16) || (app.me ? 'Игрок 2' : 'Игрок 1');
app.sid = session.get('c2x2.sid') || randomId();
session.set('c2x2.sid', app.sid);
app.inst = randomId();

// ---------- отрисовка ----------
let dangerKey = '';
let danger = { out: new Set(), king: false };
let lastPhase = '';

app.render = () => {
  const s = shown();
  const inLobby = !!app.mode && (s.phase === 'lobby' || app.busy);
  $('lobby').hidden = !inLobby;
  $('main').hidden = !app.mode || inLobby;
  $('bar').hidden = !app.mode || inLobby;
  if (lastPhase === 'countdown' && s.phase === 'play') sfx.turn();
  lastPhase = s.phase;
  if (inLobby) renderLobby(s);

  app.view.update(s);
  if (app.sel && !isMyTurn()) clearSelection();
  const key = `${s.gid}:${s.n}:${s.phase}:${s.winner}:${app.settings.hints}`;
  if (key !== dangerKey) { dangerKey = key; danger = dangerSet(s); }
  const idle = app.view.idle();
  app.view.highlight({ sel: app.sel, targets: app.targets, danger: idle ? danger.out : new Set() });
  const p = app.partner;
  const friendTurn = p && isRunning(s) && p.gid === s.gid && p.n === s.n && OWNER[TURN[s.turn]] === 1 - app.me;
  app.view.partner(friendTurn ? p : null, friendTurn ? TURN[s.turn] : '');
  renderHud(idle && danger.king);
};

/** Выйти на стартовый экран, предупредив напарника. */
function leave() {
  if (isRunning() && !confirm('Выйти из игры?')) return;
  app.net?.send({ t: 'bye' });
  if (app.mode === 'host') persist();
  session.set('c2x2.mode', '');
  setTimeout(() => location.assign(location.pathname), 150); // даём сообщению уйти
}

installGradients();
app.view = createBoardView($('board'), { flip: app.me === 1, onIdle: () => app.render() });
$('ver').textContent = VER;
$('codeTxt').textContent = app.code || '—';
if (app.mode === 'host') {
  restore();
  app.S.names[0] = app.myName;
}
buildSocialBar();
bindInput($('board'));
bindLobby(leave);
bindMenu(leave);

// ---------- связь ----------
if (app.mode) {
  if (typeof window.mqtt === 'undefined') {
    app.warn = 'Не загрузилась библиотека связи. Обновите страницу.';
  } else {
    app.net = createNet({
      code: app.code,
      me: app.me,
      ident: { sid: app.sid, inst: app.inst },
      onMessage: app.mode === 'host' ? onGuest : onHost,
      onChange: () => { if (app.mode === 'guest') sendHello(); app.render(); },
    });
  }
} else showStart();

// ---------- таймеры ----------
let lastStatus = '';
setInterval(() => {
  if (!app.mode) return;
  if (app.mode === 'host') supervise();
  renderClock();
  const count = app.S.phase === 'countdown' ? Math.ceil((COUNTDOWN - (now() - app.turnAt)) / 1000) : 0;
  const status = `${isOnline()}:${app.net?.count()}:${app.synced}:${count}`;
  if (status !== lastStatus) { lastStatus = status; app.render(); }
}, 200);
setInterval(() => { if (app.mode === 'guest') sendHello(); }, HELLO_EVERY);

// ---------- сворачивание, потеря сети, закрытие ----------
let wakeLock = null;
async function keepAwake() {
  try {
    if (navigator.wakeLock && document.visibilityState === 'visible' && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* не поддерживается */ }
}
function revive() {
  keepAwake();
  app.net?.revive();
  if (app.mode === 'guest') sendHello();
  app.render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') revive(); });
addEventListener('online', revive);
addEventListener('pageshow', (e) => { if (e.persisted) revive(); });
addEventListener('pagehide', () => {
  app.net?.send({ t: 'bye' });
  if (app.mode === 'host') persist();
});

keepAwake();
app.render();
if (app.mode === 'host') botStep();
