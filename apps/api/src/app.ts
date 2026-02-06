import Fastify from 'fastify';
import { z } from 'zod';
import type { DocumentRecord, HealthResponse } from '@docwiz/shared-types';

const listDocumentsResponseSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    sourceProvider: z.enum(['google-drive', 'onedrive']),
    updatedAt: z.string()
  })
);

export function buildApp() {
  const app = Fastify({ logger: true });

  app.get('/health', async (): Promise<HealthResponse> => {
    return {
      status: 'ok',
      service: 'docwiz-api',
      timestamp: new Date().toISOString()
    };
  });

  app.get('/documents', async (): Promise<DocumentRecord[]> => {
    const docs: DocumentRecord[] = [
      {
        id: 'doc-1',
        title: 'Welcome to docWiz',
        sourceProvider: 'google-drive',
        updatedAt: new Date().toISOString()
      }
    ];

    return listDocumentsResponseSchema.parse(docs);
  });

  return app;
}
