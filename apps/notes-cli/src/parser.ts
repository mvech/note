import type { NoteKind } from './types.js';

const hashtagPattern = /(^|\s)#([a-zA-Z0-9_-]+)/g;

export function extractTags(input: string): string[] {
  const tags = new Set<string>();
  for (const match of input.matchAll(hashtagPattern)) {
    const tag = match[2]?.trim().toLowerCase();
    if (tag) {
      tags.add(tag);
    }
  }
  return Array.from(tags);
}

export function parseCaptureInput(input: string) {
  const rawText = input.trim();
  const tags = extractTags(rawText);
  return {
    rawText,
    tags,
    kind: inferKindFromTags(tags)
  };
}

export function inferKindFromTags(tags: string[]): NoteKind {
  if (tags.includes('task')) {
    return 'task';
  }
  if (tags.includes('reminder')) {
    return 'reminder';
  }
  if (tags.includes('question')) {
    return 'question';
  }
  return 'note';
}
