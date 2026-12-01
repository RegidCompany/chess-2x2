// Всё вокруг доски: карточки команд, очередь ходов, сообщения, меню, итог партии.
import { TURN, TEAM, OWNER, NAMES, VAL, EMOTES, BROKERS } from '../core/config.js';
import { attacks } from '../core/rules.js';
import { app, shown, isOnline, isPlaying, timeLeft } from '../store.js';
import { sendEmote } from '../net/social.js';
import { pieceSVG } from './pieces.js';
import { sfx, buzz } from './audio.js';
import { confetti, toast } from './effects.js';

export const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dotColor = (c) => `<span class="${c} sw"></span>`;
const cache = new WeakMap();

/** Меняет HTML только когда он действительно изменился (иначе сбиваются анимации и клики). */
function setHTML(el, html) {
  if (cache.get(el) === html) return false;
  cache.set(el, html);
  el.innerHTML = html;
  return true;
}

const REASONS = {
  king: (w) => (w === 0 ? 'Король ботов съеден' : 'Съеден король вашей команды'),
  time: () => 'Вышло время вашей команды',
  resign: () => 'Вы сдались',
};
const reason = (s) => REASONS[s.reason]?.(s.winner) || '';
const points = (list) => list.reduce((a, t) => a + (t === 'K' ? 0 : VAL[t]), 0);

/** Фигуры команды людей, которые боты могут забрать прямо сейчас. */
export function dangerSet(s) {
  const out = new Set();
  let king = false;
  if (!app.settings.hints || !isPlaying(s)) return { out, king };
  const hit = attacks(s.b, 1);
  s.b.forEach((row, r) => row.forEach((p, c) => {
    if (!p || TEAM[p.c] !== 0 || !hit.has(r * s.b.length + c)) return;
    out.add(`${r},${c}`);
    if (p.t === 'K') king = true;
  }));
  return { out, king };
}

function trophies(types, colors, lead) {
  const sorted = [...types].sort((a, b) => VAL[b] - VAL[a]);
  const icons = sorted.map((t, i) => `<i class="${colors[i % 2]}">${pieceSVG(t, colors[i % 2])}</i>`).join('');
  return `<div class="taken">${icons}${lead > 0 ? `<b>+${lead}</b>` : ''}</div>`;
}

function cards(s) {
  const diff = points(s.lost[1]) - points(s.lost[0]);
  const botsTurn = isPlaying(s) && OWNER[TURN[s.turn]] === -1;
  const level = ['лёгкие', 'нормальные', 'сложные'][s.level] || 'нормальные';
  const top = $('ct'), bottom = $('cb');
  top.classList.toggle('act', botsTurn);
  setHTML(top, `<span class="dot on"></span><div class="nm">Боты<div class="sub">${dotColor('B')}${dotColor('G')}Синие + Зелёные, ${level}${botsTurn ? '<i class="dots"><b></b><b></b><b></b></i>' : ''}</div>${trophies(s.lost[0], ['R', 'Y'], -diff)}</div><div class="clk">Бот</div>`);

  const me = app.me, myColor = me ? 'Y' : 'R', friend = me ? 'R' : 'Y';
  const on = isOnline();
  const status = on ? 'в сети' : app.joined ? 'отключился' : me === 0 ? 'ещё не зашёл' : 'не в сети';
  bottom.classList.toggle('act', isPlaying(s) && OWNER[TURN[s.turn]] === me);
  setHTML(bottom, `<span class="dot${app.net?.up() ? ' on' : ''}"></span><div class="nm">${esc(s.names[me])} (вы)<div class="sub">${dotColor(myColor)}${NAMES[myColor]}. Напарник: ${esc(s.names[1 - me])}, ${dotColor(friend)}${NAMES[friend]}, ${status}</div>${trophies(s.lost[1], ['B', 'G'], diff)}</div><div class="clk" id="clock"></div>`);
}

function turnStrip(s) {
  setHTML($('turns'), TURN.map((c, i) => {
    const owner = OWNER[c];
    const label = owner === -1 ? 'Бот' : owner === app.me ? 'Вы' : esc(s.names[owner]);
    const active = isPlaying(s) && s.turn === i;
    return `<div class="chip ${c}${active ? ' act' : ''}">${s.frozen[c] ? '❄️ ' : '<span class="sw"></span>'}<span>${label}</span></div>`;
  }).join(''));
}

function message(s, kingInDanger) {
  const online = isOnline();
  let html;
  if (s.phase === 'lobby') {
    if (app.me === 0 && app.mode === 'host') {
      html = (online ? 'Друг подключился. Вы красные, он жёлтые, против двух ботов'
        : `Ждём друга. Код игры: <b class="cd">${esc(app.code)}</b><br><small>или ссылка: ${esc(app.link)}</small>`) +
        `<br><button data-new${online ? '' : ' disabled'}>Начать игру</button>`;
    } else if (!app.net?.up()) html = 'Нет связи с серверами. Проверьте интернет или VPN…';
    else if (!online) html = `Ищем игру с кодом <b class="cd">${esc(app.code)}</b>. Хост должен держать страницу открытой`;
    else html = 'Ждём, пока хост начнёт игру…';
  } else if (s.winner !== null) {
    html = `${s.winner === 0 ? '<b>Победа!</b>' : '<b>Победили боты</b>'}: ${reason(s)}${app.me === 0 ? '<br><button data-new>Новая партия</button>' : ''}`;
  } else {
    const color = TURN[s.turn], owner = OWNER[color];
    html = `Ход: <b class="${color}">${NAMES[color]}</b>, ` +
      (owner === app.me ? '<b>ваш ход</b>' : owner === -1 ? 'думает бот' : `ходит ${esc(s.names[owner])}`);
    if (kingInDanger) html += '<br><b class="alarm">⚠️ Король вашей команды под ударом!</b>';
  }
  if (app.warn) html += `<br><small class="warn">${esc(app.warn)}</small>`;
  html += `<br><small>Связь с серверами: ${app.net ? app.net.count() : 0} из ${BROKERS.length}</small>`;
  setHTML($('msg'), html);
}

export function renderPlayers() {
  const s = app.S;
  setHTML($('plist'), ['R', 'Y', 'B', 'G'].map((color) => {
    const o = OWNER[color], me = o === app.me, on = o === -1 || me || isOnline();
    const status = o === -1 ? 'Бот' : me ? 'Это вы' : on ? 'В сети' : app.joined ? 'Отключился' : app.me === 0 ? 'Ещё не зашёл' : 'Не в сети';
    return `<div class="pl"><span class="dot${on ? ' on' : ''}"></span><div class="nm">${o === -1 ? 'Бот' : esc(s.names[o])}<div class="sub">${dotColor(color)}${NAMES[color]}</div></div><span class="bd${on ? ' ok' : ''}">${status}</span></div>`;
  }).join(''));
  $('lnk').value = app.link;
}

let wasMyTurn = null;
let finished = null;   // партия, итог которой уже озвучен
let closed = null;     // партия, окно итога которой закрыли

export function closeResult() {
  closed = app.S.gid;
  $('res').hidden = true;
}

export function renderHud(kingInDanger) {
  const s = shown();
  cards(s);
  turnStrip(s);
  message(s, kingInDanger);
  $('mdot').className = `dot${isOnline() ? ' on' : ''}`;
  $('social').hidden = s.phase !== 'play';
  if ($('menu').open) renderPlayers();

  // «ваш ход» объявляем, когда доиграла анимация
  const idle = app.view.idle();
  const myTurn = isPlaying(s) && OWNER[TURN[s.turn]] === app.me;
  if (idle) {
    if (myTurn && wasMyTurn === false) { sfx.turn(); buzz(40); toast('Ваш ход!'); }
    wasMyTurn = myTurn;
  }

  const over = s.winner !== null && !app.pend;
  const show = over && idle && closed !== s.gid;
  $('res').hidden = !show;
  if (show) {
    $('rT').textContent = s.winner === 0 ? '🏆 Победа!' : 'Поражение';
    $('rS').textContent = reason(s);
    $('rStat').textContent = `Ходов: ${s.n}. Очки за фигуры: вы ${points(s.lost[1])}, боты ${points(s.lost[0])}`;
    $('rGo').hidden = app.me !== 0;
    if (finished !== s.gid) {
      finished = s.gid;
      if (s.winner === 0) { sfx.win(); confetti(); } else sfx.lose();
    }
  }
  renderClock();
}

export function renderClock() {
  const el = $('clock');
  if (!el) return;
  const s = app.S;
  if (!s.limit) { el.textContent = '∞'; return; }
  const v = timeLeft(), sec = Math.ceil(v / 1000);
  el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  el.classList.toggle('low', v < 30000);
}

export function setPingMode(on) {
  app.pingMode = on;
  $('bPing').classList.toggle('on', on);
  $('board').classList.toggle('pinging', on);
}

export function buildSocialBar() {
  const box = $('emotes');
  EMOTES.forEach((emoji, i) => {
    const b = document.createElement('button');
    b.className = 'g';
    b.textContent = emoji;
    b.onclick = () => sendEmote(i);
    box.appendChild(b);
  });
  $('bPing').onclick = () => {
    setPingMode(!app.pingMode);
    if (app.pingMode) toast('Нажмите на клетку, чтобы показать её напарнику');
  };
}
