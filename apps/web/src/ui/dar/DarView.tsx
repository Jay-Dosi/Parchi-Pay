import React, { useEffect, useRef, useState } from 'react';
import {
  getLockedBearer,
  mapDevanagariDigits,
  normaliseText,
  parseNumberPhraseAt,
  tokeniseWithSpans,
  type CommodityDef,
  type DeductionBasis,
  type DeductionHead,
  type RateCard,
  type RoundingMode,
  type Settings,
} from '@parchi/core';
import { api } from '../../api.js';
import { getDict } from '../../i18n/index.js';
import { checkSpeechSupport, createSpeechController } from '../../voice/speech.js';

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
  const [customName, setCustomName] = useState('');
  const [customBasis, setCustomBasis] = useState<DeductionBasis>('per_quintal');
  const [customRate, setCustomRate] = useState('');
  const [customBearer, setCustomBearer] = useState<'farmer' | 'buyer'>('farmer');
  const [customListening, setCustomListening] = useState(false);
  const [customVoiceError, setCustomVoiceError] = useState('');
  const speechSupport = checkSpeechSupport();
  const customSpeechRef = useRef<ReturnType<typeof createSpeechController> | null>(null);

  useEffect(() => {
    setDraft(rateCard);
  }, [rateCard]);

  useEffect(() => {
    api.getRateCardVersions().then((r) => setVersions(r.versions)).catch(() => {});
  }, [rateCard.id]);

  useEffect(() => {
    customSpeechRef.current = createSpeechController({
      lang: settings.speechLang,
      onInterim: (transcript, isFinal) => {
        if (!isFinal) return;
        const normalised = normaliseText(mapDevanagariDigits(transcript));
        setCustomName((prev) => {
          const stripped = normalised
            .replace(/[\d.]+/g, ' ')
            .replace(/(?:rupee|rupees|₹|rupaye|rupya|rupiya|percent|percentage|pratishat|प्रतिशत|quintal|quintals|q|क्विंटल|bag|bags|बोरी|kilo|kg|किलो|gram|grams|ग्राम|farmer|buyer|किसान|व्यापारी)/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          return stripped || prev;
        });

        if (/percent|percentage|प्रतिशत|pratishat|%/.test(normalised)) {
          setCustomBasis('percent_of_gross');
        } else if (/weight|वजन|wajan|nami|नमी|karda|करदा/.test(normalised)) {
          setCustomBasis(/bag|बोरी/.test(normalised) ? 'per_bag_weight' : 'percent_of_weight');
        } else if (/bag|bags|बोरी/.test(normalised)) {
          setCustomBasis(/gram|ग्राम|weight|वजन/.test(normalised) ? 'per_bag_weight' : 'per_bag');
        } else if (/quintal|क्विंटल|\bq\b/.test(normalised)) {
          setCustomBasis('per_quintal');
        } else {
          setCustomBasis('flat');
        }

        if (/buyer|व्यापारी|विक्रेता/.test(normalised)) setCustomBearer('buyer');
        if (/farmer|किसान/.test(normalised)) setCustomBearer('farmer');

        const tokens = tokeniseWithSpans(normalised);
        for (let i = 0; i < tokens.length; i++) {
          const parsed = parseNumberPhraseAt(tokens, i, true);
          if (!parsed) continue;
          let val = parsed.value;
          if (/percent|प्रतिशत|pratishat|%/.test(normalised)) {
            setCustomRate(String(val));
          } else if (/weight|वजन|gram|grams|ग्राम/.test(normalised) && /kilo|kg|किलो/.test(normalised)) {
            setCustomRate(String(val * 1000));
          } else if (/weight|वजन|gram|grams|ग्राम/.test(normalised)) {
            setCustomRate(String(val));
          } else {
            setCustomRate(String(val));
          }
          break;
        }
        setCustomVoiceError('');
      },
      onStateChange: setCustomListening,
      onError: (msg) => {
        setCustomListening(false);
        setCustomVoiceError(msg);
      },
    });
    return () => customSpeechRef.current?.stop();
  }, [settings.speechLang]);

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

  function handleAddCustomHead() {
    const name = customName.trim();
    const val = Number(customRate);
    if (!name || !Number.isFinite(val) || val < 0) return;

    const key =
      name
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 32) || `custom_${Date.now()}`;

    const rate =
      customBasis === 'percent_of_gross' || customBasis === 'percent_of_weight'
        ? Math.round(val * 100)
        : customBasis === 'flat_weight' || customBasis === 'per_bag_weight'
          ? Math.round(val)
          : Math.round(val * 100);

    setDraft((prev) => ({
      ...prev,
      heads: [
        ...prev.heads,
        {
          key,
          labelHi: name,
          labelEn: name,
          enabled: true,
          basis: customBasis,
          rate,
          bearer: customBearer,
          order: (prev.heads[prev.heads.length - 1]?.order ?? 0) + 1,
        },
      ],
    }));
    setCustomName('');
    setCustomRate('');
  }

  function toggleCustomSpeech() {
    setCustomVoiceError('');
    if (customListening) customSpeechRef.current?.stop();
    else customSpeechRef.current?.start();
  }

  return (
    <div className="dar-view">
      <div className="warnings-box is-stamp" role="status">
        <strong>{settings.profile === 'demo' ? dict.dar.demoBanner : dict.dar.mpBanner}</strong>
        <div className="label-en" style={{ marginTop: 'var(--gap-1)' }}>
          {dict.dar.legalNote}
        </div>
      </div>

      <form onSubmit={handleSave} className="panel dar-rate-panel">
        <div className="panel-header">
          <div>
            <span className="label-hi">{dict.dar.title}</span>
            <div className="label-en">{dict.dar.immutableNote}</div>
          </div>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? '…' : dict.dar.saveNewVersion}
          </button>
        </div>

        <div className="dar-rate-fields">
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

        <table className="ruled-table dar-mobile-table dar-rate-table">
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
              const displayRate =
                h.basis === 'percent_of_gross'
                  ? h.rate / 100
                  : h.basis === 'percent_of_weight'
                    ? h.rate / 100
                    : h.basis === 'per_bag_weight' || h.basis === 'flat_weight'
                      ? h.rate
                      : h.rate / 100;
              return (
                <tr key={h.key}>
                  <td className="dar-head-cell">
                    <div>{settings.uiLang === 'hi' ? h.labelHi : h.labelEn}</div>
                    <div className="label-en">{settings.uiLang === 'hi' ? h.labelEn : h.labelHi}</div>
                  </td>
                  <td data-label={dict.dar.colBasis}>
                    <select
                      aria-label={`Basis for ${h.key}`}
                      value={h.basis}
                      onChange={(e) => updateHead(idx, { basis: e.target.value as DeductionBasis })}
                    >
                      <option value="per_quintal">{dict.dar.basisQuintal}</option>
                      <option value="percent_of_gross">{dict.dar.basisPercent}</option>
                      <option value="per_bag">{dict.dar.basisBag}</option>
                      <option value="flat">{dict.dar.basisFlat}</option>
                      <option value="per_bag_weight">{dict.dar.basisBagWeight}</option>
                      <option value="percent_of_weight">{dict.dar.basisWeightPercent}</option>
                      <option value="flat_weight">{dict.dar.basisFlatWeight}</option>
                    </select>
                  </td>
                  <td data-label={dict.dar.colRate}>
                    <input
                      type="text"
                      inputMode="decimal"
                      className="inline-edit-input"
                      aria-label={`Rate for ${h.key}`}
                      value={displayRate}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n >= 0) {
                          const nextRate =
                            h.basis === 'percent_of_gross' || h.basis === 'percent_of_weight'
                              ? Math.round(n * 100)
                              : h.basis === 'per_bag_weight' || h.basis === 'flat_weight'
                                ? Math.round(n)
                                : Math.round(n * 100);
                          updateHead(idx, { rate: nextRate });
                        }
                      }}
                    />
                  </td>
                  <td data-label={dict.dar.colBearer}>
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
                  <td data-label={dict.dar.colOn}>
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

      <section className="panel" aria-label={dict.dar.customTitle}>
        <div className="panel-header">
          <div>
            <span className="label-hi">{dict.dar.customTitle}</span>
            <div className="label-en">{dict.dar.customVoiceHint}</div>
          </div>
        </div>
        <div className="dar-inline-fields">
          <label className="dar-custom-name-field">
            <div className="label-en">{dict.dar.customName}</div>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={dict.dar.customName}
            />
          </label>
          <label>
            <div className="label-en">{dict.dar.customBasis}</div>
            <select
              value={customBasis}
              onChange={(e) => setCustomBasis(e.target.value as DeductionBasis)}
            >
              <option value="per_quintal">{dict.dar.basisQuintal}</option>
              <option value="percent_of_gross">{dict.dar.basisPercent}</option>
              <option value="per_bag">{dict.dar.basisBag}</option>
              <option value="flat">{dict.dar.basisFlat}</option>
              <option value="per_bag_weight">{dict.dar.basisBagWeight}</option>
              <option value="percent_of_weight">{dict.dar.basisWeightPercent}</option>
              <option value="flat_weight">{dict.dar.basisFlatWeight}</option>
            </select>
          </label>
          <label>
            <div className="label-en">{dict.dar.customRate}</div>
            <input
              type="text"
              inputMode="decimal"
              value={customRate}
              onChange={(e) => setCustomRate(e.target.value)}
              placeholder="10"
              className="dar-compact-input"
            />
          </label>
          <label>
            <div className="label-en">{dict.dar.customBearer}</div>
            <select
              value={customBearer}
              onChange={(e) => setCustomBearer(e.target.value as 'farmer' | 'buyer')}
            >
              <option value="farmer">{dict.dar.bearerFarmer}</option>
              <option value="buyer">{dict.dar.bearerBuyer}</option>
            </select>
          </label>
          <button
            type="button"
            className={customListening ? 'btn-primary' : 'btn-secondary'}
            onClick={toggleCustomSpeech}
            disabled={!speechSupport.supported}
          >
            {customListening ? dict.dar.customListening : dict.dar.customMic}
          </button>
          <button type="button" className="btn-secondary" onClick={handleAddCustomHead}>
            {dict.dar.customAdd}
          </button>
        </div>
        {customVoiceError && <p className="text-error">{customVoiceError}</p>}
      </section>

      <section className="panel" aria-label={dict.dar.overridesTitle}>
        <div className="panel-header">
          <span className="label-hi">{dict.dar.overridesTitle}</span>
        </div>
        <div className="dar-inline-fields dar-override-fields">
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
              className="dar-compact-input"
            />
          </label>
          <button type="button" className="btn-secondary" onClick={handleAddOverride}>
            {dict.dar.addOverride}
          </button>
        </div>

        <table className="ruled-table dar-mobile-table">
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
                  <td data-label={dict.dar.commodity}>{comm}</td>
                  <td data-label={dict.dar.head}>{hk}</td>
                  <td className="num" data-label={dict.dar.rateLabel}>{ov?.rate !== undefined ? (ov.rate / 100).toFixed(2) : '—'}</td>
                  <td className="num" data-label={dict.common.remove}>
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
        <table className="ruled-table dar-mobile-table">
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
                <td className="mono" data-label={dict.dar.effectiveFrom}>{v.effectiveFrom}</td>
                <td data-label={dict.dar.mandiName}>{v.rateCard.mandiName}</td>
                <td className="mono" data-label={dict.dar.rounding}>{v.rateCard.rounding}</td>
                <td className="mono" data-label={dict.dar.createdAt}>{v.createdAt.slice(0, 19).replace('T', ' ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
