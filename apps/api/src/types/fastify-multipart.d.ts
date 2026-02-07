declare module '@fastify/multipart' {
  import type { FastifyPluginAsync } from 'fastify';

  const multipartPlugin: FastifyPluginAsync<{
    limits?: {
      fileSize?: number;
      files?: number;
    };
  }>;

  export default multipartPlugin;
}
