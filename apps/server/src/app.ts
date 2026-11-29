import compress from '@fastify/compress';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig, type ServerConfig } from './config.js';
import { openDatabase, type DbAdapter } from './db.js';
import { runMigrations } from './migrations.js';
import { registerAssistRoutes } from './routes/assist.js';
import { registerBackupRoutes } from './routes/backup.js';
import { registerBootstrapRoutes } from './routes/bootstrap.js';
import { registerDemoRoutes } from './routes/demo.js';
import { registerFarmerRoutes } from './routes/farmers.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerRateCardRoutes } from './routes/ratecard.js';
import { registerReportRoutes } from './routes/reports.js';
import { registerSettlementRoutes } from './routes/settlements.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerVerifyRoutes } from './routes/verify.js';
import { seedDatabaseIfEmpty } from './seed.js';
import { ApiError } from './services/errors.js';

export interface BuildAppOptions {
  config?: Partial<ServerConfig>;
  dbPath?: string;
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<{
  app: FastifyInstance;
  db: DbAdapter;
  config: ServerConfig;
}> {
  const config: ServerConfig = { ...loadConfig(), ...options.config };
  const db = await openDatabase(
    options.dbPath ?? config.dataDir,
    config.tursoDatabaseUrl
      ? { url: config.tursoDatabaseUrl, authToken: config.tursoAuthToken }
      : undefined,
  );
  await runMigrations(db);
  await seedDatabaseIfEmpty(db);

  const app = Fastify({
    logger: options.logger ?? {
      level: config.logLevel,
      redact: ['req.headers.x-api-key', 'req.headers.authorization'],
    },
  });

  if (!config.isServerless) {
    await app.register(compress, { global: true });
  }

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ApiError) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          ...(err.fields ? { fields: err.fields } : {}),
        },
      });
    }
    app.log.error(err);
    return reply.code(500).send({
      error: {
        code: 'internal_error',
        message: 'Internal server error',
      },
    });
  });

  registerHealthRoutes(app, config);
  registerBootstrapRoutes(app, db, config);
  registerFarmerRoutes(app, db);
  registerSettlementRoutes(app, db);
  registerVerifyRoutes(app, db);
  registerReportRoutes(app, db);
  registerRateCardRoutes(app, db);
  registerSettingsRoutes(app, db);
  registerBackupRoutes(app, db);
  registerAssistRoutes(app, config);
  registerDemoRoutes(app, db, config);

  const candidateDirs = config.isServerless
    ? []
    : [
        config.webDistDir,
        resolve(process.cwd(), 'web/dist'),
        resolve(process.cwd(), 'apps/web/dist'),
        resolve(import.meta.dirname, '../../web/dist'),
        resolve(import.meta.dirname, '../../apps/web/dist'),
      ].filter((d): d is string => Boolean(d));

  const webDist = candidateDirs.find((d) => existsSync(join(d, 'index.html')));

  if (webDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      wildcard: false,
      cacheControl: false,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${join('assets', '')}`) || /[.-][A-Za-z0-9_-]{8,}\./.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    });

    const indexHtml = readFileSync(join(webDist, 'index.html'), 'utf8');
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api')) {
        return reply.code(404).send({
          error: { code: 'not_found', message: `Route ${req.url} not found` },
        });
      }
      return reply
        .header('Content-Type', 'text/html; charset=utf-8')
        .header('Cache-Control', 'no-cache')
        .send(indexHtml);
    });
  } else {
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api')) {
        return reply.code(404).send({
          error: { code: 'not_found', message: `Route ${req.url} not found` },
        });
      }
      return reply.code(404).send({
        error: {
          code: config.isServerless ? 'not_found' : 'no_web_dist',
          message: config.isServerless ? `Route ${req.url} not found` : 'Web build not found',
        },
      });
    });
  }

  return { app, db, config };
}
