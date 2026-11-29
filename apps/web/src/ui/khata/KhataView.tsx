import React, { useEffect, useMemo, useState } from 'react';
import { formatINR, type Farmer, type Settings } from '@parchi/core';
import { api } from '../../api.js';
import { getDict } from '../../i18n/index.js';
import { navigate } from '../../router.js';
import { PrintIcon } from '../components/Icons.js';

interface KhataViewProps {
  farmers: Farmer[];
  selectedFarmerId?: string;
  settings: Settings;
  onFarmerCreated: (f: Farmer) => void;
  onFarmerUpdated: (f: Farmer) => void;
}

export function KhataView({
  farmers,
  selectedFarmerId,
  settings,
  onFarmerCreated,
  onFarmerUpdated,
}: KhataViewProps) {
  const dict = getDict(settings.uiLang);
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState<string>(selectedFarmerId ?? farmers[0]?.id ?? '');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [ledgerData, setLedgerData] = useState<{
    farmer: Farmer;
    entries: Array<{
      id: string;
      at: string;
      mandiDate: string;
      settlementId: string | null;
      slipNo: string | null;
      dr: number;
      cr: number;
      memo: string;
      balance: number;
    }>;
    balancePaise: number;
    pendingPayoutPaise: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [ledgerLoadError, setLedgerLoadError] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editHi, setEditHi] = useState('');
  const [editEn, setEditEn] = useState('');
  const [editVillage, setEditVillage] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editVpa, setEditVpa] = useState('');

  const [adding, setAdding] = useState(false);
  const [newHi, setNewHi] = useState('');
  const [newEn, setNewEn] = useState('');
  const [newVillage, setNewVillage] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newVpa, setNewVpa] = useState('');

  useEffect(() => {
    if (selectedFarmerId) {
      setActiveId(selectedFarmerId);
      setFromDate('');
      setToDate('');
    }
  }, [selectedFarmerId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return farmers;
    return farmers.filter(
      (f) =>
        f.nameEn.toLowerCase().includes(q) ||
        f.nameHi.toLowerCase().includes(q) ||
        f.village.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.toLowerCase().includes(q)),
    );
  }, [farmers, search]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    setLoading(true);
    setLedgerData(null);
    setLedgerLoadError(false);
    api
      .getFarmerLedger(activeId)
      .then((res) => {
        if (!cancelled) {
          setLedgerData(res);
          setEditHi(res.farmer.nameHi);
          setEditEn(res.farmer.nameEn);
          setEditVillage(res.farmer.village);
          setEditPhone(res.farmer.phone);
          setEditVpa(res.farmer.upiVpa);
        }
      })
      .catch(() => {
        if (!cancelled) setLedgerLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  const availableDates = useMemo(
    () =>
      [...new Set(ledgerData?.entries.map((entry) => entry.mandiDate) ?? [])].sort((a, b) =>
        b.localeCompare(a),
      ),
    [ledgerData],
  );
  const visibleEntries = useMemo(() => {
    let runningBalance = 0;
    return (
      ledgerData?.entries
        .filter(
          (entry) =>
            (!fromDate || entry.mandiDate >= fromDate) &&
            (!toDate || entry.mandiDate <= toDate),
        )
        .map((entry) => {
          runningBalance += entry.cr - entry.dr;
          return { ...entry, balance: runningBalance };
        }) ?? []
    );
  }, [ledgerData, fromDate, toDate]);
  const combinedBalancePaise =
    !fromDate && !toDate
      ? ledgerData?.balancePaise ?? 0
      : visibleEntries.length > 0
        ? visibleEntries[visibleEntries.length - 1]!.balance
        : 0;
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(settings.uiLang === 'hi' ? 'hi-IN' : 'en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [settings.uiLang],
  );

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId) return;
    const updated = await api.updateFarmer(activeId, {
      nameHi: editHi.trim(),
      nameEn: editEn.trim(),
      village: editVillage.trim(),
      phone: editPhone.trim(),
      upiVpa: editVpa.trim(),
    });
    onFarmerUpdated(updated);
    setLedgerData((prev) => (prev ? { ...prev, farmer: updated } : prev));
    setEditing(false);
  }

  async function handleAddFarmer(e: React.FormEvent) {
    e.preventDefault();
    if (!newHi.trim() && !newEn.trim()) return;
    const created = await api.createFarmer({
      nameHi: newHi.trim() || newEn.trim(),
      nameEn: newEn.trim() || newHi.trim(),
      village: newVillage.trim(),
      phone: newPhone.trim(),
      upiVpa: newVpa.trim(),
      aliases: newEn.trim() ? [newEn.trim().toLowerCase().split(' ')[0]!] : [],
    });
    onFarmerCreated(created);
    setActiveId(created.id);
    setAdding(false);
    setNewHi('');
    setNewEn('');
    setNewVillage('');
    setNewPhone('');
    setNewVpa('');
  }

  const displayFarmer = (f: Farmer) =>
    settings.uiLang === 'hi' ? f.nameHi || f.nameEn : f.nameEn || f.nameHi;

  return (
    <div className="split-view">
      <aside className="panel no-print" aria-label={dict.khata.title}>
        <div className="panel-header">
          <div>
            <span className="label-hi">{dict.khata.title}</span>{' '}
            <span className="label-en">
              ({farmers.length} {dict.khata.farmersCount})
            </span>
          </div>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setAdding((v) => !v)}
          >
            {dict.khata.addNew}
          </button>
        </div>

        {adding && (
          <form onSubmit={handleAddFarmer} className="inline-farmer-form" style={{ marginBottom: 'var(--gap-3)' }}>
            <input type="text" placeholder={dict.aaj.nameHiPh} value={newHi} onChange={(e) => setNewHi(e.target.value)} />
            <input type="text" placeholder={dict.aaj.nameEnPh} value={newEn} onChange={(e) => setNewEn(e.target.value)} required />
            <input type="text" placeholder={dict.aaj.villagePh} value={newVillage} onChange={(e) => setNewVillage(e.target.value)} />
            <input type="text" placeholder={dict.aaj.phonePh} value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
            <input type="text" placeholder={dict.aaj.vpaPh} value={newVpa} onChange={(e) => setNewVpa(e.target.value)} />
            <button type="submit" className="btn-primary btn-sm">{dict.common.save}</button>
          </form>
        )}

        <label htmlFor="khata-search" className="sr-only">{dict.khata.searchPlaceholder}</label>
        <input
          id="khata-search"
          type="text"
          placeholder={dict.khata.searchPlaceholder}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: '100%', marginBottom: 'var(--gap-2)' }}
        />

        <div style={{ maxHeight: '62dvh', overflowY: 'auto' }}>
          {filtered.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`list-item-btn ${activeId === f.id ? 'active' : ''}`}
              onClick={() => {
                setActiveId(f.id);
                setFromDate('');
                setToDate('');
                setEditing(false);
                navigate({ name: 'khata', farmerId: f.id });
              }}
            >
              <div>
                <div>{displayFarmer(f)}</div>
                <div className="label-en">
                  {settings.uiLang === 'hi' ? f.nameEn : f.nameHi} · {f.village || '—'}
                </div>
              </div>
            </button>
          ))}
        </div>
      </aside>

      <section className="panel" aria-label={dict.khata.title}>
        {!ledgerData ? (
          <p className="text-muted">
            {loading ? '…' : ledgerLoadError ? dict.khata.ledgerLoadError : dict.khata.selectFarmerPrompt}
          </p>
        ) : (
          <>
            <div className="panel-header">
              <div>
                <h2 style={{ margin: 0, fontSize: 20 }}>
                  {displayFarmer(ledgerData.farmer)}{' '}
                  <span className="label-en">
                    {settings.uiLang === 'hi' ? ledgerData.farmer.nameEn : ledgerData.farmer.nameHi}
                  </span>
                </h2>
                <div className="label-en">
                  {ledgerData.farmer.village || '—'} ·{' '}
                  {ledgerData.farmer.phone || dict.khata.noPhone} ·{' '}
                  {ledgerData.farmer.upiVpa || dict.khata.noVpa}
                </div>
              </div>
              <div className="no-print" style={{ display: 'flex', gap: 'var(--gap-2)' }}>
                <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing((v) => !v)}>
                  {dict.common.edit}
                </button>
                <button type="button" className="btn-primary btn-sm" onClick={() => window.print()}>
                  <PrintIcon /> {dict.common.print}
                </button>
              </div>
            </div>

            {editing && (
              <form onSubmit={handleSaveEdit} className="inline-farmer-form no-print" style={{ marginBottom: 'var(--gap-3)' }}>
                <input type="text" value={editHi} onChange={(e) => setEditHi(e.target.value)} placeholder={dict.aaj.nameHiPh} />
                <input type="text" value={editEn} onChange={(e) => setEditEn(e.target.value)} placeholder={dict.aaj.nameEnPh} />
                <input type="text" value={editVillage} onChange={(e) => setEditVillage(e.target.value)} placeholder={dict.aaj.villagePh} />
                <input type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder={dict.aaj.phonePh} />
                <input type="text" value={editVpa} onChange={(e) => setEditVpa(e.target.value)} placeholder={dict.aaj.vpaPh} />
                <button type="submit" className="btn-primary btn-sm">{dict.common.update}</button>
              </form>
            )}

            <div className="no-print khata-date-controls">
              <div className="khata-date-filter">
                {availableDates.length > 0 && (
                  <>
                    <div className="label-en">{dict.khata.recordDates}</div>
                    <div className="khata-date-list" role="group" aria-label={dict.khata.recordDates}>
                      <button
                        type="button"
                        className={`btn-ghost btn-sm khata-date-btn ${!fromDate && !toDate ? 'active' : ''}`}
                        aria-pressed={!fromDate && !toDate}
                        onClick={() => {
                          setFromDate('');
                          setToDate('');
                        }}
                      >
                        {dict.khata.allDates}
                      </button>
                      {availableDates.map((date) => (
                        <button
                          key={date}
                          type="button"
                          className={`btn-ghost btn-sm khata-date-btn ${fromDate === date && toDate === date ? 'active' : ''}`}
                          aria-pressed={fromDate === date && toDate === date}
                          onClick={() => {
                            setFromDate(date);
                            setToDate(date);
                          }}
                        >
                          {dateFormatter.format(new Date(`${date}T00:00:00`))}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="khata-date-range">
                  <label>
                    <span className="label-en">{dict.khata.from}</span>
                    <input
                      type="date"
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                    />
                  </label>
                  <label>
                    <span className="label-en">{dict.khata.to}</span>
                    <input
                      type="date"
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                    />
                  </label>
                </div>
              </div>
              <div className="khata-date-total">
                <div className="label-en">{dict.khata.combinedValue}</div>
                <strong className="mono">{formatINR(combinedBalancePaise)}</strong>
                {ledgerData.pendingPayoutPaise > 0 && (
                  <div className="label-en text-warn">
                    {dict.khata.pendingPayout}: {formatINR(ledgerData.pendingPayoutPaise)}
                  </div>
                )}
              </div>
            </div>

            {visibleEntries.length === 0 ? (
              <p className="text-muted">{dict.khata.noEntries}</p>
            ) : (
              <table className="ruled-table">
                <thead>
                  <tr>
                    <th>{dict.khata.colDate}</th>
                    <th>{dict.khata.colSlip}</th>
                    <th>{dict.khata.colMemo}</th>
                    <th className="num">{dict.khata.colDr}</th>
                    <th className="num">{dict.khata.colCr}</th>
                    <th className="num">{dict.khata.colBalance}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.map((e) => (
                    <tr key={e.id}>
                      <td className="mono">{e.mandiDate}</td>
                      <td className="mono">
                        {e.settlementId && e.slipNo ? (
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            style={{ border: 0, padding: 0 }}
                            onClick={() => navigate({ name: 'slip', settlementId: e.settlementId! })}
                          >
                            {e.slipNo}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{e.memo}</td>
                      <td className="num">{e.dr > 0 ? formatINR(e.dr, { showSymbol: false }) : '—'}</td>
                      <td className="num">{e.cr > 0 ? formatINR(e.cr, { showSymbol: false }) : '—'}</td>
                      <td className="num">{formatINR(e.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>
    </div>
  );
}
