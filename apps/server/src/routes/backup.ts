import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbAdapter } from '../db.js';
import { ApiError } from '../services/errors.js';

const BackupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  settings: z.array(z.object({ key: z.string(), value: z.string() })),
  farmers: z.array(z.record(z.unknown())),
  rate_cards: z.array(z.record(z.unknown())),
  slip_counters: z.array(z.object({ mandi_date: z.string(), last: z.number().int() })),
  settlements: z.array(z.record(z.unknown())),
  payout_chunks: z.array(z.record(z.unknown())),
  ledger_entries: z.array(z.record(z.unknown())),
  utterances: z.array(z.record(z.unknown())),
});

export function registerBackupRoutes(app: FastifyInstance, db: DbAdapter): void {
  app.get('/api/backup', async () => ({
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: await db.all('SELECT * FROM settings'),
    farmers: await db.all('SELECT * FROM farmers'),
    rate_cards: await db.all('SELECT * FROM rate_cards'),
    slip_counters: await db.all('SELECT * FROM slip_counters'),
    settlements: await db.all('SELECT * FROM settlements'),
    payout_chunks: await db.all('SELECT * FROM payout_chunks'),
    ledger_entries: await db.all('SELECT * FROM ledger_entries'),
    utterances: await db.all('SELECT * FROM utterances'),
  }));

  app.post('/api/restore', async (req) => {
    const parsed = BackupSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid backup payload', parsed.error.flatten());
    }
    const b = parsed.data;

    await db.transaction(async (tx) => {
      await tx.exec(`
        DELETE FROM utterances;
        DELETE FROM ledger_entries;
        DELETE FROM payout_chunks;
        DELETE FROM settlements;
        DELETE FROM slip_counters;
        DELETE FROM rate_cards;
        DELETE FROM farmers;
        DELETE FROM settings;
      `);

      for (const s of b.settings) {
        await tx.run('INSERT INTO settings (key, value) VALUES (?, ?)', [s.key, s.value]);
      }

      for (const f of b.farmers) {
        await tx.run(
          'INSERT INTO farmers (id, name_hi, name_en, aliases, village, phone, upi_vpa, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [f.id, f.name_hi, f.name_en, f.aliases, f.village, f.phone, f.upi_vpa, f.created_at],
        );
      }

      for (const rc of b.rate_cards) {
        await tx.run(
          'INSERT INTO rate_cards (id, effective_from, json, created_at) VALUES (?, ?, ?, ?)',
          [rc.id, rc.effective_from, rc.json, rc.created_at],
        );
      }

      for (const c of b.slip_counters) {
        await tx.run('INSERT INTO slip_counters (mandi_date, last) VALUES (?, ?)', [
          c.mandi_date,
          c.last,
        ]);
      }

      for (const s of b.settlements) {
        await tx.run(
          'INSERT INTO settlements (id, slip_no, mandi_date, farmer_id, commodity, status, grams, bhav, gross, payable, json, verify_code, supersedes, superseded_by, void_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            s.id,
            s.slip_no,
            s.mandi_date,
            s.farmer_id,
            s.commodity,
            s.status,
            s.grams,
            s.bhav,
            s.gross,
            s.payable,
            s.json,
            s.verify_code,
            s.supersedes ?? null,
            s.superseded_by ?? null,
            s.void_reason ?? null,
            s.created_at,
          ],
        );
      }

      for (const ch of b.payout_chunks) {
        await tx.run(
          'INSERT INTO payout_chunks (id, settlement_id, seq, amount, channel, status, paid_at, utr, upi_link) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            ch.id,
            ch.settlement_id,
            ch.seq,
            ch.amount,
            ch.channel,
            ch.status,
            ch.paid_at ?? null,
            ch.utr ?? null,
            ch.upi_link ?? null,
          ],
        );
      }

      for (const le of b.ledger_entries) {
        await tx.run(
          'INSERT INTO ledger_entries (id, at, mandi_date, settlement_id, book, account, dr, cr, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            le.id,
            le.at,
            le.mandi_date,
            le.settlement_id ?? null,
            le.book,
            le.account,
            le.dr,
            le.cr,
            le.memo,
          ],
        );
      }

      for (const u of b.utterances) {
        await tx.run(
          'INSERT INTO utterances (id, at, mandi_date, text, settlement_id) VALUES (?, ?, ?, ?, ?)',
          [u.id, u.at, u.mandi_date, u.text, u.settlement_id ?? null],
        );
      }
    });

    return { ok: true };
  });
}
