// The fork's own updater (electron/fork.mjs, branch fork-build only): souldew's release first, the fork's on top once it
// has caught up – and the updater stays in souldew's own release, which knows nothing of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as F from '../electron/fork.mjs';
import { sha256File } from '../electron/update-core.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REPO = 'HerobrineTV/souldew';
const SHA = 'a'.repeat(64);
const rel = (version, build, over = {}, asset = {}) => {
  const tag_name = F.forkTag(version, build);
  const name = F.forkAssetName(version, build);
  return { tag_name, draft: false, body: 'notes', assets: [{ name, state: 'uploaded', size: 10, digest: `sha256:${SHA}`, browser_download_url: `https://github.com/${REPO}/releases/download/${tag_name}/${name}`, ...asset }], ...over };
};

test('what comes next: the fork once it has caught up, souldew’s own release until then', () => {
  const next = (i, main, fork) => F.nextUpdate({ installed: { version: i[0], build: i[1] }, main: main && { version: main }, fork: fork && { version: fork[0], build: fork[1] } });
  assert.equal(next(['3.3.4', 1], '3.3.4', ['3.3.4', 1]), null, 'all up to date');
  assert.equal(next(['3.3.4', 1], '3.3.5', ['3.3.4', 1]), 'main', 'souldew is ahead of the fork');
  assert.equal(next(['3.3.4', 1], '3.3.5', ['3.3.4', 2]), 'main', 'a newer fork build of an old version doesn’t count');
  assert.equal(next(['3.3.5', 0], '3.3.5', ['3.3.4', 2]), null, 'souldew’s own release: waits, never goes back');
  assert.equal(next(['3.3.5', 0], '3.3.5', ['3.3.5', 1]), 'fork', 'the fork has caught up: on top');
  assert.equal(next(['3.3.4', 1], '3.3.5', ['3.3.5', 1]), 'fork', 'caught up already: holds souldew’s release');
  assert.equal(next(['3.3.4', 1], '3.3.4', ['3.3.4', 2]), 'fork', 'a new build of the same version');
  assert.equal(next(['3.3.5', 0], '3.3.6', ['3.3.5', 1]), 'main');
  assert.equal(next(['3.3.4', 1], '3.3.5', null), 'main', 'no fork release at all');
  assert.equal(next(['3.3.4', 1], null, null), null);
});

test('the fork’s newest release: only its own tags and installer, with GitHub’s SHA-256', () => {
  const pick = (...r) => F.newestForkRelease(r, REPO);
  const best = pick(rel('3.3.4', 9), rel('3.3.10', 1), rel('3.3.10', 2), rel('3.3.9', 30));
  assert.deepEqual([best.version, best.build, best.asset.sha256], ['3.3.10', 2, SHA]);
  assert.equal(pick(rel('3.3.4', 1, { draft: true })), null);
  assert.equal(pick(rel('3.3.4', 1, { tag_name: 'v3.3.4' })), null);
  assert.equal(pick(rel('3.3.4', 1, {}, { digest: null })), null, 'nothing to check it against');
  assert.equal(pick(rel('3.3.4', 1, {}, { browser_download_url: 'https://example.com/x.exe' })), null);
  assert.equal(pick(rel('3.3.4', 1, {}, { state: 'starter' })), null, 'still uploading');
  assert.equal(F.newestForkRelease({ message: 'rate limited' }, REPO), null);
});

test('the fork’s releases can’t be read: an error – not “the fork is behind”', async () => {
  await assert.rejects(F.fetchForkRelease(REPO, { fetchImpl: async () => new Response('{}', { status: 403 }) }), { code: 'HTTP' });
  const r = await F.fetchForkRelease(REPO, { fetchImpl: async () => Response.json([rel('3.3.4', 1)]) });
  assert.equal(r.build, 1);
});

test('the settings: Windows x64 only', () => {
  const { updates } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const win = { platform: 'win32', arch: 'x64' };
  assert.deepEqual(F.forkConfig(updates, ROOT, win), { repo: REPO, build: updates.fork.build });
  assert.ok(updates.fork.build >= 1);
  assert.equal(F.forkConfig(updates, ROOT, { platform: 'darwin', arch: 'arm64' }), null);
  assert.equal(F.forkConfig({}, ROOT, win), null);
});

test('main.mjs still has the one place the overlay changes', () => {
  assert.equal(readFileSync(join(ROOT, 'electron', 'main.mjs'), 'utf8').split(F.ANCHOR).length, 2);
});

// The helper as the app starts it, with a stand-in for souldew's installer (a .cmd that puts "the new version" in place)
for (const [name, main, patched] of [
  ['souldew’s release gets the updater, and a second one gets it from there again', `import { setupUpdater } ${F.ANCHOR};\n// ü\n`, true],
  ['a main.mjs that looks different stays as it is', 'import { setupUpdater } from "./other.mjs";\n', false],
]) {
  test(name, { skip: process.platform !== 'win32' }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sd fork-'));
    try {
      const installDir = join(dir, 'in stall');
      const app = join(installDir, 'resources', 'app');
      const release = join(dir, 'release');
      mkdirSync(join(release, 'electron'), { recursive: true });
      writeFileSync(join(release, 'electron', 'main.mjs'), main);
      const installer = join(dir, 'setup.cmd');
      writeFileSync(installer, `@echo off\r\nrmdir /s /q "${app}" 2>nul\r\nxcopy /e /i /q /y "${release}" "${app}" >nul\r\nexit /b 0\r\n`);
      const run = async (root, sha256) => {
        // (kept outside the install folder, which the installer empties – as in the app: its copy is made before)
        const child = F.launchMainInstaller({ installer, sha256, installDir, root, workDir: dir, log: join(dir, 'log.txt'), relaunch: false, spawnImpl: (c, a, o) => spawn(c, a, { ...o, detached: false }) });
        child.ref();
        await new Promise((r) => child.once('exit', r));
        return readFileSync(join(dir, 'log.txt'), 'utf8').trim().split('\n').at(-1);
      };
      const sha = await sha256File(installer);
      assert.match(await run(ROOT, '0'.repeat(64)), /failed: the installer changed/);
      assert.equal(existsSync(app), false, 'not run');
      const said = await run(ROOT, sha);
      const now = () => readFileSync(join(app, 'electron', 'main.mjs'), 'utf8');
      if (!patched) {
        assert.match(said, /looks different/);
        assert.equal(now(), main);
        assert.equal(existsSync(join(app, 'fork')), false);
        return;
      }
      for (let i = 0; i < 2; i++) {
        assert.match(i ? await run(join(app, 'fork'), sha) : said, /put in/);
        assert.equal(now(), main.replace(F.ANCHOR, F.PATCHED));
        const f = join(app, 'fork');
        const { forkConfig } = await import(pathToFileURL(join(f, 'electron', 'fork.mjs')).href);
        const { updates } = JSON.parse(readFileSync(join(f, 'package.json'), 'utf8'));
        assert.deepEqual(forkConfig(updates, f, { platform: 'win32', arch: 'x64' }), { repo: REPO, build: 0 }, 'souldew’s own release: any fork build is newer');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });
}

test('the overlay is complete: nothing in it imports a file that isn’t', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-overlay-'));
  try {
    F.stageOverlay(ROOT, dir);
    for (const f of F.OVERLAY_FILES.filter((x) => x.endsWith('.mjs'))) {
      for (const [, spec] of readFileSync(join(dir, f), 'utf8').matchAll(/from '(\.[^']+)'/g)) {
        if (`from '${spec}'` === F.ANCHOR || `from '${spec}'` === F.PATCHED) continue; // (fork.mjs names them as texts)
        assert.ok(existsSync(join(dir, f, '..', spec)), `${f} → ${spec}`);
      }
    }
    cpSync(dir, `${dir}-2`, { recursive: true });
    F.stageOverlay(`${dir}-2`, dir);
  } finally {
    for (const d of [dir, `${dir}-2`]) rmSync(d, { recursive: true, force: true });
  }
});
