// The window's page process went away (Chromium's render-process-gone: crashed, killed, out of memory …) – the window
// stayed blank mid-game until souldew was restarted. Now every such end is written to a log in the data folder
// (logs/window.log – it survives the restart people often do before they save the diagnostics, and goes into "Save
// diagnostics"), and the window reloads: the page's address keeps the route, so a game that ran on the Play page starts
// again from its save. Never in a loop: after MAX_RELOADS within RELOAD_WINDOW_MS the player is asked instead.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const MAX_RELOADS = 3;
export const RELOAD_WINDOW_MS = 60_000;

/** The log file in a data folder (the players' log sits next to it – server/lib/ctr.mjs PLAYER_LOG). */
export const windowLogFile = (dataDir) => join(dataDir, 'logs', 'window.log');

/** One JSON line per ended page process; rotated at 256 KB. Never throws (a full disk loses only the line). */
export function appendWindowLog(record, file) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    if (existsSync(file) && statSync(file).size > 256 * 1024) renameSync(file, `${file}.1`);
    appendFileSync(file, `${JSON.stringify(record)}\n`);
  } catch {
    // (the in-memory list still goes into the diagnostics)
  }
}

/** The last `n` records (newest last); [] without a log. */
export function readWindowLog(file, n = 5) {
  try {
    return readFileSync(file, 'utf8').trim().split('\n').slice(-n).map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

/** The record of one end: Electron's details, the time and what the shell did about it. */
export function goneRecord(details, action, now = Date.now()) {
  return { at: new Date(now).toISOString(), reason: details?.reason ?? null, exitCode: details?.exitCode ?? null, action };
}

/**
 * What to do when the page process ended → 'ignore' (it ended on purpose: a clean exit, or the app is quitting),
 * 'reload', or 'ask' (the reloads of the last minute are used up – a page that crashes right away would loop).
 */
export function reloadPolicy({ max = MAX_RELOADS, windowMs = RELOAD_WINDOW_MS } = {}) {
  let reloads = [];
  return {
    decide(details, { quitting = false, now = Date.now() } = {}) {
      if (quitting || details?.reason === 'clean-exit') return 'ignore';
      reloads = reloads.filter((at) => now - at < windowMs);
      if (reloads.length >= max) return 'ask';
      reloads.push(now);
      return 'reload';
    },
    /** The player chose "Try again": a fresh count. */
    reset() {
      reloads = [];
    },
  };
}
