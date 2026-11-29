import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  computeSettlement,
  DEFAULT_COMMODITIES,
  DEFAULT_INDORE_RATE_CARD,
  parseDeal,
} from '@parchi/core';
import { SEED_FARMERS } from '../src/seed.js';

describe('Performance budget (PRD 12.4)', () => {
  it('parses and computes the headline utterance well under 50 ms', () => {
    const farmers = SEED_FARMERS.map((f) => ({ ...f, createdAt: '2026-11-29T00:00:00Z' }));
    const utterance =
      'Ramlal Depalpur wale ka soyabean 42 quintal 30 kilo, bhav 4,650, hamali 8 rupaye quintal, tulai 2, aadhat ek pratishat, chaar hazaar nagad diya.';

    // Warm-up JIT for both parseDeal and computeSettlement
    const warmupParsed = parseDeal(utterance, {
      rateCard: DEFAULT_INDORE_RATE_CARD,
      profile: 'demo',
      farmers,
      commodities: DEFAULT_COMMODITIES,
    });
    computeSettlement(
      {
        farmerId: warmupParsed.farmer!.matchedFarmerId!,
        commodity: warmupParsed.commodity!.value,
        grams: warmupParsed.weightGrams!.value,
        bhavPaisePerQuintal: warmupParsed.bhavPaisePerQuintal!.value,
        cashAdvancesPaise: warmupParsed.cashAdvancesPaise.map((c) => c.value),
        overrides: warmupParsed.deductions,
      },
      DEFAULT_INDORE_RATE_CARD,
      'demo',
    );

    const samples: number[] = [];
    let settlementPayable = 0;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const parsed = parseDeal(utterance, {
        rateCard: DEFAULT_INDORE_RATE_CARD,
        profile: 'demo',
        farmers,
        commodities: DEFAULT_COMMODITIES,
      });
      const settlement = computeSettlement(
        {
          farmerId: parsed.farmer!.matchedFarmerId!,
          commodity: parsed.commodity!.value,
          grams: parsed.weightGrams!.value,
          bhavPaisePerQuintal: parsed.bhavPaisePerQuintal!.value,
          cashAdvancesPaise: parsed.cashAdvancesPaise.map((c) => c.value),
          overrides: parsed.deductions,
        },
        DEFAULT_INDORE_RATE_CARD,
        'demo',
      );
      samples.push(performance.now() - t0);
      settlementPayable = settlement.lines.payable;
    }
    samples.sort((a, b) => a - b);
    const medianMs = samples[2]!;

    expect(settlementPayable).toBe(19_030_500);
    expect(medianMs).toBeLessThan(50);
  });

  it('keeps built web JS/CSS gzip bundle sizes within budget when dist exists', () => {
    const distAssets = resolve(import.meta.dirname, '../../web/dist/assets');
    if (!existsSync(distAssets)) {
      // Skips only if web build has not been generated yet
      return;
    }

    const files = readdirSync(distAssets);
    const initialCssFiles = files.filter((f) => f.endsWith('.css') && !f.includes('noto-serif'));
    const cssGzipBytes = initialCssFiles.reduce(
      (sum, f) => sum + gzipSync(readFileSync(join(distAssets, f))).byteLength,
      0,
    );
    expect(cssGzipBytes).toBeLessThanOrEqual(20 * 1024);

    // Measure entry JS + vendor react chunk (excluding lazy qrcode/html-to-image chunks)
    const jsFiles = files.filter((f) => f.endsWith('.js'));
    const entryJsFiles = jsFiles.filter(
      (f) => !f.includes('qrcode') && !f.includes('html-to-image') && !f.includes('browser'),
    );
    const entryGzipBytes = entryJsFiles.reduce(
      (sum, f) => sum + gzipSync(readFileSync(join(distAssets, f))).byteLength,
      0,
    );
    expect(entryGzipBytes).toBeLessThanOrEqual(130 * 1024);
  });
});
