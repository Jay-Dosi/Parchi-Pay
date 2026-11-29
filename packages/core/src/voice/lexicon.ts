import { DEFAULT_COMMODITIES } from '../ratecard.js';
import type { CommodityDef } from '../types.js';
import { normaliseLatinSpelling, type FuzzyLookupEntry } from './fuzzy.js';

export type CanonicalKeyword =
  | 'quintal'
  | 'kilo'
  | 'bhav'
  | 'hamali'
  | 'tulai'
  | 'aadhat'
  | 'bardana'
  | 'mandi_fee'
  | 'cash'
  | 'gave'
  | 'upi'
  | 'per'
  | 'rupee'
  | 'of'
  | 'remove'
  | 'set'
  | 'village'
  | 'percent';

export const KEYWORD_LEXICON: Record<CanonicalKeyword, string[]> = {
  quintal: ['quintal', 'kwintal', 'kvintal', 'qtl', 'q', 'क्विंटल', 'क्वीन्टल', 'क्वि.'],
  kilo: ['kilo', 'kg', 'kilogram', 'किलो', 'केजी', 'किग्रा'],
  bhav: ['bhav', 'bhaav', 'rate', 'dar', 'भाव', 'रेट'],
  hamali: ['hamali', 'hammali', 'हमाली'],
  tulai: ['tulai', 'tolai', 'taulai', 'तुलाई', 'तोलाई'],
  aadhat: ['aadhat', 'adhat', 'arhat', 'aarhat', 'commission', 'आढ़त', 'आढत'],
  bardana: ['bardana', 'bardaana', 'bori', 'bag', 'bags', 'बारदाना', 'बोरी'],
  mandi_fee: ['mandi shulk', 'mandi fee', 'mandi tax', 'मंडी शुल्क'],
  cash: ['nagad', 'naqad', 'nakad', 'cash', 'advance', 'agrim', 'peshgi', 'नकद', 'अग्रिम', 'पेशगी'],
  gave: ['diya', 'de diya', 'diye', 'दिया', 'दिए'],
  upi: ['upi', 'gpay', 'phonepe', 'paytm', 'online', 'यूपीआई'],
  per: ['per', 'prati', 'ke hisaab se', 'प्रति'],
  rupee: ['rupaye', 'rupya', 'rupees', 'rs', '₹', 'रुपये', 'रुपया'],
  of: ['ka', 'ki', 'ke', 'का', 'की', 'के'],
  remove: ['nahi', 'mat', 'hata do', 'hatao', 'नहीं', 'मत', 'हटा दो', 'नही'],
  set: ['kar do', 'kardo', 'rakh do', 'कर दो', 'रख दो'],
  village: ['gaon', 'gram', 'wale', 'गाँव', 'गांव', 'ग्राम', 'वाले'],
  percent: ['pratishat', 'percent', 'pratisat', 'fisadi', '%', 'प्रतिशत', 'फीसदी'],
};

export const MULTI_WORD_KEYWORDS: Array<{ words: string[]; canonical: CanonicalKeyword }> = [
  { words: ['mandi', 'shulk'], canonical: 'mandi_fee' },
  { words: ['mandi', 'fee'], canonical: 'mandi_fee' },
  { words: ['mandi', 'tax'], canonical: 'mandi_fee' },
  { words: ['मंडी', 'शुल्क'], canonical: 'mandi_fee' },
  { words: ['de', 'diya'], canonical: 'gave' },
  { words: ['ke', 'hisaab', 'se'], canonical: 'per' },
  { words: ['hata', 'do'], canonical: 'remove' },
  { words: ['हटा', 'दो'], canonical: 'remove' },
  { words: ['mat', 'lagao'], canonical: 'remove' },
  { words: ['मत', 'लगाओ'], canonical: 'remove' },
  { words: ['kar', 'do'], canonical: 'set' },
  { words: ['rakh', 'do'], canonical: 'set' },
  { words: ['कर', 'दो'], canonical: 'set' },
  { words: ['रख', 'दो'], canonical: 'set' },
];

export const FILLER_WORDS = new Set<string>([
  'um',
  'uh',
  'matlab',
  'haan',
  'achha',
  'accha',
  'toh',
  'wo',
  'woh',
  'ye',
  'yeh',
  'हाँ',
  'तो',
  'मतलब',
  'अच्छा',
  'वो',
  'यह',
]);

export const LATIN_KEYWORD_ENTRIES: FuzzyLookupEntry<CanonicalKeyword>[] = [];
export const DEVANAGARI_KEYWORD_MAP = new Map<string, CanonicalKeyword>();

for (const [canonical, variants] of Object.entries(KEYWORD_LEXICON) as Array<
  [CanonicalKeyword, string[]]
>) {
  for (const v of variants) {
    if (v.includes(' ')) continue;
    const nfc = v.normalize('NFC').toLowerCase();
    if (/^[a-z]+$/.test(nfc)) {
      LATIN_KEYWORD_ENTRIES.push({
        rawKey: nfc,
        normKey: normaliseLatinSpelling(nfc),
        value: canonical,
      });
    } else {
      DEVANAGARI_KEYWORD_MAP.set(nfc, canonical);
    }
  }
}

export function buildCommodityMaps(commodities: CommodityDef[] = DEFAULT_COMMODITIES) {
  const latinEntries: FuzzyLookupEntry<string>[] = [];
  const devaMap = new Map<string, string>();

  for (const c of commodities) {
    const allTerms = [c.key, c.labelHi, c.labelEn, ...c.aliases];
    for (const term of allTerms) {
      const nfc = term.normalize('NFC').toLowerCase().trim();
      if (!nfc || nfc.includes(' ')) continue;
      if (/^[a-z]+$/.test(nfc)) {
        latinEntries.push({
          rawKey: nfc,
          normKey: normaliseLatinSpelling(nfc),
          value: c.key,
        });
      } else {
        devaMap.set(nfc, c.key);
      }
    }
  }

  return { latinEntries, devaMap };
}
