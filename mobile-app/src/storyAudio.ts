import { Directory, File, Paths } from 'expo-file-system';
import * as Network from 'expo-network';
import { markStep } from './diagnostics';
import { haversineMeters } from './geo';
import type { Story, TriggerPoint } from './types';

/**
 * Recorded voice for stories. The server sends a link to a recorded file with
 * each story. The phone saves the file, so a story can be told with no signal.
 * If a file is missing, the story is told with the phone's own voice.
 *
 * Saving happens by itself, with no setting to find:
 * - on Wi-Fi: every story on the phone;
 * - on mobile data: only the 40 stories nearest to the traveller (about 8 MB);
 * - a story the listener picks by hand is saved first, on any network.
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
/** On mobile data, save only this many of the nearest stories. */
const MOBILE_DATA_LIMIT = 40;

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

/** Downloads in progress, so the same file is never fetched twice at once. */
const inflight = new Map<string, Promise<boolean>>();

/** Saves one recording. Resolves true when the file is on the phone. */
function saveOne(story: Story): Promise<boolean> {
  if (!story.audioUrl) return Promise.resolve(false);
  if (cachedAudioUri(story)) return Promise.resolve(true);
  const name = fileNameFor(story.audioUrl);
  const running = inflight.get(name);
  if (running) return running;
  const job = (async () => {
    try {
      const target = folder();
      if (!target.exists) target.create({ intermediates: true });
      const part = new File(target, `${name}.part`);
      await File.downloadFileAsync(story.audioUrl!, part, { idempotent: true });
      if (part.size >= MIN_BYTES) {
        const done = new File(target, name);
        if (done.exists) done.delete();
        part.move(done);
        return true;
      }
      if (part.exists) part.delete();
      return false;
    } catch {
      // No signal or a bad link. This story will use the phone voice.
      return false;
    } finally {
      inflight.delete(name);
    }
  })();
  inflight.set(name, job);
  return job;
}

/** Resolves with `value` after `ms`. Used so a slow download never holds a story back. */
function after<T>(ms: number, value: T): Promise<T> {
  return new Promise(resolve => setTimeout(() => resolve(value), ms));
}

/**
 * Saves one story's recording before it is told, for a story the listener
 * picked by hand. Works on any network. Gives up after `maxMs`.
 */
export function saveStoryAudio(story: Story, maxMs = 6000): Promise<boolean> {
  return Promise.race([saveOne(story), after(maxMs, false)]);
}

function storyPoint(story: Story): TriggerPoint | null {
  return story.point ?? story.triggerPoint ?? null;
}

/** Stories with a recording, nearest to `near` first. Without `near` the order is kept. */
function nearestFirst(stories: Story[], near?: TriggerPoint): Story[] {
  const withAudio = stories.filter(story => story.audioUrl);
  if (!near) return withAudio;
  const distance = (story: Story) => {
    const point = storyPoint(story);
    return point ? haversineMeters([near.lng, near.lat], [point.lng, point.lat]) : Infinity;
  };
  return withAudio
    .map(story => ({ story, d: distance(story) }))
    .sort((a, b) => a.d - b.d)
    .map(item => item.story);
}

/**
 * Saves the first few recordings (the nearest stories) and waits for them, up
 * to `maxMs`, so the first stories of a drive already have the recorded voice.
 * Works on any network: it is only a few files.
 */
export async function saveFirstAudio(
  stories: Story[],
  near: TriggerPoint,
  count = 5,
  maxMs = 8000,
): Promise<void> {
  const first = nearestFirst(stories, near).slice(0, count);
  await Promise.race([Promise.all(first.map(saveOne)), after(maxMs, null)]);
}

let running = false;

/**
 * Saves the recordings for these stories in the background, nearest first.
 * On Wi-Fi it saves all of them. On mobile data it saves only the nearest 40.
 */
export async function downloadAudioFor(stories: Story[], near?: TriggerPoint): Promise<void> {
  if (running) return;
  running = true;
  try {
    let list = nearestFirst(stories, near);
    if (!(await onWifi())) list = list.slice(0, MOBILE_DATA_LIMIT);
    const todo = list.filter(story => !cachedAudioUri(story));
    if (!todo.length) return;
    markStep(`Saving story audio: ${todo.length} files`);
    let next = 0;
    const worker = async () => {
      while (next < todo.length) await saveOne(todo[next++]);
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    pruneAudio(stories);
    markStep('Story audio saved');
  } catch {
    // Saving audio is only a help. It must never break a drive.
  } finally {
    running = false;
  }
}

/** Removes the oldest recordings when there are too many, keeping those for the current stories. */
function pruneAudio(current: Story[]) {
  try {
    const target = folder();
    if (!target.exists) return;
    const files = target.list().filter((item): item is File => item instanceof File);
    // Half-finished downloads from an earlier run.
    for (const file of files) {
      if (file.name.endsWith('.part') && !inflight.has(file.name.slice(0, -5))) file.delete();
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
