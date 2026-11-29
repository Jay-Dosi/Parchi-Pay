import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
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

export function registerBackupRoutes(app: FastifyInstance, db: Database.Database): void {
  app.get('/api/backup', async () => ({
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: db.prepare('SELECT * FROM settings').all(),
    farmers: db.prepare('SELECT * FROM farmers').all(),
    rate_cards: db.prepare('SELECT * FROM rate_cards').all(),
    slip_counters: db.prepare('SELECT * FROM slip_counters').all(),
    settlements: db.prepare('SELECT * FROM settlements').all(),
    payout_chunks: db.prepare('SELECT * FROM payout_chunks').all(),
    ledger_entries: db.prepare('SELECT * FROM ledger_entries').all(),
    utterances: db.prepare('SELECT * FROM utterances').all(),
  }));

  app.post('/api/restore', async (req) => {
    const parsed = BackupSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid backup payload', parsed.error.flatten());
    }
    const b = parsed.data;

    const tx = db.transaction(() => {
      db.exec(`
        DELETE FROM utterances;
        DELETE FROM ledger_entries;
        DELETE FROM payout_chunks;
        DELETE FROM settlements;
        DELETE FROM slip_counters;
        DELETE FROM rate_cards;
        DELETE FROM farmers;
        DELETE FROM settings;
      `);

      const insSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
      for (const s of b.settings) insSetting.run(s.key, s.value);

      const insFarmer = db.prepare(
        'INSERT INTO farmers (id, name_hi, name_en, aliases, village, phone, upi_vpa, created_at) VALUES (@id, @name_hi, @name_en, @aliases, @village, @phone, @upi_vpa, @created_at)',
      );
      for (const f of b.farmers) insFarmer.run(f);

      const insRc = db.prepare(
        'INSERT INTO rate_cards (id, effective_from, json, created_at) VALUES (@id, @effective_from, @json, @created_at)',
      );
      for (const rc of b.rate_cards) insRc.run(rc);

      const insCounter = db.prepare('INSERT INTO slip_counters (mandi_date, last) VALUES (?, ?)');
      for (const c of b.slip_counters) insCounter.run(c.mandi_date, c.last);

      const insSet = db.prepare(
        'INSERT INTO settlements (id, slip_no, mandi_date, farmer_id, commodity, status, grams, bhav, gross, payable, json, verify_code, supersedes, superseded_by, void_reason, created_at) VALUES (@id, @slip_no, @mandi_date, @farmer_id, @commodity, @status, @grams, @bhav, @gross, @payable, @json, @verify_code, @supersedes, @superseded_by, @void_reason, @created_at)',
      );
      for (const s of b.settlements) insSet.run(s);

      const insChunk = db.prepare(
        'INSERT INTO payout_chunks (id, settlement_id, seq, amount, channel, status, paid_at, utr, upi_link) VALUES (@id, @settlement_id, @seq, @amount, @channel, @status, @paid_at, @utr, @upi_link)',
      );
      for (const ch of b.payout_chunks) insChunk.run(ch);

      const insLedger = db.prepare(
        'INSERT INTO ledger_entries (id, at, mandi_date, settlement_id, book, account, dr, cr, memo) VALUES (@id, @at, @mandi_date, @settlement_id, @book, @account, @dr, @cr, @memo)',
      );
      for (const le of b.ledger_entries) insLedger.run(le);

      const insUtt = db.prepare(
        'INSERT INTO utterances (id, at, mandi_date, text, settlement_id) VALUES (@id, @at, @mandi_date, @text, @settlement_id)',
      );
      for (const u of b.utterances) insUtt.run(u);
    });

    tx();
    return { ok: true };
  });
}
