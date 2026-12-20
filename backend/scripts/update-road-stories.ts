/**
 * Edits the wording of stories already in the database, and can turn a spot
 * story into a road story by giving it the line of a road. It changes only
 * what the edits file says. Every text to replace must be found, or nothing is
 * written. The whole run is one transaction.
 *
 * Usage:
 *   npm run update-road-stories -- edits.json --dry-run   (shows the changes, writes nothing)
 *   npm run update-road-stories -- edits.json             (writes)
 *
 * Edits file: a list of
 *   { "match": "<current English title>",
 *     "convertToRoadStory": { "lineFromTitle": "<English title of a road story whose line to copy>" },
 *     "en": { "title": "...", "replace": [["old text", "new text"]] },
 *     "hi": { "title": "...", "replace": [["old text", "new text"]] } }
 *
 * "replace" works on the long description (and on the short one when the old
 * text is also there). A conversion copies the line, puts the pin in the middle
 * of the line, marks the pin approximate and adds the tags road and expressway.
 *
 * Note: the content key of a story is not changed. Do not import the old
 * content file for an edited story again, or it would come back as a copy.
 */

import { readFileSync } from 'node:fs';
import { db } from '../src/common/db.js';

type Part = { title?: string; replace?: [string, string][] };
type Edit = {
  match: string;
  convertToRoadStory?: { lineFromTitle: string };
  en?: Part;
  hi?: Part;
};

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const file = args.find(arg => !arg.startsWith('--'));
  if (!file) {
    console.error('Give the edits file.');
    process.exit(1);
  }
  const edits: Edit[] = JSON.parse(readFileSync(file, 'utf-8'));

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const edit of edits) {
      const found = await client.query<{ id: string }>(
        `SELECT c.id FROM content c
           JOIN content_translations t ON t.content_id = c.id AND t.language = 'en'
          WHERE c.active AND t.title = $1`,
        [edit.match],
      );
      if (found.rowCount !== 1) {
        throw new Error(`Expected one active story titled "${edit.match}", found ${found.rowCount}`);
      }
      const id = found.rows[0].id;
      console.log(`\n## ${edit.match}`);

      for (const [language, part] of [['en', edit.en], ['hi', edit.hi]] as const) {
        if (!part) continue;
        const current = await client.query<{ title: string; short_description: string; long_description: string | null }>(
          `SELECT title, short_description, long_description FROM content_translations WHERE content_id = $1 AND language = $2`,
          [id, language],
        );
        if (current.rowCount !== 1) throw new Error(`No ${language} text for "${edit.match}"`);
        const before = current.rows[0];
        let title = before.title;
        let long = before.long_description ?? '';
        let short = before.short_description;
        if (part.title) title = part.title;
        for (const [from, to] of part.replace ?? []) {
          if (!long.includes(from)) throw new Error(`${language}: text to replace not found in "${edit.match}": ${from.slice(0, 60)}…`);
          long = long.replace(from, to);
          if (short.includes(from)) short = short.replace(from, to);
        }
        await client.query(
          `UPDATE content_translations SET title = $3, short_description = $4, long_description = $5
            WHERE content_id = $1 AND language = $2`,
          [id, language, title, short, long],
        );
        console.log(`  ${language} title: ${before.title}  ->  ${title}`);
        if (long !== (before.long_description ?? '')) console.log(`  ${language} text changed (${before.long_description?.length ?? 0} -> ${long.length} characters)`);
      }

      if (edit.convertToRoadStory) {
        const donor = await client.query(
          `SELECT c.id FROM content c
             JOIN content_translations t ON t.content_id = c.id AND t.language = 'en'
            WHERE c.active AND c.route_line IS NOT NULL AND t.title = $1 LIMIT 1`,
          [edit.convertToRoadStory.lineFromTitle],
        );
        if (!donor.rowCount) throw new Error(`No road story with a line titled "${edit.convertToRoadStory.lineFromTitle}"`);
        await client.query(
          `UPDATE content c
              SET route_line = d.route_line,
                  location = ST_LineInterpolatePoint(d.route_line, 0.5),
                  coordinate_quality = 'approximate',
                  tags = (SELECT array_agg(DISTINCT x) FROM unnest(c.tags || ARRAY['road', 'expressway']) AS x),
                  updated_at = now()
             FROM content d
            WHERE c.id = $1 AND d.id = $2`,
          [id, donor.rows[0].id],
        );
        console.log(`  now a road story, line copied from "${edit.convertToRoadStory.lineFromTitle}"`);
      }
    }
    if (dryRun) {
      await client.query('ROLLBACK');
      console.log('\nDRY RUN: nothing was written.');
    } else {
      await client.query('COMMIT');
      console.log('\nDone: all edits written.');
    }
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('\nNothing was written:', (err as Error).message);
    process.exitCode = 1;
  } finally {
    client.release();
    await db.end();
  }
}

main();
