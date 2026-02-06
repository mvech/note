import { buildApp } from './app.js';

const port = Number(process.env.API_PORT ?? 4000);
const host = '0.0.0.0';

const app = buildApp();

app.listen({ host, port }).then(() => {
  app.log.info({ host, port }, 'API listening');
});
