import type { CommodityDef, DeductionHead, RateCard } from './types.js';

export const DEFAULT_COMMODITIES: CommodityDef[] = [
  { key: 'soyabean', labelHi: 'सोयाबीन', labelEn: 'Soyabean', aliases: ['soybean', 'soya', 'soyabeen'], sampleBhavPaise: 465000 },
  { key: 'gehu', labelHi: 'गेहूं', labelEn: 'Wheat', aliases: ['wheat', 'gehun', 'gehoon', 'gehu'], sampleBhavPaise: 255000 },
  { key: 'chana', labelHi: 'चना', labelEn: 'Gram', aliases: ['gram', 'chana', 'channa', 'dollar chana'], sampleBhavPaise: 580000 },
  { key: 'makka', labelHi: 'मक्का', labelEn: 'Maize', aliases: ['maize', 'corn', 'makka', 'makki'], sampleBhavPaise: 225000 },
  { key: 'lehsun', labelHi: 'लहसुन', labelEn: 'Garlic', aliases: ['garlic', 'lehsun', 'lahsun', 'lasun'], sampleBhavPaise: 950000 },
  { key: 'pyaz', labelHi: 'प्याज', labelEn: 'Onion', aliases: ['onion', 'pyaz', 'pyaaz', 'kanda'], sampleBhavPaise: 240000 },
  { key: 'masoor', labelHi: 'मसूर', labelEn: 'Lentil', aliases: ['lentil', 'masoor', 'masur'], sampleBhavPaise: 620000 },
  { key: 'sarson', labelHi: 'सरसों', labelEn: 'Mustard', aliases: ['mustard', 'sarson', 'sarso', 'rai'], sampleBhavPaise: 540000 },
  { key: 'tuar', labelHi: 'तुअर', labelEn: 'Pigeon pea', aliases: ['arhar', 'tuar', 'toor', 'tur'], sampleBhavPaise: 780000 },
  { key: 'moong', labelHi: 'मूंग', labelEn: 'Moong', aliases: ['moong', 'mung'], sampleBhavPaise: 740000 },
  { key: 'urad', labelHi: 'उड़द', labelEn: 'Urad', aliases: ['urad', 'udad'], sampleBhavPaise: 710000 },
];

export const DEFAULT_INDORE_RATE_CARD: RateCard = {
  id: 'rc_indore_sample_v1',
  mandiName: 'Indore (sample, editable)',
  effectiveFrom: '2026-11-01',
  rounding: 'nearest_rupee',
  heads: [
    {
      key: 'hamali',
      labelHi: 'हमाली',
      labelEn: 'Hamali',
      enabled: true,
      basis: 'per_quintal',
      rate: 800,
      bearer: 'farmer',
      order: 1,
    },
    {
      key: 'tulai',
      labelHi: 'तुलाई',
      labelEn: 'Tulai',
      enabled: true,
      basis: 'per_quintal',
      rate: 200,
      bearer: 'farmer',
      order: 2,
    },
    {
      key: 'aadhat',
      labelHi: 'आढ़त',
      labelEn: 'Aadhat',
      enabled: true,
      basis: 'percent_of_gross',
      rate: 100,
      bearer: 'farmer',
      order: 3,
    },
    {
      key: 'bardana',
      labelHi: 'बारदाना',
      labelEn: 'Bardana',
      enabled: true,
      basis: 'per_bag',
      rate: 0,
      bearer: 'farmer',
      order: 4,
    },
    {
      key: 'mandi_fee',
      labelHi: 'मंडी शुल्क',
      labelEn: 'Mandi Fee',
      enabled: false,
      basis: 'percent_of_gross',
      rate: 150,
      bearer: 'buyer',
      order: 5,
    },
  ],
  commodityOverrides: {},
};

export function resolveHeadForCommodity(
  head: DeductionHead,
  commodity: string,
  card: RateCard,
): DeductionHead {
  const override = card.commodityOverrides?.[commodity]?.[head.key];
  if (!override) return head;
  return {
    ...head,
    enabled: override.enabled ?? head.enabled,
    basis: override.basis ?? head.basis,
    rate: override.rate ?? head.rate,
    bearer: override.bearer ?? head.bearer,
  };
}
