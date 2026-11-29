import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { computeSettlement, type DeductionOverrideInput } from '@parchi/core';
import { getIstDate, type ServerConfig } from '../config.js';
import { seedDatabaseIfEmpty } from '../seed.js';
import { updatePayoutChunk } from '../services/chunks.js';
import { confirmSettlement } from '../services/confirm.js';
import { ApiError } from '../services/errors.js';
import { getActiveRateCard, getSettings } from '../services/store.js';
import { voidSettlement } from '../services/void.js';

function dateDaysBeforeToday(daysAgo: number): string {
  const date = new Date(`${getIstDate()}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

export function registerDemoRoutes(
  app: FastifyInstance,
  db: Database.Database,
  cfg: ServerConfig,
): void {
  app.post('/api/demo/reset', async () => {
    if (!cfg.demoRoutesEnabled) {
      throw new ApiError(404, 'not_found', 'Demo routes disabled');
    }
    db.exec(`
      DELETE FROM utterances;
      DELETE FROM ledger_entries;
      DELETE FROM payout_chunks;
      DELETE FROM settlements;
      DELETE FROM slip_counters;
      DELETE FROM rate_cards;
      DELETE FROM farmers;
      DELETE FROM settings;
    `);
    seedDatabaseIfEmpty(db);
    return { ok: true };
  });

  app.post('/api/demo/seed-day', async () => {
    if (!cfg.demoRoutesEnabled) {
      throw new ApiError(404, 'not_found', 'Demo routes disabled');
    }

    const settings = getSettings(db);
    const rateCard = getActiveRateCard(db, getIstDate());
    const calcExpected = (inp: {
      farmerId: string;
      commodity: string;
      grams: number;
      bhavPaisePerQuintal: number;
      bags?: number;
      cashAdvancesPaise: number[];
      overrides: Record<string, DeductionOverrideInput>;
    }) => computeSettlement(inp, rateCard, settings.profile).lines.payable;
    const sampleDates = [120, 105, 90, 75, 60].map(dateDaysBeforeToday);

    // 12 deterministic settled slips over five dates from two to four months ago:
    // Includes Golden 1 (split UPI + partial paid chunk), Golden 2 (bardana), Golden 4 (carry-forward), and one void + reissue.
    const s1Input = {
      farmerId: 'f_01_ramlal_dep',
      commodity: 'soyabean',
      grams: 4_230_000,
      bhavPaisePerQuintal: 465_000,
      cashAdvancesPaise: [400_000],
      overrides: {},
    };
    const s1 = confirmSettlement(db, {
      ...s1Input,
      mandiDateOverride: sampleDates[0],
      rawUtterance: 'Ramlal ka soyabean 42 quintal 30 kilo, bhav 4,650, hamali 8 rupaye quintal, tulai 2, aadhat ek pratishat, chaar hazaar nagad diya.',
      expectedPayablePaise: calcExpected(s1Input),
    });
    // Mark first UPI chunk paid (partial paid)
    if (s1.payout.chunks[0]) {
      updatePayoutChunk(db, s1.id, s1.payout.chunks[0].id, { status: 'paid', utr: '633219847102' });
    }

    // Golden 2: bardana
    const s2Input = {
      farmerId: 'f_03_kailash_mhow',
      commodity: 'gehu',
      grams: 1_800_000,
      bhavPaisePerQuintal: 250_000,
      bags: 40,
      cashAdvancesPaise: [] as number[],
      overrides: { bardana: { basis: 'per_bag' as const, rate: 1_800, source: 'voice' as const } },
    };
    const s2 = confirmSettlement(db, {
      ...s2Input,
      mandiDateOverride: sampleDates[1],
      rawUtterance: 'Kailash ka gehu 18 quintal, bhav 2500, bardana 40 bori 18 rupaye bori',
      expectedPayablePaise: calcExpected(s2Input),
    });
    if (s2.payout.chunks[0]) {
      updatePayoutChunk(db, s2.id, s2.payout.chunks[0].id, { status: 'paid', utr: '633219847205' });
    }

    // Golden 3: round-off up
    const s3Input = {
      farmerId: 'f_04_mohan_hatod',
      commodity: 'chana',
      grams: 705_000,
      bhavPaisePerQuintal: 540_000,
      cashAdvancesPaise: [350_000],
      overrides: {},
    };
    confirmSettlement(db, {
      ...s3Input,
      mandiDateOverride: sampleDates[2],
      rawUtterance: 'Mohan ka chana 7 quintal 5 kilo, bhav 5400, saade teen hazaar nagad diya',
      expectedPayablePaise: calcExpected(s3Input),
    });

    // Golden 4: carry-forward
    const s4Input = {
      farmerId: 'f_02_ramlal_san',
      commodity: 'soyabean',
      grams: 100_000,
      bhavPaisePerQuintal: 400_000,
      cashAdvancesPaise: [500_000],
      overrides: {},
    };
    confirmSettlement(db, {
      ...s4Input,
      mandiDateOverride: sampleDates[3],
      rawUtterance: 'Ramlal Sanwer wale ka soyabean 1 quintal, bhav 4000, 5000 nagad diya',
      expectedPayablePaise: calcExpected(s4Input),
    });

    // Void + Reissue pair (slips 5 & 6)
    const s5Input = {
      farmerId: 'f_05_suresh_gautam',
      commodity: 'makka',
      grams: 1_500_000,
      bhavPaisePerQuintal: 220_000,
      cashAdvancesPaise: [100_000],
      overrides: {},
    };
    const s5Wrong = confirmSettlement(db, {
      ...s5Input,
      mandiDateOverride: sampleDates[4],
      rawUtterance: 'Suresh ka makka 15 quintal, bhav 2200, 1000 nagad diya',
      expectedPayablePaise: calcExpected(s5Input),
    });
    voidSettlement(db, s5Wrong.id, 'Bhav galat tha (2250 karna tha)');

    const s6Input = {
      farmerId: 'f_05_suresh_gautam',
      commodity: 'makka',
      grams: 1_500_000,
      bhavPaisePerQuintal: 225_000,
      cashAdvancesPaise: [100_000],
      overrides: {},
    };
    const s6Reissue = confirmSettlement(db, {
      ...s6Input,
      mandiDateOverride: sampleDates[4],
      supersedes: s5Wrong.id,
      rawUtterance: 'Suresh ka makka 15 quintal, bhav 2250, 1000 nagad diya',
      expectedPayablePaise: calcExpected(s6Input),
    });
    if (s6Reissue.payout.chunks[0]) {
      updatePayoutChunk(db, s6Reissue.id, s6Reissue.payout.chunks[0].id, { status: 'paid', channel: 'bank', utr: 'NEFT26112901' });
    }

    // Slips 7-12: varied commodities & settlements
    const extraDeals = [
      { farmerId: 'f_06_mahesh_betma', commodity: 'sarson', grams: 1_240_000, bhav: 540_000, cash: [200_000], daysAgo: 60, utt: 'Mahesh ka sarson 12 quintal 40 kilo, bhav 5400, 2000 nagad' },
      { farmerId: 'f_07_ramesh_kampel', commodity: 'lehsun', grams: 420_000, bhav: 950_000, cash: [], daysAgo: 75, utt: 'Ramesh ka lehsun 4 quintal 20 kilo, bhav 9500' },
      { farmerId: 'f_08_dinesh_dep', commodity: 'pyaz', grams: 2_800_000, bhav: 240_000, cash: [500_000], daysAgo: 90, utt: 'Dinesh ka pyaz 28 quintal, bhav 2400, 5000 nagad diya' },
      { farmerId: 'f_09_gopal_san', commodity: 'masoor', grams: 950_000, bhav: 620_000, cash: [], daysAgo: 105, utt: 'Gopal ka masoor 9 quintal 50 kilo, bhav 6200' },
      { farmerId: 'f_10_shankar_mhow', commodity: 'tuar', grams: 600_000, bhav: 780_000, cash: [300_000], daysAgo: 120, utt: 'Shankar ka tuar 6 quintal, bhav 7800, 3000 nagad' },
      { farmerId: 'f_11_babulal_hatod', commodity: 'moong', grams: 350_000, bhav: 740_000, cash: [], daysAgo: 60, utt: 'Babulal ka moong 3 quintal 50 kilo, bhav 7400' },
    ];

    for (const d of extraDeals) {
      const inp = {
        farmerId: d.farmerId,
        commodity: d.commodity,
        grams: d.grams,
        bhavPaisePerQuintal: d.bhav,
        cashAdvancesPaise: d.cash,
        overrides: {},
      };
      confirmSettlement(db, {
        ...inp,
        mandiDateOverride: dateDaysBeforeToday(d.daysAgo),
        rawUtterance: d.utt,
        expectedPayablePaise: calcExpected(inp),
      });
    }

    return { ok: true, seeded: 12 };
  });
}
