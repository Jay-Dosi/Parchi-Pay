import type Database from 'better-sqlite3';
import { ulid } from 'ulid';
import {
  computeSettlement,
  postLedger,
  type DeductionOverrideInput,
  type PayoutRecipientInput,
  type Settlement,
} from '@parchi/core';
import { formatSlipDateCode, getIstDate } from '../config.js';
import { ApiError } from './errors.js';
import { getActiveRateCard, getFarmerById, getSettings } from './store.js';
import { computeVerifyCode } from './verifyCode.js';

export interface ConfirmSettlementInput {
  farmerId: string;
  commodity: string;
  grams: number;
  bhavPaisePerQuintal: number;
  bags?: number;
  cashAdvancesPaise: number[];
  overrides: Record<string, DeductionOverrideInput>;
  cashAtSettlementPaise?: number;
  rawUtterance: string;
  payoutRecipients?: PayoutRecipientInput[];
  supersedes?: string;
  expectedPayablePaise: number;
  mandiDateOverride?: string;
}

export function confirmSettlement(db: Database.Database, input: ConfirmSettlementInput): Settlement {
  const tx = db.transaction((): Settlement => {
    const farmer = getFarmerById(db, input.farmerId);
    if (!farmer) {
      throw new ApiError(404, 'farmer_not_found', `Farmer ${input.farmerId} not found`);
    }

    const now = new Date();
    const createdAt = now.toISOString();
    const mandiDate = input.mandiDateOverride ?? getIstDate(now);
    const settings = getSettings(db);
    const rateCard = getActiveRateCard(db, mandiDate);

    // Check supersedes target if specified
    if (input.supersedes) {
      const oldRow = db
        .prepare('SELECT id, superseded_by FROM settlements WHERE id = ?')
        .get(input.supersedes) as { id: string; superseded_by: string | null } | undefined;
      if (!oldRow) {
        throw new ApiError(404, 'supersedes_not_found', `Settlement ${input.supersedes} not found`);
      }
    }

    // Increment gapless slip counter inside the same transaction
    const counterRow = db
      .prepare(
        'INSERT INTO slip_counters (mandi_date, last) VALUES (?, 1) ON CONFLICT(mandi_date) DO UPDATE SET last = last + 1 RETURNING last',
      )
      .get(mandiDate) as { last: number };

    const slipNo = `PP-${formatSlipDateCode(mandiDate)}-${String(counterRow.last).padStart(3, '0')}`;
    const settlementId = ulid();

    const settlementInputs = {
      farmerId: input.farmerId,
      commodity: input.commodity,
      grams: input.grams,
      bhavPaisePerQuintal: input.bhavPaisePerQuintal,
      ...(input.bags !== undefined ? { bags: input.bags } : {}),
      cashAdvancesPaise: input.cashAdvancesPaise,
      overrides: input.overrides,
      cashAtSettlementPaise: input.cashAtSettlementPaise ?? 0,
    };
    const computeOptions = {
      id: settlementId,
      slipNo,
      createdAt,
      mandiDate,
      rawUtterance: input.rawUtterance,
      upiCapPaise: settings.upiCapPaise,
      upiSplit: settings.upiSplit,
      farmerVpa: farmer.upiVpa || undefined,
      farmerName: farmer.nameEn || farmer.nameHi,
      chunkIdGenerator: () => ulid(),
    };
    const baseSettlement = computeSettlement(
      settlementInputs,
      rateCard,
      settings.profile,
      computeOptions,
    );

    if (baseSettlement.flags?.some((f) => f.startsWith('bag_count_needed:'))) {
      throw new ApiError(400, 'bag_count_needed', 'Bag ginti chahiye', {
        flags: baseSettlement.flags,
      });
    }

    if (baseSettlement.lines.payable !== input.expectedPayablePaise) {
      throw new ApiError(409, 'payable_mismatch', 'Server computed payable differs from client expectedPayablePaise', {
        expectedPayablePaise: input.expectedPayablePaise,
        computedPayablePaise: baseSettlement.lines.payable,
      });
    }

    let computed = baseSettlement;
    if (input.payoutRecipients) {
      const recipientsTotal = input.payoutRecipients.reduce(
        (sum, recipient) => sum + recipient.amountPaise,
        0,
      );
      if (recipientsTotal !== baseSettlement.lines.payable) {
        throw new ApiError(
          400,
          'payout_recipients_mismatch',
          'Recipient amounts must equal the settlement payable',
          {
            recipientTotalPaise: recipientsTotal,
            payablePaise: baseSettlement.lines.payable,
          },
        );
      }
      const cashAtSettlementPaise = input.cashAtSettlementPaise ?? 0;
      if (cashAtSettlementPaise > baseSettlement.lines.payable) {
        throw new ApiError(
          400,
          'cash_at_settlement_exceeds_payable',
          'Cash at settlement cannot exceed the payable',
        );
      }
      let counterCashRemaining = cashAtSettlementPaise;
      for (const recipient of input.payoutRecipients) {
        const counterCash = Math.min(counterCashRemaining, recipient.amountPaise);
        counterCashRemaining -= counterCash;
        if (recipient.amountPaise > counterCash && recipient.channel !== 'cash' && !recipient.destination) {
          throw new ApiError(
            400,
            'payout_recipient_destination_required',
            'Each bank or UPI recipient needs a destination',
          );
        }
      }
      computed = computeSettlement(settlementInputs, rateCard, settings.profile, {
        ...computeOptions,
        payoutRecipients: input.payoutRecipients,
      });
    }

    if (input.supersedes) {
      computed.supersedes = input.supersedes;
    }

    computed.verifyCode = computeVerifyCode(computed);

    db.prepare(
      `INSERT INTO settlements (
        id, slip_no, mandi_date, farmer_id, commodity, status, grams, bhav, gross, payable,
        json, verify_code, supersedes, superseded_by, void_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
    ).run(
      computed.id,
      computed.slipNo,
      computed.mandiDate,
      computed.farmerId,
      computed.commodity,
      computed.status,
      computed.inputs.grams,
      computed.inputs.bhavPaisePerQuintal,
      computed.lines.gross,
      computed.lines.payable,
      JSON.stringify(computed),
      computed.verifyCode,
      computed.supersedes ?? null,
      computed.createdAt,
    );

    const insertChunk = db.prepare(
      'INSERT INTO payout_chunks (id, settlement_id, seq, amount, channel, status, paid_at, utr, upi_link) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)',
    );
    for (const chunk of computed.payout.chunks) {
      insertChunk.run(
        chunk.id,
        computed.id,
        chunk.seq,
        chunk.amountPaise,
        chunk.channel,
        chunk.status,
        chunk.upiLink ?? null,
      );
    }

    const ledgerEntries = postLedger(computed, () => ulid());
    const insertLedger = db.prepare(
      'INSERT INTO ledger_entries (id, at, mandi_date, settlement_id, book, account, dr, cr, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const le of ledgerEntries) {
      insertLedger.run(le.id, le.at, le.mandiDate, le.settlementId, le.book, le.account, le.dr, le.cr, le.memo);
    }

    if (input.rawUtterance.trim()) {
      db.prepare('INSERT INTO utterances (id, at, mandi_date, text, settlement_id) VALUES (?, ?, ?, ?, ?)').run(
        ulid(),
        createdAt,
        mandiDate,
        input.rawUtterance.trim(),
        computed.id,
      );
    }

    if (input.supersedes) {
      const prevRow = db.prepare('SELECT json FROM settlements WHERE id = ?').get(input.supersedes) as { json: string };
      const prevJson = JSON.parse(prevRow.json) as Settlement;
      prevJson.supersededBy = computed.id;
      db.prepare('UPDATE settlements SET superseded_by = ?, json = ? WHERE id = ?').run(
        computed.id,
        JSON.stringify(prevJson),
        input.supersedes,
      );
    }

    return computed;
  });

  return tx();
}
