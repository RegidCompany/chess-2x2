// Режим 3D, управление камерой и полный экран.
// Доска остаётся тем же набором элементов: её просто наклоняют и вращают (CSS 3D),
// а фигуры разворачиваются обратно и всегда стоят лицом к экрану.
import { app, local } from '../store.js';
import { $ } from './dom.js';
import { icon } from './icons.js';

export const cam = { on: false, flip: false, dragged: false, yaw: 0, tilt: 55, zoom: 1, px: 0, py: 0 };

const HOME = { yaw: 0, tilt: 55, zoom: 0.88, px: 0, py: 0 };
const TILT = [0, 80], ZOOM = [0.7, 2.6];
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const asNumber = (v, d) => (Number.isFinite(+v) && v !== null ? +v : d);

let board, stage;
let frame = 0;

function apply() {
  board.style.setProperty('--yaw', `${cam.yaw}deg`);
  board.style.setProperty('--tilt', `${cam.tilt}deg`);
  board.style.transform = cam.on
    ? `translate3d(${cam.px}px, ${cam.py}px, 0) scale(${cam.zoom}) rotateX(${cam.tilt}deg) rotateZ(${cam.yaw}deg)` : '';
}

/** Плавный переход камеры к нужному положению. */
function fly(to, ms = 520) {
  cancelAnimationFrame(frame);
  stopCoast();
  const from = { yaw: cam.yaw, tilt: cam.tilt, zoom: cam.zoom, px: cam.px, py: cam.py };
  const t0 = performance.now();
  // ближайший путь по кругу
  const turn = ((((to.yaw ?? cam.yaw) - from.yaw) % 360) + 540) % 360 - 180;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) ** 3;
    cam.yaw = from.yaw + turn * e;
    cam.tilt = from.tilt + ((to.tilt ?? from.tilt) - from.tilt) * e;
    cam.zoom = from.zoom + ((to.zoom ?? from.zoom) - from.zoom) * e;
    cam.px = from.px + ((to.px ?? from.px) - from.px) * e;
    cam.py = from.py + ((to.py ?? from.py) - from.py) * e;
    apply();
    if (k < 1) frame = requestAnimationFrame(step);
    else { cam.yaw = ((cam.yaw % 360) + 360) % 360; apply(); save(); }
  };
  frame = requestAnimationFrame(step);
}

// ---------- инерция: после броска камера ещё немного крутится ----------
let coast = 0;
const stopCoast = () => cancelAnimationFrame(coast);
function startCoast(vyaw, vtilt) {
  stopCoast();
  let last = performance.now();
  const step = (now) => {
    const dt = Math.min(48, now - last);
    last = now;
    const k = Math.exp(-dt / 260);
    vyaw *= k; vtilt *= k;
    cam.yaw += vyaw * dt;
    cam.tilt = clamp(cam.tilt + vtilt * dt, TILT);
    apply();
    if (Math.abs(vyaw) + Math.abs(vtilt) > 0.01) coast = requestAnimationFrame(step); else save();
  };
  coast = requestAnimationFrame(step);
}
const reach = () => (stage.clientWidth || 360) * 0.5 * cam.zoom;
const limitPan = () => { const m = reach(); cam.px = Math.max(-m, Math.min(m, cam.px)); cam.py = Math.max(-m, Math.min(m, cam.py)); };

const save = () => local.set('c2x2.cam', JSON.stringify({ on: cam.on, yaw: Math.round(cam.yaw), tilt: Math.round(cam.tilt), zoom: +cam.zoom.toFixed(2) }));

export function setMode(on) {
  cam.on = on;
  board.classList.toggle('d3', on);
  stage.classList.toggle('d3', on);
  document.body.classList.toggle('is3d', on);
  $('b3d').classList.toggle('on', on);
  $('b3d').setAttribute('aria-pressed', String(on));
  if (!on) { cancelAnimationFrame(frame); stopCoast(); cam.savedTilt = cam.tilt; cam.savedZoom = cam.zoom; board.style.transform = ''; } else {
    // на входе камера плавно опускается из вида сверху
    Object.assign(cam, { tilt: 8, zoom: Math.min(cam.zoom, 1) });
    apply();
    fly({ tilt: cam.savedTilt ?? HOME.tilt, zoom: cam.savedZoom ?? HOME.zoom }, 700);
  }
  save();
}

// ---------- полный экран ----------
const root = document.documentElement;
const fullscreenOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

function setFull(on) {
  document.body.classList.toggle('full', on);
  const b = $('bFull');
  b.innerHTML = icon(on ? 'shrink' : 'expand');
  b.setAttribute('aria-label', on ? 'Выйти из полного экрана' : 'Полный экран');
}

function toggleFull() {
  const on = !document.body.classList.contains('full');
  const req = root.requestFullscreen || root.webkitRequestFullscreen;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (on) {
    if (req) req.call(root).catch(() => {});
    setFull(true);          // на iPhone полного экрана нет, остаётся широкий вид
  } else {
    if (fullscreenOn() && exit) exit.call(document).catch(() => {});
    setFull(false);
  }
}

export function bindCamera() {
  board = $('board');
  stage = $('stage');
  let saved = {};
  try { saved = JSON.parse(local.get('c2x2.cam') || '{}'); } catch { /* пусто */ }
  cam.yaw = asNumber(saved.yaw, HOME.yaw);
  cam.tilt = clamp(asNumber(saved.tilt, HOME.tilt), TILT);
  cam.zoom = clamp(asNumber(saved.zoom, HOME.zoom), ZOOM);
  cam.savedTilt = cam.tilt;
  cam.savedZoom = cam.zoom;
  try { cam.flip = local.get('c2x2.camflip') === '1'; } catch { /* по умолчанию */ }

  // слои, которые дают доске толщину
  board.insertAdjacentHTML('beforeend', `<div class="slab"><div class="floor"><i></i><i></i></div>${Array.from({ length: 8 }, (_, i) =>
    `<u style="transform:translateZ(${-(i + 1) * 2}px);--k:${i}"><i></i><i></i></u>`).join('')}</div>`);

  $('b3d').onclick = () => setMode(!cam.on);
  $('bFull').onclick = toggleFull;
  $('bRotL').onclick = () => fly({ yaw: Math.round((cam.yaw - 90) / 90) * 90 });
  $('bRotR').onclick = () => fly({ yaw: Math.round((cam.yaw + 90) / 90) * 90 });
  $('bHome').onclick = () => fly({ ...HOME });
  $('bTop').onclick = () => fly(cam.tilt < 10 ? { tilt: HOME.tilt } : { tilt: 0, yaw: Math.round(cam.yaw / 90) * 90, px: 0, py: 0 });
  stage.addEventListener('dblclick', (e) => { if (cam.on && !e.target.closest('#cam,button') && !app.view.cellAt(e.clientX, e.clientY)) fly({ ...HOME }); });
  document.addEventListener('fullscreenchange', () => setFull(fullscreenOn()));
  document.addEventListener('webkitfullscreenchange', () => setFull(fullscreenOn()));
  addEventListener('keydown', (e) => {
    if (!cam.on || e.target.closest?.('input,dialog')) return;
    const k = e.key;
    if (k === 'ArrowLeft') cam.yaw += cam.flip ? -10 : 10;
    else if (k === 'ArrowRight') cam.yaw += cam.flip ? 10 : -10;
    else if (k === 'ArrowUp') cam.tilt = clamp(cam.tilt + 5, TILT);
    else if (k === 'ArrowDown') cam.tilt = clamp(cam.tilt - 5, TILT);
    else if (k === '+' || k === '=') cam.zoom = clamp(cam.zoom * 1.1, ZOOM);
    else if (k === '-') cam.zoom = clamp(cam.zoom / 1.1, ZOOM);
    else if (k === '0' || k === 'Home') { fly({ ...HOME }); e.preventDefault(); return; }
    else return;
    e.preventDefault();
    apply();
    save();
  });

  // жесты: один палец крутит, два пальца приближают и двигают, правая кнопка или Shift двигает
  const pointers = new Map();
  let pinch = 0, mode = 'orbit', speed = { yaw: 0, tilt: 0, t: 0 };
  stage.addEventListener('pointerdown', (e) => {
    if (!cam.on || e.target.closest('#cam,#veil,button')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    mode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
    if (pointers.size === 1) cam.dragged = false;
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); cam.dragged = true; }
    stopCoast();
    cancelAnimationFrame(frame);
    speed = { yaw: 0, tilt: 0, t: performance.now() };
  });
  stage.addEventListener('contextmenu', (e) => { if (cam.on) e.preventDefault(); });
  stage.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !cam.on) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) cam.zoom = clamp(cam.zoom * (d / pinch), ZOOM);
      pinch = d;
      cam.px += dx / 2; cam.py += dy / 2; // середина между пальцами
      limitPan();
    } else {
      if (!cam.dragged && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 8) return;
      if (!cam.dragged) stage.setPointerCapture?.(e.pointerId);
      cam.dragged = true;
      if (mode === 'pan') { cam.px += dx; cam.py += dy; limitPan(); } else {
        const dyaw = dx * 0.45, dtilt = -dy * 0.35, now = performance.now(), dt = Math.max(8, now - speed.t);
        cam.yaw += cam.flip ? dyaw : -dyaw;   // «берём» доску: ближний край идёт за пальцем
        cam.tilt = clamp(cam.tilt + dtilt, TILT);
        speed = { yaw: speed.yaw * 0.6 + ((cam.flip ? dyaw : -dyaw) / dt) * 0.4, tilt: speed.tilt * 0.6 + (dtilt / dt) * 0.4, t: now };
      }
    }
    apply();
  });
  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    pinch = 0;
    if (!pointers.size) {
      const fresh = performance.now() - speed.t < 80 && mode === 'orbit' && cam.dragged;
      if (fresh && Math.abs(speed.yaw) + Math.abs(speed.tilt) > 0.05) startCoast(speed.yaw, speed.tilt); else save();
      setTimeout(() => { cam.dragged = false; }, 0);
    }
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('wheel', (e) => {
    if (!cam.on) return;
    e.preventDefault();
    stopCoast();
    cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * 0.0015), ZOOM);
    limitPan();
    apply();
    save();
  }, { passive: false });

  // свернули вкладку или потеряли окно: отпускаем жесты, чтобы камера не «залипла»
  const drop = () => { pointers.clear(); pinch = 0; stopCoast(); cam.dragged = false; };
  addEventListener('blur', drop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
  stage.addEventListener('lostpointercapture', (e) => release(e));

  if (saved.on) setMode(true);
  else apply();
}
