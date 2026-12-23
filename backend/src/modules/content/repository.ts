import { db } from '../../common/db.js';
import { dedupeStories } from './dedupe.js';

export type ContentCandidate = {
  id: string;
  content_key?: string;
  title: string;
  /** English title. Used to spot the same story in any language. */
  en_title?: string;
  short_description: string;
  long_description: string | null;
  narration_hint: string | null;
  category: string;
  tags: string[];
  interestingness: number;
  confidence: number;
  source_name: string;
  source_url: string | null;
  family_friendly: boolean;
  editorial_score: number | null;
  story_type: 'verified_fact' | 'local_tradition';
  distance_m: number;
  route_fraction?: number;
  route_length_m?: number;
  trigger_lng?: number;
  trigger_lat?: number;
};

const candidateSelect = `
  c.id,
  c.content_key,
  COALESCE(t.title, te.title) AS title,
  te.title AS en_title,
  COALESCE(t.short_description, te.short_description) AS short_description,
  COALESCE(t.long_description, te.long_description) AS long_description,
  COALESCE(t.narration_hint, te.narration_hint) AS narration_hint,
  c.category, c.tags, c.interestingness, c.confidence,
  c.source_name, c.source_url, c.family_friendly,
  c.editorial_score, c.story_type
`;

// The route fraction is clamped to 0..1 in the SQL below. For a story at the
// very end of the line PostGIS can return a hair over 1, and
// ST_LineInterpolatePoint then fails with "2nd arg isn't within [0,1]".
export async function findNearRoute(routeGeoJson: object, radiusMeters = 5000, language = 'en') {
  const sql = `
    SELECT ${candidateSelect},
      ST_Distance(c.location::geography, route.geom::geography) AS distance_m,
      LEAST(1, GREATEST(0, ST_LineLocatePoint(route.geom, c.location))) AS route_fraction,
      ST_Length(route.geom::geography) AS route_length_m,
      ST_X(ST_LineInterpolatePoint(route.geom, LEAST(1, GREATEST(0, ST_LineLocatePoint(route.geom, c.location))))) AS trigger_lng,
      ST_Y(ST_LineInterpolatePoint(route.geom, LEAST(1, GREATEST(0, ST_LineLocatePoint(route.geom, c.location))))) AS trigger_lat
    FROM (SELECT ST_GeomFromGeoJSON($1) AS geom) route
    JOIN content c ON c.active = true AND c.verified = true
    JOIN content_translations te ON te.content_id = c.id AND te.language = 'en'
    LEFT JOIN content_translations t ON t.content_id = c.id AND t.language = $3
    WHERE ST_DWithin(c.location::geography, route.geom::geography, $2)
    ORDER BY route_fraction ASC
    LIMIT 200;
  `;
  const result = await db.query(sql, [JSON.stringify(routeGeoJson), radiusMeters, language]);
  // One copy per story. Rows stay in route order.
  return dedupeStories(result.rows as ContentCandidate[], row => row.en_title ?? row.title);
}

export type NearbyStoryRow = {
  id: string;
  title: string;
  /** English title. Used to spot the same story in any language. */
  en_title: string;
  short_description: string;
  long_description: string | null;
  narration_hint: string | null;
  category: string;
  tags: string[];
  source_name: string;
  source_url: string | null;
  lng: number;
  lat: number;
  distance_m: number;
  /** True when the text is in the requested language, false when it fell back to English. */
  has_translation: boolean;
  /** Road stories only: the road's line as GeoJSON text, lightly simplified. */
  route_line_json: string | null;
  /** 'exact', 'approximate', or null when not known. */
  coordinate_quality: string | null;
  /** Recorded voice for this story, from the same row as the text language. Null when none. */
  audio_url: string | null;
  audio_seconds: number | null;
};

/**
 * Location-first retrieval (Handoff v2.7): stories around a point, with no
 * route needed. Only content that is safe to narrate is returned: active,
 * verified, family friendly and above the source-confidence floor.
 */
export async function findNearPoint(
  point: { lng: number; lat: number },
  radiusMeters: number,
  language: string,
  minimumConfidence: number,
  limit: number,
) {
  const sql = `
    SELECT
      c.id, c.category, c.tags, c.source_name, c.source_url, c.coordinate_quality,
      COALESCE(t.title, te.title) AS title,
      COALESCE(t.short_description, te.short_description) AS short_description,
      COALESCE(t.long_description, te.long_description) AS long_description,
      COALESCE(t.narration_hint, te.narration_hint) AS narration_hint,
      ST_X(c.location) AS lng,
      ST_Y(c.location) AS lat,
      CASE WHEN t.content_id IS NOT NULL THEN t.audio_url ELSE te.audio_url END AS audio_url,
      CASE WHEN t.content_id IS NOT NULL THEN t.audio_seconds ELSE te.audio_seconds END AS audio_seconds,
      LEAST(
        ST_Distance(c.location::geography, here.geom::geography),
        COALESCE(ST_Distance(c.route_line::geography, here.geom::geography), 'Infinity'::float8)
      ) AS distance_m,
      te.title AS en_title,
      (t.content_id IS NOT NULL) AS has_translation,
      CASE WHEN c.route_line IS NULL THEN NULL
           ELSE ST_AsGeoJSON(ST_SimplifyPreserveTopology(c.route_line, 0.0004), 5) END AS route_line_json
    FROM (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS geom) here
    JOIN content c ON c.active = true AND c.verified = true
      AND c.family_friendly = true AND c.confidence >= $5
    JOIN content_translations te ON te.content_id = c.id AND te.language = 'en'
    LEFT JOIN content_translations t ON t.content_id = c.id AND t.language = $4
    WHERE ST_DWithin(c.location::geography, here.geom::geography, $3)
       OR (c.route_line IS NOT NULL AND ST_DWithin(c.route_line::geography, here.geom::geography, $3))
    ORDER BY distance_m ASC
    LIMIT $6;
  `;
  const result = await db.query(sql, [point.lng, point.lat, radiusMeters, language, minimumConfidence, limit]);
  return result.rows as NearbyStoryRow[];
}

export type ReviewStoryRow = {
  id: string;
  en_title: string;
  title: string;
  short_description: string;
  long_description: string | null;
  category: string;
  tags: string[];
  source_name: string;
  source_url: string | null;
  confidence: string;
  story_type: string;
  coordinate_quality: string | null;
  has_translation: boolean;
  has_route_line: boolean;
  lng: number;
  lat: number;
  created_at: string;
};

/**
 * Every active, verified story, for the editor's review screen in the app.
 * Unlike the nearby search it has no radius and no confidence floor, so a
 * reviewer can read everything that has been written.
 */
export async function findAllActive(language: string) {
  const result = await db.query(
    `SELECT
       c.id, c.category, c.tags, c.source_name, c.source_url, c.confidence, c.story_type,
       c.coordinate_quality, c.created_at,
       ST_X(c.location) AS lng, ST_Y(c.location) AS lat,
       (c.route_line IS NOT NULL) AS has_route_line,
       te.title AS en_title,
       COALESCE(t.title, te.title) AS title,
       COALESCE(t.short_description, te.short_description) AS short_description,
       COALESCE(t.long_description, te.long_description) AS long_description,
       (t.content_id IS NOT NULL) AS has_translation
     FROM content c
     JOIN content_translations te ON te.content_id = c.id AND te.language = 'en'
     LEFT JOIN content_translations t ON t.content_id = c.id AND t.language = $1
     WHERE c.active = true AND c.verified = true
     ORDER BY lower(te.title), c.created_at`,
    [language],
  );
  return result.rows as ReviewStoryRow[];
}
