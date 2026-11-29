import React, { useState } from 'react';
import {
  formatINR,
  formatWeightQuintals,
  gramsToQuintalKilo,
  type CommodityDef,
  type DeductionOverrideInput,
  type Farmer,
  type ParsedDeal,
  type ProfileId,
  type Settlement,
  type ValueSource,
} from '@parchi/core';
import type { Dict } from '../../i18n/index.js';

export interface ReviewDraftOverrides {
  farmerId?: string;
  farmerSource?: ValueSource;
  commodity?: string;
  commoditySource?: ValueSource;
  grams?: number;
  weightSource?: ValueSource;
  bhavPaise?: number;
  bhavSource?: ValueSource;
  bags?: number;
  cashPaise?: number;
  cashSource?: ValueSource;
  deductionOverrides: Record<string, DeductionOverrideInput>;
}

interface ReviewTableProps {
  dict: Dict;
  uiLang: 'hi' | 'en';
  profile: ProfileId;
  parsed: ParsedDeal | null;
  settlement: Settlement | null;
  farmers: Farmer[];
  commodities: CommodityDef[];
  selectedFarmer?: Farmer;
  commodityKey?: string;
  grams?: number;
  bhavPaise?: number;
  bags?: number;
  cashPaise: number;
  sources: {
    farmer?: ValueSource;
    commodity?: ValueSource;
    weight?: ValueSource;
    bhav?: ValueSource;
    cash?: ValueSource;
  };
  onEditFarmer: (farmerId: string) => void;
  onEditCommodity: (commodity: string) => void;
  onEditWeight: (grams: number) => void;
  onEditBhav: (bhavPaise: number) => void;
  onEditBags: (bags: number) => void;
  onEditCash: (cashPaise: number) => void;
  onEditDeductionRate: (key: string, rate: number) => void;
  onToggleDeductionRemoved: (key: string, removed: boolean) => void;
}

function sourceLabel(src: ValueSource | undefined, dict: Dict): string {
  if (!src) return '';
  switch (src) {
    case 'voice':
      return `[${dict.aaj.srcVoice}]`;
    case 'rate_card':
      return `[${dict.aaj.srcRateCard}]`;
    case 'manual':
      return `[${dict.aaj.srcManual}]`;
    case 'ai':
      return `[${dict.aaj.srcAi}]`;
  }
}

export const ReviewTable = React.memo(function ReviewTable({
  dict,
  uiLang,
  profile,
  parsed,
  settlement,
  farmers,
  commodities,
  selectedFarmer,
  commodityKey,
  grams,
  bhavPaise,
  bags,
  cashPaise,
  sources,
  onEditFarmer,
  onEditCommodity,
  onEditWeight,
  onEditBhav,
  onEditBags,
  onEditCash,
  onEditDeductionRate,
  onToggleDeductionRemoved,
}: ReviewTableProps) {
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');

  const missingFarmer = !selectedFarmer;
  const missingComm = !commodityKey;
  const missingWeight = !grams || grams <= 0;
  const missingBhav = !bhavPaise || bhavPaise <= 0;

  const bagFlag = settlement?.flags?.some((f) => f.startsWith('bag_count_needed:'));
  const weightAmbiguity = parsed?.ambiguities.find((a) => a.field === 'weight');

  const startEdit = (field: string, initial: string) => {
    setEditingField(field);
    setEditVal(initial);
  };

  const commitWeight = () => {
    const num = Number(editVal.replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) {
      onEditWeight(Math.round(num * 100_000));
    }
    setEditingField(null);
  };

  const commitBhav = () => {
    const num = Number(editVal.replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) {
      onEditBhav(Math.round(num * 100));
    }
    setEditingField(null);
  };

  const commitCash = () => {
    const num = Number(editVal.replace(/,/g, ''));
    if (Number.isFinite(num) && num >= 0) {
      onEditCash(Math.round(num * 100));
    }
    setEditingField(null);
  };

  const commitBags = () => {
    const num = Math.round(Number(editVal.replace(/,/g, '')));
    if (Number.isFinite(num) && num >= 0) {
      onEditBags(num);
    }
    setEditingField(null);
  };

  const commitDeduction = (key: string) => {
    const num = Number(editVal.replace(/,/g, ''));
    if (Number.isFinite(num) && num >= 0) {
      onEditDeductionRate(key, Math.round(num * 100));
    }
    setEditingField(null);
  };

  const qk = grams ? gramsToQuintalKilo(grams) : null;
  const commObj = commodities.find((c) => c.key === commodityKey);

  return (
    <table className="ruled-table" aria-live="polite">
      <thead>
        <tr>
          <th>{dict.aaj.colItem}</th>
          <th>{dict.aaj.colDetails}</th>
          <th className="num">{dict.aaj.colAmount}</th>
        </tr>
      </thead>
      <tbody>
        {/* Farmer */}
        <tr className={missingFarmer ? 'row-missing' : ''}>
          <td>{dict.aaj.farmer}</td>
          <td colSpan={2} className="num">
            {editingField === 'farmer' ? (
              <select
                aria-label={dict.aaj.farmer}
                value={selectedFarmer?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) onEditFarmer(e.target.value);
                  setEditingField(null);
                }}
                onBlur={() => setEditingField(null)}
                autoFocus
              >
                <option value="">{dict.aaj.selectFarmer}</option>
                {farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {uiLang === 'hi' ? f.nameHi || f.nameEn : f.nameEn || f.nameHi} ({f.village})
                  </option>
                ))}
              </select>
            ) : (
              <button
                type="button"
                className="inline-edit-btn"
                onClick={() => setEditingField('farmer')}
              >
                {selectedFarmer ? (
                  <span>
                    {uiLang === 'hi'
                      ? selectedFarmer.nameHi || selectedFarmer.nameEn
                      : selectedFarmer.nameEn || selectedFarmer.nameHi}
                    {selectedFarmer.village ? `, ${selectedFarmer.village}` : ''}{' '}
                    <span className="source-tag">{sourceLabel(sources.farmer, dict)}</span>
                  </span>
                ) : (
                  <span className="text-stamp">{dict.aaj.missingFarmer}</span>
                )}
              </button>
            )}
          </td>
        </tr>

        {/* Maal (commodity + weight) */}
        <tr className={missingComm || missingWeight ? 'row-missing' : ''}>
          <td>{dict.aaj.produce}</td>
          <td>
            {editingField === 'commodity' ? (
              <select
                aria-label={dict.aaj.produce}
                value={commodityKey ?? ''}
                onChange={(e) => {
                  if (e.target.value) onEditCommodity(e.target.value);
                  setEditingField(null);
                }}
                onBlur={() => setEditingField(null)}
                autoFocus
              >
                <option value="">{dict.aaj.selectCommodity}</option>
                {commodities.map((c) => (
                  <option key={c.key} value={c.key}>
                    {uiLang === 'hi' ? `${c.labelHi} / ${c.labelEn}` : c.labelEn}
                  </option>
                ))}
              </select>
            ) : (
              <button
                type="button"
                className="inline-edit-btn"
                style={{ justifyContent: 'flex-start' }}
                onClick={() => setEditingField('commodity')}
              >
                {commObj ? (
                  <span>
                    {uiLang === 'hi' ? `${commObj.labelHi} (${commObj.labelEn})` : commObj.labelEn}{' '}
                    <span className="source-tag">{sourceLabel(sources.commodity, dict)}</span>
                  </span>
                ) : (
                  <span className="text-stamp">{dict.aaj.missingCommodity}</span>
                )}
              </button>
            )}
          </td>
          <td className="num">
            {editingField === 'weight' ? (
              <input
                type="text"
                inputMode="decimal"
                className="inline-edit-input"
                aria-label="Weight in quintals"
                value={editVal}
                onChange={(e) => setEditVal(e.target.value)}
                onBlur={commitWeight}
                onKeyDown={(e) => e.key === 'Enter' && commitWeight()}
                autoFocus
              />
            ) : (
              <button
                type="button"
                className="inline-edit-btn"
                onClick={() =>
                  startEdit('weight', grams ? String(grams / 100_000) : '')
                }
              >
                {grams && qk ? (
                  <span className="mono">
                    {formatWeightQuintals(grams)}{' '}
                    <span className="source-tag">{sourceLabel(sources.weight, dict)}</span>
                  </span>
                ) : (
                  <span className="text-stamp">
                    {weightAmbiguity
                      ? uiLang === 'hi'
                        ? weightAmbiguity.messageHi
                        : weightAmbiguity.messageEn
                      : dict.aaj.missingWeight}
                  </span>
                )}
              </button>
            )}
          </td>
        </tr>

        {/* Bhav */}
        <tr className={missingBhav ? 'row-missing' : ''}>
          <td>{dict.aaj.rate}</td>
          <td>
            <span className="source-tag">{sourceLabel(sources.bhav, dict)}</span>
          </td>
          <td className="num">
            {editingField === 'bhav' ? (
              <input
                type="text"
                inputMode="decimal"
                className="inline-edit-input"
                aria-label={dict.aaj.rate}
                value={editVal}
                onChange={(e) => setEditVal(e.target.value)}
                onBlur={commitBhav}
                onKeyDown={(e) => e.key === 'Enter' && commitBhav()}
                autoFocus
              />
            ) : (
              <button
                type="button"
                className="inline-edit-btn"
                onClick={() =>
                  startEdit('bhav', bhavPaise ? String(bhavPaise / 100) : '')
                }
              >
                {bhavPaise ? (
                  <span className="mono">{formatINR(bhavPaise)} /q</span>
                ) : (
                  <span className="text-stamp">{dict.aaj.missingBhav}</span>
                )}
              </button>
            )}
          </td>
        </tr>

        {/* Kul rakam (Gross) */}
        <tr className="row-subtotal">
          <td colSpan={2}>{dict.aaj.gross}</td>
          <td className="num">
            {settlement ? formatINR(settlement.lines.gross, { showSymbol: false }) : '—'}
          </td>
        </tr>

        {/* Deductions */}
        {settlement?.lines.deductions.map((d) => (
          <tr key={d.key} className={d.key === 'bardana' && bagFlag ? 'row-missing' : ''}>
            <td>
              {uiLang === 'hi' ? (
                <>
                  {d.labelHi} <span className="label-en">{d.labelEn}</span>
                </>
              ) : (
                d.labelEn
              )}
              {d.key === 'bardana' && (
                <span style={{ marginLeft: 'var(--gap-2)' }}>
                  {editingField === 'bags' ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      className="inline-edit-input"
                      style={{ width: 72 }}
                      value={editVal}
                      onChange={(e) => setEditVal(e.target.value)}
                      onBlur={commitBags}
                      onKeyDown={(e) => e.key === 'Enter' && commitBags()}
                      autoFocus
                    />
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      style={{ minHeight: 32, padding: '2px 8px', fontSize: 12 }}
                      onClick={() => startEdit('bags', bags !== undefined ? String(bags) : '')}
                    >
                      {bags !== undefined ? `${bags} ${dict.aaj.bagsUnit}` : dict.aaj.bagCountNeeded}
                    </button>
                  )}
                </span>
              )}
            </td>
            <td>
              {editingField === `ded_${d.key}` ? (
                <input
                  type="text"
                  inputMode="decimal"
                  className="inline-edit-input"
                  value={editVal}
                  onChange={(e) => setEditVal(e.target.value)}
                  onBlur={() => commitDeduction(d.key)}
                  onKeyDown={(e) => e.key === 'Enter' && commitDeduction(d.key)}
                  autoFocus
                />
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--gap-1)' }}>
                  <button
                    type="button"
                    className="inline-edit-btn"
                    style={{ width: 'auto', justifyContent: 'flex-start' }}
                    onClick={() => startEdit(`ded_${d.key}`, String(d.rate / 100))}
                  >
                    <span className="mono">{d.basisText}</span>{' '}
                    <span className="source-tag">{sourceLabel(d.source, dict)}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    style={{ minHeight: 32, padding: '0 6px', fontSize: 12 }}
                    title="Remove head"
                    onClick={() => onToggleDeductionRemoved(d.key, true)}
                  >
                    ×
                  </button>
                </span>
              )}
            </td>
            <td className="num">-{formatINR(d.amount, { showSymbol: false })}</td>
          </tr>
        ))}

        {/* Buyer-borne charges info (e.g. MP aadhat) */}
        {settlement?.lines.buyerCharges.map((bc) => (
          <tr key={`buyer_${bc.key}`}>
            <td>
              {uiLang === 'hi' ? bc.labelHi : bc.labelEn}{' '}
              <span className="label-en">({dict.slip.mpBuyerInfo})</span>
            </td>
            <td>
              <span className="mono">{bc.basisText}</span>
            </td>
            <td className="num text-muted">{formatINR(bc.amount, { showSymbol: false })}</td>
          </tr>
        ))}

        {profile === 'mp' && parsed?.deductions.aadhat && (
          <tr>
            <td colSpan={3} className="text-stamp" style={{ fontSize: 13 }}>
              {dict.slip.mpAadhatNote}
            </td>
          </tr>
        )}

        {/* Kul katauti */}
        <tr className="row-subtotal">
          <td colSpan={2}>{dict.aaj.totalDeductions}</td>
          <td className="num">
            {settlement ? `-${formatINR(settlement.lines.totalDeductions, { showSymbol: false })}` : '—'}
          </td>
        </tr>

        {/* Net */}
        <tr>
          <td colSpan={2}>{dict.aaj.net}</td>
          <td className="num">
            {settlement ? formatINR(settlement.lines.net, { showSymbol: false }) : '—'}
          </td>
        </tr>

        {/* Nagad diya */}
        <tr>
          <td>{dict.aaj.cashPaid}</td>
          <td>
            <span className="source-tag">{cashPaise > 0 ? sourceLabel(sources.cash, dict) : ''}</span>
          </td>
          <td className="num">
            {editingField === 'cash' ? (
              <input
                type="text"
                inputMode="decimal"
                className="inline-edit-input"
                aria-label={dict.aaj.cashPaid}
                value={editVal}
                onChange={(e) => setEditVal(e.target.value)}
                onBlur={commitCash}
                onKeyDown={(e) => e.key === 'Enter' && commitCash()}
                autoFocus
              />
            ) : (
              <button
                type="button"
                className="inline-edit-btn"
                onClick={() => startEdit('cash', String(cashPaise / 100))}
              >
                <span className="mono">-{formatINR(cashPaise, { showSymbol: false })}</span>
              </button>
            )}
          </td>
        </tr>

        {/* Baaki */}
        <tr>
          <td colSpan={2}>{dict.aaj.balance}</td>
          <td className="num">
            {settlement ? formatINR(settlement.lines.balance, { showSymbol: false }) : '—'}
          </td>
        </tr>

        {/* Round-off */}
        <tr>
          <td colSpan={2}>{dict.aaj.roundOff}</td>
          <td className="num">
            {settlement
              ? `${settlement.lines.roundOff > 0 ? '+' : ''}${formatINR(settlement.lines.roundOff, { showSymbol: false })}`
              : '—'}
          </td>
        </tr>

        {/* UPI dena (Payable) */}
        <tr className="row-total">
          <td colSpan={2}>{dict.aaj.upiPayable}</td>
          <td className="num">{settlement ? formatINR(settlement.lines.payable) : '—'}</td>
        </tr>
      </tbody>
    </table>
  );
});
