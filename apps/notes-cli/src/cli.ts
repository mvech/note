import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { select } from '@inquirer/prompts';
import { buildThemesPrompt } from './llm/prompt.js';
import { createLlmClient } from './llm/index.js';
import type { PromptPreset } from './llm/types.js';
import { buildMarkdownIndex, getMarkdownIndexFromMetadata, mergeMarkdownIndexIntoMetadata, resolveMarkdownIndexLinks } from './markdown.js';
import { extractTags, inferKindFromTags, parseCaptureInput } from './parser.js';
import { createNoteStore } from './store.js';
import { getActiveWorkspaceSlug, setActiveWorkspaceSlug } from './workspaces.js';
import type { ItemKind, ItemRecord, NoteKind, NoteRecord, QueryKind, SummaryRecord, ThemeItem } from './types.js';

type CliIo = {
  out: (line: string) => void;
  err: (line: string) => void;
};

type CliDeps = {
  confirm: (prompt: string) => Promise<boolean>;
  editTextInEditor: (initialText: string) => Promise<string>;
  selectWorkspaceSlug: (workspaces: Array<{ slug: string; name: string }>) => Promise<string | null>;
  selectItemId: (items: ItemRecord[], message: string) => Promise<string | null>;
};

type OutputMode = { json: boolean; long: boolean };

type CommonOptions = {
  sinceMs: number | null;
  sinceRaw: string | null;
  kind: QueryKind | null;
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
  kind: ItemKind | NoteKind | null;
  visibility: 'active' | 'archived' | 'all';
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
  },
  async selectWorkspaceSlug(workspaces: Array<{ slug: string; name: string }>) {
    if (!process.stdin.isTTY) return null;
    if (workspaces.length === 0) return null;
    try {
      return await select({
        message: 'Select workspace',
        choices: workspaces.map((ws) => ({ name: `${ws.slug} | ${ws.name}`, value: ws.slug })),
        pageSize: 12
      });
    } catch {
      return null;
    }
  },
  async selectItemId(items: ItemRecord[], message: string) {
    if (!process.stdin.isTTY) return null;
    if (items.length === 0) return null;
    try {
      return await select({
        message,
        choices: items.map((item) => ({ name: formatItemLine(item), value: item.id })),
        pageSize: 12
      });
    } catch {
      return null;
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
  const displayKind = item.kind === 'note' ? inferKindFromTags(item.tags) : item.kind;
  const source = item.sourceType + (item.sourceUri ? `:${item.sourceUri}` : '');
  const sourceSuffix = item.kind === 'note' ? '' : ` | ${source}`;
  return `${item.id} | ${item.createdAt} | [${displayKind}] ${titlePrefix}${preview}${tags}${sourceSuffix}`;
}

function formatItemDetail(item: ItemRecord) {
  const displayKind = item.kind === 'note' ? inferKindFromTags(item.tags) : item.kind;
  return [
    `id: ${item.id}`,
    `created: ${item.createdAt}`,
    `updated: ${item.updatedAt}`,
    `kind: ${displayKind}`,
    `itemKind: ${item.kind}`,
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
  let kind: QueryKind | null = null;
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
      const value = args[index + 1] as QueryKind | undefined;
      if (!value) return { error: 'Missing value for --kind' } as const;
      if (!['note', 'web_clip', 'email', 'llm_output', 'document', 'decision', 'task', 'reminder', 'question'].includes(value)) {
        return { error: `Invalid --kind value: ${value}` } as const;
      }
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
  let kind: ItemKind | NoteKind | null = null;
  let visibility: 'active' | 'archived' | 'all' = 'active';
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
    if (token === '--archived') {
      visibility = 'archived';
      continue;
    }
    if (token === '--all') {
      visibility = 'all';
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
      const value = args[index + 1] as (ItemKind | NoteKind) | undefined;
      if (!value) return { error: 'Missing value for --kind' } as const;
      if (!['note', 'web_clip', 'email', 'llm_output', 'document', 'decision', 'task', 'reminder', 'question'].includes(value)) {
        return { error: `Invalid --kind value: ${value}` } as const;
      }
      kind = value;
      index += 1;
      continue;
    }
    remaining.push(token);
  }

  if (json && long) return { error: 'Use either --json or --long, not both' } as const;
  return { sinceMs, sinceRaw, kind, visibility, output: { json, long }, remaining } satisfies ItemListOptions;
}

function applyItemFilters(items: ItemRecord[], options: { sinceMs: number | null; kind: ItemKind | NoteKind | null }) {
  let filtered = items;
  if (options.sinceMs !== null) {
    const threshold = Date.now() - options.sinceMs;
    filtered = filtered.filter((item) => new Date(item.createdAt).getTime() >= threshold);
  }
  if (options.kind) {
    if (options.kind === 'task' || options.kind === 'reminder' || options.kind === 'question') {
      filtered = filtered.filter((item) => item.kind === 'note' && inferKindFromTags(item.tags) === options.kind);
    } else {
      filtered = filtered.filter((item) => item.kind === options.kind);
    }
  }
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

function buildIndexedMetadataJson(content: string, sourceUri: string | null, existingMetadataJson: string | null, workspaceItems: ItemRecord[]) {
  const rawIndex = buildMarkdownIndex(content);
  const resolvedIndex = resolveMarkdownIndexLinks(rawIndex, sourceUri, workspaceItems);
  return mergeMarkdownIndexIntoMetadata(existingMetadataJson, resolvedIndex);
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
    '  note ws <ls|create|use|current> ...',
    '  note ls [limit] [filters...] [--since Nd] [--kind K] [--archived|--all] [--long|--json]',
    '  note find <query> [--since Nd] [--kind K] [--archived|--all] [--long|--json]',
    '  note show [id|prefix] [--kind K] [--archived|--all] [--json]',
    '  note links <id|prefix> [--json]',
    '  note mv [id|prefix] [--to <workspace-slug>] [--json]',
    '  note archive [id|prefix] [--json]',
    '  note unarchive [id|prefix] [--json]',
    '  note import md <file|dir> [--json]',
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
    '  note ws ls',
    '  note ws create Team Architecture',
    '  note ws use [workspace-slug]',
    '  note ws current',
    '  note mv --to default',
    '  note show',
    '  note links abc123',
    '  note archive abc123',
    '  note ls --archived --json',
    '  note import md ./docs',
    '  note ls --kind document --json',
    '  note rm abc123 --yes',
    '  note edit abc123'
  ].join('\n');
}

async function selectNotesForQuery(store: ReturnType<typeof createNoteStore>, workspaceId: string, opts: CommonOptions) {
  const hasLeadingLimit = opts.remaining[0] && /^\d+$/.test(opts.remaining[0]);
  const limit = hasLeadingLimit ? Number.parseInt(opts.remaining[0]!, 10) : 20;
  const queryTokens = hasLeadingLimit ? opts.remaining.slice(1) : opts.remaining;
  const queryText = queryTokens.join(' ').trim();
  const sourceItems = queryText ? await store.findItems(workspaceId, queryText) : await store.listItems(workspaceId);
  const filteredItems = applyItemFilters(sourceItems, {
    sinceMs: opts.sinceMs,
    kind: opts.kind ?? 'note'
  });
  const notes = filteredItems
    .map((item): NoteRecord =>
      item.kind === 'note'
        ? itemToNoteRecord(item)
        : {
            id: item.id,
            rawText: item.content,
            tags: item.tags,
            kind: 'note',
            createdAt: item.createdAt,
            updatedAt: item.updatedAt
          }
    )
    .slice(
    0,
    Number.isFinite(limit) && limit > 0 ? limit : 20
  );
  return { notes, queryText, limit };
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

  if (first === 'ws') {
    const sub = rest[0];
    const json = rest.includes('--json');
    if (!sub || sub === 'ls') {
      const workspaces = await store.listWorkspaces();
      const activeSlug = getActiveWorkspaceSlug();
      if (json) {
        io.out(JSON.stringify({ active: activeSlug, workspaces }, null, 2));
        return 0;
      }
      workspaces.forEach((ws) => io.out(`${ws.slug}${ws.slug === activeSlug ? ' *' : ''} | ${ws.name}`));
      return 0;
    }
    if (sub === 'current') {
      const activeSlug = getActiveWorkspaceSlug();
      const workspace = await store.getWorkspaceBySlug(activeSlug);
      if (json) {
        io.out(JSON.stringify({ active: activeSlug, workspace }, null, 2));
        return 0;
      }
      io.out(workspace ? `${workspace.slug} | ${workspace.name}` : activeSlug);
      return 0;
    }
    if (sub === 'create') {
      const name = rest.slice(1).filter((t) => t !== '--json').join(' ').trim();
      if (!name) return io.err('Usage: note ws create <name> [--json]'), 1;
      const created = await store.createWorkspace(name);
      if (json) {
        io.out(JSON.stringify(created, null, 2));
        return 0;
      }
      io.out(`Created workspace ${created.slug} | ${created.name}`);
      return 0;
    }
    if (sub === 'use') {
      const providedArgs = rest.slice(1).filter((token) => token !== '--json');
      if (providedArgs.length > 1) return io.err('Usage: note ws use [<slug>] [--json]'), 1;
      const providedSlug = providedArgs[0]?.trim().toLowerCase();
      let selectedSlug: string | null = providedSlug ?? null;
      if (!selectedSlug) {
        const workspaces = await store.listWorkspaces();
        selectedSlug = await runtimeDeps.selectWorkspaceSlug(workspaces);
        if (!selectedSlug) return io.err('Workspace selection cancelled.'), 1;
      }
      const workspace = await store.getWorkspaceBySlug(selectedSlug);
      if (!workspace) return io.err(`Workspace not found: ${selectedSlug}`), 1;
      setActiveWorkspaceSlug(workspace.slug);
      if (json) {
        io.out(JSON.stringify({ active: workspace.slug, workspace }, null, 2));
        return 0;
      }
      io.out(`Active workspace: ${workspace.slug} | ${workspace.name}`);
      return 0;
    }
    io.err('Usage: note ws <ls|create|use|current> ...');
    return 1;
  }

  const activeWorkspaceSlug = getActiveWorkspaceSlug();
  const activeWorkspace = (await store.getWorkspaceBySlug(activeWorkspaceSlug)) ?? (await store.getWorkspaceBySlug('default'));
  if (!activeWorkspace) return io.err('No workspace available. Create one with `note ws create <name>`.') , 1;
  if (activeWorkspace.slug !== activeWorkspaceSlug) setActiveWorkspaceSlug(activeWorkspace.slug);
  const workspaceId = activeWorkspace.id;

  if (first === 'ls') {
    const parsed = parseItemListOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const hasLeadingLimit = parsed.remaining[0] && /^\d+$/.test(parsed.remaining[0]);
    const limit = hasLeadingLimit ? Number.parseInt(parsed.remaining[0]!, 10) : 20;
    const queryText = (hasLeadingLimit ? parsed.remaining.slice(1) : parsed.remaining).join(' ').trim();
    const sourceItems = queryText
      ? await store.findItems(workspaceId, queryText, parsed.visibility)
      : await store.listItems(workspaceId, parsed.visibility);
    const items = applyItemFilters(sourceItems, { sinceMs: parsed.sinceMs, kind: parsed.kind }).slice(
      0,
      Number.isFinite(limit) && limit > 0 ? limit : 20
    );
    if (items.length === 0) return io.out(parsed.output.json ? '[]' : queryText || parsed.sinceMs !== null || parsed.kind ? 'No matching items.' : 'No items yet.'), 0;
    emitItems(io, items, parsed.output);
    return 0;
  }

  if (first === 'find') {
    const parsed = parseItemListOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const query = parsed.remaining.join(' ').trim();
    if (!query) return io.err('Missing query.'), io.err('Usage: note find <query>'), 1;
    const items = applyItemFilters(await store.findItems(workspaceId, query, parsed.visibility), { sinceMs: parsed.sinceMs, kind: parsed.kind });
    if (items.length === 0) return io.out(parsed.output.json ? '[]' : 'No matching items.'), 0;
    emitItems(io, items, parsed.output);
    return 0;
  }

  if (first === 'show') {
    const parsed = parseItemListOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    if (parsed.remaining.length > 1) return io.err('Usage: note show [id|prefix] [--kind K] [--archived|--all] [--json]'), 1;
    const requestedId = parsed.remaining[0]?.trim();
    let selectedId: string | undefined = requestedId;
    if (!selectedId) {
      const candidates = applyItemFilters(await store.listItems(workspaceId, parsed.visibility), {
        sinceMs: parsed.sinceMs,
        kind: parsed.kind
      });
      selectedId = await runtimeDeps.selectItemId(candidates, 'Select item to show') ?? undefined;
      if (!selectedId) {
        io.err('Item selection cancelled.');
        return 1;
      }
    }
    const result = await store.getItemById(workspaceId, selectedId);
    if (result.status === 'not_found') return io.err(`Item not found: ${selectedId}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous item id prefix: ${selectedId}`);
      result.matches.forEach((match) => io.err(`  ${formatItemLine(match)}`));
      return 1;
    }
    if (parsed.output.json) {
      if (result.item.kind === 'note') return io.out(JSON.stringify(itemToNoteRecord(result.item), null, 2)), 0;
      return io.out(JSON.stringify(result.item, null, 2)), 0;
    }
    if (result.item.kind === 'note') {
      io.out(formatNoteDetail(itemToNoteRecord(result.item)));
      return 0;
    }
    io.out(formatItemDetail(result.item));
    return 0;
  }

  if (first === 'links') {
    let json = false;
    const positional: string[] = [];
    for (const token of rest) {
      if (token === '--json') {
        json = true;
        continue;
      }
      positional.push(token);
    }
    if (positional.length !== 1) return io.err('Usage: note links <id|prefix> [--json]'), 1;
    const requestedId = positional[0]!.trim();
    const result = await store.getItemById(workspaceId, requestedId);
    if (result.status === 'not_found') return io.err(`Item not found: ${requestedId}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous item id prefix: ${requestedId}`);
      result.matches.forEach((match) => io.err(`  ${formatItemLine(match)}`));
      return 1;
    }

    const target = result.item;
    const allItems = await store.listItems(workspaceId, 'all');
    const outboundLinks = getMarkdownIndexFromMetadata(target.metadataJson)?.links ?? [];
    const backlinks: Array<{ sourceItemId: string; sourceTitle: string | null; sourceKind: ItemKind; rawTarget: string; text: string | null }> = [];
    for (const sourceItem of allItems) {
      const index = getMarkdownIndexFromMetadata(sourceItem.metadataJson);
      if (!index) continue;
      for (const link of index.links) {
        if (link.resolvedItemId === target.id) {
          backlinks.push({
            sourceItemId: sourceItem.id,
            sourceTitle: sourceItem.title,
            sourceKind: sourceItem.kind,
            rawTarget: link.rawTarget,
            text: link.text
          });
        }
      }
    }

    if (json) {
      io.out(
        JSON.stringify(
          {
            item: target,
            outboundLinks,
            backlinks
          },
          null,
          2
        )
      );
      return 0;
    }

    io.out(`Item: ${target.id} | ${target.title ?? summarizeTextPreview(target.content)} | [${target.kind}]`);
    io.out('Outbound links:');
    if (outboundLinks.length === 0) {
      io.out('- (none)');
    } else {
      for (const link of outboundLinks) {
        const resolved = link.resolvedItemId ? `${link.resolvedItemId}${link.resolvedAnchor ? `#${link.resolvedAnchor}` : ''}` : 'unresolved';
        const text = link.text ? `"${link.text}" ` : '';
        io.out(`- [${link.kind}] ${text}${link.rawTarget} -> ${resolved}`);
      }
    }
    io.out('Backlinks:');
    if (backlinks.length === 0) {
      io.out('- (none)');
    } else {
      for (const backlink of backlinks) {
        io.out(`- ${backlink.sourceItemId} | [${backlink.sourceKind}] ${backlink.sourceTitle ?? '(untitled)'} via ${backlink.rawTarget}`);
      }
    }
    return 0;
  }

  if (first === 'mv') {
    let json = false;
    let targetSlug: string | null = null;
    const positional: string[] = [];
    for (let index = 0; index < rest.length; index += 1) {
      const token = rest[index];
      if (token === '--json') {
        json = true;
        continue;
      }
      if (token === '--to') {
        const value = rest[index + 1];
        if (!value) return io.err('Missing value for --to'), 1;
        targetSlug = value.trim().toLowerCase();
        index += 1;
        continue;
      }
      positional.push(token);
    }
    if (positional.length > 1) return io.err('Usage: note mv [id|prefix] [--to <workspace-slug>] [--json]'), 1;
    const requestedId = positional[0]?.trim();
    let selectedId: string | undefined = requestedId;
    if (!selectedId) {
      const candidates = await store.listItems(workspaceId, 'active');
      selectedId = await runtimeDeps.selectItemId(candidates, 'Select item to move') ?? undefined;
      if (!selectedId) {
        io.err('Item selection cancelled.');
        return 1;
      }
    }

    let targetWorkspace: Awaited<ReturnType<typeof store.getWorkspaceBySlug>> | null = null;
    if (targetSlug) {
      targetWorkspace = await store.getWorkspaceBySlug(targetSlug);
      if (!targetWorkspace) return io.err(`Workspace not found: ${targetSlug}`), 1;
    } else {
      const workspaces = (await store.listWorkspaces()).filter((ws) => ws.id !== workspaceId);
      const selectedWorkspaceSlug = await runtimeDeps.selectWorkspaceSlug(workspaces);
      if (!selectedWorkspaceSlug) return io.err('Workspace selection cancelled.'), 1;
      targetWorkspace = await store.getWorkspaceBySlug(selectedWorkspaceSlug);
      if (!targetWorkspace) return io.err('Workspace not found: (selection)'), 1;
    }
    if (targetWorkspace.id === workspaceId) return io.err(`Item is already in workspace: ${targetWorkspace.slug}`), 1;

    const result = await store.getItemById(workspaceId, selectedId);
    if (result.status === 'not_found') return io.err(`Item not found: ${selectedId}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous item id prefix: ${selectedId}`);
      result.matches.forEach((match) => io.err(`  ${formatItemLine(match)}`));
      return 1;
    }

    const moved = await store.moveItem(workspaceId, result.item.id, targetWorkspace.id);
    if (json) {
      io.out(JSON.stringify({ moved: true, id: moved.id, toWorkspace: targetWorkspace.slug }, null, 2));
      return 0;
    }
    io.out(`Moved item ${moved.id} to workspace ${targetWorkspace.slug}`);
    return 0;
  }

  if (first === 'archive' || first === 'unarchive') {
    let json = false;
    const positional: string[] = [];
    for (const token of rest) {
      if (token === '--json') {
        json = true;
        continue;
      }
      positional.push(token);
    }
    if (positional.length > 1) {
      io.err(first === 'archive' ? 'Usage: note archive <id|prefix> [--json]' : 'Usage: note unarchive <id|prefix> [--json]');
      return 1;
    }
    const requestedId = positional[0]?.trim();
    let selectedId: string | undefined = requestedId;
    if (!selectedId) {
      const visibility = first === 'archive' ? 'active' : 'archived';
      const candidates = await store.listItems(workspaceId, visibility);
      selectedId =
        (await runtimeDeps.selectItemId(candidates, first === 'archive' ? 'Select item to archive' : 'Select item to unarchive')) ??
        undefined;
      if (!selectedId) {
        io.err('Item selection cancelled.');
        return 1;
      }
    }

    const result = await store.getItemById(workspaceId, selectedId);
    if (result.status === 'not_found') return io.err(`Item not found: ${selectedId}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous item id prefix: ${selectedId}`);
      result.matches.forEach((match) => io.err(`  ${formatItemLine(match)}`));
      return 1;
    }

    const updated =
      first === 'archive'
        ? await store.archiveItem(workspaceId, result.item.id)
        : await store.unarchiveItem(workspaceId, result.item.id);

    if (json) {
      io.out(
        JSON.stringify(
          {
            id: updated.id,
            archived: Boolean(updated.archivedAt),
            archivedAt: updated.archivedAt
          },
          null,
          2
        )
      );
      return 0;
    }
    io.out(first === 'archive' ? `Archived item ${updated.id}` : `Unarchived item ${updated.id}`);
    return 0;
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

    const existingItems = await store.listItems(workspaceId);
    const workspaceItemsForResolution = await store.listItems(workspaceId, 'all');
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
      const metadataWithHash = JSON.stringify({ fileHashSha256 });
      const metadataJson = buildIndexedMetadataJson(content, file, metadataWithHash, workspaceItemsForResolution);
      const item = await store.addItem({
        workspaceId,
        kind: 'document',
        title,
        content,
        sourceType: 'import_md',
        sourceUri: file,
        metadataJson,
        tags
      });
      existingItems.unshift(item);
      workspaceItemsForResolution.unshift(item);
      imported.push(item);
    }

    // Re-resolve links once all files in this import run exist in the workspace.
    if (imported.length > 0) {
      const latestWorkspaceItems = await store.listItems(workspaceId, 'all');
      for (let index = 0; index < imported.length; index += 1) {
        const item = imported[index];
        const metadataJson = buildIndexedMetadataJson(item.content, item.sourceUri, item.metadataJson, latestWorkspaceItems);
        const updated = await store.updateItem(workspaceId, item.id, {
          title: item.title,
          content: item.content,
          metadataJson,
          tags: item.tags
        });
        imported[index] = updated;
      }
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
    io.err('`note migrate` has been removed (legacy notes compatibility was dropped).');
    return 1;
  }

  if (first === 'edit') {
    if (rest.length > 1) return io.err('Usage: note edit [id|prefix]'), 1;
    const requestedId = rest[0]?.trim();
    let selectedId: string | undefined = requestedId;
    if (!selectedId) {
      const candidates = await store.listItems(workspaceId, 'active');
      selectedId = await runtimeDeps.selectItemId(candidates, 'Select item to edit') ?? undefined;
      if (!selectedId) {
        io.err('Item selection cancelled.');
        return 1;
      }
    }
    const result = await store.getItemById(workspaceId, selectedId);
    if (result.status === 'not_found') return io.err(`Item not found: ${selectedId}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous item id prefix: ${selectedId}`);
      result.matches.forEach((match) => io.err(`  ${formatItemLine(match)}`));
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
      io.out(`No changes for item ${result.item.id}`);
      return 0;
    }

    const workspaceItemsForResolution = await store.listItems(workspaceId, 'all');
    const metadataJson = buildIndexedMetadataJson(
      parsedEdited.rawText,
      result.item.sourceUri,
      result.item.metadataJson,
      workspaceItemsForResolution
    );

    const updated = await store.updateItem(workspaceId, result.item.id, {
      title: firstMarkdownHeadingTitle(parsedEdited.rawText),
      content: parsedEdited.rawText,
      metadataJson,
      tags: parsedEdited.tags
    });
    if (updated.kind === 'note') {
      const updatedNote = itemToNoteRecord(updated);
      io.out(`Updated note ${updatedNote.id} [${updatedNote.kind}]${updatedNote.tags.length ? ` ${updatedNote.tags.map((tag) => `#${tag}`).join(' ')}` : ''}`);
      return 0;
    }
    io.out(`Updated item ${updated.id} [${updated.kind}]${updated.tags.length ? ` ${updated.tags.map((tag) => `#${tag}`).join(' ')}` : ''}`);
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
    if (positional.length > 1) return io.err('Usage: note rm [id|prefix] [--yes] [--json]'), 1;
    const requestedId = positional[0]?.trim();
    let selectedId: string | undefined = requestedId;
    if (!selectedId) {
      const candidates = await store.listItems(workspaceId, 'active');
      selectedId = await runtimeDeps.selectItemId(candidates, 'Select item to delete') ?? undefined;
      if (!selectedId) {
        io.err('Item selection cancelled.');
        return 1;
      }
    }

    const result = await store.getItemById(workspaceId, selectedId);
    if (result.status === 'not_found') return io.err(`Item not found: ${selectedId}`), 1;
    if (result.status === 'ambiguous') {
      io.err(`Ambiguous item id prefix: ${selectedId}`);
      result.matches.forEach((match) => io.err(`  ${formatItemLine(match)}`));
      return 1;
    }

    if (!yes) {
      io.out(`Delete item ${result.item.id}?`);
      io.out(formatItemLine(result.item));
      const confirmed = await runtimeDeps.confirm('Type y to confirm: ');
      if (!confirmed) {
        io.out(json ? JSON.stringify({ deleted: false, id: result.item.id, reason: 'cancelled' }, null, 2) : 'Delete cancelled.');
        return 1;
      }
    }

    await store.deleteItem(workspaceId, result.item.id);
    if (json) {
      io.out(JSON.stringify({ deleted: true, id: result.item.id }, null, 2));
      return 0;
    }
    io.out(`Deleted item ${result.item.id}`);
    return 0;
  }

  if (first === 'tags') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    if (parsed.remaining.length > 0) return io.err('Usage: note tags [--json]'), 1;
    const tags = await store.listTags(workspaceId);
    if (parsed.output.json) return io.out(JSON.stringify(tags, null, 2)), 0;
    if (tags.length === 0) return io.out('No tags yet.'), 0;
    tags.forEach((tag) => io.out(`#${tag.tag} (${tag.count})`));
    return 0;
  }

  if (first === 'summarize') {
    const parsed = parseCommonOptions(rest);
    if ('error' in parsed) return io.err(parsed.error ?? 'Invalid options'), 1;
    const { notes, queryText } = await selectNotesForQuery(store, workspaceId, parsed);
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
        workspaceId,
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
    const summaries = await store.listSummaries(workspaceId, Number.isFinite(limit) && limit > 0 ? limit : 20);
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
    const result = await store.getSummaryById(workspaceId, id);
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
    const { notes, queryText } = await selectNotesForQuery(store, workspaceId, parsed);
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
        workspaceId,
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
  const workspaceItemsForResolution = await store.listItems(workspaceId, 'all');
  const metadataJson = buildIndexedMetadataJson(parsedInput.rawText, null, null, workspaceItemsForResolution);
  const noteItem = await store.addItem({
    workspaceId,
    kind: 'note',
    title: firstMarkdownHeadingTitle(parsedInput.rawText),
    content: parsedInput.rawText,
    sourceType: 'cli',
    sourceUri: null,
    metadataJson,
    tags: parsedInput.tags
  });
  const note = itemToNoteRecord(noteItem);
  io.out(`Saved note ${note.id} [${note.kind}]${note.tags.length ? ` ${note.tags.map((tag) => `#${tag}`).join(' ')}` : ''}`);
  return 0;
}
