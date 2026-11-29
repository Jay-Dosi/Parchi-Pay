import { EN_DICT } from './en.js';
import { HI_DICT, type Dict } from './hi.js';

export type { Dict };

export function getDict(lang: 'hi' | 'en'): Dict {
  return lang === 'en' ? EN_DICT : HI_DICT;
}
