import { strict as assert } from 'node:assert';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { db } from '../../common/db.js';

let app: FastifyInstance;
const IDS = {
  far: '99999999-9999-4999-8999-bbbbbbbbbbb1', // far from everything, low confidence: still listed
  hidden: '99999999-9999-4999-8999-bbbbbbbbbbb2', // not active: never listed
};

test.before(async () => {
  app = await buildApp();
  for (const [name, id] of Object.entries(IDS)) {
    await db.query(`DELETE FROM content WHERE id = $1`, [id]);
    await db.query(
      `INSERT INTO content (id, content_key, category, tags, location, interestingness, confidence,
          source_name, review_status, verified, active)
       VALUES ($1, $2, 'history', '{review-test}', ST_SetSRID(ST_Point(-120, -50), 4326), 8, $3, 'test', 'verified', true, $4)`,
      [id, `all-test-${name}`, name === 'far' ? 0.1 : 0.9, name === 'far'],
    );
    await db.query(
      `INSERT INTO content_translations (content_id, language, title, short_description, long_description)
       VALUES ($1, 'en', $2, 'Short.', 'Long text of the story.')`,
      [id, `Review test ${name}`],
    );
  }
  await db.query(
    `INSERT INTO content_translations (content_id, language, title, short_description, long_description)
     VALUES ($1, 'hi', 'समीक्षा परीक्षण', 'छोटा।', 'कहानी का पूरा पाठ।')`,
    [IDS.far],
  );
});

test.after(async () => {
  for (const id of Object.values(IDS)) await db.query(`DELETE FROM content WHERE id = $1`, [id]);
  await app.close();
  await db.end();
});

test('GET /v1/content/all lists every active story, wherever it is', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/content/all' });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.storyCount, body.stories.length);
  const far = body.stories.find((s: { id: string }) => s.id === IDS.far);
  assert.ok(far, 'a story far from any other, with low confidence, is still listed');
  assert.equal(far.text, 'Long text of the story.');
  assert.equal(far.language, 'en');
  assert.equal(far.confidence, 0.1);
  assert.ok(!body.stories.some((s: { id: string }) => s.id === IDS.hidden), 'an inactive story is left out');
  const titles = body.stories.map((s: { title: string }) => s.title.trim().toLowerCase());
  assert.deepEqual([...titles].sort(), titles.slice().sort(), 'sorted by title');
});

test('GET /v1/content/all returns the Hindi text when there is one', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/content/all?lang=hi' });
  const far = res.json().stories.find((s: { id: string }) => s.id === IDS.far);
  assert.equal(far.title, 'समीक्षा परीक्षण');
  assert.equal(far.language, 'hi');
});
