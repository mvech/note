import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type {
  GetByIdResult,
  GetItemByIdResult,
  GetSummaryByIdResult,
  ItemKind,
  ItemRecord,
  NoteKind,
  NoteRecord,
  NoteStore,
  SummaryRecord,
  ThemeItem,
  ThemeRunRecord
} from './types.js';

function nowIso() {
  return new Date().toISOString();
}

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function filterByQueryTextAndTags(notes: NoteRecord[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  const tagFilters = Array.from(normalized.matchAll(/#([a-zA-Z0-9_-]+)/g)).map((match) => match[1]);
  const textQuery = normalized.replace(/#([a-zA-Z0-9_-]+)/g, '').trim();

  return notes.filter((note) => {
    const matchesTags = tagFilters.every((tag) => note.tags.includes(tag));
    if (!matchesTags) {
      return false;
    }
    if (!textQuery) {
      return true;
    }
    return note.rawText.toLowerCase().includes(textQuery);
  });
}

function splitQueryToTextAndTags(query: string) {
  const normalized = query.trim().toLowerCase();
  const tagFilters = Array.from(normalized.matchAll(/#([a-zA-Z0-9_-]+)/g)).map((match) => match[1]);
  const textQuery = normalized.replace(/#([a-zA-Z0-9_-]+)/g, '').trim();
  return { normalized, tagFilters, textQuery };
}

function filterByQueryTextAndTagsForItems(items: ItemRecord[], query: string) {
  const { normalized, tagFilters, textQuery } = splitQueryToTextAndTags(query);
  if (!normalized) return [];
  return items.filter((item) => {
    const matchesTags = tagFilters.every((tag) => item.tags.includes(tag));
    if (!matchesTags) return false;
    if (!textQuery) return true;
    const haystack = `${item.title ?? ''}\n${item.content}`.toLowerCase();
    return haystack.includes(textQuery);
  });
}

function sqlString(value: string) {
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlNullable(value: string | null) {
  return value === null ? 'NULL' : sqlString(value);
}

function runSqlite(dbPath: string, sql: string, jsonMode = false) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const args = ['-cmd', '.timeout 2000', dbPath];
  if (jsonMode) {
    args.unshift('-json');
  }
  args.push(sql);
  const result = spawnSync('sqlite3', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || 'sqlite3 command failed');
  }
  return result.stdout;
}

function parseTagsCsv(csv: string | null | undefined): string[] {
  if (!csv) {
    return [];
  }
  return csv.split(',').map((tag) => tag.trim()).filter(Boolean);
}

function mapNoteRow(row: Record<string, unknown>): NoteRecord {
  return {
    id: String(row.id),
    rawText: String(row.raw_text),
    tags: parseTagsCsv((row.tags_csv as string | null | undefined) ?? ''),
    kind: (String(row.kind) as NoteKind) || 'note',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function mapSummaryRow(row: Record<string, unknown>): SummaryRecord {
  return {
    id: String(row.id),
    createdAt: String(row.created_at),
    provider: String(row.provider),
    model: String(row.model),
    queryText: row.query_text == null ? null : String(row.query_text),
    sinceWindow: row.since_window == null ? null : String(row.since_window),
    kindFilter: row.kind_filter == null ? null : (String(row.kind_filter) as NoteKind),
    preset: row.preset == null ? null : String(row.preset),
    noteCount: Number(row.note_count),
    summaryText: String(row.summary_text)
  };
}

function mapItemRow(row: Record<string, unknown>): ItemRecord {
  return {
    id: String(row.id),
    kind: (String(row.kind) as ItemKind) || 'document',
    title: row.title == null ? null : String(row.title),
    content: String(row.content),
    sourceType: String(row.source_type),
    sourceUri: row.source_uri == null ? null : String(row.source_uri),
    metadataJson: row.metadata_json == null ? null : String(row.metadata_json),
    tags: parseTagsCsv((row.tags_csv as string | null | undefined) ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function mapThemeRunRow(row: Record<string, unknown>): ThemeRunRecord {
  let themesJson: ThemeItem[] = [];
  const raw = row.themes_json == null ? '[]' : String(row.themes_json);
  try {
    themesJson = JSON.parse(raw) as ThemeItem[];
  } catch {
    themesJson = [];
  }

  return {
    id: String(row.id),
    createdAt: String(row.created_at),
    provider: String(row.provider),
    model: String(row.model),
    queryText: row.query_text == null ? null : String(row.query_text),
    sinceWindow: row.since_window == null ? null : String(row.since_window),
    kindFilter: row.kind_filter == null ? null : (String(row.kind_filter) as NoteKind),
    noteCount: Number(row.note_count),
    themesJson,
    rawOutput: String(row.raw_output)
  };
}

function readJsonRows<T extends Record<string, unknown>, U>(output: string, mapper: (row: T) => U): U[] {
  const trimmed = output.trim();
  if (!trimmed) {
    return [];
  }
  const rows = JSON.parse(trimmed) as T[];
  return rows.map(mapper);
}

export class SqliteNoteStore implements NoteStore {
  private initialized = false;

  constructor(private readonly dbPath: string) {}

  private init() {
    if (this.initialized) {
      return;
    }

    runSqlite(
      this.dbPath,
      [
        'PRAGMA journal_mode=WAL;',
        'CREATE TABLE IF NOT EXISTS notes (',
        '  id TEXT PRIMARY KEY,',
        '  raw_text TEXT NOT NULL,',
        '  kind TEXT NOT NULL,',
        '  created_at TEXT NOT NULL,',
        '  updated_at TEXT NOT NULL',
        ');',
        'CREATE TABLE IF NOT EXISTS note_tags (',
        '  note_id TEXT NOT NULL,',
        '  tag TEXT NOT NULL,',
        '  PRIMARY KEY (note_id, tag)',
        ');',
        'CREATE INDEX IF NOT EXISTS idx_note_tags_tag ON note_tags(tag);',
        'CREATE INDEX IF NOT EXISTS idx_notes_created_at ON notes(created_at DESC);',
        'CREATE TABLE IF NOT EXISTS items (',
        '  id TEXT PRIMARY KEY,',
        '  kind TEXT NOT NULL,',
        '  title TEXT NULL,',
        '  content TEXT NOT NULL,',
        '  source_type TEXT NOT NULL,',
        '  source_uri TEXT NULL,',
        '  metadata_json TEXT NULL,',
        '  created_at TEXT NOT NULL,',
        '  updated_at TEXT NOT NULL',
        ');',
        'CREATE TABLE IF NOT EXISTS item_tags (',
        '  item_id TEXT NOT NULL,',
        '  tag TEXT NOT NULL,',
        '  PRIMARY KEY (item_id, tag)',
        ');',
        'CREATE INDEX IF NOT EXISTS idx_item_tags_tag ON item_tags(tag);',
        'CREATE INDEX IF NOT EXISTS idx_items_created_at ON items(created_at DESC);',
        'CREATE TABLE IF NOT EXISTS summaries (',
        '  id TEXT PRIMARY KEY,',
        '  created_at TEXT NOT NULL,',
        '  provider TEXT NOT NULL,',
        '  model TEXT NOT NULL,',
        '  query_text TEXT NULL,',
        '  since_window TEXT NULL,',
        '  kind_filter TEXT NULL,',
        '  preset TEXT NULL,',
        '  note_count INTEGER NOT NULL,',
        '  summary_text TEXT NOT NULL',
        ');',
        'CREATE TABLE IF NOT EXISTS summary_notes (',
        '  summary_id TEXT NOT NULL,',
        '  note_id TEXT NOT NULL,',
        '  PRIMARY KEY (summary_id, note_id)',
        ');',
        'CREATE INDEX IF NOT EXISTS idx_summaries_created_at ON summaries(created_at DESC);',
        'CREATE TABLE IF NOT EXISTS theme_runs (',
        '  id TEXT PRIMARY KEY,',
        '  created_at TEXT NOT NULL,',
        '  provider TEXT NOT NULL,',
        '  model TEXT NOT NULL,',
        '  query_text TEXT NULL,',
        '  since_window TEXT NULL,',
        '  kind_filter TEXT NULL,',
        '  note_count INTEGER NOT NULL,',
        '  themes_json TEXT NOT NULL,',
        '  raw_output TEXT NOT NULL',
        ');',
        'CREATE TABLE IF NOT EXISTS theme_run_notes (',
        '  theme_run_id TEXT NOT NULL,',
        '  note_id TEXT NOT NULL,',
        '  PRIMARY KEY (theme_run_id, note_id)',
        ');',
        'CREATE INDEX IF NOT EXISTS idx_theme_runs_created_at ON theme_runs(created_at DESC);'
      ].join('\n')
    );

    this.initialized = true;
  }

  async add(rawText: string, tags: string[], kind: NoteKind): Promise<NoteRecord> {
    this.init();
    const id = makeId();
    const timestamp = nowIso();
    const statements = [
      'BEGIN;',
      `INSERT INTO notes (id, raw_text, kind, created_at, updated_at) VALUES (${sqlString(id)}, ${sqlString(rawText)}, ${sqlString(
        kind
      )}, ${sqlString(timestamp)}, ${sqlString(timestamp)});`,
      ...tags.map((tag) => `INSERT INTO note_tags (note_id, tag) VALUES (${sqlString(id)}, ${sqlString(tag)});`),
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
    return { id, rawText, tags, kind, createdAt: timestamp, updatedAt: timestamp };
  }

  async listAll(): Promise<NoteRecord[]> {
    this.init();
    const sql = `
      SELECT
        n.id,
        n.raw_text,
        n.kind,
        n.created_at,
        n.updated_at,
        COALESCE((SELECT group_concat(tag, ',') FROM note_tags nt WHERE nt.note_id = n.id ORDER BY tag), '') AS tags_csv
      FROM notes n
      ORDER BY n.created_at DESC;
    `;
    return readJsonRows(runSqlite(this.dbPath, sql, true), mapNoteRow);
  }

  async find(query: string): Promise<NoteRecord[]> {
    return filterByQueryTextAndTags(await this.listAll(), query);
  }

  async getById(idOrPrefix: string): Promise<GetByIdResult> {
    const notes = await this.listAll();
    const exact = notes.find((note) => note.id === idOrPrefix);
    if (exact) return { status: 'found', note: exact };
    const prefixMatches = notes.filter((note) => note.id.startsWith(idOrPrefix));
    if (prefixMatches.length === 0) return { status: 'not_found' };
    if (prefixMatches.length === 1) return { status: 'found', note: prefixMatches[0] };
    return { status: 'ambiguous', matches: prefixMatches.slice(0, 10) };
  }

  async updateNote(id: string, rawText: string, tags: string[], kind: NoteKind): Promise<NoteRecord> {
    this.init();
    const existing = await this.getById(id);
    if (existing.status !== 'found') {
      throw new Error(`Note not found: ${id}`);
    }
    const updatedAt = nowIso();
    const statements = [
      'BEGIN;',
      `UPDATE notes SET raw_text = ${sqlString(rawText)}, kind = ${sqlString(kind)}, updated_at = ${sqlString(updatedAt)} WHERE id = ${sqlString(id)};`,
      `DELETE FROM note_tags WHERE note_id = ${sqlString(id)};`,
      ...tags.map((tag) => `INSERT INTO note_tags (note_id, tag) VALUES (${sqlString(id)}, ${sqlString(tag)});`),
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
    return {
      ...existing.note,
      rawText,
      tags,
      kind,
      updatedAt
    };
  }

  async deleteNote(id: string): Promise<void> {
    this.init();
    const statements = [
      'BEGIN;',
      `DELETE FROM note_tags WHERE note_id = ${sqlString(id)};`,
      `DELETE FROM summary_notes WHERE note_id = ${sqlString(id)};`,
      `DELETE FROM theme_run_notes WHERE note_id = ${sqlString(id)};`,
      `DELETE FROM notes WHERE id = ${sqlString(id)};`,
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
  }

  async addItem(input: {
    kind: ItemKind;
    title: string | null;
    content: string;
    sourceType: string;
    sourceUri: string | null;
    metadataJson: string | null;
    tags: string[];
  }): Promise<ItemRecord> {
    this.init();
    const id = makeId();
    const timestamp = nowIso();
    const statements = [
      'BEGIN;',
      `INSERT INTO items (id, kind, title, content, source_type, source_uri, metadata_json, created_at, updated_at)
       VALUES (${sqlString(id)}, ${sqlString(input.kind)}, ${sqlNullable(input.title)}, ${sqlString(input.content)}, ${sqlString(input.sourceType)},
       ${sqlNullable(input.sourceUri)}, ${sqlNullable(input.metadataJson)}, ${sqlString(timestamp)}, ${sqlString(timestamp)});`,
      ...input.tags.map((tag) => `INSERT INTO item_tags (item_id, tag) VALUES (${sqlString(id)}, ${sqlString(tag)});`),
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
    return {
      id,
      kind: input.kind,
      title: input.title,
      content: input.content,
      sourceType: input.sourceType,
      sourceUri: input.sourceUri,
      metadataJson: input.metadataJson,
      tags: input.tags,
      createdAt: timestamp,
      updatedAt: timestamp
    };
  }

  async listItems(): Promise<ItemRecord[]> {
    this.init();
    const sql = `
      SELECT
        i.id,
        i.kind,
        i.title,
        i.content,
        i.source_type,
        i.source_uri,
        i.metadata_json,
        i.created_at,
        i.updated_at,
        COALESCE((SELECT group_concat(tag, ',') FROM item_tags it WHERE it.item_id = i.id ORDER BY tag), '') AS tags_csv
      FROM items i
      ORDER BY i.created_at DESC;
    `;
    return readJsonRows(runSqlite(this.dbPath, sql, true), mapItemRow);
  }

  async findItems(query: string): Promise<ItemRecord[]> {
    return filterByQueryTextAndTagsForItems(await this.listItems(), query);
  }

  async getItemById(idOrPrefix: string): Promise<GetItemByIdResult> {
    const items = await this.listItems();
    const exact = items.find((item) => item.id === idOrPrefix);
    if (exact) return { status: 'found', item: exact };
    const prefixMatches = items.filter((item) => item.id.startsWith(idOrPrefix));
    if (prefixMatches.length === 0) return { status: 'not_found' };
    if (prefixMatches.length === 1) return { status: 'found', item: prefixMatches[0] };
    return { status: 'ambiguous', matches: prefixMatches.slice(0, 10) };
  }

  async updateItem(id: string, input: { title: string | null; content: string; metadataJson: string | null; tags: string[] }): Promise<ItemRecord> {
    this.init();
    const existing = await this.getItemById(id);
    if (existing.status !== 'found') {
      throw new Error(`Item not found: ${id}`);
    }
    const updatedAt = nowIso();
    const statements = [
      'BEGIN;',
      `UPDATE items SET title = ${sqlNullable(input.title)}, content = ${sqlString(input.content)}, metadata_json = ${sqlNullable(
        input.metadataJson
      )}, updated_at = ${sqlString(updatedAt)} WHERE id = ${sqlString(id)};`,
      `DELETE FROM item_tags WHERE item_id = ${sqlString(id)};`,
      ...input.tags.map((tag) => `INSERT INTO item_tags (item_id, tag) VALUES (${sqlString(id)}, ${sqlString(tag)});`),
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
    return {
      ...existing.item,
      title: input.title,
      content: input.content,
      metadataJson: input.metadataJson,
      tags: input.tags,
      updatedAt
    };
  }

  async deleteItem(id: string): Promise<void> {
    this.init();
    const statements = [
      'BEGIN;',
      `DELETE FROM item_tags WHERE item_id = ${sqlString(id)};`,
      `DELETE FROM summary_notes WHERE note_id = ${sqlString(id)};`,
      `DELETE FROM theme_run_notes WHERE note_id = ${sqlString(id)};`,
      `DELETE FROM items WHERE id = ${sqlString(id)};`,
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
  }

  async listTags(): Promise<Array<{ tag: string; count: number }>> {
    this.init();
    const sql = `
      SELECT it.tag AS tag, COUNT(*) AS count
      FROM item_tags it
      JOIN items i ON i.id = it.item_id
      WHERE i.kind = 'note'
      GROUP BY it.tag
      ORDER BY count DESC, tag ASC;
    `;
    const rows = readJsonRows(runSqlite(this.dbPath, sql, true), (row: { tag: string; count: number | string }) => ({
      tag: row.tag,
      count: Number(row.count)
    }));
    return rows;
  }

  async saveSummary(input: {
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: NoteKind | null;
    preset: string | null;
    noteIds: string[];
    summaryText: string;
  }): Promise<SummaryRecord> {
    this.init();
    const id = makeId();
    const createdAt = nowIso();
    const statements = [
      'BEGIN;',
      `INSERT INTO summaries (id, created_at, provider, model, query_text, since_window, kind_filter, preset, note_count, summary_text)
       VALUES (${sqlString(id)}, ${sqlString(createdAt)}, ${sqlString(input.provider)}, ${sqlString(input.model)}, ${sqlNullable(
        input.queryText
      )}, ${sqlNullable(input.sinceWindow)}, ${sqlNullable(input.kindFilter)}, ${sqlNullable(input.preset)}, ${input.noteIds.length}, ${sqlString(
        input.summaryText
      )});`,
      ...input.noteIds.map((noteId) => `INSERT INTO summary_notes (summary_id, note_id) VALUES (${sqlString(id)}, ${sqlString(noteId)});`),
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));

    return {
      id,
      createdAt,
      provider: input.provider,
      model: input.model,
      queryText: input.queryText,
      sinceWindow: input.sinceWindow,
      kindFilter: input.kindFilter,
      preset: input.preset,
      noteCount: input.noteIds.length,
      summaryText: input.summaryText
    };
  }

  async listSummaries(limit = 20): Promise<SummaryRecord[]> {
    this.init();
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : 20;
    const sql = `SELECT * FROM summaries ORDER BY created_at DESC LIMIT ${safeLimit};`;
    return readJsonRows(runSqlite(this.dbPath, sql, true), mapSummaryRow);
  }

  async getSummaryById(idOrPrefix: string): Promise<GetSummaryByIdResult> {
    this.init();
    const summaries = await this.listSummaries(500);
    const exact = summaries.find((summary) => summary.id === idOrPrefix);
    const chosen = exact ?? null;

    if (!chosen) {
      const prefixMatches = summaries.filter((summary) => summary.id.startsWith(idOrPrefix));
      if (prefixMatches.length === 0) return { status: 'not_found' };
      if (prefixMatches.length > 1) return { status: 'ambiguous', matches: prefixMatches.slice(0, 10) };
      const summary = prefixMatches[0];
      const notes = this.getNotesForSummary(summary.id);
      return { status: 'found', summary, notes: await notes };
    }

    return { status: 'found', summary: chosen, notes: await this.getNotesForSummary(chosen.id) };
  }

  private async getNotesForSummary(summaryId: string): Promise<NoteRecord[]> {
    const linkSql = `SELECT note_id FROM summary_notes WHERE summary_id = ${sqlString(summaryId)};`;
    const linked = readJsonRows(runSqlite(this.dbPath, linkSql, true), (row: { note_id: string }) => row.note_id);
    if (linked.length === 0) return [];

    const legacyNotes = await this.listAll();
    const itemNotes = (await this.listItems())
      .filter((item) => item.kind === 'note')
      .map<NoteRecord>((item) => ({
        id: item.id,
        rawText: item.content,
        tags: item.tags,
        kind: (item.kind as NoteKind) || 'note',
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      }));

    const byId = new Map<string, NoteRecord>();
    for (const note of [...legacyNotes, ...itemNotes]) {
      byId.set(note.id, note);
    }

    return linked.map((id) => byId.get(id)).filter((value): value is NoteRecord => Boolean(value));
  }

  async saveThemesRun(input: {
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: NoteKind | null;
    noteIds: string[];
    themesJson: ThemeItem[];
    rawOutput: string;
  }): Promise<ThemeRunRecord> {
    this.init();
    const id = makeId();
    const createdAt = nowIso();
    const themesSerialized = JSON.stringify(input.themesJson);
    const statements = [
      'BEGIN;',
      `INSERT INTO theme_runs (id, created_at, provider, model, query_text, since_window, kind_filter, note_count, themes_json, raw_output)
       VALUES (${sqlString(id)}, ${sqlString(createdAt)}, ${sqlString(input.provider)}, ${sqlString(input.model)}, ${sqlNullable(
        input.queryText
      )}, ${sqlNullable(input.sinceWindow)}, ${sqlNullable(input.kindFilter)}, ${input.noteIds.length}, ${sqlString(themesSerialized)}, ${sqlString(
        input.rawOutput
      )});`,
      ...input.noteIds.map((noteId) => `INSERT INTO theme_run_notes (theme_run_id, note_id) VALUES (${sqlString(id)}, ${sqlString(noteId)});`),
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
    return {
      id,
      createdAt,
      provider: input.provider,
      model: input.model,
      queryText: input.queryText,
      sinceWindow: input.sinceWindow,
      kindFilter: input.kindFilter,
      noteCount: input.noteIds.length,
      themesJson: input.themesJson,
      rawOutput: input.rawOutput
    };
  }

  async listRecentThemeRuns(limit = 20): Promise<ThemeRunRecord[]> {
    this.init();
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : 20;
    const sql = `SELECT * FROM theme_runs ORDER BY created_at DESC LIMIT ${safeLimit};`;
    return readJsonRows(runSqlite(this.dbPath, sql, true), mapThemeRunRow);
  }
}

export function defaultStorePath() {
  return process.env.DOCWIZ_NOTE_STORE_PATH ?? path.resolve(process.cwd(), 'workspace/notes/notes.sqlite');
}

export function createNoteStore(filePath = defaultStorePath()): NoteStore {
  return new SqliteNoteStore(filePath);
}
