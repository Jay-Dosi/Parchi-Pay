import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildApp } from './app.js';

let appPromise: ReturnType<typeof buildApp> | null = null;

async function getReadyApp() {
  if (!appPromise) {
    appPromise = buildApp({ config: { isVercel: true, isServerless: true } }).catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  const { app } = await appPromise;
  await app.ready();
  return app;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getReadyApp();
  app.server.emit('request', req, res);
}
