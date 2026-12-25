/**
 * Records the uploaded audio in the database, one row per story and language
 * (content_translations: audio_url, audio_voice, audio_text_hash,
 * audio_seconds). Needs migration 009 to have been run first.
 *
 * Safety: an audio link is attached only when the story's CURRENT text,
 * cleaned the same way and with the same voice, gives the same hash the audio
 * was made from. A story edited after its audio was made is skipped and
 * listed. The whole run is one transaction.
 *
 * Usage (from backend/):
 *   npm run attach-audio                   dry run: shows what would change, writes nothing
 *   npm run attach-audio -- --write        writes
 * Options:
 *   --in <file>   uploaded.json from upload-audio (default ./audio-out/uploaded.json)
 *
 * Environment: DATABASE_URL
 */

import { readFileSync } from 'node:fs';
import { db } from '../src/common/db.js';
import { audioHash, spokenText, titledText, type Lang } from './lib/audio-hash.js';
import type { Uploaded } from './upload-audio.js';

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const at = args.indexOf('--in');
  const file = at >= 0 ? args[at + 1] : 'audio-out/uploaded.json';
  const items: Uploaded[] = JSON.parse(readFileSync(file, 'utf-8'));

  const client = await db.connect();
  const hasColumns = (
    await client.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_name = 'content_translations' AND column_name = 'audio_text_hash'`,
    )
  ).rowCount === 1;
  if (!hasColumns && write) {
    client.release();
    await db.end();
    throw new Error('The audio columns are missing. Run migration 009_story_audio.sql first.');
  }
  if (!hasColumns) console.log('Note: migration 009 has not been run yet, so this dry run assumes no audio is attached.');
  let attached = 0;
  let unchanged = 0;
  const stale: string[] = [];
  const missing: string[] = [];
  try {
    await client.query('BEGIN');
    for (const item of items) {
      const row = await client.query<{ text: string | null; title: string; audio_text_hash: string | null }>(
        `SELECT title, COALESCE(long_description, short_description) AS text,
                ${hasColumns ? 'audio_text_hash' : 'NULL::text AS audio_text_hash'}
           FROM content_translations WHERE content_id = $1 AND language = $2`,
        [item.contentId, item.language],
      );
      if (row.rowCount !== 1 || !row.rows[0].text) {
        missing.push(`${item.title} (${item.language})`);
        continue;
      }
      // The audio may have been made with the title said first, or without it.
      const lang = item.language as Lang;
      const plain = audioHash(spokenText(row.rows[0].text, lang), lang);
      const titled = audioHash(spokenText(titledText(row.rows[0].title, row.rows[0].text, lang), lang), lang);
      if (item.textHash !== plain && item.textHash !== titled) {
        stale.push(`${item.title} (${item.language})`);
        continue;
      }
      if (row.rows[0].audio_text_hash === item.textHash) {
        unchanged++;
        continue;
      }
      if (hasColumns) await client.query(
        `UPDATE content_translations
            SET audio_url = $3, audio_voice = $4, audio_text_hash = $5, audio_seconds = $6
          WHERE content_id = $1 AND language = $2`,
        [item.contentId, item.language, item.url, item.voice, item.textHash, item.seconds],
      );
      attached++;
    }
    console.log(
      `${items.length} audio files: ${attached} to attach, ${unchanged} already attached, ` +
        `${stale.length} skipped (text changed since the audio was made), ${missing.length} story rows not found.`,
    );
    for (const title of stale.slice(0, 20)) console.log(`  changed: ${title}`);
    for (const title of missing.slice(0, 20)) console.log(`  not found: ${title}`);
    if (write) {
      await client.query('COMMIT');
      console.log('Written.');
    } else {
      await client.query('ROLLBACK');
      console.log('Dry run: nothing written. Add --write to save.');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await db.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
