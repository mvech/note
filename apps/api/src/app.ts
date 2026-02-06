import Fastify from 'fastify';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { HealthResponse } from '@docwiz/shared-types';

const entryRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  filename: z.string(),
  updatedAt: z.string()
});

const listEntriesResponseSchema = z.array(entryRecordSchema);

const createEntryBodySchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1)
});

const createEntryResponseSchema = z.object({
  id: z.string(),
  filename: z.string(),
  path: z.string()
});

function toSlug(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'entry';
}

function toMarkdown(title: string, content: string) {
  return `# ${title}\n\n${content.trim()}\n`;
}

async function ensureKnowledgeBaseDir(rootStoragePath: string) {
  const kbDir = path.join(rootStoragePath, 'knowledge-base');
  await fs.mkdir(kbDir, { recursive: true });
  return kbDir;
}

type BuildAppOptions = {
  storagePath?: string;
};

export function buildApp(options: BuildAppOptions = {}) {
  const rootStoragePath = options.storagePath ?? process.env.LOCAL_STORAGE_PATH ?? '/workspace/data';
  const allowedOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:13000';
  const app = Fastify({ logger: true });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Access-Control-Allow-Origin', allowedOrigin);
    reply.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    reply.header('Vary', 'Origin');

    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  app.get('/health', async (): Promise<HealthResponse> => {
    return {
      status: 'ok',
      service: 'docwiz-api',
      timestamp: new Date().toISOString()
    };
  });

  app.get('/entries', async () => {
    const kbDir = await ensureKnowledgeBaseDir(rootStoragePath);
    const files = await fs.readdir(kbDir, { withFileTypes: true });
    const markdownFiles = files.filter((file) => file.isFile() && file.name.endsWith('.md'));

    const entries = await Promise.all(
      markdownFiles.map(async (file) => {
        const fullPath = path.join(kbDir, file.name);
        const content = await fs.readFile(fullPath, 'utf8');
        const stats = await fs.stat(fullPath);
        const firstLine = content.split('\n')[0]?.replace(/^#\s+/, '').trim() || file.name;
        return {
          id: file.name,
          title: firstLine,
          filename: file.name,
          updatedAt: stats.mtime.toISOString()
        };
      })
    );

    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return listEntriesResponseSchema.parse(entries);
  });

  app.post('/entries', async (request, reply) => {
    const parsedBody = createEntryBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.status(400).send({ error: 'Invalid entry payload' });
    }

    const kbDir = await ensureKnowledgeBaseDir(rootStoragePath);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `${timestamp}-${toSlug(parsedBody.data.title)}.md`;
    const fullPath = path.join(kbDir, filename);
    const markdown = toMarkdown(parsedBody.data.title, parsedBody.data.content);
    await fs.writeFile(fullPath, markdown, 'utf8');

    return createEntryResponseSchema.parse({
      id: filename,
      filename,
      path: fullPath
    });
  });

  return app;
}
