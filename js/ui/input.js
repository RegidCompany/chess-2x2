// Управление: нажатие, перетаскивание, метки.
import { TEAM } from '../core/config.js';
import { targets as actionTargets, attacks } from '../core/rules.js';
import { app, isMyTurn } from '../store.js';
import { hostMove } from '../net/host.js';
import { guestMove } from '../net/guest.js';
import { shareSelection, sendPing } from '../net/social.js';
import { setPingMode, setBombMode } from './hud.js';
import { cam } from './camera.js';

const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
const isTarget = (sq) => !!sq && app.targets.some((t) => t.r === sq[0] && t.c === sq[1]);

export function clearSelection() {
  app.sel = null;
  app.targets = [];
}

function select(sq) {
  const b = app.S.b, [r, c] = sq, p = b[r][c];
  app.sel = sq;
  app.targets = actionTargets(app.S, r, c).map(({ r: y, c: x, kind }) => {
    const q = b[y][x];
    let risk = false;
    if (kind === 'm' && app.settings.hints && !q?.s) { // пробуем ход и смотрим, побьют ли там фигуру
      b[y][x] = p; b[r][c] = null;
      risk = attacks(b, 1 - TEAM[p.c]).has(y * b.length + x);
      b[r][c] = p; b[y][x] = q;
    }
    return { r: y, c: x, capture: !!q, shot: kind === 's', risk };
  });
}

function makeMove(to, from = app.sel) {
  clearSelection();
  shareSelection();
  if (app.me === 0) hostMove(from, to);
  else guestMove(from, to);
}

export function bindInput(root) {
  let press = null;
  const mine = (sq) => {
    const p = sq && app.S.b[sq[0]][sq[1]];
    return !!p && p.c === 'RBYG'[app.S.turn];
  };

  root.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const sq = app.view.cellAt(e.clientX, e.clientY);
    if (sq && e.pointerType !== 'touch') sendPing(...sq);
  });

  /** Нажатие на клетку: выбрать фигуру, сходить, поставить метку. Возвращает true, если фигуру взяли. */
  function tap(sq, e, hold) {
    if (app.pingMode) { sendPing(...sq); setPingMode(false); return false; }
    if (!isMyTurn()) return false;
    if (app.bombMode) { setBombMode(false); clearSelection(); makeMove(sq, null); app.render(); return false; }
    if (app.sel && isTarget(sq)) { makeMove(sq); return false; }
    let picked = false;
    if (mine(sq)) {
      if (hold) {
        press = { sq, x: e.clientX, y: e.clientY, drag: false, again: same(app.sel, sq) };
        root.setPointerCapture(e.pointerId);
      } else if (same(app.sel, sq)) clearSelection(); else { select(sq); picked = true; }
      if (hold) select(sq);
    } else clearSelection();
    shareSelection();
    app.render();
    return picked;
  }

  // в 3D экран крутят пальцем, поэтому действие выполняется при отпускании, если палец не двигался
  let touch = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    if (cam.on) { touch = { x: e.clientX, y: e.clientY }; return; }
    const sq = app.view.cellAt(e.clientX, e.clientY);
    if (sq) tap(sq, e, true);
  });

  root.addEventListener('pointermove', (e) => {
    if (cam.on) return;
    if (!app.sel || !isMyTurn()) return;
    const over = app.view.cellAt(e.clientX, e.clientY);
    if (press) {
      if (!press.drag && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) return;
      press.drag = true;
      app.view.drag(press.sq, e.clientX, e.clientY);
    }
    shareSelection(isTarget(over) ? over : null);
  });

  root.addEventListener('pointerup', (e) => {
    if (cam.on) {
      const t = touch;
      touch = null;
      if (!t || cam.dragged || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8) return;
      const sq = app.view.cellAt(e.clientX, e.clientY);
      if (sq) tap(sq, e, false);
      return;
    }
    if (!press) return;
    const { sq, drag, again } = press;
    press = null;
    const over = app.view.cellAt(e.clientX, e.clientY);
    if (drag) {
      const ok = isMyTurn() && same(app.sel, sq) && isTarget(over);
      app.view.endDrag(ok);
      if (ok) { makeMove(over); return; }
    } else if (again) clearSelection();
    shareSelection();
    app.render();
  });

  root.addEventListener('pointercancel', () => {
    touch = null;
    app.view.endDrag(false);
    press = null;
  });
}
