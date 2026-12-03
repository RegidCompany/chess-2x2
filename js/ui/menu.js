// Меню, окно связи и кнопки окна итога.
import { app, local, isPlaying } from '../store.js';
import { finish, toLobby } from '../net/host.js';
import { guestResign, sendHello } from '../net/guest.js';
import { $ } from './dom.js';
import { renderNet, closeResult } from './hud.js';
import { cam } from './camera.js';
import { setName, copyText, invite, segmented } from './lobby.js';

const SPEED = [['slow', 'Плавная'], ['normal', 'Обычная'], ['fast', 'Быстрая']];

function reconnect() {
  app.since = Date.now();
  app.net?.wake(true);
  if (app.mode === 'guest') sendHello();
  app.render();
}

export function bindMenu(leave) {
  const menu = $('menu');
  const remember = () => {
    Object.assign(app.settings, { snd: $('snd').checked, hints: $('hints').checked, speed: speed.get() });
    local.set('c2x2.snd', app.settings.snd ? '1' : '0');
    local.set('c2x2.hints', app.settings.hints ? '1' : '0');
    local.set('c2x2.speed', app.settings.speed);
    app.sel = null;
    app.targets = [];
    app.render();
  };
  const speed = segmented($('segSpeed'), 'speed', SPEED, remember);
  $('snd').onchange = $('hints').onchange = remember;
  $('camFlip').onchange = () => { cam.flip = $('camFlip').checked; local.set('c2x2.camflip', cam.flip ? '1' : '0'); };
  $('nm').onchange = () => setName($('nm').value);

  // окна закрываются крестиком и нажатием мимо
  for (const dialog of [menu, $('net')]) {
    dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.closest('[data-close]')) dialog.close(); });
  }
  $('bMenu').onclick = () => {
    $('camFlip').checked = cam.flip;
    $('snd').checked = app.settings.snd;
    $('hints').checked = app.settings.hints;
    speed.set(app.settings.speed);
    $('nm').value = app.myName;
    $('bShare').hidden = app.me !== 0;
    $('bNew').hidden = app.me !== 0 || app.S.phase === 'lobby';
    $('bRes').hidden = !isPlaying();
    menu.showModal();
    menu.scrollTop = 0;
  };
  $('bConn').onclick = () => { renderNet(); $('net').showModal(); };
  $('bSync').onclick = reconnect;

  const newGame = () => {
    if (app.me !== 0) return;
    if (isPlaying() && !confirm('Прервать партию и вернуться в лобби?')) return;
    if (menu.open) menu.close();
    toLobby();
  };
  $('bNew').onclick = $('rGo').onclick = $('stNew').onclick = newGame;
  $('rX').onclick = closeResult;
  $('bRes').onclick = () => {
    if (!isPlaying() || !confirm('Сдаться?')) return;
    if (app.me === 0) finish(1, 'resign');
    else guestResign();
    menu.close();
  };
  $('bLeave').onclick = leave;
  $('bShare').onclick = () => copyText($('bShare'), app.link);
  $('vBtn').onclick = () => (app.me === 0 ? invite($('vBtn')) : reconnect());
}
