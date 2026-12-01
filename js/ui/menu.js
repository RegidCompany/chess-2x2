// Стартовое окно и меню.
import { app, local, session, isPlaying } from '../store.js';
import { setHostName, finish, newGame } from '../net/host.js';
import { sendHello } from '../net/guest.js';
import { $, renderPlayers, closeResult } from './hud.js';

let chosen = null; // настройки, выбранные хостом для следующей партии
const options = () => (chosen = { limit: +$('lim').value, level: +$('lvl').value, bonusOn: $('bon').checked });

function fillHostOptions() {
  const o = chosen || app.S;
  $('lim').value = o.limit;
  $('lvl').value = o.level;
  $('bon').checked = o.bonusOn;
}

export function showStart() {
  const d = $('start');
  d.addEventListener('cancel', (e) => e.preventDefault());
  $('sHost').onclick = () => { session.set('c2x2.mode', 'host'); location.href = location.pathname; };
  $('sJoin').onclick = () => {
    const v = $('sCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v.length < 4) { $('sCode').focus(); return; }
    location.href = `${location.pathname}?join=${v}`;
  };
  d.showModal();
}

function setName(value) {
  app.myName = (value || '').trim().slice(0, 16) || (app.me ? 'Игрок 2' : 'Игрок 1');
  local.set('c2x2.name', app.myName);
  if (app.mode === 'host') setHostName(app.myName);
  else if (app.mode === 'guest') { app.S.names[1] = app.myName; sendHello(); app.render(); }
}

function copyLink(button) {
  if (!app.mode) return;
  const old = button.textContent;
  const ok = () => { button.textContent = 'Скопировано'; setTimeout(() => { button.textContent = old; }, 1500); };
  const manual = () => prompt('Скопируйте ссылку:', app.link);
  if (navigator.clipboard) navigator.clipboard.writeText(app.link).then(ok, manual);
  else manual();
}

export function bindMenu() {
  fillHostOptions();
  $('bMenu').onclick = () => {
    const { snd, hints, speed } = app.settings;
    $('snd').checked = snd;
    $('hints').checked = hints;
    $('speed').value = speed;
    $('nm').value = app.myName;
    fillHostOptions();
    renderPlayers();
    $('menu').showModal();
  };
  $('bSave').onclick = () => {
    Object.assign(app.settings, { snd: $('snd').checked, hints: $('hints').checked, speed: $('speed').value });
    local.set('c2x2.snd', app.settings.snd ? '1' : '0');
    local.set('c2x2.hints', app.settings.hints ? '1' : '0');
    local.set('c2x2.speed', app.settings.speed);
    app.sel = null;
    app.targets = [];
    if (app.me === 0) options();
    setName($('nm').value);
    $('menu').close();
    app.render();
  };
  $('bNew').onclick = () => {
    if (isPlaying() && !confirm('Начать новую партию? Текущая будет сброшена.')) return;
    $('menu').close();
    newGame(options());
  };
  $('bClose').onclick = () => $('menu').close();
  $('bRes').onclick = () => {
    if (!isPlaying() || !confirm('Сдаться?')) return;
    if (app.me === 0) finish(1, 'resign');
    else app.net.send({ t: 'resign' });
    $('menu').close();
  };
  $('rGo').onclick = () => newGame(options());
  $('rX').onclick = closeResult;
  $('msg').addEventListener('click', (e) => { if (e.target.closest('[data-new]')) newGame(options()); });
  $('bShare').onclick = () => copyLink($('bShare'));
  $('bCopy').onclick = () => copyLink($('bCopy'));
  if (app.me === 1) for (const id of ['bShare', 'hostOnly', 'linkBox', 'bNew']) $(id).hidden = true;
  if (!app.mode) $('bNew').hidden = true;
}
