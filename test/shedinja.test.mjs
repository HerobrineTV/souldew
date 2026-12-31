// Shedinja: Nincada evolving into Ninjask leaves a copy of it as Shedinja – the same PID (and encryption constant), the
// same trainer, the same place and level it was met at (shared/live/shedinja.mjs). The readers took the pair for a
// misread and read no team at all while both were in it (Gen 3–5, and the 3DS games – reported in Ultra Sun/Ultra Moon),
// and the tracker took whichever came first for Nincada's encounter. The copy is a Pokémon of its own, and no catch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../', import.meta.url).href;
registerHooks({
  resolve(spec, ctx, next) {
    return spec.startsWith('/shared/') ? next(ROOT + spec.slice(1), ctx) : next(spec, ctx);
  },
});
const { findEntry, readLiveParty, LiveTables } = await import('../shared/live/parse.mjs');
const { encryptPK4 } = await import('../shared/gen4save.mjs');
const { encryptPK6, partyFromRegion, pcFromBytes, pcBytes, BOX_SIZE, SLOT_STRIDE, STATS_OFFSET, PARTY_BYTES } = await import('../shared/live/gen67.mjs');
const { keyShedinjaCopies, shedinjaPair, SHEDINJA } = await import('../shared/live/shedinja.mjs');
const { RunDoc } = await import('../web/lib/doc.mjs');
const R = await import('../web/lib/run.mjs');

const L = (f) => JSON.parse(readFileSync(new URL(`../shared/data/${f}`, import.meta.url)));
const TABLE = L('addresses.json');
const T = new LiveTables({ charsetGen3: L('charset_gen3.json'), gen3Index: L('gen3_index_to_dex.json'), gen4: L('gen4.json') });

// ---- Gen 3 (FireRed) ---------------------------------------------------------------------------------------------

const inv = (charset) => Object.fromEntries(Object.entries(charset.table).map(([k, v]) => [v, parseInt(k, 16)]));
const ORDERS = ['GAEM', 'GAME', 'GEAM', 'GEMA', 'GMAE', 'GMEA', 'AGEM', 'AGME', 'AEGM', 'AEMG', 'AMGE', 'AMEG', 'EGAM', 'EGMA', 'EAGM', 'EAMG', 'EMGA', 'EMAG', 'MGAE', 'MGEA', 'MAGE', 'MAEG', 'MEGA', 'MEAG'];
function pk3({ pid, otId = 0xbeefcafe, internal, nick, level, hp, maxHp, met = 101, metLevel = 5 }) {
  const d = new Uint8Array(100);
  const dv = new DataView(d.buffer);
  dv.setUint32(0, pid, true);
  dv.setUint32(4, otId, true);
  const cs = inv(L('charset_gen3.json'));
  [...nick].forEach((c, i) => (d[8 + i] = cs[c]));
  d[8 + nick.length] = 0xff;
  const order = ORDERS[pid % 24];
  const plain = new Uint8Array(48);
  const pv = new DataView(plain.buffer);
  const at = (ch) => order.indexOf(ch) * 12;
  pv.setUint16(at('G'), internal, true);
  pv.setUint16(at('A'), 33, true);
  plain[at('M') + 1] = met;
  pv.setUint16(at('M') + 2, metLevel, true);
  let sum = 0;
  for (let i = 0; i < 48; i += 2) sum = (sum + pv.getUint16(i, true)) & 0xffff;
  dv.setUint16(28, sum, true);
  const key = (pid ^ otId) >>> 0;
  for (let i = 0; i < 48; i += 4) dv.setUint32(32 + i, (pv.getUint32(i, true) ^ key) >>> 0, true);
  d[84] = level;
  dv.setUint16(86, hp, true);
  dv.setUint16(88, maxHp, true);
  return d;
}
function memory() {
  const blocks = [];
  return {
    write(addr, bytes) { blocks.push({ addr, bytes: Uint8Array.from(bytes) }); },
    read(addr, len) {
      const out = new Uint8Array(len);
      for (const b of blocks) {
        for (let i = 0; i < len; i++) {
          const o = addr + i - b.addr;
          if (o >= 0 && o < b.bytes.length) out[i] = b.bytes[o];
        }
      }
      return out;
    },
  };
}

test('Gen 3 (FireRed): a Ninjask and its Shedinja in the team are read – the Shedinja keyed apart', () => {
  const e = findEntry(TABLE, { platform: 'gba', code: 'BPRE' });
  const m = memory();
  const PID = 0x0badf00d;
  m.write(0x02024029, [3]);
  m.write(0x02024284, [
    ...pk3({ pid: 0x12345677, internal: 4, nick: 'CHAR', level: 22, hp: 50, maxHp: 60 }),
    ...pk3({ pid: PID, internal: 302, nick: 'NINJASK', level: 20, hp: 40, maxHp: 52, met: 103, metLevel: 7 }),
    ...pk3({ pid: PID, internal: 303, nick: 'SHEDINJA', level: 20, hp: 1, maxHp: 1, met: 103, metLevel: 7 }),
  ]);
  const state = {};
  let r = readLiveParty(e, m.read, T, state);
  for (let i = 0; i < 3 && (r?.torn || !r?.party); i++) r = readLiveParty(e, m.read, T, state);
  assert.ok(r?.party, `a team, not ${JSON.stringify(r)}`);
  assert.deepEqual(r.party.map((x) => x.species), [4, 291, 292]);
  const [, nin, shed] = r.party;
  assert.equal(nin.key, `g3-${PID.toString(16).padStart(8, '0')}-beefcafe`, 'the Ninjask keeps Nincada’s key');
  assert.equal(shed.key, `${nin.key}~shedinja`);
  // the same PID with another species and other met data is still a misread (read again)
  const m2 = memory();
  m2.write(0x02024029, [2]);
  m2.write(0x02024284, [
    ...pk3({ pid: PID, internal: 302, nick: 'NINJASK', level: 20, hp: 40, maxHp: 52, met: 103, metLevel: 7 }),
    ...pk3({ pid: PID, internal: 16, nick: 'PIDGEY', level: 20, hp: 40, maxHp: 52, met: 101, metLevel: 3 }),
  ]);
  assert.deepEqual(readLiveParty(e, m2.read, T, {}), { torn: true });
});

// ---- Gen 4 (HeartGold) -------------------------------------------------------------------------------------------

function pk4({ pid, species, level = 25, hp = 50, maxHp = 60, tid = 4242, sid = 777, met = 126, metLevel = 7 }) {
  const d = new Uint8Array(236);
  const dv = new DataView(d.buffer);
  dv.setUint32(0, pid, true);
  dv.setUint16(0x08, species, true);
  dv.setUint16(0x0c, tid, true);
  dv.setUint16(0x0e, sid, true);
  dv.setUint16(0x46, met, true);
  d[0x84] = metLevel;
  d[0x8c] = level;
  dv.setUint16(0x8e, hp, true);
  dv.setUint16(0x90, maxHp, true);
  return encryptPK4(d);
}

test('Gen 4 (HeartGold): with a Ninjask and its Shedinja in the team the team is still read', () => {
  const e = findEntry(TABLE, { platform: 'nds', code: 'IPKE' });
  const m = memory();
  const base = 0x0227c218;
  m.write(0x02111880, [0x18, 0xc2, 0x27, 0x02]);
  const PID = 0x5a5a1234;
  m.write(base + 0xa0, [6, 0, 0, 0, 3, 0, 0, 0,
    ...pk4({ pid: 0x11112222, species: 155 }), ...pk4({ pid: PID, species: 291 }), ...pk4({ pid: PID, species: 292, hp: 1, maxHp: 1 })]);
  const state = {};
  let r = readLiveParty(e, m.read, T, state);
  for (let i = 0; i < 3 && (r?.torn || !r?.party); i++) r = readLiveParty(e, m.read, T, state);
  assert.deepEqual(r.party.map((x) => x.species), [155, 291, 292]);
  assert.deepEqual(r.party.map((x) => x.key).slice(1), ['5a5a1234-4242-777', '5a5a1234-4242-777~shedinja']);
  // the Ninjask put in the PC (not read here): the Shedinja keeps its own key for the session
  m.write(base + 0xa0, [6, 0, 0, 0, 2, 0, 0, 0, ...pk4({ pid: 0x11112222, species: 155 }), ...pk4({ pid: PID, species: 292, hp: 1, maxHp: 1 })]);
  r = readLiveParty(e, m.read, T, state);
  for (let i = 0; i < 3 && (r?.torn || !r?.party); i++) r = readLiveParty(e, m.read, T, state);
  assert.equal(r.party[1].key, '5a5a1234-4242-777~shedinja');
});

// ---- 3DS (Ultra Sun / Ultra Moon) --------------------------------------------------------------------------------

function pk7({ ec = 0x12345678, pid, species, level = 25, hp = 50, maxHp = 60, met = 8 }) {
  const d = new Uint8Array(BOX_SIZE + 0x1c);
  const dv = new DataView(d.buffer);
  dv.setUint32(0, ec, true);
  dv.setUint16(0x08, species, true);
  dv.setUint16(0x0c, 12345, true);
  dv.setUint16(0x0e, 54321, true);
  dv.setUint32(0x18, pid, true);
  dv.setUint16(0x5a, 84, true);
  dv.setUint16(0xda, met, true);
  d[0xdd] = 5;
  d[0xec] = level;
  dv.setUint16(0xf0, hp, true);
  dv.setUint16(0xf2, maxHp, true);
  for (let o = 0xf4; o < 0xfe; o += 2) dv.setUint16(o, 20, true);
  return d;
}
function region(mons) {
  const r = new Uint8Array(PARTY_BYTES);
  mons.forEach((m, i) => {
    const e = encryptPK6(m);
    r.set(e.subarray(0, BOX_SIZE), i * SLOT_STRIDE);
    r.set(e.subarray(BOX_SIZE), i * SLOT_STRIDE + STATS_OFFSET);
  });
  return r;
}

test('3DS (Ultra Sun): a Ninjask and its Shedinja (one PID, one encryption constant) are a team, not a party menu swap', () => {
  const party = partyFromRegion(region([pk7({ ec: 1, pid: 0xaaaa0001, species: 722 }), pk7({ ec: 7, pid: 0xbbbb0002, species: 291 }), pk7({ ec: 7, pid: 0xbbbb0002, species: 292, hp: 1, maxHp: 1 })]), 7);
  assert.deepEqual(party.map((m) => m.species), [722, 291, 292]);
  const keyed = keyShedinjaCopies({ party }, {}).party;
  assert.deepEqual(keyed.map((m) => m.key), ['aaaa0001-12345-54321', 'bbbb0002-12345-54321', 'bbbb0002-12345-54321~shedinja']);
  // the same Pokémon twice (a swap in the party menu) is still turned down
  assert.equal(partyFromRegion(region([pk7({ ec: 7, pid: 0xbbbb0002, species: 291 }), pk7({ ec: 7, pid: 0xbbbb0002, species: 291 })]), 7), null);
});

test('3DS PC: a Ninjask and its Shedinja put in the PC are both read; the run keys the copy apart', () => {
  const pc = new Uint8Array(pcBytes(7));
  const blank = encryptPK6(new Uint8Array(BOX_SIZE)).subarray(0, BOX_SIZE);
  for (let i = 0; i < pc.length / BOX_SIZE; i++) pc.set(blank, i * BOX_SIZE);
  pc.set(encryptPK6(pk7({ ec: 7, pid: 0xbbbb0002, species: 292 }).subarray(0, BOX_SIZE)).subarray(0, BOX_SIZE), 3 * BOX_SIZE);
  pc.set(encryptPK6(pk7({ ec: 7, pid: 0xbbbb0002, species: 291 }).subarray(0, BOX_SIZE)).subarray(0, BOX_SIZE), 4 * BOX_SIZE);
  const mons = pcFromBytes(pc, 7).mons;
  assert.deepEqual(mons.map((m) => m.species), [292, 291], 'the Shedinja first in the PC – the Ninjask isn’t dropped');
  // the run: the PC (as read last) with both under one key – the Ninjask's is Nincada's encounter
  const d = mkDoc();
  const RUN7 = { id: 'us', game: { code: 'USUM', system: '3ds' }, players: { p1: { name: 'Ana' } }, mode: 'nuzlocke' };
  const lead = { key: 'aaaa0001-12345-54321', species: 722, nickname: 'Rowlet', level: 20, hp: 50, maxHp: 50, metLocation: 8, metLevel: 5 };
  R.applySnapshot(d, RUN7, 7, 'p1', { source: 'live', party: [lead] });
  R.applySnapshot(d, RUN7, 7, 'p1', { source: 'live', party: [lead, { ...mons[1], species: 290, level: 19, hp: 40, maxHp: 40 }] });
  const area = Object.entries(d.scan('enc:')).find(([, e]) => e?.key === 'bbbb0002-12345-54321')?.[0];
  assert.ok(area, 'Nincada filed');
  const res = R.applySnapshot(d, RUN7, 7, 'p1', { source: 'live', party: [lead], box: mons });
  assert.equal(d.get(`enc:${area}`).species, 291, 'Ninjask, not Shedinja');
  assert.deepEqual(res.newCatches, []);
});

test('shedinjaPair: only a Shedinja next to the Pokémon it was copied from', () => {
  const nin = { key: 'k', pid: 1, species: 291, metLocation: 5, metLevel: 7 };
  assert.equal(shedinjaPair(nin, { ...nin, species: SHEDINJA }), true);
  assert.equal(shedinjaPair(nin, { ...nin, species: 290 }), false, 'two of the line: a misread');
  assert.equal(shedinjaPair(nin, { ...nin, species: SHEDINJA, metLevel: 9 }), false, 'met elsewhere: a misread');
  assert.equal(shedinjaPair(nin, { ...nin, species: SHEDINJA, key: 'other' }), false);
  assert.equal(shedinjaPair(nin, { ...nin, species: SHEDINJA, isEgg: true }), false);
  // a Shedinja alone (a randomizer's wild one) keeps its key
  const wild = { party: [{ key: 'w', pid: 2, species: SHEDINJA }] };
  assert.equal(keyShedinjaCopies(wild, {}), wild);
});

// ---- the run ------------------------------------------------------------------------------------------------------

const RUN = { id: 'shed', game: { code: 'IPKE', system: 'nds' }, players: { p1: { name: 'Ana' }, p2: { name: 'Ben' } } };
function mkDoc() {
  const d = new RunDoc('t');
  d.by = 'a';
  d._persistSoon = () => {};
  return d;
}
const K = 'feed1234-4242-777';
const nincada = (o = {}) => ({ key: K, species: 290, nickname: 'NINCADA', level: 19, hp: 40, maxHp: 40, metLocation: 160, metLevel: 7, ...o });
const starter = { key: 'cafe0001-4242-777', species: 155, nickname: 'CYNDA', level: 20, hp: 50, maxHp: 50, metLocation: 126, metLevel: 5 };
const apply = (d, party, extra = {}) => R.applySnapshot(d, RUN, 4, 'p1', { source: 'live', party, ...extra });
const nincadaArea = (d) => Object.entries(d.scan('enc:')).find(([k, e]) => k.endsWith(':p1') && e?.key === K)?.[0].replace(/:p1$/, '');

test('the run: a Shedinja copy is no catch, takes no link and its fall is no death – the Ninjask keeps Nincada’s encounter', () => {
  const d = mkDoc();
  d.set('rules', { autoDeath: true });
  apply(d, [starter]);
  apply(d, [starter, nincada()]);
  const area = nincadaArea(d);
  assert.ok(area && area !== 'starter', 'Nincada filed');
  const encs = () => Object.keys(d.scan('enc:')).length;
  const before = encs();
  // it evolves: the Ninjask and the Shedinja copy (keyed apart by the reader)
  const res = apply(d, [starter, nincada({ species: 291, nickname: 'NINJASK', level: 20 }), nincada({ key: `${K}~shedinja`, species: 292, nickname: 'SHEDINJA', level: 20, hp: 1, maxHp: 1 })]);
  assert.equal(d.get(`enc:${area}:p1`).species, 291, 'Nincada evolved into Ninjask');
  assert.equal(d.get(`enc:${area}:p1`).key, K);
  assert.equal(encs(), before, 'no encounter for the Shedinja');
  assert.deepEqual(res.newCatches, []);
  const item = res.inbox.find((x) => x.mon.species === 292);
  assert.ok(item, 'it waits in "From your game"');
  assert.equal(item.reason, 'special');
  assert.equal(item.guess, null, 'not offered for Nincada’s area');
  // the Shedinja falls (1 HP): no death of the area – the Ninjask is alive
  const fell = apply(d, [starter, nincada({ species: 291, nickname: 'NINJASK', level: 20 }), nincada({ key: `${K}~shedinja`, species: 292, nickname: 'SHEDINJA', level: 20, hp: 0, maxHp: 1 })]);
  assert.deepEqual(fell.deaths, []);
  assert.notEqual(R.pairState(d, area).state, 'dead');
  // no "second catch there" in the checks
  assert.ok(!R.checks(d, { ...RUN, mode: 'nuzlocke', players: { p1: { name: 'Ana' } } }, null).some((c) => /second catch/.test(c.text)));
});

test('the run: a Shedinja whose key wasn’t kept apart (a save file, the Ninjask in the PC) never takes over Nincada’s encounter', () => {
  const d = mkDoc();
  d.set('rules', { autoDeath: true });
  apply(d, [starter]);
  apply(d, [starter, nincada({ species: 291, nickname: 'NINJASK', level: 20 })]);
  const area = nincadaArea(d);
  const evolves = () => R.feedList(d, 50).filter((f) => f.type === 'evolve').length;
  const ev = evolves();
  // both with one key in one snapshot (a HeartGold save file): the Ninjask is the encounter's, whatever the order
  d.set('live:p1', { ...R.live(d, 'p1'), at: 0 }); // (no live data lately – the save file counts)
  let res = R.applySnapshot(d, RUN, 4, 'p1', { source: 'save', party: [starter, nincada({ species: 292, nickname: 'SHEDINJA', hp: 1, maxHp: 1 }), nincada({ species: 291, nickname: 'NINJASK', level: 21 })], boxes: [] });
  assert.equal(d.get(`enc:${area}:p1`).species, 291);
  assert.equal(d.get(`enc:${area}:p1`).level, 21);
  assert.ok(res.inbox.some((x) => x.mon.species === 292 && x.reason === 'special'));
  // the Shedinja alone in the team, its Ninjask in a PC that isn't read: no "Ninjask evolved into Shedinja", no death
  res = apply(d, [starter, nincada({ species: 292, nickname: 'SHEDINJA', hp: 0, maxHp: 1 })]);
  assert.equal(d.get(`enc:${area}:p1`).species, 291);
  assert.equal(evolves(), ev);
  assert.deepEqual(res.deaths, []);
  assert.notEqual(R.pairState(d, area).state, 'dead');
});

test('the run: an encounter a Shedinja had taken over before goes back to the Ninjask quietly; a wild Shedinja is a catch', () => {
  const d = mkDoc();
  apply(d, [starter]);
  apply(d, [starter, nincada()]);
  const area = nincadaArea(d);
  d.set(`enc:${area}:p1`, { ...d.get(`enc:${area}:p1`), species: 292 }); // (what an older souldew left)
  const evolves = () => R.feedList(d, 50).filter((f) => f.type === 'evolve').length;
  const ev = evolves();
  apply(d, [starter, nincada({ species: 291, nickname: 'NINJASK', level: 20 }), nincada({ key: `${K}~shedinja`, species: 292, nickname: 'SHEDINJA', hp: 1, maxHp: 1 })]);
  assert.equal(d.get(`enc:${area}:p1`).species, 291);
  assert.equal(evolves(), ev, 'no "Shedinja evolved into Ninjask"');
  // a randomizer's wild Shedinja (a key of its own) is caught like any other Pokémon
  const res = apply(d, [starter, nincada({ species: 291, nickname: 'NINJASK', level: 20 }), { key: 'b0b0b0b0-4242-777', species: 292, nickname: 'SHEDINJA', level: 12, hp: 1, maxHp: 1, metLocation: 177, metLevel: 12 }]);
  assert.equal(res.newCatches.length, 1);
});
