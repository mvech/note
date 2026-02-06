import { Client } from 'pg';

async function seed() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/docwiz'
  });

  await client.connect();
  await client.query(`
    INSERT INTO documents (id, title, source_provider, updated_at)
    VALUES ('doc-1', 'Welcome to docWiz', 'google-drive', NOW())
    ON CONFLICT (id) DO NOTHING;
  `);
  await client.end();
  console.log('seed complete');
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
