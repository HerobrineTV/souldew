// Gen 5 (Black 2): a missed encounter's prompt had no area chosen – Gen 5 has no place table, so the place the sign
// showed wasn't offered – and a name typed instead became an area of its own ("custom-…") that never linked to the
// partner's area of the same place. Now the sign's place is offered first and chosen, and a typed name that is an open
// area's or a place's name is that one.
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

const B2 = { id: 'b2', mode: 'soullink', game: { id: 'pokemon-black-2', system: 'nds', code: 'IREO' }, players: { p1: { name: 'Ana' }, p2: { name: 'Ben' } } };
function mkDoc() {
  const d = new RunDoc('t');
  d.by = 'a';
  d._persistSoon = () => {};
  return d;
}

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

test('the prompt offers and picks the sign’s place, and files a typed name under the area of that name', () => {
  const play = readFileSync(new URL('../web/views/play.mjs', import.meta.url), 'utf8');
  const fn = play.slice(play.indexOf('function MissedPrompt('), play.indexOf('function ScriptBridge('));
  assert.match(fn, /const herePlace = own && hereKey && Number\.isInteger\(here\.id\) && here\.name && !doc\.get\(`area:\$\{hereKey\}`, null\) && !table\.some/);
  assert.match(fn, /const places = herePlace \? \[herePlace, \.\.\.table\] : table;/);
  assert.match(fn, /here && places\.some\(\(l\) => l\.id === here\.id\) \? `loc:\$\{here\.id\}`/);
  assert.match(fn, /const pick = area === 'new' \? areaByName\(name, areas, places\) \|\| 'new' : area;/);
  assert.match(fn, /if \(herePlace && pick === `loc:\$\{herePlace\.id\}`\) \{\s*const had = !!doc\.get\(`area:\$\{hereKey\}`, null\);\s*const key = areaForPlace\(doc, manifest, gen, here, \{ create: true \}\);\s*return \[key, !had && !!doc\.get\(`area:\$\{key\}`, null\)\];/);
  assert.ok(fn.indexOf("if (pick !== 'new')") < fn.indexOf('custom-'), 'a custom area only for a name nothing has');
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
  const fn = play.slice(play.indexOf('function MissedPrompt('), play.indexOf('function ScriptBridge('));
  assert.match(fn, /const own = !profileOf\(manifest\)\.curated;[\s\S]*const herePlace = own && /, 'the sign’s place only where areas are made');
  // the manual entry cancelled: an area made for it goes again – only one in the doc, never in a curated run
  const done = play.slice(play.indexOf('const manualDone = () => {'), play.indexOf('const asked = !battle'));
  assert.match(done, /else if \(m\.made && !profileOf\(manifest\)\.curated && doc\.get\(`area:\$\{m\.area\}`, null\)\) doc\.set\(`area:\$\{m\.area\}`, null\);/);
  assert.equal((done.match(/doc\.set\(/g) || []).length, 1);
});
