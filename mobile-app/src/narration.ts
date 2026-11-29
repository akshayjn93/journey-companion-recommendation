import * as Speech from 'expo-speech';
import { prepareForSpeech } from './speechText';
import type { StoryLanguage } from './types';
import { getVoiceFor, speechRateFor } from './voice';

/** Why a narration ended. */
export type EndReason =
  | 'finished'
  | 'skipped'
  | 'paused'
  | 'stopped'
  | 'error'
  | 'timeout'
  | 'no_voice'; // the phone never started speaking

/** If the phone has not started speaking after this long, the voice is not working. */
const START_TIMEOUT_MS = 12000;

type OnEnd = (reason: EndReason, listenedSeconds: number) => void;

type Utterance = {
  token: number;
  startedAt: number;
  /** True once the phone reports that it has begun to speak. */
  voiceStarted: boolean;
  startTimer: ReturnType<typeof setTimeout> | null;
  maxMs: number;
  onEnd: OnEnd;
};

let current: Utterance | null = null;
let nextToken = 0;

function end(token: number, reason: EndReason) {
  if (!current || current.token !== token) return;
  const finished = current;
  current = null;
  if (finished.startTimer) clearTimeout(finished.startTimer);
  // A voice that was too slow must not start talking after we gave up on it.
  if (reason === 'no_voice' || reason === 'timeout') Speech.stop();
  finished.onEnd(reason, Math.round((Date.now() - finished.startedAt) / 1000));
}

/**
 * Speaks one story. `onEnd` is called exactly once, with the reason it ended
 * and how many seconds were heard.
 */
export function speakStory(text: string, onEnd: OnEnd, language: string = 'en') {
  const spokenLanguage: StoryLanguage = language === 'hi' ? 'hi' : 'en';
  // What the voice is given. Short forms and road numbers are written out.
  const spokenText = prepareForSpeech(text, spokenLanguage);
  // Cut off anything still playing. Nothing to stop on a quiet phone.
  if (current) stopSpeaking('stopped');
  const token = ++nextToken;
  current = {
    token,
    startedAt: Date.now(),
    voiceStarted: false,
    startTimer: setTimeout(() => {
      if (current?.token === token && !current.voiceStarted) end(token, 'no_voice');
    }, START_TIMEOUT_MS),
    // Safety net in case the phone never reports that speech ended:
    // allow about 3 words per second at the slowest, and at least 30 seconds.
    maxMs: Math.max(30000, spokenText.length * 150),
    onEnd,
  };
  // One sentence at a time. The phone queues them, so the first sentence
  // starts quickly even on a slow voice, and the rest follow without a gap.
  const sentences = splitSentences(spokenText);
  sentences.forEach((sentence, index) => {
    const last = index === sentences.length - 1;
    Speech.speak(sentence, {
      language: spokenLanguage,
      voice: getVoiceFor(spokenLanguage),
      rate: speechRateFor(spokenLanguage),
      onStart: () => {
        if (current?.token === token) current.voiceStarted = true;
      },
      onDone: () => {
        if (last) end(token, 'finished');
      },
      onStopped: () => end(token, 'stopped'),
      onError: () => end(token, 'error'),
    });
  });
}

/** Splits at the end of each sentence. Hindi uses "।" as its full stop. */
export function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?।]+[.!?।]+["')\]]*\s*|[^.!?।]+$/g) ?? [text];
  const sentences = parts.map(part => part.trim()).filter(Boolean);
  return sentences.length ? sentences : [text];
}

/** True while a story is being spoken. */
export function isSpeaking(): boolean {
  if (!current) return false;
  const elapsed = Date.now() - current.startedAt;
  // Timers can be late in the background, so check here as well.
  if (!current.voiceStarted && elapsed > START_TIMEOUT_MS) {
    end(current.token, 'no_voice');
    return false;
  }
  if (elapsed > current.maxMs) {
    end(current.token, 'timeout');
    return false;
  }
  return true;
}

export function stopSpeaking(reason: EndReason = 'stopped') {
  if (current) end(current.token, reason);
  Speech.stop();
}

/** Speaks one short line and reports whether the phone's voice works. */
export function testVoice(
  language: StoryLanguage = 'en',
): Promise<{ reason: EndReason; seconds: number }> {
  const line =
    language === 'hi'
      ? 'यह सफ़रनामा है। आपकी आवाज़ ठीक काम कर रही है।'
      : 'This is Safarnama. Your voice is working.';
  return new Promise(resolve => {
    speakStory(line, (reason, seconds) => resolve({ reason, seconds }), language);
  });
}
