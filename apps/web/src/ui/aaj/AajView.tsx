import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyCorrection,
  computeSettlement,
  formatINR,
  formatWeightQuintals,
  isCorrectionUtterance,
  parseDeal,
  type CommodityDef,
  type DeductionOverrideInput,
  type DraftDealState,
  type Farmer,
  type ParsedDeal,
  type ParsedDeduction,
  type PayoutRecipientInput,
  type RateCard,
  type Settlement,
  type Settings,
  type ValueSource,
} from '@parchi/core';
import { api, HttpError, type TodaySettlementSummary } from '../../api.js';
import {
  computeSanityWarnings,
  loadDraftText,
  SAMPLE_BOLIS,
  saveDraftText,
} from '../../draft.js';
import { getDict } from '../../i18n/index.js';
import { navigate } from '../../router.js';
import { isReadbackSupported, speakCheckFigures, speakPrompt } from '../../voice/readback.js';
import { checkSpeechSupport, createSpeechController } from '../../voice/speech.js';
import { MicIcon, SpeakerIcon } from '../components/Icons.js';
import { PayoutPanel } from '../slip/PayoutPanel.js';
import { SlipView } from '../slip/SlipView.js';
import { ReviewTable } from './ReviewTable.js';
import { TranscriptMirror } from './TranscriptMirror.js';

interface AajViewProps {
  settings: Settings;
  rateCard: RateCard;
  farmers: Farmer[];
  commodities: CommodityDef[];
  todaySettlements: TodaySettlementSummary[];
  bhavAverages: Record<string, { avgPaise: number; count: number }>;
  llmConfigured: boolean;
  serverUnreachable: boolean;
  supersedesTarget?: Settlement | null;
  onClearSupersedes: () => void;
  onFarmerCreated: (f: Farmer) => void;
  onFarmerUpdated: (f: Farmer) => void;
  onSettlementConfirmed: (s: Settlement) => void;
  onSettlementUpdated: (s: Settlement) => void;
  onReissue: (s: Settlement) => void;
  onSettingsChange: (patch: Partial<Settings>) => void;
}

interface RecipientDraft {
  id: number;
  name: string;
  amountRupees: string;
  channel: 'upi' | 'bank';
  destination: string;
}

function parseRecipientAmount(value: string): number | null {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
}

export function AajView({
  settings,
  rateCard,
  farmers,
  commodities,
  todaySettlements,
  bhavAverages,
  llmConfigured,
  serverUnreachable,
  supersedesTarget,
  onClearSupersedes,
  onFarmerCreated,
  onFarmerUpdated,
  onSettlementConfirmed,
  onSettlementUpdated,
  onReissue,
  onSettingsChange,
}: AajViewProps) {
  const dict = getDict(settings.uiLang);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [rawText, setRawText] = useState<string>(() => loadDraftText());
  const rawTextRef = useRef(rawText);
  const followUpPendingRef = useRef(false);
  const [debouncedText, setDebouncedText] = useState<string>(rawText);
  const deferredText = useDeferredValue(debouncedText);

  // Manual overrides applied on top of voice parse
  const [manualFarmerId, setManualFarmerId] = useState<string | undefined>();
  const [manualCommodity, setManualCommodity] = useState<string | undefined>();
  const [manualGrams, setManualGrams] = useState<number | undefined>();
  const [manualBhavPaise, setManualBhavPaise] = useState<number | undefined>();
  const [manualBags, setManualBags] = useState<number | undefined>();
  const [manualCashPaise, setManualCashPaise] = useState<number | undefined>();
  const [manualDeductions, setManualDeductions] = useState<Record<string, DeductionOverrideInput>>({});
  const [sources, setSources] = useState<{
    farmer?: ValueSource;
    commodity?: ValueSource;
    weight?: ValueSource;
    bhav?: ValueSource;
    cash?: ValueSource;
  }>({});

  // Mic state
  const speechSupport = useMemo(() => checkSpeechSupport(), []);
  const [listening, setListening] = useState(false);
  const [fromMic, setFromMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const speechCtrlRef = useRef<ReturnType<typeof createSpeechController> | null>(null);

  // Confirm & UI state
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [confirmedSlip, setConfirmedSlip] = useState<Settlement | null>(null);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [additionalRecipients, setAdditionalRecipients] = useState<RecipientDraft[]>([]);
  const [defaultRecipientChannel, setDefaultRecipientChannel] = useState<'upi' | 'bank'>('upi');
  const [defaultRecipientDestination, setDefaultRecipientDestination] = useState<string | undefined>();
  const recipientIdRef = useRef(0);

  // Inline Add Farmer state
  const [addFarmerOpen, setAddFarmerOpen] = useState(false);
  const [newFarmerHi, setNewFarmerHi] = useState('');
  const [newFarmerEn, setNewFarmerEn] = useState('');
  const [newFarmerVillage, setNewFarmerVillage] = useState('');
  const [newFarmerPhone, setNewFarmerPhone] = useState('');
  const [newFarmerVpa, setNewFarmerVpa] = useState('');

  // Optional AI assist state
  const [aiConfirmNotice, setAiConfirmNotice] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiSuggestion, setAiSuggestion] = useState<{
    farmerName?: string;
    commodity?: string;
    quintals?: number;
    kilos?: number;
    bhavRupees?: number;
    bags?: number;
    cashAdvanceRupees?: number;
  } | null>(null);

  // Autofocus on desktop (>= 900px) on load; never force keyboard open on mobile
  useEffect(() => {
    if (window.innerWidth >= 900 && !confirmedSlip) {
      textareaRef.current?.focus();
    }
  }, [confirmedSlip]);

  // Save draft to sessionStorage & debounce parse at 120ms
  useEffect(() => {
    rawTextRef.current = rawText;
    saveDraftText(rawText);
    const id = window.setTimeout(() => setDebouncedText(rawText), 120);
    return () => window.clearTimeout(id);
  }, [rawText]);

  // Pre-fill when reissuing a voided slip
  useEffect(() => {
    if (!supersedesTarget) return;
    setConfirmedSlip(null);
    rawTextRef.current = supersedesTarget.rawUtterance || '';
    setRawText(supersedesTarget.rawUtterance || '');
    setManualFarmerId(supersedesTarget.farmerId);
    setManualCommodity(supersedesTarget.commodity);
    setManualGrams(supersedesTarget.inputs.grams);
    setManualBhavPaise(supersedesTarget.inputs.bhavPaisePerQuintal);
    setManualBags(supersedesTarget.inputs.bags);
    setManualCashPaise(supersedesTarget.lines.cashPaid);
    setManualDeductions(supersedesTarget.inputs.overrides ?? {});
    setSources({ farmer: 'manual', commodity: 'manual', weight: 'manual', bhav: 'manual', cash: 'manual' });
  }, [supersedesTarget]);

  // Mic visual level pulse while listening (CSS width only, no animation library)
  useEffect(() => {
    if (!listening) {
      setMicLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      setMicLevel((prev) => (prev === 75 ? 45 : 75));
    }, 350);
    return () => window.clearInterval(id);
  }, [listening]);

  // Parse utterance (pure, < 10ms)
  const parsed: ParsedDeal | null = useMemo(() => {
    if (!deferredText.trim()) return null;
    // Handle multi-line text where trailing line may be a correction (Flow B)
    const lines = deferredText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const baseLine = lines[0] ?? '';
    const baseParsed = parseDeal(baseLine, {
      rateCard,
      profile: settings.profile,
      farmers,
      commodities,
      fromMic,
    });
    // Apply subsequent correction lines cleanly
    if (lines.length > 1) {
      let draft: DraftDealState = {
        farmerId: baseParsed.farmer?.matchedFarmerId,
        commodity: baseParsed.commodity?.value,
        grams: baseParsed.weightGrams?.value,
        bhavPaisePerQuintal: baseParsed.bhavPaisePerQuintal?.value,
        bags: baseParsed.bags?.value,
        cashAdvancesPaise: baseParsed.cashAdvancesPaise.map((c) => c.value),
        overrides: { ...baseParsed.deductions },
        cashAtSettlementPaise: 0,
      };
      for (let idx = 1; idx < lines.length; idx++) {
        const line = lines[idx]!;
        if (isCorrectionUtterance(line)) {
          const res = applyCorrection(draft, line, {
            rateCard,
            profile: settings.profile,
            farmers,
            commodities,
          });
          draft = { ...res.draft, overrides: { ...res.draft.overrides } };
        }
      }
      if (draft.bhavPaisePerQuintal !== undefined && baseParsed.bhavPaisePerQuintal) {
        baseParsed.bhavPaisePerQuintal.value = draft.bhavPaisePerQuintal;
      } else if (draft.bhavPaisePerQuintal !== undefined) {
        baseParsed.bhavPaisePerQuintal = {
          value: draft.bhavPaisePerQuintal,
          source: 'voice',
          confidence: 'exact',
          spans: [],
        };
      }
      if (draft.grams !== undefined && baseParsed.weightGrams) {
        baseParsed.weightGrams.value = draft.grams;
      }
      if (draft.cashAdvancesPaise.length > 0) {
        baseParsed.cashAdvancesPaise = draft.cashAdvancesPaise.map((v) => ({
          value: v,
          source: 'voice',
          confidence: 'exact',
          spans: [],
        }));
      }
      const nextDeductions: Record<string, ParsedDeduction> = {};
      for (const [k, ov] of Object.entries(draft.overrides)) {
        const existing = baseParsed.deductions[k];
        nextDeductions[k] = {
          key: k,
          confidence: existing?.confidence ?? 'exact',
          spans: existing?.spans ?? [],
          source: ov.source ?? existing?.source ?? 'voice',
          ...(ov.basis ? { basis: ov.basis } : {}),
          ...(ov.rate !== undefined ? { rate: ov.rate } : {}),
          ...(ov.removed ? { removed: true } : {}),
        };
      }
      baseParsed.deductions = nextDeductions;
    }
    return baseParsed;
  }, [deferredText, rateCard, settings.profile, farmers, commodities, fromMic]);

  // Effective field values (manual edits take precedence over parsed slots)
  const effectiveFarmerId = manualFarmerId ?? parsed?.farmer?.matchedFarmerId;
  const effectiveFarmer = farmers.find((f) => f.id === effectiveFarmerId);
  const effectiveCommodity = manualCommodity ?? parsed?.commodity?.value;
  const effectiveGrams = manualGrams ?? parsed?.weightGrams?.value;
  const effectiveBhavPaise = manualBhavPaise ?? parsed?.bhavPaisePerQuintal?.value;
  const effectiveBags = manualBags ?? parsed?.bags?.value;
  const effectiveCashPaise =
    manualCashPaise ??
    (parsed ? parsed.cashAdvancesPaise.reduce((a, c) => a + c.value, 0) : 0);

  useEffect(() => {
    setAdditionalRecipients([]);
    setDefaultRecipientChannel('upi');
    setDefaultRecipientDestination(undefined);
  }, [effectiveFarmerId]);

  const effectiveOverrides = useMemo(() => {
    const merged: Record<string, DeductionOverrideInput> = {};
    if (parsed) {
      for (const [k, d] of Object.entries(parsed.deductions)) {
        merged[k] = {
          ...(d.basis ? { basis: d.basis } : {}),
          ...(d.rate !== undefined ? { rate: d.rate } : {}),
          ...(d.removed ? { removed: true } : {}),
          source: d.source,
        };
      }
    }
    for (const [k, ov] of Object.entries(manualDeductions)) {
      merged[k] = { ...(merged[k] ?? {}), ...ov };
    }
    return merged;
  }, [parsed, manualDeductions]);

  const effectiveSources = {
    farmer: sources.farmer ?? (parsed?.farmer?.matchedFarmerId ? 'voice' : undefined),
    commodity: sources.commodity ?? parsed?.commodity?.source,
    weight: sources.weight ?? parsed?.weightGrams?.source,
    bhav: sources.bhav ?? parsed?.bhavPaisePerQuintal?.source,
    cash: sources.cash ?? (parsed && parsed.cashAdvancesPaise.length > 0 ? 'voice' : undefined),
  };

  const settlementInputs = useMemo(() => {
    if (!effectiveCommodity || !effectiveGrams || !effectiveBhavPaise) {
      return null;
    }
    return {
      farmerId: effectiveFarmerId ?? 'draft_farmer',
      commodity: effectiveCommodity,
      grams: effectiveGrams,
      bhavPaisePerQuintal: effectiveBhavPaise,
      ...(effectiveBags !== undefined ? { bags: effectiveBags } : {}),
      cashAdvancesPaise: effectiveCashPaise > 0 ? [effectiveCashPaise] : [],
      overrides: effectiveOverrides,
    };
  }, [
    effectiveFarmerId,
    effectiveCommodity,
    effectiveGrams,
    effectiveBhavPaise,
    effectiveBags,
    effectiveCashPaise,
    effectiveOverrides,
  ]);

  const previewBaseSettlement = useMemo(
    () =>
      settlementInputs
        ? computeSettlement(settlementInputs, rateCard, settings.profile, {
            upiCapPaise: settings.upiCapPaise,
            upiSplit: settings.upiSplit,
          })
        : null,
    [settlementInputs, rateCard, settings.profile, settings.upiCapPaise, settings.upiSplit],
  );

  const additionalRecipientAmounts = useMemo(
    () =>
      additionalRecipients.map((recipient) => parseRecipientAmount(recipient.amountRupees)),
    [additionalRecipients],
  );
  const additionalRecipientTotalPaise = additionalRecipientAmounts.reduce<number>(
    (total, amount) => total + (amount ?? 0),
    0,
  );
  const defaultRecipientAmountPaise = Math.max(
    0,
    (previewBaseSettlement?.lines.payable ?? 0) - additionalRecipientTotalPaise,
  );
  const effectiveDefaultDestination =
    defaultRecipientDestination ?? effectiveFarmer?.upiVpa ?? '';
  const additionalRecipientsValid = additionalRecipients.every((recipient, index) => {
    const amount = additionalRecipientAmounts[index];
    return Boolean(
      recipient.name.trim() &&
        amount !== null &&
        amount !== undefined &&
        amount > 0 &&
        recipient.destination.trim(),
    );
  });
  const recipientAllocationsValid = Boolean(
    previewBaseSettlement &&
      effectiveFarmer &&
      additionalRecipientTotalPaise <= previewBaseSettlement.lines.payable &&
      additionalRecipientsValid &&
      (defaultRecipientAmountPaise === 0 || effectiveDefaultDestination.trim()),
  );

  const payoutRecipientInputs = useMemo<PayoutRecipientInput[] | null>(() => {
    if (!previewBaseSettlement || !recipientAllocationsValid || !effectiveFarmer) return null;
    const recipients: PayoutRecipientInput[] = [];
    if (defaultRecipientAmountPaise > 0) {
      recipients.push({
        name: effectiveFarmer.nameEn || effectiveFarmer.nameHi,
        amountPaise: defaultRecipientAmountPaise,
        channel: defaultRecipientChannel,
        destination: effectiveDefaultDestination,
      });
    }
    additionalRecipients.forEach((recipient, index) => {
      const amountPaise = additionalRecipientAmounts[index];
      if (amountPaise == null || amountPaise === 0) return;
      recipients.push({
        name: recipient.name.trim(),
        amountPaise,
        channel: recipient.channel,
        destination: recipient.destination.trim(),
      });
    });
    return recipients;
  }, [
    previewBaseSettlement,
    recipientAllocationsValid,
    effectiveFarmer,
    defaultRecipientAmountPaise,
    defaultRecipientChannel,
    effectiveDefaultDestination,
    additionalRecipients,
    additionalRecipientAmounts,
  ]);

  // Live preview settlement
  const previewSettlement = useMemo(() => {
    if (!settlementInputs || !previewBaseSettlement || !payoutRecipientInputs) {
      return previewBaseSettlement;
    }
    return computeSettlement(settlementInputs, rateCard, settings.profile, {
      upiCapPaise: settings.upiCapPaise,
      upiSplit: settings.upiSplit,
      payoutRecipients: payoutRecipientInputs,
    });
  }, [
    settlementInputs,
    previewBaseSettlement,
    payoutRecipientInputs,
    rateCard,
    settings.profile,
    settings.upiCapPaise,
    settings.upiSplit,
  ]);

  const sanityWarnings = useMemo(
    () =>
      computeSanityWarnings({
        settlement: previewSettlement,
        parsed,
        farmerId: effectiveFarmerId,
        commodity: effectiveCommodity,
        grams: effectiveGrams,
        bhavPaise: effectiveBhavPaise,
        bhavAverages,
        todaySettlements,
      }),
    [
      previewSettlement,
      parsed,
      effectiveFarmerId,
      effectiveCommodity,
      effectiveGrams,
      effectiveBhavPaise,
      bhavAverages,
      todaySettlements,
    ],
  );

  const hasBagFlag = Boolean(
    previewSettlement?.flags?.some((f) => f.startsWith('bag_count_needed:')),
  );
  const hasWeightAmbiguity = Boolean(parsed?.ambiguities.some((a) => a.field === 'weight') && !manualGrams);

  const canConfirm =
    Boolean(effectiveFarmerId) &&
    Boolean(effectiveCommodity) &&
    Boolean(effectiveGrams && effectiveGrams > 0) &&
    Boolean(effectiveBhavPaise && effectiveBhavPaise > 0) &&
    Boolean(previewSettlement) &&
    recipientAllocationsValid &&
    !hasBagFlag &&
    !hasWeightAmbiguity &&
    !serverUnreachable;

  function handleClear() {
    speechCtrlRef.current?.stop();
    rawTextRef.current = '';
    followUpPendingRef.current = false;
    setRawText('');
    setDebouncedText('');
    setFromMic(false);
    setManualFarmerId(undefined);
    setManualCommodity(undefined);
    setManualGrams(undefined);
    setManualBhavPaise(undefined);
    setManualBags(undefined);
    setManualCashPaise(undefined);
    setManualDeductions({});
    setSources({});
    setConfirmSheetOpen(false);
    setConfirmError('');
    setAiSuggestion(null);
    setAiConfirmNotice(false);
    setAdditionalRecipients([]);
    setDefaultRecipientChannel('upi');
    setDefaultRecipientDestination(undefined);
    setConfirmedSlip(null);
    onClearSupersedes();
    if (window.innerWidth >= 900) {
      textareaRef.current?.focus();
    }
  }

  function toggleMic() {
    if (listening) {
      speechCtrlRef.current?.stop();
      return;
    }
    const isFollowUp = followUpPendingRef.current;
    const baseText = rawTextRef.current.trim();
    const ctrl = createSpeechController({
      lang: settings.speechLang,
      onInterim: (transcript) => {
        setFromMic(true);
        const nextText = isFollowUp && baseText
          ? `${baseText} ${transcript}`.trim()
          : transcript;
        rawTextRef.current = nextText;
        setRawText(nextText);
        setDebouncedText(nextText);
      },
      onEnd: () => {
        const currentText = rawTextRef.current.trim();
        if (!currentText) return;
        const parsedAtEnd = parseDeal(currentText, {
          rateCard,
          profile: settings.profile,
          farmers,
          commodities,
          fromMic: true,
        });
        const missing = parsedAtEnd.missingRequired.filter((field) => {
          if (field === 'farmer') return !manualFarmerId;
          if (field === 'commodity') return !manualCommodity;
          if (field === 'weight') return !manualGrams;
          return !manualBhavPaise;
        });
        if (
          !manualFarmerId &&
          !parsedAtEnd.farmer?.matchedFarmerId &&
          !missing.includes('farmer')
        ) {
          missing.unshift('farmer');
        }
        followUpPendingRef.current = missing.length > 0;
        if (missing.length === 0) return;

        const promptDict = getDict(settings.speechLang === 'hi-IN' ? 'hi' : 'en');
        const field = missing[0]!;
        let prompt: string;
        if (field === 'farmer') {
          const farmer = parsedAtEnd.farmer;
          if (farmer && farmer.candidates.length > 1) {
            prompt = promptDict.aaj.missingFollowUp.farmerAmbiguous;
          } else if (farmer && farmer.candidates.length === 0) {
            prompt = promptDict.aaj.missingFollowUp.newFarmer.replace('{name}', farmer.value);
          } else {
            prompt = promptDict.aaj.missingFollowUp.farmer;
          }
        } else {
          prompt = promptDict.aaj.missingFollowUp[field];
        }
        speakPrompt(prompt, settings.speechLang);
      },
      onStateChange: (isOn) => setListening(isOn),
      onError: () => setListening(false),
    });
    speechCtrlRef.current = ctrl;
    ctrl.start();
  }

  async function executeConfirm() {
    if (
      !canConfirm ||
      !previewSettlement ||
      !payoutRecipientInputs ||
      !effectiveFarmerId ||
      !effectiveCommodity ||
      !effectiveGrams ||
      !effectiveBhavPaise
    ) {
      return;
    }
    setConfirmBusy(true);
    setConfirmError('');
    try {
      const created = await api.confirmSettlement({
        farmerId: effectiveFarmerId,
        commodity: effectiveCommodity,
        grams: effectiveGrams,
        bhavPaisePerQuintal: effectiveBhavPaise,
        ...(effectiveBags !== undefined ? { bags: effectiveBags } : {}),
        cashAdvancesPaise: effectiveCashPaise > 0 ? [effectiveCashPaise] : [],
        overrides: effectiveOverrides,
        rawUtterance: rawText.trim(),
        payoutRecipients: payoutRecipientInputs,
        ...(supersedesTarget ? { supersedes: supersedesTarget.id } : {}),
        expectedPayablePaise: previewSettlement.lines.payable,
      });
      setConfirmedSlip(created);
      setConfirmSheetOpen(false);
      onClearSupersedes();
      onSettlementConfirmed(created);
    } catch (err) {
      if (err instanceof HttpError) {
        setConfirmError(err.message);
      } else {
        setConfirmError(dict.aaj.serverDown);
      }
    } finally {
      setConfirmBusy(false);
    }
  }

  function handleConfirmClick() {
    if (!canConfirm) return;
    const needSheet =
      settings.confirmStep === 'always' ||
      (settings.confirmStep === 'risky' && sanityWarnings.length > 0);
    if (needSheet && !confirmSheetOpen) {
      setConfirmSheetOpen(true);
      return;
    }
    void executeConfirm();
  }

  // Global keyboard shortcuts: Ctrl/Cmd+Enter confirms, Alt+N next slip, / focuses textarea
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (canConfirm && !confirmedSlip) {
          e.preventDefault();
          handleConfirmClick();
        }
      } else if (e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        handleClear();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        textareaRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function handleCreateInlineFarmer(e: React.FormEvent) {
    e.preventDefault();
    if (!newFarmerHi.trim() && !newFarmerEn.trim()) return;
    const created = await api.createFarmer({
      nameHi: newFarmerHi.trim() || newFarmerEn.trim(),
      nameEn: newFarmerEn.trim() || newFarmerHi.trim(),
      village: newFarmerVillage.trim(),
      phone: newFarmerPhone.trim(),
      upiVpa: newFarmerVpa.trim(),
      aliases: newFarmerEn.trim() ? [newFarmerEn.trim().toLowerCase().split(' ')[0]!] : [],
    });
    onFarmerCreated(created);
    setManualFarmerId(created.id);
    setSources((s) => ({ ...s, farmer: 'manual' }));
    followUpPendingRef.current = Boolean(parsed?.missingRequired.some((field) => field !== 'farmer'));
    setAddFarmerOpen(false);
    setNewFarmerHi('');
    setNewFarmerEn('');
    setNewFarmerVillage('');
    setNewFarmerPhone('');
    setNewFarmerVpa('');
  }

  async function handleRunAiAssist() {
    if (!llmConfigured || !rawText.trim()) return;
    setAiBusy(true);
    setAiError('');
    try {
      const res = await api.assistParse(rawText);
      setAiSuggestion(res.suggestion);
      setAiConfirmNotice(false);
    } catch {
      setAiError(dict.aaj.aiUnavailable);
    } finally {
      setAiBusy(false);
    }
  }

  const todayUpiTotal = todaySettlements.reduce(
    (acc, s) => acc + s.pendingUpiPaise + s.paidUpiPaise,
    0,
  );

  const showAiAssistOption =
    parsed && (parsed.unparsedTokens.length > 0 || parsed.missingRequired.length > 0);

  return (
    <div>
      <div className="aaj-grid">
        {/* Left column: Boliye / Speak */}
        <section className="panel no-print" aria-label="Speak and dictate">
          <div className="panel-header">
            <div>
              <span className="label-hi">{dict.aaj.speakTitle}</span>{' '}
              <span className="label-en">{dict.aaj.speakSub}</span>
            </div>
            {supersedesTarget && (
              <span className="text-stamp" style={{ fontSize: 13 }}>
                {dict.aaj.reissuingNote} {supersedesTarget.slipNo}
              </span>
            )}
          </div>

          <label htmlFor="boli-input" className="sr-only">
            {dict.aaj.speakTitle}
          </label>
          <textarea
            id="boli-input"
            ref={textareaRef}
            className="boli-textarea"
            lang="hi"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            enterKeyHint="done"
            placeholder={dict.aaj.placeholder}
            value={rawText}
            onChange={(e) => {
              setFromMic(false);
              followUpPendingRef.current = false;
              rawTextRef.current = e.target.value;
              setRawText(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                setDebouncedText(rawText);
              }
            }}
          />

          <div className="mic-row">
            {speechSupport.supported && (
              <>
                <button
                  type="button"
                  className={listening ? 'btn-danger' : 'btn-secondary'}
                  onClick={toggleMic}
                >
                  <MicIcon /> {listening ? dict.aaj.micStop : dict.aaj.micStart}
                </button>
                <select
                  aria-label="Speech language"
                  value={settings.speechLang}
                  onChange={(e) =>
                    onSettingsChange({ speechLang: e.target.value as 'hi-IN' | 'en-IN' })
                  }
                >
                  <option value="hi-IN">hi-IN</option>
                  <option value="en-IN">en-IN</option>
                </select>
                {listening && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--gap-2)' }} aria-live="polite">
                    <span className="text-stamp" style={{ fontSize: 14 }}>
                      {dict.aaj.listening}
                    </span>
                    <div className="mic-level-track" aria-hidden="true">
                      <div className="mic-level-fill" style={{ width: `${micLevel}%` }} />
                    </div>
                  </div>
                )}
              </>
            )}

            <button type="button" className="btn-ghost" onClick={handleClear}>
              {dict.aaj.clear}
            </button>
          </div>

          {!speechSupport.supported && (
            <p className="mic-unsupported-note">{dict.aaj.micUnsupported}</p>
          )}

          <TranscriptMirror rawText={rawText} parsed={parsed} dict={dict} />

          {/* Farmer disambiguation / Add farmer */}
          {parsed?.farmer && !effectiveFarmerId && parsed.farmer.candidates.length > 1 && (
            <div className="warnings-box" style={{ marginTop: 'var(--gap-2)' }}>
              <div>
                {parsed.farmer.candidates.length} {dict.aaj.matchedFarmersNote} ({parsed.farmer.value})
              </div>
              <div className="farmer-disambig">
                {parsed.farmer.candidates.map((c) => (
                  <button
                    key={c.farmer.id}
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => {
                      setManualFarmerId(c.farmer.id);
                      setSources((s) => ({ ...s, farmer: 'voice' }));
                    }}
                  >
                    {(settings.uiLang === 'hi'
                      ? c.farmer.nameHi || c.farmer.nameEn
                      : c.farmer.nameEn || c.farmer.nameHi)}{' '}
                    ({c.farmer.village})
                  </button>
                ))}
              </div>
            </div>
          )}

          {parsed &&
            !effectiveFarmerId &&
            (!parsed.farmer || parsed.farmer.candidates.length === 0) && (
              <div style={{ marginTop: 'var(--gap-2)' }}>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => {
                    setNewFarmerEn(parsed.farmer?.value ?? '');
                    setAddFarmerOpen((v) => !v);
                  }}
                >
                  + {dict.aaj.addFarmer}
                  {parsed.farmer ? ` "${parsed.farmer.value}"` : ''}
                </button>
              </div>
            )}

          {addFarmerOpen && (
            <form onSubmit={handleCreateInlineFarmer} className="inline-farmer-form">
              <input
                type="text"
                placeholder={dict.aaj.nameHiPh}
                value={newFarmerHi}
                onChange={(e) => setNewFarmerHi(e.target.value)}
              />
              <input
                type="text"
                placeholder={dict.aaj.nameEnPh}
                value={newFarmerEn}
                onChange={(e) => setNewFarmerEn(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder={dict.aaj.villagePh}
                value={newFarmerVillage}
                onChange={(e) => setNewFarmerVillage(e.target.value)}
              />
              <input
                type="text"
                placeholder={dict.aaj.phonePh}
                value={newFarmerPhone}
                onChange={(e) => setNewFarmerPhone(e.target.value)}
              />
              <input
                type="text"
                placeholder={dict.aaj.vpaPh}
                value={newFarmerVpa}
                onChange={(e) => setNewFarmerVpa(e.target.value)}
              />
              <button type="submit" className="btn-primary btn-sm">
                {dict.aaj.saveFarmer}
              </button>
            </form>
          )}

          {llmConfigured && showAiAssistOption && (
            <div style={{ marginTop: 'var(--gap-3)' }}>
              {!aiConfirmNotice ? (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setAiConfirmNotice(true)}
                >
                  {dict.aaj.aiAsk}
                </button>
              ) : (
                <div className="warnings-box">
                  <div>{dict.aaj.aiNotice}</div>
                  <div style={{ display: 'flex', gap: 'var(--gap-2)', marginTop: 'var(--gap-1)' }}>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={handleRunAiAssist}
                      disabled={aiBusy}
                    >
                      {aiBusy ? '…' : dict.common.send}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => setAiConfirmNotice(false)}
                    >
                      {dict.common.cancel}
                    </button>
                  </div>
                </div>
              )}
              {aiError && <div className="label-en">{aiError}</div>}
              {aiSuggestion && (
                <div className="warnings-box">
                  <div className="label-en">{dict.aaj.aiTapToApply}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--gap-1)', marginTop: 'var(--gap-1)' }}>
                    {aiSuggestion.commodity && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          setManualCommodity(aiSuggestion.commodity);
                          setSources((s) => ({ ...s, commodity: 'ai' }));
                        }}
                      >
                        Maal: {aiSuggestion.commodity}
                      </button>
                    )}
                    {(aiSuggestion.quintals || aiSuggestion.kilos) && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          const g =
                            Math.round((aiSuggestion.quintals ?? 0) * 100_000) +
                            Math.round((aiSuggestion.kilos ?? 0) * 1_000);
                          setManualGrams(g);
                          setSources((s) => ({ ...s, weight: 'ai' }));
                        }}
                      >
                        Tol: {aiSuggestion.quintals ?? 0}q {aiSuggestion.kilos ?? 0}kg
                      </button>
                    )}
                    {aiSuggestion.bhavRupees && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          setManualBhavPaise(Math.round(aiSuggestion.bhavRupees! * 100));
                          setSources((s) => ({ ...s, bhav: 'ai' }));
                        }}
                      >
                        Bhav: ₹{aiSuggestion.bhavRupees}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sample bolis */}
          <div className="sample-bolis">
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => setSamplesOpen((o) => !o)}
              aria-expanded={samplesOpen}
            >
              {dict.aaj.sampleBolis} {samplesOpen ? '▾' : '▸'}
            </button>
            {samplesOpen && (
              <div className="sample-boli-list">
                {SAMPLE_BOLIS.map((sb, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="sample-boli-btn"
                    onClick={() => {
                      setConfirmedSlip(null);
                      setAdditionalRecipients([]);
                      setDefaultRecipientChannel('upi');
                      setDefaultRecipientDestination(undefined);
                      setManualFarmerId(undefined);
                      setManualCommodity(undefined);
                      setManualGrams(undefined);
                      setManualBhavPaise(undefined);
                      setManualBags(undefined);
                      setManualCashPaise(undefined);
                      setManualDeductions({});
                      setSources({});
                      setRawText(sb.text);
                      setDebouncedText(sb.text);
                    }}
                  >
                    <div>
                      <strong>{uiLangHighlight(sb, settings.uiLang)}</strong>
                      <div className="label-en">{sb.text}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right column: Review table OR Confirmed Slip + Payout */}
        <section className="panel" aria-label="Settlement review and slip">
          {confirmedSlip ? (
            <>
              <SlipView
                settlement={confirmedSlip}
                farmer={farmers.find((f) => f.id === confirmedSlip.farmerId)}
                commodities={commodities}
                settings={settings}
                onVoided={(updated) => {
                  setConfirmedSlip(updated);
                  onSettlementUpdated(updated);
                }}
                onReissue={onReissue}
                onNextSlip={handleClear}
              />
              <PayoutPanel
                settlement={confirmedSlip}
                farmer={farmers.find((f) => f.id === confirmedSlip.farmerId)}
                settings={settings}
                todayUpiTotalPaise={todayUpiTotal}
                onSettlementUpdated={(updated) => {
                  setConfirmedSlip(updated);
                  onSettlementUpdated(updated);
                }}
                onFarmerUpdated={onFarmerUpdated}
              />
            </>
          ) : (
            <>
              <div className="panel-header">
                <div>
                  <span className="label-hi">{dict.aaj.settlementTitle}</span>{' '}
                  <span className="label-en">{dict.aaj.settlementSub}</span>
                </div>
              </div>

              {/* Check strip */}
              <div className="check-strip" aria-live="polite">
                <div>
                  <div className="check-metric-label">{dict.aaj.tol}</div>
                  <div className="check-metric-val">
                    {effectiveGrams ? formatWeightQuintals(effectiveGrams) : '—'}
                  </div>
                </div>
                <div>
                  <div className="check-metric-label">{dict.aaj.bhav}</div>
                  <div className="check-metric-val">
                    {effectiveBhavPaise
                      ? formatINR(effectiveBhavPaise, { showSymbol: false, showDecimals: false })
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="check-metric-label">{dict.aaj.payable}</div>
                  <div className="check-metric-val">
                    {previewSettlement
                      ? formatINR(previewSettlement.lines.payable, { showDecimals: false })
                      : '—'}
                  </div>
                </div>
                <div className="sunao-wrap">
                  {isReadbackSupported() && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={!effectiveGrams || !effectiveBhavPaise || !previewSettlement}
                      onClick={() => {
                        if (effectiveGrams && effectiveBhavPaise && previewSettlement) {
                          speakCheckFigures(
                            effectiveGrams,
                            effectiveBhavPaise,
                            previewSettlement.lines.payable,
                          );
                        }
                      }}
                    >
                      <SpeakerIcon /> {dict.aaj.sunao}
                    </button>
                  )}
                </div>
              </div>

              <ReviewTable
                dict={dict}
                uiLang={settings.uiLang}
                profile={settings.profile}
                parsed={parsed}
                settlement={previewSettlement}
                farmers={farmers}
                commodities={commodities}
                selectedFarmer={effectiveFarmer}
                commodityKey={effectiveCommodity}
                grams={effectiveGrams}
                bhavPaise={effectiveBhavPaise}
                bags={effectiveBags}
                cashPaise={effectiveCashPaise}
                sources={effectiveSources}
                onEditFarmer={(fid) => {
                  setManualFarmerId(fid);
                  setSources((s) => ({ ...s, farmer: 'manual' }));
                }}
                onEditCommodity={(c) => {
                  setManualCommodity(c);
                  setSources((s) => ({ ...s, commodity: 'manual' }));
                }}
                onEditWeight={(g) => {
                  setManualGrams(g);
                  setSources((s) => ({ ...s, weight: 'manual' }));
                }}
                onEditBhav={(b) => {
                  setManualBhavPaise(b);
                  setSources((s) => ({ ...s, bhav: 'manual' }));
                }}
                onEditBags={(bg) => setManualBags(bg)}
                onEditCash={(cp) => {
                  setManualCashPaise(cp);
                  setSources((s) => ({ ...s, cash: 'manual' }));
                }}
                onEditDeductionRate={(key, rate) =>
                  setManualDeductions((prev) => ({
                    ...prev,
                    [key]: { ...(prev[key] ?? {}), rate, removed: false, source: 'manual' },
                  }))
                }
                onToggleDeductionRemoved={(key, removed) =>
                  setManualDeductions((prev) => ({
                    ...prev,
                    [key]: { ...(prev[key] ?? {}), removed, source: 'manual' },
                  }))
                }
              />

              {previewBaseSettlement && effectiveFarmer && (
                <section className="payout-recipients no-print" aria-label={dict.aaj.recipientTitle}>
                  <div className="panel-header">
                    <span className="label-hi">{dict.aaj.recipientTitle}</span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => {
                        recipientIdRef.current += 1;
                        setAdditionalRecipients((recipients) => [
                          ...recipients,
                          {
                            id: recipientIdRef.current,
                            name: '',
                            amountRupees: '',
                            channel: 'upi',
                            destination: '',
                          },
                        ]);
                      }}
                    >
                      {dict.aaj.addRecipient}
                    </button>
                  </div>

                  <div className="payout-recipient-list">
                    <div className="payout-recipient-row">
                      <div>
                        <div className="label-en">{dict.aaj.defaultRecipient}</div>
                        <strong>{effectiveFarmer.nameEn || effectiveFarmer.nameHi}</strong>
                      </div>
                      <div>
                        <div className="label-en">{dict.aaj.recipientAmount}</div>
                        <strong className="mono">{formatINR(defaultRecipientAmountPaise)}</strong>
                      </div>
                      <label>
                        <span className="label-en">{dict.aaj.recipientChannel}</span>
                        <select
                          value={defaultRecipientChannel}
                          onChange={(e) => {
                            setDefaultRecipientChannel(e.target.value as 'upi' | 'bank');
                            setDefaultRecipientDestination('');
                          }}
                        >
                          <option value="upi">UPI</option>
                          <option value="bank">Bank</option>
                        </select>
                      </label>
                      <label>
                        <span className="label-en">{dict.aaj.recipientDestination}</span>
                        <input
                          type="text"
                          value={effectiveDefaultDestination}
                          onChange={(e) => setDefaultRecipientDestination(e.target.value)}
                          placeholder={
                            defaultRecipientChannel === 'upi'
                              ? dict.aaj.upiDestinationPh
                              : dict.aaj.bankDestinationPh
                          }
                          aria-invalid={defaultRecipientAmountPaise > 0 && !effectiveDefaultDestination.trim()}
                          required={defaultRecipientAmountPaise > 0}
                        />
                      </label>
                    </div>

                    {additionalRecipients.map((recipient, index) => (
                      <div key={recipient.id} className="payout-recipient-row">
                        <label>
                          <span className="label-en">{dict.aaj.recipientName}</span>
                          <input
                            type="text"
                            value={recipient.name}
                            onChange={(e) =>
                              setAdditionalRecipients((rows) =>
                                rows.map((row) =>
                                  row.id === recipient.id ? { ...row, name: e.target.value } : row,
                                ),
                              )
                            }
                            required
                          />
                        </label>
                        <label>
                          <span className="label-en">{dict.aaj.recipientAmount}</span>
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={recipient.amountRupees}
                            onChange={(e) =>
                              setAdditionalRecipients((rows) =>
                                rows.map((row) =>
                                  row.id === recipient.id
                                    ? { ...row, amountRupees: e.target.value }
                                    : row,
                                ),
                              )
                            }
                            required
                          />
                        </label>
                        <label>
                          <span className="label-en">{dict.aaj.recipientChannel}</span>
                          <select
                            value={recipient.channel}
                            onChange={(e) =>
                              setAdditionalRecipients((rows) =>
                                rows.map((row) =>
                                  row.id === recipient.id
                                    ? {
                                        ...row,
                                        channel: e.target.value as 'upi' | 'bank',
                                        destination: '',
                                      }
                                    : row,
                                ),
                              )
                            }
                          >
                            <option value="upi">UPI</option>
                            <option value="bank">Bank</option>
                          </select>
                        </label>
                        <label>
                          <span className="label-en">{dict.aaj.recipientDestination}</span>
                          <input
                            type="text"
                            value={recipient.destination}
                            onChange={(e) =>
                              setAdditionalRecipients((rows) =>
                                rows.map((row) =>
                                  row.id === recipient.id
                                    ? { ...row, destination: e.target.value }
                                    : row,
                                ),
                              )
                            }
                            placeholder={
                              recipient.channel === 'upi'
                                ? dict.aaj.upiDestinationPh
                                : dict.aaj.bankDestinationPh
                            }
                            required
                          />
                        </label>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() =>
                            setAdditionalRecipients((rows) =>
                              rows.filter((row) => row.id !== recipient.id),
                            )
                          }
                        >
                          {dict.common.remove}
                        </button>
                        {additionalRecipientAmounts[index] === null && (
                          <span className="text-stamp">{dict.aaj.recipientFieldsRequired}</span>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="payout-recipient-total">
                    <span className="label-en">
                      {dict.aaj.recipientTotal}:{' '}
                      {formatINR(defaultRecipientAmountPaise + additionalRecipientTotalPaise)} /{' '}
                      {formatINR(previewBaseSettlement.lines.payable)}
                    </span>
                    {additionalRecipientTotalPaise > previewBaseSettlement.lines.payable && (
                      <span className="text-stamp" role="alert">
                        {dict.aaj.recipientAllocationExceeded}
                      </span>
                    )}
                    {additionalRecipients.length > 0 && !additionalRecipientsValid && (
                      <span className="text-stamp">{dict.aaj.recipientFieldsRequired}</span>
                    )}
                    {defaultRecipientAmountPaise > 0 && !effectiveDefaultDestination.trim() && (
                      <span className="text-stamp">{dict.aaj.recipientFieldsRequired}</span>
                    )}
                  </div>
                </section>
              )}

              {/* Sanity warnings */}
              {sanityWarnings.length > 0 && (
                <div className="warnings-box" role="status">
                  {sanityWarnings.map((w) => (
                    <div key={w.code}>
                      {settings.uiLang === 'hi' ? w.messageHi : w.messageEn}
                    </div>
                  ))}
                </div>
              )}

              {confirmError && (
                <div className="warnings-box is-stamp" role="alert">
                  {confirmError}
                </div>
              )}

              {/* Confirm sheet */}
              {confirmSheetOpen && previewSettlement && (
                <div className="confirm-sheet" role="dialog" aria-label="Confirm figures">
                  <div>
                    <strong>{dict.aaj.confirmAsk}</strong>{' '}
                    <span className="mono">
                      {formatWeightQuintals(effectiveGrams!)} · {formatINR(effectiveBhavPaise!)}/q ·{' '}
                      {formatINR(previewSettlement.lines.payable)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--gap-2)', marginTop: 'var(--gap-2)' }}>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={executeConfirm}
                      disabled={confirmBusy}
                    >
                      {confirmBusy ? '…' : dict.aaj.confirmYes}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setConfirmSheetOpen(false)}
                    >
                      {dict.aaj.confirmChange}
                    </button>
                  </div>
                </div>
              )}

              <div className="action-bar desktop-only-actions">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!canConfirm || confirmBusy}
                  onClick={handleConfirmClick}
                >
                  {confirmBusy ? '…' : dict.aaj.confirm}
                </button>
                <button type="button" className="btn-secondary" onClick={handleClear}>
                  {dict.aaj.clear}
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Sticky mobile action bar */}
      <div className="sticky-mobile-actions no-print">
        {confirmedSlip ? (
          <button type="button" className="btn-primary" onClick={handleClear}>
            {dict.aaj.nextSlip}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn-primary"
              disabled={!canConfirm || confirmBusy}
              onClick={handleConfirmClick}
            >
              {confirmBusy ? '…' : dict.aaj.confirm}
            </button>
            <button type="button" className="btn-secondary" onClick={handleClear}>
              {dict.aaj.clear}
            </button>
          </>
        )}
      </div>

      {/* Today's slips strip */}
      <section className="day-strip no-print" aria-label="Today's slips">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--gap-2)' }}>
          <strong>{dict.aaj.todaySlips}</strong>
          <span className="label-en">{dict.aaj.todaySlipsHint}</span>
        </div>

        {todaySettlements.length === 0 ? (
          <p className="text-muted">
            <button
              type="button"
              className="btn-ghost btn-sm"
              style={{ border: 0, padding: 0, textAlign: 'left', fontWeight: 400 }}
              onClick={() => {
                setRawText(SAMPLE_BOLIS[0]!.text);
                setDebouncedText(SAMPLE_BOLIS[0]!.text);
              }}
            >
              {dict.aaj.emptyDay}
            </button>
          </p>
        ) : (
          <table className="ruled-table">
            <tbody>
              {todaySettlements.map((s) => {
                const f = farmers.find((x) => x.id === s.farmerId);
                const fName = settings.uiLang === 'hi' ? f?.nameHi || f?.nameEn : f?.nameEn || f?.nameHi;
                return (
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
                    <td>{fName || s.farmerId}</td>
                    <td className="num">{formatINR(s.payable, { showDecimals: false })}</td>
                    <td className="num">
                      {s.status === 'void' ? (
                        <span className="text-stamp">{dict.aaj.voidTag}</span>
                      ) : s.pendingChunks > 0 ? (
                        <span className="text-warn">UPI {s.pendingChunks} {dict.aaj.upiPendingTag}</span>
                      ) : (
                        <span className="text-ok">{dict.aaj.paidTag}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function uiLangHighlight(sb: { labelHi: string; labelEn: string }, lang: 'hi' | 'en'): string {
  return lang === 'hi' ? sb.labelHi : sb.labelEn;
}
