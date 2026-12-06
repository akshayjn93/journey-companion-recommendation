/**
 * Copies the pin quality ("exact" or "approximate") from content files into
 * stories already in the database. It changes ONLY the coordinate_quality
 * column, and only for stories whose key matches, so later edits made straight
 * in the database (tags, for example) are left alone. Needs migration 008.
 *
 * Usage:
 *   npm run backfill-quality -- file1.json file2.json ...          (writes)
 *   npm run backfill-quality -- --dry-run file1.json file2.json ... (only reports)
 *   npm run backfill-quality -- --meta x.meta.json ...              (older notes files)
 *
 * A story with no coordinateQuality in its file is skipped: its pin stays "not known".
 *
 * --meta: reads the "stories" list in the notes files written next to the
 * early content files. Those stories are matched by English title (their key
 * was never recorded), and only stories whose pin is still "not known" are
 * filled in. A quality already in the database is never changed.
 */

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { db } from '../src/common/db.js';

type Rec = {
  sourceName?: string;
  sourceUrl?: string;
  location?: { lng: number; lat: number };
  coordinateQuality?: string;
  translations?: { en?: { title?: string } };
};

// Must match buildContentKey in import-content.ts.
function contentKey(rec: Rec): string | null {
  const title = rec.translations?.en?.title;
  if (!title || !rec.location) return null;
  const canonical = [
    title.trim().toLowerCase(),
    rec.sourceUrl ?? rec.sourceName,
    rec.location.lng.toFixed(6),
    rec.location.lat.toFixed(6),
  ].join('|');
  return createHash('md5').update(canonical).digest('hex');
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const meta = args.includes('--meta');
  const files = args.filter(arg => !arg.startsWith('--'));
  if (!files.length) {
    console.error('Give at least one content file.');
    process.exit(1);
  }

  let withQuality = 0;
  let matched = 0;
  const missed: string[] = [];
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const file of files) {
      let records: Rec[];
      try {
        records = JSON.parse(readFileSync(file, 'utf-8'));
      } catch {
        console.warn(`Could not read ${file}, skipping`);
        continue;
      }
      if (meta) {
        const list = (records as unknown as { stories?: { title?: string; coordinateQuality?: string }[] }).stories;
        for (const item of Array.isArray(list) ? list : []) {
          if (!item?.title || (item.coordinateQuality !== 'exact' && item.coordinateQuality !== 'approximate')) continue;
          withQuality++;
          const result = await client.query(
            `UPDATE content c SET coordinate_quality = $2
              FROM content_translations t
             WHERE t.content_id = c.id AND t.language = 'en'
               AND c.active AND c.coordinate_quality IS NULL
               AND regexp_replace(lower(trim(t.title)), '\\s*[—–-]\\s*why it matters on this drive\\.?$', '') = $1`,
            [item.title.trim().toLowerCase(), item.coordinateQuality],
          );
          if (result.rowCount) matched += result.rowCount;
          else missed.push(`${item.title} (${file})`);
        }
        continue;
      }
      if (!Array.isArray(records)) continue;
      for (const rec of records) {
        if (rec.coordinateQuality !== 'exact' && rec.coordinateQuality !== 'approximate') continue;
        const key = contentKey(rec);
        if (!key) continue;
        withQuality++;
        const result = await client.query(
          `UPDATE content SET coordinate_quality = $2 WHERE content_key = $1`,
          [key, rec.coordinateQuality],
        );
        if (result.rowCount) matched++;
        else missed.push(`${rec.translations?.en?.title ?? '?'} (${file})`);
      }
    }
    if (dryRun) await client.query('ROLLBACK');
    else await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  console.log(`${dryRun ? 'DRY RUN: nothing was written.\n' : ''}Stories with a pin quality in the files: ${withQuality}`);
  console.log(`Matched a story in the database: ${matched}`);
  console.log(`Not found in the database (title, source or pin changed since import): ${missed.length}`);
  for (const m of missed.slice(0, 20)) console.log(`  - ${m}`);

  const totals = await db.query(
    `SELECT coordinate_quality, count(*)::int AS n FROM content WHERE active GROUP BY 1 ORDER BY 1 NULLS LAST`,
  );
  console.log('\nActive stories by pin quality now:');
  for (const row of totals.rows) console.log(`  ${row.coordinate_quality ?? '(not known)'}: ${row.n}`);
  await db.end();
}

main();
