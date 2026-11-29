import { DEFAULT_COMMODITIES } from '../ratecard.js';
import type {
  Confidence,
  DeductionBasis,
  ParseContext,
  ParsedDeal,
  ParsedDeduction,
  TextSpan,
} from '../types.js';
import { matchFarmer } from './farmerMatch.js';
import { lookupLatinExact, lookupLatinWithFuzzy } from './fuzzy.js';
import {
  buildCommodityMaps,
  DEVANAGARI_KEYWORD_MAP,
  FILLER_WORDS,
  LATIN_KEYWORD_ENTRIES,
  MULTI_WORD_KEYWORDS,
  type CanonicalKeyword,
} from './lexicon.js';
import { normaliseText, tokeniseWithSpans, type RawToken } from './normalise.js';
import { parseNumberPhraseAt } from './numbers.js';

interface TaggedSegment {
  startToken: number;
  endToken: number; // exclusive
  start: number;
  end: number;
  rawText: string;
  kind: 'keyword' | 'commodity' | 'number' | 'filler' | 'word';
  keyword?: CanonicalKeyword;
  commodity?: string;
  numberValue?: number;
  confidence: Confidence;
  fuzzyTokens: string[];
  confusableTokens: string[];
}

function matchKeywordAt(
  tokens: RawToken[],
  idx: number,
  exactOnly = false,
): { canonical: CanonicalKeyword; consumed: number; confidence: Confidence; fuzzyTokens: string[] } | null {
  // Check multi-word keywords first
  for (const mw of MULTI_WORD_KEYWORDS) {
    if (idx + mw.words.length <= tokens.length) {
      let ok = true;
      for (let j = 0; j < mw.words.length; j++) {
        if (tokens[idx + j]!.norm !== mw.words[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return {
          canonical: mw.canonical,
          consumed: mw.words.length,
          confidence: 'exact',
          fuzzyTokens: [],
        };
      }
    }
  }

  const tok = tokens[idx]!;
  if (/^[a-z]+$/.test(tok.norm)) {
    const hit = exactOnly
      ? lookupLatinExact(tok.norm, LATIN_KEYWORD_ENTRIES, (k) => k)
      : lookupLatinWithFuzzy(tok.norm, LATIN_KEYWORD_ENTRIES, (k) => k);
    if (hit) {
      return {
        canonical: hit.value,
        consumed: 1,
        confidence: hit.confidence,
        fuzzyTokens: hit.confidence === 'fuzzy' ? [tok.raw] : [],
      };
    }
  } else {
    const devaHit = DEVANAGARI_KEYWORD_MAP.get(tok.norm);
    if (devaHit) {
      return {
        canonical: devaHit,
        consumed: 1,
        confidence: 'exact',
        fuzzyTokens: [],
      };
    }
  }
  return null;
}

function matchCommodityAt(
  tok: RawToken,
  commodityMaps: ReturnType<typeof buildCommodityMaps>,
  exactOnly = false,
): { commodity: string; confidence: Confidence } | null {
  if (/^[a-z]+$/.test(tok.norm)) {
    const hit = exactOnly
      ? lookupLatinExact(tok.norm, commodityMaps.latinEntries, (c) => c)
      : lookupLatinWithFuzzy(tok.norm, commodityMaps.latinEntries, (c) => c);
    if (hit) return { commodity: hit.value, confidence: hit.confidence };
  } else {
    const deva = commodityMaps.devaMap.get(tok.norm);
    if (deva) return { commodity: deva, confidence: 'exact' };
  }
  return null;
}

const HEAD_KEYWORDS = new Set<CanonicalKeyword>(['hamali', 'tulai', 'aadhat', 'bardana', 'mandi_fee']);

function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/**
 * Deterministic Hindi/Hinglish deal parser.
 * Pipeline: raw text -> normalise -> tokenise -> segment tagging -> slot filling -> farmer match -> ParsedDeal
 */
export function parseDeal(rawText: string, ctx: ParseContext): ParsedDeal {
  const normalisedText = normaliseText(rawText);
  const tokens = tokeniseWithSpans(rawText);
  const commodityMaps = buildCommodityMaps(ctx.commodities ?? DEFAULT_COMMODITIES);

  // Step 1: Segment tokens into keywords, commodities, numbers, fillers, or plain words
  const segments: TaggedSegment[] = [];
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i]!;

    // Filler?
    if (FILLER_WORDS.has(tok.norm)) {
      segments.push({
        startToken: i,
        endToken: i + 1,
        start: tok.start,
        end: tok.end,
        rawText: tok.raw,
        kind: 'filler',
        confidence: 'exact',
        fuzzyTokens: [],
        confusableTokens: [],
      });
      i += 1;
      continue;
    }

    // Commodity vs 'gram' village keyword disambiguation:
    // "gram" followed by a non-numeric word (e.g. "gram Depalpur") is village;
    // "gram" followed by number/end/unit (e.g. "Kailash ka gram 15 q") is commodity 'chana'.
    if (tok.norm === 'gram') {
      const nextTok = tokens[i + 1];
      const nextIsVillageName =
        nextTok && !nextTok.isNumeric && /^[a-z\u0900-\u097F]+$/i.test(nextTok.norm) && !matchKeywordAt(tokens, i + 1);
      if (!nextIsVillageName) {
        const commHit = matchCommodityAt(tok, commodityMaps);
        if (commHit) {
          segments.push({
            startToken: i,
            endToken: i + 1,
            start: tok.start,
            end: tok.end,
            rawText: tok.raw,
            kind: 'commodity',
            commodity: commHit.commodity,
            confidence: commHit.confidence,
            fuzzyTokens: commHit.confidence === 'fuzzy' ? [tok.raw] : [],
            confusableTokens: [],
          });
          i += 1;
          continue;
        }
      }
    }

    // Exact pass across keyword -> commodity -> number before fuzzy DL=1 fallback
    const kw = matchKeywordAt(tokens, i, true) ?? (!matchCommodityAt(tok, commodityMaps, true) && !parseNumberPhraseAt(tokens, i, true) ? matchKeywordAt(tokens, i, false) : null);
    if (kw) {
      const endTok = tokens[i + kw.consumed - 1]!;
      segments.push({
        startToken: i,
        endToken: i + kw.consumed,
        start: tok.start,
        end: endTok.end,
        rawText: rawText.slice(tok.start, endTok.end),
        kind: 'keyword',
        keyword: kw.canonical,
        confidence: kw.confidence,
        fuzzyTokens: kw.fuzzyTokens,
        confusableTokens: [],
      });
      i += kw.consumed;
      continue;
    }

    // Commodity?
    const comm = matchCommodityAt(tok, commodityMaps, true) ?? (!parseNumberPhraseAt(tokens, i, true) ? matchCommodityAt(tok, commodityMaps, false) : null);
    if (comm) {
      segments.push({
        startToken: i,
        endToken: i + 1,
        start: tok.start,
        end: tok.end,
        rawText: tok.raw,
        kind: 'commodity',
        commodity: comm.commodity,
        confidence: comm.confidence,
        fuzzyTokens: comm.confidence === 'fuzzy' ? [tok.raw] : [],
        confusableTokens: [],
      });
      i += 1;
      continue;
    }

    // Number phrase?
    const num = parseNumberPhraseAt(tokens, i, false);
    if (num) {
      const endTok = tokens[i + num.consumed - 1]!;
      segments.push({
        startToken: i,
        endToken: i + num.consumed,
        start: tok.start,
        end: endTok.end,
        rawText: rawText.slice(tok.start, endTok.end),
        kind: 'number',
        numberValue: num.value,
        confidence: num.confidence,
        fuzzyTokens: num.fuzzyTokens,
        confusableTokens: num.confusableTokens,
      });
      i += num.consumed;
      continue;
    }

    segments.push({
      startToken: i,
      endToken: i + 1,
      start: tok.start,
      end: tok.end,
      rawText: tok.raw,
      kind: 'word',
      confidence: 'exact',
      fuzzyTokens: [],
      confusableTokens: [],
    });
    i += 1;
  }

  const consumedSegs = new Set<number>();
  const spans: TextSpan[] = [];
  const fuzzyTokens: string[] = [];
  const confusableWarnings: string[] = [];
  const ambiguities: ParsedDeal['ambiguities'] = [];
  const matchedCategories = new Set<string>();

  const markSeg = (idx: number, slot: string) => {
    const seg = segments[idx];
    if (!seg) return;
    consumedSegs.add(idx);
    const kind = seg.confidence === 'fuzzy' ? 'fuzzy' : 'matched';
    spans.push({ start: seg.start, end: seg.end, text: seg.rawText, kind, slot });
    for (const ft of seg.fuzzyTokens) fuzzyTokens.push(ft);
    if (ctx.fromMic) {
      for (const cw of seg.confusableTokens) confusableWarnings.push(cw);
    }
  };

  // Mark fillers as consumed (non-unparsed)
  segments.forEach((s, idx) => {
    if (s.kind === 'filler') consumedSegs.add(idx);
  });

  // Step 2: Commodity
  let commoditySlot: ParsedDeal['commodity'];
  const commIdx = segments.findIndex((s) => s.kind === 'commodity');
  if (commIdx !== -1) {
    const seg = segments[commIdx]!;
    markSeg(commIdx, 'commodity');
    matchedCategories.add('maal');
    commoditySlot = {
      value: seg.commodity!,
      source: 'voice',
      confidence: seg.confidence,
      spans: [{ start: seg.start, end: seg.end, text: seg.rawText, kind: seg.confidence === 'fuzzy' ? 'fuzzy' : 'matched', slot: 'commodity' }],
    };
  }

  // Step 3: Farmer name (phrase before first possessive `of` or first commodity)
  const firstPossessiveIdx = segments.findIndex((s) => s.kind === 'keyword' && s.keyword === 'of');
  const boundaryIdx =
    firstPossessiveIdx !== -1 && (commIdx === -1 || firstPossessiveIdx < commIdx)
      ? firstPossessiveIdx
      : commIdx;

  let farmerText = '';
  let villageHint: string | undefined;
  const farmerSpans: TextSpan[] = [];

  if (boundaryIdx > 0) {
    const nameParts: string[] = [];
    let j = 0;
    while (j < boundaryIdx) {
      const seg = segments[j]!;
      if (seg.kind === 'filler') {
        j += 1;
        continue;
      }
      if (seg.kind === 'keyword' && seg.keyword === 'village') {
        markSeg(j, 'village');
        // Check adjacent word for village
        const prevWord = j > 0 && segments[j - 1]!.kind === 'word' && segments[j]!.rawText.toLowerCase() === 'wale' ? segments[j - 1] : null;
        const nextWord = j + 1 < boundaryIdx && segments[j + 1]!.kind === 'word' ? segments[j + 1] : null;
        if (seg.rawText.toLowerCase() === 'wale' || seg.rawText === 'वाले') {
          if (prevWord) {
            villageHint = prevWord.rawText;
            nameParts.pop();
            markSeg(j - 1, 'village');
          }
        } else if (nextWord) {
          villageHint = nextWord.rawText;
          markSeg(j + 1, 'village');
          j += 2;
          continue;
        }
        j += 1;
        continue;
      }
      if (seg.kind === 'word') {
        nameParts.push(seg.rawText);
        markSeg(j, 'farmer');
        farmerSpans.push({ start: seg.start, end: seg.end, text: seg.rawText, kind: 'matched', slot: 'farmer' });
      } else {
        break;
      }
      j += 1;
    }
    if (firstPossessiveIdx === boundaryIdx) {
      markSeg(firstPossessiveIdx, 'farmer');
    }
    farmerText = nameParts.join(' ').trim();
  }

  // Also check explicit `gaon <name>` anywhere in the text before matching farmer
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    if (seg.kind === 'keyword' && seg.keyword === 'village') {
      markSeg(sIdx, 'village');
      const next = segments[sIdx + 1];
      if (next && next.kind === 'word' && !consumedSegs.has(sIdx + 1)) {
        villageHint = next.rawText;
        markSeg(sIdx + 1, 'village');
      }
    }
  }

  let farmerSlot: ParsedDeal['farmer'];
  if (farmerText) {
    const matchRes = matchFarmer(farmerText, ctx.farmers, villageHint);
    matchedCategories.add('kisan');
    farmerSlot = {
      value: farmerText,
      source: 'voice',
      confidence: 'exact',
      spans: farmerSpans,
      matchedFarmerId: matchRes.matchedFarmerId,
      candidates: matchRes.candidates,
      ...(villageHint ? { villageHint } : {}),
    };
    if (matchRes.candidates.length > 1 && !matchRes.matchedFarmerId) {
      ambiguities.push({
        field: 'farmer',
        messageHi: `"${farmerText}" नाम के ${matchRes.candidates.length} किसान मिले; गाँव चुनें।`,
        messageEn: `Multiple farmers named "${farmerText}"; choose village.`,
      });
    }
  }

  // Step 4: Weight (<n> quintal and/or <m> kilo)
  let totalGrams = 0;
  let weightFound = false;
  let weightConf: Confidence = 'exact';
  const weightSpans: TextSpan[] = [];

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    if (seg.kind === 'number' && sIdx + 1 < segments.length) {
      const next = segments[sIdx + 1]!;
      if (next.kind === 'keyword' && (next.keyword === 'quintal' || next.keyword === 'kilo')) {
        // Avoid consuming "8 rupaye quintal" or "bhav 4650 quintal" as weight
        const prev = sIdx > 0 ? segments[sIdx - 1] : null;
        if (prev && prev.kind === 'keyword' && (HEAD_KEYWORDS.has(prev.keyword!) || prev.keyword === 'bhav')) {
          continue;
        }
        const grams =
          next.keyword === 'quintal'
            ? Math.round(seg.numberValue! * 100_000)
            : Math.round(seg.numberValue! * 1_000);
        totalGrams += grams;
        weightFound = true;
        if (seg.confidence === 'fuzzy' || next.confidence === 'fuzzy') weightConf = 'fuzzy';
        markSeg(sIdx, 'weight');
        markSeg(sIdx + 1, 'weight');
        weightSpans.push({ start: seg.start, end: next.end, text: rawText.slice(seg.start, next.end), kind: weightConf === 'fuzzy' ? 'fuzzy' : 'matched', slot: 'weight' });
      }
    }
  }

  const weightGrams = weightFound
    ? {
        value: totalGrams,
        source: 'voice' as const,
        confidence: weightConf,
        spans: weightSpans,
      }
    : undefined;
  if (weightFound) matchedCategories.add('tol');

  // Step 5: Bhav (<bhav> <number> [rupaye] [per] [quintal])
  let bhavPaisePerQuintal: ParsedDeal['bhavPaisePerQuintal'];
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    if (seg.kind === 'keyword' && seg.keyword === 'bhav') {
      markSeg(sIdx, 'bhav');
      const next = segments[sIdx + 1];
      if (next && next.kind === 'number' && !consumedSegs.has(sIdx + 1)) {
        markSeg(sIdx + 1, 'bhav');
        bhavPaisePerQuintal = {
          value: rupeesToPaise(next.numberValue!),
          source: 'voice',
          confidence: next.confidence,
          spans: [{ start: seg.start, end: next.end, text: rawText.slice(seg.start, next.end), kind: next.confidence === 'fuzzy' ? 'fuzzy' : 'matched', slot: 'bhav' }],
        };
        matchedCategories.add('bhav');
        // Consume optional trailing "rupaye", "per", "quintal"
        let k = sIdx + 2;
        while (k < segments.length && !consumedSegs.has(k)) {
          const tail = segments[k]!;
          if (tail.kind === 'keyword' && (tail.keyword === 'rupee' || tail.keyword === 'per' || tail.keyword === 'quintal')) {
            markSeg(k, 'bhav');
            k += 1;
          } else {
            break;
          }
        }
      }
      break;
    }
  }

  // Step 6: Deductions (hamali, tulai, aadhat, bardana, mandi_fee) & bags
  const deductions: Record<string, ParsedDeduction> = {};
  let bagsSlot: ParsedDeal['bags'];

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    if (seg.kind !== 'keyword' || !HEAD_KEYWORDS.has(seg.keyword!)) continue;

    const headKey = seg.keyword!;
    const cardHead = ctx.rateCard.heads.find((h) => h.key === headKey);
    markSeg(sIdx, headKey);
    matchedCategories.add(headKey);

    const headSpans: TextSpan[] = [
      { start: seg.start, end: seg.end, text: seg.rawText, kind: seg.confidence === 'fuzzy' ? 'fuzzy' : 'matched', slot: headKey },
    ];

    // Check removal: "hamali nahi" / "hamali hata do" / "hamali mat lagao"
    const next1 = segments[sIdx + 1];
    if (next1 && next1.kind === 'keyword' && next1.keyword === 'remove' && !consumedSegs.has(sIdx + 1)) {
      markSeg(sIdx + 1, headKey);
      deductions[headKey] = {
        key: headKey,
        removed: true,
        source: 'voice',
        confidence: seg.confidence,
        spans: headSpans,
      };
      continue;
    }

    // Special case: bardana / bori:
    // Could be "bardana 40 bori 18 rupaye bori" OR "40 bori 18 rupaye bori" OR "bardana 18 rupaye bori"
    if (headKey === 'bardana') {
      // Check if previous unconsumed segment was a number (e.g. "40 bori")
      let bagCount: number | undefined;
      let ratePaise: number | undefined;
      let conf: Confidence = seg.confidence;

      if (sIdx > 0 && !consumedSegs.has(sIdx - 1) && segments[sIdx - 1]!.kind === 'number') {
        const prevNum = segments[sIdx - 1]!;
        bagCount = Math.round(prevNum.numberValue!);
        markSeg(sIdx - 1, 'bardana');
        if (prevNum.confidence === 'fuzzy') conf = 'fuzzy';
      }

      let cursor = sIdx + 1;
      while (cursor < segments.length && !consumedSegs.has(cursor)) {
        const cur = segments[cursor]!;
        if (cur.kind === 'number') {
          const after = segments[cursor + 1];
          if (after && after.kind === 'keyword' && after.keyword === 'bardana') {
            // "<num> bori" -> bagCount
            bagCount = Math.round(cur.numberValue!);
            markSeg(cursor, 'bardana');
            markSeg(cursor + 1, 'bardana');
            cursor += 2;
            continue;
          }
          if (after && after.kind === 'keyword' && (after.keyword === 'rupee' || after.keyword === 'per')) {
            ratePaise = rupeesToPaise(cur.numberValue!);
            markSeg(cursor, 'bardana');
            markSeg(cursor + 1, 'bardana');
            cursor += 2;
            // Consume trailing per/bardana/rupee
            while (cursor < segments.length && !consumedSegs.has(cursor)) {
              const t = segments[cursor]!;
              if (t.kind === 'keyword' && (t.keyword === 'bardana' || t.keyword === 'per' || t.keyword === 'rupee')) {
                markSeg(cursor, 'bardana');
                cursor += 1;
              } else {
                break;
              }
            }
            continue;
          }
          if (ratePaise === undefined && bagCount !== undefined) {
            ratePaise = rupeesToPaise(cur.numberValue!);
            markSeg(cursor, 'bardana');
            cursor += 1;
            continue;
          }
          if (bagCount === undefined) {
            bagCount = Math.round(cur.numberValue!);
            markSeg(cursor, 'bardana');
            cursor += 1;
            continue;
          }
        }
        break;
      }

      if (bagCount !== undefined) {
        bagsSlot = { value: bagCount, source: 'voice', confidence: conf, spans: headSpans };
      }
      deductions.bardana = {
        key: 'bardana',
        basis: 'per_bag',
        ...(ratePaise !== undefined ? { rate: ratePaise } : {}),
        ...(bagCount !== undefined ? { bags: bagCount } : {}),
        source: 'voice',
        confidence: conf,
        spans: headSpans,
      };
      continue;
    }

    // Standard head: <head> <number> [rupaye] [per] [quintal|percent]
    if (next1 && next1.kind === 'number' && !consumedSegs.has(sIdx + 1)) {
      markSeg(sIdx + 1, headKey);
      let conf: Confidence = seg.confidence === 'fuzzy' || next1.confidence === 'fuzzy' ? 'fuzzy' : 'exact';
      let basis: DeductionBasis = cardHead?.basis ?? 'per_quintal';
      let rate =
        basis === 'percent_of_gross' || basis === 'percent_of_weight'
          ? Math.round(next1.numberValue! * 100)
          : basis === 'per_bag_weight' || basis === 'flat_weight'
            ? Math.round(next1.numberValue!)
            : rupeesToPaise(next1.numberValue!);

      let cursor = sIdx + 2;
      while (cursor < segments.length && !consumedSegs.has(cursor)) {
        const t = segments[cursor]!;
        if (t.kind === 'keyword' && t.keyword === 'percent') {
          basis = basis === 'percent_of_weight' ? 'percent_of_weight' : 'percent_of_gross';
          rate = Math.round(next1.numberValue! * 100);
          if (t.confidence === 'fuzzy') conf = 'fuzzy';
          markSeg(cursor, headKey);
          cursor += 1;
        } else if (t.kind === 'keyword' && (t.keyword === 'rupee' || t.keyword === 'per')) {
          markSeg(cursor, headKey);
          cursor += 1;
        } else if (t.kind === 'keyword' && t.keyword === 'quintal') {
          basis = 'per_quintal';
          rate = rupeesToPaise(next1.numberValue!);
          if (t.confidence === 'fuzzy') conf = 'fuzzy';
          markSeg(cursor, headKey);
          cursor += 1;
        } else {
          break;
        }
      }

      deductions[headKey] = {
        key: headKey,
        basis,
        rate,
        source: 'voice',
        confidence: conf,
        spans: headSpans,
      };
    }
  }

  // Also detect standalone "<number> bori" for bags
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    if (seg.kind === 'number' && sIdx + 1 < segments.length && !consumedSegs.has(sIdx + 1)) {
      const next = segments[sIdx + 1]!;
      if (next.kind === 'keyword' && next.keyword === 'bardana') {
        const bagCount = Math.round(seg.numberValue!);
        markSeg(sIdx, 'bardana');
        markSeg(sIdx + 1, 'bardana');
        bagsSlot = { value: bagCount, source: 'voice', confidence: seg.confidence, spans: [] };
        matchedCategories.add('bardana');
        if (!deductions.bardana) {
          deductions.bardana = {
            key: 'bardana',
            basis: 'per_bag',
            bags: bagCount,
            source: 'voice',
            confidence: seg.confidence,
            spans: [],
          };
        } else {
          deductions.bardana.bags = bagCount;
        }
      }
    }
  }

  // Step 7: Cash advances ("chaar hazaar nagad diya", "nagad 3500", "2000 advance diya")
  const cashAdvancesPaise: ParsedDeal['cashAdvancesPaise'] = [];
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    if (seg.kind === 'keyword' && (seg.keyword === 'cash' || seg.keyword === 'gave')) {
      markSeg(sIdx, 'cash');
      // Consume adjacent cash/gave/rupee keywords
      let numSegIdx: number | null = null;
      // Check immediately before
      if (sIdx > 0 && !consumedSegs.has(sIdx - 1) && segments[sIdx - 1]!.kind === 'number') {
        numSegIdx = sIdx - 1;
      } else if (
        sIdx > 1 &&
        !consumedSegs.has(sIdx - 2) &&
        segments[sIdx - 2]!.kind === 'number' &&
        segments[sIdx - 1]!.kind === 'keyword' &&
        segments[sIdx - 1]!.keyword === 'rupee'
      ) {
        markSeg(sIdx - 1, 'cash');
        numSegIdx = sIdx - 2;
      } else {
        // Check forward
        let k = sIdx + 1;
        while (k < segments.length && !consumedSegs.has(k)) {
          const t = segments[k]!;
          if (t.kind === 'keyword' && (t.keyword === 'cash' || t.keyword === 'gave' || t.keyword === 'rupee')) {
            markSeg(k, 'cash');
            k += 1;
          } else if (t.kind === 'number') {
            numSegIdx = k;
            break;
          } else {
            break;
          }
        }
      }

      // Consume any trailing `gave` / `rupee` right after cash
      let tIdx = sIdx + 1;
      while (tIdx < segments.length && !consumedSegs.has(tIdx)) {
        const t = segments[tIdx]!;
        if (t.kind === 'keyword' && (t.keyword === 'gave' || t.keyword === 'cash' || t.keyword === 'rupee')) {
          markSeg(tIdx, 'cash');
          tIdx += 1;
        } else {
          break;
        }
      }

      if (numSegIdx !== null) {
        const numSeg = segments[numSegIdx]!;
        markSeg(numSegIdx, 'cash');
        cashAdvancesPaise.push({
          value: rupeesToPaise(numSeg.numberValue!),
          source: 'voice',
          confidence: numSeg.confidence,
          spans: [{ start: numSeg.start, end: numSeg.end, text: numSeg.rawText, kind: numSeg.confidence === 'fuzzy' ? 'fuzzy' : 'matched', slot: 'cash' }],
        });
        matchedCategories.add('nagad');
      }
    }
  }

  // Step 8: UPI hint
  let upiHint = false;
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    if (seg.kind === 'keyword' && seg.keyword === 'upi') {
      upiHint = true;
      markSeg(sIdx, 'upi');
      matchedCategories.add('upi');
    }
  }

  // Step 9: Ambiguous bare number following commodity (when weight not found)
  if (!weightGrams && commIdx !== -1) {
    for (let sIdx = commIdx + 1; sIdx < segments.length; sIdx++) {
      if (consumedSegs.has(sIdx)) continue;
      const seg = segments[sIdx]!;
      if (seg.kind === 'number') {
        ambiguities.push({
          field: 'weight',
          messageHi: `"${seg.rawText}" क्विंटल है या किलो? इकाई बोलिए।`,
          messageEn: `Is "${seg.rawText}" quintals or kilos? Specify the unit.`,
        });
        break;
      }
      if (seg.kind === 'keyword') break;
    }
  }

  // Step 10: Missing required fields
  const missingRequired: ParsedDeal['missingRequired'] = [];
  if (!farmerSlot) missingRequired.push('farmer');
  if (!commoditySlot) missingRequired.push('commodity');
  if (!weightGrams) missingRequired.push('weight');
  if (!bhavPaisePerQuintal) missingRequired.push('bhav');

  // Step 11: Unparsed tokens
  const unparsedTokens: ParsedDeal['unparsedTokens'] = [];
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    if (consumedSegs.has(sIdx)) continue;
    const seg = segments[sIdx]!;
    unparsedTokens.push({ text: seg.rawText, start: seg.start, end: seg.end });
    spans.push({ start: seg.start, end: seg.end, text: seg.rawText, kind: 'unparsed' });
  }

  spans.sort((a, b) => a.start - b.start);

  return {
    rawText,
    normalisedText,
    ...(farmerSlot ? { farmer: farmerSlot } : {}),
    ...(commoditySlot ? { commodity: commoditySlot } : {}),
    ...(weightGrams ? { weightGrams } : {}),
    ...(bhavPaisePerQuintal ? { bhavPaisePerQuintal } : {}),
    ...(bagsSlot ? { bags: bagsSlot } : {}),
    deductions,
    cashAdvancesPaise,
    upiHint,
    ...(villageHint ? { village: { value: villageHint, source: 'voice', confidence: 'exact', spans: [] } } : {}),
    confusableWarnings: [...new Set(confusableWarnings)],
    fuzzyTokens: [...new Set(fuzzyTokens)],
    ambiguities,
    missingRequired,
    spans,
    unparsedTokens,
    matchedCategories: [...matchedCategories],
  };
}
