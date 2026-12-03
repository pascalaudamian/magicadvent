import type { IncomingMessage, ServerResponse } from 'http';
import type { Express } from 'express';
import { createApiApp } from '../server/app.ts';

let cachedAppPromise: Promise<Express> | null = null;

function getApp(): Promise<Express> {
  if (!cachedAppPromise) {
    cachedAppPromise = createApiApp().catch((err) => {
      cachedAppPromise = null;
      throw err;
    });
  }
  return cachedAppPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getApp();
  app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
}
