import React, { useEffect, useMemo, useState } from 'react';
import { formatINR, type Farmer, type Settings } from '@parchi/core';
import { api } from '../../api.js';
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

  // Inline edit farmer
  const [editing, setEditing] = useState(false);
  const [editHi, setEditHi] = useState('');
  const [editEn, setEditEn] = useState('');
  const [editVillage, setEditVillage] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editVpa, setEditVpa] = useState('');

  // Add new farmer
  const [adding, setAdding] = useState(false);
  const [newHi, setNewHi] = useState('');
  const [newEn, setNewEn] = useState('');
  const [newVillage, setNewVillage] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newVpa, setNewVpa] = useState('');

  useEffect(() => {
    if (selectedFarmerId) setActiveId(selectedFarmerId);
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
    api
      .getFarmerLedger(activeId, fromDate || undefined, toDate || undefined)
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
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, fromDate, toDate]);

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

  return (
    <div className="split-view">
      {/* Left list of farmers */}
      <aside className="panel no-print" aria-label="Farmers list">
        <div className="panel-header">
          <div>
            <span className="label-hi">किसान खाता</span>{' '}
            <span className="label-en">Farmers ({farmers.length})</span>
          </div>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setAdding((v) => !v)}
          >
            + {settings.uiLang === 'hi' ? 'नया' : 'Add'}
          </button>
        </div>

        {adding && (
          <form onSubmit={handleAddFarmer} className="inline-farmer-form" style={{ marginBottom: 'var(--gap-3)' }}>
            <input type="text" placeholder="नाम (हिंदी)" value={newHi} onChange={(e) => setNewHi(e.target.value)} />
            <input type="text" placeholder="Name (English)" value={newEn} onChange={(e) => setNewEn(e.target.value)} required />
            <input type="text" placeholder="गाँव / Village" value={newVillage} onChange={(e) => setNewVillage(e.target.value)} />
            <input type="text" placeholder="Phone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
            <input type="text" placeholder="UPI VPA" value={newVpa} onChange={(e) => setNewVpa(e.target.value)} />
            <button type="submit" className="btn-primary btn-sm">Save</button>
          </form>
        )}

        <label htmlFor="khata-search" className="sr-only">Search farmer</label>
        <input
          id="khata-search"
          type="text"
          placeholder={settings.uiLang === 'hi' ? 'नाम या गाँव खोजें…' : 'Search name or village…'}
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
                setEditing(false);
                navigate({ name: 'khata', farmerId: f.id });
              }}
            >
              <div>
                <div>{f.nameHi || f.nameEn}</div>
                <div className="label-en">{f.nameEn} · {f.village || '—'}</div>
              </div>
            </button>
          ))}
        </div>
      </aside>

      {/* Right ledger detail */}
      <section className="panel" aria-label="Farmer ledger statement">
        {!ledgerData ? (
          <p className="text-muted">{loading ? '…' : 'Select a farmer'}</p>
        ) : (
          <>
            <div className="panel-header">
              <div>
                <h2 style={{ margin: 0, fontSize: 20 }}>
                  {ledgerData.farmer.nameHi || ledgerData.farmer.nameEn}{' '}
                  <span className="label-en">{ledgerData.farmer.nameEn}</span>
                </h2>
                <div className="label-en">
                  {ledgerData.farmer.village || '—'} ·{' '}
                  {ledgerData.farmer.phone || 'No phone'} ·{' '}
                  {ledgerData.farmer.upiVpa || 'No UPI VPA'}
                </div>
              </div>
              <div className="no-print" style={{ display: 'flex', gap: 'var(--gap-2)' }}>
                <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing((v) => !v)}>
                  Edit
                </button>
                <button type="button" className="btn-primary btn-sm" onClick={() => window.print()}>
                  <PrintIcon /> Print
                </button>
              </div>
            </div>

            {editing && (
              <form onSubmit={handleSaveEdit} className="inline-farmer-form no-print" style={{ marginBottom: 'var(--gap-3)' }}>
                <input type="text" value={editHi} onChange={(e) => setEditHi(e.target.value)} placeholder="नाम (हिंदी)" />
                <input type="text" value={editEn} onChange={(e) => setEditEn(e.target.value)} placeholder="Name (English)" />
                <input type="text" value={editVillage} onChange={(e) => setEditVillage(e.target.value)} placeholder="गाँव" />
                <input type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="Phone" />
                <input type="text" value={editVpa} onChange={(e) => setEditVpa(e.target.value)} placeholder="UPI VPA" />
                <button type="submit" className="btn-primary btn-sm">Update</button>
              </form>
            )}

            <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-2)', marginBottom: 'var(--gap-3)', alignItems: 'flex-end' }}>
              <label>
                <div className="label-en">From</div>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </label>
              <label>
                <div className="label-en">To</div>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </label>
              <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                <div className="label-en">Ledger balance (Cr - Dr)</div>
                <strong className="mono">{formatINR(ledgerData.balancePaise)}</strong>
                {ledgerData.pendingPayoutPaise > 0 && (
                  <div className="label-en text-warn">
                    Pending payout: {formatINR(ledgerData.pendingPayoutPaise)}
                  </div>
                )}
              </div>
            </div>

            {ledgerData.entries.length === 0 ? (
              <p className="text-muted">No ledger entries in this range.</p>
            ) : (
              <table className="ruled-table">
                <thead>
                  <tr>
                    <th>दिनांक / Date</th>
                    <th>पर्ची / Slip</th>
                    <th>विवरण / Memo</th>
                    <th className="num">नामे / Dr</th>
                    <th className="num">जमा / Cr</th>
                    <th className="num">बाकी / Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerData.entries.map((e) => (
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
