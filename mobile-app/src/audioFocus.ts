import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

/**
 * The sounds around a story: a soft chime before it, and a hold on the phone's
 * audio focus while it is spoken, so music from other apps is turned down and
 * comes back when the story ends. Nothing here may ever stop a story from
 * being told: every call swallows its own errors.
 *
 * The phone's text-to-speech voice does not take audio focus by itself in a
 * way that turns music down, so a silent sound is played in a loop for as long
 * as the story is spoken. That asks the phone to "duck" other audio.
 */

let configured = false;
let chime: AudioPlayer | null = null;
let hold: AudioPlayer | null = null;
let holding = false;

/** Sets how the app's sound behaves (silent switch, background, ducking). Safe to call often. */
export async function configureAudio(): Promise<void> {
  if (configured) return;
  configured = true;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'duckOthers',
    });
  } catch {
    configured = false;
  }
}

/** Starts holding the audio focus. Other apps' music is turned down. */
export async function holdAudioFocus(): Promise<void> {
  try {
    await configureAudio();
    if (!hold) {
      hold = createAudioPlayer(require('../assets/sounds/silence.wav'));
      hold.loop = true;
    }
    holding = true;
    hold.play();
  } catch {
    holding = false;
  }
}

/** Lets go of the audio focus. Other apps' music comes back to full volume. */
export function releaseAudioFocus(): void {
  if (!holding) return;
  holding = false;
  try {
    hold?.pause();
  } catch {
    // Nothing to do: the next story starts it again.
  }
}

/**
 * Plays the chime and resolves when it has finished, or after `maxMs`, so a
 * chime that fails to play never holds a story back.
 */
export function playChime(maxMs = 1600): Promise<void> {
  return new Promise<void>(resolve => {
    let done = false;
    let subscription: { remove: () => void } | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        subscription?.remove();
      } catch {
        // Already gone.
      }
      resolve();
    };
    const timer = setTimeout(finish, maxMs);
    (async () => {
      try {
        await configureAudio();
        if (!chime) chime = createAudioPlayer(require('../assets/sounds/chime.wav'));
        subscription = chime.addListener('playbackStatusUpdate', status => {
          if (status.didJustFinish) finish();
        });
        await chime.seekTo(0);
        chime.play();
      } catch {
        finish();
      }
    })();
  });
}
