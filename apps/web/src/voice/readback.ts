import { buildSunaoSpeech } from '@parchi/core';

export function isReadbackSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function speakCheckFigures(grams: number, bhavPaise: number, payablePaise: number): void {
  if (!isReadbackSupported()) return;
  const sentence = buildSunaoSpeech(grams, bhavPaise, payablePaise);
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(sentence);
  utt.lang = 'hi-IN';
  utt.rate = 0.95;
  window.speechSynthesis.speak(utt);
}

export function speakPrompt(sentence: string, lang: 'hi-IN' | 'en-IN'): void {
  if (!isReadbackSupported()) return;
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(sentence);
  utt.lang = lang;
  utt.rate = 0.95;
  window.speechSynthesis.speak(utt);
}
