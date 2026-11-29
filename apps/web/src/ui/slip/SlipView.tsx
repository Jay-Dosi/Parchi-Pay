import React, { useEffect, useRef, useState } from 'react';
import {
  formatINR,
  formatWeightHi,
  formatWeightQuintals,
  type CommodityDef,
  type Farmer,
  type Settlement,
  type Settings,
} from '@parchi/core';
import { api } from '../../api.js';
import { getDict } from '../../i18n/index.js';
import { PrintIcon, ShareIcon } from '../components/Icons.js';

interface SlipViewProps {
  settlement: Settlement;
  farmer?: Farmer;
  commodities: CommodityDef[];
  settings: Settings;
  isReprint?: boolean;
  previousCarryForwardPaise?: number;
  onVoided: (s: Settlement) => void;
  onReissue: (s: Settlement) => void;
  onNextSlip: () => void;
}

export function SlipView({
  settlement,
  farmer,
  commodities,
  settings,
  isReprint = false,
  previousCarryForwardPaise = 0,
  onVoided,
  onReissue,
  onNextSlip,
}: SlipViewProps) {
  const dict = getDict(settings.uiLang);
  const slipRef = useRef<HTMLDivElement>(null);
  const [verifyQrUrl, setVerifyQrUrl] = useState<string>('');
  const [voidingOpen, setVoidingOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [busyVoid, setBusyVoid] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);

  // Lazy-load Noto Serif Devanagari only when slip mounts
  useEffect(() => {
    void import('@fontsource/noto-serif-devanagari/600.css');
  }, []);

  // Lazy-load QR code for verify link
  useEffect(() => {
    let cancelled = false;
    const verifyUrl = `${window.location.origin}/#/verify?slipNo=${encodeURIComponent(settlement.slipNo)}&code=${encodeURIComponent(settlement.verifyCode)}`;
    import('qrcode')
      .then((QRCode) => QRCode.toDataURL(verifyUrl, { width: 96, margin: 1 }))
      .then((url) => {
        if (!cancelled) setVerifyQrUrl(url);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [settlement.slipNo, settlement.verifyCode]);

  const comm = commodities.find((c) => c.key === settlement.commodity);
  const commodityLabel = comm ? `${comm.labelHi} / ${comm.labelEn}` : settlement.commodity;
  const farmerLabel = farmer
    ? `${farmer.nameHi || farmer.nameEn}${farmer.village ? `, ${farmer.village}` : ''}`
    : settlement.farmerId;

  const [y, m, d] = settlement.mandiDate.split('-');
  const displayDate = y && m && d ? `${d}-${m}-${y}` : settlement.mandiDate;

  async function handleVoidSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!voidReason.trim()) return;
    setBusyVoid(true);
    try {
      const updated = await api.voidSettlement(settlement.id, voidReason.trim());
      setVoidingOpen(false);
      onVoided(updated);
    } finally {
      setBusyVoid(false);
    }
  }

  async function handleSharePng() {
    if (!slipRef.current) return;
    setShareBusy(true);
    try {
      const { toPng } = await import('html-to-image');
      const dataUrl = await toPng(slipRef.current, { pixelRatio: 2 });
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], `${settlement.slipNo}.png`, { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: settlement.slipNo });
      } else {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `${settlement.slipNo}.png`;
        a.click();
      }
    } finally {
      setShareBusy(false);
    }
  }

  function handleWhatsAppUrl(): string {
    const lines = [
      `${settings.firmNameHi} (${settlement.slipNo})`,
      `दिनांक: ${displayDate}`,
      `किसान: ${farmerLabel}`,
      `माल: ${commodityLabel} · ${formatWeightHi(settlement.inputs.grams)}`,
      `भाव: ${formatINR(settlement.inputs.bhavPaisePerQuintal)}/q`,
      `कुल रकम: ${formatINR(settlement.lines.gross)}`,
      `कुल कटौती: -${formatINR(settlement.lines.totalDeductions)}`,
      `शुद्ध देय: ${formatINR(settlement.lines.net)}`,
      `नकद दिया: -${formatINR(settlement.lines.cashPaid)}`,
      `देय (Payable): ${formatINR(settlement.lines.payable)}`,
      `Verify: ${settlement.slipNo} / ${settlement.verifyCode}`,
    ].join('\n');
    const phoneDigits = (farmer?.phone ?? '').replace(/\D/g, '');
    const waPhone = phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits;
    return waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(lines)}`
      : `https://wa.me/?text=${encodeURIComponent(lines)}`;
  }

  return (
    <div>
      <div className="slip-sheet" ref={slipRef}>
        {settlement.status === 'void' && (
          <div className="slip-stamp-void">{dict.slip.voidStamp}</div>
        )}

        {isReprint && (
          <div className="slip-duplicate-banner">{dict.slip.duplicate}</div>
        )}

        {settlement.supersedes && (
          <div className="label-en" style={{ marginBottom: 'var(--gap-1)' }}>
            Supersedes: {settlement.supersedes}
          </div>
        )}

        <div className="slip-header-grid">
          <div>
            <div className="slip-firm-heading">{settings.firmNameHi}</div>
            <div className="label-en">{settings.firmNameEn}</div>
          </div>
          <div className="num">
            <div>प्रो. {settings.proprietor}</div>
            <div className="label-en">लाइसेंस नं. {settings.licenceNo}</div>
          </div>
        </div>

        <div className="label-en" style={{ marginBottom: 'var(--gap-2)' }}>
          {settings.mandiNameHi} / {settings.mandiNameEn}
        </div>

        <div className="slip-header-grid">
          <div>
            <span className="label-en">पर्ची नं. / Slip No. </span>
            <strong className="mono">{settlement.slipNo}</strong>
          </div>
          <div>
            <span className="label-en">दिनांक / Date </span>
            <strong className="mono">{displayDate}</strong>
          </div>
        </div>

        <div style={{ marginBottom: 'var(--gap-2)' }}>
          <div>
            <span className="label-en">किसान / Farmer: </span>
            <strong>{farmerLabel}</strong>
          </div>
          <div>
            <span className="label-en">माल / Produce: </span>
            <strong>{commodityLabel}</strong> ·{' '}
            <span className="label-en">तौल / Weight: </span>
            <strong className="mono">{formatWeightHi(settlement.inputs.grams)}</strong>
          </div>
        </div>

        <table className="ruled-table">
          <thead>
            <tr>
              <th>विवरण / Particulars</th>
              <th>दर / Rate</th>
              <th className="num">राशि / Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>भाव / Gross</td>
              <td className="mono">
                {formatINR(settlement.inputs.bhavPaisePerQuintal, { showSymbol: false })} ×{' '}
                {formatWeightQuintals(settlement.inputs.grams)}
              </td>
              <td className="num">{formatINR(settlement.lines.gross, { showSymbol: false })}</td>
            </tr>

            {settlement.lines.deductions.map((d) => (
              <tr key={d.key}>
                <td>
                  {d.labelHi} / {d.labelEn}
                </td>
                <td className="mono">{d.basisText}</td>
                <td className="num">-{formatINR(d.amount, { showSymbol: false })}</td>
              </tr>
            ))}

            <tr className="row-subtotal">
              <td colSpan={2}>कुल कटौती / Total deductions</td>
              <td className="num">
                -{formatINR(settlement.lines.totalDeductions, { showSymbol: false })}
              </td>
            </tr>

            <tr>
              <td colSpan={2}>शुद्ध देय / Net</td>
              <td className="num">{formatINR(settlement.lines.net, { showSymbol: false })}</td>
            </tr>

            <tr>
              <td colSpan={2}>नकद दिया / Cash paid</td>
              <td className="num">-{formatINR(settlement.lines.cashPaid, { showSymbol: false })}</td>
            </tr>

            <tr>
              <td colSpan={2}>बाकी / Balance</td>
              <td className="num">{formatINR(settlement.lines.balance, { showSymbol: false })}</td>
            </tr>

            {settlement.lines.roundOff !== 0 && (
              <tr>
                <td colSpan={2}>राउंड ऑफ़ / Round-off</td>
                <td className="num">
                  {settlement.lines.roundOff > 0 ? '+' : ''}
                  {formatINR(settlement.lines.roundOff, { showSymbol: false })}
                </td>
              </tr>
            )}

            <tr className="row-total">
              <td colSpan={2}>देय / Payable</td>
              <td className="num">{formatINR(settlement.lines.payable)}</td>
            </tr>

            {previousCarryForwardPaise > 0 && (
              <tr>
                <td colSpan={2}>{dict.slip.prevBalance}</td>
                <td className="num">{formatINR(previousCarryForwardPaise)}</td>
              </tr>
            )}
          </tbody>
        </table>

        {settlement.lines.buyerCharges.length > 0 && (
          <div className="label-en" style={{ marginTop: 'var(--gap-2)' }}>
            {dict.slip.mpBuyerInfo}:{' '}
            {settlement.lines.buyerCharges
              .map((b) => `${b.labelHi} ${formatINR(b.amount)}`)
              .join(', ')}
          </div>
        )}

        {settlement.payout.recipients && settlement.payout.recipients.length > 0 && (
          <div style={{ marginTop: 'var(--gap-2)' }}>
            <div className="label-en">{dict.aaj.recipientTitle}</div>
            <table className="ruled-table">
              <thead>
                <tr>
                  <th>{dict.aaj.recipientName}</th>
                  <th>{dict.aaj.recipientDestination}</th>
                  <th className="num">{dict.aaj.recipientAmount}</th>
                </tr>
              </thead>
              <tbody>
                {settlement.payout.recipients.map((recipient) => (
                  <tr key={recipient.id}>
                    <td>{recipient.name}</td>
                    <td className="label-en">
                      {recipient.channel.toUpperCase()}
                      {recipient.destination ? ` · ${recipient.destination}` : ''}
                    </td>
                    <td className="num">{formatINR(recipient.amountPaise)}</td>
                  </tr>
                ))}
                <tr className="row-total">
                  <td colSpan={2}>{dict.aaj.recipientTotal}</td>
                  <td className="num">
                    {formatINR(
                      settlement.payout.recipients.reduce((sum, recipient) => sum + recipient.amountPaise, 0),
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {settlement.payout.chunks.length > 0 && (
          <div className="mono" style={{ marginTop: 'var(--gap-2)', fontSize: 13 }}>
            {settlement.payout.chunks
              .map(
                (c) =>
                  `${c.channel.toUpperCase()} (${c.seq}) ${formatINR(c.amountPaise, { showDecimals: false })} [${c.status}${c.utr ? ` UTR:${c.utr}` : ''}]`,
              )
              .join('  ·  ')}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            marginTop: 'var(--gap-6)',
            paddingTop: 'var(--gap-3)',
            borderTop: '1px solid var(--rule-strong)',
            gap: 'var(--gap-3)',
          }}
        >
          <div className="label-en">किसान के हस्ताक्षर</div>
          <div className="label-en">आढ़तिया के हस्ताक्षर</div>
          <div className="slip-qr-wrap" style={{ textAlign: 'right' }}>
            {verifyQrUrl && <img src={verifyQrUrl} alt="Verify QR" width={64} height={64} />}
            <div className="mono" style={{ fontSize: 12 }}>
              {settlement.verifyCode}
            </div>
          </div>
        </div>

        <div className="label-en" style={{ marginTop: 'var(--gap-2)' }}>
          Computer generated. Verify code <strong className="mono">{settlement.verifyCode}</strong> in
          Parchi-Pay.
          {settlement.profile === 'demo' && ` · ${dict.slip.illustrativeNote}`}
        </div>
      </div>

      <div className="action-bar no-print">
        <button type="button" className="btn-primary" onClick={() => window.print()}>
          <PrintIcon /> {dict.slip.print}
        </button>
        <button type="button" className="btn-secondary" onClick={handleSharePng} disabled={shareBusy}>
          <ShareIcon /> {shareBusy ? '…' : dict.slip.sharePng}
        </button>
        <a
          href={handleWhatsAppUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary"
          style={{
            minHeight: 44,
            padding: '8px 16px',
            border: '1px solid var(--ink)',
            borderRadius: 'var(--radius)',
            textDecoration: 'none',
            color: 'var(--ink)',
            display: 'inline-flex',
            alignItems: 'center',
            fontWeight: 600,
          }}
        >
          {dict.slip.shareWhatsApp}
        </a>
        {settlement.status === 'confirmed' && (
          <button
            type="button"
            className="btn-danger"
            onClick={() => setVoidingOpen((v) => !v)}
          >
            {dict.slip.voidAction}
          </button>
        )}
        {settlement.status === 'void' && !settlement.supersededBy && (
          <button type="button" className="btn-secondary" onClick={() => onReissue(settlement)}>
            {dict.slip.reissue}
          </button>
        )}
        <button type="button" className="btn-primary" onClick={onNextSlip}>
          {dict.aaj.nextSlip}
        </button>
      </div>

      {voidingOpen && (
        <form onSubmit={handleVoidSubmit} className="inline-farmer-form no-print">
          <label>
            <span className="label-en">{dict.slip.voidReasonPrompt}</span>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder={dict.slip.voidReasonPh}
              required
            />
          </label>
          <button type="submit" className="btn-danger" disabled={busyVoid || !voidReason.trim()}>
            {busyVoid ? '…' : dict.slip.voidAction}
          </button>
        </form>
      )}
    </div>
  );
}
