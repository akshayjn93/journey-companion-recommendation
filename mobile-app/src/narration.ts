import * as Speech from 'expo-speech';
import { holdAudioFocus, playChime, releaseAudioFocus } from './audioFocus';
import { getSettings } from './settings';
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

/** `startDelaySeconds`: how long the phone took to begin speaking. Missing if it never did. */
type OnEnd = (reason: EndReason, listenedSeconds: number, startDelaySeconds?: number) => void;

type Utterance = {
  token: number;
  startedAt: number;
  /** True once the phone reports that it has begun to speak. */
  voiceStarted: boolean;
  /** When the phone was asked to speak (after the chime). */
  speakAt?: number;
  /** When the phone began to speak. */
  spokeAt?: number;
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
  // Other apps' music comes back to full volume.
  releaseAudioFocus();
  // A voice that was too slow must not start talking after we gave up on it.
  if (reason === 'no_voice' || reason === 'timeout') Speech.stop();
  finished.onEnd(
    reason,
    Math.round((Date.now() - finished.startedAt) / 1000),
    // From the moment the phone was asked to speak, so the chime is not counted as a slow start.
    finished.spokeAt ? Math.round((finished.spokeAt - (finished.speakAt ?? finished.startedAt)) / 100) / 10 : undefined,
  );
}

/**
 * Speaks one story. `onEnd` is called exactly once, with the reason it ended
 * and how many seconds were heard.
 */
export function speakStory(
  text: string,
  onEnd: OnEnd,
  language: string = 'en',
  options: { plain?: boolean } = {},
) {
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
  // The whole story in one piece. Speaking it sentence by sentence made the
  // voice stop and start again between sentences.
  const speak = () => {
    // Stopped or replaced while the chime was playing.
    if (!current || current.token !== token) return;
    current.speakAt = Date.now();
    Speech.speak(spokenText, {
      language: spokenLanguage,
      voice: getVoiceFor(spokenLanguage),
      rate: speechRateFor(spokenLanguage),
      onStart: () => {
        if (current?.token === token && !current.voiceStarted) {
          current.voiceStarted = true;
          current.spokeAt = Date.now();
        }
      },
      onDone: () => end(token, 'finished'),
      onStopped: () => end(token, 'stopped'),
      onError: () => end(token, 'error'),
    });
  };

  // First the audio around the story (music turned down, then the chime), and
  // only then the story itself. A voice test skips both.
  const { lowerMusic, chime } = getSettings();
  if (options.plain || (!lowerMusic && !chime)) {
    speak();
    return;
  }
  (async () => {
    if (lowerMusic) await holdAudioFocus();
    if (chime) await playChime();
    speak();
  })();
}

/** How often a silent word is sent to keep the phone's speech engine awake. */
const WARM_EVERY_MS = 2.5 * 60 * 1000;
let lastWarmAt = 0;

/**
 * After a long silence the phone's speech engine goes cold, and the next story
 * can take about 10 seconds to start. A silent word every couple of minutes
 * keeps it ready. Does nothing while a story is playing.
 */
export function keepVoiceWarm(language: StoryLanguage) {
  if (current) return;
  const now = Date.now();
  if (now - lastWarmAt < WARM_EVERY_MS) return;
  lastWarmAt = now;
  try {
    Speech.speak('.', {
      language,
      voice: getVoiceFor(language),
      rate: speechRateFor(language),
      volume: 0,
    });
  } catch {
    // Warming up is only a help. It must never break a drive.
  }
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
    speakStory(line, (reason, seconds) => resolve({ reason, seconds }), language, { plain: true });
  });
}
