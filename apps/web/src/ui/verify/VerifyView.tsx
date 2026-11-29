import React, { useEffect, useState } from 'react';
import { formatINR, formatWeightEn } from '@parchi/core';
import { api } from '../../api.js';
import { getDict } from '../../i18n/index.js';

interface VerifyViewProps {
  uiLang: 'hi' | 'en';
}

export function VerifyView({ uiLang }: VerifyViewProps) {
  const dict = getDict(uiLang);
  const [slipNo, setSlipNo] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<{
    valid: boolean;
    mismatch?: string;
    status?: string;
    mandiDate?: string;
    commodity?: string;
    grams?: number;
    gross?: number;
    payable?: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const hash = window.location.hash;
    const qIdx = hash.indexOf('?');
    if (qIdx !== -1) {
      const sp = new URLSearchParams(hash.slice(qIdx + 1));
      const sn = sp.get('slipNo') ?? '';
      const cd = sp.get('code') ?? '';
      if (sn) setSlipNo(sn);
      if (cd) setCode(cd);
      if (sn && cd) {
        void runVerify(sn, cd);
      }
    }
  }, []);

  async function runVerify(sn: string, cd: string) {
    setLoading(true);
    try {
      const res = await api.verifySlip(sn, cd);
      setResult(res);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!slipNo.trim() || !code.trim()) return;
    await runVerify(slipNo.trim(), code.trim());
  }

  return (
    <section className="panel" style={{ maxWidth: 560 }} aria-label={dict.verify.title}>
      <div className="panel-header">
        <div>
          <span className="label-hi">{dict.verify.title}</span>
          <div className="label-en">{dict.verify.sub}</div>
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-3)' }}>
        <label>
          <div className="label-en">{dict.verify.slipNoLabel}</div>
          <input
            type="text"
            value={slipNo}
            onChange={(e) => setSlipNo(e.target.value)}
            placeholder="PP-261129-001"
            style={{ width: '100%' }}
            required
          />
        </label>
        <label>
          <div className="label-en">{dict.verify.codeLabel}</div>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ABCD1234"
            style={{ width: '100%' }}
            required
          />
        </label>
        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? '…' : dict.verify.submit}
        </button>
      </form>

      {result && (
        <div
          className={`warnings-box ${result.valid ? '' : 'is-stamp'}`}
          style={{ marginTop: 'var(--gap-4)' }}
          role="status"
        >
          {result.valid ? (
            <div>
              <strong className="text-ok">
                {dict.verify.validStatus} ({result.status})
              </strong>
              <div className="mono" style={{ marginTop: 'var(--gap-1)' }}>
                Date: {result.mandiDate} · {result.commodity} ·{' '}
                {result.grams ? formatWeightEn(result.grams) : ''} · Gross{' '}
                {result.gross !== undefined ? formatINR(result.gross) : ''} · Payable{' '}
                {result.payable !== undefined ? formatINR(result.payable) : ''}
              </div>
            </div>
          ) : (
            <div>
              <strong>{dict.verify.invalidStatus}</strong> ({result.mismatch})
            </div>
          )}
        </div>
      )}
    </section>
  );
}
