export interface Dict {
  nav: {
    aaj: { hi: string; en: string };
    khata: { hi: string; en: string };
    dar: { hi: string; en: string };
    hisaab: { hi: string; en: string };
  };
  aaj: {
    speakTitle: string;
    speakSub: string;
    settlementTitle: string;
    settlementSub: string;
    placeholder: string;
    micStart: string;
    micStop: string;
    listening: string;
    micUnsupported: string;
    clear: string;
    understood: string;
    notUnderstood: string;
    aiNotSet: string;
    aiAsk: string;
    aiNotice: string;
    aiUnavailable: string;
    sampleBolis: string;
    tol: string;
    bhav: string;
    payable: string;
    sunao: string;
    confirm: string;
    confirmAsk: string;
    confirmYes: string;
    confirmChange: string;
    nextSlip: string;
    farmer: string;
    produce: string;
    rate: string;
    gross: string;
    totalDeductions: string;
    net: string;
    cashPaid: string;
    balance: string;
    roundOff: string;
    upiPayable: string;
    missingFarmer: string;
    missingCommodity: string;
    missingWeight: string;
    missingBhav: string;
    bagCountNeeded: string;
    addFarmer: string;
    todaySlips: string;
    emptyDay: string;
    serverDown: string;
    srcVoice: string;
    srcRateCard: string;
    srcManual: string;
    srcAi: string;
  };
  slip: {
    duplicate: string;
    voidStamp: string;
    voidAction: string;
    voidReasonPrompt: string;
    reissue: string;
    print: string;
    sharePng: string;
    shareWhatsApp: string;
    markPaid: string;
    paid: string;
    pending: string;
    upiNote: string;
    illustrativeNote: string;
    mpAadhatNote: string;
    mpBuyerInfo: string;
    prevBalance: string;
  };
}

export const HI_DICT: Dict = {
  nav: {
    aaj: { hi: 'आज', en: 'Today' },
    khata: { hi: 'खाता', en: 'Khata' },
    dar: { hi: 'दर', en: 'Rate card' },
    hisaab: { hi: 'हिसाब', en: 'Reports' },
  },
  aaj: {
    speakTitle: 'बोलिए',
    speakSub: 'SPEAK',
    settlementTitle: 'हिसाब',
    settlementSub: 'SETTLEMENT',
    placeholder: 'यहाँ बोलिए या टाइप कीजिए — जैसे: Ramlal ka soyabean 42 quintal 30 kilo, bhav 4,650, chaar hazaar nagad diya.',
    micStart: 'बोलो',
    micStop: 'रोकें',
    listening: 'सुन रहा है',
    micUnsupported: 'Mic ke liye Chrome/Edge aur https ya localhost chahiye. Typing aur Wispr Flow chalte rahenge.',
    clear: 'साफ़ करो',
    understood: 'समझा गया',
    notUnderstood: 'समझ नहीं आया',
    aiNotSet: 'AI assist: key not set',
    aiAsk: 'AI se poochho',
    aiNotice: 'Yeh text bahar bheja jayega',
    aiUnavailable: 'AI assist uplabdh nahi',
    sampleBolis: 'उदाहरण बोली / Sample boli',
    tol: 'तौल / TOL',
    bhav: 'भाव / BHAV',
    payable: 'देने हैं / PAYABLE',
    sunao: 'सुनाओ',
    confirm: 'पक्का करो',
    confirmAsk: 'क्या यह तीनों आंकड़े सही हैं?',
    confirmYes: 'हाँ, सही है',
    confirmChange: 'बदलो',
    nextSlip: 'अगला पर्ची',
    farmer: 'किसान / Farmer',
    produce: 'माल / Maal',
    rate: 'भाव / Bhav',
    gross: 'कुल रकम / Kul rakam',
    totalDeductions: 'कुल कटौती / Kul katauti',
    net: 'शुद्ध देय / Net',
    cashPaid: 'नकद दिया / Nagad diya',
    balance: 'बाकी / Baaki',
    roundOff: 'राउंड ऑफ़ / Round-off',
    upiPayable: 'UPI देना / UPI dena',
    missingFarmer: 'किसान चुनें / Kisan chunen',
    missingCommodity: 'फसल बोलिए / Fasal boliye',
    missingWeight: 'तौल बोलिए / Tol boliye',
    missingBhav: 'भाव बोलिए / Bhav boliye',
    bagCountNeeded: 'बोरी गिनती चाहिए / Bag ginti chahiye',
    addFarmer: 'नया किसान जोड़ो',
    todaySlips: 'आज के पर्ची',
    emptyDay: "अभी कोई पर्ची नहीं। ऊपर बोलिए: 'Ramlal ka soyabean 42 quintal...'",
    serverDown: 'Server se jud nahi paye. Parchi pakka karne ke liye connection chahiye.',
    srcVoice: 'बोली से',
    srcRateCard: 'दर-पत्र से',
    srcManual: 'हाथ से',
    srcAi: 'AI से (जाँच करें)',
  },
  slip: {
    duplicate: 'DUPLICATE / प्रतिलिपि',
    voidStamp: 'VOID / रद्द',
    voidAction: 'पर्ची रद्द करो',
    voidReasonPrompt: 'रद्द करने का कारण लिखें',
    reissue: 'नयी पर्ची बनाएं (Reissue)',
    print: 'प्रिंट / Print',
    sharePng: 'PNG शेयर',
    shareWhatsApp: 'WhatsApp',
    markPaid: 'Paid हुआ',
    paid: 'भुगतान हो गया / Paid',
    pending: 'बाकी / Pending',
    upiNote: 'UPI ki seema aapke bank/app par nirbhar hai. Split sirf suvidha hai; zyada raqam ke liye NEFT/IMPS/RTGS chunav.',
    illustrativeNote: 'Illustrative rate card',
    mpAadhatNote: 'Is rajya me aadhat kisan se nahi kata jata; vyapari se liya jata hai.',
    mpBuyerInfo: 'व्यापारी से वसूली, किसान के नेट में नहीं',
    prevBalance: 'पिछला बाकी / Pichla baaki',
  },
};
