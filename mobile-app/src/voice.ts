import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';
import type { StoryLanguage } from './types';

/**
 * Which phone voice to use for each language, and how fast it speaks.
 * The voices themselves come from the phone's text-to-speech engine.
 */
const VOICE_KEY = 'journey-companion:voice:v1';

/** A little slower than normal, so the words are easier to follow in a car. */
export const SPEECH_RATE = 0.9;
/** English is slower still: Indian place names are hard for most English voices. */
export const ENGLISH_SPEECH_RATE = 0.85;

export function speechRateFor(language: StoryLanguage): number {
  return language === 'en' ? ENGLISH_SPEECH_RATE : SPEECH_RATE;
}

/**
 * Google's network voices send the text to a server and wait for the sound,
 * so they can take 10 seconds to start. Their names say so.
 */
export function needsInternet(voice: { name: string; identifier?: string }): boolean {
  return /network/i.test(`${voice.name} ${voice.identifier ?? ''}`);
}

export type PhoneVoice = {
  identifier: string;
  name: string;
  language: string;
  enhanced: boolean;
};

let chosen: Partial<Record<StoryLanguage, string>> = {};
// The best voice the phone has for each language. Used when the user has not
// picked one, so we never depend on the phone guessing a voice from the
// language code alone.
let fallback: Partial<Record<StoryLanguage, string>> = {};
let loading: Promise<void> | null = null;

/** Safe to call many times. The background task calls it after a relaunch. */
export function loadVoiceSettings(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(VOICE_KEY);
        const saved = raw ? JSON.parse(raw) : null;
        if (saved && typeof saved === 'object') chosen = saved;
      } catch {
        // No saved choice: use the phone's default voice.
      }
      for (const language of ['en', 'hi'] as const) {
        const voices = await listVoices(language);
        if (voices.length) fallback[language] = voices[0].identifier;
      }
    })();
  }
  return loading;
}

/** The voice picked for this language, or undefined for the phone's default. */
export function getVoiceFor(language: StoryLanguage): string | undefined {
  // English is fine on the phone's own default, which starts quickly. Hindi
  // needs a Hindi voice named outright, or the phone may read it with an
  // English voice.
  return chosen[language] ?? (language === 'hi' ? fallback.hi : undefined);
}

/** For the play log: which voice a story used, and whether that voice needs internet. */
export function describeVoice(language: StoryLanguage): { voice: string; voiceNeedsInternet: boolean } {
  const id = getVoiceFor(language);
  if (!id) return { voice: 'phone default', voiceNeedsInternet: false };
  return { voice: id, voiceNeedsInternet: needsInternet({ name: id, identifier: id }) };
}

/** True when the phone has at least one voice for this language. */
export function hasVoiceFor(language: StoryLanguage): boolean {
  return Boolean(fallback[language]);
}

export async function setVoiceFor(language: StoryLanguage, identifier: string | undefined) {
  chosen = { ...chosen };
  if (identifier) chosen[language] = identifier;
  else delete chosen[language];
  try {
    await AsyncStorage.setItem(VOICE_KEY, JSON.stringify(chosen));
  } catch {
    // The choice still applies until the app closes.
  }
}

/** Voices on this phone for a language. Indian voices first, then better quality. */
export async function listVoices(language: StoryLanguage): Promise<PhoneVoice[]> {
  let voices: Speech.Voice[] = [];
  try {
    voices = await Speech.getAvailableVoicesAsync();
  } catch {
    return [];
  }
  const indian = (voice: PhoneVoice) => (/-in\b/i.test(voice.language) ? 0 : 1);
  return voices
    .filter(voice => voice.language?.toLowerCase().startsWith(language))
    .map(voice => ({
      identifier: voice.identifier,
      name: voice.name,
      language: voice.language,
      enhanced: voice.quality === Speech.VoiceQuality.Enhanced,
    }))
    .sort(
      (a, b) =>
        indian(a) - indian(b) ||
        Number(needsInternet(a)) - Number(needsInternet(b)) ||
        Number(b.enhanced) - Number(a.enhanced) ||
        a.identifier.localeCompare(b.identifier),
    );
}

/** A short label for a voice, for example "en-IN · x-ene-network (better quality)". */
export function voiceLabel(voice: PhoneVoice): string {
  const short = voice.name.replace(new RegExp(`^${voice.language}-?`, 'i'), '') || voice.name;
  const slow = needsInternet(voice) ? ' (needs internet, slow to start)' : '';
  return `${voice.language} · ${short}${voice.enhanced ? ' (better quality)' : ''}${slow}`;
}
