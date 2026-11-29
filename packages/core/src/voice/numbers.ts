import type { Confidence } from '../types.js';
import { lookupLatinExact, lookupLatinWithFuzzy, normaliseLatinSpelling, type FuzzyLookupEntry } from './fuzzy.js';
import type { RawToken } from './normalise.js';
import {
  CONFUSABLE_WORDS,
  FRACTION_WORDS,
  MULTIPLIER_WORDS,
  NUMBER_WORDS_0_99,
  type FractionWordEntry,
} from './numberWords.js';

const LATIN_NUM_ENTRIES: FuzzyLookupEntry<number>[] = [];
const DEVA_NUM_MAP = new Map<string, number>();

for (const item of NUMBER_WORDS_0_99) {
  for (const w of item.latin) {
    LATIN_NUM_ENTRIES.push({
      rawKey: w,
      normKey: normaliseLatinSpelling(w),
      value: item.value,
    });
  }
  for (const d of item.devanagari) {
    DEVA_NUM_MAP.set(d.normalize('NFC'), item.value);
  }
}

const LATIN_MULT_ENTRIES: FuzzyLookupEntry<number>[] = [];
const DEVA_MULT_MAP = new Map<string, number>();

for (const m of MULTIPLIER_WORDS) {
  for (const w of m.latin) {
    LATIN_MULT_ENTRIES.push({
      rawKey: w,
      normKey: normaliseLatinSpelling(w),
      value: m.value,
    });
  }
  for (const d of m.devanagari) {
    DEVA_MULT_MAP.set(d.normalize('NFC'), m.value);
  }
}

const LATIN_FRAC_ENTRIES: FuzzyLookupEntry<FractionWordEntry>[] = [];
const DEVA_FRAC_MAP = new Map<string, FractionWordEntry>();

for (const f of FRACTION_WORDS) {
  for (const w of f.latin) {
    LATIN_FRAC_ENTRIES.push({
      rawKey: w,
      normKey: normaliseLatinSpelling(w),
      value: f,
    });
  }
  for (const d of f.devanagari) {
    DEVA_FRAC_MAP.set(d.normalize('NFC'), f);
  }
}

type NumberAtom =
  | { kind: 'num'; value: number; confidence: Confidence; confusable?: string }
  | { kind: 'mult'; value: number; confidence: Confidence; confusable?: string }
  | { kind: 'frac'; entry: FractionWordEntry; confidence: Confidence };

function classifyNumberToken(tok: RawToken, exactOnly = false): NumberAtom | null {
  if (tok.isNumeric && tok.numericValue !== undefined) {
    return { kind: 'num', value: tok.numericValue, confidence: 'exact' };
  }

  const w = tok.norm;
  if (/^[a-z]+$/.test(w)) {
    const confusable = CONFUSABLE_WORDS.has(w) ? w : undefined;

    // Pass 1: exact/normalised match across all number tables before fuzzy DL=1
    const fracExact = lookupLatinExact(w, LATIN_FRAC_ENTRIES, (e) => e.latin[0]!);
    if (fracExact) {
      return { kind: 'frac', entry: fracExact.value, confidence: fracExact.confidence };
    }
    const multExact = lookupLatinExact(w, LATIN_MULT_ENTRIES, (v) => String(v));
    if (multExact) {
      return { kind: 'mult', value: multExact.value, confidence: multExact.confidence, confusable };
    }
    const numExact = lookupLatinExact(w, LATIN_NUM_ENTRIES, (v) => String(v));
    if (numExact) {
      return { kind: 'num', value: numExact.value, confidence: numExact.confidence, confusable };
    }

    if (exactOnly) return null;

    // Pass 2: fuzzy DL=1 fallback
    const frac = lookupLatinWithFuzzy(w, LATIN_FRAC_ENTRIES, (e) => e.latin[0]!);
    if (frac) {
      return { kind: 'frac', entry: frac.value, confidence: frac.confidence };
    }
    const mult = lookupLatinWithFuzzy(w, LATIN_MULT_ENTRIES, (v) => String(v));
    if (mult) {
      return { kind: 'mult', value: mult.value, confidence: mult.confidence, confusable };
    }
    const num = lookupLatinWithFuzzy(w, LATIN_NUM_ENTRIES, (v) => String(v));
    if (num) {
      return { kind: 'num', value: num.value, confidence: num.confidence, confusable };
    }
    return null;
  }

  const devaFrac = DEVA_FRAC_MAP.get(w);
  if (devaFrac) return { kind: 'frac', entry: devaFrac, confidence: 'exact' };

  const devaMult = DEVA_MULT_MAP.get(w);
  if (devaMult !== undefined) return { kind: 'mult', value: devaMult, confidence: 'exact' };

  const devaNum = DEVA_NUM_MAP.get(w);
  if (devaNum !== undefined) return { kind: 'num', value: devaNum, confidence: 'exact' };

  return null;
}

export interface ParsedNumberPhrase {
  value: number;
  consumed: number;
  confidence: Confidence;
  fuzzyTokens: string[];
  confusableTokens: string[];
}

/**
 * Parse a Hindi/Hinglish/numeric number phrase starting at token index `startIdx`.
 * Supports:
 * - digits & Indian numbers 0-99
 * - multipliers: sau (100), hazaar (1,000), lakh (1,00,000), crore (1,00,00,000)
 * - fractions: dedh (1.5), dhai (2.5), aadha (0.5), sava X (X+0.25), saade X (X+0.5), paune X (X-0.25)
 * - mixed: "4 hazaar", "chaar hazaar chhe sau pachaas", "saade teen hazaar", "ek lakh nabbe hazaar teen sau paanch"
 */
export function parseNumberPhraseAt(
  tokens: RawToken[],
  startIdx: number,
  exactOnly = false,
): ParsedNumberPhrase | null {
  let i = startIdx;
  let total = 0;
  let current: number | null = null;
  let consumed = 0;
  let confidence: Confidence = 'exact';
  const fuzzyTokens: string[] = [];
  const confusableTokens: string[] = [];

  while (i < tokens.length) {
    const tok = tokens[i]!;
    const atom = classifyNumberToken(tok, exactOnly);
    if (!atom) break;

    if (atom.kind === 'frac') {
      // Do not glue a new fraction onto an already-started standalone current unless current is null
      if (current !== null) break;

      if (atom.confidence === 'fuzzy') {
        confidence = 'fuzzy';
        fuzzyTokens.push(tok.raw);
      }

      if (atom.entry.kind === 'standalone') {
        current = atom.entry.delta;
        i += 1;
        consumed += 1;
      } else {
        // prefix_add or prefix_sub: must be followed by a base number or multiplier
        const nextTok = tokens[i + 1];
        const nextAtom = nextTok ? classifyNumberToken(nextTok) : null;
        if (!nextAtom) break;

        if (nextAtom.kind === 'num') {
          current = nextAtom.value + atom.entry.delta;
          if (nextAtom.confidence === 'fuzzy') {
            confidence = 'fuzzy';
            fuzzyTokens.push(nextTok!.raw);
          }
          if (nextAtom.confusable) confusableTokens.push(nextAtom.confusable);
          i += 2;
          consumed += 2;
        } else if (nextAtom.kind === 'mult') {
          // e.g. "sava sau" = 125, "paune sau" = 75, "saade sau" = 150
          const base = 1 + atom.entry.delta;
          total += Math.round(base * nextAtom.value);
          if (nextAtom.confidence === 'fuzzy') {
            confidence = 'fuzzy';
            fuzzyTokens.push(nextTok!.raw);
          }
          i += 2;
          consumed += 2;
        } else {
          break;
        }
      }
      continue;
    }

    if (atom.kind === 'num') {
      // Stop if we already have an unmultiplied `current` (e.g. "42 30" are two separate numbers)
      if (current !== null) break;
      current = atom.value;
      if (atom.confidence === 'fuzzy') {
        confidence = 'fuzzy';
        fuzzyTokens.push(tok.raw);
      }
      if (atom.confusable) confusableTokens.push(atom.confusable);
      i += 1;
      consumed += 1;
      continue;
    }

    if (atom.kind === 'mult') {
      const base = current !== null ? current : 1;
      // Only allow standalone multiplier at start if total === 0 (e.g. "sau rupaye", "hazaar")
      if (current === null && total > 0) break;
      total += Math.round(base * atom.value);
      current = null;
      if (atom.confidence === 'fuzzy') {
        confidence = 'fuzzy';
        fuzzyTokens.push(tok.raw);
      }
      if (atom.confusable) confusableTokens.push(atom.confusable);
      i += 1;
      consumed += 1;
      continue;
    }
  }

  if (consumed === 0) return null;

  return {
    value: total + (current ?? 0),
    consumed,
    confidence,
    fuzzyTokens,
    confusableTokens,
  };
}
