import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildApp } from '../../src/app.js';

test('POST/GET/PUT entry flow works for local markdown files', async () => {
  const tempStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-api-'));
  const app = buildApp({ storagePath: tempStorage, metadataDatabaseUrl: null });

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
  const entries = listResponse.json() as Array<{
    title: string;
    filename: string;
    relativePath: string;
    folder: string;
  }>;
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.title, 'Test Note');
  assert.equal(entries[0]?.filename, created.filename);
  assert.equal(entries[0]?.folder, 'root');
  assert.equal(entries[0]?.relativePath, created.filename);

  const openResponse = await app.inject({
    method: 'GET',
    url: `/entries/${encodeURIComponent(created.filename)}`
  });
  assert.equal(openResponse.statusCode, 200);
  const opened = openResponse.json() as { title: string; content: string; folder: string; relativePath: string };
  assert.equal(opened.title, 'Test Note');
  assert.ok(opened.content.includes('Knowledge content goes here.'));
  assert.equal(opened.folder, 'root');
  assert.equal(opened.relativePath, created.filename);

  const updateResponse = await app.inject({
    method: 'PUT',
    url: `/entries/${encodeURIComponent(created.filename)}`,
    payload: { title: 'Updated Note', content: 'Revised content.' }
  });
  assert.equal(updateResponse.statusCode, 200);
  const updated = updateResponse.json() as { title: string; content: string };
  assert.equal(updated.title, 'Updated Note');
  assert.ok(updated.content.includes('Revised content.'));

  const openUpdatedResponse = await app.inject({
    method: 'GET',
    url: `/entries/${encodeURIComponent(created.filename)}`
  });
  assert.equal(openUpdatedResponse.statusCode, 200);
  const openedUpdated = openUpdatedResponse.json() as { title: string; content: string };
  assert.equal(openedUpdated.title, 'Updated Note');
  assert.ok(openedUpdated.content.includes('Revised content.'));

  await app.close();
});

test(
  'GET /entries/metadata returns persisted metadata when DB is configured',
  { skip: !process.env.DATABASE_URL },
  async () => {
    const tempStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-api-metadata-'));
    const app = buildApp({
      storagePath: tempStorage,
      metadataDatabaseUrl: process.env.DATABASE_URL ?? null
    });

    const createResponse = await app.inject({
      method: 'POST',
      url: '/entries',
      payload: { title: 'Metadata Note', content: 'Metadata body.' }
    });
    assert.equal(createResponse.statusCode, 200);

    const metadataResponse = await app.inject({ method: 'GET', url: '/entries/metadata' });
    assert.equal(metadataResponse.statusCode, 200);
    const metadata = metadataResponse.json() as Array<{ title: string; folder: string }>;
    assert.ok(metadata.some((entry) => entry.title === 'Metadata Note' && entry.folder === 'root'));

    await app.close();
  }
);

test('POST /entries/upload imports markdown files into workspace', async () => {
  const tempStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-api-upload-'));
  const app = buildApp({ storagePath: tempStorage, metadataDatabaseUrl: null });
  const boundary = '----docwiz-boundary';
  const payload = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="files"; filename="upload-note.md"',
    'Content-Type: text/markdown',
    '',
    '# Upload Note',
    '',
    'Uploaded from test.',
    `--${boundary}--`,
    ''
  ].join('\r\n');

  const uploadResponse = await app.inject({
    method: 'POST',
    url: '/entries/upload',
    payload,
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`
    }
  });

  assert.equal(uploadResponse.statusCode, 200);
  const uploaded = uploadResponse.json() as Array<{ title: string; filename: string }>;
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0]?.title, 'Upload Note');
  assert.ok(uploaded[0]?.filename.endsWith('.md'));

  const listResponse = await app.inject({ method: 'GET', url: '/entries' });
  assert.equal(listResponse.statusCode, 200);
  const entries = listResponse.json() as Array<{ title: string }>;
  assert.ok(entries.some((entry) => entry.title === 'Upload Note'));

  await app.close();
});
