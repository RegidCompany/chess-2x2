// Связь с напарником через несколько серверов сразу.
//  • Важные сообщения идут по всем серверам, чтобы дошли наверняка.
//  • Частые «я здесь» идут по двум лучшим, изредка по всем: так меньше трафика.
//  • Дубли отбрасываются по номеру сообщения.
import { BROKERS } from '../core/config.js';
import { createConnection } from './mqtt.js';

const FRESH = 7000; // сервер «рабочий», если напарник недавно слышался через него

export function createNet({ code, me, ident, onMessage, onChange }) {
  const seen = new Set();
  const outTopic = `c2x2/${code}${me ? '/g' : '/h'}`;
  const inTopic = `c2x2/${code}${me ? '/h' : '/g'}`;
  let routed = 0;

  const links = BROKERS.map((server) => {
    const link = { name: server.name, heard: 0, wins: 0 };
    link.conn = createConnection({
      url: server.url, user: server.user, pass: server.pass, inTopic, outTopic,
      onChange: (conn) => { if (conn.state === 'up') onChange(link); else onChange(); },
      onMessage: (data) => {
        let m;
        try { m = JSON.parse(data); } catch { return; }
        if (!m || typeof m.id !== 'string') return;
        link.heard = Date.now();
        if (seen.has(m.id)) return;     // уже пришло по более быстрому серверу
        seen.add(m.id);
        if (seen.size > 600) seen.delete(seen.values().next().value);
        link.wins = link.wins * 0.9 + 1;
        for (const other of links) if (other !== link) other.wins *= 0.9;
        try { onMessage(m); } catch (e) { console.error(e); }
      },
    });
    return link;
  });

  const tick = () => links.forEach((l) => l.conn.tick());
  tick();
  const timer = setInterval(tick, 500);
  const ready = () => links.filter((l) => l.conn.state === 'up');

  return {
    up: () => ready().length > 0,
    count: () => ready().length,
    total: links.length,
    /** all = true — по всем серверам, иначе по двум лучшим; via — только по одному. */
    send(msg, { all = true, via = null } = {}) {
      const data = JSON.stringify({ ...msg, ...ident, id: Math.random().toString(36).slice(2, 10) });
      let targets = ready();
      if (via) targets = [via];
      else if (!all) {
        const best = targets.filter((l) => Date.now() - l.heard < FRESH).sort((a, b) => b.wins - a.wins).slice(0, 2);
        routed += 1;
        if (best.length && routed % 4 !== 0) targets = best;
      }
      for (const l of targets) l.conn.send(data);
    },
    /** Для окна «Связь». */
    status: () => links.map((l) => ({
      name: l.name, state: l.conn.state, rtt: l.conn.rtt,
      partner: Date.now() - l.heard < FRESH,
    })),
    wake: (reset) => links.forEach((l) => l.conn.wake(reset)),
    close: () => { clearInterval(timer); links.forEach((l) => l.conn.close()); },
  };
}
