// Доска. Фигуры — постоянные элементы, которые ездят по ней.
// Все ходы встают в очередь и проигрываются по порядку, ничего не перерисовывается заново.
import { N, TEAM, VAL, COLORS, NAMES, BONUS, SPEEDS, PIECE_NAMES } from '../core/config.js';
import { inside } from '../core/rules.js';
import { HP, WEAPON, WEAPON_NAMES, DAMAGE, BOMB_FUSE } from '../core/war.js';
import { app } from '../store.js';
import { pieceSVG } from './pieces.js';
import { sfx, buzz } from './audio.js';
import { burst, ring, floatText, shake, toast, calm, shoot, blast } from './effects.js';
import { damp, moveFrame, sampleCount } from './motion.js';
import { icon } from './icons.js';

const EASE_OUT = 'cubic-bezier(.2,.8,.2,1)';
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
// запас по таймеру нужен только для фоновой вкладки, где анимации стоят
const done = (anim, ms) => Promise.race([anim.finished.catch(() => {}), sleep(ms + 700)]);

/** Ждёт, пока сама анимация дойдёт до отметки ms: эффекты не расходятся с движением. */
function reach(anim, ms) {
  return new Promise((resolve) => {
    const fallback = setTimeout(resolve, ms + 700);
    const tick = () => {
      const over = anim.playState === 'finished' || anim.playState === 'idle' || (anim.currentTime ?? 0) >= ms;
      if (over) { clearTimeout(fallback); resolve(); } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export function createBoardView(root, { flip, onIdle }) {
  root.innerHTML = '<div class="frame"><i></i><i></i></div><div class="cells"></div><svg class="arrows" viewBox="0 0 14 14"></svg>' +
    '<div class="bonuses"></div><div class="bombs"></div><div class="pieces"></div><div class="marks"></div><div class="fx"></div>';
  const [, cellsEl, arrows, bonusEl, bombsEl, piecesEl, marksEl, fx] = root.children;

  const view = (r, c) => (flip ? [N - 1 - r, N - 1 - c] : [r, c]);
  const cells = new Map();   // "r,c" -> div
  const cellOf = new WeakMap();
  const pieces = new Map();  // id -> { el, body, shadow, r, c, t, color }
  const bonuses = new Map(); // "r,c:type" -> div
  const bombs = new Map();   // "r,c" -> div с фитилём

  let latest = null;
  let gid = null;
  let queuedN = 0;
  let queue = [];
  let running = false;
  let epoch = 0;
  let busyUntil = 0;
  let dropped = null;        // фигура, которую отпустили мышью рядом с целью
  let held = null;           // фигура, которую сейчас перетаскивают

  for (let vr = 0; vr < N; vr++) for (let vc = 0; vc < N; vc++) {
    const [r, c] = view(vr, vc);
    const d = document.createElement('div');
    if (!inside(r, c)) d.className = 'cell off';
    else {
      d.className = `cell ${(r + c) % 2 ? 'dark' : 'light'}`;
      cells.set(`${r},${c}`, d);
      cellOf.set(d, [r, c]);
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
    el.innerHTML = '<i class="shadow"></i><div class="up"><div class="body"></div><i class="hp"><b></b></i><span class="wp"></span></div>';
    const rec = { el, shadow: el.firstChild, body: el.querySelector('.body'), hp: el.querySelector('.hp b'), wp: el.querySelector('.wp'), r, c, t: p.t, color: p.c };
    rec.body.innerHTML = pieceSVG(p.t, p.c);
    el.style.transform = pos(r, c);
    piecesEl.appendChild(el);
    pieces.set(id, rec);
    return rec;
  }

  /** Здоровье и оружие фигуры («Бой»). */
  function setWar(rec, p) {
    if (p.h === undefined) return;
    rec.hp.style.setProperty('--hp', Math.max(0, p.h / HP[p.t]));
    rec.hp.parentNode.dataset.low = p.h / HP[p.t] <= 0.34 ? '1' : '';
    const w = WEAPON[p.t];
    if (rec.weapon !== w) { rec.weapon = w; rec.wp.innerHTML = icon(w); rec.wp.title = WEAPON_NAMES[w]; }
    rec.wp.dataset.rl = p.rl || '';
    rec.wp.classList.toggle('cold', !!p.rl);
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
      setWar(rec, p);
      rec.el.classList.toggle('shielded', !!p.s);
      rec.el.classList.toggle('frozen', !!s.frozen[p.c]);
    }
    for (const [id, rec] of pieces) if (!alive.has(id)) { rec.el.remove(); pieces.delete(id); }
    root.dataset.mode = s.mode === 'war' ? 'war' : 'classic';
    syncBombs(s.bombs || []);

    const wanted = new Set();
    for (const b of s.bonuses) {
      const key = `${b.r},${b.c}:${b.type}`;
      wanted.add(key);
      if (bonuses.has(key)) continue;
      const d = document.createElement('div');
      d.className = `bonus ${b.type}`;
      d.innerHTML = `<div class="up"><span>${icon(b.type)}</span></div>`;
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

  function bombEl(r, c, fuse) {
    const key = `${r},${c}`;
    let d = bombs.get(key);
    if (!d) {
      d = document.createElement('div');
      d.className = 'bomb';
      d.innerHTML = `<i class="sh"></i><div class="up"><div class="ball">${icon('bomb')}<b></b></div></div>`;
      d.style.transform = pos(r, c);
      bombsEl.appendChild(d);
      bombs.set(key, d);
    }
    d.querySelector('b').textContent = fuse;
    d.dataset.fuse = fuse;
    return d;
  }

  function syncBombs(list) {
    const keep = new Set();
    for (const b of list) { keep.add(`${b.r},${b.c}`); bombEl(b.r, b.c, Math.min(b.f, BOMB_FUSE)); }
    for (const [key, d] of bombs) if (!keep.has(key)) { d.remove(); bombs.delete(key); }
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
    if (ev.from) cells.get(ev.from.join())?.classList.add('last');
    cells.get(ev.to.join())?.classList.add('last');
  }

  function drawArrow(ev, duration) {
    if (!ev.from) { arrows.innerHTML = ''; return; }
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
    markLast(ev);
    if (ev.k === 'b') await playThrow(ev, factor);
    else if (ev.k === 's') await playShot(ev, factor);
    else await playMove(ev, factor);
    if (my !== epoch) return;
    for (const boom of ev.boom || []) {
      await playBoom(boom, factor);
      if (my !== epoch) return;
    }
  }

  function announceSkips(ev) {
    for (const skip of ev.skipped) {
      if (skip.why === 'freeze') {
        toast(`Заморозка: ${NAMES[skip.c].toLowerCase()} пропускают ход`);
        for (const x of pieces.values()) if (x.color === skip.c) x.el.classList.remove('frozen');
      } else toast(`${NAMES[skip.c]}: ходить нечем, пропуск`);
    }
  }

  /** Попадания: полоска здоровья, урон над фигурой, гибель. */
  function applyHits(hits, k, skipId = null) {
    for (const h of hits) {
      if (h.id === skipId) continue;
      const rec = pieces.get(h.id);
      const [vr, vc] = view(h.r, h.col);
      if (h.shield) {
        sfx.shield();
        ring(fx, vc, vr, '#9fe8ff', 3.2);
        floatText(fx, vc, vr, 'Щит', '#9fe8ff', 'shield');
        rec?.el.classList.remove('shielded');
        continue;
      }
      floatText(fx, vc, vr, `-${h.dmg}`, TEAM[h.c] ? '#7dffb0' : '#ff8a80');
      if (rec) {
        rec.hp.style.setProperty('--hp', Math.max(0, h.hp / HP[h.t]));
        rec.el.classList.remove('hurt');
        void rec.el.offsetWidth;
        rec.el.classList.add('hurt');
      }
      if (h.dead && rec) {
        pieces.delete(h.id);
        sfx.capture();
        buzz(h.t === 'K' ? 200 : 30);
        burst(fx, vc, vr, COLORS[h.c], h.t === 'K' ? 44 : 18, h.t === 'K' ? 2.2 : 1);
        if (h.t === 'K' || VAL[h.t] >= 5) shake(root, h.t === 'K' ? 2.2 : 1);
        const spin = Math.random() < 0.5 ? -1 : 1;
        rec.body.animate([
          { transform: 'none', opacity: 1 },
          { transform: `translate(${spin * 55}%, -90%) rotate(${spin * 200}deg) scale(1.2)`, opacity: 0.9, offset: 0.45 },
          { transform: `translate(${spin * 100}%, 20%) rotate(${spin * 420}deg) scale(.1)`, opacity: 0 },
        ], { duration: 520 * k, easing: 'ease-out', fill: 'forwards' });
        sleep(540 * k).then(() => rec.el.remove());
      }
    }
  }

  /** Выстрел: стрелок остаётся на месте, к цели летит пуля или ракета. */
  async function playShot(ev, factor) {
    const my = epoch, k = speed() * factor;
    const rec = pieces.get(ev.id);
    const [r1, c1] = view(...ev.from), [r2, c2] = view(...ev.to);
    const rocket = ev.w === 'bazooka';
    const flight = Math.round((rocket ? 480 : 260) * k * (0.6 + Math.hypot(r2 - r1, c2 - c1) / 8));
    busyUntil = Date.now() + flight + 900 * k;
    markLast(ev);
    sfx[rocket ? 'rocket' : 'pistol']();
    rec?.body.animate([
      { transform: 'none' },
      { transform: `translate(${Math.sign(c1 - c2) * 12}%, ${Math.sign(r1 - r2) * 12}%) scale(1.1)`, offset: 0.25 },
      { transform: 'none' },
    ], { duration: 320 * k, easing: EASE_OUT });
    ring(fx, c1, r1, rocket ? '#ffb347' : '#fff', 1.4);
    shoot(fx, [c1, r1], [c2, r2], rocket ? 'rocket' : 'bullet', flight);
    await sleep(flight);
    if (my !== epoch) return;
    if (rocket) { blast(fx, c2, r2, 1.4); shake(root, 0.8); sfx.boom(); }
    else { burst(fx, c2, r2, '#ffe9a8', 7, 0.5); }
    buzz(20);
    applyHits(ev.hits, k);
    await sleep(380 * k);
    if (my !== epoch) return;
    announceSkips(ev);
  }

  /** Бросок бомбы: падает сверху, дальше горит фитиль. */
  async function playThrow(ev, factor) {
    const my = epoch, k = speed() * factor;
    const [r, c] = ev.to;
    busyUntil = Date.now() + 700 * k + 400;
    sfx.lift();
    const el = bombEl(r, c, BOMB_FUSE);
    const [vr, vc] = view(r, c);
    el.animate([
      { transform: `${pos(r, c)} translateY(-420%) scale(1.9)`, opacity: 0 },
      { transform: `${pos(r, c)} translateY(0) scale(1)`, opacity: 1, offset: 0.7, easing: 'cubic-bezier(.5,0,1,.6)' },
      { transform: `${pos(r, c)} translateY(-18%) scale(1)`, offset: 0.85 },
      { transform: `${pos(r, c)} translateY(0)`, opacity: 1 },
    ], { duration: 700 * k, easing: 'ease-in' });
    await sleep(640 * k);
    if (my !== epoch) return;
    ring(fx, vc, vr, '#ffb347', 2.2);
    sfx.thud();
    floatText(fx, vc, vr, 'Бомба', '#ffb347', 'bomb');
    toast(`${NAMES[ev.c]} бросили бомбу`);
    announceSkips(ev);
  }

  /** Взрыв: все в радиусе получают урон, свои тоже. */
  async function playBoom(boom, factor) {
    const my = epoch, k = speed() * factor;
    const [vr, vc] = view(boom.r, boom.c);
    const el = bombs.get(`${boom.r},${boom.c}`);
    busyUntil = Date.now() + 900 * k;
    el?.querySelector('.ball')?.animate([
      { transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.5 }, { transform: 'scale(1)' }, { transform: 'scale(1.5)' },
    ], { duration: 360 * k });
    await sleep(360 * k);
    if (my !== epoch) return;
    el?.remove();
    bombs.delete(`${boom.r},${boom.c}`);
    blast(fx, vc, vr, 2.4);
    sfx.boom();
    buzz(120);
    shake(root, 1.6);
    applyHits(boom.hits, k);
    await sleep(520 * k);
  }

  async function playMove(ev, factor) {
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

    // путь: поднять фигуру, перенести по дуге, мягко поставить (в ev.blocked — отскочить)
    const reachPart = ev.blocked ? Math.max(0, 1 - 0.75 / dist) : 1;
    const motion = {
      from: drop ? [drop.x, drop.y] : [c1, r1],
      to: [c1 + (c2 - c1) * reachPart, r1 + (r2 - r1) * reachPart],
      lift: drop || calm() ? 0 : knight ? 110 : 22 + dist * 4,
      rise: calm() ? 0 : 14,
      dist, knight, blocked: ev.blocked, dropped: !!drop,
    };
    // пиксели вместо процентов: так браузер считает движение на видеокарте
    const cell = piecesEl.offsetWidth / N;
    const shift = cell
      ? (x, y) => `translate3d(${x * cell}px, ${y * cell}px, 0)`
      : (x, y) => `translate(${x * 100}%, ${y * 100}%)`;
    const path = [], body = [], shade = [];
    const total = sampleCount(duration);
    for (let i = 0; i <= total; i++) {
      const offset = i / total;
      const f = moveFrame(offset, motion);
      path.push({ offset, transform: shift(f.x, f.y) });
      body.push({ offset, transform: `translate3d(0, ${-f.h}%, 0) scale(${f.sx}, ${f.sy})` });
      shade.push({ offset, transform: `scale(${1 - Math.min(0.55, Math.max(0, f.h) / 200)})`, opacity: 1 - Math.min(0.6, Math.max(0, f.h) / 180) });
    }
    if (!ev.blocked) {
      rec.r = ev.to[0];
      rec.c = ev.to[1];
    }
    rec.el.style.transform = pos(rec.r, rec.c);
    const timing = { duration, easing: 'linear' };
    const main = rec.el.animate(path, timing);
    rec.body.animate(body, timing);
    rec.shadow.animate(shade, timing);

    await reach(main, duration * (ev.blocked ? 0.66 : 0.88));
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
        toast(`Заморозка: ${NAMES[skip.c].toLowerCase()} пропускают ход`);
        for (const x of pieces.values()) if (x.color === skip.c) x.el.classList.remove('frozen');
      } else toast(`${NAMES[skip.c]}: ходить нечем, пропуск`);
    }
  }

  function impact(ev, r, c, k) {
    if (ev.hits?.length) applyHits(ev.hits, k, ev.cap?.id ?? null);   // «Бой»: урон и гибель, кроме убитого ударом
    if (ev.hits?.length && ev.blocked) { sfx.capture(); return; }
    if (ev.blocked) {
      sfx.shield();
      ring(fx, c, r, '#9fe8ff', 3.2);
      floatText(fx, c, r, 'Щит', '#9fe8ff', 'shield');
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
    done(victim.body.getAnimations().at(-1), 520 * k).then(() => victim.el.remove());
  }

  function applyBonusEffect(ev, rec, r, c) {
    const key = `${ev.to[0]},${ev.to[1]}:${ev.bonus}`;
    bonuses.get(key)?.remove();
    bonuses.delete(key);
    sfx.bonus();
    ring(fx, c, r, '#fff', 4);
    burst(fx, c, r, '#fff', 14);
    const mine = TEAM[ev.c] === 0;
    let text = BONUS[ev.bonus].name;
    if (ev.bonus === 'shield') rec.el.classList.add('shielded');
    if (ev.bonus === 'freeze') {
      for (const x of pieces.values()) if (x.color === ev.frozen) x.el.classList.add('frozen');
    }
    if (ev.bonus === 'time') text = mine ? '+30 секунд' : 'Боты украли 15 секунд';
    floatText(fx, c, r, text, '#fff', ev.bonus);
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

  /** Кадр перетаскивания: фигура плавно догоняет палец и слегка наклоняется. */
  function follow(time) {
    const h = held;
    if (!h) return;
    if (!h.rec.el.isConnected) { held = null; return; }
    const dt = Math.min(64, Math.max(0, time - h.time)); // после подвисания без рывка
    h.time = time;
    h.x = damp(h.x, h.tx, dt, 38);
    h.y = damp(h.y, h.ty, dt, 38);
    h.rec.el.style.transform = `translate(${h.x * 100}%, ${h.y * 100}%)`;
    h.rec.body.style.rotate = calm() ? '' : `${Math.max(-18, Math.min(18, (h.tx - h.x) * 16))}deg`;
    h.frame = requestAnimationFrame(follow);
  }

  function release() {
    const h = held;
    if (!h) return null;
    held = null;
    cancelAnimationFrame(h.frame);
    h.rec.el.classList.remove('dragging');
    h.rec.body.style.rotate = '';
    return h;
  }

  function reset() {
    release();
    epoch += 1;
    running = false;
    queue = [];
    busyUntil = 0;
    dropped = null;
    for (const rec of pieces.values()) rec.el.remove();
    pieces.clear();
    for (const d of bonuses.values()) d.remove();
    bonuses.clear();
    for (const d of bombs.values()) d.remove();
    bombs.clear();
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
        release();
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
        if (t && sel) d.style.setProperty('--wave', `${Math.max(Math.abs(t.r - sel[0]), Math.abs(t.c - sel[1])) * 22}ms`);
        d.classList.toggle('sel', !!sel && sel.join() === key);
        d.classList.toggle('move', !!t && !t.capture);
        d.classList.toggle('capture', !!t && t.capture && !t.shot);
        d.classList.toggle('shot', !!t && !!t.shot);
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
      ghost.innerHTML = `<div class="up"><div class="body">${pieceSVG(p.t, p.c)}</div></div>`;
      ghost.style.transform = pos(...info.over);
    },

    ping(r, c, color) {
      const [y, x] = view(r, c);
      for (let i = 0; i < 3; i++) setTimeout(() => ring(fx, x, y, COLORS[color], 3.5), i * 280);
      floatText(fx, x, y, '', COLORS[color], 'pin');
    },

    cellAt(px, py) {
      if (root.classList.contains('d3')) { // в 3D нажатие по фигуре выбирает её, а не клетку за ней
        let hit = null;
        for (const rec of pieces.values()) {
          const q = rec.body.getBoundingClientRect();
          if (px < q.left || px > q.right || py < q.top || py > q.bottom) continue;
          const base = rec.shadow.getBoundingClientRect();
          const d = Math.hypot(px - (q.left + q.right) / 2, py - (q.top + q.bottom) / 2);
          // из перекрывающихся берём ту, что стоит ближе к зрителю (ниже на экране)
          if (!hit || base.bottom > hit.bottom + 2 || (Math.abs(base.bottom - hit.bottom) <= 2 && d < hit.d)) hit = { rec, bottom: base.bottom, d };
        }
        if (hit) return [hit.rec.r, hit.rec.c];
        const el = document.elementFromPoint(px, py)?.closest?.('.cell');
        return el ? cellOf.get(el) || null : null;
      }
      const box = piecesEl.getBoundingClientRect();
      const vc = Math.floor(((px - box.left) / box.width) * N);
      const vr = Math.floor(((py - box.top) / box.height) * N);
      const [r, c] = view(vr, vc);
      return inside(r, c) ? [r, c] : null;
    },

    drag(sq, px, py) {
      if (!held) {
        const found = [...pieces].find(([, x]) => x.r === sq[0] && x.c === sq[1]);
        if (!found) return;
        const [id, rec] = found;
        const [vr, vc] = view(rec.r, rec.c);
        const box = piecesEl.getBoundingClientRect(); // меряем один раз за перетаскивание
        rec.el.classList.add('dragging');
        held = { id, rec, box, x: vc, y: vr, tx: vc, ty: vr, time: performance.now(), frame: 0 };
        held.frame = requestAnimationFrame(follow);
      }
      const cell = held.box.width / N;
      held.tx = (px - held.box.left) / cell - 0.5;
      held.ty = (py - held.box.top) / cell - 0.5;
    },

    /** keep = true: ход принят, анимация начнётся оттуда, где фигура сейчас видна. */
    endDrag(keep) {
      const h = release();
      if (!h) return;
      if (keep) dropped = { id: h.id, x: h.x, y: h.y };
      else h.rec.el.style.transform = pos(h.rec.r, h.rec.c);
    },
  };
}
