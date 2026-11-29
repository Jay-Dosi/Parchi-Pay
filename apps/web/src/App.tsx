import React, { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_COMMODITIES,
  DEFAULT_INDORE_RATE_CARD,
  type Farmer,
  type RateCard,
  type Settlement,
  type Settings,
} from '@parchi/core';
import { api, type BootstrapPayload } from './api.js';
import { navigate, useHashRoute } from './router.js';
import { AajView } from './ui/aaj/AajView.js';
import { DarView } from './ui/dar/DarView.js';
import { HisaabView } from './ui/hisaab/HisaabView.js';
import { KhataView } from './ui/khata/KhataView.js';
import { AppShell } from './ui/shell/AppShell.js';
import { SlipRouteView } from './ui/slip/SlipRouteView.js';
import { VerifyView } from './ui/verify/VerifyView.js';

const FALLBACK_SETTINGS: Settings = {
  firmNameHi: 'श्री गणेश आढ़त (sample)',
  firmNameEn: 'Sri Ganesh Aadhat (sample)',
  proprietor: 'रामेश्वर पाटीदार (sample)',
  mandiNameHi: 'कृषि उपज मंडी, इंदौर',
  mandiNameEn: 'Krishi Upaj Mandi, Indore',
  licenceNo: 'MP-IND-0421 (sample)',
  uiLang: 'hi',
  slipSize: 'a5',
  upiCapPaise: 10_000_000,
  speechLang: 'hi-IN',
  confirmStep: 'risky',
  profile: 'demo',
  upiSplit: 'greedy',
};

export function App() {
  const route = useHashRoute();
  const [boot, setBoot] = useState<BootstrapPayload>({
    today: new Date().toISOString().slice(0, 10),
    settings: FALLBACK_SETTINGS,
    rateCard: DEFAULT_INDORE_RATE_CARD,
    farmers: [],
    commodities: DEFAULT_COMMODITIES,
    todaySettlements: [],
    bhavAverages: {},
    llm: { configured: false },
    demoRoutesEnabled: true,
  });
  const [serverUnreachable, setServerUnreachable] = useState(false);
  const [supersedesTarget, setSupersedesTarget] = useState<Settlement | null>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await api.bootstrap();
      setBoot(data);
      setServerUnreachable(false);
    } catch {
      setServerUnreachable(true);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Apply print size class to <body> and lang attribute to <html>
  useEffect(() => {
    document.documentElement.lang = boot.settings.uiLang;
    document.body.classList.remove('print-a5', 'print-thermal58');
    document.body.classList.add(
      boot.settings.slipSize === 'thermal58' ? 'print-thermal58' : 'print-a5',
    );
  }, [boot.settings.slipSize, boot.settings.uiLang]);

  // Periodic lightweight connectivity check when unreachable
  useEffect(() => {
    if (!serverUnreachable) return;
    const id = window.setInterval(() => {
      api
        .health()
        .then(() => loadBootstrap())
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(id);
  }, [serverUnreachable, loadBootstrap]);

  async function handleSettingsPatch(patch: Partial<Settings>) {
    setBoot((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
    try {
      const saved = await api.saveSettings(patch);
      setBoot((prev) => ({ ...prev, settings: saved }));
    } catch {
      // ignore if offline
    }
  }

  function handleFarmerCreated(f: Farmer) {
    setBoot((prev) => ({ ...prev, farmers: [...prev.farmers, f] }));
  }

  function handleFarmerUpdated(f: Farmer) {
    setBoot((prev) => ({
      ...prev,
      farmers: prev.farmers.map((x) => (x.id === f.id ? f : x)),
    }));
  }

  function handleSettlementConfirmed(s: Settlement) {
    setBoot((prev) => ({
      ...prev,
      todaySettlements: [
        {
          id: s.id,
          slipNo: s.slipNo,
          farmerId: s.farmerId,
          commodity: s.commodity,
          status: s.status,
          grams: s.inputs.grams,
          bhavPaisePerQuintal: s.inputs.bhavPaisePerQuintal,
          gross: s.lines.gross,
          payable: s.lines.payable,
          createdAt: s.createdAt,
          pendingChunks: s.payout.chunks.filter((c) => c.status === 'pending').length,
          totalChunks: s.payout.chunks.length,
          pendingUpiPaise: s.payout.chunks
            .filter((c) => c.status === 'pending' && c.channel === 'upi')
            .reduce((a, c) => a + c.amountPaise, 0),
          paidUpiPaise: s.payout.chunks
            .filter((c) => c.status === 'paid' && c.channel === 'upi')
            .reduce((a, c) => a + c.amountPaise, 0),
        },
        ...prev.todaySettlements,
      ],
    }));
  }

  function handleSettlementUpdated(s: Settlement) {
    setBoot((prev) => ({
      ...prev,
      todaySettlements: prev.todaySettlements.map((row) =>
        row.id === s.id
          ? {
              ...row,
              status: s.status,
              pendingChunks: s.payout.chunks.filter((c) => c.status === 'pending').length,
              totalChunks: s.payout.chunks.length,
              pendingUpiPaise: s.payout.chunks
                .filter((c) => c.status === 'pending' && c.channel === 'upi')
                .reduce((a, c) => a + c.amountPaise, 0),
              paidUpiPaise: s.payout.chunks
                .filter((c) => c.status === 'paid' && c.channel === 'upi')
                .reduce((a, c) => a + c.amountPaise, 0),
            }
          : row,
      ),
    }));
  }

  function handleReissue(voidedSlip: Settlement) {
    setSupersedesTarget(voidedSlip);
    navigate({ name: 'aaj' });
  }

  return (
    <AppShell
      settings={boot.settings}
      todayCount={boot.todaySettlements.length}
      todayDate={boot.today}
      route={route}
      serverUnreachable={serverUnreachable}
      onToggleLang={(uiLang) => void handleSettingsPatch({ uiLang })}
    >
      {route.name === 'aaj' && (
        <AajView
          settings={boot.settings}
          rateCard={boot.rateCard}
          farmers={boot.farmers}
          commodities={boot.commodities}
          todaySettlements={boot.todaySettlements}
          bhavAverages={boot.bhavAverages}
          llmConfigured={boot.llm.configured}
          serverUnreachable={serverUnreachable}
          supersedesTarget={supersedesTarget}
          onClearSupersedes={() => setSupersedesTarget(null)}
          onFarmerCreated={handleFarmerCreated}
          onFarmerUpdated={handleFarmerUpdated}
          onSettlementConfirmed={handleSettlementConfirmed}
          onSettlementUpdated={handleSettlementUpdated}
          onReissue={handleReissue}
          onSettingsChange={(p) => void handleSettingsPatch(p)}
        />
      )}

      {route.name === 'khata' && (
        <KhataView
          farmers={boot.farmers}
          selectedFarmerId={route.farmerId}
          settings={boot.settings}
          onFarmerCreated={handleFarmerCreated}
          onFarmerUpdated={handleFarmerUpdated}
        />
      )}

      {route.name === 'dar' && (
        <DarView
          rateCard={boot.rateCard}
          commodities={boot.commodities}
          settings={boot.settings}
          onRateCardSaved={(rc: RateCard) => setBoot((prev) => ({ ...prev, rateCard: rc }))}
        />
      )}

      {route.name === 'hisaab' && (
        <HisaabView
          today={boot.today}
          settings={boot.settings}
          demoRoutesEnabled={boot.demoRoutesEnabled}
          onSettingsSaved={(s) => setBoot((prev) => ({ ...prev, settings: s }))}
          onDataReloadNeeded={() => void loadBootstrap()}
        />
      )}

      {route.name === 'slip' && (
        <SlipRouteView
          settlementId={route.settlementId}
          farmers={boot.farmers}
          commodities={boot.commodities}
          settings={boot.settings}
          todaySettlements={boot.todaySettlements}
          onSettlementUpdated={handleSettlementUpdated}
          onFarmerUpdated={handleFarmerUpdated}
          onReissue={handleReissue}
        />
      )}

      {route.name === 'verify' && <VerifyView uiLang={boot.settings.uiLang} />}
    </AppShell>
  );
}
