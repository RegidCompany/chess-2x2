// Стартовый экран и лобби: создание игры, приглашение друга, готовность, старт.
import { app, now, local, session, isOnline, isPlaying } from '../store.js';
import { savedGame, canStart, startGame, setOptions, setHostName } from '../net/host.js';
import { sendHello, setReady } from '../net/guest.js';
import { $ } from './dom.js';
import { pieceSVG } from './pieces.js';
import { connAdvice } from './hud.js';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TIMES = [[0, '∞'], [180, '3'], [300, '5'], [600, '10'], [900, '15'], [1800, '30']];
const MODES = [['classic', 'Классика'], ['war', 'Бой']];
const LEVELS = [[0, 'Лёгкие'], [1, 'Обычные'], [2, 'Сложные'], [3, 'Эксперты']];

const cleanCode = (v) => {
  const m = String(v).match(/join=([A-Za-z0-9]+)/); // можно вставить и всю ссылку
  return (m ? m[1] : String(v)).toUpperCase().replace(/[^A-Z0-9]/g, '');
};

/** Переключатель из нескольких вариантов. */
export function segmented(box, name, options, onPick) {
  box.innerHTML = options.map(([value, label]) =>
    `<label><input type="radio" name="${name}" value="${value}"><span>${label}</span></label>`).join('');
  box.onchange = (e) => onPick(e.target.value);
  return {
    set(value) { for (const input of box.querySelectorAll('input')) input.checked = input.value === String(value); },
    get: () => box.querySelector('input:checked')?.value,
  };
}

// ---------- стартовый экран ----------
function openHost(code) {
  session.set('c2x2.mode', 'host');
  session.set('c2x2.code', code);
  location.assign(location.pathname);
}

export function setupStart() {
  // маленький крест доски с четырьмя королями
  $('hero').innerHTML = ['Y', 'B', '', 'G', 'R'].map((c) =>
    `<i class="${c || 'mid'}">${c ? pieceSVG('K', c) : ''}</i>`).join('');
  const saved = savedGame();
  if (saved && isPlaying(saved.S)) {
    $('sResume').hidden = false;
    $('sHost').classList.remove('primary');
    $('sResume').onclick = () => openHost(saved.code);
  }
  $('sHost').onclick = () => openHost(Array.from({ length: 5 }, () => ABC[(Math.random() * ABC.length) | 0]).join(''));
  $('joinForm').onsubmit = (e) => {
    e.preventDefault();
    const code = cleanCode($('sCode').value);
    if (code.length < 4 || code.length > 8) { $('sCode').focus(); return; }
    location.assign(`${location.pathname}?join=${code}`);
  };
}

// ---------- общее ----------
export function setName(value) {
  const name = (value || '').trim().slice(0, 16) || (app.me ? 'Игрок 2' : 'Игрок 1');
  if (name === app.myName) return;
  app.myName = name;
  local.set('c2x2.name', name);
  if (app.mode === 'host') setHostName(name);
  else if (app.mode === 'guest') { sendHello(); app.render(); }
}

export function copyText(button, text) {
  const label = button.querySelector('.lbl') || button;
  const old = label.dataset.old || label.textContent;
  label.dataset.old = old;
  const ok = () => { label.textContent = 'Скопировано'; setTimeout(() => { label.textContent = old; }, 1500); };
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

// ---------- лобби ----------
let modes;
let times;
let levels;
const seats = [];

export function bindLobby(leave) {
  [['R', 0], ['Y', 1]].forEach(([color, who]) => {
    const li = document.createElement('li');
    li.className = 'seat';
    li.innerHTML = `<i class="${color}">${pieceSVG('K', color)}</i><div class="who">${who === app.me
      ? '<input id="lName" maxlength="16" autocomplete="off" aria-label="Ваше имя">'
      : '<b></b>'}<small></small></div><span class="state"></span>`;
    $('seats').appendChild(li);
    seats.push({ li, name: li.querySelector('b'), note: li.querySelector('small'), state: li.querySelector('.state') });
  });
  $('lName').onchange = () => setName($('lName').value);
  $('lName').onkeydown = (e) => { if (e.key === 'Enter') $('lName').blur(); };

  const change = () => setOptions({ limit: +times.get(), level: +levels.get(), bonusOn: $('bon').checked, mode: modes.get() });
  modes = segmented($('segMode'), 'mode', MODES, change);
  times = segmented($('segLim'), 'lim', TIMES, change);
  levels = segmented($('segLvl'), 'lvl', LEVELS, change);
  $('bon').onchange = change;

  $('lShare').onclick = () => invite($('lShare'));
  $('lCopy').onclick = () => copyText($('lCopy'), app.link);
  $('lGo').onclick = () => {
    setName($('lName').value);
    if (app.me === 0) startGame();
    else setReady(app.readyFor !== app.S.gid);
  };
  $('lLeave').onclick = leave;
}

function seat(i, { name, note, state, label }) {
  const view = seats[i];
  view.li.dataset.state = state;
  if (view.name) view.name.textContent = name;
  view.note.textContent = note;
  view.state.textContent = label;
}

/** Что написать на большой кнопке и под ней. */
function action(s, online) {
  if (!app.net) return { label: 'Нет связи', off: true, hint: app.warn };
  const slow = !online && now() - app.since > 8000;
  const trouble = `${connAdvice()} Подробности по значку связи вверху.`;
  if (!app.net.up()) return { label: 'Подключаемся', off: true, hint: slow ? trouble : 'Соединяемся с серверами.' };
  if (app.me === 0) {
    const hint = !online ? (app.joined || !slow ? 'Отправьте другу ссылку. Без второго игрока начать нельзя.' : trouble)
      : app.warn || (!s.ready ? 'Ждём, пока друг нажмёт «Я готов».' : 'Оба на месте.');
    return { label: 'Начать игру', off: !canStart(), hint };
  }
  if (app.busy) return { label: 'Место занято', off: true, hint: 'В этой игре уже есть второй игрок.' };
  if (!online) return { label: 'Я готов', off: true, hint: slow ? trouble : 'Ищем игру.' };
  const ready = app.readyFor === s.gid;
  return {
    label: ready ? 'Отменить готовность' : 'Я готов',
    off: !!app.warn,
    calm: ready,
    hint: app.warn || (!ready ? 'Нажмите, чтобы хост смог начать.' : s.ready ? 'Ждём, пока хост начнёт игру.' : 'Сообщаем хосту.'),
  };
}

export function renderLobby(s) {
  const online = isOnline() && !app.busy;
  const ready = app.me ? app.readyFor === s.gid : s.ready;
  $('lCode').textContent = app.code;
  $('lInvite').hidden = app.me !== 0;
  if (document.activeElement !== $('lName')) $('lName').value = app.myName;

  const hostThere = app.me === 0 || online;
  seat(0, {
    name: hostThere ? s.names[0] : 'Ищем хоста',
    note: app.me === 0 ? 'Это вы, хост' : 'Хост',
    state: hostThere ? 'ok' : 'empty',
    label: hostThere ? 'в игре' : '',
  });
  const friendThere = app.me === 1 || online;
  seat(1, {
    name: friendThere ? s.names[1] : 'Ждём друга',
    note: app.me === 1 ? 'Это вы' : friendThere ? 'Напарник' : app.joined ? 'Отключился' : 'Место свободно',
    state: !friendThere ? 'empty' : ready ? 'ok' : 'wait',
    label: !friendThere ? '' : ready ? 'готов' : 'не готов',
  });

  // настройки меняет хост, друг видит итог одной строкой
  $('settings').hidden = app.me !== 0;
  $('summary').hidden = app.me === 0 || !online;
  if (app.me === 0) {
    modes.set(s.mode || 'classic');
    $('modeInfo').hidden = s.mode !== 'war';
    times.set(s.limit);
    levels.set(s.level);
    $('bon').checked = s.bonusOn;
  } else {
    $('summary').textContent = `${s.mode === 'war' ? 'Бой, ' : ''}${s.limit ? `${s.limit / 60} минут` : 'Без лимита времени'}, боты ${LEVELS[s.level][1].toLowerCase()}, ${s.bonusOn ? 'с бонусами' : 'без бонусов'}`;
  }

  const a = action(s, online);
  const go = $('lGo');
  go.textContent = a.label;
  go.disabled = a.off;
  go.classList.toggle('primary', !a.calm);
  $('lHint').textContent = a.hint;
}
