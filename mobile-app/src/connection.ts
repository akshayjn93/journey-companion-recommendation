/**
 * Remembers whether the last attempt to download stories reached the server.
 * It is a clue to whether the phone had internet, which is what the play log
 * uses it for. No extra phone permission or package is needed.
 */

let last: { at: number; ok: boolean } | null = null;

export function recordDownload(ok: boolean) {
  last = { at: Date.now(), ok };
}

/** What to write in the play log: did the last download work, and how long ago. */
export function connectionForLog(): { lastDownloadOk?: boolean; lastDownloadMinutesAgo?: number } {
  if (!last) return {};
  return { lastDownloadOk: last.ok, lastDownloadMinutesAgo: Math.round((Date.now() - last.at) / 60000) };
}
