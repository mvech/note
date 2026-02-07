import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { HealthResponse } from '@docwiz/shared-types';
import { EntryMetadataStore, type EntryMetadata } from './entry-metadata-store.js';

const entryRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  filename: z.string(),
  relativePath: z.string(),
  folder: z.string(),
  updatedAt: z.string()
});

const listEntriesResponseSchema = z.array(entryRecordSchema);

const createEntryBodySchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1)
});

const updateEntryBodySchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1)
});

const createEntryResponseSchema = z.object({
  id: z.string(),
  filename: z.string(),
  path: z.string()
});

const uploadEntriesResponseSchema = z.array(entryRecordSchema);

const entryDetailResponseSchema = z.object({
  id: z.string(),
  title: z.string(),
  filename: z.string(),
  relativePath: z.string(),
  folder: z.string(),
  updatedAt: z.string(),
  content: z.string()
});

function toEntryTitle(markdown: string, fallback: string) {
  return markdown.split('\n')[0]?.replace(/^#\s+/, '').trim() || fallback;
}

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

function sanitizeMarkdownFilename(filename: string) {
  const base = path.basename(filename).replace(/\s+/g, '-').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!base.toLowerCase().endsWith('.md')) {
    return null;
  }
  return base;
}

async function resolveUniqueFilePath(kbDir: string, desiredFilename: string) {
  const extension = path.extname(desiredFilename);
  const nameWithoutExtension = path.basename(desiredFilename, extension);
  let candidate = desiredFilename;
  let index = 1;
  let searching = true;
  while (searching) {
    const fullPath = path.join(kbDir, candidate);
    try {
      await fs.stat(fullPath);
      candidate = `${nameWithoutExtension}-${index}${extension}`;
      index += 1;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        searching = false;
        return fullPath;
      }
      throw error;
    }
  }

  throw new Error('Could not resolve a unique markdown filename');
}

function toRelativePath(filePath: string, kbDir: string) {
  return path.relative(kbDir, filePath).split(path.sep).join('/');
}

function toFolder(relativePath: string) {
  const dir = path.posix.dirname(relativePath);
  return dir === '.' ? 'root' : dir;
}

async function ensureKnowledgeBaseDir(rootStoragePath: string) {
  const kbDir = path.join(rootStoragePath, 'knowledge-base');
  await fs.mkdir(kbDir, { recursive: true });
  return kbDir;
}

type BuildAppOptions = {
  storagePath?: string;
  metadataDatabaseUrl?: string | null;
};

export function buildApp(options: BuildAppOptions = {}) {
  const rootStoragePath = options.storagePath ?? process.env.LOCAL_STORAGE_PATH ?? '/workspace/data';
  const metadataDatabaseUrl =
    options.metadataDatabaseUrl === undefined ? process.env.DATABASE_URL : options.metadataDatabaseUrl;
  const allowedOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:13000';
  const app = Fastify({ logger: true });
  const metadataStore = metadataDatabaseUrl ? new EntryMetadataStore(metadataDatabaseUrl) : null;
  app.register(multipart, {
    limits: {
      fileSize: 2 * 1024 * 1024,
      files: 20
    }
  });

  async function syncMetadata(entry: EntryMetadata) {
    if (!metadataStore) {
      return;
    }

    try {
      await metadataStore.upsert(entry);
    } catch (error) {
      app.log.error({ error }, 'Could not persist entry metadata');
    }
  }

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
        const firstLine = toEntryTitle(content, file.name);
        const relativePath = toRelativePath(fullPath, kbDir);
        return {
          id: file.name,
          title: firstLine,
          filename: file.name,
          relativePath,
          folder: toFolder(relativePath),
          updatedAt: stats.mtime.toISOString()
        };
      })
    );

    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    await Promise.all(entries.map((entry) => syncMetadata(entry)));
    return listEntriesResponseSchema.parse(entries);
  });

  app.get('/entries/metadata', async (request, reply) => {
    if (!metadataStore) {
      return reply.status(503).send({ error: 'Metadata store unavailable' });
    }

    const metadata = await metadataStore.list();
    return listEntriesResponseSchema.parse(metadata);
  });

  app.get('/entries/:id', async (request, reply) => {
    const paramsSchema = z.object({
      id: z.string().min(1)
    });
    const parsedParams = paramsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return reply.status(400).send({ error: 'Invalid entry id' });
    }

    const entryId = path.basename(parsedParams.data.id);
    if (!entryId.endsWith('.md')) {
      return reply.status(400).send({ error: 'Only markdown entries are supported' });
    }

    const kbDir = await ensureKnowledgeBaseDir(rootStoragePath);
    const fullPath = path.join(kbDir, entryId);

    try {
      const content = await fs.readFile(fullPath, 'utf8');
      const stats = await fs.stat(fullPath);
      const relativePath = toRelativePath(fullPath, kbDir);
      const detail = entryDetailResponseSchema.parse({
        id: entryId,
        title: toEntryTitle(content, entryId),
        filename: entryId,
        relativePath,
        folder: toFolder(relativePath),
        updatedAt: stats.mtime.toISOString(),
        content
      });
      await syncMetadata({
        id: detail.id,
        title: detail.title,
        filename: detail.filename,
        relativePath: detail.relativePath,
        folder: detail.folder,
        updatedAt: detail.updatedAt
      });
      return detail;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.status(404).send({ error: 'Entry not found' });
      }
      throw error;
    }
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
    const stats = await fs.stat(fullPath);
    const relativePath = toRelativePath(fullPath, kbDir);
    await syncMetadata({
      id: filename,
      title: parsedBody.data.title,
      filename,
      relativePath,
      folder: toFolder(relativePath),
      updatedAt: stats.mtime.toISOString()
    });

    return createEntryResponseSchema.parse({
      id: filename,
      filename,
      path: fullPath
    });
  });

  app.post('/entries/upload', async (request, reply) => {
    const kbDir = await ensureKnowledgeBaseDir(rootStoragePath);
    const uploadedEntries: EntryMetadata[] = [];
    const requestWithMultipart = request as {
      parts: () => AsyncIterableIterator<{
        type: string;
        filename: string;
        toBuffer: () => Promise<Buffer>;
      }>;
    };

    for await (const part of requestWithMultipart.parts()) {
      if (part.type !== 'file') {
        continue;
      }

      const safeFilename = sanitizeMarkdownFilename(part.filename);
      if (!safeFilename) {
        return reply.status(400).send({ error: `Only .md files are allowed (received: ${part.filename})` });
      }

      const buffer = await part.toBuffer();
      const markdown = buffer.toString('utf8');
      const resolvedPath = await resolveUniqueFilePath(kbDir, safeFilename);
      await fs.writeFile(resolvedPath, markdown, 'utf8');
      const stats = await fs.stat(resolvedPath);
      const filename = path.basename(resolvedPath);
      const relativePath = toRelativePath(resolvedPath, kbDir);
      const entry = {
        id: filename,
        title: toEntryTitle(markdown, filename),
        filename,
        relativePath,
        folder: toFolder(relativePath),
        updatedAt: stats.mtime.toISOString()
      };
      await syncMetadata(entry);
      uploadedEntries.push(entry);
    }

    if (uploadedEntries.length === 0) {
      return reply.status(400).send({ error: 'No markdown files were uploaded' });
    }

    uploadedEntries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return uploadEntriesResponseSchema.parse(uploadedEntries);
  });

  app.put('/entries/:id', async (request, reply) => {
    const paramsSchema = z.object({
      id: z.string().min(1)
    });
    const parsedParams = paramsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return reply.status(400).send({ error: 'Invalid entry id' });
    }

    const parsedBody = updateEntryBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.status(400).send({ error: 'Invalid entry payload' });
    }

    const entryId = path.basename(parsedParams.data.id);
    if (!entryId.endsWith('.md')) {
      return reply.status(400).send({ error: 'Only markdown entries are supported' });
    }

    const kbDir = await ensureKnowledgeBaseDir(rootStoragePath);
    const fullPath = path.join(kbDir, entryId);

    try {
      await fs.stat(fullPath);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.status(404).send({ error: 'Entry not found' });
      }
      throw error;
    }

    const markdown = toMarkdown(parsedBody.data.title, parsedBody.data.content);
    await fs.writeFile(fullPath, markdown, 'utf8');
    const stats = await fs.stat(fullPath);
    const relativePath = toRelativePath(fullPath, kbDir);

    const detail = entryDetailResponseSchema.parse({
      id: entryId,
      title: parsedBody.data.title,
      filename: entryId,
      relativePath,
      folder: toFolder(relativePath),
      updatedAt: stats.mtime.toISOString(),
      content: markdown
    });
    await syncMetadata({
      id: detail.id,
      title: detail.title,
      filename: detail.filename,
      relativePath: detail.relativePath,
      folder: detail.folder,
      updatedAt: detail.updatedAt
    });
    return detail;
  });

  app.addHook('onClose', async () => {
    if (metadataStore) {
      await metadataStore.close();
    }
  });

  return app;
}
