// "Wild … not caught?" offers the area of the battle: in Black/White and Black 2/White 2 the list of places was empty, so
// where nobody had caught anything yet the area had to be typed in by hand – by each player, as areas that never linked.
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

const run = (system, code) => ({ id: 'm1', mode: 'soullink', game: { id: 'g', system, code }, players: { p1: { name: 'Ana' }, p2: { name: 'Ben' } } });
const W2 = run('nds', 'IRDO');
const B2 = { id: 'b2', mode: 'soullink', game: { id: 'pokemon-black-2', system: 'nds', code: 'IREO' }, players: { p1: { name: 'Ana' }, p2: { name: 'Ben' } } };
function mkDoc() {
  const d = new RunDoc('t');
  d.by = 'a';
  d._persistSoon = () => {};
  return d;
}
const names = [];
Object.assign(names, { 1: 'Mystery Zone', 2: 'Faraway Place', 124: 'Route 19', 125: 'Route 20', 126: 'Route 20', 130: 'Floccesy Ranch', 30001: 'Link Trade' });
const HERE = { gen: 5, id: 125, name: 'Route 20' };

test('Black 2/White 2: the battle\'s area is chosen, also where nobody caught anything yet', () => {
  R.setRomPlaces({ gen: 5, names });
  const d = mkDoc();
  const c = R.missedChoices(d, W2, 5, 'p1', HERE);
  assert.equal(c.pick, 'loc:125');
  assert.deepEqual(c.places.map((l) => l.name), ['Route 19', 'Route 20', 'Floccesy Ranch']);
  // both players' misses land in one area
  for (const slot of ['p1', 'p2']) R.markMissed(d, W2, R.areaForPlace(d, W2, 5, HERE, { create: true }), slot, { species: 53 });
  assert.deepEqual(Object.keys(d.scan('area:')), ['m5-125']);
  assert.ok(R.encounter(d, 'm5-125', 'p1') && R.encounter(d, 'm5-125', 'p2'));
  R.setRomPlaces(null);
});

test('the battle\'s area is offered in a game without a list of places, and an open area of the run is chosen as before', () => {
  R.setRomPlaces(null);
  const d = mkDoc();
  const c = R.missedChoices(d, W2, 5, 'p1', HERE);
  assert.deepEqual([c.pick, c.places], ['loc:125', [{ id: 125, name: 'Route 20' }]]);
  R.markMissed(d, W2, R.areaForPlace(d, W2, 5, HERE, { create: true }), 'p2', { species: 1 });
  assert.equal(R.missedChoices(d, W2, 5, 'p1', HERE).pick, 'm5-125');
  assert.equal(R.missedChoices(d, W2, 5, 'p2', HERE).pick, null, 'spent there already: nothing is chosen for them');
  assert.equal(R.missedChoices(d, W2, 5, 'p1', null).pick, 'm5-125', 'place unknown: the first open area');
});

test('a partner answers first: the choice follows the place that became an area', () => {
  R.setRomPlaces({ gen: 5, names });
  const d = mkDoc();
  const at = () => R.missedChoices(d, W2, 5, 'p1', HERE);
  assert.equal(R.stillChosen('loc:125', at(), 5), 'loc:125');
  R.markMissed(d, W2, R.areaForPlace(d, W2, 5, HERE, { create: true }), 'p2', { species: 53 });
  assert.equal(R.stillChosen('loc:125', at(), 5), 'm5-125');
  assert.equal(R.stillChosen('loc:130', at(), 5), 'loc:130', 'one chosen by hand stays');
  assert.equal(R.stillChosen('new', at(), 5), 'new');
  R.setRomPlaces(null);
});

test('a name typed by hand that the run already has is that area', () => {
  const d = mkDoc();
  d.set('area:custom-x', { name: 'Route 20', order: 1 });
  assert.equal(R.areaNamed(d, W2, ' route 20 '), 'custom-x');
  assert.equal(R.areaNamed(d, W2, 'Route 21'), null);
  assert.equal(R.areaNamed(d, W2, ''), null);
  assert.equal(R.missedChoices(d, W2, 5, 'p1', HERE).pick, 'custom-x');
});

test('a typed name is the open area or the place of that name (case and spaces aside) – else null', () => {
  const areas = [{ key: 'm5-30', name: 'Route 4' }, { key: 'custom-x', name: 'Desert Resort' }];
  const places = [{ id: 41, name: 'Castelia City' }];
  assert.equal(R.areaByName('route 4', areas, places), 'm5-30');
  assert.equal(R.areaByName('  Desert   resort ', areas, places), 'custom-x');
  assert.equal(R.areaByName('CASTELIA CITY', areas, places), 'loc:41');
  assert.equal(R.areaByName('Route 5', areas, places), null);
  assert.equal(R.areaByName('   ', areas, places), null);
});

test('Gen 5: no place table – the sign’s place becomes the area a partner’s catch there links to', () => {
  assert.deepEqual(R.locationChoices(B2, 5), [], 'why the prompt had nothing to choose');
  const d = mkDoc();
  const here = { gen: 5, id: 30, name: 'Route 4' };
  assert.equal(R.areaForPlace(d, B2, 5, here), 'm5-30');
  assert.equal(d.get('area:m5-30'), undefined, 'not an area yet');
  // the missed encounter at the sign's place (what MissedPrompt does for it)
  const key = R.areaForPlace(d, B2, 5, here, { create: true });
  R.markMissed(d, B2, key, 'p1', { species: 504, by: 'p1', asked: true });
  assert.equal(d.get('area:m5-30').name, 'Route 4');
  // the partner catches there: the same area
  assert.equal(R.areaForCatch(d, B2, 5, 30, { create: false }), 'm5-30');
});

test('a typed name of a place in the question is that place, the battle’s included', () => {
  R.setRomPlaces(null);
  const c = R.missedChoices(mkDoc(), B2, 5, 'p1', { gen: 5, id: 30, name: 'Route 4' });
  assert.equal(R.areaByName(' route 4', c.areas, c.places), 'loc:30');
  const play = readFileSync(new URL('../web/views/play.mjs', import.meta.url), 'utf8');
  const fn = play.slice(play.indexOf('function MissedPrompt('), play.indexOf('function ScriptBridge('));
  assert.match(fn, /areaByName\(name, areas, places\)/);
  assert.ok(fn.indexOf("if (target !== 'new')") < fn.indexOf('custom-'), 'a custom area only for a name nothing has');
});

// HeartGold/SoulSilver (a curated route list): its areas are built in – no area: entry, no place table –, so the sign's
// place stood a second time under "Other places in the game"; choosing that one marked the area as made just now, and
// cancelling the manual entry then wrote area:<the route's key> = null, which went to the partners too.
const HG = { id: 'hg', mode: 'soullink', game: { id: 'pokemon-heartgold', system: 'nds', code: 'IPKE' }, players: { p1: { name: 'Ana' }, p2: { name: 'Ben' } } };
test('a curated run: the sign’s place is the open area it is, never offered again – and a cancel never takes a route’s area away', () => {
  assert.equal(R.profileOf(HG).curated, true);
  assert.deepEqual(R.locationChoices(HG, 4), [], 'no place table');
  const d = mkDoc();
  const here = { gen: 4, id: 149, name: 'Route 1' };
  const key = R.areaForPlace(d, HG, 4, here, { create: true });
  assert.equal(key, 'route-1', 'the route list’s own area');
  assert.equal(d.get(`area:${key}`), undefined, 'nothing made in the doc – so nothing to take away');
  assert.ok(R.openAreas(d, HG, 'p1').some((a) => a.key === key), 'offered as an open area');
  const play = readFileSync(new URL('../web/views/play.mjs', import.meta.url), 'utf8');
  const c = R.missedChoices(d, HG, 4, 'p1', here);
  assert.deepEqual([c.pick, c.places], ['route-1', []], 'the sign’s place only where areas are made');
  // the manual entry cancelled: an area made for it goes again – only one in the doc, never in a curated run
  const done = play.slice(play.indexOf('const manualDone = () => {'), play.indexOf('const asked = !battle'));
  assert.match(done, /else if \(m\.made && !profileOf\(manifest\)\.curated && doc\.get\(`area:\$\{m\.area\}`, null\)\) doc\.set\(`area:\$\{m\.area\}`, null\);/);
  assert.equal((done.match(/doc\.set\(/g) || []).length, 1);
});
