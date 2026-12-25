/**
 * Makes one mp3 per story and language with Microsoft Azure's neural voices.
 * It READS the database and WRITES only local files. It changes nothing in
 * the database and uploads nothing.
 *
 * Usage (from backend/):
 *   npm run make-audio -- --dry-run          counts stories and characters, calls nothing
 *   npm run make-audio -- --limit 5          makes audio for 5 stories only (a test)
 *   npm run make-audio                       makes all missing audio
 * Options:
 *   --lang en|hi     only one language
 *   --out <folder>   where to save the files (default ./audio-out)
 *   --texts <file>   read stories from a json file instead of the database
 *   --with-title     say the story title first (a short pause, then the story), as the phone voice does
 *                    (a list of {id, language, title, text}); no DATABASE_URL needed
 *
 * Environment (type these in your own terminal; never save them in a file):
 *   DATABASE_URL         the database to read
 *   AZURE_SPEECH_KEY     the Speech resource key
 *   AZURE_SPEECH_REGION  for example centralindia (default)
 *
 * It is safe to run again: a file is skipped when it already exists. The file
 * name holds a fingerprint of the text and voice, so changed text gets a new
 * file. manifest.json lists every file with its story, language and length.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '../src/common/db.js';
import { RATE, VOICES, audioHash, spokenText, titledText, type Lang } from './lib/audio-hash.js';

const FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
const CONCURRENCY = 3;

type Row = { id: string; language: Lang; text: string; title: string };

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function ssml(text: string, lang: Lang) {
  const locale = lang === 'hi' ? 'hi-IN' : 'en-IN';
  return `<speak version="1.0" xml:lang="${locale}" xmlns="http://www.w3.org/2001/10/synthesis">` +
    `<voice name="${VOICES[lang]}"><prosody rate="${RATE}">${escapeXml(text)}</prosody></voice></speak>`;
}

async function synthesize(text: string, lang: Lang, key: string, region: string): Promise<Buffer> {
  const url = `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': FORMAT,
        'User-Agent': 'story-audio-script',
      },
      body: ssml(text, lang),
    });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    // Too many requests or a server hiccup: wait and try again.
    if (response.status === 429 || response.status >= 500) {
      await new Promise(resolve => setTimeout(resolve, attempt * 3000));
      continue;
    }
    throw new Error(`Azure said ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
  throw new Error('Azure kept failing after 5 tries');
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const valueOf = (flag: string) => {
    const at = args.indexOf(flag);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const limit = valueOf('--limit') ? Number(valueOf('--limit')) : Infinity;
  const only = valueOf('--lang') as Lang | undefined;
  const outDir = valueOf('--out') ?? 'audio-out';
  const withTitle = args.includes('--with-title');

  const textsFile = valueOf('--texts');
  let source: { id: string; language: Lang; title: string; text: string | null }[];
  if (textsFile) {
    source = JSON.parse(readFileSync(textsFile, 'utf-8'));
  } else {
    // The same stories the app can be sent: active, checked, family friendly.
    const result = await db.query<{ id: string; language: Lang; title: string; text: string | null }>(
      `SELECT c.id, t.language, t.title,
              COALESCE(t.long_description, t.short_description) AS text
         FROM content c
         JOIN content_translations t ON t.content_id = c.id AND t.language IN ('en', 'hi')
        WHERE c.active = true AND c.verified = true AND c.family_friendly = true
        ORDER BY c.id, t.language`,
    );
    source = result.rows;
  }
  await db.end();

  const rows: Row[] = source
    .filter(row => row.text && row.text.trim() && (!only || row.language === only))
    .map(row => ({
      id: row.id,
      language: row.language,
      title: row.title,
      // The very same cleaning the phone applies before speaking.
      text: spokenText(withTitle ? titledText(row.title, row.text!, row.language) : row.text!, row.language),
    }));

  const withFile = rows.map(row => {
    const hash = audioHash(row.text, row.language);
    return { ...row, hash, file: `${row.id}.${row.language}.${hash}.mp3` };
  });

  mkdirSync(outDir, { recursive: true });
  const todo = withFile.filter(row => !existsSync(join(outDir, row.file)));
  const chars = todo.reduce((sum, row) => sum + row.text.length, 0);
  console.log(
    `${withFile.length} story texts, ${withFile.length - todo.length} already made, ${todo.length} to make (${chars} characters).`,
  );
  if (dryRun) return;

  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION ?? 'centralindia';
  if (!key) throw new Error('Set AZURE_SPEECH_KEY in your terminal first.');

  const batch = todo.slice(0, limit);
  let done = 0;
  let failed = 0;
  const queue = [...batch];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        const audio = await synthesize(next.text, next.language, key, region);
        writeFileSync(join(outDir, next.file), audio);
        done++;
        if (done % 20 === 0 || done === batch.length) console.log(`made ${done} of ${batch.length}`);
      } catch (error) {
        failed++;
        console.error(`FAILED ${next.id} ${next.language}: ${(error as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // The manifest lists every file that exists, so a later upload step can use it.
  const manifest = withFile
    .filter(row => existsSync(join(outDir, row.file)))
    .map(row => ({
      contentId: row.id,
      language: row.language,
      title: row.title,
      voice: VOICES[row.language],
      textHash: row.hash,
      file: row.file,
    }));
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log(`Done. ${done} made, ${failed} failed. ${manifest.length} files listed in manifest.json.`);
  if (failed) process.exitCode = 1;
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
