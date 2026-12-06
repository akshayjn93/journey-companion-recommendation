/**
 * How long the app remembers that a story was told in explore mode. After this
 * time the story can be told again. This file has no phone-specific code, so
 * it is easy to test.
 */

export const PLAYED_MEMORY_DAYS = 14;
export const PLAYED_MEMORY_MS = PLAYED_MEMORY_DAYS * 24 * 60 * 60 * 1000;

/** When each story was told, in milliseconds since 1970. */
export type PlayedAt = Record<string, number>;

/**
 * Sorts remembered story ids into those still remembered and those old enough
 * to be told again. An id with no time on record (saved by an older version of
 * the app) counts as told now, so it is remembered for the full period.
 * Returns the ids to keep and the updated record of times.
 */
export function pruneRemembered(
  ids: readonly string[],
  playedAt: PlayedAt,
  now: number,
  memoryMs: number = PLAYED_MEMORY_MS,
): { keep: string[]; playedAt: PlayedAt } {
  const keep: string[] = [];
  const next: PlayedAt = {};
  for (const id of ids) {
    const at = typeof playedAt[id] === 'number' ? playedAt[id] : now;
    if (now - at < memoryMs) {
      keep.push(id);
      next[id] = at;
    }
  }
  return { keep, playedAt: next };
}

/**
 * The record of times after a save: every story told now has a time (keeping
 * the one it already had), and stories no longer remembered have none.
 */
export function updateRecord(
  told: Iterable<string>,
  playedAt: PlayedAt,
  now: number,
): PlayedAt {
  const next: PlayedAt = {};
  for (const id of told) next[id] = typeof playedAt[id] === 'number' ? playedAt[id] : now;
  return next;
}
