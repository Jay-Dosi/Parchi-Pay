import type { FastifyInstance } from 'fastify';
import { DEFAULT_COMMODITIES, type Settlement } from '@parchi/core';
import { getIstDate, isLlmConfigured, type ServerConfig } from '../config.js';
import type { DbAdapter } from '../db.js';
import { getActiveRateCard, getSettings, listFarmers } from '../services/store.js';

export function registerBootstrapRoutes(
  app: FastifyInstance,
  db: DbAdapter,
  cfg: ServerConfig,
): void {
  app.get('/api/bootstrap', async () => {
    const today = getIstDate();
    const settings = await getSettings(db);
    const rateCard = await getActiveRateCard(db, today);
    const farmers = await listFarmers(db);

    const todayRows = await db.all<{ json: string; status: string }>(
      'SELECT json, status FROM settlements WHERE mandi_date = ? ORDER BY created_at DESC LIMIT 50',
      [today],
    );

    const todaySettlements = [];
    for (const r of todayRows) {
      const s = JSON.parse(r.json) as Settlement;
      const chunks = await db.all<{
        id: string;
        seq: number;
        amount: number;
        channel: 'upi' | 'bank' | 'cash';
        status: 'pending' | 'paid';
        paid_at: string | null;
        utr: string | null;
        upi_link: string | null;
      }>(
        'SELECT id, seq, amount, channel, status, paid_at, utr, upi_link FROM payout_chunks WHERE settlement_id = ? ORDER BY seq ASC',
        [s.id],
      );
      todaySettlements.push({
        id: s.id,
        slipNo: s.slipNo,
        farmerId: s.farmerId,
        commodity: s.commodity,
        status: r.status,
        grams: s.inputs.grams,
        bhavPaisePerQuintal: s.inputs.bhavPaisePerQuintal,
        gross: s.lines.gross,
        payable: s.lines.payable,
        createdAt: s.createdAt,
        pendingChunks: chunks.filter((c) => c.status === 'pending').length,
        totalChunks: chunks.length,
        pendingUpiPaise: chunks
          .filter((c) => c.status === 'pending' && c.channel === 'upi')
          .reduce((a, c) => a + c.amount, 0),
        paidUpiPaise: chunks
          .filter((c) => c.status === 'paid' && c.channel === 'upi')
          .reduce((a, c) => a + c.amount, 0),
      });
    }

    const sevenDaysAgo = getIstDate(new Date(Date.now() - 7 * 86400_000));
    const avgRows = await db.all<{ commodity: string; avgBhav: number; cnt: number }>(
      `SELECT commodity, CAST(ROUND(AVG(bhav)) AS INTEGER) as avgBhav, COUNT(*) as cnt
       FROM settlements
       WHERE status = 'confirmed' AND mandi_date >= ?
       GROUP BY commodity`,
      [sevenDaysAgo],
    );

    const bhavAverages: Record<string, { avgPaise: number; count: number }> = {};
    for (const row of avgRows) {
      bhavAverages[row.commodity] = { avgPaise: row.avgBhav, count: row.cnt };
    }

    return {
      today,
      settings,
      rateCard,
      farmers,
      commodities: DEFAULT_COMMODITIES,
      todaySettlements,
      bhavAverages,
      llm: { configured: isLlmConfigured(cfg) },
      demoRoutesEnabled: cfg.demoRoutesEnabled,
    };
  });
}
