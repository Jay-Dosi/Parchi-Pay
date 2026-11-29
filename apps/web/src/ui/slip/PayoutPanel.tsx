import React, { useEffect, useState } from 'react';
import {
  buildUpiLink,
  formatINR,
  type Farmer,
  type PayoutChannel,
  type PayoutChunk,
  type Settlement,
  type Settings,
} from '@parchi/core';
import { api } from '../../api.js';
import { getDict } from '../../i18n/index.js';

interface PayoutPanelProps {
  settlement: Settlement;
  farmer?: Farmer;
  settings: Settings;
  todayUpiTotalPaise: number;
  onSettlementUpdated: (s: Settlement) => void;
  onFarmerUpdated: (f: Farmer) => void;
}

function ChunkQr({ upiLink }: { upiLink: string }) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    import('qrcode')
      .then((QRCode) => QRCode.toDataURL(upiLink, { width: 120, margin: 1 }))
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        // ignore QR error
      });
    return () => {
      cancelled = true;
    };
  }, [upiLink]);

  if (!dataUrl) {
    return <span className="label-en">QR…</span>;
  }
  return (
    <div className="qr-box">
      <img src={dataUrl} alt="UPI QR code" width={104} height={104} />
    </div>
  );
}

export function PayoutPanel({
  settlement,
  farmer,
  settings,
  todayUpiTotalPaise,
  onSettlementUpdated,
  onFarmerUpdated,
}: PayoutPanelProps) {
  const dict = getDict(settings.uiLang);
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [vpaInput, setVpaInput] = useState(farmer?.upiVpa ?? '');
  const [savingVpa, setSavingVpa] = useState(false);
  const [busyChunkId, setBusyChunkId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setVpaInput(farmer?.upiVpa ?? '');
  }, [farmer?.id, farmer?.upiVpa]);

  const chunks = settlement.payout.chunks;
  const totalPayable = settlement.lines.payable;
  const paidSum = chunks.filter((c) => c.status === 'paid').reduce((a, c) => a + c.amountPaise, 0);
  const remaining = Math.max(
    0,
    totalPayable - settlement.inputs.cashAtSettlementPaise - paidSum,
  );
  const needsFarmerVpa = chunks.some((chunk) => {
    if (chunk.channel !== 'upi') return false;
    const recipient = settlement.payout.recipients?.find((r) => r.id === chunk.recipientId);
    return !(recipient?.channel === 'upi' && recipient.destination) && !farmer?.upiVpa;
  });

  const dailyExceeded =
    settings.dailyUpiCapPaise !== undefined && todayUpiTotalPaise > settings.dailyUpiCapPaise;

  async function handleSaveVpa(e: React.FormEvent) {
    e.preventDefault();
    if (!farmer || !vpaInput.trim()) return;
    setSavingVpa(true);
    try {
      const updated = await api.updateFarmer(farmer.id, { upiVpa: vpaInput.trim() });
      onFarmerUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error saving VPA');
    } finally {
      setSavingVpa(false);
    }
  }

  async function handleChunkPatch(
    chunk: PayoutChunk,
    patch: { status?: 'pending' | 'paid'; utr?: string; channel?: PayoutChannel },
  ) {
    setBusyChunkId(chunk.id);
    setErrorMsg('');
    try {
      const updated = await api.updateChunk(settlement.id, chunk.id, patch);
      onSettlementUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyChunkId(null);
    }
  }

  if (settlement.status === 'void') {
    return null;
  }

  return (
    <section className="payout-panel no-print" aria-label="Payout">
      <div className="panel-header">
        <div>
          <span className="label-hi">{dict.slip.payoutTitle}</span>
          <div className="label-en">
            {settings.upiSplit === 'equal' ? dict.slip.equalSplit : dict.slip.greedySplit} ·{' '}
            {dict.slip.capLabel} {formatINR(settings.upiCapPaise, { showDecimals: false })}
          </div>
        </div>
        <div className="num">
          <div className="label-en">{dict.slip.remainingPayable}</div>
          <strong className="mono">{formatINR(remaining)}</strong>
        </div>
      </div>

      {settlement.lines.carryForward > 0 && (
        <div className="warnings-box is-stamp">
          {dict.slip.carryForwardMsg} {formatINR(settlement.lines.carryForward)}
        </div>
      )}

      {dailyExceeded && (
        <div className="warnings-box">
          {dict.slip.dailyCapWarning} ({formatINR(todayUpiTotalPaise, { showDecimals: false })} /{' '}
          {formatINR(settings.dailyUpiCapPaise!, { showDecimals: false })})
        </div>
      )}

      {farmer && needsFarmerVpa && (
        <form onSubmit={handleSaveVpa} className="inline-farmer-form">
          <label>
            <span className="label-en">{dict.slip.missingVpaNote}</span>
            <input
              type="text"
              value={vpaInput}
              onChange={(e) => setVpaInput(e.target.value)}
              placeholder="name@upi"
            />
          </label>
          <button type="submit" className="btn-secondary" disabled={savingVpa || !vpaInput.trim()}>
            {savingVpa ? '…' : dict.slip.saveVpa}
          </button>
        </form>
      )}

      {chunks.length === 0 && settlement.lines.carryForward === 0 && (
        <p className="text-muted">₹0.00 payable.</p>
      )}

      {chunks.map((chunk) => {
        const recipient = settlement.payout.recipients?.find((r) => r.id === chunk.recipientId);
        const destination =
          recipient?.channel === 'upi' ? recipient.destination || farmer?.upiVpa : farmer?.upiVpa;
        const recipientName = recipient?.name || farmer?.nameEn || farmer?.nameHi || 'Farmer';
        const upiLink =
          chunk.channel === 'upi' && destination
            ? buildUpiLink(destination, recipientName, chunk.amountPaise, settlement.slipNo)
            : chunk.upiLink;

        return (
          <div key={chunk.id} className="payout-chunk-row">
            <div>
              <div className="mono">
                <strong>#{chunk.seq}</strong> {formatINR(chunk.amountPaise)}
              </div>
              {recipient && (
                <div className="label-en">
                  {recipient.name}
                  {recipient.destination ? ` · ${recipient.destination}` : ''}
                </div>
              )}
              <div className="label-en">
                {chunk.status === 'paid' ? (
                  <span className="text-ok">
                    {dict.slip.paid}
                    {chunk.utr ? ` · UTR ${chunk.utr}` : ''}
                  </span>
                ) : (
                  <span className="text-warn">{dict.slip.pending}</span>
                )}
              </div>
            </div>

            <div>
              {chunk.status === 'pending' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', alignItems: 'center' }}>
                  <select
                    aria-label={`Channel for chunk ${chunk.seq}`}
                    value={chunk.channel}
                    disabled={busyChunkId === chunk.id}
                    onChange={(e) =>
                      handleChunkPatch(chunk, { channel: e.target.value as PayoutChannel })
                    }
                  >
                    <option value="upi">UPI</option>
                    <option value="bank">Bank (NEFT/IMPS/RTGS)</option>
                    <option value="cash">Cash</option>
                  </select>

                  <input
                    type="text"
                    placeholder={dict.slip.utrPlaceholder}
                    value={utrInputs[chunk.id] ?? chunk.utr ?? ''}
                    onChange={(e) =>
                      setUtrInputs((prev) => ({ ...prev, [chunk.id]: e.target.value }))
                    }
                    style={{ maxWidth: 180 }}
                  />

                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    disabled={busyChunkId === chunk.id}
                    onClick={() =>
                      handleChunkPatch(chunk, {
                        status: 'paid',
                        utr: utrInputs[chunk.id] ?? chunk.utr,
                      })
                    }
                  >
                    {busyChunkId === chunk.id ? '…' : dict.slip.markPaid}
                  </button>

                  {chunk.channel === 'upi' && upiLink && (
                    <a
                      href={upiLink}
                      className="btn-secondary"
                      style={{
                        minHeight: 44,
                        padding: '8px 12px',
                        border: '1px solid var(--ink)',
                        borderRadius: 'var(--radius)',
                        textDecoration: 'none',
                        color: 'var(--ink)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        fontWeight: 600,
                      }}
                    >
                      {dict.slip.openUpi}
                    </a>
                  )}
                </div>
              )}
            </div>

            <div>
              {chunk.channel === 'upi' && chunk.status === 'pending' && upiLink && (
                <ChunkQr upiLink={upiLink} />
              )}
            </div>
          </div>
        );
      })}

      {errorMsg && <p className="text-stamp">{errorMsg}</p>}

      <p className="label-en" style={{ marginTop: 'var(--gap-3)' }}>
        {dict.slip.upiNote}
      </p>
    </section>
  );
}
