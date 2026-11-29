import React, { useEffect, useState } from 'react';
import {
  formatINR,
  formatWeightEn,
  type ProfileId,
  type Settings,
  type UpiSplitStrategy,
} from '@parchi/core';
import { api } from '../../api.js';
import { getDict } from '../../i18n/index.js';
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
  const dict = getDict(settings.uiLang);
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
    setBusyMsg(dict.hisaab.saving);
    try {
      const saved = await api.saveSettings(settingsDraft);
      onSettingsSaved(saved);
      setBusyMsg(dict.hisaab.settingsSaved);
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
    setBusyMsg('…');
    await api.seedDemoDay();
    onDataReloadNeeded();
    await loadDay(date);
    setBusyMsg('12 demo slips loaded.');
  }

  async function handleResetDemo() {
    setBusyMsg('…');
    await api.resetDemo();
    onDataReloadNeeded();
    await loadDay(date);
    setBusyMsg('Database reset.');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-4)' }}>
      <section className="panel" aria-label={dict.hisaab.rojNaamaTitle}>
        <div className="panel-header">
          <div>
            <span className="label-hi">{dict.hisaab.rojNaamaTitle}</span>
            <div className="label-en">{dict.hisaab.rojNaamaSub}</div>
          </div>
          <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', alignItems: 'center' }}>
            <input type="date" aria-label="Report date" value={date} onChange={(e) => setDate(e.target.value)} />
            <button type="button" className="btn-secondary btn-sm" onClick={() => window.print()}>
              <PrintIcon /> {dict.common.print}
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
              {dict.hisaab.slipsCsv}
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
              {dict.hisaab.ledgerCsv}
            </a>
          </div>
        </div>

        {report && (
          <>
            <table className="ruled-table">
              <thead>
                <tr>
                  <th>{dict.hisaab.colSlipNo}</th>
                  <th>{dict.hisaab.colFarmer}</th>
                  <th>{dict.hisaab.colProduce}</th>
                  <th className="num">{dict.hisaab.colWeight}</th>
                  <th className="num">{dict.hisaab.colGross}</th>
                  <th className="num">{dict.hisaab.colDed}</th>
                  <th className="num">{dict.hisaab.colCash}</th>
                  <th className="num">{dict.hisaab.colPayable}</th>
                  <th className="num">{dict.hisaab.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {report.settlements.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-muted">
                      {dict.hisaab.noSlipsOnDate} ({date})
                    </td>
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
                      <td>{settings.uiLang === 'hi' ? s.farmerNameHi || s.farmerNameEn : s.farmerNameEn || s.farmerNameHi}</td>
                      <td>{s.commodity}</td>
                      <td className="num">{formatWeightEn(s.inputs.grams)}</td>
                      <td className="num">{formatINR(s.lines.gross, { showSymbol: false })}</td>
                      <td className="num">{formatINR(s.lines.totalDeductions, { showSymbol: false })}</td>
                      <td className="num">{formatINR(s.lines.cashPaid, { showSymbol: false })}</td>
                      <td className="num">{formatINR(s.lines.payable)}</td>
                      <td className="num">
                        {s.status === 'void' ? (
                          <span className="text-stamp">{dict.aaj.voidTag}</span>
                        ) : (
                          <span className="text-ok">OK</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
                <tr className="row-total">
                  <td colSpan={3}>
                    {dict.hisaab.totalWord} ({report.counts.confirmed} {dict.hisaab.validWord},{' '}
                    {report.counts.voided} {dict.hisaab.voidWord})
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

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--gap-4)', marginTop: 'var(--gap-4)' }}>
              <div>
                <strong>{dict.hisaab.dayBookTitle}</strong>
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
                <strong>
                  {dict.hisaab.pendingPayoutsTitle} ({report.pendingChunks.length})
                </strong>
                {report.pendingChunks.length === 0 ? (
                  <p className="text-muted">{dict.hisaab.nonePending}</p>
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

      <form onSubmit={handleSaveSettings} className="panel no-print">
        <div className="panel-header">
          <span className="label-hi">{dict.hisaab.settingsTitle}</span>
          <button type="submit" className="btn-primary btn-sm">{dict.hisaab.saveSettings}</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--gap-3)' }}>
          <label>
            <div className="label-en">{dict.hisaab.firmNameHi}</div>
            <input type="text" value={settingsDraft.firmNameHi} onChange={(e) => setSettingsDraft({ ...settingsDraft, firmNameHi: e.target.value })} />
          </label>
          <label>
            <div className="label-en">{dict.hisaab.firmNameEn}</div>
            <input type="text" value={settingsDraft.firmNameEn} onChange={(e) => setSettingsDraft({ ...settingsDraft, firmNameEn: e.target.value })} />
          </label>
          <label>
            <div className="label-en">{dict.hisaab.proprietor}</div>
            <input type="text" value={settingsDraft.proprietor} onChange={(e) => setSettingsDraft({ ...settingsDraft, proprietor: e.target.value })} />
          </label>
          <label>
            <div className="label-en">{dict.hisaab.licenceNo}</div>
            <input type="text" value={settingsDraft.licenceNo} onChange={(e) => setSettingsDraft({ ...settingsDraft, licenceNo: e.target.value })} />
          </label>
          <label>
            <div className="label-en">{dict.hisaab.mandiHi}</div>
            <input type="text" value={settingsDraft.mandiNameHi} onChange={(e) => setSettingsDraft({ ...settingsDraft, mandiNameHi: e.target.value })} />
          </label>
          <label>
            <div className="label-en">{dict.hisaab.mandiEn}</div>
            <input type="text" value={settingsDraft.mandiNameEn} onChange={(e) => setSettingsDraft({ ...settingsDraft, mandiNameEn: e.target.value })} />
          </label>
          <label>
            <div className="label-en">{dict.hisaab.slipSize}</div>
            <select value={settingsDraft.slipSize} onChange={(e) => setSettingsDraft({ ...settingsDraft, slipSize: e.target.value as 'a5' | 'thermal58' })}>
              <option value="a5">{dict.hisaab.slipA5}</option>
              <option value="thermal58">{dict.hisaab.slipThermal58}</option>
            </select>
          </label>
          <label>
            <div className="label-en">{dict.hisaab.upiCap}</div>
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
            <div className="label-en">{dict.hisaab.dailyUpiCap}</div>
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
            <div className="label-en">{dict.hisaab.upiSplit}</div>
            <select value={settingsDraft.upiSplit} onChange={(e) => setSettingsDraft({ ...settingsDraft, upiSplit: e.target.value as UpiSplitStrategy })}>
              <option value="greedy">{dict.hisaab.splitGreedy}</option>
              <option value="equal">{dict.hisaab.splitEqual}</option>
            </select>
          </label>
          <label>
            <div className="label-en">{dict.hisaab.confirmStep}</div>
            <select value={settingsDraft.confirmStep} onChange={(e) => setSettingsDraft({ ...settingsDraft, confirmStep: e.target.value as 'off' | 'risky' | 'always' })}>
              <option value="risky">{dict.hisaab.confirmRisky}</option>
              <option value="always">{dict.hisaab.confirmAlways}</option>
              <option value="off">{dict.hisaab.confirmOff}</option>
            </select>
          </label>
          <label>
            <div className="label-en">{dict.hisaab.profile}</div>
            <select value={settingsDraft.profile} onChange={(e) => setSettingsDraft({ ...settingsDraft, profile: e.target.value as ProfileId })}>
              <option value="demo">{dict.hisaab.profileDemo}</option>
              <option value="mp">{dict.hisaab.profileMp}</option>
            </select>
          </label>
        </div>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 'var(--gap-4)' }} className="no-print">
        <VerifyView uiLang={settings.uiLang} />

        <section className="panel" aria-label={dict.hisaab.backupTitle}>
          <div className="panel-header">
            <span className="label-hi">{dict.hisaab.backupTitle}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', marginBottom: 'var(--gap-3)' }}>
            <button type="button" className="btn-secondary" onClick={handleDownloadBackup}>
              {dict.hisaab.downloadBackup}
            </button>
            <label className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', padding: '8px 12px', border: '1px solid var(--ink)', borderRadius: 'var(--radius)', cursor: 'pointer' }}>
              {dict.hisaab.restoreBackup}
              <input type="file" accept="application/json" onChange={handleRestoreFile} className="sr-only" />
            </label>
            {demoRoutesEnabled && (
              <>
                <button type="button" className="btn-primary" onClick={handleSeedDemo}>
                  {dict.hisaab.loadDemoDay}
                </button>
                <button type="button" className="btn-danger" onClick={handleResetDemo}>
                  {dict.hisaab.resetData}
                </button>
              </>
            )}
          </div>
          {busyMsg && <p className="text-ok">{busyMsg}</p>}

          <div className="panel-header" style={{ marginTop: 'var(--gap-3)' }}>
            <span className="label-hi">{dict.hisaab.utterancesTitle}</span>
          </div>
          {utterances.length === 0 ? (
            <p className="text-muted">{dict.hisaab.noUtterances}</p>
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
