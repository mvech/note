import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMarkdownIndex, getMarkdownIndexFromMetadata, mergeMarkdownIndexIntoMetadata, resolveMarkdownIndexLinks } from '../src/markdown.js';
import type { ItemRecord } from '../src/types.js';

function makeItem(input: Partial<ItemRecord> & Pick<ItemRecord, 'id' | 'content'>): ItemRecord {
  return {
    id: input.id,
    kind: input.kind ?? 'document',
    title: input.title ?? null,
    content: input.content,
    sourceType: input.sourceType ?? 'import_md',
    sourceUri: input.sourceUri ?? null,
    metadataJson: input.metadataJson ?? null,
    archivedAt: input.archivedAt ?? null,
    tags: input.tags ?? [],
    createdAt: input.createdAt ?? new Date().toISOString(),
    updatedAt: input.updatedAt ?? new Date().toISOString()
  };
}

test('buildMarkdownIndex extracts headings, links, and tasks', () => {
  const markdown = [
    '# Decision Doc {#dec-1}',
    '## Context',
    '## Context',
    '- [ ] Follow up with team',
    '- [x] Ship update',
    '[by id](note://abc123#section-one)',
    '[doc link](./nested/other.md#details)',
    '[local](#local-anchor)',
    '[site](https://example.com)',
    '[unknown](mailto:hey@example.com)'
  ].join('\n');

  const index = buildMarkdownIndex(markdown);
  assert.equal(index.version, 1);
  assert.deepEqual(index.headings.map((h) => ({ level: h.level, text: h.text, id: h.id, slug: h.slug })), [
    { level: 1, text: 'Decision Doc', id: 'dec-1', slug: 'decision-doc' },
    { level: 2, text: 'Context', id: null, slug: 'context' },
    { level: 2, text: 'Context', id: null, slug: 'context-2' }
  ]);
  assert.deepEqual(index.tasks, [
    { text: 'Follow up with team', checked: false },
    { text: 'Ship update', checked: true }
  ]);
  assert.deepEqual(index.links.map((link) => link.kind), ['note_uri', 'path', 'anchor', 'url', 'unknown']);
});

test('resolveMarkdownIndexLinks resolves note URIs and path links', () => {
  const source = makeItem({
    id: 'source-1',
    sourceUri: '/tmp/kb/source.md',
    content: '[to target](./target.md#part)\n[to note](note://note-1#h2)'
  });
  const target = makeItem({
    id: 'target-1',
    sourceUri: '/tmp/kb/target.md',
    content: '# Target'
  });
  const note = makeItem({
    id: 'note-1',
    kind: 'note',
    sourceType: 'cli',
    sourceUri: null,
    content: 'note body'
  });

  const raw = buildMarkdownIndex(source.content);
  const resolved = resolveMarkdownIndexLinks(raw, source.sourceUri, [source, target, note]);
  assert.equal(resolved.links[0]?.resolvedItemId, 'target-1');
  assert.equal(resolved.links[0]?.resolvedAnchor, 'part');
  assert.equal(resolved.links[1]?.resolvedItemId, 'note-1');
  assert.equal(resolved.links[1]?.resolvedAnchor, 'h2');
});

test('mergeMarkdownIndexIntoMetadata preserves existing metadata fields', () => {
  const content = '# A\n[ref](#x)';
  const index = buildMarkdownIndex(content);
  const merged = mergeMarkdownIndexIntoMetadata('{"fileHashSha256":"abc","custom":{"a":1}}', index);
  const parsed = JSON.parse(merged) as { fileHashSha256?: string; custom?: { a: number }; markdownIndex?: unknown };
  assert.equal(parsed.fileHashSha256, 'abc');
  assert.deepEqual(parsed.custom, { a: 1 });
  assert.ok(parsed.markdownIndex);
});

test('getMarkdownIndexFromMetadata tolerates invalid metadata JSON', () => {
  assert.equal(getMarkdownIndexFromMetadata('{not-json'), null);
});
