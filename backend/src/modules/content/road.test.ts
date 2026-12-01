import { strict as assert } from 'node:assert';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { db } from '../../common/db.js';

let app: FastifyInstance;
const ID = '99999999-9999-4999-8999-999999999999';

// A made-up road running north for about 110 km, far from any seeded story.
// The story's own point sits at its middle.
const LINE: [number, number][] = [[10.0, 50.0], [10.0, 50.5], [10.0, 51.0]];

test.before(async () => {
  app = await buildApp();
  await db.query(`DELETE FROM content WHERE id = $1`, [ID]);
  await db.query(
    `INSERT INTO content (id, content_key, category, tags, location, route_line, interestingness, confidence,
        source_name, review_status, verified)
     VALUES ($1, 'road-test', 'infrastructure', '{road}', ST_SetSRID(ST_Point(10.0, 50.5), 4326),
        ST_SetSRID(ST_GeomFromGeoJSON($2), 4326), 8, 0.9, 'test', 'verified', true)`,
    [ID, JSON.stringify({ type: 'LineString', coordinates: LINE })],
  );
  await db.query(
    `INSERT INTO content_translations (content_id, language, title, short_description, long_description)
     VALUES ($1, 'en', 'A road story', 'Short.', 'This road runs north.')`,
    [ID],
  );
});

test.after(async () => {
  await db.query(`DELETE FROM content WHERE id = $1`, [ID]);
  await app.close();
  await db.end();
});

test('a road story is returned, with its line, when the phone is near any part of the line', async () => {
  // Near the start of the road, 50 km from the story's own point.
  const res = await app.inject({ method: 'GET', url: '/v1/content/nearby?lat=50.02&lng=10.0&radiusMeters=10000' });
  assert.equal(res.statusCode, 200);
  const story = res.json().stories.find((s: { id: string }) => s.id === ID);
  assert.ok(story, 'road story found although its point is 50 km away');
  assert.ok(Array.isArray(story.routeLine) && story.routeLine.length >= 2);
  assert.deepEqual(story.routeLine[0].map(Math.round), [10, 50]);
  assert.ok(story.distanceMeters < 5000, 'distance is to the line, not to the story point');
});

test('a road story is left out when the phone is far from the whole line', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/content/nearby?lat=50.5&lng=11.0&radiusMeters=10000' });
  assert.equal(res.statusCode, 200);
  assert.ok(!res.json().stories.some((s: { id: string }) => s.id === ID));
});

test('stories without a line have no routeLine field', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/content/nearby?lat=28.6139&lng=77.209&radiusMeters=50000' });
  for (const story of res.json().stories) assert.equal(story.routeLine, undefined);
});
