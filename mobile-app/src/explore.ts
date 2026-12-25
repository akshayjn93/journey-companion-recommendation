import * as Location from 'expo-location';
import {
  chooseNext,
  DESTINATION_GAP_MS,
  findAhead,
  findAtDestination,
  findNearby,
  HeadingTracker,
  isFood,
  isRoad,
  bearingDegrees,
  PaceTracker,
  ROAD_QUIET_MS,
  WALK_GAP_MS,
  WALK_RADIUS_METERS,
} from './ahead';
import { fetchNearbyStories } from './api';
import { recordDownload } from './connection';
import { keepVoiceWarm } from './narration';
import { downloadAudioFor, saveFirstAudio } from './storyAudio';
import { markStep, recordError } from './diagnostics';
import { haversineMeters, pointAhead } from './geo';
import type { Story, StoryLanguage, TriggerPoint } from './types';
import {
  canStartNow,
  currentGapMs,
  gapSecondsLeft,
  playNext,
  queueStory,
  type Position,
} from './playback';
import { fitsDiet } from './interests';
import type { Place } from './places';
import { getSettings } from './settings';
import {
  getState,
  readExplorePlayed,
  replaceNearbyStories,
  resetJourneyState,
  setState,
} from './store';

/**
 * Explore mode: no route and no journey ID. The phone downloads the stories
 * around it once, then picks what to tell from its location and heading. It
 * keeps working without signal until the traveller leaves the downloaded area.
 */

export const EXPLORE_JOURNEY_ID = 'explore';

/** How far around the traveller stories are downloaded. */
const DOWNLOAD_RADIUS_METERS = 100000;
/** Download again after moving this far from the centre of the last download. */
const REFRESH_AFTER_METERS = 40000;
/** If a refresh fails (no signal), wait this long before trying again. */
const REFRESH_RETRY_MS = 3 * 60 * 1000;
/** The first download can be slow when the server is waking up. */
const FIRST_DOWNLOAD_TIMEOUT_MS = 70000;
const REFRESH_TIMEOUT_MS = 20000;
/**
 * Stories are also downloaded around a point this far ahead, in the direction
 * of travel. On a long trip the signal can drop for an hour. Stories already
 * on the phone for the next 200 km or so keep the trip going.
 */
const LOOKAHEAD_METERS = 120000;
/** Stories ahead of the traveller are kept up to this far. */
const KEEP_AHEAD_METERS = 260000;
/** Stories behind the traveller are kept only this far. */
const KEEP_BEHIND_METERS = 40000;
/** With no known direction, keep stories this close. */
const KEEP_ANY_DIRECTION_METERS = 150000;
/**
 * Most stories kept on the phone at once. The saved list must stay under about
 * 2 MB (an Android limit on one stored value); a Hindi story is about 2 KB.
 */
const MAX_KEPT_STORIES = 800;

const heading = new HeadingTracker();
const pace = new PaceTracker();
let refreshing = false;
let lastRefreshAttemptAt = 0;

/** The place the listener said they are heading to, if any. Kept for this drive only. */
let destination: Place | null = null;

/** How many unplayed stories were close enough to tell at the last step. */
let lastTellableCount: number | undefined;
let lastHeading: number | null = null;
export function lastExploreInfo() {
  return { tellable: lastTellableCount, heading: lastHeading };
}

export function setDestination(place: Place | null) {
  destination = place;
}

export function resetExplore() {
  heading.reset();
  pace.reset();
  refreshing = false;
  lastRefreshAttemptAt = 0;
}

/** Finds the phone, downloads the stories around it, and saves them. */
export async function prepareExplore(
  apiBase: string,
  language: StoryLanguage = 'en',
): Promise<{ ok: boolean; message: string }> {
  await markStep('Asking for location permission');
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    return { ok: false, message: 'Location permission (while using the app) was denied.' };
  }

  await markStep('Finding where you are');
  const fix =
    (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 })) ??
    (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  const center = { lng: fix.coords.longitude, lat: fix.coords.latitude };

  await markStep('Downloading stories near you');
  // With a destination chosen, also download ahead, towards it.
  const toward = destination
    ? bearingDegrees(center, destination)
    : null;
  const result = {
    stories: await fetchWithLookahead(apiBase, center, toward, FIRST_DOWNLOAD_TIMEOUT_MS, language),
  };
  recordDownload(true);
  await markStep(`Nearby stories downloaded, ${result.stories.length} stories`);
  if (!result.stories.length) {
    return {
      ok: false,
      message: `No stories within ${DOWNLOAD_RADIUS_METERS / 1000} km of you yet.`,
    };
  }

  // Stories told in earlier explore sessions stay marked as played.
  const playedIds = await readExplorePlayed();
  const fresh = result.stories.filter(story => !playedIds.includes(story.id)).length;
  if (!fresh) {
    return {
      ok: false,
      message: `You have heard all ${result.stories.length} stories near you in the last 14 days. They come back after 14 days, or tap "Forget played stories" to hear them now.`,
    };
  }

  resetExplore();
  resetJourneyState(EXPLORE_JOURNEY_ID, result.stories, { apiBase, center, playedIds, language });
  // The nearest few recordings are saved first (waiting at most 8 seconds), so
  // the first stories already have the recorded voice. The rest saves while driving.
  await saveFirstAudio(result.stories, center);
  downloadAudioFor(result.stories, center).catch(() => {});
  return { ok: true, message: `${fresh} new stories saved.` };
}

/**
 * Downloads the stories around the phone for the preview screen. It does not
 * start a drive and does not touch the saved journey.
 */
export async function fetchNearbyForPreview(apiBase: string, language: StoryLanguage) {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new Error('Location permission (while using the app) was denied.');
  }
  const fix =
    (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 })) ??
    (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  const center = { lng: fix.coords.longitude, lat: fix.coords.latitude };
  return fetchNearbyStories(
    apiBase,
    center,
    DOWNLOAD_RADIUS_METERS,
    FIRST_DOWNLOAD_TIMEOUT_MS,
    language,
  );
}

/**
 * Downloads the stories around `center`, and also around a point ahead when
 * the direction of travel is known. Failing to get the area ahead is fine:
 * only the area around `center` has to work.
 */
async function fetchWithLookahead(
  apiBase: string,
  center: TriggerPoint,
  bearing: number | null,
  timeoutMs: number,
  language: StoryLanguage,
): Promise<Story[]> {
  const aroundHere = fetchNearbyStories(apiBase, center, DOWNLOAD_RADIUS_METERS, timeoutMs, language);
  let ahead: Promise<Story[]> = Promise.resolve([]);
  if (bearing !== null) {
    const [lng, lat] = pointAhead([center.lng, center.lat], bearing, LOOKAHEAD_METERS);
    ahead = fetchNearbyStories(apiBase, { lng, lat }, DOWNLOAD_RADIUS_METERS, timeoutMs, language)
      .then(result => result.stories)
      .catch(() => []);
  }
  const here = (await aroundHere).stories;
  const seen = new Set(here.map(story => story.id));
  return [...here, ...(await ahead).filter(story => !seen.has(story.id))];
}

/**
 * Joins a fresh download with the stories already on the phone. Stories ahead
 * are kept (they were downloaded in advance), stories far behind are dropped,
 * and the story playing now or waiting to play is never dropped.
 */
function mergeKept(
  fresh: Story[],
  old: Story[],
  here: TriggerPoint,
  headingDeg: number | null,
  mustKeep: ReadonlySet<string>,
): Story[] {
  const byId = new Map(fresh.map(story => [story.id, story]));
  for (const story of old) if (!byId.has(story.id)) byId.set(story.id, story);
  const kept: { story: Story; d: number }[] = [];
  for (const story of byId.values()) {
    const point = story.point ?? story.triggerPoint;
    if (!point) {
      if (mustKeep.has(story.id)) kept.push({ story, d: 0 });
      continue;
    }
    const d = haversineMeters([here.lng, here.lat], [point.lng, point.lat]);
    let keep = mustKeep.has(story.id);
    if (!keep) {
      if (headingDeg === null) {
        keep = d <= KEEP_ANY_DIRECTION_METERS;
      } else {
        const turn = bearingDegrees(here, point) - headingDeg;
        const angle = Math.abs(((turn + 540) % 360) - 180);
        keep = angle <= 100 ? d <= KEEP_AHEAD_METERS : d <= KEEP_BEHIND_METERS;
      }
    }
    if (keep) kept.push({ story, d });
  }
  kept.sort((a, b) => a.d - b.d);
  return kept.slice(0, MAX_KEPT_STORIES).map(item => item.story);
}

/** Downloads a fresh set of stories once the traveller has moved far enough. */
function refreshIfNeeded(position: Position) {
  const { apiBase, center, storyLanguage } = getState();
  if (!apiBase || !center || refreshing) return;
  const moved = haversineMeters([center.lng, center.lat], [position.lng, position.lat]);
  if (moved < REFRESH_AFTER_METERS) return;
  if (Date.now() - lastRefreshAttemptAt < REFRESH_RETRY_MS) return;

  refreshing = true;
  lastRefreshAttemptAt = Date.now();
  const newCenter = { lng: position.lng, lat: position.lat };
  fetchWithLookahead(apiBase, newCenter, lastHeading, REFRESH_TIMEOUT_MS, storyLanguage)
    .then(fetched => {
      // Ignore the result if driving stopped or a new journey started meanwhile.
      const now = getState();
      if (!now.isDriving || now.mode !== 'explore' || now.center !== center) return;
      // Stories ahead stay on the phone, stories far behind go, and the story
      // playing or waiting is never dropped.
      const mustKeep = new Set(now.queuedIds);
      if (now.currentStoryId) mustKeep.add(now.currentStoryId);
      const merged = mergeKept(fetched, now.stories, newCenter, lastHeading, mustKeep);
      replaceNearbyStories(merged, newCenter);
      downloadAudioFor(merged, newCenter).catch(() => {});
      recordDownload(true);
      markStep(`Nearby stories refreshed, ${fetched.length} downloaded, ${merged.length} kept`);
    })
    .catch(() => {
      // No signal is normal on the highway. The saved stories keep working.
      recordDownload(false);
    })
    .finally(() => {
      refreshing = false;
    });
}

function kmText(meters: number): string {
  return meters < 950 ? `${Math.round(meters / 50) * 50} m` : `${(meters / 1000).toFixed(1)} km`;
}

/** Runs on every GPS update in explore mode. */
export function exploreStep(position: Position, gpsHeadingDeg: number | null | undefined) {
  refreshIfNeeded(position);

  const headingDeg = heading.update(position, gpsHeadingDeg, position.speedKmh);
  lastHeading = headingDeg;
  lastTellableCount = undefined;
  const walkingPace = pace.update(position, Date.now(), position.speedKmh);
  const state = getState();

  if (state.isPaused) {
    setState({ statusMessage: 'Stories are paused.' });
    return;
  }

  const settings = getSettings();
  keepVoiceWarm(settings.storyLanguage);
  // A vegetarian is never told about a place that serves meat.
  const stories = state.stories.filter(item => fitsDiet(item, settings.diet));

  const last = state.stories.find(item => item.id === state.currentStoryId);
  const choice = { lastWasFood: last ? isFood(last) : null, interests: settings.interests };

  // At walking pace, tell what is close by, in any direction. The direction
  // of travel is not reliable this slow, and in a crowded bazaar the shop
  // beside you matters more than one two kilometres ahead.
  let next = walkingPace
    ? chooseNext(
        findNearby(stories, state.triggeredIds, position, WALK_RADIUS_METERS),
        choice,
      )
    : null;
  let closeBy = next !== null;
  let atDestination = false;
  let upcoming: ReturnType<typeof findAhead>['upcoming'] = null;

  // Heading to a place: once near it, its stories come first.
  if (!next && destination) {
    next = chooseNext(findAtDestination(stories, state.triggeredIds, position, destination), choice);
    atDestination = next !== null;
  }

  if (!next) {
    if (headingDeg === null) {
      setState({ statusMessage: 'Working out which way you are heading. Keep driving.' });
      return;
    }
    const ahead = findAhead(stories, state.triggeredIds, position, headingDeg);
    lastTellableCount = ahead.tellable.length;
    next = chooseNext(ahead.tellable, choice);
    upcoming = ahead.upcoming;
  }

  // Stories that are right beside the listener can follow each other sooner.
  let gapMs = closeBy
    ? Math.min(WALK_GAP_MS, currentGapMs())
    : atDestination
      ? Math.min(DESTINATION_GAP_MS, currentGapMs())
      : currentGapMs();
  // A road story fills a long silence only.
  if (next && isRoad(next.story)) gapMs = Math.max(gapMs, ROAD_QUIET_MS);

  try {
    // The story is picked only at the moment it can play, so it is always
    // the right one for where the listener is now, never a stale choice.
    if (next && canStartNow(gapMs)) {
      queueStory(next.story, position);
      if (playNext(position, gapMs)) return;
    } else {
      playNext(position);
    }
  } catch (err) {
    recordError('Explore step', err);
  }

  if (getState().isSpeaking) return; // keep the "Playing ..." message

  if (next) {
    const minutes = Math.ceil(gapSecondsLeft(gapMs) / 60);
    setState({
      statusMessage: closeBy
        ? `Close by: "${next.story.title}", in about ${minutes} min.`
        : atDestination
          ? `Near ${destination?.name}: "${next.story.title}", in about ${minutes} min.`
          : `Next up: "${next.story.title}", in about ${minutes} min.`,
    });
  } else if (upcoming) {
    setState({
      statusMessage: `Next up: "${upcoming.story.title}", about ${kmText(upcoming.aheadMeters)} ahead.`,
    });
  } else {
    setState({
      statusMessage: 'No stories just ahead. Enjoy the quiet.',
    });
  }
}
