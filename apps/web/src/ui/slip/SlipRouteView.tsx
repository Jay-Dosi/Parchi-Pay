import React, { useEffect, useState } from 'react';
import type { CommodityDef, Farmer, Settlement, Settings } from '@parchi/core';
import { api, type TodaySettlementSummary } from '../../api.js';
import { navigate } from '../../router.js';
import { PayoutPanel } from './PayoutPanel.js';
import { SlipView } from './SlipView.js';

interface SlipRouteViewProps {
  settlementId: string;
  farmers: Farmer[];
  commodities: CommodityDef[];
  settings: Settings;
  todaySettlements: TodaySettlementSummary[];
  onSettlementUpdated: (s: Settlement) => void;
  onFarmerUpdated: (f: Farmer) => void;
  onReissue: (s: Settlement) => void;
}

export function SlipRouteView({
  settlementId,
  farmers,
  commodities,
  settings,
  todaySettlements,
  onSettlementUpdated,
  onFarmerUpdated,
  onReissue,
}: SlipRouteViewProps) {
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [prevCarryForward, setPrevCarryForward] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .getSettlement(settlementId)
      .then(async (s) => {
        if (cancelled) return;
        setSettlement(s);
        try {
          const ledger = await api.getFarmerLedger(s.farmerId);
          if (!cancelled && ledger.balancePaise < 0) {
            setPrevCarryForward(-ledger.balancePaise);
          }
        } catch {
          // ignore
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Not found');
      });
    return () => {
      cancelled = true;
    };
  }, [settlementId]);

  if (error) {
    return (
      <div className="panel">
        <p className="text-stamp">{error}</p>
        <button type="button" className="btn-secondary" onClick={() => navigate({ name: 'aaj' })}>
          {settings.uiLang === 'hi' ? 'आज पर वापस जाएँ' : 'Back to Today'}
        </button>
      </div>
    );
  }

  if (!settlement) {
    return <div className="panel">…</div>;
  }

  const todayUpiTotal = todaySettlements.reduce(
    (acc, s) => acc + s.pendingUpiPaise + s.paidUpiPaise,
    0,
  );

  return (
    <div style={{ maxWidth: 740 }}>
      <SlipView
        settlement={settlement}
        farmer={farmers.find((f) => f.id === settlement.farmerId)}
        commodities={commodities}
        settings={settings}
        isReprint={true}
        previousCarryForwardPaise={prevCarryForward}
        onVoided={(u) => {
          setSettlement(u);
          onSettlementUpdated(u);
        }}
        onReissue={onReissue}
        onNextSlip={() => navigate({ name: 'aaj' })}
      />
      <PayoutPanel
        settlement={settlement}
        farmer={farmers.find((f) => f.id === settlement.farmerId)}
        settings={settings}
        todayUpiTotalPaise={todayUpiTotal}
        onSettlementUpdated={(u) => {
          setSettlement(u);
          onSettlementUpdated(u);
        }}
        onFarmerUpdated={onFarmerUpdated}
      />
    </div>
  );
}
