#!/usr/bin/env node
// The fork's own release (branch fork-build; never part of a pull request to souldewapp/souldew). Installed fork builds
// find it through electron/fork.mjs.
//
//   node scripts/fork-release.mjs             builds the Windows installer as dist/souldew-<version>-fork.<build>-win-x64-setup.exe
//   node scripts/fork-release.mjs --publish   uploads that file as release fork-v<version>-<build> of the fork
//
// Before: merge souldew's new version into main, main into fork-build; updates.fork.build in package.json counts the
// fork's builds of one souldew version (from 1). The tag doesn't start with "v", so release.yml stays out of it.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { forkTag, forkAssetName } from '../electron/fork.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version, updates } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const { repo, build } = updates.fork;
const name = forkAssetName(version, build);
const tag = forkTag(version, build);
const file = join(root, 'dist', name);
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts });
  if (r.error || r.status !== 0) {
    console.error(`${cmd} ${args[0]} failed${r.error ? `: ${r.error.message}` : ''}`);
    process.exit(1);
  }
  return String(r.stdout || '').trim();
};
const git = (...a) => run('git', a, { stdio: ['ignore', 'pipe', 'inherit'] });

if (git('branch', '--show-current') !== 'fork-build') {
  console.error('Only from the branch fork-build.');
  process.exit(1);
}
if (process.argv.includes('--publish')) {
  if (!existsSync(file)) throw new Error(`${file} is missing – build it first`);
  if (git('status', '--porcelain')) throw new Error('uncommitted changes – the release must match a commit');
  const commit = git('rev-parse', 'HEAD');
  const news = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').split(/^## /m).find((x) => x.startsWith(`${version}\n`))?.slice(version.length).trim() || '';
  const notes = `souldew ${version} with the fork's changes (build ${build}): area map, auto-box and partners in Black 2/White 2.\n\n${news}`.slice(0, 19000);
  run('gh', ['release', 'create', tag, file, '--repo', repo, '--target', commit, '--title', `souldew ${version} – Fork ${build}`, '--notes', notes]);
} else {
  for (const s of ['check-pinned-keys.mjs', 'build-ctr.mjs', 'build-native.mjs']) run(process.execPath, [join('scripts', s), ...(s.startsWith('build') ? ['--check'] : [])]);
  run(process.execPath, [join('scripts', 'fetch-jre.mjs'), 'x64']);
  run(process.execPath, [join('node_modules', 'electron-builder', 'cli.js'), '--win', 'nsis', '--x64', '--publish', 'never', `-c.win.artifactName=${name}`],
    { env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
  console.log(file);
}
