import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbAdapter } from '../db.js';
import { ApiError } from '../services/errors.js';
import { getSettings } from '../services/store.js';

const SettingsPatchSchema = z.object({
  firmNameHi: z.string().min(1).optional(),
  firmNameEn: z.string().min(1).optional(),
  proprietor: z.string().min(1).optional(),
  mandiNameHi: z.string().min(1).optional(),
  mandiNameEn: z.string().min(1).optional(),
  licenceNo: z.string().min(1).optional(),
  uiLang: z.enum(['hi', 'en']).optional(),
  slipSize: z.enum(['a5', 'thermal58']).optional(),
  upiCapPaise: z.number().int().positive().optional(),
  dailyUpiCapPaise: z.number().int().positive().optional(),
  speechLang: z.enum(['hi-IN', 'en-IN']).optional(),
  confirmStep: z.enum(['off', 'risky', 'always']).optional(),
  profile: z.enum(['demo', 'mp']).optional(),
  upiSplit: z.enum(['greedy', 'equal']).optional(),
});

export function registerSettingsRoutes(app: FastifyInstance, db: DbAdapter): void {
  app.get('/api/settings', async () => getSettings(db));

  app.put('/api/settings', async (req) => {
    const parsed = SettingsPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid settings payload', parsed.error.flatten());
    }
    const current = await getSettings(db);
    const next = { ...current, ...parsed.data };
    await db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('app', ?)", [
      JSON.stringify(next),
    ]);
    return next;
  });
}
