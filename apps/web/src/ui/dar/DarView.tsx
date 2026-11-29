import React, { useEffect, useState } from 'react';
import {
  getLockedBearer,
  type CommodityDef,
  type DeductionBasis,
  type DeductionHead,
  type RateCard,
  type RoundingMode,
  type Settings,
} from '@parchi/core';
import { api } from '../../api.js';

interface DarViewProps {
  rateCard: RateCard;
  commodities: CommodityDef[];
  settings: Settings;
  onRateCardSaved: (card: RateCard) => void;
}

export function DarView({ rateCard, commodities, settings, onRateCardSaved }: DarViewProps) {
  const [draft, setDraft] = useState<RateCard>(rateCard);
  const [versions, setVersions] = useState<Array<{ id: string; effectiveFrom: string; createdAt: string; rateCard: RateCard }>>([]);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  // New commodity override inputs
  const [ovCommodity, setOvCommodity] = useState(commodities[0]?.key ?? 'soyabean');
  const [ovHead, setOvHead] = useState(rateCard.heads[0]?.key ?? 'hamali');
  const [ovRateInput, setOvRateInput] = useState('');

  useEffect(() => {
    setDraft(rateCard);
  }, [rateCard]);

  useEffect(() => {
    api.getRateCardVersions().then((r) => setVersions(r.versions)).catch(() => {});
  }, [rateCard.id]);

  function updateHead(index: number, patch: Partial<DeductionHead>) {
    setDraft((prev) => ({
      ...prev,
      heads: prev.heads.map((h, i) => (i === index ? { ...h, ...patch } : h)),
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      const saved = await api.saveRateCard({
        mandiName: draft.mandiName,
        effectiveFrom: draft.effectiveFrom,
        rounding: draft.rounding,
        heads: draft.heads,
        commodityOverrides: draft.commodityOverrides,
      });
      onRateCardSaved(saved);
      setSavedMsg('Saved new rate-card version.');
    } finally {
      setSaving(false);
    }
  }

  function handleAddOverride() {
    const val = Number(ovRateInput);
    if (!Number.isFinite(val) || val < 0) return;
    const rateInt = Math.round(val * 100);
    setDraft((prev) => ({
      ...prev,
      commodityOverrides: {
        ...(prev.commodityOverrides ?? {}),
        [ovCommodity]: {
          ...(prev.commodityOverrides?.[ovCommodity] ?? {}),
          [ovHead]: { rate: rateInt, enabled: true },
        },
      },
    }));
    setOvRateInput('');
  }

  function removeOverride(comm: string, headKey: string) {
    setDraft((prev) => {
      const copy = { ...(prev.commodityOverrides ?? {}) };
      const byComm = { ...(copy[comm] ?? {}) };
      delete byComm[headKey];
      if (Object.keys(byComm).length === 0) delete copy[comm];
      else copy[comm] = byComm;
      return { ...prev, commodityOverrides: copy };
    });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-4)' }}>
      {/* Profile banner */}
      <div className="warnings-box is-stamp" role="status">
        {settings.profile === 'demo' ? (
          <strong>Demo dar-patra. Kanooni jaanch zaroori hai.</strong>
        ) : (
          <strong>MP Profile (धारा 37(4)): आढ़त केवल व्यापारी से लिया जाएगा, किसान से नहीं।</strong>
        )}
        <div className="label-en" style={{ marginTop: 'var(--gap-1)' }}>
          Seeded values and profiles are illustrative and not legal advice; verify with the local mandi samiti before real use.
        </div>
      </div>

      <form onSubmit={handleSave} className="panel">
        <div className="panel-header">
          <div>
            <span className="label-hi">दर-पत्र / Rate Card</span>
            <div className="label-en">दर बदलने से पुराने पर्ची नहीं बदलेंगे। (Past slips stay unchanged.)</div>
          </div>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? '…' : 'Save new version'}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-3)', marginBottom: 'var(--gap-3)' }}>
          <label>
            <div className="label-en">Mandi name</div>
            <input
              type="text"
              value={draft.mandiName}
              onChange={(e) => setDraft({ ...draft, mandiName: e.target.value })}
            />
          </label>
          <label>
            <div className="label-en">Effective from</div>
            <input
              type="date"
              value={draft.effectiveFrom}
              onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })}
            />
          </label>
          <label>
            <div className="label-en">Rounding</div>
            <select
              value={draft.rounding}
              onChange={(e) => setDraft({ ...draft, rounding: e.target.value as RoundingMode })}
            >
              <option value="nearest_rupee">Nearest rupee (half-up)</option>
              <option value="none">None (exact paise)</option>
            </select>
          </label>
        </div>

        <table className="ruled-table">
          <thead>
            <tr>
              <th>मद / Head</th>
              <th>आधार / Basis</th>
              <th>दर (₹ या %) / Rate</th>
              <th>देय किस पर / Bearer</th>
              <th>चालू / On</th>
            </tr>
          </thead>
          <tbody>
            {draft.heads.map((h, idx) => {
              const lock = getLockedBearer(settings.profile, h.key);
              const displayRate = h.rate / 100;
              return (
                <tr key={h.key}>
                  <td>
                    <div>{h.labelHi}</div>
                    <div className="label-en">{h.labelEn}</div>
                  </td>
                  <td>
                    <select
                      aria-label={`Basis for ${h.key}`}
                      value={h.basis}
                      onChange={(e) => updateHead(idx, { basis: e.target.value as DeductionBasis })}
                    >
                      <option value="per_quintal">Per quintal (₹/q)</option>
                      <option value="percent_of_gross">Percent of gross (%)</option>
                      <option value="per_bag">Per bag (₹/bori)</option>
                      <option value="flat">Flat (₹)</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="text"
                      inputMode="decimal"
                      className="inline-edit-input"
                      aria-label={`Rate for ${h.key}`}
                      value={displayRate}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n >= 0) {
                          updateHead(idx, { rate: Math.round(n * 100) });
                        }
                      }}
                    />
                  </td>
                  <td>
                    {lock ? (
                      <div>
                        <span className="mono">{lock.bearer}</span>{' '}
                        <span className="text-stamp" style={{ fontSize: 12 }}>
                          (locked: {lock.reasonEn})
                        </span>
                      </div>
                    ) : (
                      <select
                        aria-label={`Bearer for ${h.key}`}
                        value={h.bearer}
                        onChange={(e) =>
                          updateHead(idx, { bearer: e.target.value as 'farmer' | 'buyer' })
                        }
                      >
                        <option value="farmer">Farmer (किसान)</option>
                        <option value="buyer">Buyer (व्यापारी)</option>
                      </select>
                    )}
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Enable ${h.key}`}
                      checked={h.enabled}
                      onChange={(e) => updateHead(idx, { enabled: e.target.checked })}
                      style={{ width: 24, height: 24, minHeight: 24 }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {savedMsg && <p className="text-ok">{savedMsg}</p>}
      </form>

      {/* Per-commodity overrides */}
      <section className="panel" aria-label="Commodity overrides">
        <div className="panel-header">
          <span className="label-hi">फसल-वार विशेष दर / Commodity Overrides</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', marginBottom: 'var(--gap-3)', alignItems: 'flex-end' }}>
          <label>
            <div className="label-en">Commodity</div>
            <select value={ovCommodity} onChange={(e) => setOvCommodity(e.target.value)}>
              {commodities.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.labelHi} ({c.labelEn})
                </option>
              ))}
            </select>
          </label>
          <label>
            <div className="label-en">Head</div>
            <select value={ovHead} onChange={(e) => setOvHead(e.target.value)}>
              {draft.heads.map((h) => (
                <option key={h.key} value={h.key}>
                  {h.labelHi} ({h.labelEn})
                </option>
              ))}
            </select>
          </label>
          <label>
            <div className="label-en">Rate (₹ or %)</div>
            <input
              type="text"
              inputMode="decimal"
              value={ovRateInput}
              onChange={(e) => setOvRateInput(e.target.value)}
              placeholder="e.g. 10"
              style={{ width: 110 }}
            />
          </label>
          <button type="button" className="btn-secondary" onClick={handleAddOverride}>
            Add override
          </button>
        </div>

        <table className="ruled-table">
          <thead>
            <tr>
              <th>फसल / Commodity</th>
              <th>मद / Head</th>
              <th className="num">दर / Rate</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(draft.commodityOverrides ?? {}).flatMap(([comm, headsMap]) =>
              Object.entries(headsMap ?? {}).map(([hk, ov]) => (
                <tr key={`${comm}_${hk}`}>
                  <td>{comm}</td>
                  <td>{hk}</td>
                  <td className="num">{ov?.rate !== undefined ? (ov.rate / 100).toFixed(2) : '—'}</td>
                  <td className="num">
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => removeOverride(comm, hk)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </section>

      {/* Version history */}
      <section className="panel" aria-label="Rate card versions">
        <div className="panel-header">
          <span className="label-hi">संस्करण इतिहास / Version History</span>
        </div>
        <table className="ruled-table">
          <thead>
            <tr>
              <th>Effective From</th>
              <th>Mandi Name</th>
              <th>Rounding</th>
              <th>Created At</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id}>
                <td className="mono">{v.effectiveFrom}</td>
                <td>{v.rateCard.mandiName}</td>
                <td className="mono">{v.rateCard.rounding}</td>
                <td className="mono">{v.createdAt.slice(0, 19).replace('T', ' ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
