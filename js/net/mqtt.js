// Маленький клиент MQTT 3.1.1 поверх WebSocket: только то, что нужно игре (QoS 0).
// Заменяет внешнюю библиотеку (несколько сотен КБ с чужого CDN) и быстро замечает
// «зависшие» соединения: когда сеть молча перестаёт пропускать данные.

const CONNECT_TIMEOUT = 6000;  // столько ждём подключения
const PING_AFTER = 4000;       // после такой тишины спрашиваем сервер «ты тут?»
const PONG_TIMEOUT = 4000;     // нет ответа — соединение мёртвое
const RETRY = [500, 1000, 2000, 4000, 8000];

const enc = new TextEncoder();
const dec = new TextDecoder();

const text = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

export function packet(header, body = []) {
  const length = [];
  let n = body.length;
  do {
    let digit = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) digit |= 128;
    length.push(digit);
  } while (n > 0);
  const out = new Uint8Array(1 + length.length + body.length);
  out[0] = header;
  out.set(length, 1);
  out.set(body, 1 + length.length);
  return out;
}

export function connectPacket(clientId, user, pass, keepAlive = 30) {
  const flags = 0x02 | (user ? 0x80 : 0) | (pass ? 0x40 : 0); // 0x02 = чистая сессия
  return packet(0x10, [
    ...text('MQTT'), 4, flags, keepAlive >> 8, keepAlive & 255, ...text(clientId),
    ...(user ? text(user) : []), ...(pass ? text(pass) : []),
  ]);
}
export const subscribePacket = (topic) => packet(0x82, [0, 1, ...text(topic), 0]);
export function publishPacket(topic, payload) {
  const head = text(topic), data = enc.encode(payload);
  const body = new Uint8Array(head.length + data.length);
  body.set(head);
  body.set(data, head.length);
  return packet(0x30, body);
}
export const PINGREQ = packet(0xc0);
export const DISCONNECT = packet(0xe0);

/** Режет поток байтов на пакеты. Возвращает готовые пакеты и необработанный хвост. */
export function parsePackets(buf) {
  const packets = [];
  let at = 0;
  while (at + 2 <= buf.length) {
    let length = 0, mult = 1, i = at + 1, byte;
    do {
      if (i >= buf.length) return { packets, rest: buf.subarray(at) };
      byte = buf[i++];
      length += (byte & 127) * mult;
      mult *= 128;
      if (mult > 128 ** 4) throw new Error('bad length');
    } while (byte & 128);
    if (i + length > buf.length) break;
    packets.push({ type: buf[at] >> 4, flags: buf[at] & 15, body: buf.subarray(i, i + length) });
    at = i + length;
  }
  return { packets, rest: buf.subarray(at) };
}

export function publishText({ flags, body }) {
  const topicLength = (body[0] << 8) | body[1];
  const skip = (flags >> 1) & 3 ? 2 : 0; // номер пакета есть только при QoS 1 и 2
  return dec.decode(body.subarray(2 + topicLength + skip));
}

/**
 * Одно соединение с сервером. Само переподключается.
 * tick() нужно вызывать примерно дважды в секунду.
 */
export function createConnection({ url, user, pass, inTopic, outTopic, onMessage, onChange, Socket = globalThis.WebSocket, clock = Date.now }) {
  let ws = null;
  let buffer = new Uint8Array(0);
  let openedAt = 0;
  let lastIn = 0;
  let pingAt = 0;      // когда отправили пинг, на который ещё нет ответа
  let retryAt = 0;
  let failures = 0;
  let closed = false;

  const conn = { state: 'down', rtt: null, drops: 0 };

  const setState = (state) => {
    if (conn.state === state) return;
    conn.state = state;
    onChange(conn);
  };

  function discard() {
    if (!ws) return;
    const old = ws;
    ws = null;
    old.onopen = old.onmessage = old.onclose = old.onerror = null;
    try { old.close(); } catch { /* уже закрыт */ }
  }

  function fail() {
    discard();
    if (conn.state === 'up') conn.drops += 1;
    retryAt = clock() + RETRY[Math.min(failures, RETRY.length - 1)];
    failures += 1;
    setState('down');
  }

  const raw = (data) => { try { ws.send(data); return true; } catch { fail(); return false; } };

  function ping() {
    if (raw(PINGREQ)) pingAt = clock();
  }

  function handle(p) {
    if (p.type === 2) {                 // CONNACK
      if (p.body[1] !== 0) fail();
      else raw(subscribePacket(inTopic));
    } else if (p.type === 9) {          // SUBACK
      if (p.body[2] === 0x80) { fail(); return; }
      failures = 0;
      conn.rtt = null;
      setState('up');
      ping();                           // сразу измеряем задержку
    } else if (p.type === 3) {
      onMessage(publishText(p));
    } else if (p.type === 13 && pingAt) { // PINGRESP
      conn.rtt = clock() - pingAt;
      pingAt = 0;
    }
  }

  function open() {
    if (closed) return;
    discard();
    buffer = new Uint8Array(0);
    pingAt = 0;
    openedAt = clock();
    setState('connecting');
    try { ws = new Socket(url, 'mqtt'); } catch { fail(); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => raw(connectPacket('c2x2' + Math.random().toString(16).slice(2, 14), user, pass));
    ws.onclose = ws.onerror = fail;
    ws.onmessage = (e) => {
      lastIn = clock();
      const chunk = new Uint8Array(e.data);
      const joined = new Uint8Array(buffer.length + chunk.length);
      joined.set(buffer);
      joined.set(chunk, buffer.length);
      try {
        const { packets, rest } = parsePackets(joined);
        buffer = rest.slice();
        for (const p of packets) if (ws) handle(p);
      } catch { fail(); }
    };
  }

  conn.tick = () => {
    if (closed) return;
    const t = clock();
    if (conn.state === 'down') { if (t >= retryAt) open(); return; }
    if (conn.state === 'connecting') { if (t - openedAt > CONNECT_TIMEOUT) fail(); return; }
    if (pingAt && lastIn > pingAt && t - pingAt > PONG_TIMEOUT) pingAt = 0; // данные идут, значит живы
    if (pingAt) { if (t - pingAt > PONG_TIMEOUT) fail(); } else if (t - lastIn > PING_AFTER) ping();
  };

  /** Вернулись в игру или сменилась сеть: проверяем соединение немедленно. */
  conn.wake = (reset = false) => {
    if (closed) return;
    if (reset || conn.state === 'down') { failures = 0; open(); } else if (conn.state === 'up' && !pingAt) ping();
  };

  conn.send = (payload) => conn.state === 'up' && raw(publishPacket(outTopic, payload));

  conn.close = () => {
    closed = true;
    if (ws && conn.state === 'up') raw(DISCONNECT);
    discard();
    conn.state = 'down';
  };

  return conn;
}
