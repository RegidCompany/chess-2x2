// Визуальные эффекты: осколки, всплывающий текст, тряска, конфетти, реакции.
import { N, COLORS } from '../core/config.js';
import { icon } from './icons.js';

// общий характер движения: те же значения, что в css/base.css
export const EASE = 'cubic-bezier(.2,.8,.2,1)';

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function spawn(layer, className, keyframes, timing, setup) {
  const el = document.createElement('div');
  el.className = className;
  setup?.(el);
  layer.appendChild(el);
  const anim = el.animate(keyframes, { fill: 'forwards', ...timing });
  const remove = () => el.remove();
  anim.onfinish = remove;
  setTimeout(remove, timing.duration + (timing.delay || 0) + 1000); // на случай фоновой вкладки
  return el;
}

const at = (el, x, y) => { el.style.left = `${((x + 0.5) / N) * 100}%`; el.style.top = `${((y + 0.5) / N) * 100}%`; };

/** x, y — колонка и строка на экране. */
export function burst(layer, x, y, color, count = 16, power = 1) {
  if (calm()) return;
  const cell = layer.clientWidth / N;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
    const dist = cell * (0.6 + Math.random() * 1.3) * power;
    const dx = Math.cos(angle) * dist, dy = Math.sin(angle) * dist;
    spawn(layer, 'spark', [
      { transform: 'translate(-50%,-50%) scale(1) rotate(0deg)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy + cell * 0.5}px)) scale(0.2) rotate(${dx * 6}deg)`, opacity: 0 },
    ], { duration: 450 + Math.random() * 400, easing: 'cubic-bezier(.1,.7,.4,1)' }, (el) => {
      at(el, x, y);
      el.style.background = color;
    });
  }
}

export function ring(layer, x, y, color, size = 3) {
  spawn(layer, 'ring', [
    { transform: 'translate(-50%,-50%) scale(0.3)', opacity: 1 },
    { transform: `translate(-50%,-50%) scale(${size})`, opacity: 0 },
  ], { duration: 600, easing: EASE }, (el) => { at(el, x, y); el.style.borderColor = color; });
}

export function floatText(layer, x, y, text, color = '#fff', iconName = '') {
  spawn(layer, 'float', [
    { transform: 'translate(-50%,-50%) scale(0.6)', opacity: 0 },
    { transform: 'translate(-50%,-130%) scale(1.1)', opacity: 1, offset: 0.25 },
    { transform: 'translate(-50%,-250%) scale(1)', opacity: 0 },
  ], { duration: 1300, easing: EASE }, (el) => {
    at(el, x, y);
    el.textContent = text;
    el.style.color = color;
    if (iconName) el.insertAdjacentHTML('afterbegin', icon(iconName));
  });
}

export function shake(el, power = 1) {
  if (calm()) return;
  const k = 6 * power;
  el.animate([
    { transform: 'translate(0,0)' }, { transform: `translate(${-k}px,${k / 2}px)` },
    { transform: `translate(${k}px,${-k / 2}px)` }, { transform: `translate(${-k / 2}px,${-k / 3}px)` },
    { transform: `translate(${k / 3}px,${k / 3}px)` }, { transform: 'translate(0,0)' },
  ], { duration: 380 });
}

export function toast(text) {
  const box = document.getElementById('toasts');
  while (box.children.length > 2) box.firstChild.remove();
  spawn(box, 'toast', [
    { transform: 'translateY(-14px) scale(.9)', opacity: 0 },
    { transform: 'none', opacity: 1, offset: 0.1 },
    { transform: 'none', opacity: 1, offset: 0.85 },
    { transform: 'translateY(-10px)', opacity: 0 },
  ], { duration: 2300 }, (el) => { el.textContent = text; });
}

export function floatEmote(emoji, name, mine) {
  const drift = (Math.random() - 0.5) * 60;
  spawn(document.body, 'emote', [
    { transform: 'translate(-50%,0) scale(.3)', opacity: 0 },
    { transform: 'translate(-50%,-60px) scale(1.25)', opacity: 1, offset: 0.2 },
    { transform: `translate(calc(-50% + ${drift}px),-240px) scale(1)`, opacity: 0 },
  ], { duration: 2000, easing: EASE }, (el) => {
    const big = document.createElement('span');
    big.textContent = emoji;
    const who = document.createElement('small');
    who.textContent = name;
    el.append(big, who);
    el.style.left = mine ? '30%' : '70%';
  });
}

export function confetti() {
  if (calm()) return;
  const colors = Object.values(COLORS);
  for (let i = 0; i < 90; i++) {
    const drift = (Math.random() - 0.5) * 200;
    spawn(document.body, 'confetti', [
      { transform: 'translate(0,-20px) rotate(0deg)', opacity: 1 },
      { transform: `translate(${drift}px, 105vh) rotate(${Math.random() * 900}deg)`, opacity: 0.8 },
    ], { duration: 1800 + Math.random() * 1600, delay: Math.random() * 700, easing: 'cubic-bezier(.3,.1,.6,1)' }, (el) => {
      el.style.left = `${Math.random() * 100}%`;
      el.style.background = colors[i % colors.length];
    });
  }
}

/** Пуля или ракета летит от одной клетки к другой (координаты на экране). */
export function shoot(layer, from, to, kind, ms) {
  if (calm()) return;
  const cell = layer.clientWidth / N;
  const dx = (to[0] - from[0]) * cell, dy = (to[1] - from[1]) * cell;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  spawn(layer, `proj ${kind}`, [
    { transform: `translate(-50%,-50%) rotate(${ang}deg)`, opacity: 1 },
    { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${ang}deg)`, opacity: 1 },
  ], { duration: ms, easing: 'cubic-bezier(.3,0,.7,.7)' }, (el) => at(el, from[0], from[1]));
  if (kind === 'rocket') {            // дымный след
    const steps = Math.max(2, Math.floor(ms / 40));
    for (let i = 1; i < steps; i++) {
      setTimeout(() => {
        const k = i / steps;
        burst(layer, from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, '#c9c9c9', 2, 0.25);
      }, (ms * i) / steps);
    }
  }
}

/** Взрыв: вспышка, кольцо, осколки. size — радиус в клетках. */
export function blast(layer, x, y, size = 1.5) {
  spawn(layer, 'flash', [
    { transform: 'translate(-50%,-50%) scale(.2)', opacity: 1 },
    { transform: `translate(-50%,-50%) scale(${size * 1.6})`, opacity: 0 },
  ], { duration: 520, easing: EASE }, (el) => at(el, x, y));
  ring(layer, x, y, '#ffb347', size * 2.2);
  burst(layer, x, y, '#ff9d3d', Math.round(10 + size * 8), size * 0.9);
  burst(layer, x, y, '#fff3b0', 8, size * 0.5);
}
