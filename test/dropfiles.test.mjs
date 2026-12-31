// A drop on the Library with no files in it (dragged out of a zip window, from Discord or a browser) said "Nothing added"
// without a reason; a dropped folder couldn't be read. web/lib/dropfiles.mjs tells them apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { takeDrop, emptyDrop, folderFiles, addable, ADD_EXTS } from '../web/lib/dropfiles.mjs';

const file = (name) => ({ name, type: '', size: 1 });
/** A FileSystemEntry tree like Chromium's (readEntries hands out batches, then an empty one). */
function dir(name, children, batch = 2) {
  return {
    name, isDirectory: true, isFile: false,
    createReader() {
      let at = 0;
      return { readEntries(ok) { const b = children.slice(at, at + batch); at += b.length; setTimeout(() => ok(b), 0); } };
    },
  };
}
const fentry = (name) => ({ name, isDirectory: false, isFile: true, file: (ok) => ok(file(name)) });
const item = (entry, f = null) => ({ kind: 'file', webkitGetAsEntry: () => entry, getAsFile: () => f });

test('an empty drop (a zip window, Discord, a browser link) is told apart from files and folders', () => {
  const link = { items: [{ kind: 'string', webkitGetAsEntry: () => null, getAsFile: () => null }], files: [] };
  assert.equal(emptyDrop(takeDrop(link)), true);
  assert.equal(emptyDrop(takeDrop({ items: [], files: [] })), true);
  assert.equal(emptyDrop(takeDrop(null)), true);
  const one = takeDrop({ items: [item(fentry('Emerald.gba'), file('Emerald.gba'))], files: [file('Emerald.gba')] });
  assert.deepEqual(one.files.map((f) => f.name), ['Emerald.gba']);
  assert.equal(one.folders.length, 0);
  const folder = takeDrop({ items: [item(dir('Hacks', []), file('Hacks'))], files: [file('Hacks')] });
  assert.equal(folder.files.length, 0, 'the folder itself is no file to upload');
  assert.equal(folder.folders.length, 1);
  assert.equal(emptyDrop(folder), false);
});

test('a dropped folder: its game and patch files, in folders below too – nothing else, within limits', async () => {
  const tree = dir('Pokemon', [
    fentry('readme.txt'), fentry('Black 2.nds'), fentry('._Black 2.nds'),
    dir('hacks', [fentry('Boundless.xdelta'), fentry('cover.png'), dir('deeper', [fentry('x.bps')])]),
    dir('__MACOSX', [fentry('Black 2.nds')]),
  ]);
  assert.deepEqual((await folderFiles([tree])).map((f) => f.name), ['Black 2.nds', 'Boundless.xdelta', 'x.bps']);
  assert.deepEqual((await folderFiles([tree], { maxDepth: 2 })).map((f) => f.name), ['Black 2.nds', 'Boundless.xdelta']);
  assert.equal((await folderFiles([tree], { maxFiles: 1 })).length, 1);
  assert.ok(addable('a.GBA') && addable('b.3ds') && !addable('gba') && !addable('x.7z'));
});

test('the Library drop zone reads the drop at once and explains an empty one; "Add files" offers the same types', () => {
  const lib = readFileSync(new URL('../web/views/library.mjs', import.meta.url), 'utf8');
  const drop = lib.slice(lib.indexOf('onDrop=${async (e) => {'), lib.indexOf('<${Icon} name="library"'));
  assert.ok(drop.indexOf('takeDrop(e.dataTransfer)') < drop.search(/= await /), 'before the first await');
  assert.match(drop, /if \(emptyDrop\(drop\)\) \{[\s\S]*?t\('lib\.dropEmpty'/);
  assert.match(drop, /uploadFiles\(\[\.\.\.drop\.files, \.\.\.await folderFiles\(drop\.folders\)\]\)/);
  assert.match(lib, /input\.accept = ADD_EXTS\.map/);
  assert.equal(ADD_EXTS.length, 19);
  for (const lang of ['de', 'es', 'fr', 'it']) {
    const L = JSON.parse(readFileSync(new URL(`../web/i18n/${lang}.json`, import.meta.url), 'utf8'));
    assert.ok(L['lib.dropEmpty'] && L['lib.dropEmptyText'], lang);
  }
});
