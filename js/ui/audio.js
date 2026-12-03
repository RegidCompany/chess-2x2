// Звуки синтезируются прямо в браузере, файлы не нужны.
import { app } from '../store.js';

let ctx = null;
function audio() {
  if (!app.settings.snd) return null;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}
// браузер разрешает звук только после касания
addEventListener('pointerdown', () => audio(), { once: true });

function tone(freq, dur, { type = 'triangle', vol = 0.08, at = 0, to = null } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur);
}

function noise(dur, vol = 0.15, freq = 1200) {
  const a = audio();
  if (!a) return;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf;
  f.type = 'lowpass';
  f.frequency.value = freq;
  g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start();
}

const seq = (notes, step, opts) => notes.forEach((f, i) => tone(f, step * 2, { ...opts, at: i * step }));

export const sfx = {
  lift: () => tone(300, 0.1, { vol: 0.03, to: 520, type: 'sine' }),
  move: () => { noise(0.07, 0.2, 900); tone(190, 0.1, { vol: 0.06 }); },
  capture: () => { noise(0.28, 0.35, 2200); tone(150, 0.25, { type: 'sawtooth', vol: 0.06, to: 50 }); },
  shield: () => { tone(880, 0.35, { type: 'square', vol: 0.04, to: 440 }); tone(1320, 0.25, { vol: 0.05 }); },
  pistol: () => { noise(0.09, 0.3, 3500); tone(900, 0.08, { type: 'square', vol: 0.04, to: 200 }); },
  rocket: () => { noise(0.5, 0.2, 700); tone(180, 0.5, { type: 'sawtooth', vol: 0.04, to: 520 }); },
  boom: () => { noise(0.6, 0.5, 900); tone(90, 0.5, { type: 'sawtooth', vol: 0.12, to: 30 }); },
  thud: () => { noise(0.1, 0.25, 400); tone(110, 0.15, { vol: 0.1, to: 60 }); },
  bonus: () => seq([660, 880, 1175, 1568], 0.07, { type: 'sine', vol: 0.07 }),
  promote: () => seq([523, 659, 784, 1047], 0.09, { vol: 0.08 }),
  turn: () => seq([660, 990], 0.09, { vol: 0.06 }),
  ping: () => tone(1050, 0.18, { type: 'sine', vol: 0.07, to: 700 }),
  win: () => seq([523, 659, 784, 1047, 784, 1047], 0.13, { vol: 0.09 }),
  lose: () => seq([392, 330, 262, 196], 0.18, { type: 'sine', vol: 0.09 }),
};

export function buzz(ms) {
  if (app.settings.snd && navigator.userActivation?.hasBeenActive !== false) { try { navigator.vibrate?.(ms); } catch { /* не поддерживается */ } }
}
