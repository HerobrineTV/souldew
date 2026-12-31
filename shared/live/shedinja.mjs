// Shedinja: when Nincada evolves into Ninjask with a free party slot (and a Poké Ball in the bag), the game makes a copy
// of it as Shedinja – the very same Pokémon data with another species (pokeemerald CreateShedinja, the DS and 3DS games
// alike): the same PID (and encryption constant), the same trainer, the same place and level it was met at. Two
// Pokémon with one key, then: the readers took the pair for a misread (the same PID twice with other data) and read no
// team at all while both were in it, and the tracker took whichever came first for Nincada's encounter – a Shedinja
// could take over Nincada's link (and die for it with its 1 HP). The copy is a Pokémon of its own: it gets a key of its
// own (`<key>~shedinja`), and the run treats it as no encounter of the place it was "met" (web/lib/run.mjs).

export const SHEDINJA = 292;
/** Nincada and Ninjask: what a Shedinja copy is copied from. */
export const NINCADA_LINE = Object.freeze([290, 291]);
export const SHEDINJA_TAG = '~shedinja';

/** A key that was given to a Shedinja copy (its own, next to the Pokémon it was copied from). */
export const isShedinjaCopyKey = (key) => typeof key === 'string' && key.endsWith(SHEDINJA_TAG);

/**
 * Are `a` and `b` (the same PID) a Pokémon and the Shedinja copy made of it when it evolved – not a misread? One of them
 * Shedinja, the other not, neither an egg, with the same key (PID and trainer) and met at the same place and level.
 */
export function shedinjaPair(a, b) {
  if (!a || !b || a.pid !== b.pid || a.key !== b.key || a.isEgg || b.isEgg) return false;
  if ((a.species === SHEDINJA) === (b.species === SHEDINJA)) return false;
  return (a.metLocation ?? null) === (b.metLocation ?? null) && (a.metLevel ?? null) === (b.metLevel ?? null);
}

/**
 * A reader's result (`res`: { party, boxes?, box? }) with every Shedinja copy keyed apart: a Shedinja whose key another
 * Pokémon of the result has (the Ninjask it was copied from) gets `<key>~shedinja`. `state` (the reader's, one per
 * session): such a key stays apart for the session – also while the Ninjask isn't in what was read (carried in the
 * PC, released). → `res` itself when there's nothing to change, else a copy.
 */
export function keyShedinjaCopies(res, state = null) {
  if (!res || !Array.isArray(res.party)) return res;
  const lists = ['party', 'boxes', 'box'].filter((k) => Array.isArray(res[k]));
  const all = lists.flatMap((k) => res[k]);
  if (!all.some((m) => m?.species === SHEDINJA && !m.isEgg)) return res;
  const others = new Set(all.filter((m) => m?.key && m.species !== SHEDINJA).map((m) => m.key));
  const seen = state ? (state.shedinjaKeys ||= new Set()) : null;
  let changed = false;
  const fix = (m) => {
    if (m?.species !== SHEDINJA || m.isEgg || !m.key || isShedinjaCopyKey(m.key)) return m;
    if (!others.has(m.key) && !seen?.has(m.key)) return m;
    seen?.add(m.key);
    changed = true;
    return { ...m, key: `${m.key}${SHEDINJA_TAG}` };
  };
  const out = { ...res };
  for (const k of lists) out[k] = res[k].map(fix);
  return changed ? out : res;
}
