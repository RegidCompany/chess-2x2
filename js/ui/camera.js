// Режим 3D, управление камерой и полный экран.
// Доска остаётся тем же набором элементов: её просто наклоняют и вращают (CSS 3D),
// а фигуры разворачиваются обратно и всегда стоят лицом к экрану.
import { local } from '../store.js';
import { $ } from './dom.js';
import { icon } from './icons.js';

export const cam = { on: false, dragged: false, yaw: 0, tilt: 55, zoom: 1 };

const HOME = { yaw: 0, tilt: 55, zoom: 0.88 };
const TILT = [18, 80], ZOOM = [0.7, 2.2];
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const asNumber = (v, d) => (Number.isFinite(+v) && v !== null ? +v : d);

let board, stage;
let frame = 0;

function apply() {
  board.style.setProperty('--yaw', `${cam.yaw}deg`);
  board.style.setProperty('--tilt', `${cam.tilt}deg`);
  board.style.transform = cam.on
    ? `scale(${cam.zoom}) rotateX(${cam.tilt}deg) rotateZ(${cam.yaw}deg)` : '';
}

/** Плавный переход камеры к нужному положению. */
function fly(to, ms = 520) {
  cancelAnimationFrame(frame);
  const from = { yaw: cam.yaw, tilt: cam.tilt, zoom: cam.zoom };
  const t0 = performance.now();
  // ближайший путь по кругу
  const turn = ((((to.yaw ?? cam.yaw) - from.yaw) % 360) + 540) % 360 - 180;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) ** 3;
    cam.yaw = from.yaw + turn * e;
    cam.tilt = from.tilt + ((to.tilt ?? from.tilt) - from.tilt) * e;
    cam.zoom = from.zoom + ((to.zoom ?? from.zoom) - from.zoom) * e;
    apply();
    if (k < 1) frame = requestAnimationFrame(step);
    else { cam.yaw = ((cam.yaw % 360) + 360) % 360; apply(); save(); }
  };
  frame = requestAnimationFrame(step);
}

const save = () => local.set('c2x2.cam', JSON.stringify({ on: cam.on, yaw: Math.round(cam.yaw), tilt: Math.round(cam.tilt), zoom: +cam.zoom.toFixed(2) }));

export function setMode(on) {
  cam.on = on;
  board.classList.toggle('d3', on);
  stage.classList.toggle('d3', on);
  document.body.classList.toggle('is3d', on);
  $('b3d').classList.toggle('on', on);
  $('b3d').setAttribute('aria-pressed', String(on));
  if (!on) { cancelAnimationFrame(frame); cam.savedTilt = cam.tilt; cam.savedZoom = cam.zoom; board.style.transform = ''; } else {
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

  // слои, которые дают доске толщину
  board.insertAdjacentHTML('beforeend', `<div class="slab">${Array.from({ length: 8 }, (_, i) =>
    `<u style="transform:translateZ(${-(i + 1) * 2}px);--k:${i}"><i></i><i></i></u>`).join('')}</div>`);

  $('b3d').onclick = () => setMode(!cam.on);
  $('bFull').onclick = toggleFull;
  $('bRotL').onclick = () => fly({ yaw: Math.round((cam.yaw - 90) / 90) * 90 });
  $('bRotR').onclick = () => fly({ yaw: Math.round((cam.yaw + 90) / 90) * 90 });
  $('bHome').onclick = () => fly({ ...HOME });
  document.addEventListener('fullscreenchange', () => setFull(fullscreenOn()));
  document.addEventListener('webkitfullscreenchange', () => setFull(fullscreenOn()));
  addEventListener('keydown', (e) => {
    if (!cam.on || e.target.closest?.('input,dialog')) return;
    const k = e.key;
    if (k === 'ArrowLeft') cam.yaw -= 10;
    else if (k === 'ArrowRight') cam.yaw += 10;
    else if (k === 'ArrowUp') cam.tilt = clamp(cam.tilt + 5, TILT);
    else if (k === 'ArrowDown') cam.tilt = clamp(cam.tilt - 5, TILT);
    else if (k === '+' || k === '=') cam.zoom = clamp(cam.zoom * 1.1, ZOOM);
    else if (k === '-') cam.zoom = clamp(cam.zoom / 1.1, ZOOM);
    else return;
    e.preventDefault();
    apply();
    save();
  });

  // жесты: один палец крутит, два пальца и колесо приближают
  const pointers = new Map();
  let pinch = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (!cam.on || e.target.closest('#cam,#veil,button')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (pointers.size === 1) cam.dragged = false;
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); cam.dragged = true; }
    cancelAnimationFrame(frame);
  });
  stage.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !cam.on) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) cam.zoom = clamp(cam.zoom * (d / pinch), ZOOM);
      pinch = d;
    } else {
      if (!cam.dragged && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 8) return;
      if (!cam.dragged) stage.setPointerCapture?.(e.pointerId);
      cam.dragged = true;
      cam.yaw += dx * 0.45;
      cam.tilt = clamp(cam.tilt - dy * 0.35, TILT);
    }
    apply();
  });
  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    pinch = 0;
    if (!pointers.size) { save(); setTimeout(() => { cam.dragged = false; }, 0); }
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('wheel', (e) => {
    if (!cam.on) return;
    e.preventDefault();
    cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * 0.0015), ZOOM);
    apply();
    save();
  }, { passive: false });

  if (saved.on) setMode(true);
  else apply();
}
