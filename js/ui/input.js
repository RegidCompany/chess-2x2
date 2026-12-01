// Управление: нажатие, перетаскивание, метки.
import { TEAM } from '../core/config.js';
import { moves, attacks } from '../core/rules.js';
import { app, isMyTurn } from '../store.js';
import { hostMove } from '../net/host.js';
import { guestMove } from '../net/guest.js';
import { shareSelection, sendPing } from '../net/social.js';
import { setPingMode } from './hud.js';

const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
const isTarget = (sq) => !!sq && app.targets.some((t) => t.r === sq[0] && t.c === sq[1]);

export function clearSelection() {
  app.sel = null;
  app.targets = [];
}

function select(sq) {
  const b = app.S.b, [r, c] = sq, p = b[r][c];
  app.sel = sq;
  app.targets = moves(b, r, c).map(([y, x]) => {
    const q = b[y][x];
    let risk = false;
    if (app.settings.hints && !q?.s) { // пробуем ход и смотрим, побьют ли там фигуру
      b[y][x] = p; b[r][c] = null;
      risk = attacks(b, 1 - TEAM[p.c]).has(y * b.length + x);
      b[r][c] = p; b[y][x] = q;
    }
    return { r: y, c: x, capture: !!q, risk };
  });
}

function makeMove(to) {
  const from = app.sel;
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

  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const sq = app.view.cellAt(e.clientX, e.clientY);
    if (!sq) return;
    if (app.pingMode) { sendPing(...sq); setPingMode(false); return; }
    if (!isMyTurn()) return;
    if (app.sel && isTarget(sq)) { makeMove(sq); return; }
    if (mine(sq)) {
      press = { sq, x: e.clientX, y: e.clientY, drag: false, again: same(app.sel, sq) };
      root.setPointerCapture(e.pointerId);
      select(sq);
    } else clearSelection();
    shareSelection();
    app.render();
  });

  root.addEventListener('pointermove', (e) => {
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
    if (!press) return;
    const { sq, drag, again } = press;
    press = null;
    const over = app.view.cellAt(e.clientX, e.clientY);
    if (drag) {
      const ok = isMyTurn() && same(app.sel, sq) && isTarget(over);
      app.view.endDrag(sq, e.clientX, e.clientY, ok);
      if (ok) { makeMove(over); return; }
    } else if (again) clearSelection();
    shareSelection();
    app.render();
  });

  root.addEventListener('pointercancel', () => {
    if (press) app.view.endDrag(press.sq, 0, 0, false);
    press = null;
  });
}
