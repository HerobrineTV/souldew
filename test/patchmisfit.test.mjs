// A ROM hack's patch on the wrong copy of the game (Boundless Black 2 on a Black ROM): the play view showed EmulatorJS'
// "Network Error" over souldew's own words, the fast player fell back to the browser player (which got the same answer),
// and the message didn't say which copy the patch wants. Now the server names the expected CRC32 (and the game), the
// fast player says it without a fallback, and the browser player's own error text stays empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, crc32Hex } from '../shared/checksum.mjs';

const DATA = mkdtempSync(join(tmpdir(), 'sls-misfit-'));
process.env.SLS_DATA_DIR = DATA;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { preparePatchedRom, expectedBaseCrc } = await import('../server/lib/roms.mjs');
const { serverErrorText } = await import('../web/lib/errors.mjs');
const { romMisfit } = await import('../web/lib/startfail.mjs');
test.after(() => rmSync(DATA, { recursive: true, force: true }));

const LIB = join(DATA, 'Library');
mkdirSync(LIB, { recursive: true });
const rom = join(LIB, 'Pokemon Black.nds');
const romBytes = Buffer.alloc(0x4000, 0);
for (let i = 0x200; i < romBytes.length; i++) romBytes[i] = (i * 7) & 0xff;
writeFileSync(rom, romBytes);

/** A BPS patch for a 16-byte source with CRC32 `src`: it never fits the ROM above. */
function bps(src) {
  const enc = (n) => { const b = []; for (;;) { const x = n & 0x7f; n >>= 7; if (!n) { b.push(0x80 | x); break; } b.push(x); n--; } return b; };
  const body = Buffer.from([0x42, 0x50, 0x53, 0x31, ...enc(16), ...enc(16), ...enc(0)]);
  const crcs = Buffer.alloc(12);
  crcs.writeUInt32LE(src, 0);
  const out = Buffer.concat([body, crcs]);
  out.writeUInt32LE(crc32(out.subarray(0, out.length - 4)) >>> 0, out.length - 4);
  return out;
}
/** The start of an xdelta patch whose app header names `source` (xdelta3: "target//source/"), then a broken window. */
function xdelta(source) {
  const app = Buffer.from(`hack.nds//${source}/`);
  return Buffer.from([0xd6, 0xc3, 0xc4, 0x00, 0x04, app.length, ...app, 0x01, 0x7f]);
}

test('a BPS patch for another copy: 422 patchNoFit with the CRC32 it wants and the one the file has', () => {
  const p = join(LIB, 'other-copy.bps');
  writeFileSync(p, bps(0xd4427fd1));
  assert.throws(() => preparePatchedRom(rom, p), (e) => e.status === 422 && e.code === 'patchNoFit'
    && e.vars.expected === 'D4427FD1' && e.vars.found === crc32Hex(romBytes) && /Black Version 2/.test(e.vars.game || '')
    && /BPS/.test(e.vars.detail) && /made for CRC32 D4427FD1/.test(e.message));
});

test('an xdelta patch: the catalog hack by its file name, else the No-Intro name it was made from', () => {
  const p = xdelta('whatever.nds');
  assert.deepEqual(expectedBaseCrc(p, 'dl/Boundless Black 2 v1.0.8.xdelta'), { crc: 'D4427FD1', game: 'Pokémon Black Version 2 (USA, Europe)' });
  assert.equal(expectedBaseCrc(xdelta('Pokemon - Black Version (USA, Europe) (NDSi Enhanced).nds'), 'x.xdelta')?.crc, '4F6E5580');
  assert.equal(expectedBaseCrc(xdelta('Pokemon - Black Version 2 (USA, Europe).nds'), 'x.xdelta')?.crc, 'D4427FD1');
  assert.equal(expectedBaseCrc(xdelta('my black.nds'), 'x.xdelta'), null, 'nothing says: no guess');
  const f = join(LIB, 'Boundless Black 2.xdelta');
  writeFileSync(f, p);
  assert.throws(() => preparePatchedRom(rom, f), (e) => e.code === 'patchNoFit' && e.vars.expected === 'D4427FD1');
});

test('the page names the copy the patch wants – and still words an answer without it (an older server)', () => {
  const said = serverErrorText({ code: 'patchNoFit', vars: { detail: 'x', expected: 'D4427FD1', found: '4F6E5580', game: 'Pokémon Black Version 2 (USA, Europe)' } }, 422);
  assert.match(said, /made for Pokémon Black Version 2 \(USA, Europe\) with CRC32 D4427FD1, this file has 4F6E5580/);
  assert.match(serverErrorText({ code: 'patchNoFit', vars: { detail: 'x', expected: 'D4427FD1', found: '4F6E5580' } }, 422), /made for the copy with CRC32 D4427FD1/);
  assert.match(serverErrorText({ code: 'patchNoFit', vars: { detail: 'xdelta: bad' } }, 422), /doesn’t fit this game file \(xdelta: bad\)/);
  const en = JSON.parse(readFileSync(join(ROOT, 'web/i18n/en.json'), 'utf8'));
  for (const lang of ['de', 'es', 'fr', 'it']) {
    const L = JSON.parse(readFileSync(join(ROOT, `web/i18n/${lang}.json`), 'utf8'));
    for (const k of ['err.patchNoFitCrc', 'err.patchNoFitAnyGame']) assert.ok(en[k] && L[k] && L[k] !== en[k], `${lang}: ${k}`);
    assert.match(L['err.patchNoFitCrc'], /\{game\}.*\{expected\}.*\{found\}/s, lang);
  }
});

test('no "Network Error" under the play view’s message, and no fallback to the browser player for a misfit patch', () => {
  const player = readFileSync(join(ROOT, 'web/player.html'), 'utf8');
  assert.match(player, /return startGameError\.call\(this, romFailure \? '' : message\);/);
  assert.ok(romMisfit('patchNoFit') && romMisfit('wrongBaseRom') && romMisfit('patchResult'));
  assert.ok(!romMisfit('romNotFound') && !romMisfit(undefined));
  const native = readFileSync(join(ROOT, 'web/lib/nativeplayer.mjs'), 'utf8');
  assert.match(native, /if \(!res\.ok && romMisfit\(j\?\.code\)\) return misfit\(j, res\.status\);\n\s*if \(!res\.ok\) return fail\(/);
  const misfit = native.slice(native.indexOf('function misfit('), native.indexOf('function startLinked('));
  assert.match(misfit, /type: 'emu-failed'/);
  assert.doesNotMatch(misfit, /emu-native-failed|fail\(/, 'the play view keeps the fast player – no switch to the browser player');
});
