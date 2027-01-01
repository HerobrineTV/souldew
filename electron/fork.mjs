// Only in the fork's own builds (branch fork-build – never part of a pull request to souldewapp/souldew).
//
// Where updates come from here: souldew's own releases first, and the fork's release on top as soon as it has caught up.
//   - The fork has a release for the newest souldew version (or souldew has nothing newer): that one is installed – it
//     holds all of that souldew version already.
//   - souldew is newer than the fork: souldew's own release is installed. It knows nothing of the fork, so this updater
//     is put into it afterwards (resources/app/fork, main.mjs imports it from there); once the fork's release for that
//     version is out, it is offered and replaces everything again.
// Windows only: the fork builds no other platform; there souldew's own updates go on as always.
//
// souldew's feed stays signature-checked. The fork's releases are trusted as GitHub serves them over HTTPS: the
// SHA-256 is the one GitHub computed for the uploaded file.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { compareVersions, MAX_UPDATE_SIZE } from '../shared/update.mjs';
import { fetchChecked } from './update-core.mjs';

const TAG = /^fork-v(\d+\.\d+\.\d+)-(\d{1,6})$/;
const MARKER = 'OVERLAY'; // in the copy put into souldew's own release: that build is souldew's, not the fork's
/** What the updater needs to run from resources/app/fork, whatever the release around it looks like. */
export const OVERLAY_FILES = ['electron/updater.mjs', 'electron/update-core.mjs', 'electron/fork.mjs', 'shared/update.mjs', 'package.json'];
/** The one place in electron/main.mjs the overlay changes. */
export const ANCHOR = "from './updater.mjs'";
export const PATCHED = "from '../fork/electron/updater.mjs'";

export const forkTag = (version, build) => `fork-v${version}-${build}`;
export const forkAssetName = (version, build) => `souldew-${version}-fork.${build}-win-x64-setup.exe`;

/** package.json updates.fork → { repo, build } – build 0: souldew's own release with this updater put in. Else null. */
export function forkConfig(updates, root, { platform = process.platform, arch = process.arch } = {}) {
  const f = updates?.fork;
  if (platform !== 'win32' || arch !== 'x64' || !/^[\w.-]+\/[\w.-]+$/.test(f?.repo || '')) return null;
  const build = existsSync(join(root, MARKER)) ? 0 : f.build;
  return Number.isSafeInteger(build) && build >= 0 ? { repo: f.repo, build } : null;
}

/** GitHub's list of releases → the fork's newest one with a checked Windows installer, or null. */
export function newestForkRelease(releases, repo) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    const m = TAG.exec(r?.tag_name || '');
    if (!m || r.draft) continue;
    const [version, build] = [m[1], +m[2]];
    const name = forkAssetName(version, build);
    const a = (r.assets || []).find((x) => x?.name === name && x.state === 'uploaded');
    const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(a?.digest || '')?.[1]?.toLowerCase();
    const url = `https://github.com/${repo}/releases/download/${m[0]}/${name}`;
    if (!sha256 || a.browser_download_url !== url || !Number.isSafeInteger(a.size) || a.size <= 0 || a.size > MAX_UPDATE_SIZE) continue;
    if (best && compareBuilds({ version, build }, best) <= 0) continue;
    best = { version, build, notes: String(r.body || '').slice(0, 20000), page: `https://github.com/${repo}/releases/tag/${m[0]}`, asset: { name, url, sha256, size: a.size } };
  }
  return best;
}

export async function fetchForkRelease(repo, { timeoutMs = 15000, fetchImpl } = {}) {
  const res = await fetchChecked(`https://api.github.com/repos/${repo}/releases?per_page=30`, { signal: AbortSignal.timeout(timeoutMs), ...(fetchImpl && { fetchImpl }) });
  if (!res.ok) throw Object.assign(new Error(`The fork's releases could not be read (HTTP ${res.status})`), { code: 'HTTP' });
  return newestForkRelease(await res.json(), repo);
}

export const compareBuilds = (a, b) => compareVersions(a.version, b.version) || a.build - b.build;

/**
 * Which update comes next. `installed`: { version, build }, `main`: souldew's feed (or null: nothing for this
 * computer), `fork`: newestForkRelease. → 'fork' | 'main' | null
 */
export function nextUpdate({ installed, main, fork }) {
  const caughtUp = fork && (!main || compareVersions(fork.version, main.version) >= 0);
  if (caughtUp && compareBuilds(fork, installed) > 0) return 'fork';
  return main && compareVersions(main.version, installed.version) > 0 ? 'main' : null;
}

/** The fork's release in the shape of an update (electron/updater.mjs state.update). */
export const forkUpdate = (f) => ({
  version: `${f.version} (Fork ${f.build})`, fork: true, notes: f.notes, page: f.page, pubDate: null, minVersion: null, action: 'install', asset: f.asset,
});

/** Copies this updater out of the running app (`root`: resources/app, or resources/app/fork) into `dir`. */
export function stageOverlay(root, dir) {
  rmSync(dir, { recursive: true, force: true });
  for (const f of OVERLAY_FILES) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    cpSync(join(root, f), join(dir, f));
  }
  writeFileSync(join(dir, MARKER), 'This updater was put into souldew\'s own release by the fork (electron/fork.mjs).\n');
}

// Runs outside the app, which the installer replaces. Whatever goes wrong with the overlay, souldew itself is left as its
// installer made it and is started again. (main.mjs is changed last, once every file it then needs is there.)
export const HELPER = String.raw`param([string]$Installer, [string]$Sha256, [string]$InstallDir, [string]$Overlay, [string]$Log, [switch]$Relaunch)
$ErrorActionPreference = 'Stop'
function Say($t) { try { Add-Content -LiteralPath $Log -Encoding UTF8 -Value ((Get-Date -Format s) + ' ' + $t) } catch {} }
try {
  $stream = [IO.File]::OpenRead($Installer)
  try { $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)).Replace('-', '') } finally { $stream.Dispose() }
  if ($hash -ne $Sha256) { throw 'the installer changed since it was checked' }
  $p = Start-Process -FilePath $Installer -ArgumentList '/S', '--updated' -PassThru
  $null = $p.Handle
  $p.WaitForExit()
  if ($p.ExitCode -ne 0) { throw "the installer ended with $($p.ExitCode)" }
  $app = Join-Path $InstallDir 'resources\app'
  $main = Join-Path $app 'electron\main.mjs'
  $text = [IO.File]::ReadAllText($main)
  $anchor = "${ANCHOR}"
  if (($text.Length - $text.Replace($anchor, '').Length) -ne $anchor.Length) { throw 'main.mjs looks different now: the fork updater was not put in' }
  $to = Join-Path $app 'fork'
  if (Test-Path -LiteralPath $to) { Remove-Item -LiteralPath $to -Recurse -Force }
  Copy-Item -LiteralPath $Overlay -Destination $to -Recurse
  [IO.File]::WriteAllText("$main.new", $text.Replace($anchor, "${PATCHED}"), (New-Object Text.UTF8Encoding $false))
  Move-Item -LiteralPath "$main.new" -Destination $main -Force
  Say 'souldew updated, fork updater put in'
} catch { Say "failed: $($_.Exception.Message)" }
if ($Relaunch) { Start-Process -FilePath (Join-Path $InstallDir 'souldew.exe') }
`;

/** souldew's own installer, then this updater put into what it installed. Called while the app quits: starts at once. */
export function launchMainInstaller({ installer, sha256, installDir, root, workDir, log, relaunch, spawnImpl = spawn }) {
  const overlay = join(workDir, 'fork');
  const script = join(workDir, 'fork-update.ps1');
  stageOverlay(root, overlay);
  writeFileSync(script, `\uFEFF${HELPER}`);
  const ps = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawnImpl(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script,
    '-Installer', installer, '-Sha256', sha256, '-InstallDir', installDir, '-Overlay', overlay, '-Log', log, ...(relaunch ? ['-Relaunch'] : [])],
  { detached: true, windowsHide: true, stdio: 'ignore', cwd: workDir });
  child.once('error', (e) => console.warn('starting the update helper failed:', e.message));
  child.unref();
  return child;
}
