import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { runLlmAssistParse } from '../assist.js';
import { isLlmConfigured, type ServerConfig } from '../config.js';
import { ApiError } from '../services/errors.js';

const AssistBodySchema = z.object({
  text: z.string().trim().min(1).max(1000),
});

export function registerAssistRoutes(app: FastifyInstance, cfg: ServerConfig): void {
  app.post('/api/assist/parse', async (req, reply) => {
    if (!isLlmConfigured(cfg)) {
      return reply.code(503).send({
        error: { code: 'key_not_set', message: 'AI assist: key not set' },
      });
    }
    const parsed = AssistBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Text is required', parsed.error.flatten());
    }
    const res = await runLlmAssistParse(parsed.data.text, cfg);
    if (!res.ok) {
      return reply.code(503).send({
        error: { code: res.code, message: 'AI assist uplabdh nahi' },
      });
    }
    return { suggestion: res.suggestion };
  });
}
