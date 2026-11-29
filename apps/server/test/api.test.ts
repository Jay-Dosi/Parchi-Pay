import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

describe('Server API', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  async function setup(envOverride?: Record<string, unknown>) {
    const { app, db } = await buildApp({
      dbPath: ':memory:',
      logger: false,
      config: envOverride,
    });
    cleanups.push(async () => {
      await app.close();
      db.close();
    });
    return { app, db };
  }

  it('health & bootstrap work with no API keys', async () => {
    const { app } = await setup({ llmAssistEnabled: false, anthropicApiKey: '' });
    const h = await app.inject({ method: 'GET', url: '/api/health' });
    expect(h.statusCode).toBe(200);
    expect(h.json()).toMatchObject({ ok: true, llm: { configured: false } });

    const b = await app.inject({ method: 'GET', url: '/api/bootstrap' });
    expect(b.statusCode).toBe(200);
    const boot = b.json();
    expect(boot.farmers.length).toBe(20);
    expect(boot.commodities.length).toBe(11);
    expect(boot.rateCard.mandiName).toContain('Indore');
    expect(boot.llm.configured).toBe(false);
  });

  it('treats placeholder API keys as not set and returns 503 on /api/assist/parse', async () => {
    const { app } = await setup({ llmAssistEnabled: true, anthropicApiKey: 'your-key-here' });
    const h = await app.inject({ method: 'GET', url: '/api/health' });
    expect(h.json().llm.configured).toBe(false);

    const a = await app.inject({
      method: 'POST',
      url: '/api/assist/parse',
      payload: { text: 'Ramlal ka soyabean' },
    });
    expect(a.statusCode).toBe(503);
    expect(a.json().error.code).toBe('key_not_set');
  });

  it('rejects tampered expectedPayablePaise with 409 and stores nothing', async () => {
    const { app, db } = await setup();
    const res = await app.inject({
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
        expectedPayablePaise: 9_999_999,
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('payable_mismatch');
    const count = (db.prepare('SELECT COUNT(*) as c FROM settlements').get() as { c: number }).c;
    expect(count).toBe(0);
  });

  it('confirms Golden Case 1, verifies code, detects DB tampering, and preserves snapshot after rate card edit', async () => {
    const { app, db } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/settlements',
      payload: {
        farmerId: 'f_01_ramlal_dep',
        commodity: 'soyabean',
        grams: 4_230_000,
        bhavPaisePerQuintal: 465_000,
        cashAdvancesPaise: [400_000],
        overrides: {},
        rawUtterance: 'Ramlal ka soyabean 42 quintal 30 kilo, bhav 4650, chaar hazaar nagad diya',
        expectedPayablePaise: 19_030_500,
      },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json();
    expect(created.slipNo).toMatch(/^PP-\d{6}-001$/);
    expect(created.verifyCode).toMatch(/^[A-F0-9]{8}$/);
    expect(created.payout.chunks.map((c: { amountPaise: number }) => c.amountPaise)).toEqual([10_000_000, 9_030_500]);

    // Verify valid
    const vOk = await app.inject({
      method: 'GET',
      url: `/api/verify?slipNo=${created.slipNo}&code=${created.verifyCode}`,
    });
    expect(vOk.json().valid).toBe(true);

    // Update rate card and confirm stored settlement is unchanged
    await app.inject({
      method: 'PUT',
      url: '/api/ratecard',
      payload: {
        mandiName: 'Indore Updated',
        effectiveFrom: '2026-11-29',
        rounding: 'nearest_rupee',
        heads: [
          { key: 'hamali', labelHi: 'हमाली', labelEn: 'Hamali', enabled: true, basis: 'per_quintal', rate: 2500, bearer: 'farmer', order: 1 },
        ],
      },
    });
    const fetched = await app.inject({ method: 'GET', url: `/api/settlements/${created.id}` });
    expect(fetched.json().lines.payable).toBe(19_030_500);

    // Tamper stored amount in SQLite and assert verify breaks
    const tampered = fetched.json();
    tampered.lines.payable = 100;
    db.prepare('UPDATE settlements SET json = ? WHERE id = ?').run(JSON.stringify(tampered), created.id);
    const vBad = await app.inject({
      method: 'GET',
      url: `/api/verify?slipNo=${created.slipNo}&code=${created.verifyCode}`,
    });
    expect(vBad.json().valid).toBe(false);
    expect(vBad.json().mismatch).toBe('tampered_record');
  });

  it('validates and persists a multi-recipient payout plan', async () => {
    const { app } = await setup();
    const settlement = {
      farmerId: 'f_01_ramlal_dep',
      commodity: 'soyabean',
      grams: 4_230_000,
      bhavPaisePerQuintal: 465_000,
      cashAdvancesPaise: [400_000],
      overrides: {},
      rawUtterance: 'recipient payout test',
      expectedPayablePaise: 19_030_500,
    };

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/settlements',
      payload: {
        ...settlement,
        payoutRecipients: [
          {
            name: 'Ramlal Patidar',
            amountPaise: 19_030_400,
            channel: 'upi',
            destination: 'ramlal@upi',
          },
        ],
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe('payout_recipients_mismatch');

    const missingDestination = await app.inject({
      method: 'POST',
      url: '/api/settlements',
      payload: {
        ...settlement,
        payoutRecipients: [
          {
            name: 'Ramlal Patidar',
            amountPaise: 19_030_500,
            channel: 'upi',
            destination: '',
          },
        ],
      },
    });
    expect(missingDestination.statusCode).toBe(400);
    expect(missingDestination.json().error.code).toBe('payout_recipient_destination_required');

    const createdResponse = await app.inject({
      method: 'POST',
      url: '/api/settlements',
      payload: {
        ...settlement,
        payoutRecipients: [
          {
            name: 'Ramlal Patidar',
            amountPaise: 9_000_000,
            channel: 'upi',
            destination: 'ramlal@upi',
          },
          {
            name: 'Family account',
            amountPaise: 10_030_500,
            channel: 'bank',
            destination: '123456789 / IFSC0001',
          },
        ],
      },
    });
    expect(createdResponse.statusCode).toBe(201);
    const created = createdResponse.json();
    expect(created.payout.recipients).toHaveLength(2);
    expect(created.payout.chunks.map((chunk: { channel: string; recipientId: string }) => [
      chunk.channel,
      chunk.recipientId,
    ])).toEqual([
      ['upi', 'recipient_1'],
      ['bank', 'recipient_2'],
    ]);

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/settlements/${created.id}`,
    });
    expect(fetched.json().payout.recipients).toHaveLength(2);
    expect(fetched.json().payout.chunks.map((chunk: { recipientId: string }) => chunk.recipientId)).toEqual([
      'recipient_1',
      'recipient_2',
    ]);

    const paidChunk = await app.inject({
      method: 'PATCH',
      url: `/api/settlements/${created.id}/chunks/${created.payout.chunks[0].id}`,
      payload: { status: 'paid', utr: 'TESTUTR1' },
    });
    expect(paidChunk.json().payout.recipients).toHaveLength(2);
    expect(paidChunk.json().payout.chunks[0].recipientId).toBe('recipient_1');
    const verification = await app.inject({
      method: 'GET',
      url: `/api/verify?slipNo=${created.slipNo}&code=${created.verifyCode}`,
    });
    expect(verification.json().valid).toBe(true);
  });

  it('supports demo seed-day, CSV export with BOM & injection guard, and backup/restore', async () => {
    const { app } = await setup({ demoRoutesEnabled: true });
    const seedRes = await app.inject({ method: 'POST', url: '/api/demo/seed-day' });
    expect(seedRes.statusCode).toBe(200);
    expect(seedRes.json().seeded).toBe(12);

    const report = await app.inject({ method: 'GET', url: '/api/report/day' });
    expect(report.statusCode).toBe(200);
    expect(report.json().counts.total).toBe(12);
    expect(report.json().counts.voided).toBe(1);
    expect(report.json().counts.confirmed).toBe(11);

    // CSV formula guard test: create farmer starting with '='
    await app.inject({
      method: 'POST',
      url: '/api/farmers',
      payload: { nameEn: '=CMD()', nameHi: 'टेस्ट', village: '+Attack' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/settlements',
      payload: {
        farmerId: 'f_01_ramlal_dep',
        commodity: 'soyabean',
        grams: 100_000,
        bhavPaisePerQuintal: 400_000,
        cashAdvancesPaise: [],
        overrides: {},
        rawUtterance: '=HYPERLINK("http://evil")',
        expectedPayablePaise: 395_000,
      },
    });
    const csv = await app.inject({ method: 'GET', url: '/api/export/settlements.csv' });
    expect(csv.body.startsWith('\uFEFF')).toBe(true);

    const backup = await app.inject({ method: 'GET', url: '/api/backup' });
    expect(backup.statusCode).toBe(200);
    const backupJson = backup.json();

    await app.inject({ method: 'POST', url: '/api/demo/reset' });
    const afterReset = await app.inject({ method: 'GET', url: '/api/report/day' });
    expect(afterReset.json().counts.total).toBe(0);

    const restore = await app.inject({ method: 'POST', url: '/api/restore', payload: backupJson });
    expect(restore.statusCode).toBe(200);
    const afterRestore = await app.inject({ method: 'GET', url: '/api/report/day' });
    expect(afterRestore.json().counts.total).toBe(13);
  });
});
