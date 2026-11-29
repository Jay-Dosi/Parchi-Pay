import { MULTIPLIER_WORDS, NUMBER_WORDS_0_99 } from './numberWords.js';

const WORD_BY_NUM = new Map<number, string>();
for (const entry of NUMBER_WORDS_0_99) {
  WORD_BY_NUM.set(entry.value, entry.devanagari[0] ?? entry.latin[0]!);
}

const SAU = MULTIPLIER_WORDS.find((m) => m.value === 100)!.devanagari[0]!;
const HAZAAR = MULTIPLIER_WORDS.find((m) => m.value === 1_000)!.devanagari[0]!;
const LAKH = MULTIPLIER_WORDS.find((m) => m.value === 100_000)!.devanagari[0]!;
const CRORE = MULTIPLIER_WORDS.find((m) => m.value === 10_000_000)!.devanagari[0]!;

/**
 * Convert an integer (0 .. 99,99,99,999) into Hindi words using the same
 * number table as the parser (for Sunao read-back).
 */
export function numberToHindiWords(n: number): string {
  const val = Math.trunc(Math.abs(n));
  if (val === 0) return WORD_BY_NUM.get(0)!;

  const parts: string[] = [];

  const crore = Math.floor(val / 10_000_000);
  let rem = val % 10_000_000;
  if (crore > 0) {
    parts.push(`${numberToHindiWords(crore)} ${CRORE}`);
  }

  const lakh = Math.floor(rem / 100_000);
  rem %= 100_000;
  if (lakh > 0) {
    parts.push(`${WORD_BY_NUM.get(lakh) ?? numberToHindiWords(lakh)} ${LAKH}`);
  }

  const hazaar = Math.floor(rem / 1_000);
  rem %= 1_000;
  if (hazaar > 0) {
    parts.push(`${WORD_BY_NUM.get(hazaar) ?? numberToHindiWords(hazaar)} ${HAZAAR}`);
  }

  const sau = Math.floor(rem / 100);
  rem %= 100;
  if (sau > 0) {
    parts.push(`${WORD_BY_NUM.get(sau)!} ${SAU}`);
  }

  if (rem > 0) {
    parts.push(WORD_BY_NUM.get(rem)!);
  }

  return (n < 0 ? 'ऋण ' : '') + parts.join(' ');
}

/**
 * Build the Sunao read-back sentence in Hindi for weight, bhav, and payable rupees.
 */
export function buildSunaoSpeech(grams: number, bhavPaise: number, payablePaise: number): string {
  const q = Math.floor(grams / 100_000);
  const kg = Math.round((grams % 100_000) / 1_000);
  const bhavRs = Math.round(bhavPaise / 100);
  const payRs = Math.floor(payablePaise / 100);
  const payPs = payablePaise % 100;

  const weightText =
    q > 0 && kg > 0
      ? `${numberToHindiWords(q)} क्विंटल ${numberToHindiWords(kg)} किलो`
      : q > 0
        ? `${numberToHindiWords(q)} क्विंटल`
        : `${numberToHindiWords(kg)} किलो`;

  const bhavText = `भाव ${numberToHindiWords(bhavRs)} रुपये`;
  const payText =
    payPs > 0
      ? `देने हैं ${numberToHindiWords(payRs)} रुपये ${numberToHindiWords(payPs)} पैसे`
      : `देने हैं ${numberToHindiWords(payRs)} रुपये`;

  return `तौल ${weightText}, ${bhavText}, ${payText}।`;
}
