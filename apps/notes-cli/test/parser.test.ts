import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTags, parseCaptureInput } from '../src/parser.js';

test('extractTags parses unique lowercase hashtags', () => {
  assert.deepEqual(extractTags('Hello #Infra #infra #Admin-team and #ops_1'), ['infra', 'admin-team', 'ops_1']);
});

test('parseCaptureInput preserves raw text and tags', () => {
  const parsed = parseCaptureInput('Need AWS follow-up #infra #reminder');
  assert.equal(parsed.rawText, 'Need AWS follow-up #infra #reminder');
  assert.deepEqual(parsed.tags, ['infra', 'reminder']);
  assert.equal(parsed.kind, 'reminder');
});
