import { strict as assert } from 'node:assert';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { db } from '../../common/db.js';

let app: FastifyInstance;
const IDS = {
  exact: '99999999-9999-4999-8999-aaaaaaaaaaa1',
  approximate: '99999999-9999-4999-8999-aaaaaaaaaaa2',
  unknown: '99999999-9999-4999-8999-aaaaaaaaaaa3',
};

// Made-up places far from any seeded story, a few hundred metres apart.
const PLACES: [keyof typeof IDS, number, string | null][] = [
  ['exact', 49.001, 'exact'],
  ['approximate', 49.002, 'approximate'],
  ['unknown', 49.003, null],
];

test.before(async () => {
  app = await buildApp();
  for (const [name, lat, quality] of PLACES) {
    await db.query(`DELETE FROM content WHERE id = $1`, [IDS[name]]);
    await db.query(
      `INSERT INTO content (id, content_key, category, tags, location, interestingness, confidence,
          source_name, review_status, verified, coordinate_quality)
       VALUES ($1, $2, 'food', '{veg}', ST_SetSRID(ST_Point(11.0, $3), 4326), 8, 0.9, 'test', 'verified', true, $4)`,
      [IDS[name], `quality-test-${name}`, lat, quality],
    );
    await db.query(
      `INSERT INTO content_translations (content_id, language, title, short_description, long_description)
       VALUES ($1, 'en', $2, 'Short.', 'A made-up shop.')`,
      [IDS[name], `Quality test ${name}`],
    );
  }
});

test.after(async () => {
  for (const id of Object.values(IDS)) await db.query(`DELETE FROM content WHERE id = $1`, [id]);
  await app.close();
  await db.end();
});

test('a story says whether its pin is exact, approximate or not known', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/content/nearby?lat=49.002&lng=11.0&radiusMeters=2000' });
  assert.equal(res.statusCode, 200);
  const byTitle = new Map<string, { coordinateQuality: string | null }>(
    res.json().stories.map((story: { title: string; coordinateQuality: string | null }) => [story.title, story]),
  );
  assert.equal(byTitle.get('Quality test exact')?.coordinateQuality, 'exact');
  assert.equal(byTitle.get('Quality test approximate')?.coordinateQuality, 'approximate');
  assert.equal(byTitle.get('Quality test unknown')?.coordinateQuality, null);
});

test('the database refuses a pin quality that is not exact or approximate', async () => {
  await assert.rejects(
    db.query(
      `INSERT INTO content (id, content_key, category, location, interestingness, confidence, source_name, coordinate_quality)
       VALUES ('99999999-9999-4999-8999-aaaaaaaaaaa9', 'quality-test-bad', 'food', ST_SetSRID(ST_Point(11.0, 49.1), 4326),
          8, 0.9, 'test', 'maybe')`,
    ),
  );
});
