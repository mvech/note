import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { buildThemesPrompt } from './llm/prompt.js';
import { createLlmClient } from './llm/index.js';
import type { PromptPreset } from './llm/types.js';
import { extractTags, inferKindFromTags, parseCaptureInput } from './parser.js';
import { createNoteStore } from './store.js';
import type { GetItemByIdResult, ItemKind, ItemRecord, NoteKind, NoteRecord, SummaryRecord, ThemeItem } from './types.js';

type CliIo = {
  out: (line: string) => void;
  err: (line: string) => void;
};

type CliDeps = {
  confirm: (prompt: string) => Promise<boolean>;
  editTextInEditor: (initialText: string) => Promise<string>;
};

type OutputMode = { json: boolean; long: boolean };

type CommonOptions = {
  sinceMs: number | null;
  sinceRaw: string | null;
  kind: NoteKind | null;
  output: OutputMode;
  provider?: 'ollama' | 'openai' | 'gemini';
  model?: string;
  prompt?: string;
  save: boolean;
  preset?: PromptPreset;
  remaining: string[];
};

type ItemListOptions = {
  sinceMs: number | null;
  sinceRaw: string | null;
  kind: ItemKind | null;
  output: OutputMode;
  remaining: string[];
};

const defaultCliDeps: CliDeps = {
  async confirm(prompt: string) {
    if (!process.stdin.isTTY) return false;
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const answer = (await rl.question(prompt)).trim().toLowerCase();
      return answer === 'y' || answer === 'yes';
    } finally {
      rl.close();
    }
  },
  async editTextInEditor(initialText: string) {
    const editor = process.env.VISUAL || process.env.EDITOR || 'vi';
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docwiz-note-edit-'));
    const tempFile = path.join(tempDir, 'note.md');
    try {
      fs.writeFileSync(tempFile, initialText, 'utf8');
      const quotedPath = `'${tempFile.replace(/'/g, `'\\''`)}'`;
      const result = spawnSync(`${editor} ${quotedPath}`, { stdio: 'inherit', shell: true });
      if (result.status !== 0) {
        throw new Error(result.error?.message || `Editor exited with status ${result.status ?? 'unknown'}`);
      }
      return fs.readFileSync(tempFile, 'utf8');
    } finally {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // best effort cleanup
      }
    }
  }
};

function formatNoteLine(note: NoteRecord) {
  const tags = note.tags.length ? ` ${note.tags.map((tag) => `#${tag}`).join(' ')}` : '';
  const text = note.rawText.replace(/\s+/g, ' ').trim();
  const textWithoutHashtags = text.replace(/(^|\s)#[a-zA-Z0-9_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const basePreview = textWithoutHashtags || text;
  const preview = basePreview.length > 90 ? `${basePreview.slice(0, 87)}...` : basePreview;
  return `${note.id} | ${note.createdAt} | [${note.kind}] ${preview}${tags}`;
}

function formatNoteDetail(note: NoteRecord) {
  return [
    `id: ${note.id}`,
    `created: ${note.createdAt}`,
    `updated: ${note.updatedAt}`,
    `kind: ${note.kind}`,
    `tags: ${note.tags.length ? note.tags.map((tag) => `#${tag}`).join(' ') : '(none)'}`,
    '',
    note.rawText
  ].join('\n');
}

function summarizeTextPreview(text: string, maxLen = 90) {
  const normalized = text.replace(/\s+/g, ' ').trim();
  const textWithoutHashtags = normalized.replace(/(^|\s)#[a-zA-Z0-9_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const basePreview = textWithoutHashtags || normalized;
  return basePreview.length > maxLen ? `${basePreview.slice(0, maxLen - 3)}...` : basePreview;
}

function formatItemLine(item: ItemRecord) {
  const tags = item.tags.length ? ` ${item.tags.map((tag) => `#${tag}`).join(' ')}` : '';
  const titlePrefix = item.title ? `${item.title} | ` : '';
  const preview = summarizeTextPreview(item.content);
  const source = item.sourceType + (item.sourceUri ? `:${item.sourceUri}` : '');
  return `${item.id} | ${item.createdAt} | [${item.kind}] ${titlePrefix}${preview}${tags} | ${source}`;
}

function formatItemDetail(item: ItemRecord) {
  return [
    `id: ${item.id}`,
    `created: ${item.createdAt}`,
    `updated: ${item.updatedAt}`,
    `kind: ${item.kind}`,
    `title: ${item.title ?? '(none)'}`,
    `sourceType: ${item.sourceType}`,
    `sourceUri: ${item.sourceUri ?? '(none)'}`,
    `tags: ${item.tags.length ? item.tags.map((tag) => `#${tag}`).join(' ') : '(none)'}`,
    `metadataJson: ${item.metadataJson ?? '(none)'}`,
    '',
    item.content
  ].join('\n');
}

function formatSummaryLine(summary: SummaryRecord) {
  const filters = [summary.queryText, summary.sinceWindow ? `since=${summary.sinceWindow}` : null, summary.kindFilter]
    .filter(Boolean)
    .join(' | ');
  return `${summary.id} | ${summary.createdAt} | ${summary.provider}/${summary.model} | notes=${summary.noteCount}${filters ? ` | ${filters}` : ''}`;
}

function formatSummaryDetail(summary: SummaryRecord, notes: NoteRecord[]) {
  return [
    `id: ${summary.id}`,
    `created: ${summary.createdAt}`,
    `provider: ${summary.provider}`,
    `model: ${summary.model}`,
    `preset: ${summary.preset ?? '(none)'}`,
    `query: ${summary.queryText ?? '(none)'}`,
    `since: ${summary.sinceWindow ?? '(none)'}`,
    `kind: ${summary.kindFilter ?? '(none)'}`,
    `noteCount: ${summary.noteCount}`,
    '',
    'Summary:',
    summary.summaryText,
    '',
    'Notes:',
    ...notes.map((n) => `- ${formatNoteLine(n)}`)
  ].join('\n');
}

function emitNotes(io: CliIo, notes: NoteRecord[], output: OutputMode) {
  if (output.json) return void io.out(JSON.stringify(notes, null, 2));
  if (output.long) {
    notes.forEach((note, index) => {
      if (index > 0) io.out('---');
      io.out(formatNoteDetail(note));
    });
    return;
  }
  notes.forEach((note) => io.out(formatNoteLine(note)));
}

function emitItems(io: CliIo, items: ItemRecord[], output: OutputMode) {
  if (output.json) return void io.out(JSON.stringify(items, null, 2));
  if (output.long) {
    items.forEach((item, index) => {
      if (index > 0) io.out('---');
      io.out(formatItemDetail(item));
    });
    return;
  }
  items.forEach((item) => io.out(formatItemLine(item)));
}

function itemToNoteRecord(item: ItemRecord): NoteRecord {
  return {
    id: item.id,
    rawText: item.content,
    tags: item.tags,
    kind: inferKindFromTags(item.tags),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt
  };
}

function isNoteItem(item: ItemRecord): item is ItemRecord & { kind: 'note' } {
  return item.kind === 'note';
}

function parseSinceDuration(input: string): number | null {
  const match = /^(\d+)([smhdw])$/.exec(input.trim().toLowerCase());
  if (!match) return null;
  const amount = Number.parseInt(match[1], 10);
  const unitMs: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
  return amount * unitMs[match[2]];
}

function parseCommonOptions(args: string[]) {
  let sinceMs: number | null = null;
  let sinceRaw: string | null = null;
  let kind: NoteKind | null = null;
  let json = false;
  let long = false;
  let provider: CommonOptions['provider'];
  let model: string | undefined;
  let prompt: string | undefined;
  let save = false;
  let preset: PromptPreset | undefined;
  const remaining: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--json') {
      json = true;
      continue;
    }
    if (token === '--long') {
      long = true;
      continue;
    }
    if (token === '--save') {
      save = true;
      continue;
    }
    if (token === '--since') {
      const value = args[index + 1];
      if (!value) return { error: 'Missing value for --since' } as const;
      const parsed = parseSinceDuration(value);
      if (parsed === null) return { error: `Invalid --since value: ${value} (use 30m, 2h, 7d, 1w)` } as const;
      sinceMs = parsed;
      sinceRaw = value;
      index += 1;
      continue;
    }
    if (token === '--kind') {
      const value = args[index + 1] as NoteKind | undefined;
      if (!value) return { error: 'Missing value for --kind' } as const;
      if (!['note', 'task', 'reminder', 'question'].includes(value)) return { error: `Invalid --kind value: ${value}` } as const;
      kind = value;
      index += 1;
      continue;
    }
    if (token === '--provider') {
      const value = args[index + 1] as CommonOptions['provider'];
      if (!value) return { error: 'Missing value for --provider' } as const;
      if (!['ollama', 'openai', 'gemini'].includes(value)) return { error: `Invalid --provider value: ${value}` } as const;
      provider = value;
      index += 1;
      continue;
    }
    if (token === '--model') {
      const value = args[index + 1];
      if (!value) return { error: 'Missing value for --model' } as const;
      model = value;
      index += 1;
      continue;
    }
    if (token === '--prompt') {
      const value = args[index + 1];
      if (!value) return { error: 'Missing value for --prompt' } as const;
      prompt = value;
      index += 1;
      continue;
    }
    if (token === '--preset') {
      const value = args[index + 1] as PromptPreset | undefined;
      if (!value) return { error: 'Missing value for --preset' } as const;
      if (!['summary', 'weekly-review', 'action-items'].includes(value)) return { error: `Invalid --preset value: ${value}` } as const;
      preset = value;
      index += 1;
      continue;
    }
    remaining.push(token);
  }

  if (json && long) return { error: 'Use either --json or --long, not both' } as const;
  return { sinceMs, sinceRaw, kind, output: { json, long }, provider, model, prompt, save, preset, remaining } satisfies CommonOptions;
}

function parseItemListOptions(args: string[]) {
  let sinceMs: number | null = null;
  let sinceRaw: string | null = null;
  let kind: ItemKind | null = null;
  let json = false;
  let long = false;
  const remaining: string[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--json') {
      json = true;
      continue;
    }
    if (token === '--long') {
      long = true;
      continue;
    }
    if (token === '--since') {
      const value = args[index + 1];
      if (!value) return { error: 'Missing value for --since' } as const;
      const parsed = parseSinceDuration(value);
      if (parsed === null) return { error: `Invalid --since value: ${value} (use 30m, 2h, 7d, 1w)` } as const;
      sinceMs = parsed;
      sinceRaw = value;
      index += 1;
      continue;
    }
    if (token === '--kind') {
      const value = args[index + 1] as ItemKind | undefined;
      if (!value) return { error: 'Missing value for --kind' } as const;
      if (!['note', 'web_clip', 'email', 'llm_output', 'document', 'decision'].includes(value)) {
        return { error: `Invalid --kind value: ${value}` } as const;
      }
      kind = value;
      index += 1;
      continue;
    }
    remaining.push(token);
  }

  if (json && long) return { error: 'Use either --json or --long, not both' } as const;
  return { sinceMs, sinceRaw, kind, output: { json, long }, remaining } satisfies ItemListOptions;
}

function applyFilters(notes: NoteRecord[], options: { sinceMs: number | null; kind: NoteKind | null }) {
  let filtered = notes;
  if (options.sinceMs !== null) {
    const threshold = Date.now() - options.sinceMs;
    filtered = filtered.filter((note) => new Date(note.createdAt).getTime() >= threshold);
  }
  if (options.kind) filtered = filtered.filter((note) => note.kind === options.kind);
  return filtered;
}

function applyItemFilters(items: ItemRecord[], options: { sinceMs: number | null; kind: ItemKind | null }) {
  let filtered = items;
  if (options.sinceMs !== null) {
    const threshold = Date.now() - options.sinceMs;
    filtered = filtered.filter((item) => new Date(item.createdAt).getTime() >= threshold);
  }
  if (options.kind) filtered = filtered.filter((item) => item.kind === options.kind);
  return filtered;
}

function firstMarkdownHeadingTitle(content: string) {
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*#\s+(.+?)\s*$/.exec(line);
    if (match) return match[1].trim();
  }
  return null;
}

function sha256Hex(input: string) {
  return createHash('sha256').update(input).digest('hex');
}

function itemContentHash(item: ItemRecord): string | null {
  if (item.metadataJson) {
    try {
      const parsed = JSON.parse(item.metadataJson) as { fileHashSha256?: unknown };
      if (typeof parsed.fileHashSha256 === 'string' && parsed.fileHashSha256) {
        return parsed.fileHashSha256;
      }
    } catch {
      // ignore malformed metadata for now
    }
  }
  return item.sourceType === 'import_md' ? sha256Hex(item.content) : null;
}

function collectMarkdownFiles(inputPath: string): string[] {
  const stat = fs.statSync(inputPath);
  if (stat.isFile()) {
    return inputPath.toLowerCase().endsWith('.md') ? [inputPath] : [];
  }
  if (!stat.isDirectory()) return [];
  const files: string[] = [];
  const stack = [inputPath];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        files.push(fullPath);
      }
    }
  }
  return files.sort();
}

function parseThemesJson(text: string): ThemeItem[] | null {
  try {
    const normalized = text
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '');
    const parsed = JSON.parse(normalized) as { themes?: Array<{ label?: unknown; description?: unknown; noteIds?: unknown }> };
    if (!Array.isArray(parsed.themes)) return null;
    const themes: ThemeItem[] = [];
    for (const item of parsed.themes) {
      if (!item || typeof item.label !== 'string' || typeof item.description !== 'string' || !Array.isArray(item.noteIds)) {
        return null;
      }
      const noteIds = item.noteIds.filter((value): value is string => typeof value === 'string');
      themes.push({ label: item.label, description: item.description, noteIds });
    }
    return themes;
  } catch {
    return null;
  }
}

function usage() {
  return [
    'Usage:',
    '  note <text>',
    '  note -',
    '  note ls [limit] [filters...] [--since Nd] [--kind K] [--long|--json]',
    '  note find <query> [--since Nd] [--kind K] [--long|--json]',
    '  note show <id|prefix> [--json]',
    '  note items ls [limit] [filters...] [--since Nd] [--kind K] [--long|--json]',
    '  note items show <id|prefix> [--json]',
    '  note import md <file|dir> [--json]',
    '  note migrate notes-to-items [--json]',
    '  note edit <id|prefix>',
    '  note rm <id|prefix> [--yes] [--json]',
    '  note tags [--json]',
    '  note summarize [limit] [filters...] [--since Nd] [--kind K] [--provider P] [--model M] [--preset PRESET] [--prompt TEXT] [--save] [--json]',
    '  note summaries [limit] [--json]',
    '  note summary <id|prefix> [--json]',
    '  note themes [limit] [filters...] [--since Nd] [--kind K] [--provider P] [--model M] [--prompt TEXT] [--save] [--json]',
    '  note llm doctor [--provider P] [--model M] [--json]',
    '',
    'Examples:',
    '  note summarize #infra --since 7d --provider gemini',
    '  note summarize --preset weekly-review --save --json',
    '  note summaries 10',
    '  note themes #infra --provider ollama --save',
    '  note llm doctor --provider gemini --json',
    '  note import md ./docs',
    '  note items ls --kind document --json',
    '  note migrate notes-to-items --json',
    '  note rm abc123 --yes',
    '  note edit abc123'
  ].join('\n');
}

async function selectNotesForQuery(store: ReturnType<typeof createNoteStore>, opts: CommonOptions) {
  const hasLeadingLimit = opts.remaining[0] && /^\d+$/.test(opts.remaining[0]);
  const limit = hasLeadingLimit ? Number.parseInt(opts.remaining[0]!, 10) : 20;
  const queryTokens = hasLeadingLimit ? opts.remaining.slice(1) : opts.remaining;
  const queryText = queryTokens.join(' ').trim();
  const sourceItems = (queryText ? await store.findItems(queryText) : await store.listItems()).filter(isNoteItem);
  const sourceNotes = sourceItems.map(itemToNoteRecord);
  const notes = applyFilters(sourceNotes, { sinceMs: opts.sinceMs, kind: opts.kind }).slice(
    0,
    Number.isFinite(limit) && limit > 0 ? limit : 20
  );
  return { notes, queryText, limit };
}

async function getNoteItemById(store: ReturnType<typeof createNoteStore>, idOrPrefix: string): Promise<GetItemByIdResult> {
  const items = (await store.listItems()).filter(isNoteItem);
  const exact = items.find((item) => item.id === idOrPrefix);
  if (exact) return { status: 'found', item: exact };
  const prefixMatches = items.filter((item) => item.id.startsWith(idOrPrefix));
  if (prefixMatches.length === 0) return { status: 'not_found' };
  if (prefixMatches.length === 1) return { status: 'found', item: prefixMatches[0] };
  return { status: 'ambiguous', matches: prefixMatches.slice(0, 10) };
}

export async function runCli(
  argv: string[],
  io: CliIo = { out: console.log, err: console.error },
  deps: Partial<CliDeps> = {}
) {
  const runtimeDeps: CliDeps = { ...defaultCliDeps, ...deps };
  const [first, ...rest] = argv;
  const store = createNoteStore();

  if (!first || first === 'help' || first === '--help' || first === '-h') {
    io.out(usage());
    return 0;
  }

  if (first === 'ls') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const { notes, queryText } = await selectNotesForQuery(store, parsed);
    if (notes.length === 0) return io.out(parsed.output.json ? '[]' : queryText || parsed.sinceMs !== null || parsed.kind ? 'No matching notes.' : 'No notes yet.'), 0;
    emitNotes(io, notes, parsed.output);
    return 0;
  }

  if (first === 'find') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const query = parsed.remaining.join(' ').trim();
    if (!query) return io.err('Missing query.'), io.err('Usage: note find <query>'), 1;
    const notes = applyFilters((await store.findItems(query)).filter(isNoteItem).map(itemToNoteRecord), {
      sinceMs: parsed.sinceMs,
      kind: parsed.kind
    });
    if (notes.length === 0) return io.out(parsed.output.json ? '[]' : 'No matching notes.'), 0;
    emitNotes(io, notes, parsed.output);
    return 0;
  }

  if (first === 'show') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const id = parsed.remaining[0]?.trim();
    if (!id) return io.err('Missing note id.'), io.err('Usage: note show <id|prefix>'), 1;
    const result = await getNoteItemById(store, id);
    if (result.status === 'not_found') return io.err(`Note not found: ${id}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous note id prefix: ${id}`);
      result.matches.forEach((match) => io.err(`  ${formatNoteLine(itemToNoteRecord(match))}`));
      return 1;
    }
    if (parsed.output.json) return io.out(JSON.stringify(itemToNoteRecord(result.item), null, 2)), 0;
    io.out(formatNoteDetail(itemToNoteRecord(result.item)));
    return 0;
  }

  if (first === 'items') {
    const sub = rest[0];
    if (sub === 'ls') {
      const parsed = parseItemListOptions(rest.slice(1));
      if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
      const hasLeadingLimit = parsed.remaining[0] && /^\d+$/.test(parsed.remaining[0]);
      const limit = hasLeadingLimit ? Number.parseInt(parsed.remaining[0]!, 10) : 20;
      const query = (hasLeadingLimit ? parsed.remaining.slice(1) : parsed.remaining).join(' ').trim();
      const sourceItems = query ? await store.findItems(query) : await store.listItems();
      const items = applyItemFilters(sourceItems, { sinceMs: parsed.sinceMs, kind: parsed.kind }).slice(
        0,
        Number.isFinite(limit) && limit > 0 ? limit : 20
      );
      if (items.length === 0) {
        return io.out(parsed.output.json ? '[]' : query || parsed.sinceMs !== null || parsed.kind ? 'No matching items.' : 'No items yet.'), 0;
      }
      emitItems(io, items, parsed.output);
      return 0;
    }

    if (sub === 'show') {
      const parsed = parseItemListOptions(rest.slice(1));
      if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
      const id = parsed.remaining[0]?.trim();
      if (!id) return io.err('Missing item id.'), io.err('Usage: note items show <id|prefix> [--json]'), 1;
      const result = await store.getItemById(id);
      if (result.status === 'not_found') return io.err(`Item not found: ${id}`), 1;
      if (result.status === 'ambiguous') {
        io.err(`Ambiguous item id prefix: ${id}`);
        result.matches.forEach((item) => io.err(`  ${formatItemLine(item)}`));
        return 1;
      }
      if (parsed.output.json) return io.out(JSON.stringify(result.item, null, 2)), 0;
      io.out(formatItemDetail(result.item));
      return 0;
    }

    io.err('Usage: note items <ls|show> ...');
    return 1;
  }

  if (first === 'import') {
    const sub = rest[0];
    if (sub !== 'md') {
      io.err('Usage: note import md <file|dir> [--json]');
      return 1;
    }
    let json = false;
    const positional: string[] = [];
    for (const token of rest.slice(1)) {
      if (token === '--json') {
        json = true;
        continue;
      }
      positional.push(token);
    }
    const targetPath = positional[0];
    if (!targetPath || positional.length > 1) return io.err('Usage: note import md <file|dir> [--json]'), 1;

    const resolved = path.resolve(process.cwd(), targetPath);
    let files: string[];
    try {
      files = collectMarkdownFiles(resolved);
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }
    if (files.length === 0) {
      return io.out(json ? JSON.stringify({ importedCount: 0, items: [] }, null, 2) : 'No markdown files found.'), 0;
    }

    const existingItems = await store.listItems();
    const imported: ItemRecord[] = [];
    const skipped: Array<{ path: string; reason: string; existingItemId: string | null }> = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const fileHashSha256 = sha256Hex(content);
      const duplicate = existingItems.find(
        (item) =>
          item.sourceType === 'import_md' &&
          item.sourceUri === file &&
          itemContentHash(item) === fileHashSha256
      );
      if (duplicate) {
        skipped.push({ path: file, reason: 'duplicate_source_and_hash', existingItemId: duplicate.id });
        continue;
      }
      const tags = extractTags(content);
      const title = firstMarkdownHeadingTitle(content);
      const item = await store.addItem({
        kind: 'document',
        title,
        content,
        sourceType: 'import_md',
        sourceUri: file,
        metadataJson: JSON.stringify({ fileHashSha256 }),
        tags
      });
      existingItems.unshift(item);
      imported.push(item);
    }

    if (json) {
      io.out(JSON.stringify({ importedCount: imported.length, skippedCount: skipped.length, items: imported, skipped }, null, 2));
      return 0;
    }

    io.out(
      `Imported ${imported.length} markdown item${imported.length === 1 ? '' : 's'}${
        skipped.length ? ` (${skipped.length} skipped duplicate${skipped.length === 1 ? '' : 's'})` : ''
      }.`
    );
    imported.forEach((item) => io.out(`- ${item.id} [${item.kind}] ${item.title ?? path.basename(item.sourceUri ?? '')}`));
    if (skipped.length > 0) {
      skipped.forEach((skip) => io.out(`- skipped ${skip.path} (${skip.reason}${skip.existingItemId ? ` -> ${skip.existingItemId}` : ''})`));
    }
    return 0;
  }

  if (first === 'migrate') {
    const sub = rest[0];
    if (sub !== 'notes-to-items') {
      io.err('Usage: note migrate notes-to-items [--json]');
      return 1;
    }
    const json = rest.slice(1).includes('--json');
    const legacyNotes = await store.listAll();
    const existingItems = await store.listItems();
    const migrated: Array<{ legacyNoteId: string; itemId: string }> = [];
    const skipped: Array<{ legacyNoteId: string; reason: string; itemId: string | null }> = [];

    for (const legacyNote of legacyNotes) {
      const duplicate = existingItems.find((item) => {
        if (item.kind !== 'note' || !item.metadataJson) return false;
        try {
          const meta = JSON.parse(item.metadataJson) as { migratedFromLegacyNoteId?: unknown };
          return meta.migratedFromLegacyNoteId === legacyNote.id;
        } catch {
          return false;
        }
      });
      if (duplicate) {
        skipped.push({ legacyNoteId: legacyNote.id, reason: 'already_migrated', itemId: duplicate.id });
        continue;
      }

      const item = await store.addItem({
        kind: 'note',
        title: firstMarkdownHeadingTitle(legacyNote.rawText),
        content: legacyNote.rawText,
        sourceType: 'legacy_notes_migration',
        sourceUri: null,
        metadataJson: JSON.stringify({ migratedFromLegacyNoteId: legacyNote.id }),
        tags: legacyNote.tags
      });
      existingItems.unshift(item);
      migrated.push({ legacyNoteId: legacyNote.id, itemId: item.id });
    }

    if (json) {
      io.out(
        JSON.stringify(
          {
            migratedCount: migrated.length,
            skippedCount: skipped.length,
            migrated,
            skipped
          },
          null,
          2
        )
      );
      return 0;
    }

    io.out(
      `Migrated ${migrated.length} legacy note${migrated.length === 1 ? '' : 's'} to items${
        skipped.length ? ` (${skipped.length} already migrated)` : ''
      }.`
    );
    return 0;
  }

  if (first === 'edit') {
    const id = rest[0]?.trim();
    if (!id) return io.err('Missing note id.'), io.err('Usage: note edit <id|prefix>'), 1;
    if (rest.length > 1) return io.err('Usage: note edit <id|prefix>'), 1;
    const result = await getNoteItemById(store, id);
    if (result.status === 'not_found') return io.err(`Note not found: ${id}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous note id prefix: ${id}`);
      result.matches.forEach((match) => io.err(`  ${formatNoteLine(itemToNoteRecord(match))}`));
      return 1;
    }

    let editedText: string;
    try {
      editedText = await runtimeDeps.editTextInEditor(result.item.content);
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }

    const parsedEdited = parseCaptureInput(editedText);
    if (!parsedEdited.rawText) {
      io.err('Edited note is empty; aborting update.');
      return 1;
    }
    if (parsedEdited.rawText === result.item.content) {
      io.out(`No changes for note ${result.item.id}`);
      return 0;
    }

    const updated = await store.updateItem(result.item.id, {
      title: firstMarkdownHeadingTitle(parsedEdited.rawText),
      content: parsedEdited.rawText,
      metadataJson: result.item.metadataJson,
      tags: parsedEdited.tags
    });
    const updatedNote = itemToNoteRecord(updated);
    io.out(`Updated note ${updatedNote.id} [${updatedNote.kind}]${updatedNote.tags.length ? ` ${updatedNote.tags.map((tag) => `#${tag}`).join(' ')}` : ''}`);
    return 0;
  }

  if (first === 'rm') {
    let yes = false;
    let json = false;
    const positional: string[] = [];
    for (const token of rest) {
      if (token === '--yes' || token === '-y') {
        yes = true;
        continue;
      }
      if (token === '--json') {
        json = true;
        continue;
      }
      positional.push(token);
    }
    const id = positional[0]?.trim();
    if (!id || positional.length > 1) return io.err('Usage: note rm <id|prefix> [--yes] [--json]'), 1;

    const result = await getNoteItemById(store, id);
    if (result.status === 'not_found') return io.err(`Note not found: ${id}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous note id prefix: ${id}`);
      result.matches.forEach((match) => io.err(`  ${formatNoteLine(itemToNoteRecord(match))}`));
      return 1;
    }

    if (!yes) {
      const note = itemToNoteRecord(result.item);
      io.out(`Delete note ${note.id}?`);
      io.out(formatNoteLine(note));
      const confirmed = await runtimeDeps.confirm('Type y to confirm: ');
      if (!confirmed) {
        io.out(json ? JSON.stringify({ deleted: false, id: result.item.id, reason: 'cancelled' }, null, 2) : 'Delete cancelled.');
        return 1;
      }
    }

    await store.deleteItem(result.item.id);
    if (json) {
      io.out(JSON.stringify({ deleted: true, id: result.item.id }, null, 2));
      return 0;
    }
    io.out(`Deleted note ${result.item.id}`);
    return 0;
  }

  if (first === 'tags') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    if (parsed.remaining.length > 0) return io.err('Usage: note tags [--json]'), 1;
    const tags = await store.listTags();
    if (parsed.output.json) return io.out(JSON.stringify(tags, null, 2)), 0;
    if (tags.length === 0) return io.out('No tags yet.'), 0;
    tags.forEach((tag) => io.out(`#${tag.tag} (${tag.count})`));
    return 0;
  }

  if (first === 'summarize') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const { notes, queryText } = await selectNotesForQuery(store, parsed);
    if (notes.length === 0) return io.out(parsed.output.json ? JSON.stringify({ summary: '', noteCount: 0, notes: [] }, null, 2) : 'No matching notes.'), 0;

    let client;
    try {
      client = createLlmClient({ provider: parsed.provider, model: parsed.model });
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }

    let result;
    try {
      result = await client.summarize({ notes, userPrompt: parsed.prompt ?? null, preset: parsed.preset });
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }

    let saved: SummaryRecord | null = null;
    if (parsed.save) {
      saved = await store.saveSummary({
        provider: result.provider,
        model: result.model,
        queryText: queryText || null,
        sinceWindow: parsed.sinceRaw,
        kindFilter: parsed.kind,
        preset: parsed.preset ?? 'summary',
        noteIds: notes.map((note) => note.id),
        summaryText: result.text
      });
    }

    if (parsed.output.json) {
      io.out(JSON.stringify({ provider: result.provider, model: result.model, noteCount: notes.length, savedSummaryId: saved?.id ?? null, summary: result.text }, null, 2));
      return 0;
    }

    if (saved) io.out(`Saved summary ${saved.id}`);
    io.out(`Provider: ${result.provider}`);
    io.out(`Model: ${result.model}`);
    io.out(`Notes summarized: ${notes.length}`);
    io.out('');
    io.out(result.text);
    return 0;
  }

  if (first === 'summaries') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const limit = parsed.remaining[0] ? Number.parseInt(parsed.remaining[0], 10) : 20;
    const summaries = await store.listSummaries(Number.isFinite(limit) && limit > 0 ? limit : 20);
    if (parsed.output.json) return io.out(JSON.stringify(summaries, null, 2)), 0;
    if (summaries.length === 0) return io.out('No saved summaries yet.'), 0;
    summaries.forEach((summary) => io.out(formatSummaryLine(summary)));
    return 0;
  }

  if (first === 'summary') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const id = parsed.remaining[0]?.trim();
    if (!id) return io.err('Missing summary id.'), io.err('Usage: note summary <id|prefix>'), 1;
    const result = await store.getSummaryById(id);
    if (result.status === 'not_found') return io.err(`Summary not found: ${id}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous summary id prefix: ${id}`);
      result.matches.forEach((summary) => io.err(`  ${formatSummaryLine(summary)}`));
      return 1;
    }
    if (parsed.output.json) return io.out(JSON.stringify({ summary: result.summary, notes: result.notes }, null, 2)), 0;
    io.out(formatSummaryDetail(result.summary, result.notes));
    return 0;
  }

  if (first === 'themes') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const { notes, queryText } = await selectNotesForQuery(store, parsed);
    if (notes.length === 0) return io.out(parsed.output.json ? JSON.stringify({ themes: [], noteCount: 0 }, null, 2) : 'No matching notes.'), 0;

    let client;
    try {
      client = createLlmClient({ provider: parsed.provider, model: parsed.model });
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }

    const prompt = buildThemesPrompt({ notes, userPrompt: parsed.prompt ?? null });
    let llmResult;
    try {
      llmResult = await client.generateText(prompt);
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }

    const themes = parseThemesJson(llmResult.text);
    let savedThemeRunId: string | null = null;
    if (parsed.save && themes) {
      const saved = await store.saveThemesRun({
        provider: llmResult.provider,
        model: llmResult.model,
        queryText: queryText || null,
        sinceWindow: parsed.sinceRaw,
        kindFilter: parsed.kind,
        noteIds: notes.map((note) => note.id),
        themesJson: themes,
        rawOutput: llmResult.text
      });
      savedThemeRunId = saved.id;
    }

    if (parsed.output.json) {
      io.out(JSON.stringify({ provider: llmResult.provider, model: llmResult.model, noteCount: notes.length, savedThemeRunId, themes, rawOutput: llmResult.text }, null, 2));
      return 0;
    }

    if (savedThemeRunId) io.out(`Saved theme run ${savedThemeRunId}`);
    io.out(`Provider: ${llmResult.provider}`);
    io.out(`Model: ${llmResult.model}`);
    io.out(`Notes analyzed: ${notes.length}`);
    io.out('');
    if (themes) {
      themes.forEach((theme, index) => {
        io.out(`${index + 1}. ${theme.label}`);
        io.out(`   ${theme.description}`);
        io.out(`   notes: ${theme.noteIds.join(', ') || '(none)'}`);
      });
      return 0;
    }

    io.out('Theme JSON parsing failed; raw model output:');
    io.out(llmResult.text);
    return 0;
  }

  if (first === 'llm') {
    const sub = rest[0];
    if (sub !== 'doctor') {
      io.err('Usage: note llm doctor [--provider P] [--model M] [--json]');
      return 1;
    }
    const parsed = parseCommonOptions(rest.slice(1));
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    let client;
    try {
      client = createLlmClient({ provider: parsed.provider, model: parsed.model });
    } catch (error) {
      io.err(error instanceof Error ? error.message : String(error));
      return 1;
    }
    const status = await client.doctor();
    if (parsed.output.json) {
      io.out(JSON.stringify(status, null, 2));
      return status.ok ? 0 : 1;
    }
    io.out(`Provider: ${status.provider}`);
    io.out(`Model: ${status.model}`);
    io.out(`Endpoint: ${status.endpoint}`);
    io.out(`Status: ${status.ok ? 'ok' : 'failed'}`);
    io.out(`Detail: ${status.detail}`);
    return status.ok ? 0 : 1;
  }

  const rawInput = [first, ...rest].join(' ').trim();
  if (!rawInput) return io.err('Missing note text.'), 1;
  const parsedInput = parseCaptureInput(rawInput);
  if (!parsedInput.rawText) return io.err('Missing note text.'), 1;
  const noteItem = await store.addItem({
    kind: 'note',
    title: firstMarkdownHeadingTitle(parsedInput.rawText),
    content: parsedInput.rawText,
    sourceType: 'cli',
    sourceUri: null,
    metadataJson: null,
    tags: parsedInput.tags
  });
  const note = itemToNoteRecord(noteItem);
  io.out(`Saved note ${note.id} [${note.kind}]${note.tags.length ? ` ${note.tags.map((tag) => `#${tag}`).join(' ')}` : ''}`);
  return 0;
}
