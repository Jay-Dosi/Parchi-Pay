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
import { getDict } from '../../i18n/index.js';

interface DarViewProps {
  rateCard: RateCard;
  commodities: CommodityDef[];
  settings: Settings;
  onRateCardSaved: (card: RateCard) => void;
}

export function DarView({ rateCard, commodities, settings, onRateCardSaved }: DarViewProps) {
  const dict = getDict(settings.uiLang);
  const [draft, setDraft] = useState<RateCard>(rateCard);
  const [versions, setVersions] = useState<Array<{ id: string; effectiveFrom: string; createdAt: string; rateCard: RateCard }>>([]);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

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
      setSavedMsg(dict.dar.savedMsg);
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
      <div className="warnings-box is-stamp" role="status">
        <strong>{settings.profile === 'demo' ? dict.dar.demoBanner : dict.dar.mpBanner}</strong>
        <div className="label-en" style={{ marginTop: 'var(--gap-1)' }}>
          {dict.dar.legalNote}
        </div>
      </div>

      <form onSubmit={handleSave} className="panel">
        <div className="panel-header">
          <div>
            <span className="label-hi">{dict.dar.title}</span>
            <div className="label-en">{dict.dar.immutableNote}</div>
          </div>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? '…' : dict.dar.saveNewVersion}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-3)', marginBottom: 'var(--gap-3)' }}>
          <label>
            <div className="label-en">{dict.dar.mandiName}</div>
            <input
              type="text"
              value={draft.mandiName}
              onChange={(e) => setDraft({ ...draft, mandiName: e.target.value })}
            />
          </label>
          <label>
            <div className="label-en">{dict.dar.effectiveFrom}</div>
            <input
              type="date"
              value={draft.effectiveFrom}
              onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })}
            />
          </label>
          <label>
            <div className="label-en">{dict.dar.rounding}</div>
            <select
              value={draft.rounding}
              onChange={(e) => setDraft({ ...draft, rounding: e.target.value as RoundingMode })}
            >
              <option value="nearest_rupee">{dict.dar.roundingNearest}</option>
              <option value="none">{dict.dar.roundingNone}</option>
            </select>
          </label>
        </div>

        <table className="ruled-table">
          <thead>
            <tr>
              <th>{dict.dar.colHead}</th>
              <th>{dict.dar.colBasis}</th>
              <th>{dict.dar.colRate}</th>
              <th>{dict.dar.colBearer}</th>
              <th>{dict.dar.colOn}</th>
            </tr>
          </thead>
          <tbody>
            {draft.heads.map((h, idx) => {
              const lock = getLockedBearer(settings.profile, h.key);
              const displayRate = h.rate / 100;
              return (
                <tr key={h.key}>
                  <td>
                    <div>{settings.uiLang === 'hi' ? h.labelHi : h.labelEn}</div>
                    <div className="label-en">{settings.uiLang === 'hi' ? h.labelEn : h.labelHi}</div>
                  </td>
                  <td>
                    <select
                      aria-label={`Basis for ${h.key}`}
                      value={h.basis}
                      onChange={(e) => updateHead(idx, { basis: e.target.value as DeductionBasis })}
                    >
                      <option value="per_quintal">{dict.dar.basisQuintal}</option>
                      <option value="percent_of_gross">{dict.dar.basisPercent}</option>
                      <option value="per_bag">{dict.dar.basisBag}</option>
                      <option value="flat">{dict.dar.basisFlat}</option>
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
                        <span className="mono">{lock.bearer === 'buyer' ? dict.dar.bearerBuyer : dict.dar.bearerFarmer}</span>{' '}
                        <span className="text-stamp" style={{ fontSize: 12 }}>
                          ({dict.dar.lockedPrefix} {settings.uiLang === 'hi' ? lock.reasonHi : lock.reasonEn})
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
                        <option value="farmer">{dict.dar.bearerFarmer}</option>
                        <option value="buyer">{dict.dar.bearerBuyer}</option>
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

      <section className="panel" aria-label={dict.dar.overridesTitle}>
        <div className="panel-header">
          <span className="label-hi">{dict.dar.overridesTitle}</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', marginBottom: 'var(--gap-3)', alignItems: 'flex-end' }}>
          <label>
            <div className="label-en">{dict.dar.commodity}</div>
            <select value={ovCommodity} onChange={(e) => setOvCommodity(e.target.value)}>
              {commodities.map((c) => (
                <option key={c.key} value={c.key}>
                  {settings.uiLang === 'hi' ? `${c.labelHi} (${c.labelEn})` : c.labelEn}
                </option>
              ))}
            </select>
          </label>
          <label>
            <div className="label-en">{dict.dar.head}</div>
            <select value={ovHead} onChange={(e) => setOvHead(e.target.value)}>
              {draft.heads.map((h) => (
                <option key={h.key} value={h.key}>
                  {settings.uiLang === 'hi' ? `${h.labelHi} (${h.labelEn})` : h.labelEn}
                </option>
              ))}
            </select>
          </label>
          <label>
            <div className="label-en">{dict.dar.rateLabel}</div>
            <input
              type="text"
              inputMode="decimal"
              value={ovRateInput}
              onChange={(e) => setOvRateInput(e.target.value)}
              placeholder="10"
              style={{ width: 110 }}
            />
          </label>
          <button type="button" className="btn-secondary" onClick={handleAddOverride}>
            {dict.dar.addOverride}
          </button>
        </div>

        <table className="ruled-table">
          <thead>
            <tr>
              <th>{dict.dar.commodity}</th>
              <th>{dict.dar.head}</th>
              <th className="num">{dict.dar.rateLabel}</th>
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
                      {dict.common.remove}
                    </button>
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </section>

      <section className="panel" aria-label={dict.dar.historyTitle}>
        <div className="panel-header">
          <span className="label-hi">{dict.dar.historyTitle}</span>
        </div>
        <table className="ruled-table">
          <thead>
            <tr>
              <th>{dict.dar.effectiveFrom}</th>
              <th>{dict.dar.mandiName}</th>
              <th>{dict.dar.rounding}</th>
              <th>{dict.dar.createdAt}</th>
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
