// A blank window mid-game (reported on Discord): the window's page process had ended and nothing brought it back. Now
// the shell logs it in the data folder (logs/window.log, in "Save diagnostics"), reloads the window – the address keeps
// the route, so the Play page starts the game again from its save – and asks the player instead of reloading in a loop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { windowLogFile, appendWindowLog, readWindowLog, goneRecord, reloadPolicy, MAX_RELOADS } from '../electron/rendergone.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('reloads at most a few times a minute, then asks; a clean exit or quitting never reloads', () => {
  const p = reloadPolicy({ max: 3, windowMs: 60_000 });
  const crash = { reason: 'crashed', exitCode: 11 };
  assert.equal(p.decide({ reason: 'clean-exit', exitCode: 0 }, { now: 0 }), 'ignore');
  assert.equal(p.decide(crash, { now: 0, quitting: true }), 'ignore');
  assert.deepEqual([0, 10_000, 20_000].map((now) => p.decide(crash, { now })), ['reload', 'reload', 'reload']);
  assert.equal(p.decide({ reason: 'oom', exitCode: -1 }, { now: 30_000 }), 'ask', 'a page that keeps crashing doesn’t loop');
  assert.equal(p.decide(crash, { now: 61_000 }), 'reload', 'a minute later the oldest no longer counts');
  p.reset();
  assert.equal(p.decide(crash, { now: 62_000 }), 'reload');
  assert.equal(reloadPolicy().decide(crash) === 'reload' && MAX_RELOADS >= 2, true);
});

test('the log lives in the data folder, survives a restart and gives back the last records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sls-gone-'));
  try {
    const file = windowLogFile(dir);
    assert.equal(file, join(dir, 'logs', 'window.log'));
    assert.deepEqual(readWindowLog(file), []);
    for (let i = 0; i < 7; i++) appendWindowLog(goneRecord({ reason: 'crashed', exitCode: i }, 'reload', Date.UTC(2026, 11, 31, 12, 0, i)), file);
    writeFileSync(file, `${readFileSync(file, 'utf8')}not json\n`);
    const last = readWindowLog(file, 5);
    assert.equal(last.length, 4, 'a broken line is skipped');
    assert.deepEqual(last.at(-1), { at: '2026-12-31T12:00:06.000Z', reason: 'crashed', exitCode: 6, action: 'reload' });
    // rotated when big, never throws
    writeFileSync(file, 'x'.repeat(300 * 1024));
    appendWindowLog(goneRecord({ reason: 'oom', exitCode: null }, 'ask'), file);
    assert.ok(existsSync(`${file}.1`));
    assert.equal(readWindowLog(file)[0].reason, 'oom');
    appendWindowLog({ a: 1 }, join(file, 'cannot', 'be', 'here')); // (a file as a folder: no throw)
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the shell handles render-process-gone: logs, reloads, asks after too many – and the diagnostics carry it', () => {
  const main = read('electron/main.mjs');
  assert.match(main, /win\.webContents\.on\('render-process-gone', \(e, details\) => onPageGone\(win\.webContents, details\)\)/);
  const fn = main.slice(main.indexOf('function onPageGone('), main.indexOf('let win = null;'));
  assert.match(fn, /appendWindowLog\(goneRecord\(details, action\), WINDOW_LOG\)/);
  assert.match(fn, /wc\.reload\(\)/);
  assert.match(fn, /dialog\.showMessageBox\(win, \{[\s\S]*app\.windowLoopTitle/);
  assert.match(main, /const WINDOW_LOG = windowLogFile\(app\.getPath\('userData'\)\)/, 'the data folder, as players.log');
  assert.match(main, /processesGone: goneLog\.slice\(\), windowGone: readWindowLog\(WINDOW_LOG, 5\)/);
  assert.match(read('electron/preload.cjs'), /windowRecovered: \(\) => ipcRenderer\.invoke\('window-recovered'\)/);
  assert.match(read('web/app.mjs'), /window\.sls\.windowRecovered\(\)\.then\(\(r\) => \{\s*if \(!r\) return;\s*toast\(/);
  assert.match(read('web/lib/ui.mjs'), /gpu\?\.windowGone/);
});
