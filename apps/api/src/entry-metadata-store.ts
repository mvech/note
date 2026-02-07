import { Pool } from 'pg';

export type EntryMetadata = {
  id: string;
  title: string;
  filename: string;
  relativePath: string;
  folder: string;
  updatedAt: string;
};

export class EntryMetadataStore {
  private readonly pool: Pool;
  private initialized = false;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async init() {
    if (this.initialized) {
      return;
    }

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS entry_metadata (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        filename TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        folder TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
    `);

    this.initialized = true;
  }

  async upsert(entry: EntryMetadata) {
    await this.init();
    await this.pool.query(
      `
        INSERT INTO entry_metadata (id, title, filename, relative_path, folder, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
        ON CONFLICT (id)
        DO UPDATE SET
          title = EXCLUDED.title,
          filename = EXCLUDED.filename,
          relative_path = EXCLUDED.relative_path,
          folder = EXCLUDED.folder,
          updated_at = EXCLUDED.updated_at;
      `,
      [entry.id, entry.title, entry.filename, entry.relativePath, entry.folder, entry.updatedAt]
    );
  }

  async list(): Promise<EntryMetadata[]> {
    await this.init();
    const result = await this.pool.query<{
      id: string;
      title: string;
      filename: string;
      relative_path: string;
      folder: string;
      updated_at: string;
    }>(
      `
        SELECT id, title, filename, relative_path, folder, updated_at
        FROM entry_metadata
        ORDER BY updated_at DESC;
      `
    );

    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      filename: row.filename,
      relativePath: row.relative_path,
      folder: row.folder,
      updatedAt: new Date(row.updated_at).toISOString()
    }));
  }

  async close() {
    await this.pool.end();
  }
}
