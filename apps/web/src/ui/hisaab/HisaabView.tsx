import React, { useEffect, useState } from 'react';
import {
  formatINR,
  formatWeightEn,
  type ProfileId,
  type Settings,
  type UpiSplitStrategy,
} from '@parchi/core';
import { api } from '../../api.js';
import { navigate } from '../../router.js';
import { PrintIcon } from '../components/Icons.js';
import { VerifyView } from '../verify/VerifyView.js';

interface HisaabViewProps {
  today: string;
  settings: Settings;
  demoRoutesEnabled: boolean;
  onSettingsSaved: (s: Settings) => void;
  onDataReloadNeeded: () => void;
}

export function HisaabView({
  today,
  settings,
  demoRoutesEnabled,
  onSettingsSaved,
  onDataReloadNeeded,
}: HisaabViewProps) {
  const [date, setDate] = useState(today);
  const [report, setReport] = useState<Awaited<ReturnType<typeof api.getDayReport>> | null>(null);
  const [utterances, setUtterances] = useState<Array<{ id: string; at: string; text: string }>>([]);
  const [settingsDraft, setSettingsDraft] = useState<Settings>(settings);
  const [busyMsg, setBusyMsg] = useState('');

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  const loadDay = async (d: string) => {
    const [rep, utt] = await Promise.all([api.getDayReport(d), api.getUtterances(d)]);
    setReport(rep);
    setUtterances(utt.utterances);
  };

  useEffect(() => {
    void loadDay(date);
  }, [date]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusyMsg('Saving…');
    try {
      const saved = await api.saveSettings(settingsDraft);
      onSettingsSaved(saved);
      setBusyMsg('Settings saved.');
    } finally {
      window.setTimeout(() => setBusyMsg(''), 2500);
    }
  }

  async function handleDownloadBackup() {
    const data = await api.getBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `parchi-backup-${date}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    await api.restoreBackup(parsed);
    onDataReloadNeeded();
    await loadDay(date);
    setBusyMsg('Backup restored.');
  }

  async function handleSeedDemo() {
    setBusyMsg('Seeding demo day…');
    await api.seedDemoDay();
    onDataReloadNeeded();
    await loadDay(date);
    setBusyMsg('Loaded 12 demo slips.');
  }

  async function handleResetDemo() {
    setBusyMsg('Resetting…');
    await api.resetDemo();
    onDataReloadNeeded();
    await loadDay(date);
    setBusyMsg('Database reset to fresh seed.');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-4)' }}>
      {/* Roj-naama */}
      <section className="panel" aria-label="Roj-naama day summary">
        <div className="panel-header">
          <div>
            <span className="label-hi">रोजनामा / Roj-naama</span>
            <div className="label-en">Daily settlement summary &amp; day book</div>
          </div>
          <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', alignItems: 'center' }}>
            <input type="date" aria-label="Report date" value={date} onChange={(e) => setDate(e.target.value)} />
            <button type="button" className="btn-secondary btn-sm" onClick={() => window.print()}>
              <PrintIcon /> Print
            </button>
            <a
              href={`/api/export/settlements.csv?from=${encodeURIComponent(date)}&to=${encodeURIComponent(date)}`}
              className="btn-secondary"
              style={{
                minHeight: 44,
                padding: '6px 12px',
                border: '1px solid var(--ink)',
                borderRadius: 'var(--radius)',
                textDecoration: 'none',
                color: 'var(--ink)',
                display: 'inline-flex',
                alignItems: 'center',
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              Slips CSV
            </a>
            <a
              href={`/api/export/ledger.csv?from=${encodeURIComponent(date)}&to=${encodeURIComponent(date)}`}
              className="btn-secondary"
              style={{
                minHeight: 44,
                padding: '6px 12px',
                border: '1px solid var(--ink)',
                borderRadius: 'var(--radius)',
                textDecoration: 'none',
                color: 'var(--ink)',
                display: 'inline-flex',
                alignItems: 'center',
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              Ledger CSV
            </a>
          </div>
        </div>

        {report && (
          <>
            <table className="ruled-table">
              <thead>
                <tr>
                  <th>पर्ची नं.</th>
                  <th>किसान / Farmer</th>
                  <th>फसल / Produce</th>
                  <th className="num">तौल / Weight</th>
                  <th className="num">कुल रकम / Gross</th>
                  <th className="num">कटौती / Ded.</th>
                  <th className="num">नकद / Cash</th>
                  <th className="num">देय / Payable</th>
                  <th className="num">स्थिति</th>
                </tr>
              </thead>
              <tbody>
                {report.settlements.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-muted">No slips on {date}.</td>
                  </tr>
                ) : (
                  report.settlements.map((s) => (
                    <tr key={s.id}>
                      <td className="mono">
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          style={{ border: 0, padding: 0 }}
                          onClick={() => navigate({ name: 'slip', settlementId: s.id })}
                        >
                          {s.slipNo}
                        </button>
                      </td>
                      <td>{s.farmerNameHi || s.farmerNameEn}</td>
                      <td>{s.commodity}</td>
                      <td className="num">{formatWeightEn(s.inputs.grams)}</td>
                      <td className="num">{formatINR(s.lines.gross, { showSymbol: false })}</td>
                      <td className="num">{formatINR(s.lines.totalDeductions, { showSymbol: false })}</td>
                      <td className="num">{formatINR(s.lines.cashPaid, { showSymbol: false })}</td>
                      <td className="num">{formatINR(s.lines.payable)}</td>
                      <td className="num">
                        {s.status === 'void' ? <span className="text-stamp">VOID</span> : <span className="text-ok">OK</span>}
                      </td>
                    </tr>
                  ))
                )}
                <tr className="row-total">
                  <td colSpan={3}>
                    कुल ({report.counts.confirmed} valid, {report.counts.voided} void)
                  </td>
                  <td className="num">{formatWeightEn(report.totals.grams)}</td>
                  <td className="num">{formatINR(report.totals.gross, { showSymbol: false })}</td>
                  <td className="num">{formatINR(report.totals.deductions, { showSymbol: false })}</td>
                  <td className="num">{formatINR(report.totals.cashAdvances, { showSymbol: false })}</td>
                  <td className="num">{formatINR(report.totals.payable)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>

            {/* Day book summary & head totals */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--gap-4)', marginTop: 'var(--gap-4)' }}>
              <div>
                <strong>रोकड़ व खाते / Day-book Summary</strong>
                <table className="ruled-table">
                  <tbody>
                    {Object.entries(report.dayBookSummary).map(([acc, v]) => (
                      <tr key={acc}>
                        <td className="mono">{acc}</td>
                        <td className="num">{formatINR(v.cr - v.dr !== 0 ? Math.abs(v.cr - v.dr) : v.dr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div>
                <strong>बाकी UPI किश्तें / Pending Payouts ({report.pendingChunks.length})</strong>
                {report.pendingChunks.length === 0 ? (
                  <p className="text-muted">None pending.</p>
                ) : (
                  <table className="ruled-table">
                    <tbody>
                      {report.pendingChunks.map((c) => (
                        <tr key={c.id}>
                          <td className="mono">
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              style={{ border: 0, padding: 0 }}
                              onClick={() => navigate({ name: 'slip', settlementId: c.settlementId })}
                            >
                              {c.slipNo} #{c.seq}
                            </button>
                          </td>
                          <td>{c.farmerName}</td>
                          <td className="num">{formatINR(c.amountPaise)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* Settings */}
      <form onSubmit={handleSaveSettings} className="panel no-print">
        <div className="panel-header">
          <span className="label-hi">सेटिंग्स / Settings</span>
          <button type="submit" className="btn-primary btn-sm">Save settings</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--gap-3)' }}>
          <label>
            <div className="label-en">Firm name (Hindi)</div>
            <input type="text" value={settingsDraft.firmNameHi} onChange={(e) => setSettingsDraft({ ...settingsDraft, firmNameHi: e.target.value })} />
          </label>
          <label>
            <div className="label-en">Firm name (English)</div>
            <input type="text" value={settingsDraft.firmNameEn} onChange={(e) => setSettingsDraft({ ...settingsDraft, firmNameEn: e.target.value })} />
          </label>
          <label>
            <div className="label-en">Proprietor</div>
            <input type="text" value={settingsDraft.proprietor} onChange={(e) => setSettingsDraft({ ...settingsDraft, proprietor: e.target.value })} />
          </label>
          <label>
            <div className="label-en">Licence No.</div>
            <input type="text" value={settingsDraft.licenceNo} onChange={(e) => setSettingsDraft({ ...settingsDraft, licenceNo: e.target.value })} />
          </label>
          <label>
            <div className="label-en">Mandi (Hindi)</div>
            <input type="text" value={settingsDraft.mandiNameHi} onChange={(e) => setSettingsDraft({ ...settingsDraft, mandiNameHi: e.target.value })} />
          </label>
          <label>
            <div className="label-en">Mandi (English)</div>
            <input type="text" value={settingsDraft.mandiNameEn} onChange={(e) => setSettingsDraft({ ...settingsDraft, mandiNameEn: e.target.value })} />
          </label>
          <label>
            <div className="label-en">Slip print size</div>
            <select value={settingsDraft.slipSize} onChange={(e) => setSettingsDraft({ ...settingsDraft, slipSize: e.target.value as 'a5' | 'thermal58' })}>
              <option value="a5">A5 portrait</option>
              <option value="thermal58">58 mm thermal</option>
            </select>
          </label>
          <label>
            <div className="label-en">UPI per-txn cap (₹)</div>
            <input
              type="text"
              inputMode="decimal"
              value={settingsDraft.upiCapPaise / 100}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n > 0) setSettingsDraft({ ...settingsDraft, upiCapPaise: Math.round(n * 100) });
              }}
            />
          </label>
          <label>
            <div className="label-en">Daily UPI cap (₹)</div>
            <input
              type="text"
              inputMode="decimal"
              value={(settingsDraft.dailyUpiCapPaise ?? 0) / 100}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 0) {
                  setSettingsDraft({ ...settingsDraft, dailyUpiCapPaise: n > 0 ? Math.round(n * 100) : undefined });
                }
              }}
            />
          </label>
          <label>
            <div className="label-en">UPI split strategy</div>
            <select value={settingsDraft.upiSplit} onChange={(e) => setSettingsDraft({ ...settingsDraft, upiSplit: e.target.value as UpiSplitStrategy })}>
              <option value="greedy">Greedy (max cap first)</option>
              <option value="equal">Equal chunks</option>
            </select>
          </label>
          <label>
            <div className="label-en">Confirm step</div>
            <select value={settingsDraft.confirmStep} onChange={(e) => setSettingsDraft({ ...settingsDraft, confirmStep: e.target.value as 'off' | 'risky' | 'always' })}>
              <option value="risky">Risky (when warnings active)</option>
              <option value="always">Always</option>
              <option value="off">Off</option>
            </select>
          </label>
          <label>
            <div className="label-en">Compliance profile</div>
            <select value={settingsDraft.profile} onChange={(e) => setSettingsDraft({ ...settingsDraft, profile: e.target.value as ProfileId })}>
              <option value="demo">Demo (illustrative)</option>
              <option value="mp">MP (aadhat buyer-borne)</option>
            </select>
          </label>
        </div>
      </form>

      {/* Verify, Backup/Restore, Demo & Utterance log */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 'var(--gap-4)' }} className="no-print">
        <VerifyView />

        <section className="panel" aria-label="Backup, demo and utterance log">
          <div className="panel-header">
            <span className="label-hi">बैकअप व डेमो / Backup &amp; Demo</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', marginBottom: 'var(--gap-3)' }}>
            <button type="button" className="btn-secondary" onClick={handleDownloadBackup}>
              Download JSON Backup
            </button>
            <label className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', padding: '8px 12px', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', cursor: 'pointer' }}>
              Restore JSON
              <input type="file" accept="application/json" onChange={handleRestoreFile} className="sr-only" />
            </label>
            {demoRoutesEnabled && (
              <>
                <button type="button" className="btn-primary" onClick={handleSeedDemo}>
                  Load demo day (12 slips)
                </button>
                <button type="button" className="btn-danger" onClick={handleResetDemo}>
                  Reset data
                </button>
              </>
            )}
          </div>
          {busyMsg && <p className="text-ok">{busyMsg}</p>}

          <div className="panel-header" style={{ marginTop: 'var(--gap-3)' }}>
            <span className="label-hi">आज की अंतिम 20 बोलियाँ / Last 20 Utterances</span>
          </div>
          {utterances.length === 0 ? (
            <p className="text-muted">No utterances logged today.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {utterances.map((u) => (
                <li key={u.id}>{u.text}</li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
