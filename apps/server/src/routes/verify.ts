import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { getSettlementById } from '../services/store.js';
import { computeVerifyCode } from '../services/verifyCode.js';

export function registerVerifyRoutes(app: FastifyInstance, db: Database.Database): void {
  app.get('/api/verify', async (req) => {
    const q = req.query as { slipNo?: string; code?: string };
    const slipNo = (q.slipNo || '').trim().toUpperCase();
    const code = (q.code || '').trim().toUpperCase();

    if (!slipNo || !code) {
      return { valid: false, mismatch: 'missing_params' };
    }

    const row = db
      .prepare('SELECT id, verify_code FROM settlements WHERE UPPER(slip_no) = ?')
      .get(slipNo) as { id: string; verify_code: string } | undefined;

    if (!row) {
      return { valid: false, mismatch: 'slip_not_found' };
    }

    const settlement = getSettlementById(db, row.id);
    if (!settlement) {
      return { valid: false, mismatch: 'slip_not_found' };
    }

    const recomputed = computeVerifyCode(settlement);
    const storedMatchesRecomputed = recomputed === row.verify_code.toUpperCase();
    const inputMatches = code === recomputed;

    if (!storedMatchesRecomputed || !inputMatches) {
      return {
        valid: false,
        mismatch: storedMatchesRecomputed ? 'code_mismatch' : 'tampered_record',
        status: settlement.status,
      };
    }

    return {
      valid: true,
      slipNo: settlement.slipNo,
      status: settlement.status,
      mandiDate: settlement.mandiDate,
      commodity: settlement.commodity,
      grams: settlement.inputs.grams,
      gross: settlement.lines.gross,
      payable: settlement.lines.payable,
    };
  });
}
