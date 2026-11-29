import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import { applyProfileToRateCard, type RateCard } from '@parchi/core';
import { getIstDate } from '../config.js';
import { ApiError } from '../services/errors.js';
import { getActiveRateCard, getSettings } from '../services/store.js';

const DeductionHeadSchema = z.object({
  key: z.string().min(1),
  labelHi: z.string().min(1),
  labelEn: z.string().min(1),
  enabled: z.boolean(),
  basis: z.enum([
    'per_quintal',
    'percent_of_gross',
    'per_bag',
    'flat',
    'per_bag_weight',
    'percent_of_weight',
    'flat_weight',
  ]),
  rate: z.number().int().nonnegative(),
  bearer: z.enum(['farmer', 'buyer']),
  bearerLocked: z.boolean().optional(),
  order: z.number().int(),
});

const RateCardSchema = z.object({
  mandiName: z.string().min(1),
  effectiveFrom: z.string().min(1),
  rounding: z.enum(['none', 'nearest_rupee']),
  heads: z.array(DeductionHeadSchema).min(1),
  commodityOverrides: z
    .record(
      z.record(
        z.object({
          enabled: z.boolean().optional(),
          basis: z
            .enum([
              'per_quintal',
              'percent_of_gross',
              'per_bag',
              'flat',
              'per_bag_weight',
              'percent_of_weight',
              'flat_weight',
            ])
            .optional(),
          rate: z.number().int().nonnegative().optional(),
          bearer: z.enum(['farmer', 'buyer']).optional(),
        }),
      ),
    )
    .optional(),
});

export function registerRateCardRoutes(app: FastifyInstance, db: Database.Database): void {
  app.get('/api/ratecard', async () => {
    const today = getIstDate();
    const settings = getSettings(db);
    return applyProfileToRateCard(getActiveRateCard(db, today), settings.profile);
  });

  app.get('/api/ratecard/versions', async () => {
    const rows = db
      .prepare('SELECT id, effective_from, json, created_at FROM rate_cards ORDER BY effective_from DESC, created_at DESC')
      .all() as Array<{ id: string; effective_from: string; json: string; created_at: string }>;
    return {
      versions: rows.map((r) => ({
        id: r.id,
        effectiveFrom: r.effective_from,
        createdAt: r.created_at,
        rateCard: JSON.parse(r.json) as RateCard,
      })),
    };
  });

  app.put('/api/ratecard', async (req) => {
    const parsed = RateCardSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid rate card payload', parsed.error.flatten());
    }
    const id = `rc_${ulid()}`;
    const createdAt = new Date().toISOString();
    const settings = getSettings(db);
    const card: RateCard = applyProfileToRateCard(
      {
        id,
        ...parsed.data,
      },
      settings.profile,
    );

    db.prepare('INSERT INTO rate_cards (id, effective_from, json, created_at) VALUES (?, ?, ?, ?)').run(
      id,
      card.effectiveFrom,
      JSON.stringify(card),
      createdAt,
    );

    return card;
  });
}
