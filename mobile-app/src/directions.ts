import type { Story } from './types';

/**
 * "Take me there": a link that opens driving directions to a food story's place
 * in the maps app. It is offered only for food stories whose pin is exact, so
 * nobody is sent to the wrong lane. This file has no phone-specific code, so it
 * is easy to test.
 */

/** True when the story is a food story with an exact pin and a place to go to. */
export function canTakeMeThere(story: Story | null | undefined): boolean {
  if (!story || story.coordinateQuality !== 'exact') return false;
  // Food stories only: a place to eat is a place a passenger may want to go to.
  if (story.category !== 'food') return false;
  // A road story is about a whole road, so it has no one place to drive to.
  if (story.routeLine && story.routeLine.length) return false;
  const point = story.point;
  return Boolean(
    point && Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
      Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180,
  );
}

/** The link that opens driving directions to the story's pin, or null when it should not be offered. */
export function directionsUrl(story: Story | null | undefined): string | null {
  if (!canTakeMeThere(story)) return null;
  const { lat, lng } = story!.point!;
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=driving`;
}

/**
 * A link that shows a story's pin on the map, with no directions. It is for
 * the editor's review, to check where a pin really is. Any story with a place has one.
 */
export function pinUrl(story: Pick<Story, 'point'> | null | undefined): string | null {
  const point = story?.point;
  if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  if (Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return null;
  return `https://www.google.com/maps/search/?api=1&query=${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}
