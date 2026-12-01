// Всё вокруг доски: карточки команд, очередь ходов, сообщения, меню, итог партии.
import { TURN, TEAM, OWNER, NAMES, VAL, EMOTES, BROKERS, COUNTDOWN } from '../core/config.js';
import { attacks } from '../core/rules.js';
import { app, now, shown, isOnline, isPlaying, isRunning, timeLeft } from '../store.js';
import { $, esc, setHTML } from './dom.js';
import { sendEmote } from '../net/social.js';
import { pieceSVG } from './pieces.js';
import { sfx, buzz } from './audio.js';
import { confetti, toast } from './effects.js';

const dotColor = (c) => `<span class="${c} sw"></span>`;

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
  const botsTurn = isRunning(s) && OWNER[TURN[s.turn]] === -1;
  const level = ['лёгкие', 'нормальные', 'сложные'][s.level] || 'нормальные';
  const top = $('ct'), bottom = $('cb');
  top.classList.toggle('act', botsTurn);
  setHTML(top, `<span class="dot on"></span><div class="nm">Боты<div class="sub">${dotColor('B')}${dotColor('G')}Синие + Зелёные, ${level}${botsTurn ? '<i class="dots"><b></b><b></b><b></b></i>' : ''}</div>${trophies(s.lost[0], ['R', 'Y'], -diff)}</div><div class="clk">Бот</div>`);

  const me = app.me, myColor = me ? 'Y' : 'R', friend = me ? 'R' : 'Y';
  const on = isOnline();
  const status = on ? 'в сети' : 'не в сети';
  bottom.classList.toggle('act', isRunning(s) && OWNER[TURN[s.turn]] === me);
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
  let html = '';
  if (s.phase === 'countdown') html = 'Приготовьтесь!';
  else if (s.winner !== null) {
    html = `${s.winner === 0 ? '<b>Победа!</b>' : '<b>Победили боты</b>'}: ${reason(s)}` +
      (app.me === 0 ? '<br><button data-new>Новая партия</button>' : '<br>Новую партию открывает хост');
  } else if (s.paused || !isOnline()) html = '<b>⏸ Пауза</b>';
  else if (isPlaying(s)) {
    const color = TURN[s.turn], owner = OWNER[color];
    html = `Ход: <b class="${color}">${NAMES[color]}</b>, ` +
      (owner === app.me ? '<b>ваш ход</b>' : owner === -1 ? 'думает бот' : `ходит ${esc(s.names[owner])}`);
    if (kingInDanger) html += '<br><b class="alarm">⚠️ Король вашей команды под ударом!</b>';
  }
  if (app.warn) html += `<br><small class="warn">${esc(app.warn)}</small>`;
  const sync = !isOnline() ? '🔴 Нет напарника' : app.synced && !app.pend ? `🟢 Синхронизировано · ${app.rtt} мс` : '🟡 Синхронизация…';
  html += `<br><small>${sync} · серверы ${app.net ? app.net.count() : 0}/${BROKERS.length}</small>`;
  setHTML($('msg'), html);
}

let lastCount = 0;

/** Затемнение поверх доски: стартовый отсчёт и пауза. */
function veil(s) {
  const counting = s.phase === 'countdown';
  const stopped = isPlaying(s) && (s.paused || !isOnline());
  $('veil').hidden = !counting && !stopped;
  const num = counting ? Math.max(1, Math.ceil((COUNTDOWN - (now() - app.turnAt)) / 1000)) : 0;
  if (num && num !== lastCount) sfx.ping();
  lastCount = num;
  if ($('veil').hidden) return;
  $('veil').classList.toggle('count', counting);
  setHTML($('veilBig'), counting ? `<b key="${num}">${Math.min(num, 3)}</b>` : '⏸');
  $('vBtn').hidden = counting;
  $('vBtn').textContent = app.me === 0 ? '📨 Отправить ссылку' : '🔄 Переподключиться';
  $('veilText').textContent = counting ? 'Приготовьтесь!'
    : !app.net?.up() ? 'Нет интернета или серверов связи. Переподключаемся…'
      : app.busy ? 'Ваше место занял другой игрок.'
        : !isOnline() ? (app.me === 0 ? 'Напарник отключился. Партия на паузе, время не идёт.' : 'Нет связи с хостом. Партия на паузе.')
          : 'Возобновляем партию…';
}

export function renderPlayers() {
  const s = app.S;
  setHTML($('plist'), ['R', 'Y', 'B', 'G'].map((color) => {
    const o = OWNER[color], me = o === app.me, on = o === -1 || me || isOnline();
    const status = o === -1 ? 'Бот' : me ? 'Это вы' : on ? 'В сети' : 'Не в сети';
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
  veil(s);
  $('mdot').className = `dot${isOnline() ? ' on' : ''}`;
  $('social').hidden = !isRunning(s) || !isOnline();
  if ($('menu').open) renderPlayers();

  // «ваш ход» объявляем, когда доиграла анимация
  const idle = app.view.idle();
  const myTurn = isRunning(s) && isOnline() && OWNER[TURN[s.turn]] === app.me;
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
    $('rStat').textContent = `Ходов: ${s.n}. Очки за фигуры: вы ${points(s.lost[1])}, боты ${points(s.lost[0])}${app.me ? '. Новую партию открывает хост' : ''}`;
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
