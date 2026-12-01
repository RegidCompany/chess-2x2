// Меню во время игры и окно итога.
import { app, local, isPlaying } from '../store.js';
import { finish, toLobby } from '../net/host.js';
import { guestResign, sendHello } from '../net/guest.js';
import { $ } from './dom.js';
import { renderPlayers, closeResult } from './hud.js';
import { setName, copyText, invite } from './lobby.js';

function reconnect() {
  app.net?.revive();
  if (app.mode === 'guest') sendHello();
  app.render();
}

export function bindMenu(leave) {
  const menu = $('menu');
  $('bMenu').onclick = () => {
    const { snd, hints, speed } = app.settings;
    $('snd').checked = snd;
    $('hints').checked = hints;
    $('speed').value = speed;
    $('nm').value = app.myName;
    $('bNew').hidden = app.me !== 0 || app.S.phase === 'lobby';
    $('bRes').hidden = !isPlaying();
    renderPlayers();
    menu.showModal();
  };
  $('bSave').onclick = () => {
    Object.assign(app.settings, { snd: $('snd').checked, hints: $('hints').checked, speed: $('speed').value });
    local.set('c2x2.snd', app.settings.snd ? '1' : '0');
    local.set('c2x2.hints', app.settings.hints ? '1' : '0');
    local.set('c2x2.speed', app.settings.speed);
    app.sel = null;
    app.targets = [];
    setName($('nm').value);
    menu.close();
    app.render();
  };
  const newGame = () => {
    if (app.me !== 0) return;
    if (isPlaying() && !confirm('Прервать партию и вернуться в лобби?')) return;
    menu.close();
    toLobby();
  };
  $('bNew').onclick = newGame;
  $('rGo').onclick = newGame;
  $('msg').addEventListener('click', (e) => { if (e.target.closest('[data-new]')) newGame(); });
  $('rX').onclick = closeResult;
  $('bRes').onclick = () => {
    if (!isPlaying() || !confirm('Сдаться?')) return;
    if (app.me === 0) finish(1, 'resign');
    else guestResign();
    menu.close();
  };
  $('bSync').onclick = () => { reconnect(); menu.close(); };
  $('bLeave').onclick = leave;
  $('bClose').onclick = () => menu.close();
  $('bShare').onclick = () => invite($('bShare'));
  $('bCopy').onclick = () => copyText($('bCopy'), app.link);
  $('vBtn').onclick = () => (app.me === 0 ? invite($('vBtn')) : reconnect());
  if (app.me === 1) for (const id of ['bShare', 'linkBox']) $(id).hidden = true;
}
