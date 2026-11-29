import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

describe('Server ledger integration (confirm -> pay chunks -> void -> reissue)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('maintains farmer balance = 0 after full payment and excludes voided slips from day totals', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', logger: false });
    cleanups.push(async () => {
      await app.close();
      db.close();
    });

    // 1. Confirm Golden Case 1
    const c1 = (
      await app.inject({
        method: 'POST',
        url: '/api/settlements',
        payload: {
          farmerId: 'f_01_ramlal_dep',
          commodity: 'soyabean',
          grams: 4_230_000,
          bhavPaisePerQuintal: 465_000,
          cashAdvancesPaise: [400_000],
          overrides: {},
          rawUtterance: 'test',
          expectedPayablePaise: 19_030_500,
        },
      })
    ).json();

    // Pay both chunks
    for (const chunk of c1.payout.chunks) {
      const pRes = await app.inject({
        method: 'PATCH',
        url: `/api/settlements/${c1.id}/chunks/${chunk.id}`,
        payload: { status: 'paid', utr: `UTR${chunk.seq}` },
      });
      expect(pRes.statusCode).toBe(200);
    }

    const ledgerAfterPay = (
      await app.inject({ method: 'GET', url: '/api/farmers/f_01_ramlal_dep/ledger' })
    ).json();
    expect(ledgerAfterPay.balancePaise).toBe(0);
    expect(ledgerAfterPay.pendingPayoutPaise).toBe(0);

    // 2. Void and reissue
    const voidRes = await app.inject({
      method: 'POST',
      url: `/api/settlements/${c1.id}/void`,
      payload: { reason: 'Wrong weight' },
    });
    expect(voidRes.statusCode).toBe(200);
    expect(voidRes.json().status).toBe('void');

    const ledgerAfterVoid = (
      await app.inject({ method: 'GET', url: '/api/farmers/f_01_ramlal_dep/ledger' })
    ).json();
    expect(ledgerAfterVoid.balancePaise).toBe(0);

    const dayAfterVoid = (await app.inject({ method: 'GET', url: '/api/report/day' })).json();
    expect(dayAfterVoid.counts.confirmed).toBe(0);
    expect(dayAfterVoid.counts.voided).toBe(1);
    expect(dayAfterVoid.totals.gross).toBe(0);

    // Reissue
    const reissue = (
      await app.inject({
        method: 'POST',
        url: '/api/settlements',
        payload: {
          farmerId: 'f_01_ramlal_dep',
          commodity: 'soyabean',
          grams: 4_230_000,
          bhavPaisePerQuintal: 465_000,
          cashAdvancesPaise: [400_000],
          overrides: {},
          supersedes: c1.id,
          rawUtterance: 'reissue',
          expectedPayablePaise: 19_030_500,
        },
      })
    ).json();
    expect(reissue.supersedes).toBe(c1.id);
    const oldReloaded = (await app.inject({ method: 'GET', url: `/api/settlements/${c1.id}` })).json();
    expect(oldReloaded.supersededBy).toBe(reissue.id);
  });
});
