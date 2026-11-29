import type Database from 'better-sqlite3';
import { ulid } from 'ulid';
import { postChunkPaidLedger, type PayoutChannel, type Settlement } from '@parchi/core';
import { ApiError } from './errors.js';
import { getSettlementById } from './store.js';

export interface ChunkPatchInput {
  status?: 'pending' | 'paid';
  utr?: string;
  channel?: PayoutChannel;
}

export function updatePayoutChunk(
  db: Database.Database,
  settlementId: string,
  chunkId: string,
  patch: ChunkPatchInput,
): Settlement {
  const tx = db.transaction((): Settlement => {
    const settlement = getSettlementById(db, settlementId);
    if (!settlement) {
      throw new ApiError(404, 'settlement_not_found', `Settlement ${settlementId} not found`);
    }
    if (settlement.status === 'void') {
      throw new ApiError(409, 'settlement_void', 'Cannot update payout chunk on a voided slip');
    }

    const chunk = settlement.payout.chunks.find((c) => c.id === chunkId);
    if (!chunk) {
      throw new ApiError(404, 'chunk_not_found', `Chunk ${chunkId} not found`);
    }

    const nextChannel = patch.channel ?? chunk.channel;
    const nextUtr = patch.utr !== undefined ? patch.utr.trim() : chunk.utr;
    const transitioningToPaid = chunk.status === 'pending' && patch.status === 'paid';
    const nextStatus = patch.status ?? chunk.status;
    const paidAt = transitioningToPaid ? new Date().toISOString() : chunk.paidAt;

    db.prepare('UPDATE payout_chunks SET channel = ?, status = ?, paid_at = ?, utr = ? WHERE id = ?').run(
      nextChannel,
      nextStatus,
      paidAt ?? null,
      nextUtr ?? null,
      chunkId,
    );

    const updatedChunk = {
      ...chunk,
      channel: nextChannel,
      status: nextStatus,
      ...(paidAt ? { paidAt } : {}),
      ...(nextUtr ? { utr: nextUtr } : {}),
    };

    if (transitioningToPaid) {
      const entries = postChunkPaidLedger(settlement, updatedChunk, paidAt!, () => ulid());
      const insertLedger = db.prepare(
        'INSERT INTO ledger_entries (id, at, mandi_date, settlement_id, book, account, dr, cr, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const le of entries) {
        insertLedger.run(le.id, le.at, le.mandiDate, le.settlementId, le.book, le.account, le.dr, le.cr, le.memo);
      }
    }

    const updated = getSettlementById(db, settlementId)!;
    db.prepare('UPDATE settlements SET json = ? WHERE id = ?').run(JSON.stringify(updated), settlementId);
    return updated;
  });

  return tx();
}
