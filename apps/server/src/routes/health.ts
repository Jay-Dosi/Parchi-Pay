import type { FastifyInstance } from 'fastify';
import { isLlmConfigured, type ServerConfig } from '../config.js';

export function registerHealthRoutes(app: FastifyInstance, cfg: ServerConfig): void {
  app.get('/api/health', async () => ({
    ok: true,
    version: '1.0.0',
    llm: { configured: isLlmConfigured(cfg) },
    time: new Date().toISOString(),
  }));
}
