#!/usr/bin/env node
// All tests for an automatic fork release (.github/workflows/fork-sync.yml): a file that failed runs again alone, up to
// twice – some tests measure times and fail on a busy computer. What still fails then stops the release.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const passes = (files) => {
  const r = spawnSync(process.execPath, ['--test', '--test-timeout=600000', '--test-reporter=tap', ...files], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` };
};
const all = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.mjs')).map((f) => join('test', f));
const first = passes(all);
console.log(first.out.split('\n').filter((l) => /^# (tests|pass|fail|cancelled|skipped) /.test(l)).join('\n'));
if (first.ok) process.exit(0);
const named = new Set([...first.out.matchAll(/^\s*location: '(.+?\.test\.mjs):\d+:\d+'/gm)].map((m) => basename(m[1].replaceAll('\\\\', '/'))));
const failedBlocks = first.out.split(/^(?=\s*(?:not )?ok \d+ )/m).filter((b) => /^\s*not ok /.test(b)).join('\n');
const again = all.filter((f) => named.has(basename(f)) && failedBlocks.includes(basename(f)));
if (!again.length) {
  console.error(first.out.slice(-5000));
  process.exit(1);
}
let bad = 0;
for (const f of again) {
  let r = null;
  for (let i = 0; i < 2 && !r?.ok; i++) r = passes([f]);
  console.log(`${r.ok ? 'passed alone' : 'FAILED'}: ${f}`);
  if (!r.ok) {
    bad++;
    console.error(r.out.split(/^(?=\s*(?:not )?ok \d+ )/m).filter((b) => /^\s*not ok /.test(b)).join('\n').slice(0, 5000));
  }
}
process.exit(bad ? 1 : 0);
