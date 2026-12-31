// #126 (a German HeartGold): a stale read of the game – an older copy of the save the reader took for a moment – must
// not move the run backwards. The team switched every few seconds between the real one and an older save's: the level
// cap went 60 ↔ 42 and "Porygon evolved into Porygon2" came again with every switch. Badges never go down in a game,
// and a Pokémon never turns back into what it evolved from.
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

const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  if (!String(url).startsWith('/shared/')) throw new Error('offline');
  const body = readFileSync(new URL('..' + url, import.meta.url), 'utf8');
  return { ok: true, headers: { get: () => 'application/json' }, json: async () => JSON.parse(body) };
};
try {
  await D.loadData();
} finally {
  globalThis.fetch = realFetch;
}

const HG = { id: 'run126', game: { code: 'IPKD', system: 'nds' } };
const SOLO = { ...HG, mode: 'nuzlocke', name: 'Nuzlocke', players: { p1: { name: 'Lou' } } };

function mkDoc(rules) {
  const d = new RunDoc('t');
  d.by = 'a';
  d._persistSoon = () => {};
  if (rules) d.set('rules', rules);
  return d;
}
const porygon = (o = {}) => ({ key: 'pz', species: 137, nickname: 'PORYGON', level: 40, hp: 90, maxHp: 90, metLocation: 126, metLevel: 20, ...o });
const evolves = (d) => R.feedList(d, 50).filter((f) => f.type === 'evolve').length;

test('#126: an older read of the team never "evolves" a Pokémon back – nor again into what it is', () => {
  const d = mkDoc();
  const snap = (m, badges) => R.applySnapshot(d, SOLO, 4, 'p1', { source: 'live', party: [m], badges });
  snap(porygon(), 6);
  const found = Object.entries(d.scan('enc:')).find(([, e]) => e?.key === 'pz');
  const area = found && `enc:${found[0]}`;
  assert.ok(area, 'filed');
  snap(porygon({ species: 233, nickname: 'PORYGON2', level: 42 }), 6);
  assert.equal(evolves(d), 1, 'Porygon evolved into Porygon2');
  assert.equal(d.get(area).species, 233);
  // the reader takes an older copy of the save for a poll, then the game as it is – back and forth
  for (let i = 0; i < 4; i++) {
    snap(porygon({ level: 41 }), 6);
    assert.equal(d.get(area).species, 233, 'Porygon2 stays Porygon2');
    snap(porygon({ species: 233, nickname: 'PORYGON2', level: 42 }), 6);
  }
  assert.equal(evolves(d), 1, 'one "evolved" line, not one per switch');
  // a real evolution after that still counts (Porygon2 → Porygon-Z)
  snap(porygon({ species: 474, nickname: 'PORYGON-Z', level: 43 }), 6);
  assert.equal(evolves(d), 2);
  assert.equal(d.get(area).species, 474);
  // the run's own evolution data (a randomizer's) where it is there
  const rd = { preEvolutions: (id) => (id === 474 ? [16] : []), familyRoot: (id) => id };
  R.applySnapshot(d, SOLO, 4, 'p1', { source: 'live', party: [porygon({ species: 16, level: 43 })], badges: 6 }, { rd });
  assert.equal(d.get(area).species, 474, 'what it evolved from in this run');
  assert.equal(evolves(d), 2);
});

test('#126: the level cap goes by the most badges seen – an older read with fewer doesn’t move it back', () => {
  const d = mkDoc({ levelCaps: 'warn' });
  const snap = (badges) => R.applySnapshot(d, SOLO, 4, 'p1', { source: 'live', party: [porygon({ species: 233 })], badges });
  snap(7);
  snap(8);
  const cap = R.levelCap(d, SOLO, 'p1').cap;
  for (let i = 0; i < 3; i++) {
    snap(6);
    assert.equal(R.levelCap(d, SOLO, 'p1').cap, cap, 'the cap of 8 badges');
    snap(8);
    assert.equal(R.levelCap(d, SOLO, 'p1').cap, cap);
  }
  assert.equal(R.feedList(d, 50).filter((f) => f.type === 'badge').length, 1, 'badge 8 announced once');
  assert.equal(R.badgesOf({ badges: 6, badgesBest: 8 }), 8);
  assert.equal(R.badgesOf({ badges: 3 }), 3);
  assert.equal(R.badgesOf(null), undefined);
  assert.equal(R.badgesOf({}), undefined, 'none read yet');
});

test('#126: an imported save is where the player stands – its fewer badges are the cap’s, not the most seen before', () => {
  const d = mkDoc({ levelCaps: 'warn' });
  R.applySnapshot(d, SOLO, 4, 'p1', { source: 'live', party: [porygon()], badges: 5 });
  const five = R.levelCap(d, SOLO, 'p1').cap;
  R.markSaveImport(d, 'p1');
  R.applySnapshot(d, SOLO, 4, 'p1', { source: 'live', party: [porygon()], badges: 2 });
  assert.equal(R.badgesOf(R.live(d, 'p1')), 2);
  assert.ok(R.levelCap(d, SOLO, 'p1').cap < five);
});
