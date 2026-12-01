// Точка входа: связывает модули между собой.
import { VER, TURN, OWNER } from './core/config.js';
import { app, local, session, now, shown, isOnline, isMyTurn, isPlaying, timeLeft } from './store.js';
import { createNet } from './net/net.js';
import { restore, onGuest, sendState, botStep, finish } from './net/host.js';
import { onHost, sendHello, retryPending } from './net/guest.js';
import { installGradients } from './ui/pieces.js';
import { createBoardView } from './ui/board-view.js';
import { bindInput, clearSelection } from './ui/input.js';
import { $, renderHud, renderClock, dangerSet, buildSocialBar } from './ui/hud.js';
import { bindMenu, showStart } from './ui/menu.js';

// ---------- кто мы ----------
const param = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const join = /^[A-Z0-9]{4,8}$/.test(param) ? param : '';
app.mode = join ? 'guest' : session.get('c2x2.mode') === 'host' ? 'host' : '';
app.me = join ? 1 : 0;
app.code = join || local.get('c2x2.code') || '';
if (!app.me && !app.code) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  app.code = Array.from({ length: 5 }, () => abc[(Math.random() * abc.length) | 0]).join('');
  local.set('c2x2.code', app.code);
}
app.link = `${location.origin}${location.pathname}?join=${app.code}`;
app.myName = (local.get('c2x2.name') || '').slice(0, 16) || (app.me ? 'Игрок 2' : 'Игрок 1');

// ---------- отрисовка ----------
let dangerKey = '';
let danger = { out: new Set(), king: false };

app.render = () => {
  const s = shown();
  app.view.update(s);
  if (app.sel && !isMyTurn()) clearSelection();
  const key = `${s.gid}:${s.n}:${s.phase}:${s.winner}:${app.settings.hints}`;
  if (key !== dangerKey) { dangerKey = key; danger = dangerSet(s); }
  const idle = app.view.idle();
  app.view.highlight({ sel: app.sel, targets: app.targets, danger: idle ? danger.out : new Set() });
  const p = app.partner;
  const friendTurn = p && isPlaying(s) && p.gid === s.gid && p.n === s.n && OWNER[TURN[s.turn]] === 1 - app.me;
  app.view.partner(friendTurn ? p : null, friendTurn ? TURN[s.turn] : '');
  renderHud(idle && danger.king);
};

installGradients();
app.view = createBoardView($('board'), { flip: app.me === 1, onIdle: () => app.render() });
$('ver').textContent = VER;
$('codeTxt').textContent = app.mode ? app.code : '—';
if (app.mode === 'host') {
  restore();
  app.S.names[0] = app.myName;
}
buildSocialBar();
bindInput($('board'));
bindMenu();

// ---------- связь ----------
const heartbeat = () => {
  if (!app.net) return;
  if (app.mode === 'guest') sendHello();
  else if (isOnline()) sendState();
};

if (app.mode) {
  if (typeof window.mqtt === 'undefined') {
    app.warn = 'Не загрузилась библиотека связи. Обновите страницу.';
  } else {
    app.net = createNet({
      code: app.code,
      me: app.me,
      onMessage: app.mode === 'host' ? onGuest : onHost,
      onChange: () => { if (app.mode === 'guest') sendHello(); app.render(); },
    });
  }
} else showStart();

// ---------- таймеры ----------
let lastStatus = '';
setInterval(() => {
  renderClock();
  if (app.mode === 'host' && isPlaying() && app.S.limit && timeLeft() <= 0) finish(1, 'time');
  if (app.mode === 'guest') retryPending();
  const status = `${isOnline()}:${app.net?.count()}`;
  if (status !== lastStatus) { lastStatus = status; app.render(); }
}, 250);
setInterval(heartbeat, 4000);

// ---------- сворачивание и потеря сети ----------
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
  heartbeat();
  app.render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') revive(); });
addEventListener('online', revive);
// если хост перезагрузил страницу на ходу бота, бот продолжит
keepAwake();
app.render();
if (app.mode === 'host') botStep();
