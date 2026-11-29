import { formatUpiAmount } from './money.js';
import type { PayoutChunk, UpiSplitStrategy } from './types.js';

export function buildUpiLink(
  vpa: string,
  payeeName: string,
  amountPaise: number,
  slipNo: string,
): string {
  const pa = encodeURIComponent(vpa.trim());
  const pn = encodeURIComponent(payeeName.trim() || 'Farmer');
  const am = formatUpiAmount(amountPaise);
  const tn = encodeURIComponent(slipNo);
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
}

/**
 * Split payable paise into chunks <= capPaise using greedy or equal strategy.
 * Invariant: sum(chunks) === amountPaise, and every chunk <= capPaise.
 * UPI chunk amounts are whole rupees whenever amountPaise is a multiple of 100.
 */
export function splitPayout(
  amountPaise: number,
  capPaise: number,
  strategy: UpiSplitStrategy = 'greedy',
): number[] {
  if (!Number.isInteger(amountPaise) || !Number.isInteger(capPaise)) {
    throw new Error('splitPayout requires integer paise');
  }
  if (capPaise <= 0) {
    throw new Error('splitPayout capPaise must be positive');
  }
  if (amountPaise <= 0) {
    return [];
  }
  if (amountPaise <= capPaise) {
    return [amountPaise];
  }

  if (strategy === 'greedy') {
    const chunks: number[] = [];
    let remaining = amountPaise;
    // Align cap to whole rupees if amountPaise is whole rupees and cap >= 100
    const wholeCap = amountPaise % 100 === 0 && capPaise >= 100 ? Math.floor(capPaise / 100) * 100 : capPaise;
    while (remaining > wholeCap) {
      chunks.push(wholeCap);
      remaining -= wholeCap;
    }
    if (remaining > 0) {
      chunks.push(remaining);
    }
    return chunks;
  }

  // Equal strategy: keep chunks in whole rupees when amount is whole rupees
  if (amountPaise % 100 === 0 && capPaise >= 100) {
    const totalRupees = amountPaise / 100;
    const capRupees = Math.floor(capPaise / 100);
    const count = Math.ceil(totalRupees / capRupees);
    const baseRupees = Math.floor(totalRupees / count);
    const extraRupees = totalRupees % count;
    const chunks: number[] = [];
    for (let i = 0; i < count; i++) {
      const r = baseRupees + (i < extraRupees ? 1 : 0);
      chunks.push(r * 100);
    }
    return chunks;
  }

  // Fallback for non-whole-rupee amount (when rounding='none')
  const count = Math.ceil(amountPaise / capPaise);
  const basePaise = Math.floor(amountPaise / count);
  const extraPaise = amountPaise % count;
  const chunks: number[] = [];
  for (let i = 0; i < count; i++) {
    chunks.push(basePaise + (i < extraPaise ? 1 : 0));
  }
  return chunks;
}

export function buildPayoutChunks(
  upiPayablePaise: number,
  capPaise: number,
  strategy: UpiSplitStrategy,
  options: {
    idGenerator: (seq: number) => string;
    vpa?: string;
    payeeName?: string;
    slipNo?: string;
  },
): PayoutChunk[] {
  const amounts = splitPayout(upiPayablePaise, capPaise, strategy);
  return amounts.map((amountPaise, idx) => {
    const seq = idx + 1;
    const upiLink =
      options.vpa && options.slipNo
        ? buildUpiLink(options.vpa, options.payeeName ?? 'Farmer', amountPaise, options.slipNo)
        : undefined;
    return {
      id: options.idGenerator(seq),
      seq,
      amountPaise,
      channel: 'upi',
      status: 'pending',
      ...(upiLink ? { upiLink } : {}),
    };
  });
}
