import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_COMMODITIES, type Settlement } from '@parchi/core';
import { getIstDate, isLlmConfigured, type ServerConfig } from '../config.js';
import { getActiveRateCard, getSettings, listFarmers } from '../services/store.js';

export function registerBootstrapRoutes(
  app: FastifyInstance,
  db: Database.Database,
  cfg: ServerConfig,
): void {
  app.get('/api/bootstrap', async () => {
    const today = getIstDate();
    const settings = getSettings(db);
    const rateCard = getActiveRateCard(db, today);
    const farmers = listFarmers(db);

    const todayRows = db
      .prepare('SELECT json, status FROM settlements WHERE mandi_date = ? ORDER BY created_at DESC LIMIT 50')
      .all(today) as Array<{ json: string; status: string }>;

    const todaySettlements = todayRows.map((r) => {
      const s = JSON.parse(r.json) as Settlement;
      const chunks = db
        .prepare('SELECT id, seq, amount, channel, status, paid_at, utr, upi_link FROM payout_chunks WHERE settlement_id = ? ORDER BY seq ASC')
        .all(s.id) as Array<{
        id: string;
        seq: number;
        amount: number;
        channel: 'upi' | 'bank' | 'cash';
        status: 'pending' | 'paid';
        paid_at: string | null;
        utr: string | null;
        upi_link: string | null;
      }>;
      return {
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
      };
    });

    // Last-7-day commodity bhav averages (only when >= 3 data points as per R3, or return all with count)
    const sevenDaysAgo = getIstDate(new Date(Date.now() - 7 * 86400_000));
    const avgRows = db
      .prepare(
        `SELECT commodity, CAST(ROUND(AVG(bhav)) AS INTEGER) as avgBhav, COUNT(*) as cnt
         FROM settlements
         WHERE status = 'confirmed' AND mandi_date >= ?
         GROUP BY commodity`,
      )
      .all(sevenDaysAgo) as Array<{ commodity: string; avgBhav: number; cnt: number }>;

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
