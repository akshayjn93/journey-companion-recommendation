/**
 * Uploads the mp3 files made by make-audio to a public Supabase storage
 * bucket. It touches only storage. It does NOT use the database. It writes
 * uploaded.json (next to the files), which attach-audio reads later.
 *
 * Usage (from backend/):
 *   npm run upload-audio -- --dry-run     counts files and size, calls nothing
 *   npm run upload-audio                  uploads what is not there yet
 * Options:
 *   --in <folder>   the folder made by make-audio (default ./audio-out)
 *   --bucket <name> bucket name (default story-audio)
 *
 * Environment (type these in your own terminal; never save them in a file):
 *   SUPABASE_URL          for example https://abcdxyz.supabase.co
 *   SUPABASE_SERVICE_KEY  the project's service_role key (a secret)
 *
 * Files are saved as <contentId>/<language>-<hash>.mp3. The hash is in the
 * name, so a file never changes after upload: new text means a new file name.
 * It is safe to run again: a file that is already uploaded is skipped.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type ManifestEntry = {
  contentId: string;
  language: 'en' | 'hi';
  title: string;
  voice: string;
  textHash: string;
  file: string;
};
export type Uploaded = {
  contentId: string;
  language: 'en' | 'hi';
  title: string;
  voice: string;
  textHash: string;
  seconds: number;
  url: string;
};

const BITRATE = 48000; // bits per second, as set in make-audio
const CONCURRENCY = 4;

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const valueOf = (flag: string) => {
    const at = args.indexOf(flag);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const folder = valueOf('--in') ?? 'audio-out';
  const bucket = valueOf('--bucket') ?? 'story-audio';

  const manifest: ManifestEntry[] = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf-8'));
  const sizes = manifest.map(entry => readFileSync(join(folder, entry.file)).length);
  console.log(`${manifest.length} files, ${(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB.`);
  if (dryRun) return;

  const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!base || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY in your terminal first.');
  const headers = { Authorization: `Bearer ${key}`, apikey: key };

  // Make the bucket, public so the app can download without signing in.
  const made = await fetch(`${base}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: bucket, name: bucket, public: true }),
  });
  if (made.ok) console.log(`Bucket "${bucket}" created (public).`);
  else {
    const text = await made.text();
    if (!/already exists|Duplicate/i.test(text)) throw new Error(`Bucket step failed (${made.status}): ${text.slice(0, 200)}`);
    console.log(`Bucket "${bucket}" already exists.`);
  }

  const results: Uploaded[] = [];
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const queue = manifest.map((entry, index) => ({ entry, index }));
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { entry, index } = item;
      const path = `${entry.contentId}/${entry.language}-${entry.textHash}.mp3`;
      const url = `${base}/storage/v1/object/public/${bucket}/${path}`;
      try {
        let attempt = 0;
        for (;;) {
          attempt++;
          const response = await fetch(`${base}/storage/v1/object/${bucket}/${path}`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'audio/mpeg', 'cache-control': 'max-age=31536000' },
            body: readFileSync(join(folder, entry.file)),
          });
          if (response.ok) {
            sent++;
            break;
          }
          const text = await response.text();
          if (response.status === 409 || /already exists|Duplicate/i.test(text)) {
            skipped++;
            break;
          }
          if (attempt < 4 && (response.status === 429 || response.status >= 500)) {
            await new Promise(resolve => setTimeout(resolve, attempt * 2000));
            continue;
          }
          throw new Error(`${response.status}: ${text.slice(0, 160)}`);
        }
        results.push({
          contentId: entry.contentId,
          language: entry.language,
          title: entry.title,
          voice: entry.voice,
          textHash: entry.textHash,
          seconds: Math.round((sizes[index] * 8) / BITRATE),
          url,
        });
        const total = sent + skipped;
        if (total % 50 === 0) console.log(`${total} of ${manifest.length} done`);
      } catch (error) {
        failed++;
        console.error(`FAILED ${path}: ${(error as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const out = join(folder, 'uploaded.json');
  // Keep entries from earlier runs that this run did not touch.
  const earlier: Uploaded[] = existsSync(out) ? JSON.parse(readFileSync(out, 'utf-8')) : [];
  const known = new Map(earlier.map(item => [`${item.contentId}|${item.language}|${item.textHash}`, item]));
  for (const item of results) known.set(`${item.contentId}|${item.language}|${item.textHash}`, item);
  writeFileSync(out, JSON.stringify([...known.values()], null, 1));
  console.log(`Done. ${sent} uploaded, ${skipped} were already there, ${failed} failed. ${known.size} listed in uploaded.json.`);
  if (failed) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
