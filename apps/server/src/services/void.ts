import { ulid } from 'ulid';
import { reverseLedgerEntries, type LedgerEntry, type Settlement } from '@parchi/core';
import { getIstDate } from '../config.js';
import type { DbAdapter } from '../db.js';
import { ApiError } from './errors.js';
import { getSettlementById } from './store.js';

export async function voidSettlement(
  db: DbAdapter,
  settlementId: string,
  reason: string,
): Promise<Settlement> {
  return db.transaction(async (tx): Promise<Settlement> => {
    const existing = await getSettlementById(tx, settlementId);
    if (!existing) {
      throw new ApiError(404, 'settlement_not_found', `Settlement ${settlementId} not found`);
    }
    if (existing.status === 'void') {
      throw new ApiError(409, 'already_void', 'Settlement is already voided');
    }

    const now = new Date();
    const voidAt = now.toISOString();
    const mandiDate = getIstDate(now);

    const existingRows = await tx.all<{
      id: string;
      at: string;
      mandi_date: string;
      settlement_id: string;
      book: 'farmer' | 'day';
      account: string;
      dr: number;
      cr: number;
      memo: string;
    }>(
      'SELECT id, at, mandi_date, settlement_id, book, account, dr, cr, memo FROM ledger_entries WHERE settlement_id = ?',
      [settlementId],
    );

    const mapped: LedgerEntry[] = existingRows.map((r) => ({
      id: r.id,
      at: r.at,
      mandiDate: r.mandi_date,
      settlementId: r.settlement_id,
      book: r.book,
      account: r.account,
      dr: r.dr,
      cr: r.cr,
      memo: r.memo,
    }));

    const reversals = reverseLedgerEntries(mapped, voidAt, mandiDate, reason, () => ulid());
    for (const r of reversals) {
      await tx.run(
        'INSERT INTO ledger_entries (id, at, mandi_date, settlement_id, book, account, dr, cr, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [r.id, r.at, r.mandiDate, r.settlementId, r.book, r.account, r.dr, r.cr, r.memo],
      );
    }

    existing.status = 'void';
    existing.voidReason = reason;

    await tx.run('UPDATE settlements SET status = ?, void_reason = ?, json = ? WHERE id = ?', [
      'void',
      reason,
      JSON.stringify(existing),
      settlementId,
    ]);

    return existing;
  });
}
