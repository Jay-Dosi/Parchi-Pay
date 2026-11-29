import { createHash } from 'node:crypto';
import { canonicalJson, settlementVerifyPayload, type Settlement } from '@parchi/core';

/**
 * Compute first 8 hex characters of SHA-256 over canonical JSON
 * of the settlement's immutable fields using Node crypto.
 */
export function computeVerifyCode(settlement: Settlement): string {
  const payload = canonicalJson(settlementVerifyPayload(settlement));
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 8).toUpperCase();
}
