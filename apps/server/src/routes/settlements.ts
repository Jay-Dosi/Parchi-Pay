import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getIstDate } from '../config.js';
import type { DbAdapter } from '../db.js';
import { updatePayoutChunk } from '../services/chunks.js';
import { confirmSettlement } from '../services/confirm.js';
import { ApiError } from '../services/errors.js';
import { getSettlementById } from '../services/store.js';
import { voidSettlement } from '../services/void.js';

const OverrideSchema = z.object({
  enabled: z.boolean().optional(),
  basis: z.enum(['per_quintal', 'percent_of_gross', 'per_bag', 'flat']).optional(),
  rate: z.number().int().nonnegative().optional(),
  removed: z.boolean().optional(),
  source: z.enum(['voice', 'rate_card', 'manual', 'ai']).optional(),
});

const PayoutRecipientSchema = z.object({
  name: z.string().trim().min(1).max(100),
  amountPaise: z.number().int().positive(),
  channel: z.enum(['upi', 'bank', 'cash']),
  destination: z.string().trim().max(200).default(''),
});

const CreateSettlementSchema = z.object({
  farmerId: z.string().min(1),
  commodity: z.string().min(1),
  grams: z.number().int().positive(),
  bhavPaisePerQuintal: z.number().int().positive(),
  bags: z.number().int().nonnegative().optional(),
  cashAdvancesPaise: z.array(z.number().int().nonnegative()).default([]),
  overrides: z.record(OverrideSchema).default({}),
  cashAtSettlementPaise: z.number().int().nonnegative().optional().default(0),
  rawUtterance: z.string().default(''),
  payoutRecipients: z.array(PayoutRecipientSchema).max(20).optional(),
  supersedes: z.string().optional(),
  expectedPayablePaise: z.number().int().nonnegative(),
});

const VoidSchema = z.object({
  reason: z.string().trim().min(1),
});

const ChunkPatchSchema = z.object({
  status: z.enum(['pending', 'paid']).optional(),
  utr: z.string().trim().max(40).optional(),
  channel: z.enum(['upi', 'bank', 'cash']).optional(),
});

export function registerSettlementRoutes(app: FastifyInstance, db: DbAdapter): void {
  app.post('/api/settlements', async (req, reply) => {
    const parsed = CreateSettlementSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid settlement payload', parsed.error.flatten());
    }
    const created = await confirmSettlement(db, parsed.data);
    return reply.code(201).send(created);
  });

  app.get('/api/settlements', async (req) => {
    const q = req.query as { date?: string };
    const date = q.date || getIstDate();
    const rows = await db.all<{ id: string }>(
      'SELECT id FROM settlements WHERE mandi_date = ? ORDER BY created_at DESC LIMIT 100',
      [date],
    );
    const settlements = [];
    for (const r of rows) {
      settlements.push((await getSettlementById(db, r.id))!);
    }
    return { date, settlements };
  });

  app.get('/api/settlements/:id', async (req) => {
    const { id } = req.params as { id: string };
    const s = await getSettlementById(db, id);
    if (!s) {
      throw new ApiError(404, 'settlement_not_found', `Settlement ${id} not found`);
    }
    return s;
  });

  app.post('/api/settlements/:id/void', async (req) => {
    const { id } = req.params as { id: string };
    const parsed = VoidSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Void reason is required', parsed.error.flatten());
    }
    return voidSettlement(db, id, parsed.data.reason);
  });

  app.patch('/api/settlements/:id/chunks/:chunkId', async (req) => {
    const { id, chunkId } = req.params as { id: string; chunkId: string };
    const parsed = ChunkPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid chunk patch', parsed.error.flatten());
    }
    return updatePayoutChunk(db, id, chunkId, parsed.data);
  });
}
