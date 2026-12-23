import { Directory, File, Paths } from 'expo-file-system';
import * as Network from 'expo-network';
import { markStep } from './diagnostics';
import { getSettings } from './settings';
import type { Story } from './types';

/**
 * Recorded voice for stories. The server sends a link to a recorded file with
 * each story. The phone saves the file, so a story can be told with no signal.
 * If a file is missing, the story is told with the phone's own voice.
 *
 * Nothing here may ever stop a story from being told: every call swallows its
 * own errors.
 */

const FOLDER = 'story-audio';
/** Files kept on the phone. Older ones are removed after this. */
const MAX_FILES = 700;
/** A real recording is far bigger than this. Smaller means a broken download. */
const MIN_BYTES = 2000;
const PARALLEL = 3;

function folder(): Directory {
  return new Directory(Paths.document, FOLDER);
}

/** One file name per recording. It carries the text fingerprint, so edited stories get a new file. */
function fileNameFor(url: string): string {
  return url
    .split('?')[0]
    .split('/')
    .slice(-2)
    .join('_')
    .replace(/[^A-Za-z0-9._-]/g, '_');
}

/** Where this story's recording is on the phone, or null when it has not been saved. */
export function cachedAudioUri(story: Pick<Story, 'audioUrl'>): string | null {
  if (!story.audioUrl) return null;
  try {
    const file = new File(folder(), fileNameFor(story.audioUrl));
    return file.exists && file.size >= MIN_BYTES ? file.uri : null;
  } catch {
    return null;
  }
}

export type AudioProgress = {
  /** Stories that have a recording on the phone. */
  saved: number;
  /** Stories that have a recording on the server. */
  total: number;
};

export function countAudio(stories: Story[]): AudioProgress {
  const withAudio = stories.filter(story => story.audioUrl);
  return {
    total: withAudio.length,
    saved: withAudio.filter(story => cachedAudioUri(story)).length,
  };
}

/** True when the phone is on Wi-Fi (or a cable). */
async function onWifi(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    return (
      state.type === Network.NetworkStateType.WIFI ||
      state.type === Network.NetworkStateType.ETHERNET
    );
  } catch {
    return false;
  }
}

let running = false;

/**
 * Saves the recordings for these stories, nearest first. Normally it waits for
 * Wi-Fi, so it does not use the listener's mobile data. `force` is for the
 * "Download now" button: the listener asked for it, so any network is fine.
 */
export async function downloadAudioFor(
  stories: Story[],
  options: { force?: boolean; onProgress?: (progress: AudioProgress) => void } = {},
): Promise<AudioProgress> {
  const wanted = stories.filter(story => story.audioUrl);
  const finish = () => countAudio(stories);
  if (running || !wanted.length) return finish();
  if (!options.force && !getSettings().audioOnMobileData && !(await onWifi())) {
    markStep('Story audio waits for Wi-Fi');
    return finish();
  }

  running = true;
  try {
    const target = folder();
    if (!target.exists) target.create({ intermediates: true });
    const todo = wanted.filter(story => !cachedAudioUri(story));
    markStep(`Saving story audio: ${todo.length} files`);
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const story = todo[next++];
        try {
          const name = fileNameFor(story.audioUrl!);
          const part = new File(target, `${name}.part`);
          await File.downloadFileAsync(story.audioUrl!, part, { idempotent: true });
          if (part.size >= MIN_BYTES) {
            const done = new File(target, name);
            if (done.exists) done.delete();
            part.move(done);
          } else if (part.exists) {
            part.delete();
          }
        } catch {
          // No signal or a bad link. This story will use the phone voice.
        }
        options.onProgress?.(countAudio(stories));
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    pruneAudio(stories);
  } catch {
    // Saving audio is only a help. It must never break a drive.
  } finally {
    running = false;
  }
  const result = finish();
  markStep(`Story audio saved: ${result.saved} of ${result.total}`);
  return result;
}

/** Removes the oldest recordings when there are too many, keeping those for the current stories. */
function pruneAudio(current: Story[]) {
  try {
    const target = folder();
    if (!target.exists) return;
    const files = target.list().filter((item): item is File => item instanceof File);
    // Half-finished downloads from an earlier run.
    for (const file of files) {
      if (file.name.endsWith('.part')) file.delete();
    }
    const keep = new Set(current.filter(story => story.audioUrl).map(story => fileNameFor(story.audioUrl!)));
    const done = files.filter(file => file.name.endsWith('.mp3'));
    if (done.length <= MAX_FILES) return;
    const old = done
      .filter(file => !keep.has(file.name))
      .sort((a, b) => (a.lastModified ?? 0) - (b.lastModified ?? 0));
    for (const file of old.slice(0, done.length - MAX_FILES)) file.delete();
  } catch {
    // Tidying up can wait until next time.
  }
}
