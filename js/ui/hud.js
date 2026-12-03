// Игровой экран: очередь ходов, строка состояния, связь, пауза, итог партии.
import { TURN, TEAM, OWNER, VAL, EMOTES, COUNTDOWN, VER } from '../core/config.js';
import { attacks } from '../core/rules.js';
import { app, now, shown, isOnline, isPlaying, isRunning, timeLeft, isMyTurn } from '../store.js';
import { $, esc, setHTML } from './dom.js';
import { sendEmote } from '../net/social.js';
import { pieceSVG } from './pieces.js';
import { icon } from './icons.js';
import { sfx, buzz } from './audio.js';
import { confetti, toast } from './effects.js';

const REASONS = {
  king: (w) => (w === 0 ? 'Король ботов взят' : 'Взят король вашей команды'),
  time: () => 'Вышло время вашей команды',
  resign: () => 'Ваша команда сдалась',
};
const reason = (s) => REASONS[s.reason]?.(s.winner) || '';
const points = (list) => list.reduce((a, t) => a + (t === 'K' ? 0 : VAL[t]), 0);
const dots = '<span class="dots"><i></i><i></i><i></i></span>';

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

// ---------- связь ----------
let syncedAt = 0;

/** [тон, короткая подпись] для значка вверху. */
function connState() {
  if (!app.net) return ['bad', 'Нет связи'];
  if (!app.net.up()) return ['wait', 'Подключение'];
  if (app.busy) return ['bad', 'Место занято'];
  if (!isOnline()) return ['wait', app.me ? 'Ищем хоста' : 'Ждём друга'];
  if (app.synced && !app.pend) syncedAt = now();
  if (now() - syncedAt > 1500) return ['wait', 'Сверяем'];
  return ['good', app.rtt ? `${app.rtt} мс` : 'На связи'];
}

/** Что сейчас со связью и что сделать. */
export function connAdvice() {
  if (!app.net) return app.warn || 'Связь не запущена.';
  const count = app.net.count(), total = app.net.total;
  if (!count) {
    return now() - app.since < 8000 ? 'Соединяемся с серверами…'
      : 'Ни один сервер не отвечает. Смените сеть (Wi-Fi или мобильный интернет) и нажмите «Переподключиться».';
  }
  if (isOnline()) return `Напарник на связи. Работают серверы: ${count} из ${total}.`;
  return `Работают серверы: ${count} из ${total}, но напарника не слышно. ` + (app.me
    ? 'Хост должен держать игру открытой на экране телефона. Проверьте код игры.'
    : 'Проверьте, что друг открыл вашу ссылку и держит игру на экране.');
}

export function renderNet() {
  const rows = (app.net?.status() || []).map((l) => {
    const text = l.state === 'up' ? (l.rtt === null ? 'подключён' : `${l.rtt} мс`)
      : l.state === 'connecting' ? 'подключается' : 'не отвечает';
    return `<li class="${l.state}"><i></i><span>${esc(l.name)}</span>${l.partner ? '<em>напарник здесь</em>' : ''}<b>${text}</b></li>`;
  }).join('');
  setHTML($('netList'), rows);
  $('netSummary').textContent = connAdvice();
  $('netVer').textContent = `Код игры ${app.code || 'нет'}, версия ${VER}`;
}

// ---------- игровой экран ----------
function turns(s) {
  setHTML($('turns'), TURN.map((c, i) => {
    const owner = OWNER[c];
    const label = owner === -1 ? 'Бот' : owner === app.me ? 'Вы' : esc(s.names[owner]);
    const active = isPlaying(s) && s.turn === i;
    return `<li class="${c}${active ? ' act' : ''}"${active ? ' aria-current="step"' : ''}>${s.frozen[c] ? icon('freeze') : '<i></i>'}<span>${label}</span></li>`;
  }).join(''));
}

/** Что взяла ваша команда и на сколько очков она впереди. */
function taken(s) {
  if (!s.lost[1].length) return 'Возьмите любого короля ботов';
  const list = [...s.lost[1]].sort((a, b) => VAL[b] - VAL[a]).slice(0, 9);
  const lead = points(s.lost[1]) - points(s.lost[0]);
  return `<span class="taken">${list.map((t, i) => pieceSVG(t, i % 2 ? 'G' : 'B')).join('')}</span>` +
    `<span class="lead ${lead < 0 ? 'behind' : ''}">${lead > 0 ? '+' : ''}${lead}</span>`;
}

function status(s, kingInDanger) {
  let title = '', sub = '', tone = '';
  if (s.phase === 'countdown') [title, sub] = ['Приготовьтесь', 'Партия сейчас начнётся'];
  else if (s.winner !== null) [title, sub] = [s.winner === 0 ? 'Победа' : 'Победили боты', reason(s)];
  else if (s.paused || !isOnline()) [title, sub] = ['Пауза', app.me ? 'Ждём хоста' : 'Ждём напарника'];
  else {
    const owner = OWNER[TURN[s.turn]];
    if (owner === app.me) [title, tone] = ['Ваш ход', 'mine'];
    else title = owner === -1 ? `Думает бот${dots}` : `Ходит ${esc(s.names[owner])}`;
    sub = taken(s);
    if (kingInDanger) [sub, tone] = ['Ваш король под ударом', `${tone} alarm`];
    if (app.pend && now() - app.pend.at > 1200) title = `Отправляем ход${dots}`;
  }
  if (app.warn) [sub, tone] = [esc(app.warn), 'alarm'];
  $('status').className = tone;
  setHTML($('stTitle'), title);
  setHTML($('stSub'), sub);
  const again = s.winner !== null && app.me === 0;
  $('stNew').hidden = !again;
  $('clock').hidden = again;
}

export function renderClock() {
  const s = app.S, el = $('clock');
  if (!s.limit) { el.textContent = '∞'; el.classList.remove('low'); return; }
  const v = timeLeft(), sec = Math.ceil(v / 1000);
  el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  el.classList.toggle('low', v < 30000);
}

let lastCount = 0;

/** Затемнение поверх доски: стартовый отсчёт и пауза. */
function veil(s) {
  const counting = s.phase === 'countdown';
  const stopped = isPlaying(s) && (s.paused || !isOnline());
  $('veil').hidden = !counting && !stopped;
  const num = counting ? Math.min(3, Math.max(1, Math.ceil((COUNTDOWN - (now() - app.turnAt)) / 1000))) : 0;
  if (num && num !== lastCount) sfx.ping();
  lastCount = num;
  if ($('veil').hidden) return;
  $('veil').classList.toggle('count', counting);
  setHTML($('veilBig'), counting ? `<b data-n="${num}">${num}</b>` : icon('pause'));
  $('vBtn').hidden = counting;
  $('vBtn').textContent = app.me === 0 ? 'Отправить ссылку' : 'Переподключиться';
  $('veilText').textContent = counting ? ''
    : !app.net?.up() ? 'Нет связи с серверами. Переподключаемся.'
      : app.busy ? 'Ваше место занял другой игрок.'
        : !isOnline() ? (app.me === 0 ? 'Напарник отключился. Время не идёт.' : 'Нет связи с хостом. Время не идёт.')
          : 'Продолжаем партию.';
}

let wasMyTurn = null;
let finished = null;   // партия, итог которой уже озвучен
let closed = null;     // партия, окно итога которой закрыли

export function closeResult() {
  closed = app.S.gid;
  $('res').hidden = true;
}

function result(s, idle) {
  const show = s.winner !== null && !app.pend && idle && closed !== s.gid && s.phase === 'play';
  $('res').hidden = !show;
  if (!show) return;
  const won = s.winner === 0;
  setHTML($('rIcon'), pieceSVG('K', won ? (app.me ? 'Y' : 'R') : 'B'));
  $('rT').textContent = won ? 'Победа' : 'Поражение';
  $('rS').textContent = reason(s);
  $('rStat').textContent = `Ходов: ${s.n}. Очки за фигуры: вы ${points(s.lost[1])}, боты ${points(s.lost[0])}.` +
    (app.me ? ' Новую партию открывает хост.' : '');
  $('rGo').hidden = app.me !== 0;
  if (finished !== s.gid) {
    finished = s.gid;
    if (won) { sfx.win(); confetti(); } else sfx.lose();
  }
}

export function renderHud(kingInDanger) {
  const s = shown();
  turns(s);
  status(s, kingInDanger);
  veil(s);
  const [tone, label] = connState();
  $('bConn').dataset.tone = tone;
  $('connText').textContent = label;
  if ($('net').open) renderNet();

  const live = isRunning(s) && isOnline();
  $('bPing').disabled = $('bEmo').disabled = !live;
  if (!live) { showEmotes(false); setPingMode(false); }
  const war = s.mode === 'war';
  const color = 'RBYG'[s.turn], cool = s.bk?.[color] ?? 0;
  const mineTurn = live && isMyTurn() && !app.pend;
  $('bBomb').hidden = !war;
  $('bBomb').disabled = !war || !mineTurn || cool > 0;
  $('bBomb').dataset.cool = war && cool > 0 && mineTurn ? cool : '';
  if (!war || $('bBomb').disabled) setBombMode(false);

  // «ваш ход» объявляем, когда доиграла анимация
  const idle = app.view.idle();
  const myTurn = live && OWNER[TURN[s.turn]] === app.me;
  if (idle) {
    if (myTurn && wasMyTurn === false) { sfx.turn(); buzz(40); toast('Ваш ход'); }
    wasMyTurn = myTurn;
  }
  result(s, idle);
  renderClock();
}

// ---------- метки и реакции ----------
export function setBombMode(on) {
  app.bombMode = on;
  $('bBomb').classList.toggle('on', on);
  $('board').classList.toggle('bombing', on);
}

export function setPingMode(on) {
  if (on) setBombMode(false);
  app.pingMode = on;
  $('bPing').classList.toggle('on', on);
  $('board').classList.toggle('pinging', on);
}

function showEmotes(on) {
  $('emotes').hidden = !on;
  $('bEmo').setAttribute('aria-expanded', String(on));
}

export function buildSocialBar() {
  EMOTES.forEach((emoji) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = emoji;
    b.onclick = () => { sendEmote(EMOTES.indexOf(emoji)); showEmotes(false); };
    $('emotes').appendChild(b);
  });
  $('bEmo').onclick = () => showEmotes($('emotes').hidden);
  addEventListener('pointerdown', (e) => { if (!e.target.closest('#social')) showEmotes(false); });
  $('bBomb').onclick = () => {
    if ($('bBomb').disabled) return;
    setBombMode(!app.bombMode);
    if (app.bombMode) { setPingMode(false); app.sel = null; app.targets = []; app.render(); toast('Нажмите на клетку, куда бросить бомбу'); }
  };
  $('bPing').onclick = () => {
    setPingMode(!app.pingMode);
    if (app.pingMode) toast('Нажмите на клетку, чтобы показать её напарнику');
  };
}
