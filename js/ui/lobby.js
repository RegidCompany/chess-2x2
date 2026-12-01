// Стартовый экран и лобби: создание игры, приглашение друга, готовность, старт.
import { VER, BROKERS } from '../core/config.js';
import { app, local, session, isOnline, isPlaying } from '../store.js';
import { savedGame, canStart, startGame, setOptions, setHostName } from '../net/host.js';
import { sendHello, setReady } from '../net/guest.js';
import { $, setHTML, esc } from './dom.js';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const cleanCode = (v) => {
  const m = String(v).match(/join=([A-Za-z0-9]+)/); // можно вставить и всю ссылку
  return (m ? m[1] : String(v)).toUpperCase().replace(/[^A-Z0-9]/g, '');
};

function openHost(code) {
  session.set('c2x2.mode', 'host');
  session.set('c2x2.code', code);
  location.assign(location.pathname);
}

export function showStart() {
  const d = $('start');
  d.addEventListener('cancel', (e) => e.preventDefault());
  const saved = savedGame();
  if (saved && isPlaying(saved.S)) {
    $('sResume').hidden = false;
    $('sResume').onclick = () => openHost(saved.code);
  }
  $('sHost').onclick = () => openHost(Array.from({ length: 5 }, () => ABC[(Math.random() * ABC.length) | 0]).join(''));
  const join = () => {
    const code = cleanCode($('sCode').value);
    if (code.length < 4 || code.length > 8) { $('sCode').focus(); return; }
    location.assign(`${location.pathname}?join=${code}`);
  };
  $('sJoin').onclick = join;
  $('sCode').onkeydown = (e) => { if (e.key === 'Enter') join(); };
  d.showModal();
}

export function setName(value) {
  const name = (value || '').trim().slice(0, 16) || (app.me ? 'Игрок 2' : 'Игрок 1');
  if (name === app.myName) return;
  app.myName = name;
  local.set('c2x2.name', name);
  if (app.mode === 'host') setHostName(name);
  else if (app.mode === 'guest') { sendHello(); app.render(); }
}

export function copyText(button, text) {
  const old = button.textContent;
  const ok = () => { button.textContent = '✓ Скопировано'; setTimeout(() => { button.textContent = old; }, 1500); };
  const manual = () => prompt('Скопируйте:', text);
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(ok, manual);
  else manual();
}

/** Телефон открывает меню «Поделиться», компьютер копирует ссылку. */
export function invite(button) {
  if (navigator.share) {
    navigator.share({ title: 'Шахматы 2×2', text: `Заходи играть! Код: ${app.code}`, url: app.link }).catch(() => {});
  } else copyText(button, app.link);
}

export function bindLobby(leave) {
  $('lShare').onclick = () => invite($('lShare'));
  $('lCopy').onclick = () => copyText($('lCopy'), app.link);
  $('lName').onchange = () => setName($('lName').value);
  $('lName').onkeydown = (e) => { if (e.key === 'Enter') $('lName').blur(); };
  for (const id of ['lim', 'lvl', 'bon']) {
    $(id).onchange = () => setOptions({ limit: +$('lim').value, level: +$('lvl').value, bonusOn: $('bon').checked });
  }
  $('lGo').onclick = () => {
    setName($('lName').value);
    if (app.me === 0) startGame();
    else setReady(app.readyFor !== app.S.gid);
  };
  $('lLeave').onclick = leave;
}

const slot = (color, name, note, state, label) =>
  `<div class="slot ${state}"><i class="${color} sw"></i><div class="nm">${name}<div class="sub">${note}</div></div><span class="bd">${label}</span></div>`;

function friendSlot(s, online) {
  if (app.me === 1) {
    const ready = app.readyFor === s.gid;
    return slot('Y', `${esc(app.myName)} (вы)`, 'Жёлтые', ready ? 'ok' : 'wait', ready ? '✓ Готов' : 'Не готов');
  }
  if (!online) return slot('Y', 'Ожидаем друга<i class="dots"><b></b><b></b><b></b></i>', 'Жёлтые', 'empty', app.joined ? 'Отключился' : 'Пусто');
  return slot('Y', esc(s.names[1]), 'Жёлтые', s.ready ? 'ok' : 'wait', s.ready ? '✓ Готов' : 'Не готов');
}

function hostSlot(s, online) {
  if (app.me === 0) return slot('R', `${esc(app.myName)} (вы)`, 'Красные, хост', 'ok', '👑 Хост');
  return slot('R', online ? esc(s.names[0]) : 'Ищем хоста<i class="dots"><b></b><b></b><b></b></i>', 'Красные, хост', online ? 'ok' : 'empty', online ? 'В сети' : 'Не в сети');
}

/** Что написать на большой кнопке и под ней. */
function action(s, online) {
  if (!app.net) return { label: 'Нет связи', off: true, hint: app.warn };
  if (!app.net.up()) return { label: 'Подключаемся…', off: true, hint: 'Соединяемся с серверами. Проверьте интернет или VPN.' };
  if (app.me === 0) {
    const hint = !online ? 'Отправьте другу ссылку. Без второго игрока начать нельзя.'
      : app.warn ? app.warn
        : !s.ready ? 'Друг в лобби. Ждём, пока он нажмёт «Я готов».'
          : 'Оба на месте. Можно начинать!';
    return { label: '▶ Начать игру', off: !canStart(), hint, glow: canStart() };
  }
  if (app.busy) return { label: 'Место занято', off: true, hint: 'В этой игре уже есть второй игрок.' };
  if (!online) return { label: 'Я готов', off: true, hint: 'Ищем игру. Хост должен держать страницу открытой.' };
  const ready = app.readyFor === s.gid;
  return {
    label: ready ? 'Отменить готовность' : '✋ Я готов',
    off: !!app.warn,
    alt: ready,
    glow: !ready && !app.warn,
    hint: app.warn || (!ready ? 'Нажмите, чтобы хост смог начать.' : s.ready ? 'Ждём, пока хост нажмёт «Начать».' : 'Сообщаем хосту…'),
  };
}

export function renderLobby(s) {
  const online = isOnline() && !app.busy;
  $('lCode').textContent = app.code;
  $('lInvite').hidden = app.me !== 0;
  setHTML($('lSlots'),
    hostSlot(s, online) + friendSlot(s, online) +
    `<div class="slot ok bots"><i class="B sw"></i><i class="G sw"></i><div class="nm">Два бота<div class="sub">Синие и зелёные, команда соперников</div></div><span class="bd">Готовы</span></div>`);
  if (document.activeElement !== $('lName')) $('lName').value = app.myName;
  // настройки меняет только хост, друг видит их вживую
  for (const [id, value] of [['lim', s.limit], ['lvl', s.level]]) {
    $(id).disabled = app.me !== 0;
    if (document.activeElement !== $(id)) $(id).value = value;
  }
  $('bon').disabled = app.me !== 0;
  $('bon').checked = s.bonusOn;
  const a = action(s, online);
  const go = $('lGo');
  go.textContent = a.label;
  go.disabled = a.off;
  go.classList.toggle('g', !!a.alt);
  go.classList.toggle('glow', !!a.glow);
  $('lHint').textContent = a.hint;
  $('lNet').textContent = `${app.synced && online ? `Синхронизировано · ${app.rtt} мс · ` : ''}серверы ${app.net ? app.net.count() : 0}/${BROKERS.length} · ${VER}`;
}
