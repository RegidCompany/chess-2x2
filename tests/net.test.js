import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, applyMove } from '../js/core/rules.js';
import { packState, unpackState } from '../js/net/wire.js';
import { packet, connectPacket, subscribePacket, publishPacket, publishText, parsePackets, createConnection, PINGREQ } from '../js/net/mqtt.js';

test('пакеты MQTT собираются по спецификации', () => {
  assert.deepEqual([...connectPacket('ab', '', '', 30)], [0x10, 14, 0, 4, 77, 81, 84, 84, 4, 2, 0, 30, 0, 2, 97, 98]);
  assert.deepEqual([...connectPacket('a', 'u', 'p')].slice(7, 10), [84, 4, 0xc2]);
  assert.deepEqual([...subscribePacket('t')], [0x82, 6, 0, 1, 0, 1, 116, 0]);
  assert.deepEqual([...publishPacket('t', 'hi')], [0x30, 5, 0, 1, 116, 104, 105]);
  assert.deepEqual([...PINGREQ], [0xc0, 0]);
  assert.deepEqual([...packet(0x30, new Uint8Array(321))].slice(0, 3), [0x30, 0xc1, 0x02]);
});

test('поток разбирается при любой нарезке на куски', () => {
  const long = 'щ'.repeat(3000);
  const all = new Uint8Array([...publishPacket('c/1', long), ...packet(0xd0), ...publishPacket('c/1', 'ok')]);
  for (const step of [1, 7, 1000, all.length]) {
    let rest = new Uint8Array(0);
    const got = [];
    for (let i = 0; i < all.length; i += step) {
      const r = parsePackets(new Uint8Array([...rest, ...all.subarray(i, i + step)]));
      rest = r.rest.slice();
      got.push(...r.packets);
    }
    assert.equal(got.length, 3);
    assert.equal(publishText(got[0]), long);
    assert.equal(got[1].type, 13);
    assert.equal(publishText(got[2]), 'ok');
  }
});

/** Поддельный сокет и часы, чтобы проверить переподключение. */
function fake() {
  let t = 1000;
  const sockets = [];
  class Socket {
    constructor(url, protocol) { this.url = url; this.protocol = protocol; this.sent = []; sockets.push(this); }
    send(d) { this.sent.push(d); }
    close() { this.closed = true; }
    reply(...bytes) { this.onmessage({ data: new Uint8Array(bytes).buffer }); }
  }
  const states = [];
  const conn = createConnection({ url: 'wss://x', inTopic: 'i', outTopic: 'o', Socket, clock: () => t, onMessage: () => {}, onChange: (c) => states.push(c.state) });
  const wait = (ms) => { for (let i = 0; i < ms; i += 500) { t += 500; conn.tick(); } };
  const accept = (s) => { s.onopen(); s.reply(0x20, 2, 0, 0); s.reply(0x90, 3, 0, 1, 0); s.reply(0xd0, 0); };
  return { conn, sockets, states, wait, accept };
}

test('подключение: CONNECT, подписка, готовность', () => {
  const f = fake();
  f.conn.tick();
  assert.equal(f.sockets[0].protocol, 'mqtt');
  assert.equal(f.conn.send('рано'), false);
  f.accept(f.sockets[0]);
  assert.equal(f.conn.state, 'up');
  assert.deepEqual(f.sockets[0].sent.map((p) => p[0] >> 4), [1, 8, 12]);
  assert.ok(f.conn.send('привет'));
});

test('зависшее соединение заменяется новым', () => {
  const f = fake();
  f.conn.tick();
  f.accept(f.sockets[0]);
  f.wait(10000); // сервер молчит, на пинг не отвечает
  assert.ok(f.sockets[0].closed);
  assert.ok(f.sockets.length >= 2);
  f.accept(f.sockets.at(-1));
  assert.equal(f.conn.state, 'up');
  assert.equal(f.conn.drops, 1);
});

test('живое соединение не рвётся, зависшее подключение обрывается по таймауту', () => {
  const f = fake();
  f.conn.tick();
  f.accept(f.sockets[0]);
  for (let i = 0; i < 20; i++) { f.wait(2000); f.sockets[0].reply(0xd0, 0); }
  assert.equal(f.sockets.length, 1);
  const g = fake();
  g.conn.tick();
  g.wait(7000);
  assert.ok(g.sockets[0].closed);
});

test('позиция сжимается без потерь и помещается в ~1,5 КБ', () => {
  const s = createState();
  s.phase = 'play';
  for (const [a, b] of [[[12, 6], [10, 6]], [[6, 1], [6, 3]], [[1, 6], [3, 6]], [[6, 12], [6, 10]], [[10, 6], [9, 6]]]) assert.ok(applyMove(s, a, b));
  s.b[9][6].s = 1;
  const wire = JSON.parse(JSON.stringify(packState(s)));
  const back = unpackState(wire);
  assert.deepEqual(back.b, s.b);
  assert.equal(back.log.length, 4);
  assert.ok(JSON.stringify(wire).length < 1800, `размер ${JSON.stringify(wire).length}`);
  assert.equal(unpackState({ ...wire, p: '1RZ5' }), null);
  assert.equal(unpackState({ ...wire, p: '1RP999' }), null);
});
