import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '../../../../infra/migrations');

async function migrate() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/docwiz'
  });

  await client.connect();
  const files = (await fs.readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    const fullPath = path.join(migrationsDir, file);
    const sql = await fs.readFile(fullPath, 'utf8');
    await client.query(sql);
    // Keep migration logging concise and deterministic.
    console.log(`applied migration: ${file}`);
  }

  await client.end();
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
