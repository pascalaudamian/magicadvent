import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/app.ts';

function resolveCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const eq = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
}

const PORT = Number(resolveCliArg('--port') || process.env.PORT || 3000);
const HOST = resolveCliArg('--host') || '0.0.0.0';

async function startServer(): Promise<void> {
  const rootApp = express();
  const httpServer = http.createServer(rootApp);

  let ready = false;
  let initError: Error | null = null;

  let resolveInit!: () => void;
  const initPromise = new Promise<void>((resolve) => {
    resolveInit = resolve;
  });

  // Gate incoming requests until Express API + Vite/static middleware are mounted
  rootApp.use(async (req, res, next) => {
    if (!ready) {
      if (req.path === '/api/health') {
        res.json({ ok: true, starting: true });
        return;
      }
      await initPromise;
      if (initError) {
        res.status(500).send('Server failed to initialize.');
        return;
      }
    }
    next();
  });

  // Bind HTTP port immediately so dev server readiness checks succeed fast
  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(PORT, HOST, () => {
      httpServer.removeListener('error', reject);
      console.log(`24 Little Moments server running on http://${HOST}:${PORT}`);
      resolve();
    });
  });

  try {
    const apiApp = await createApiApp();
    rootApp.use(apiApp);

    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd) {
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: false,
          ws: false,
          watch: process.env.DISABLE_HMR === 'true' ? null : {},
        },
        appType: 'spa',
      });
      rootApp.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      rootApp.use(express.static(distDir));
      rootApp.get('*', (_req, res) => {
        const indexFile = path.join(distDir, 'index.html');
        if (!fs.existsSync(indexFile)) {
          res.status(500).send('Application bundle missing. Run npm run build first.');
          return;
        }
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.sendFile(indexFile);
      });
    }

    const shutdown = () => {
      httpServer.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1500).unref();
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);

    ready = true;
    resolveInit();
  } catch (err) {
    initError = err as Error;
    resolveInit();
    console.error('Failed to initialize server middleware:', err);
    process.exit(1);
  }
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
