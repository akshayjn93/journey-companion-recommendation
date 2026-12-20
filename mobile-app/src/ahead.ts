import { haversineMeters } from './geo';
import { isArea, isDetour, isMustHear, isNearbyTown, isWanted, type InterestKey } from './interests';
import type { Place } from './places';
import type { Story } from './types';

/**
 * Picks stories from the traveller's location and heading alone. No route is
 * needed. This file has no phone-specific code, so it is easy to test.
 */

/**
 * How close a story has to be before it is told. A story about one spot (a
 * bridge, a fort, a temple) only makes sense near that spot. Food places and
 * stories about a whole town or area can be told from further away, and
 * "must hear" stories get a little more room. A story gets the widest limit
 * that applies to it.
 */
export type Reach = { aheadMeters: number; sideMeters: number };

export const SPOT_REACH: Reach = { aheadMeters: 2000, sideMeters: 1000 };
export const MUST_HEAR_REACH: Reach = { aheadMeters: 3000, sideMeters: 3000 };
export const FOOD_REACH: Reach = { aheadMeters: 5000, sideMeters: 5000 };
export const AREA_REACH: Reach = { aheadMeters: 5000, sideMeters: 5000 };
/** A notable place a few km off the road, worth turning off for. */
export const DETOUR_REACH: Reach = { aheadMeters: 4000, sideMeters: 4000 };

/** A town well off a road that bypasses it: told up to 15 km to the side. */
export const NEARBY_TOWN_REACH: Reach = { aheadMeters: 10000, sideMeters: 15000 };

export function reachOf(story: Story): Reach {
  let reach = SPOT_REACH;
  const widen = (other: Reach) => {
    reach = {
      aheadMeters: Math.max(reach.aheadMeters, other.aheadMeters),
      sideMeters: Math.max(reach.sideMeters, other.sideMeters),
    };
  };
  if (isFood(story)) widen(FOOD_REACH);
  if (isArea(story)) widen(AREA_REACH);
  if (isDetour(story)) widen(DETOUR_REACH);
  if (isNearbyTown(story)) widen(NEARBY_TOWN_REACH);
  if (isMustHear(story)) widen(MUST_HEAR_REACH);
  return reach;
}

/**
 * A road story is about a road, not a spot. It is told whenever the listener
 * is on its line, and is only a filler: any other story in reach goes first.
 */
export const ROAD_REACH_METERS = 400;
/**
 * A road story waits until the road has been quiet this long, so it fills a
 * real silence instead of using itself up in the first quiet minute.
 */
export const ROAD_QUIET_MS = 12 * 60 * 1000;

export function isRoad(story: Story): boolean {
  return Array.isArray(story.routeLine) && story.routeLine.length >= 2;
}

/** Shortest distance in metres from a point to a line of [lng, lat] points. */
export function distanceToLineMeters(here: LngLat, line: readonly [number, number][]): number {
  const mPerDegLat = 111195;
  const mPerDegLng = mPerDegLat * Math.cos((here.lat * Math.PI) / 180);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - here.lng) * mPerDegLng;
    const ay = (line[i - 1][1] - here.lat) * mPerDegLat;
    const bx = (line[i][0] - here.lng) * mPerDegLng;
    const by = (line[i][1] - here.lat) * mPerDegLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** A story behind the listener by up to this much can still be told, to allow for GPS error. */
export const BEHIND_GRACE_METERS = 200;
/** Below this speed the phone's heading is not reliable. */
export const MIN_HEADING_SPEED_KMH = 10;
/** Our own heading is worked out again each time the phone moves this far. */
export const HEADING_STEP_METERS = 150;

export type LngLat = { lng: number; lat: number };

export type AheadCandidate = {
  story: Story;
  distanceMeters: number;
  /** Distance along the direction of travel. Negative means behind. */
  aheadMeters: number;
  /** Distance to the side of the direction of travel. */
  sideMeters: number;
};

/** Compass bearing in degrees (0 = north, 90 = east) from one point to another. */
export function bearingDegrees(from: LngLat, to: LngLat): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Where a story sits compared to the traveller's position and heading. */
export function locate(story: Story, here: LngLat, headingDeg: number): AheadCandidate | null {
  if (isRoad(story)) {
    const distanceMeters = distanceToLineMeters(here, story.routeLine!);
    return { story, distanceMeters, aheadMeters: 0, sideMeters: distanceMeters };
  }
  const point = story.point ?? story.triggerPoint;
  if (!point) return null;
  const distanceMeters = haversineMeters([here.lng, here.lat], [point.lng, point.lat]);
  const angle = ((bearingDegrees(here, point) - headingDeg) * Math.PI) / 180;
  return {
    story,
    distanceMeters,
    aheadMeters: distanceMeters * Math.cos(angle),
    sideMeters: Math.abs(distanceMeters * Math.sin(angle)),
  };
}

export function isTellable(candidate: AheadCandidate): boolean {
  if (isRoad(candidate.story)) return candidate.distanceMeters <= ROAD_REACH_METERS;
  const reach = reachOf(candidate.story);
  return (
    candidate.aheadMeters >= -BEHIND_GRACE_METERS &&
    candidate.aheadMeters <= reach.aheadMeters &&
    candidate.sideMeters <= reach.sideMeters
  );
}

/**
 * Unplayed stories in front of the traveller, nearest first. `tellable` are
 * close enough to tell now. `upcoming` is the nearest one still further ahead
 * in the same corridor, used only for the status line.
 */
export function findAhead(
  stories: Story[],
  excludeIds: ReadonlySet<string>,
  here: LngLat,
  headingDeg: number,
): { tellable: AheadCandidate[]; upcoming: AheadCandidate | null } {
  const tellable: AheadCandidate[] = [];
  let upcoming: AheadCandidate | null = null;

  for (const story of stories) {
    if (excludeIds.has(story.id)) continue;
    const candidate = locate(story, here, headingDeg);
    if (!candidate) continue;
    if (isTellable(candidate)) {
      tellable.push(candidate);
    } else if (
      !isRoad(story) &&
      candidate.aheadMeters > reachOf(story).aheadMeters &&
      // The corridor is allowed to widen with distance, because roads bend.
      candidate.sideMeters <= Math.max(reachOf(story).sideMeters, candidate.aheadMeters * 0.1) &&
      (!upcoming || candidate.distanceMeters < upcoming.distanceMeters)
    ) {
      upcoming = candidate;
    }
  }

  tellable.sort(
    (a, b) => a.distanceMeters - b.distanceMeters || a.story.id.localeCompare(b.story.id),
  );
  return { tellable, upcoming };
}

/**
 * Keeps track of the direction of travel. It trusts the phone's GPS heading
 * when the car is moving, and otherwise works it out from how the phone has
 * moved. Standing still keeps the last known heading.
 */
export class HeadingTracker {
  private anchor: LngLat | null = null;
  private heading: number | null = null;

  update(here: LngLat, gpsHeadingDeg?: number | null, speedKmh?: number): number | null {
    const gpsUsable =
      typeof gpsHeadingDeg === 'number' &&
      gpsHeadingDeg >= 0 &&
      gpsHeadingDeg <= 360 &&
      speedKmh !== undefined &&
      speedKmh >= MIN_HEADING_SPEED_KMH;

    if (!this.anchor) {
      this.anchor = here;
    } else if (
      haversineMeters([this.anchor.lng, this.anchor.lat], [here.lng, here.lat]) >=
      HEADING_STEP_METERS
    ) {
      if (!gpsUsable) this.heading = bearingDegrees(this.anchor, here);
      this.anchor = here;
    }

    if (gpsUsable) this.heading = gpsHeadingDeg as number;
    return this.heading;
  }

  reset() {
    this.anchor = null;
    this.heading = null;
  }
}

/** True for a story about a place to eat or drink. */
export function isFood(story: Story): boolean {
  return story.category === 'food';
}

/**
 * Chooses which of the tellable stories to tell next.
 *
 * Normally that is the nearest one. But food places sit close together, and
 * with a quiet gap between stories most of them would never get a turn. So
 * when both kinds are within range, the app takes turns: after a place story
 * it tells the nearest food story, and after a food story the nearest place
 * story. If only one kind is in range, it just tells the nearest.
 */
export function pickNext(
  tellable: AheadCandidate[],
  lastWasFood: boolean | null,
): AheadCandidate | null {
  if (!tellable.length) return null;
  if (lastWasFood === null) return tellable[0];
  const otherKind = tellable.find(candidate => isFood(candidate.story) !== lastWasFood);
  return otherKind ?? tellable[0];
}

/**
 * The full choice of what to tell next, in order:
 * 1. Keep to the kinds of story the listener asked for. This is a preference,
 *    not a filter: if nothing they asked for is in range, anything may play,
 *    because silence on a road with few stories is worse.
 * 2. A story marked "must hear" goes first.
 * 3. Otherwise take turns between food and place stories, nearest first.
 */
export function chooseNext(
  tellable: AheadCandidate[],
  options: { lastWasFood: boolean | null; interests: readonly InterestKey[] },
): AheadCandidate | null {
  if (!tellable.length) return null;
  const wanted = tellable.filter(candidate => isWanted(candidate.story, options.interests));
  const preferred = wanted.length ? wanted : tellable;
  // A road story is only a filler: any other story in reach goes first.
  const placeStories = preferred.filter(candidate => !isRoad(candidate.story));
  const pool = placeStories.length ? placeStories : preferred;
  const mustHear = pool.find(candidate => isMustHear(candidate.story));
  return mustHear ?? pickNext(pool, options.lastWasFood);
}

// ---- Heading to a place ---------------------------------------------------

/**
 * Stories of the place the listener is heading to start this far from the
 * place's edge (so this far plus the place's radius from its centre).
 */
export const DESTINATION_START_METERS = 10000;
/** Stories of the destination can follow each other this soon. */
export const DESTINATION_GAP_MS = 2 * 60 * 1000;

/**
 * Only town-level stories are told early because the listener is heading to
 * the place: a whole town, a must-hear, a food place, or a town just off the
 * road. A story about one spot (a bridge, a barrage, a gate) waits until the
 * listener is near it, under the normal rules.
 */
export function isDestinationStory(story: Story): boolean {
  return isFood(story) || isArea(story) || isMustHear(story) || isNearbyTown(story);
}

/**
 * Unplayed stories that belong to the destination, once the listener is
 * close enough to it. Direction does not matter: the listener is going
 * there, so its stories are worth hearing early. Nearest to the listener
 * first, and `chooseNext` puts "must hear" stories ahead of the rest.
 */
export function findAtDestination(
  stories: Story[],
  excludeIds: ReadonlySet<string>,
  here: LngLat,
  place: Place,
): AheadCandidate[] {
  const toPlace = haversineMeters([here.lng, here.lat], [place.lng, place.lat]);
  if (toPlace > DESTINATION_START_METERS + place.radiusMeters) return [];
  const found: AheadCandidate[] = [];
  for (const story of stories) {
    if (excludeIds.has(story.id)) continue;
    if (isRoad(story)) continue;
    if (!isDestinationStory(story)) continue;
    const point = story.point ?? story.triggerPoint;
    if (!point) continue;
    if (haversineMeters([place.lng, place.lat], [point.lng, point.lat]) > place.radiusMeters) continue;
    const distanceMeters = haversineMeters([here.lng, here.lat], [point.lng, point.lat]);
    found.push({ story, distanceMeters, aheadMeters: distanceMeters, sideMeters: 0 });
  }
  found.sort((a, b) => a.distanceMeters - b.distanceMeters || a.story.id.localeCompare(b.story.id));
  return found;
}

// ---- Walking pace ---------------------------------------------------------

/** At or below this speed the listener is on foot, parked, or crawling in traffic. */
export const WALK_SPEED_KMH = 8;
/** At walking pace, only stories this close are told, whatever the direction. */
export const WALK_RADIUS_METERS = 400;
/** At walking pace, stories that are this close can follow each other sooner. */
export const WALK_GAP_MS = 2 * 60 * 1000;

/** Unplayed stories within a small circle around the listener, nearest first. */
export function findNearby(
  stories: Story[],
  excludeIds: ReadonlySet<string>,
  here: LngLat,
  radiusMeters: number,
): AheadCandidate[] {
  const close: AheadCandidate[] = [];
  for (const story of stories) {
    if (excludeIds.has(story.id)) continue;
    if (isRoad(story)) continue; // a road story has no single spot to be close to
    const point = story.point ?? story.triggerPoint;
    if (!point) continue;
    const distanceMeters = haversineMeters([here.lng, here.lat], [point.lng, point.lat]);
    if (distanceMeters <= radiusMeters) {
      close.push({ story, distanceMeters, aheadMeters: distanceMeters, sideMeters: 0 });
    }
  }
  close.sort((a, b) => a.distanceMeters - b.distanceMeters || a.story.id.localeCompare(b.story.id));
  return close;
}

/**
 * Tells whether the listener is moving at walking pace. It needs two slow
 * readings in a row, so one slow moment at a traffic light does not count.
 */
export class PaceTracker {
  private last: { here: LngLat; at: number } | null = null;
  private slowCount = 0;

  update(here: LngLat, atMs: number, gpsSpeedKmh?: number): boolean {
    let speedKmh: number | null = typeof gpsSpeedKmh === 'number' ? gpsSpeedKmh : null;
    if (this.last) {
      const seconds = (atMs - this.last.at) / 1000;
      if (seconds > 120) {
        // No reading for two minutes means the phone has barely moved.
        speedKmh = 0;
      } else if (speedKmh === null && seconds >= 1) {
        const meters = haversineMeters([this.last.here.lng, this.last.here.lat], [here.lng, here.lat]);
        speedKmh = (meters / seconds) * 3.6;
      }
    }
    this.last = { here, at: atMs };
    if (speedKmh === null) return this.slowCount >= 2;
    this.slowCount = speedKmh <= WALK_SPEED_KMH ? this.slowCount + 1 : 0;
    return this.slowCount >= 2;
  }

  reset() {
    this.last = null;
    this.slowCount = 0;
  }
}
