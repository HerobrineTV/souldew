// Radical Red, Unbound (Complete FireRed Upgrade): a mint, the nature changer or an Ability Capsule give a Pokémon a new
// PID – and its key (g3-<PID>-<OTID>) with it. The encounter lost its Pokémon: the SoulLink partner's no longer followed
// it, and its death was never seen. The same Pokémon is followed under its new key – only when nothing else can be it.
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
const { RunDoc } = await import('../web/lib/doc.mjs');
const R = await import('../web/lib/run.mjs');
const D = await import('../web/lib/data.mjs');
// (the catalog: which hacks are Complete FireRed Upgrade ones)
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const path = String(url) === '/api/catalog' ? '/shared/data/catalog.json' : String(url);
  if (!path.startsWith('/shared/')) throw new Error('offline');
  const body = readFileSync(new URL('..' + path, import.meta.url), 'utf8');
  return { ok: true, headers: { get: () => 'application/json' }, json: async () => JSON.parse(body) };
};
try {
  await D.loadData();
} finally {
  globalThis.fetch = realFetch;
}

const RR = { id: 'rr', mode: 'soullink', game: { code: 'BPRE', system: 'gba', hackId: 'radical-red' }, players: { p1: { name: 'Ana' }, p2: { name: 'Ben' } } };
function mkDoc(rules = { autoDeath: true }) {
  const d = new RunDoc('t');
  d.by = 'a';
  d._persistSoon = () => {};
  d.set('rules', rules);
  return d;
}
const OT = 'beefcafe';
const mon = (pid, o = {}) => ({ key: `g3-${pid}-${OT}`, pid: parseInt(pid, 16), species: 4, nickname: 'EMBER', level: 14, hp: 40, maxHp: 40, metLocation: 88, metLevel: 5, ...o });
const bulba = mon('0000b001', { species: 1, nickname: 'BULBA', metLocation: 89, metLevel: 3 });
const apply = (d, party, o = {}, slot = 'p1') => R.applySnapshot(d, o.manifest || RR, 3, slot, { source: 'live', party, boxes: o.boxes ?? null, ...(o.box ? { box: o.box } : {}) }, o.opts);
const areaOf = (d, key, slot = 'p1') => Object.entries(d.scan('enc:')).find(([k, e]) => k.endsWith(`:${slot}`) && e?.key === key)?.[0].replace(`:${slot}`, '');

/** A run with p1's Charmander filed (the starter) and Bulbasaur, p2's partners; → { d, area } (Charmander's). */
function started() {
  const d = mkDoc();
  apply(d, [mon('00001111')]);
  apply(d, [mon('00001111'), bulba]);
  apply(d, [mon('0000c001', { species: 7, nickname: 'SQUIRT' })], {}, 'p2');
  apply(d, [mon('0000c001', { species: 7, nickname: 'SQUIRT' }), mon('0000c002', { species: 16, nickname: 'PIDGEY', metLocation: 89, metLevel: 3 })], {}, 'p2');
  const area = areaOf(d, `g3-00001111-${OT}`);
  assert.ok(area, 'filed');
  return { d, area };
}

test('a mint (a new PID): the encounter follows its Pokémon under the new key – its death counts, for both players', () => {
  const { d, area } = started();
  // the nature changed: the same Charmander with another PID – and, in the same read, nothing else changed
  const res = apply(d, [mon('7777aaaa'), bulba]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-7777aaaa-${OT}`, 'moved to the new key');
  assert.deepEqual(res.newCatches, []);
  assert.equal(res.inbox.length, 0, 'not offered as a new Pokémon');
  assert.equal(Object.keys(d.scan('enc:')).filter((k) => k.endsWith(':p1')).length, 2);
  // an Ability Capsule later: again
  apply(d, [mon('7777bbbb', { level: 15 }), bulba]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-7777bbbb-${OT}`);
  assert.equal(d.get(`enc:${area}:p1`).level, 15);
  // it falls: the death is seen – the link with it
  const fell = apply(d, [mon('7777bbbb', { level: 15, hp: 0 }), bulba]);
  assert.deepEqual(fell.deaths, [area]);
  assert.equal(R.pairState(d, area).state, 'dead');
});

test('a Pokémon set aside or kept as a bonus stays so under its new key', () => {
  const { d } = started();
  const odd = mon('0000d00d', { species: 25, nickname: 'SPARKY', metLocation: 90, metLevel: 9 });
  d.set(`ign:p1:${odd.key}`, { species: 25, reason: 'removed', at: 1 });
  apply(d, [mon('00001111'), bulba, odd]);
  apply(d, [mon('00001111'), bulba, mon('5555eeee', { species: 25, nickname: 'SPARKY', metLocation: 90, metLevel: 9 })]);
  assert.equal(d.get(`ign:p1:${odd.key}`, null), null);
  assert.equal(d.get(`ign:p1:g3-5555eeee-${OT}`)?.reason, 'removed');
});

test('never a guess: a twin in the game, more than one change at once, a Pokémon seen before, other traits, a stale read', () => {
  const twin = mon('0000aaaa'); // (another Charmander, alike in everything the game keeps – untracked, in the PC)
  // a twin in the PC: either could be the one with the new PID
  let { d, area } = started();
  apply(d, [mon('00001111'), bulba], { boxes: [twin] });
  apply(d, [mon('7777aaaa'), bulba], { boxes: [twin] });
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`, 'left alone');
  // two gone at once (and one new)
  ({ d, area } = started());
  apply(d, [mon('7777aaaa')]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`);
  // one gone, two new
  ({ d, area } = started());
  apply(d, [mon('7777aaaa'), bulba, mon('7777cccc', { species: 19, nickname: 'RATTY', metLocation: 91 })]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`);
  // the "new" one was in the PC at the last read (taken out as the other was put in): another Pokémon
  ({ d, area } = started());
  apply(d, [mon('00001111'), bulba], { boxes: [mon('7777aaaa', { level: 9 })] });
  apply(d, [mon('7777aaaa', { level: 9 }), bulba], { boxes: [] });
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`);
  // other traits: met at another level, another nickname, another trainer, another line
  for (const o of [{ metLevel: 6 }, { nickname: 'BLAZE' }, { key: `g3-7777aaaa-0000beef` }, { species: 7 }]) {
    ({ d, area } = started());
    apply(d, [mon('7777aaaa', o), bulba]);
    assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`, JSON.stringify(o));
  }
  // a stale last read (the game paused, a link session): no guess across that
  ({ d, area } = started());
  const now = Date.now;
  try {
    Date.now = () => now() + 60000;
    apply(d, [mon('7777aaaa'), bulba]);
  } finally {
    Date.now = now;
  }
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`);
  // the evolution line counts as the same (evolved in the same read as the mint – the run's data says so)
  ({ d, area } = started());
  const rd = { familyRoot: (id) => (id === 5 ? 4 : id) };
  apply(d, [mon('7777aaaa', { species: 5, nickname: 'EMBER' }), bulba], { opts: { rd } });
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-7777aaaa-${OT}`);
});

test('only Complete FireRed Upgrade hacks roll a PID anew: FireRed itself and other hacks never move a key', () => {
  assert.equal(R.cfruRun(RR), true);
  assert.equal(R.cfruRun({ game: { code: 'BPRE', hackId: 'unbound' } }), true);
  const FR = { ...RR, game: { id: 'pokemon-firered', code: 'BPRE', system: 'gba' } };
  assert.equal(R.cfruRun(FR), false);
  assert.equal(R.cfruRun({ game: { code: 'BPEE', hackId: 'emerald-imperium' } }), false);
  // a FireRed hack not in the catalog whose ROM has an expanded species table (CFRU's): one
  const expanded = { romSpecies: { engine: 'expanded' } };
  assert.equal(R.cfruRun(FR, expanded), true);
  assert.equal(R.cfruRun({ game: { code: 'BPEE' } }, expanded), false, 'pokeemerald-expansion keeps the PID');
  // FireRed: a Pokémon gone and one alike joined – two Pokémon, never the same one
  const d = mkDoc();
  apply(d, [mon('00001111')], { manifest: FR });
  apply(d, [mon('00001111'), bulba], { manifest: FR });
  const area = areaOf(d, `g3-00001111-${OT}`);
  apply(d, [mon('7777aaaa'), bulba], { manifest: FR });
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`, 'left alone');
  // the hack not in the catalog, its ROM an expanded one: followed
  const d2 = mkDoc();
  const opts = { rd: { romSpecies: { engine: 'expanded' } } };
  apply(d2, [mon('00001111')], { manifest: FR, opts });
  apply(d2, [mon('00001111'), bulba], { manifest: FR, opts });
  apply(d2, [mon('7777aaaa'), bulba], { manifest: FR, opts });
  assert.equal(d2.get(`enc:${area}:p1`).key, `g3-7777aaaa-${OT}`);
});

test('the PC not read: a Pokémon read before this session’s last read is never "new" – and a move is taken back once the old key is read again', () => {
  // the twin was in the team earlier this session, then deposited (the PC isn't read): swapped back in for the tracked
  // one between two reads – not a new PID
  const twin = mon('0000aaaa');
  let { d, area } = started();
  apply(d, [mon('00001111'), bulba, twin]);
  apply(d, [mon('00001111'), bulba]);
  apply(d, [twin, bulba]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`, 'left alone');
  // a twin never read before swapped in: taken for the new PID – until the old key turns up again (the PC, a state from
  // before): back to it, and the twin is a Pokémon of its own
  ({ d, area } = started());
  apply(d, [mon('7777aaaa'), bulba]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-7777aaaa-${OT}`);
  const res = apply(d, [mon('00001111'), bulba, mon('7777aaaa')]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`, 'back to the old key');
  assert.ok(res.inbox.some((it) => it.mon.key === `g3-7777aaaa-${OT}`) || Object.values(d.scan('enc:')).some((e) => e?.key === `g3-7777aaaa-${OT}`), 'the twin is a Pokémon of its own');
  // a state from before the mint: the old key alone again – back to it as well
  ({ d, area } = started());
  apply(d, [mon('7777aaaa'), bulba]);
  apply(d, [mon('00001111'), bulba]);
  assert.equal(d.get(`enc:${area}:p1`).key, `g3-00001111-${OT}`);
});

test('Shedinja: Nincada evolving is no new PID – Nincada’s encounter stays with the Ninjask, the copy takes nothing', () => {
  const d = mkDoc();
  apply(d, [mon('00001111')]);
  const nincada = mon('0000ee01', { species: 290, nickname: 'NINCADA', metLocation: 92, metLevel: 8 });
  apply(d, [mon('00001111'), nincada]);
  const area = areaOf(d, nincada.key);
  assert.ok(area);
  const res = apply(d, [mon('00001111'), { ...nincada, species: 291, nickname: 'NINJASK' }, { ...nincada, key: `${nincada.key}~shedinja`, species: 292, nickname: 'SHEDINJA', hp: 1, maxHp: 1 }]);
  assert.equal(d.get(`enc:${area}:p1`).key, nincada.key);
  assert.equal(d.get(`enc:${area}:p1`).species, 291);
  assert.deepEqual(res.newCatches, []);
  // the Ninjask put in a PC that isn't read, the Shedinja's key not kept apart by the reader: still not Nincada's
  apply(d, [mon('00001111'), { ...nincada, species: 292, nickname: 'SHEDINJA', hp: 1, maxHp: 1 }]);
  assert.equal(d.get(`enc:${area}:p1`).species, 291);
  assert.equal(d.get(`enc:${area}:p1`).key, nincada.key);
  // a Ninjask whose PID is rolled anew (a mint) with its Shedinja in the team: moved, the Shedinja's key isn't
  const d2 = mkDoc();
  apply(d2, [mon('00001111')]);
  apply(d2, [mon('00001111'), nincada]);
  const shed = { ...nincada, key: `${nincada.key}~shedinja`, species: 292, nickname: 'SHEDINJA', hp: 1, maxHp: 1 };
  apply(d2, [mon('00001111'), { ...nincada, species: 291, nickname: 'NINJASK' }, shed]);
  apply(d2, [mon('00001111'), { ...nincada, key: `g3-9999abcd-${OT}`, species: 291, nickname: 'NINJASK' }, shed]);
  const a2 = areaOf(d2, `g3-9999abcd-${OT}`);
  assert.ok(a2, 'the Ninjask followed');
  assert.ok(!Object.values(d2.scan('enc:')).some((e) => e?.key === shed.key), 'the Shedinja never filed');
});
