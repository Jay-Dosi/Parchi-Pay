import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import { ApiError } from '../services/errors.js';
import { getFarmerById, listFarmers } from '../services/store.js';

const CreateFarmerSchema = z.object({
  nameHi: z.string().trim().optional().default(''),
  nameEn: z.string().trim().optional().default(''),
  aliases: z.array(z.string().trim()).optional().default([]),
  village: z.string().trim().optional().default(''),
  phone: z.string().trim().optional().default(''),
  upiVpa: z.string().trim().optional().default(''),
});

const PatchFarmerSchema = CreateFarmerSchema.partial();

export function registerFarmerRoutes(app: FastifyInstance, db: Database.Database): void {
  app.get('/api/farmers', async () => ({ farmers: listFarmers(db) }));

  app.post('/api/farmers', async (req, reply) => {
    const parsed = CreateFarmerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid farmer payload', parsed.error.flatten());
    }
    const data = parsed.data;
    if (!data.nameHi && !data.nameEn) {
      throw new ApiError(400, 'validation_error', 'Farmer name (Hindi or English) is required');
    }
    const id = ulid();
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT INTO farmers (id, name_hi, name_en, aliases, village, phone, upi_vpa, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      id,
      data.nameHi,
      data.nameEn,
      JSON.stringify(data.aliases),
      data.village,
      data.phone,
      data.upiVpa,
      createdAt,
    );
    return reply.code(201).send(getFarmerById(db, id));
  });

  app.patch('/api/farmers/:id', async (req) => {
    const { id } = req.params as { id: string };
    const existing = getFarmerById(db, id);
    if (!existing) {
      throw new ApiError(404, 'farmer_not_found', `Farmer ${id} not found`);
    }
    const parsed = PatchFarmerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, 'validation_error', 'Invalid farmer patch', parsed.error.flatten());
    }
    const p = parsed.data;
    db.prepare(
      'UPDATE farmers SET name_hi = ?, name_en = ?, aliases = ?, village = ?, phone = ?, upi_vpa = ? WHERE id = ?',
    ).run(
      p.nameHi ?? existing.nameHi,
      p.nameEn ?? existing.nameEn,
      JSON.stringify(p.aliases ?? existing.aliases),
      p.village ?? existing.village,
      p.phone ?? existing.phone,
      p.upiVpa ?? existing.upiVpa,
      id,
    );
    return getFarmerById(db, id);
  });

  app.get('/api/farmers/:id/ledger', async (req) => {
    const { id } = req.params as { id: string };
    const farmer = getFarmerById(db, id);
    if (!farmer) {
      throw new ApiError(404, 'farmer_not_found', `Farmer ${id} not found`);
    }
    const q = req.query as { from?: string; to?: string };
    const params: unknown[] = [id];
    let sql = `
      SELECT le.id, le.at, le.mandi_date, le.settlement_id, le.dr, le.cr, le.memo, s.slip_no
      FROM ledger_entries le
      LEFT JOIN settlements s ON s.id = le.settlement_id
      WHERE le.book = 'farmer' AND le.account = ?
    `;
    if (q.from) {
      sql += ' AND le.mandi_date >= ?';
      params.push(q.from);
    }
    if (q.to) {
      sql += ' AND le.mandi_date <= ?';
      params.push(q.to);
    }
    sql += ' ORDER BY le.at ASC, le.rowid ASC';

    const rows = db.prepare(sql).all(...params) as Array<{
      id: string;
      at: string;
      mandi_date: string;
      settlement_id: string | null;
      dr: number;
      cr: number;
      memo: string;
      slip_no: string | null;
    }>;

    let runningBalance = 0;
    const entries = rows.map((r) => {
      runningBalance += r.cr - r.dr;
      return {
        id: r.id,
        at: r.at,
        mandiDate: r.mandi_date,
        settlementId: r.settlement_id,
        slipNo: r.slip_no,
        dr: r.dr,
        cr: r.cr,
        memo: r.memo,
        balance: runningBalance,
      };
    });

    // Pending payout chunks not yet posted to ledger
    const pendingRows = db
      .prepare(
        `SELECT SUM(pc.amount) as totalPending
         FROM payout_chunks pc
         JOIN settlements s ON s.id = pc.settlement_id
         WHERE s.farmer_id = ? AND s.status = 'confirmed' AND pc.status = 'pending'`,
      )
      .get(id) as { totalPending: number | null };

    return {
      farmer,
      entries,
      balancePaise: runningBalance,
      pendingPayoutPaise: pendingRows.totalPending ?? 0,
    };
  });
}
