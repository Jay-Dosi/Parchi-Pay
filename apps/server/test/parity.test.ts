import { afterEach, describe, expect, it } from 'vitest';
import {
  canonicalJson,
  computeSettlement,
  DEFAULT_COMMODITIES,
  DEFAULT_INDORE_RATE_CARD,
  parseDeal,
} from '@parchi/core';
import { buildApp } from '../src/app.js';

describe('Client/server parity', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('produces identical lines and payout chunks between browser computeSettlement and server confirm', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', logger: false });
    cleanups.push(async () => {
      await app.close();
      db.close();
    });

    const boot = (await app.inject({ method: 'GET', url: '/api/bootstrap' })).json();
    const utterance =
      'Ramlal Depalpur wale ka soyabean 42 quintal 30 kilo, bhav 4,650, hamali 8 rupaye quintal, tulai 2, aadhat ek pratishat, chaar hazaar nagad diya.';

    const parsed = parseDeal(utterance, {
      rateCard: boot.rateCard,
      profile: boot.settings.profile,
      farmers: boot.farmers,
      commodities: DEFAULT_COMMODITIES,
    });

    const inputs = {
      farmerId: parsed.farmer!.matchedFarmerId!,
      commodity: parsed.commodity!.value,
      grams: parsed.weightGrams!.value,
      bhavPaisePerQuintal: parsed.bhavPaisePerQuintal!.value,
      cashAdvancesPaise: parsed.cashAdvancesPaise.map((c) => c.value),
      overrides: parsed.deductions,
    };

    const clientPreview = computeSettlement(inputs, DEFAULT_INDORE_RATE_CARD, 'demo', {
      upiCapPaise: boot.settings.upiCapPaise,
      upiSplit: boot.settings.upiSplit,
    });

    const serverRes = await app.inject({
      method: 'POST',
      url: '/api/settlements',
      payload: {
        ...inputs,
        rawUtterance: utterance,
        expectedPayablePaise: clientPreview.lines.payable,
      },
    });
    expect(serverRes.statusCode).toBe(201);
    const serverSettlement = serverRes.json();

    expect(canonicalJson(serverSettlement.lines)).toBe(canonicalJson(clientPreview.lines));
    expect(serverSettlement.payout.chunks.map((c: { amountPaise: number }) => c.amountPaise)).toEqual(
      clientPreview.payout.chunks.map((c) => c.amountPaise),
    );
  });
});
