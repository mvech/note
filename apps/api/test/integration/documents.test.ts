import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../../src/app.js';

test('GET /documents returns an array', async () => {
  const app = buildApp();
  const response = await app.inject({ method: 'GET', url: '/documents' });
  assert.equal(response.statusCode, 200);
  const body = response.json() as Array<{ id: string; title: string }>;
  assert.ok(Array.isArray(body));
  assert.equal(body[0]?.id, 'doc-1');
  await app.close();
});
