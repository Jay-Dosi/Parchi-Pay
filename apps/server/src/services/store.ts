import type { Farmer, PayoutChunk, RateCard, Settlement, Settings } from '@parchi/core';
import type { DbExecutor } from '../db.js';
import { DEFAULT_SETTINGS } from '../seed.js';

export async function getSettings(db: DbExecutor): Promise<Settings> {
  const row = await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'app'");
  if (!row) return { ...DEFAULT_SETTINGS };
  return { ...DEFAULT_SETTINGS, ...(JSON.parse(row.value) as Partial<Settings>) };
}

export async function getActiveRateCard(db: DbExecutor, forDate?: string): Promise<RateCard> {
  const row = forDate
    ? await db.get<{ json: string }>(
        'SELECT json FROM rate_cards WHERE effective_from <= ? ORDER BY effective_from DESC, created_at DESC LIMIT 1',
        [forDate],
      )
    : undefined;

  const fallback =
    row ??
    (await db.get<{ json: string }>(
      'SELECT json FROM rate_cards ORDER BY effective_from DESC, created_at DESC LIMIT 1',
    ));

  if (!fallback) {
    throw new Error('No rate card found in database');
  }
  return JSON.parse(fallback.json) as RateCard;
}

export function mapFarmerRow(r: {
  id: string;
  name_hi: string | null;
  name_en: string | null;
  aliases: string;
  village: string | null;
  phone: string | null;
  upi_vpa: string | null;
  created_at: string;
}): Farmer {
  return {
    id: r.id,
    nameHi: r.name_hi ?? '',
    nameEn: r.name_en ?? '',
    aliases: JSON.parse(r.aliases) as string[],
    village: r.village ?? '',
    phone: r.phone ?? '',
    upiVpa: r.upi_vpa ?? '',
    createdAt: r.created_at,
  };
}

export async function listFarmers(db: DbExecutor): Promise<Farmer[]> {
  const rows = await db.all<Parameters<typeof mapFarmerRow>[0]>(
    'SELECT id, name_hi, name_en, aliases, village, phone, upi_vpa, created_at FROM farmers ORDER BY name_en, name_hi',
  );
  return rows.map(mapFarmerRow);
}

export async function getFarmerById(db: DbExecutor, id: string): Promise<Farmer | null> {
  const row = await db.get<Parameters<typeof mapFarmerRow>[0]>(
    'SELECT id, name_hi, name_en, aliases, village, phone, upi_vpa, created_at FROM farmers WHERE id = ?',
    [id],
  );
  return row ? mapFarmerRow(row) : null;
}

export function mapChunkRow(r: {
  id: string;
  seq: number;
  amount: number;
  channel: 'upi' | 'bank' | 'cash';
  status: 'pending' | 'paid';
  paid_at: string | null;
  utr: string | null;
  upi_link: string | null;
}): PayoutChunk {
  return {
    id: r.id,
    seq: r.seq,
    amountPaise: r.amount,
    channel: r.channel,
    status: r.status,
    ...(r.paid_at ? { paidAt: r.paid_at } : {}),
    ...(r.utr ? { utr: r.utr } : {}),
    ...(r.upi_link ? { upiLink: r.upi_link } : {}),
  };
}

export async function getSettlementById(db: DbExecutor, id: string): Promise<Settlement | null> {
  const row = await db.get<{
    json: string;
    status: 'confirmed' | 'void';
    void_reason: string | null;
    superseded_by: string | null;
  }>('SELECT json, status, void_reason, superseded_by FROM settlements WHERE id = ?', [id]);
  if (!row) return null;

  const settlement = JSON.parse(row.json) as Settlement;
  const chunkRows = await db.all<Parameters<typeof mapChunkRow>[0]>(
    'SELECT id, seq, amount, channel, status, paid_at, utr, upi_link FROM payout_chunks WHERE settlement_id = ? ORDER BY seq ASC',
    [id],
  );
  const storedChunks = settlement.payout.chunks;

  settlement.status = row.status;
  if (row.void_reason) settlement.voidReason = row.void_reason;
  if (row.superseded_by) settlement.supersededBy = row.superseded_by;
  settlement.payout = {
    ...(settlement.payout.recipients ? { recipients: settlement.payout.recipients } : {}),
    chunks: chunkRows.map((chunkRow) => {
      const chunk = mapChunkRow(chunkRow);
      const storedChunk = storedChunks.find((stored) => stored.id === chunk.id);
      return storedChunk?.recipientId ? { ...chunk, recipientId: storedChunk.recipientId } : chunk;
    }),
  };
  return settlement;
}
