import { createHash } from 'node:crypto';
import { prepareForSpeech } from '../../../mobile-app/src/speechText.js';

/** The voice for each language, and how fast it speaks. Used by every audio script. */
export const VOICES = { en: 'en-IN-NeerjaNeural', hi: 'hi-IN-SwaraNeural' } as const;
export const RATE = '-8%'; // a little slower than normal, as in the app
export type Lang = 'en' | 'hi';

/** The exact text that is spoken: the same cleaning the phone applies. */
export function spokenText(rawText: string, language: Lang): string {
  return prepareForSpeech(rawText.replace(/\s+/g, ' ').trim(), language);
}

/**
 * The story as the phone voice reads it: the title, a full stop, then the
 * story. This is the same line the server sends to the app as the summary.
 */
export function titledText(title: string, text: string, language: Lang): string {
  const clean = title.trim();
  const closed = /[.!?।]$/.test(clean) ? clean : `${clean}${language === 'hi' ? '।' : '.'}`;
  return `${closed} ${text.replace(/\s+/g, ' ').trim()}`;
}

/** A fingerprint of the voice, speed and spoken text. A different text gives a different hash. */
export function audioHash(spoken: string, language: Lang): string {
  return createHash('sha1').update(`${VOICES[language]}|${RATE}|${spoken}`).digest('hex').slice(0, 10);
}
