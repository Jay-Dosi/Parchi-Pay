import type { Farmer, FarmerCandidate } from '../types.js';
import { damerauLevenshtein, normaliseLatinSpelling } from './fuzzy.js';

/**
 * Simple Devanagari-to-Latin transliterator so Devanagari farmer queries
 * (e.g. "रामलाल") match seeded Latin/Devanagari farmer entries reliably.
 */
const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h',
  'ड़': 'd', 'ढ़': 'dh', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'फ़': 'f',
};

const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u',
  'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '',
};

const INDEP_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u',
  'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
};

export function devanagariToLatin(input: string): string {
  const nfc = input.normalize('NFC');
  let out = '';
  for (let i = 0; i < nfc.length; i++) {
    const ch = nfc[i]!;
    if (CONSONANTS[ch]) {
      out += CONSONANTS[ch];
      const next = nfc[i + 1];
      if (!next || (!MATRAS[next] && next !== '्')) {
        // Inherent schwa 'a' unless at word end
        if (next && next !== ' ') {
          out += 'a';
        }
      }
    } else if (MATRAS[ch] !== undefined) {
      out += MATRAS[ch];
    } else if (INDEP_VOWELS[ch]) {
      out += INDEP_VOWELS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

function normaliseName(s: string): string {
  const hasDeva = /[\u0900-\u097F]/.test(s);
  const latin = hasDeva ? devanagariToLatin(s) : s;
  return latin
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(normaliseLatinSpelling)
    .join(' ');
}

function tokenSimilarity(qTok: string, targetTok: string): number {
  if (qTok === targetTok) return 1.0;
  if (targetTok.startsWith(qTok) && qTok.length >= 3) return 0.9;
  if (qTok.length >= 4 && damerauLevenshtein(qTok, targetTok) === 1) return 0.85;
  return 0;
}

export function matchFarmer(
  queryText: string,
  farmers: Farmer[],
  villageHint?: string,
): {
  matchedFarmerId?: string;
  candidates: FarmerCandidate[];
} {
  const rawTrimmed = queryText.trim();
  if (!rawTrimmed) {
    return { candidates: [] };
  }

  const normQuery = normaliseName(rawTrimmed);
  const queryTokens = normQuery.split(' ').filter(Boolean);
  if (queryTokens.length === 0) return { candidates: [] };

  const normVillageHint = villageHint ? normaliseName(villageHint) : undefined;

  const scored: FarmerCandidate[] = [];

  for (const farmer of farmers) {
    const names = [farmer.nameEn, farmer.nameHi, ...farmer.aliases].filter(Boolean);
    let bestScore = 0;
    let exactHit = false;

    for (const candidateName of names) {
      if (candidateName.normalize('NFC').toLowerCase() === rawTrimmed.normalize('NFC').toLowerCase()) {
        bestScore = 1.0;
        exactHit = true;
        break;
      }

      const normCand = normaliseName(candidateName);
      if (normCand === normQuery) {
        bestScore = Math.max(bestScore, 0.98);
        exactHit = true;
        continue;
      }

      const candTokens = normCand.split(' ').filter(Boolean);
      let matchedSum = 0;
      for (const qt of queryTokens) {
        let maxT = 0;
        for (const ct of candTokens) {
          maxT = Math.max(maxT, tokenSimilarity(qt, ct));
        }
        matchedSum += maxT;
      }
      const avgScore = matchedSum / queryTokens.length;
      if (avgScore > bestScore) {
        bestScore = avgScore;
      }
    }

    // Also allow village hint inside query or separate villageHint to break ties
    if (normVillageHint && farmer.village) {
      const nv = normaliseName(farmer.village);
      if (nv === normVillageHint || nv.includes(normVillageHint)) {
        if (bestScore >= 0.7) {
          bestScore += 0.15;
        }
      }
    }

    if (bestScore >= 0.75) {
      scored.push({
        farmer,
        score: bestScore,
        matchType: exactHit ? 'exact' : 'fuzzy',
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { candidates: [] };
  }

  const topScore = scored[0]!.score;
  const topTied = scored.filter((c) => Math.abs(c.score - topScore) < 0.05);

  if (topTied.length === 1) {
    return {
      matchedFarmerId: topTied[0]!.farmer.id,
      candidates: scored.slice(0, 5),
    };
  }

  // Ambiguous tie (e.g. two Ramlals)
  return {
    matchedFarmerId: undefined,
    candidates: topTied,
  };
}
