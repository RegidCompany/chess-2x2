// Общение напарников: что выбирает друг, метки на доске и реакции.
import { EMOTES } from '../core/config.js';
import { isSquare } from '../core/rules.js';
import { app, now, shown } from '../store.js';
import { sfx } from '../ui/audio.js';
import { floatEmote } from '../ui/effects.js';

let lastSelAt = 0;
let lastOut = '';
const limiter = {};
const allow = (key, ms) => {
  if (now() - (limiter[key] || 0) < ms) return false;
  limiter[key] = now();
  return true;
};

/** Показываем напарнику выбранную фигуру и клетку, над которой она «висит». */
export function shareSelection(over = null) {
  if (!app.net) return;
  const s = shown();
  const body = { gid: s.gid, n: s.n, sq: app.sel, over: app.sel ? over : null };
  const key = JSON.stringify(body);
  if (key === lastOut) return;
  lastOut = key;
  app.net.send({ t: 'sel', ...body, k: now() }, { all: false });
}

export function sendPing(r, c) {
  if (!app.net || !allow('ping', 700)) return;
  app.net.send({ t: 'ping', sq: [r, c] });
  app.view.ping(r, c, app.me ? 'Y' : 'R');
  sfx.ping();
}

export function sendEmote(i) {
  if (!app.net || !allow('emote', 900)) return;
  app.net.send({ t: 'emote', i });
  floatEmote(EMOTES[i], 'Вы', true);
}

/** true, если сообщение было «социальным» и уже обработано. */
export function receiveSocial(m) {
  if (m.t === 'sel') {
    if (m.k > lastSelAt || lastSelAt - m.k > 5000) { // старые пакеты отбрасываем
      lastSelAt = m.k;
      app.partner = isSquare(m.sq)
        ? { gid: m.gid, n: m.n, sq: m.sq, over: isSquare(m.over) ? m.over : null }
        : null;
      app.render();
    }
    return true;
  }
  if (m.t === 'ping') {
    if (isSquare(m.sq) && allow('pingIn', 400)) {
      app.view.ping(m.sq[0], m.sq[1], app.me ? 'R' : 'Y');
      sfx.ping();
    }
    return true;
  }
  if (m.t === 'emote') {
    if (Number.isInteger(m.i) && EMOTES[m.i] && allow('emoteIn', 500)) {
      floatEmote(EMOTES[m.i], app.S.names[1 - app.me], false);
      sfx.ping();
    }
    return true;
  }
  return false;
}
