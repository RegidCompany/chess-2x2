// Связь через публичные MQTT-ретрансляторы (без прямых соединений между игроками).
import { BROKERS } from '../core/config.js';

export function createNet({ code, me, ident, onMessage, onChange }) {
  const seen = new Set();
  const outTopic = `c2x2/${code}${me ? '/g' : '/h'}`;
  const inTopic = `c2x2/${code}${me ? '/h' : '/g'}`;

  const clients = BROKERS.map((url) => {
    const c = window.mqtt.connect(url, {
      clientId: 'c2x2_' + Math.random().toString(16).slice(2, 10),
      reconnectPeriod: 2000, connectTimeout: 10000, keepalive: 20,
    });
    c.up = false;
    c.on('connect', () => c.subscribe(inTopic, { qos: 1 }, () => { c.up = true; onChange(); }));
    c.on('close', () => { c.up = false; });
    c.on('error', () => {});
    c.on('message', (_, buf) => {
      let m;
      try { m = JSON.parse(buf.toString()); } catch { return; }
      // одно и то же сообщение приходит с нескольких серверов, берём первое
      if (!m || !m.id || seen.has(m.id)) return;
      seen.add(m.id);
      if (seen.size > 600) seen.delete(seen.values().next().value);
      try { onMessage(m); } catch (e) { console.error(e); }
    });
    return c;
  });

  return {
    up: () => clients.some((c) => c.up),
    count: () => clients.filter((c) => c.up).length,
    send(msg, qos = 1) {
      const data = JSON.stringify({ ...msg, ...ident, id: Math.random().toString(36).slice(2, 10) });
      for (const c of clients) if (c.up) { try { c.publish(outTopic, data, { qos }); } catch { /* переподключится */ } }
    },
    revive() { for (const c of clients) if (!c.up && c.reconnect) { try { c.reconnect(); } catch { /* уже подключается */ } } },
  };
}
