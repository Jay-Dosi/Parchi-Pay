import type { FastifyInstance } from 'fastify';
import { formatINR, formatWeightEn, type Settlement } from '@parchi/core';
import { getIstDate } from '../config.js';
import { buildCsv } from '../csv.js';
import type { DbAdapter } from '../db.js';
import { getFarmerById, getSettlementById, listFarmers } from '../services/store.js';

export function registerReportRoutes(app: FastifyInstance, db: DbAdapter): void {
  app.get('/api/report/day', async (req) => {
    const q = req.query as { date?: string };
    const date = q.date || getIstDate();

    const rows = await db.all<{ id: string }>(
      'SELECT id FROM settlements WHERE mandi_date = ? ORDER BY created_at ASC',
      [date],
    );

    const settlements: Settlement[] = [];
    for (const r of rows) {
      settlements.push((await getSettlementById(db, r.id))!);
    }

    const allFarmers = await listFarmers(db);
    const farmerMap = new Map(allFarmers.map((f) => [f.id, f]));

    const confirmed = settlements.filter((s) => s.status === 'confirmed');

    let totalGrams = 0;
    let totalGross = 0;
    let totalDeductions = 0;
    let totalCashAdvances = 0;
    let totalPayable = 0;
    let totalRoundOff = 0;
    const headTotals: Record<string, { labelHi: string; labelEn: string; amount: number }> = {};

    for (const s of confirmed) {
      totalGrams += s.inputs.grams;
      totalGross += s.lines.gross;
      totalDeductions += s.lines.totalDeductions;
      totalCashAdvances += s.lines.cashPaid;
      totalPayable += s.lines.payable;
      totalRoundOff += s.lines.roundOff;
      for (const d of s.lines.deductions) {
        const cur = headTotals[d.key] ?? { labelHi: d.labelHi, labelEn: d.labelEn, amount: 0 };
        cur.amount += d.amount;
        headTotals[d.key] = cur;
      }
    }

    const dayEntries = await db.all<{ account: string; dr: number; cr: number }>(
      "SELECT account, SUM(dr) as dr, SUM(cr) as cr FROM ledger_entries WHERE book = 'day' AND mandi_date = ? GROUP BY account",
      [date],
    );

    const dayBookSummary: Record<string, { dr: number; cr: number }> = {};
    for (const de of dayEntries) {
      dayBookSummary[de.account] = { dr: de.dr, cr: de.cr };
    }

    const pendingChunks = await db.all<{
      id: string;
      settlement_id: string;
      seq: number;
      amount: number;
      channel: string;
      upi_link: string | null;
      slip_no: string;
      farmer_id: string;
    }>(
      `SELECT pc.id, pc.settlement_id, pc.seq, pc.amount, pc.channel, pc.upi_link, s.slip_no, s.farmer_id
       FROM payout_chunks pc
       JOIN settlements s ON s.id = pc.settlement_id
       WHERE s.mandi_date = ? AND s.status = 'confirmed' AND pc.status = 'pending'
       ORDER BY s.created_at ASC, pc.seq ASC`,
      [date],
    );

    const paidChunks = await db.all<{ channel: string; total: number }>(
      `SELECT pc.channel, SUM(pc.amount) as total
       FROM payout_chunks pc
       JOIN settlements s ON s.id = pc.settlement_id
       WHERE s.mandi_date = ? AND s.status = 'confirmed' AND pc.status = 'paid'
       GROUP BY pc.channel`,
      [date],
    );

    return {
      date,
      counts: {
        total: settlements.length,
        confirmed: confirmed.length,
        voided: settlements.length - confirmed.length,
      },
      totals: {
        grams: totalGrams,
        gross: totalGross,
        deductions: totalDeductions,
        cashAdvances: totalCashAdvances,
        payable: totalPayable,
        roundOff: totalRoundOff,
        headTotals,
        paidByChannel: Object.fromEntries(paidChunks.map((p) => [p.channel, p.total])),
      },
      dayBookSummary,
      settlements: settlements.map((s) => {
        const f = farmerMap.get(s.farmerId);
        return {
          ...s,
          farmerNameHi: f?.nameHi ?? '',
          farmerNameEn: f?.nameEn ?? '',
          farmerVillage: f?.village ?? '',
        };
      }),
      pendingChunks: pendingChunks.map((c) => {
        const f = farmerMap.get(c.farmer_id);
        return {
          id: c.id,
          settlementId: c.settlement_id,
          slipNo: c.slip_no,
          seq: c.seq,
          amountPaise: c.amount,
          channel: c.channel,
          upiLink: c.upi_link,
          farmerName: f?.nameHi || f?.nameEn || c.farmer_id,
        };
      }),
    };
  });

  app.get('/api/export/settlements.csv', async (req, reply) => {
    const q = req.query as { from?: string; to?: string };
    const from = q.from || getIstDate();
    const to = q.to || from;
    const rows = await db.all<{ json: string; status: string }>(
      'SELECT json, status FROM settlements WHERE mandi_date >= ? AND mandi_date <= ? ORDER BY created_at ASC',
      [from, to],
    );

    const headers = [
      'Slip No',
      'Date',
      'Status',
      'Farmer',
      'Village',
      'Commodity',
      'Weight',
      'Bhav (Rs/q)',
      'Gross (Rs)',
      'Deductions (Rs)',
      'Net (Rs)',
      'Cash Paid (Rs)',
      'Payable (Rs)',
      'Verify Code',
    ];

    const dataRows = [];
    for (const r of rows) {
      const s = JSON.parse(r.json) as Settlement;
      const f = await getFarmerById(db, s.farmerId);
      dataRows.push([
        s.slipNo,
        s.mandiDate,
        r.status,
        f?.nameEn || f?.nameHi || s.farmerId,
        f?.village || '',
        s.commodity,
        formatWeightEn(s.inputs.grams),
        formatINR(s.inputs.bhavPaisePerQuintal, { showSymbol: false }),
        formatINR(s.lines.gross, { showSymbol: false }),
        formatINR(s.lines.totalDeductions, { showSymbol: false }),
        formatINR(s.lines.net, { showSymbol: false }),
        formatINR(s.lines.cashPaid, { showSymbol: false }),
        formatINR(s.lines.payable, { showSymbol: false }),
        s.verifyCode,
      ]);
    }

    const csv = buildCsv(headers, dataRows);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="parchi-settlements-${from}-to-${to}.csv"`)
      .send(csv);
  });

  app.get('/api/export/ledger.csv', async (req, reply) => {
    const q = req.query as { from?: string; to?: string };
    const from = q.from || getIstDate();
    const to = q.to || from;
    const rows = await db.all<{
      at: string;
      mandi_date: string;
      slip_no: string | null;
      book: string;
      account: string;
      dr: number;
      cr: number;
      memo: string;
    }>(
      `SELECT le.at, le.mandi_date, s.slip_no, le.book, le.account, le.dr, le.cr, le.memo
       FROM ledger_entries le
       LEFT JOIN settlements s ON s.id = le.settlement_id
       WHERE le.mandi_date >= ? AND le.mandi_date <= ?
       ORDER BY le.at ASC, le.rowid ASC`,
      [from, to],
    );

    const headers = ['Timestamp', 'Mandi Date', 'Slip No', 'Book', 'Account', 'Dr (Rs)', 'Cr (Rs)', 'Memo'];
    const dataRows = rows.map((r) => [
      r.at,
      r.mandi_date,
      r.slip_no || '',
      r.book,
      r.account,
      formatINR(r.dr, { showSymbol: false }),
      formatINR(r.cr, { showSymbol: false }),
      r.memo,
    ]);

    const csv = buildCsv(headers, dataRows);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="parchi-ledger-${from}-to-${to}.csv"`)
      .send(csv);
  });

  app.get('/api/utterances', async (req) => {
    const q = req.query as { date?: string };
    const date = q.date || getIstDate();
    const rows = await db.all<{
      id: string;
      at: string;
      mandi_date: string;
      text: string;
      settlement_id: string | null;
    }>(
      'SELECT id, at, mandi_date, text, settlement_id FROM utterances WHERE mandi_date = ? ORDER BY at DESC LIMIT 20',
      [date],
    );
    return { date, utterances: rows };
  });
}
