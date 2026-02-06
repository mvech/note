import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildApp } from '../../src/app.js';

test('POST /entries creates markdown and GET /entries lists it', async () => {
  const tempStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-api-'));
  const app = buildApp({ storagePath: tempStorage });

  const createResponse = await app.inject({
    method: 'POST',
    url: '/entries',
    payload: { title: 'Test Note', content: 'Knowledge content goes here.' }
  });

  assert.equal(createResponse.statusCode, 200);
  const created = createResponse.json() as { filename: string };
  assert.ok(created.filename.endsWith('.md'));

  const listResponse = await app.inject({ method: 'GET', url: '/entries' });
  assert.equal(listResponse.statusCode, 200);
  const entries = listResponse.json() as Array<{ title: string; filename: string }>;
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.title, 'Test Note');
  assert.equal(entries[0]?.filename, created.filename);

  await app.close();
});
