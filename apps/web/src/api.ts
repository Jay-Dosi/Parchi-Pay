import type {
  CommodityDef,
  DeductionOverrideInput,
  Farmer,
  PayoutChannel,
  PayoutRecipientInput,
  RateCard,
  Settlement,
  Settings,
} from '@parchi/core';

export interface TodaySettlementSummary {
  id: string;
  slipNo: string;
  farmerId: string;
  commodity: string;
  status: 'confirmed' | 'void';
  grams: number;
  bhavPaisePerQuintal: number;
  gross: number;
  payable: number;
  createdAt: string;
  pendingChunks: number;
  totalChunks: number;
  pendingUpiPaise: number;
  paidUpiPaise: number;
}

export interface BootstrapPayload {
  today: string;
  settings: Settings;
  rateCard: RateCard;
  farmers: Farmer[];
  commodities: CommodityDef[];
  todaySettlements: TodaySettlementSummary[];
  bhavAverages: Record<string, { avgPaise: number; count: number }>;
  llm: { configured: boolean };
  demoRoutesEnabled: boolean;
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, unknown>,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    keepalive: true,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = data?.error;
    throw new HttpError(
      res.status,
      err?.code ?? 'http_error',
      err?.message ?? res.statusText,
      err?.fields,
    );
  }
  return data as T;
}

export const api = {
  bootstrap: () => request<BootstrapPayload>('/api/bootstrap'),
  health: () => request<{ ok: boolean; llm: { configured: boolean } }>('/api/health'),

  createFarmer: (body: {
    nameHi?: string;
    nameEn?: string;
    aliases?: string[];
    village?: string;
    phone?: string;
    upiVpa?: string;
  }) => request<Farmer>('/api/farmers', { method: 'POST', body: JSON.stringify(body) }),

  updateFarmer: (id: string, body: Partial<Farmer>) =>
    request<Farmer>(`/api/farmers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getFarmerLedger: (id: string, from?: string, to?: string) => {
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    const qs = q.toString();
    return request<{
      farmer: Farmer;
      entries: Array<{
        id: string;
        at: string;
        mandiDate: string;
        settlementId: string | null;
        slipNo: string | null;
        dr: number;
        cr: number;
        memo: string;
        balance: number;
      }>;
      balancePaise: number;
      pendingPayoutPaise: number;
    }>(`/api/farmers/${encodeURIComponent(id)}/ledger${qs ? `?${qs}` : ''}`);
  },

  confirmSettlement: (body: {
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
  }) => request<Settlement>('/api/settlements', { method: 'POST', body: JSON.stringify(body) }),

  getSettlement: (id: string) => request<Settlement>(`/api/settlements/${encodeURIComponent(id)}`),

  voidSettlement: (id: string, reason: string) =>
    request<Settlement>(`/api/settlements/${encodeURIComponent(id)}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  updateChunk: (
    settlementId: string,
    chunkId: string,
    patch: { status?: 'pending' | 'paid'; utr?: string; channel?: PayoutChannel },
  ) =>
    request<Settlement>(
      `/api/settlements/${encodeURIComponent(settlementId)}/chunks/${encodeURIComponent(chunkId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    ),

  verifySlip: (slipNo: string, code: string) =>
    request<{
      valid: boolean;
      mismatch?: string;
      status?: string;
      mandiDate?: string;
      commodity?: string;
      grams?: number;
      gross?: number;
      payable?: number;
    }>(`/api/verify?slipNo=${encodeURIComponent(slipNo)}&code=${encodeURIComponent(code)}`),

  getDayReport: (date?: string) =>
    request<{
      date: string;
      counts: { total: number; confirmed: number; voided: number };
      totals: {
        grams: number;
        gross: number;
        deductions: number;
        cashAdvances: number;
        payable: number;
        roundOff: number;
        headTotals: Record<string, { labelHi: string; labelEn: string; amount: number }>;
        paidByChannel: Record<string, number>;
      };
      dayBookSummary: Record<string, { dr: number; cr: number }>;
      settlements: Array<Settlement & { farmerNameHi: string; farmerNameEn: string; farmerVillage: string }>;
      pendingChunks: Array<{
        id: string;
        settlementId: string;
        slipNo: string;
        seq: number;
        amountPaise: number;
        channel: PayoutChannel;
        upiLink?: string;
        farmerName: string;
      }>;
    }>(`/api/report/day${date ? `?date=${encodeURIComponent(date)}` : ''}`),

  getUtterances: (date?: string) =>
    request<{
      date: string;
      utterances: Array<{ id: string; at: string; text: string; settlement_id: string | null }>;
    }>(`/api/utterances${date ? `?date=${encodeURIComponent(date)}` : ''}`),

  getRateCardVersions: () =>
    request<{
      versions: Array<{ id: string; effectiveFrom: string; createdAt: string; rateCard: RateCard }>;
    }>('/api/ratecard/versions'),

  saveRateCard: (card: Omit<RateCard, 'id'>) =>
    request<RateCard>('/api/ratecard', { method: 'PUT', body: JSON.stringify(card) }),

  saveSettings: (patch: Partial<Settings>) =>
    request<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),

  assistParse: (text: string) =>
    request<{
      suggestion: {
        farmerName?: string;
        commodity?: string;
        quintals?: number;
        kilos?: number;
        bhavRupees?: number;
        bags?: number;
        cashAdvanceRupees?: number;
        village?: string;
      };
    }>('/api/assist/parse', { method: 'POST', body: JSON.stringify({ text }) }),

  getBackup: () => request<Record<string, unknown>>('/api/backup'),

  restoreBackup: (backup: Record<string, unknown>) =>
    request<{ ok: boolean }>('/api/restore', { method: 'POST', body: JSON.stringify(backup) }),

  seedDemoDay: () => request<{ ok: boolean; seeded: number }>('/api/demo/seed-day', { method: 'POST' }),

  resetDemo: () => request<{ ok: boolean }>('/api/demo/reset', { method: 'POST' }),
};
