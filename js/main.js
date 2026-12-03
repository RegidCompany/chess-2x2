// Точка входа: связывает модули между собой.
import { VER, TURN, OWNER, COUNTDOWN } from './core/config.js';
import { app, local, session, now, randomId, shown, isOnline, isMyTurn, isRunning } from './store.js';
import { createNet } from './net/net.js';
import { restore, persist, onGuest, supervise, botStep, announce } from './net/host.js';
import { onHost, sendHello, helloTick } from './net/guest.js';
import { installGradients } from './ui/pieces.js';
import { createBoardView } from './ui/board-view.js';
import { bindInput, clearSelection } from './ui/input.js';
import { bindCamera } from './ui/camera.js';
import { toast } from './ui/effects.js';
import { $ } from './ui/dom.js';
import { renderHud, renderClock, dangerSet, buildSocialBar } from './ui/hud.js';
import { bindLobby, renderLobby, setupStart } from './ui/lobby.js';
import { bindMenu } from './ui/menu.js';
import { sfx } from './ui/audio.js';
import { installIcons } from './ui/icons.js';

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

function draw() {
  const s = shown();
  const inLobby = !!app.mode && (s.phase === 'lobby' || app.busy);
  $('start').hidden = !!app.mode;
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
}
app.render = () => {
  try { draw(); } catch (e) { fault(e); }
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
installIcons();
document.body.dataset.me = app.me ? 'Y' : 'R'; // цвет игрока для подсветки
app.view = createBoardView($('board'), { flip: app.me === 1, onIdle: () => app.render() });
for (const el of document.querySelectorAll('.ver')) el.textContent = VER;
if (app.mode === 'host') {
  restore();
  app.S.names[0] = app.myName;
}
if (app.mode === 'guest') app.S.names = ['Хост', app.myName];
buildSocialBar();
bindInput($('board'));
bindCamera();
bindMenu(leave);
if (app.mode) bindLobby(leave);
else setupStart();

// ---------- связь ----------
if (app.mode) {
  app.net = createNet({
    code: app.code,
    me: app.me,
    ident: { sid: app.sid, inst: app.inst },
    onMessage: app.mode === 'host' ? onGuest : onHost,
    onChange: (link) => { // подключились к ещё одному серверу — сразу даём о себе знать
      if (!app.net) return;
      if (link) { if (app.mode === 'guest') sendHello(link); else announce(link); }
      app.render();
    },
  });
}

// ---------- сбои: игра не должна ломаться из-за одной ошибки ----------
let lastFault = 0;
function fault(e) {
  console.error(e);
  if (Date.now() - lastFault < 4000) return;
  lastFault = Date.now();
  try { toast('Небольшой сбой, продолжаем'); app.render(); } catch { /* интерфейс уже перерисуется по таймеру */ }
}
addEventListener('error', (e) => fault(e.error || e.message));
addEventListener('unhandledrejection', (e) => fault(e.reason));

// ---------- таймеры ----------
let lastStatus = '';
setInterval(() => {
  if (!app.mode) return;
  if (app.mode === 'host') supervise();
  else helloTick();
  renderClock();
  const count = app.S.phase === 'countdown' ? Math.ceil((COUNTDOWN - (now() - app.turnAt)) / 1000) : 0;
  const waiting = Math.min(30, Math.floor((now() - app.since) / 4000)); // чтобы подсказки о связи обновлялись
  const status = `${isOnline()}:${app.net?.count()}:${app.synced}:${count}:${isOnline() ? '' : waiting}:${!!app.pend && now() - app.pend.at > 1200}:${Math.floor(now() / 2000)}`;
  if (status !== lastStatus) { lastStatus = status; app.render(); }
}, 200);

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
  app.net?.wake();
  if (app.mode === 'guest') sendHello();
  app.render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') revive(); });
addEventListener('online', () => { app.net?.wake(true); revive(); }); // сменилась сеть
addEventListener('pageshow', (e) => { if (e.persisted) revive(); });
addEventListener('pagehide', () => {
  app.net?.send({ t: 'bye' });
  if (app.mode === 'host') persist();
});

keepAwake();
app.render();
if (app.mode === 'host') botStep();
