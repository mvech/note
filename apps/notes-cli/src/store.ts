import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type {
  GetItemByIdResult,
  GetSummaryByIdResult,
  ItemKind,
  ItemRecord,
  NoteKind,
  NoteRecord,
  QueryKind,
  NoteStore,
  SummaryRecord,
  ThemeItem,
  ThemeRunRecord,
  WorkspaceRecord
} from './types.js';

function nowIso() {
  return new Date().toISOString();
}

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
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

function tableExists(dbPath: string, tableName: string): boolean {
  const sql = `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ${sqlString(tableName)};`;
  const rows = readJsonRows(runSqlite(dbPath, sql, true), (row: { name: string }) => row.name);
  return rows.length > 0;
}

function columnExists(dbPath: string, tableName: string, columnName: string): boolean {
  if (!tableExists(dbPath, tableName)) return false;
  const sql = `PRAGMA table_info(${tableName});`;
  const rows = readJsonRows(runSqlite(dbPath, sql, true), (row: { name: string }) => row.name);
  return rows.includes(columnName);
}

function parseTagsCsv(csv: string | null | undefined): string[] {
  if (!csv) {
    return [];
  }
  return csv.split(',').map((tag) => tag.trim()).filter(Boolean);
}

function mapSummaryRow(row: Record<string, unknown>): SummaryRecord {
  return {
    id: String(row.id),
    createdAt: String(row.created_at),
    provider: String(row.provider),
    model: String(row.model),
    queryText: row.query_text == null ? null : String(row.query_text),
    sinceWindow: row.since_window == null ? null : String(row.since_window),
    kindFilter: row.kind_filter == null ? null : (String(row.kind_filter) as QueryKind),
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
    archivedAt: row.archived_at == null ? null : String(row.archived_at),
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
    kindFilter: row.kind_filter == null ? null : (String(row.kind_filter) as QueryKind),
    noteCount: Number(row.note_count),
    themesJson,
    rawOutput: String(row.raw_output)
  };
}

function mapWorkspaceRow(row: Record<string, unknown>): WorkspaceRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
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
        'CREATE TABLE IF NOT EXISTS workspaces (',
        "  id TEXT PRIMARY KEY,",
        '  slug TEXT NOT NULL UNIQUE,',
        '  name TEXT NOT NULL,',
        '  created_at TEXT NOT NULL,',
        '  updated_at TEXT NOT NULL',
        ');',
        'CREATE TABLE IF NOT EXISTS items (',
        '  id TEXT PRIMARY KEY,',
        '  workspace_id TEXT NOT NULL DEFAULT \'default\',',
        '  kind TEXT NOT NULL,',
        '  title TEXT NULL,',
        '  content TEXT NOT NULL,',
        '  source_type TEXT NOT NULL,',
        '  source_uri TEXT NULL,',
        '  metadata_json TEXT NULL,',
        '  archived_at TEXT NULL,',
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
        '  workspace_id TEXT NOT NULL DEFAULT \'default\',',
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
        'CREATE TABLE IF NOT EXISTS summary_items (',
        '  summary_id TEXT NOT NULL,',
        '  item_id TEXT NOT NULL,',
        '  PRIMARY KEY (summary_id, item_id)',
        ');',
        'CREATE INDEX IF NOT EXISTS idx_summaries_created_at ON summaries(created_at DESC);',
        'CREATE TABLE IF NOT EXISTS theme_runs (',
        '  id TEXT PRIMARY KEY,',
        '  workspace_id TEXT NOT NULL DEFAULT \'default\',',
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
        'CREATE TABLE IF NOT EXISTS theme_run_items (',
        '  theme_run_id TEXT NOT NULL,',
        '  item_id TEXT NOT NULL,',
        '  PRIMARY KEY (theme_run_id, item_id)',
        ');',
        'CREATE INDEX IF NOT EXISTS idx_theme_runs_created_at ON theme_runs(created_at DESC);'
      ].join('\n')
    );

    if (!columnExists(this.dbPath, 'items', 'workspace_id')) {
      runSqlite(this.dbPath, "ALTER TABLE items ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default';");
    }
    if (!columnExists(this.dbPath, 'items', 'archived_at')) {
      runSqlite(this.dbPath, 'ALTER TABLE items ADD COLUMN archived_at TEXT NULL;');
    }
    if (!columnExists(this.dbPath, 'summaries', 'workspace_id')) {
      runSqlite(this.dbPath, "ALTER TABLE summaries ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default';");
    }
    if (!columnExists(this.dbPath, 'theme_runs', 'workspace_id')) {
      runSqlite(this.dbPath, "ALTER TABLE theme_runs ADD COLUMN workspace_id TEXT NOT NULL DEFAULT 'default';");
    }

    const defaultWorkspaceSql = [
      'BEGIN;',
      "INSERT OR IGNORE INTO workspaces (id, slug, name, created_at, updated_at) VALUES ('default', 'default', 'Default', datetime('now'), datetime('now'));",
      "UPDATE items SET workspace_id = 'default' WHERE workspace_id IS NULL OR workspace_id = '';",
      "UPDATE summaries SET workspace_id = 'default' WHERE workspace_id IS NULL OR workspace_id = '';",
      "UPDATE theme_runs SET workspace_id = 'default' WHERE workspace_id IS NULL OR workspace_id = '';",
      'COMMIT;'
    ].join('\n');
    runSqlite(this.dbPath, defaultWorkspaceSql);

    // One-time compatibility migration from old link-table naming.
    const migrateStatements: string[] = [];
    if (tableExists(this.dbPath, 'summary_notes')) {
      migrateStatements.push(
        `INSERT OR IGNORE INTO summary_items (summary_id, item_id) SELECT summary_id, note_id FROM summary_notes;`
      );
    }
    if (tableExists(this.dbPath, 'theme_run_notes')) {
      migrateStatements.push(
        `INSERT OR IGNORE INTO theme_run_items (theme_run_id, item_id) SELECT theme_run_id, note_id FROM theme_run_notes;`
      );
    }
    if (migrateStatements.length > 0) {
      runSqlite(this.dbPath, ['BEGIN;', ...migrateStatements, 'COMMIT;'].join('\n'));
    }

    this.initialized = true;
  }

  async listWorkspaces(): Promise<WorkspaceRecord[]> {
    this.init();
    const sql = `SELECT id, slug, name, created_at, updated_at FROM workspaces ORDER BY created_at ASC;`;
    return readJsonRows(runSqlite(this.dbPath, sql, true), mapWorkspaceRow);
  }

  async getWorkspaceBySlug(slug: string): Promise<WorkspaceRecord | null> {
    this.init();
    const normalized = slug.trim().toLowerCase();
    if (!normalized) return null;
    const sql = `
      SELECT id, slug, name, created_at, updated_at
      FROM workspaces
      WHERE slug = ${sqlString(normalized)}
      LIMIT 1;
    `;
    const rows = readJsonRows(runSqlite(this.dbPath, sql, true), mapWorkspaceRow);
    return rows[0] ?? null;
  }

  async createWorkspace(name: string): Promise<WorkspaceRecord> {
    this.init();
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Workspace name is required.');
    const baseSlug = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workspace';

    const existing = await this.listWorkspaces();
    const slugs = new Set(existing.map((ws) => ws.slug));
    let slug = baseSlug;
    let suffix = 2;
    while (slugs.has(slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }

    const id = makeId();
    const timestamp = nowIso();
    const sql = `
      INSERT INTO workspaces (id, slug, name, created_at, updated_at)
      VALUES (${sqlString(id)}, ${sqlString(slug)}, ${sqlString(trimmed)}, ${sqlString(timestamp)}, ${sqlString(timestamp)});
    `;
    runSqlite(this.dbPath, sql);
    return { id, slug, name: trimmed, createdAt: timestamp, updatedAt: timestamp };
  }

  async addItem(input: {
    workspaceId: string;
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
      `INSERT INTO items (id, workspace_id, kind, title, content, source_type, source_uri, metadata_json, archived_at, created_at, updated_at)
       VALUES (${sqlString(id)}, ${sqlString(input.workspaceId)}, ${sqlString(input.kind)}, ${sqlNullable(input.title)}, ${sqlString(input.content)}, ${sqlString(input.sourceType)},
       ${sqlNullable(input.sourceUri)}, ${sqlNullable(input.metadataJson)}, NULL, ${sqlString(timestamp)}, ${sqlString(timestamp)});`,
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
      archivedAt: null,
      tags: input.tags,
      createdAt: timestamp,
      updatedAt: timestamp
    };
  }

  async listItems(workspaceId: string, visibility: 'active' | 'archived' | 'all' = 'active'): Promise<ItemRecord[]> {
    this.init();
    const visibilitySql =
      visibility === 'active'
        ? ' AND i.archived_at IS NULL'
        : visibility === 'archived'
          ? ' AND i.archived_at IS NOT NULL'
          : '';
    const sql = `
      SELECT
        i.id,
        i.kind,
        i.title,
        i.content,
        i.source_type,
        i.source_uri,
        i.metadata_json,
        i.archived_at,
        i.created_at,
        i.updated_at,
        COALESCE((SELECT group_concat(tag, ',') FROM item_tags it WHERE it.item_id = i.id ORDER BY tag), '') AS tags_csv
      FROM items i
      WHERE i.workspace_id = ${sqlString(workspaceId)}
      ${visibilitySql}
      ORDER BY i.created_at DESC;
    `;
    return readJsonRows(runSqlite(this.dbPath, sql, true), mapItemRow);
  }

  async findItems(workspaceId: string, query: string, visibility: 'active' | 'archived' | 'all' = 'active'): Promise<ItemRecord[]> {
    return filterByQueryTextAndTagsForItems(await this.listItems(workspaceId, visibility), query);
  }

  async getItemById(workspaceId: string, idOrPrefix: string): Promise<GetItemByIdResult> {
    const items = await this.listItems(workspaceId, 'all');
    const exact = items.find((item) => item.id === idOrPrefix);
    if (exact) return { status: 'found', item: exact };
    const prefixMatches = items.filter((item) => item.id.startsWith(idOrPrefix));
    if (prefixMatches.length === 0) return { status: 'not_found' };
    if (prefixMatches.length === 1) return { status: 'found', item: prefixMatches[0] };
    return { status: 'ambiguous', matches: prefixMatches.slice(0, 10) };
  }

  async updateItem(workspaceId: string, id: string, input: { title: string | null; content: string; metadataJson: string | null; tags: string[] }): Promise<ItemRecord> {
    this.init();
    const existing = await this.getItemById(workspaceId, id);
    if (existing.status !== 'found') {
      throw new Error(`Item not found: ${id}`);
    }
    const updatedAt = nowIso();
    const statements = [
      'BEGIN;',
      `UPDATE items SET title = ${sqlNullable(input.title)}, content = ${sqlString(input.content)}, metadata_json = ${sqlNullable(
        input.metadataJson
      )}, updated_at = ${sqlString(updatedAt)} WHERE id = ${sqlString(id)} AND workspace_id = ${sqlString(workspaceId)};`,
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

  async deleteItem(workspaceId: string, id: string): Promise<void> {
    this.init();
    const statements = [
      'BEGIN;',
      `DELETE FROM item_tags WHERE item_id = ${sqlString(id)};`,
      `DELETE FROM summary_items WHERE item_id = ${sqlString(id)};`,
      `DELETE FROM theme_run_items WHERE item_id = ${sqlString(id)};`,
      `DELETE FROM items WHERE id = ${sqlString(id)} AND workspace_id = ${sqlString(workspaceId)};`,
      'COMMIT;'
    ];
    runSqlite(this.dbPath, statements.join('\n'));
  }

  async moveItem(workspaceId: string, id: string, targetWorkspaceId: string): Promise<ItemRecord> {
    this.init();
    const existing = await this.getItemById(workspaceId, id);
    if (existing.status !== 'found') {
      throw new Error(`Item not found: ${id}`);
    }
    const updatedAt = nowIso();
    const sql = `
      UPDATE items
      SET workspace_id = ${sqlString(targetWorkspaceId)}, updated_at = ${sqlString(updatedAt)}
      WHERE id = ${sqlString(id)} AND workspace_id = ${sqlString(workspaceId)};
    `;
    runSqlite(this.dbPath, sql);
    return { ...existing.item, updatedAt };
  }

  async archiveItem(workspaceId: string, id: string): Promise<ItemRecord> {
    this.init();
    const existing = await this.getItemById(workspaceId, id);
    if (existing.status !== 'found') {
      throw new Error(`Item not found: ${id}`);
    }
    const timestamp = nowIso();
    const sql = `
      UPDATE items
      SET archived_at = ${sqlString(timestamp)}, updated_at = ${sqlString(timestamp)}
      WHERE id = ${sqlString(id)} AND workspace_id = ${sqlString(workspaceId)};
    `;
    runSqlite(this.dbPath, sql);
    return { ...existing.item, archivedAt: timestamp, updatedAt: timestamp };
  }

  async unarchiveItem(workspaceId: string, id: string): Promise<ItemRecord> {
    this.init();
    const existing = await this.getItemById(workspaceId, id);
    if (existing.status !== 'found') {
      throw new Error(`Item not found: ${id}`);
    }
    const timestamp = nowIso();
    const sql = `
      UPDATE items
      SET archived_at = NULL, updated_at = ${sqlString(timestamp)}
      WHERE id = ${sqlString(id)} AND workspace_id = ${sqlString(workspaceId)};
    `;
    runSqlite(this.dbPath, sql);
    return { ...existing.item, archivedAt: null, updatedAt: timestamp };
  }

  async listTags(workspaceId: string): Promise<Array<{ tag: string; count: number }>> {
    this.init();
    const sql = `
      SELECT it.tag AS tag, COUNT(*) AS count
      FROM item_tags it
      JOIN items i ON i.id = it.item_id
      WHERE i.kind = 'note'
        AND i.workspace_id = ${sqlString(workspaceId)}
        AND i.archived_at IS NULL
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
    workspaceId: string;
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: QueryKind | null;
    preset: string | null;
    noteIds: string[];
    summaryText: string;
  }): Promise<SummaryRecord> {
    this.init();
    const id = makeId();
    const createdAt = nowIso();
    const statements = [
      'BEGIN;',
      `INSERT INTO summaries (id, workspace_id, created_at, provider, model, query_text, since_window, kind_filter, preset, note_count, summary_text)
       VALUES (${sqlString(id)}, ${sqlString(input.workspaceId)}, ${sqlString(createdAt)}, ${sqlString(input.provider)}, ${sqlString(input.model)}, ${sqlNullable(
        input.queryText
      )}, ${sqlNullable(input.sinceWindow)}, ${sqlNullable(input.kindFilter)}, ${sqlNullable(input.preset)}, ${input.noteIds.length}, ${sqlString(
        input.summaryText
      )});`,
      ...input.noteIds.map((noteId) => `INSERT INTO summary_items (summary_id, item_id) VALUES (${sqlString(id)}, ${sqlString(noteId)});`),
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

  async listSummaries(workspaceId: string, limit = 20): Promise<SummaryRecord[]> {
    this.init();
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : 20;
    const sql = `SELECT * FROM summaries WHERE workspace_id = ${sqlString(workspaceId)} ORDER BY created_at DESC LIMIT ${safeLimit};`;
    return readJsonRows(runSqlite(this.dbPath, sql, true), mapSummaryRow);
  }

  async getSummaryById(workspaceId: string, idOrPrefix: string): Promise<GetSummaryByIdResult> {
    this.init();
    const summaries = await this.listSummaries(workspaceId, 500);
    const exact = summaries.find((summary) => summary.id === idOrPrefix);
    const chosen = exact ?? null;

    if (!chosen) {
      const prefixMatches = summaries.filter((summary) => summary.id.startsWith(idOrPrefix));
      if (prefixMatches.length === 0) return { status: 'not_found' };
      if (prefixMatches.length > 1) return { status: 'ambiguous', matches: prefixMatches.slice(0, 10) };
      const summary = prefixMatches[0];
      const notes = this.getNotesForSummary(workspaceId, summary.id);
      return { status: 'found', summary, notes: await notes };
    }

    return { status: 'found', summary: chosen, notes: await this.getNotesForSummary(workspaceId, chosen.id) };
  }

  private async getNotesForSummary(workspaceId: string, summaryId: string): Promise<NoteRecord[]> {
    const linkSql = `SELECT item_id FROM summary_items WHERE summary_id = ${sqlString(summaryId)};`;
    const linked = readJsonRows(runSqlite(this.dbPath, linkSql, true), (row: { item_id: string }) => row.item_id);
    if (linked.length === 0) return [];

    const itemNotes = (await this.listItems(workspaceId, 'all'))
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
    for (const note of itemNotes) {
      byId.set(note.id, note);
    }

    return linked.map((id) => byId.get(id)).filter((value): value is NoteRecord => Boolean(value));
  }

  async saveThemesRun(input: {
    workspaceId: string;
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: QueryKind | null;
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
      `INSERT INTO theme_runs (id, workspace_id, created_at, provider, model, query_text, since_window, kind_filter, note_count, themes_json, raw_output)
       VALUES (${sqlString(id)}, ${sqlString(input.workspaceId)}, ${sqlString(createdAt)}, ${sqlString(input.provider)}, ${sqlString(input.model)}, ${sqlNullable(
        input.queryText
      )}, ${sqlNullable(input.sinceWindow)}, ${sqlNullable(input.kindFilter)}, ${input.noteIds.length}, ${sqlString(themesSerialized)}, ${sqlString(
        input.rawOutput
      )});`,
      ...input.noteIds.map((noteId) => `INSERT INTO theme_run_items (theme_run_id, item_id) VALUES (${sqlString(id)}, ${sqlString(noteId)});`),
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
