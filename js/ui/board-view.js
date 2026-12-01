// Доска. Фигуры — постоянные элементы, которые ездят по ней.
// Все ходы встают в очередь и проигрываются по порядку, ничего не перерисовывается заново.
import { N, TEAM, VAL, COLORS, NAMES, BONUS, SPEEDS, PIECE_NAMES } from '../core/config.js';
import { inside } from '../core/rules.js';
import { app } from '../store.js';
import { pieceSVG } from './pieces.js';
import { sfx, buzz } from './audio.js';
import { burst, ring, floatText, shake, toast, calm } from './effects.js';

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const done = (anim, ms) => Promise.race([anim.finished.catch(() => {}), sleep(ms + 120)]);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createBoardView(root, { flip, onIdle }) {
  root.innerHTML = '<div class="frame"><i></i><i></i></div><div class="cells"></div><svg class="arrows" viewBox="0 0 14 14"></svg>' +
    '<div class="bonuses"></div><div class="pieces"></div><div class="marks"></div><div class="fx"></div>';
  const [, cellsEl, arrows, bonusEl, piecesEl, marksEl, fx] = root.children;

  const view = (r, c) => (flip ? [N - 1 - r, N - 1 - c] : [r, c]);
  const cells = new Map();   // "r,c" -> div
  const pieces = new Map();  // id -> { el, body, shadow, r, c, t, color }
  const bonuses = new Map(); // "r,c:type" -> div

  let latest = null;
  let gid = null;
  let queuedN = 0;
  let queue = [];
  let running = false;
  let epoch = 0;
  let busyUntil = 0;
  let dropped = null;        // фигура, которую отпустили мышью рядом с целью

  for (let vr = 0; vr < N; vr++) for (let vc = 0; vc < N; vc++) {
    const [r, c] = view(vr, vc);
    const d = document.createElement('div');
    if (!inside(r, c)) d.className = 'cell off';
    else {
      d.className = `cell ${(r + c) % 2 ? 'dark' : 'light'}`;
      cells.set(`${r},${c}`, d);
    }
    cellsEl.appendChild(d);
  }
  const ghost = document.createElement('div');
  ghost.className = 'piece ghost';
  ghost.hidden = true;
  marksEl.appendChild(ghost);

  const pos = (r, c) => { const [vr, vc] = view(r, c); return `translate(${vc * 100}%, ${vr * 100}%)`; };
  const speed = () => (SPEEDS[app.settings.speed] || 1) * (calm() ? 0.5 : 1);

  function addPiece(id, p, r, c) {
    const el = document.createElement('div');
    el.className = 'piece';
    el.innerHTML = '<i class="shadow"></i><div class="body"></div>';
    const rec = { el, shadow: el.firstChild, body: el.lastChild, r, c, t: p.t, color: p.c };
    rec.body.innerHTML = pieceSVG(p.t, p.c);
    el.style.transform = pos(r, c);
    piecesEl.appendChild(el);
    pieces.set(id, rec);
    return rec;
  }

  function setType(rec, t) {
    if (rec.t === t) return;
    rec.t = t;
    rec.body.innerHTML = pieceSVG(t, rec.color);
  }

  /** Приводит доску точно к состоянию s. */
  function reconcile(s) {
    const alive = new Set();
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const p = s.b[r][c];
      if (!p) continue;
      alive.add(p.id);
      const rec = pieces.get(p.id) || addPiece(p.id, p, r, c);
      if (rec.r !== r || rec.c !== c) { rec.r = r; rec.c = c; }
      if (!rec.el.classList.contains('dragging')) rec.el.style.transform = pos(r, c);
      setType(rec, p.t);
      rec.el.classList.toggle('shielded', !!p.s);
      rec.el.classList.toggle('frozen', !!s.frozen[p.c]);
    }
    for (const [id, rec] of pieces) if (!alive.has(id)) { rec.el.remove(); pieces.delete(id); }

    const wanted = new Set();
    for (const b of s.bonuses) {
      const key = `${b.r},${b.c}:${b.type}`;
      wanted.add(key);
      if (bonuses.has(key)) continue;
      const d = document.createElement('div');
      d.className = 'bonus';
      d.innerHTML = `<span>${BONUS[b.type].icon}</span>`;
      d.title = BONUS[b.type].name;
      d.style.transform = pos(b.r, b.c);
      bonusEl.appendChild(d);
      bonuses.set(key, d);
      const [y, x] = view(b.r, b.c);
      ring(fx, x, y, '#fff', 2.5);
    }
    for (const [key, d] of bonuses) if (!wanted.has(key)) { d.remove(); bonuses.delete(key); }

    const last = s.log[s.log.length - 1];
    markLast(last);
    if (!last) arrows.innerHTML = '';
    else if (!arrows.firstChild) drawArrow(last, 0);
    root.dataset.turn = s.phase === 'play' && s.winner === null ? 'RBYG'[s.turn] : '';
  }

  function intro() {
    for (const rec of pieces.values()) {
      const [vr, vc] = view(rec.r, rec.c);
      const delay = (Math.abs(vr - 6.5) + Math.abs(vc - 6.5)) * 38;
      rec.body.animate([
        { transform: 'translateY(-160%) scale(1.5)', opacity: 0 },
        { transform: 'translateY(6%) scale(1.05, .9)', opacity: 1, offset: 0.75 },
        { transform: 'none', opacity: 1 },
      ], { duration: 520, delay: calm() ? 0 : delay, easing: 'ease-out', fill: 'backwards' });
    }
  }

  function markLast(ev) {
    for (const d of cells.values()) d.classList.remove('last');
    if (!ev) return;
    cells.get(ev.from.join())?.classList.add('last');
    cells.get(ev.to.join())?.classList.add('last');
  }

  function drawArrow(ev, duration) {
    const [r1, c1] = view(...ev.from), [r2, c2] = view(...ev.to);
    const x1 = c1 + 0.5, y1 = r1 + 0.5, x2 = c2 + 0.5, y2 = r2 + 0.5;
    const knight = ev.t === 'N';
    const mid = Math.abs(x2 - x1) > Math.abs(y2 - y1) ? `${x2} ${y1}` : `${x1} ${y2}`;
    const d = knight ? `M${x1} ${y1} Q${mid} ${x2} ${y2}` : `M${x1} ${y1} L${x2} ${y2}`;
    const color = COLORS[ev.c];
    arrows.innerHTML = `<path d="${d}" pathLength="1" stroke="${color}"/><circle cx="${x1}" cy="${y1}" r=".17" fill="${color}"/>`;
    if (duration) {
      arrows.firstChild.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
        { duration, easing: 'ease-in-out', fill: 'backwards' });
    }
  }

  async function playEvent(ev, factor) {
    const my = epoch;
    const rec = pieces.get(ev.id);
    if (!rec) return;
    const k = speed() * factor;
    const [r1, c1] = view(...ev.from), [r2, c2] = view(...ev.to);
    const dist = Math.hypot(r2 - r1, c2 - c1);
    const knight = ev.t === 'N';
    const drop = dropped && dropped.id === ev.id ? dropped : null;
    dropped = null;
    const duration = Math.round((drop ? 230 : Math.min(900, (knight ? 640 : 460) + dist * 40)) * k);
    busyUntil = Date.now() + duration + 150;

    markLast(ev);
    drawArrow(ev, duration * 0.8);
    rec.el.classList.add('moving');
    if (!drop) sfx.lift();

    // путь: поднять фигуру, перенести по дуге, мягко поставить
    const reach = ev.blocked ? Math.max(0, 1 - 0.75 / dist) : 1;
    const start = drop ? [drop.x, drop.y] : [c1, r1];
    const end = [c1 + (c2 - c1) * reach, r1 + (r2 - r1) * reach];
    const lift = drop || calm() ? 0 : knight ? 110 : 22 + dist * 4;
    const rise = drop || calm() ? 0 : 14;
    const A = drop ? 0 : 0.16, B = ev.blocked ? 0.68 : 0.9;
    const path = [], body = [], shade = [];
    const frame = (offset, x, y, h, sx = 1, sy = sx) => {
      path.push({ offset, transform: `translate(${x * 100}%, ${y * 100}%)` });
      body.push({ offset, transform: `translateY(${-h}%) scale(${sx}, ${sy})` });
      shade.push({ offset, transform: `scale(${1 - Math.min(0.55, h / 200)})`, opacity: 1 - Math.min(0.6, h / 180) });
    };
    frame(0, ...start, drop ? rise : 0);
    if (A) frame(A, ...start, rise, 1.14);
    for (let i = 1; i <= 24; i++) {
      const u = i / 24, t = ease(u), h = rise * (1 - u) + lift * Math.sin(Math.PI * u);
      frame(A + (B - A) * u, start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t, h,
        1 + 0.14 * (1 - u) + (knight ? 0.22 : 0.08) * Math.sin(Math.PI * u));
    }
    if (ev.blocked) {
      frame(0.74, ...end, 0, 0.86);
      frame(0.9, c1, r1, 18, 1.08);
      frame(1, c1, r1, 0);
    } else {
      frame(0.945, ...end, -4, 1.16, 0.84);
      frame(1, ...end, 0);
      rec.r = ev.to[0];
      rec.c = ev.to[1];
    }
    rec.el.style.transform = pos(rec.r, rec.c);
    const timing = { duration, easing: 'linear' };
    const main = rec.el.animate(path, timing);
    rec.body.animate(body, timing);
    rec.shadow.animate(shade, timing);

    await sleep(duration * (ev.blocked ? 0.7 : 0.86));
    if (my !== epoch) return;
    impact(ev, r2, c2, k);
    await done(main, duration * 0.3);
    if (my !== epoch) return;
    rec.el.classList.remove('moving');
    if (ev.cap?.t === 'K' && !ev.blocked) await sleep(900);
    if (my !== epoch) return;

    if (ev.promo) {
      sfx.promote();
      ring(fx, c2, r2, '#ffe27a', 4);
      burst(fx, c2, r2, '#ffe27a', 18);
      floatText(fx, c2, r2, 'Ферзь!', '#ffe27a');
      await done(rec.body.animate([
        { transform: 'rotateY(0deg) scale(1)' }, { transform: 'rotateY(90deg) scale(1.5)' },
      ], { duration: 200 * k }), 200 * k);
      if (my !== epoch) return;
      setType(rec, 'Q');
      rec.body.animate([{ transform: 'rotateY(-90deg) scale(1.5)' }, { transform: 'none' }], { duration: 280 * k, easing: 'ease-out' });
      await sleep(280 * k);
    }
    if (ev.bonus) applyBonusEffect(ev, rec, r2, c2);
    for (const skip of ev.skipped) {
      if (skip.why === 'freeze') {
        toast(`❄️ ${NAMES[skip.c]} пропускают ход`);
        for (const x of pieces.values()) if (x.color === skip.c) x.el.classList.remove('frozen');
      } else toast(`${NAMES[skip.c]}: ходить нечем, пропуск`);
    }
  }

  function impact(ev, r, c, k) {
    if (ev.blocked) {
      sfx.shield();
      ring(fx, c, r, '#9fe8ff', 3.2);
      floatText(fx, c, r, '🛡️ Щит!', '#9fe8ff');
      for (const x of pieces.values()) {
        if (x.r === ev.to[0] && x.c === ev.to[1]) x.el.classList.remove('shielded');
      }
      return;
    }
    const victim = ev.cap && pieces.get(ev.cap.id);
    if (!victim) {
      sfx.move();
      ring(fx, c, r, COLORS[ev.c], 1.6);
      return;
    }
    pieces.delete(ev.cap.id);
    const king = ev.cap.t === 'K';
    const big = king || VAL[ev.cap.t] >= 5;
    sfx.capture();
    buzz(king ? 200 : 30);
    burst(fx, c, r, COLORS[ev.cap.c], king ? 44 : 18, king ? 2.2 : 1);
    ring(fx, c, r, COLORS[ev.cap.c], king ? 8 : 3);
    if (big) shake(root, king ? 2.2 : 1);
    if (!king) floatText(fx, c, r, `+${VAL[ev.cap.t]}`, TEAM[ev.cap.c] ? '#7dffb0' : '#ff8a80');
    if (big) toast(`${NAMES[ev.c]} забирают: ${PIECE_NAMES[ev.cap.t]}!`);
    const spin = Math.random() < 0.5 ? -1 : 1;
    victim.body.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${spin * 55}%, -90%) rotate(${spin * 200}deg) scale(1.2)`, opacity: 0.9, offset: 0.45 },
      { transform: `translate(${spin * 100}%, 20%) rotate(${spin * 420}deg) scale(.1)`, opacity: 0 },
    ], { duration: 520 * k, easing: 'ease-out', fill: 'forwards' });
    setTimeout(() => victim.el.remove(), 540 * k);
  }

  function applyBonusEffect(ev, rec, r, c) {
    const key = `${ev.to[0]},${ev.to[1]}:${ev.bonus}`;
    bonuses.get(key)?.remove();
    bonuses.delete(key);
    sfx.bonus();
    ring(fx, c, r, '#fff', 4);
    burst(fx, c, r, '#fff', 14);
    const mine = TEAM[ev.c] === 0;
    let text = `${BONUS[ev.bonus].icon} ${BONUS[ev.bonus].name}`;
    if (ev.bonus === 'shield') rec.el.classList.add('shielded');
    if (ev.bonus === 'freeze') {
      for (const x of pieces.values()) if (x.color === ev.frozen) x.el.classList.add('frozen');
    }
    if (ev.bonus === 'time') text = mine ? '⏱️ +30 секунд' : '⏱️ Боты украли 15 секунд';
    floatText(fx, c, r, text);
    toast(`${NAMES[ev.c]}: ${text}`);
  }

  async function run() {
    if (running) return;
    running = true;
    const my = epoch;
    while (queue.length && my === epoch) {
      const ev = queue.shift();
      // если накопилось несколько ходов (плохая сеть), играем их быстрее
      await playEvent(ev, queue.length ? 0.65 : 1);
    }
    if (my !== epoch) return;
    running = false;
    busyUntil = 0;
    reconcile(latest);
    onIdle();
  }

  function reset() {
    epoch += 1;
    running = false;
    queue = [];
    busyUntil = 0;
    dropped = null;
    for (const rec of pieces.values()) rec.el.remove();
    pieces.clear();
    for (const d of bonuses.values()) d.remove();
    bonuses.clear();
    fx.innerHTML = '';
    arrows.innerHTML = '';
  }

  return {
    update(s) {
      latest = s;
      if (s.gid !== gid) {
        const first = gid === null;
        reset();
        gid = s.gid;
        queuedN = s.n;
        reconcile(s);
        if (s.n === 0 && (s.phase !== 'lobby' || first)) intro();
        return;
      }
      if (s.n !== queuedN) {
        const fresh = s.log.filter((e) => e.n > queuedN);
        const complete = s.n > queuedN && fresh.length === s.n - queuedN;
        queuedN = s.n;
        if (complete && !document.hidden && fresh.length <= 5) {
          queue.push(...fresh);
          busyUntil = Math.max(busyUntil, Date.now() + 900 * speed() * queue.length);
          run();
          return;
        }
        epoch += 1; // откат или слишком большой разрыв: плавно переезжаем к актуальной позиции
        running = false;
        queue = [];
        busyUntil = 0;
        dropped = null;
        for (const rec of pieces.values()) {
          rec.el.classList.remove('moving');
          rec.el.getAnimations().forEach((a) => a.cancel());
        }
        arrows.innerHTML = '';
      }
      if (!running) reconcile(s);
    },
    idle: () => !running,
    busyFor: () => (document.hidden ? 0 : Math.max(0, busyUntil - Date.now())),

    highlight({ sel, targets, danger }) {
      for (const [key, d] of cells) {
        const t = targets.find((x) => `${x.r},${x.c}` === key);
        d.classList.toggle('sel', !!sel && sel.join() === key);
        d.classList.toggle('move', !!t && !t.capture);
        d.classList.toggle('capture', !!t && t.capture);
        d.classList.toggle('risk', !!t && t.risk);
        d.classList.toggle('danger', danger.has(key));
      }
      for (const rec of pieces.values()) {
        rec.el.classList.toggle('picked', !!sel && rec.r === sel[0] && rec.c === sel[1]);
      }
    },

    /** Показывает, какую фигуру выбрал напарник и куда он целится. */
    partner(info, color) {
      for (const d of cells.values()) d.classList.remove('mate', 'mate-over');
      const p = info && latest?.b[info.sq[0]][info.sq[1]];
      if (!p || p.c !== color) { ghost.hidden = true; return; }
      cells.get(info.sq.join())?.classList.add('mate');
      if (!info.over) { ghost.hidden = true; return; }
      cells.get(info.over.join())?.classList.add('mate-over');
      if (ghost.hidden) {            // появляется над фигурой и плавно летит к цели
        ghost.style.transition = 'none';
        ghost.style.transform = pos(...info.sq);
        ghost.hidden = false;
        void ghost.offsetWidth;
        ghost.style.transition = '';
      }
      ghost.innerHTML = `<div class="body">${pieceSVG(p.t, p.c)}</div>`;
      ghost.style.transform = pos(...info.over);
    },

    ping(r, c, color) {
      const [y, x] = view(r, c);
      for (let i = 0; i < 3; i++) setTimeout(() => ring(fx, x, y, COLORS[color], 3.5), i * 280);
      floatText(fx, x, y, '📍', COLORS[color]);
    },

    cellAt(px, py) {
      const box = piecesEl.getBoundingClientRect();
      const vc = Math.floor(((px - box.left) / box.width) * N);
      const vr = Math.floor(((py - box.top) / box.height) * N);
      const [r, c] = view(vr, vc);
      return inside(r, c) ? [r, c] : null;
    },

    drag(sq, px, py) {
      const rec = [...pieces.values()].find((x) => x.r === sq[0] && x.c === sq[1]);
      if (!rec) return;
      const box = piecesEl.getBoundingClientRect(), cell = box.width / N;
      const x = (px - box.left) / cell - 0.5, y = (py - box.top) / cell - 0.5;
      rec.el.classList.add('dragging');
      rec.el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
    },

    /** keep = true: ход принят, анимация начнётся из точки, где отпустили. */
    endDrag(sq, px, py, keep) {
      for (const [id, rec] of pieces) {
        if (!rec.el.classList.contains('dragging')) continue;
        if (keep) {
          const box = piecesEl.getBoundingClientRect(), cell = box.width / N;
          dropped = { id, x: (px - box.left) / cell - 0.5, y: (py - box.top) / cell - 0.5 };
        }
        rec.el.classList.remove('dragging');
        if (!keep) rec.el.style.transform = pos(rec.r, rec.c);
      }
    },
  };
}
