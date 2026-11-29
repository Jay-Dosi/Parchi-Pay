import type { Confidence } from '../types.js';

const VOWEL_OR_SKIP = new Set(['a', 'e', 'i', 'o', 'u']);

/**
 * PRD 9.1 Latin spelling normalisation:
 * lowercase, aa->a, ee->i, oo->u, collapse doubled consonants, drop trailing h.
 */
export function normaliseLatinSpelling(word: string): string {
  let s = word.toLowerCase().trim();
  s = s.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u');
  // Collapse doubled consonants
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const prev = out[out.length - 1];
    if (prev === ch && !VOWEL_OR_SKIP.has(ch)) {
      continue;
    }
    out += ch;
  }
  if (out.length > 1 && out.endsWith('h')) {
    out = out.slice(0, -1);
  }
  return out;
}

/**
 * Optimal string alignment / Damerau-Levenshtein distance (adjacent transpositions cost 1).
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2]![j - 2]! + 1);
      }
      dp[i]![j] = val;
    }
  }
  return dp[m]![n]!;
}

export interface FuzzyLookupEntry<T> {
  rawKey: string;
  normKey: string;
  value: T;
}

/**
 * Match a Latin token against candidates:
 * 1) Exact raw match -> confidence 'exact'
 * 2) Exact normalised-spelling match -> confidence 'fuzzy' if spelling actually differed from any rawKey, else 'exact'
 *    Wait: for PRD 9.6 ("hammaali"), normalising "hammaali" -> "hamali" matches! Let's tag spelling-normalised match
 *    as 'exact' if it's in standard variants, or 'fuzzy' if only matched after aggressive normalisation/DL=1.
 *    Actually, let's distinguish:
 *    - exact rawKey match -> 'exact'
 *    - normalised match (where rawKey wasn't exact) -> 'fuzzy' (or 'exact' for common aa/ee/oo? PRD 9.6 says:
 *      `a fuzzy spelling ("hammaali", "kwintal")`. Notice `"kwintal"` is in lexicon 9.3, while `"hammaali"` has extra `a` and `m`, so marking non-raw normalised match as `fuzzy` makes `"hammaali"` show `confidence: 'fuzzy'`!)
 * 3) If raw word length >= 5, unique Damerau-Levenshtein distance 1 match on normKey -> confidence 'fuzzy'.
 * 4) Never fuzzy-match words <= 4 letters. If two distinct values tie at DL=1, return null.
 */
export function lookupLatinExact<T>(
  rawWord: string,
  entries: FuzzyLookupEntry<T>[],
  valueKey: (v: T) => string,
): { value: T; confidence: Confidence } | null {
  const lower = rawWord.toLowerCase();
  if (!/^[a-z]+$/.test(lower)) return null;

  for (const e of entries) {
    if (e.rawKey === lower) {
      return { value: e.value, confidence: 'exact' };
    }
  }

  const norm = normaliseLatinSpelling(lower);
  const normMatches = new Map<string, T>();
  for (const e of entries) {
    if (e.normKey === norm) {
      normMatches.set(valueKey(e.value), e.value);
    }
  }
  if (normMatches.size === 1) {
    const [val] = normMatches.values();
    return { value: val!, confidence: 'fuzzy' };
  }
  return null;
}

export function lookupLatinWithFuzzy<T>(
  rawWord: string,
  entries: FuzzyLookupEntry<T>[],
  valueKey: (v: T) => string,
): { value: T; confidence: Confidence } | null {
  const exactOrNorm = lookupLatinExact(rawWord, entries, valueKey);
  if (exactOrNorm) return exactOrNorm;

  const lower = rawWord.toLowerCase();
  if (!/^[a-z]+$/.test(lower) || lower.length < 5) {
    return null;
  }

  const norm = normaliseLatinSpelling(lower);
  const dlMatches = new Map<string, T>();
  for (const e of entries) {
    if (Math.abs(e.normKey.length - norm.length) > 1) continue;
    if (damerauLevenshtein(norm, e.normKey) === 1) {
      dlMatches.set(valueKey(e.value), e.value);
    }
  }
  if (dlMatches.size === 1) {
    const [val] = dlMatches.values();
    return { value: val!, confidence: 'fuzzy' };
  }

  return null;
}
