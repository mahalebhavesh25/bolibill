import type { TargetLanguage } from "./types";

export const OWNER_LANGUAGE_OPTIONS: Array<{
  code: TargetLanguage;
  native: string;
  short: string;
  english: string;
}> = [
  { code: "en", native: "English", short: "EN", english: "English" },
  { code: "hi", native: "हिन्दी", short: "हि", english: "Hindi" },
  { code: "mr", native: "मराठी", short: "म", english: "Marathi" },
  { code: "kn", native: "ಕನ್ನಡ", short: "ಕ", english: "Kannada" },
  { code: "ta", native: "தமிழ்", short: "த", english: "Tamil" },
];

export interface UiStrings {
  // Header & Navigation
  cloudLive: string;
  localDocker: string;
  tabCreate: string;
  tabKhata: string;
  tabBot: string;
  micSpeak: string;
  micStop: string;
  menuSimulator: string;
  menuDemoVideo: string;
  menuTradeKeyterms: string;
  menuBusinessProfile: string;
  menuOpenVerify: string;
  menuClearBills: string;
  clearBillsTitle: string;
  clearBillsSubtitle: string;
  clearBillsConfirmBtn: string;
  appLanguageLabel: string;

  // Create Voice Dock
  voiceInputLanguage: string;
  detectedPrefix: string;
  quickVoiceScenarios: string;
  tapToParseLive: string;
  recentCustomers: string;
  tapOpen: string;
  tapMicInstruction: string;
  listeningNow: string;
  cancel: string;
  done: string;
  typeOrPasteLabel: string;
  typeOrPastePlaceholder: string;
  createBillBtn: string;
  parsing: string;

  // Readback Bar
  safetyReadbackTitle: string;
  readbackMuted: string;
  unmuteReadback: string;
  replay: string;
  mute: string;
  voiceReplyBtn: string;
  listeningCmd: string;
  confirmHaanBtn: string;
  undoBtn: string;

  // Verification Card
  step1Title: string;
  step2Title: string;
  estimateLabel: string;
  invoiceLabel: string;
  needsRateBadge: string;
  confirmedBadge: string;
  customerLabel: string;
  matchesLabel: string;
  rateTbdBadge: string;
  addRateBtn: string;
  lastRatePrefix: string;
  subtotalLabel: string;
  gst18Label: string;
  grandTotalLabel: string;
  advanceLabel: string;
  balanceDueLabel: string;
  tamperSealedLabel: string;
  speakFixBtn: string;
  confirmBillBtn: string;
  savingBtn: string;
  newBillBtn: string;
  customerLangTitle: string;
  ownerViewTab: string;
  customerViewTab: string;
  digitsLocked: string;
  translating: string;
  whatsappPhoneLabel: string;
  sendOnWhatsappBtn: string;
  bilingualPdfBtn: string;
  buyerSignOffBtn: string;
  wisprDrawerTitle: string;
  wisprApplyBtn: string;

  // Khata & Dues
  totalReceivableLabel: string;
  morningBriefingBtn: string;
  stopAudioBtn: string;
  askPlaceholder: string;
  askBtn: string;
  noSavedBills: string;
  paymentBtn: string;
  addScopeV2Btn: string;
  remindBtn: string;
  recordPaymentTitle: string;
  savePaymentBtn: string;
  addScopeV2Title: string;
  issueRevisedV2Btn: string;
  remindTitle: string;
  sendWhatsappReminderBtn: string;
  previewAudioBtn: string;

  // WhatsApp Bot
  botTitle: string;
  botSubtitle: string;
  simulatorBtn: string;
  botWelcome: string;
  playAudioSummary: string;
  playingAudioSummary: string;
  openVerifyLinkBtn: string;
  simulateUpiPayBtn: string;
  forward15sBtn: string;
  forwardBuyerOrderBtn: string;
  processingBtn: string;

  // Business Profile
  profileTitle: string;
  profileSubtitle: string;
  shopNameLabel: string;
  upiIdLabel: string;
  phoneLabel: string;
  cityLabel: string;
  gstinLabel: string;
  ownerLangFieldLabel: string;
  saveProfileBtn: string;

  // Buyer Portal /verify/[billId]
  verifiedDigitalParchi: string;
  backBtn: string;
  pendingSignOffPill: string;
  scopeApprovedPill: string;
  paidVerifiedPill: string;
  disputedPill: string;
  supersededPill: string;
  sealMismatchPill: string;
  buyerLanguageLabel: string;
  listenAudioSummaryBtn: string;
  itemsBreakdownTitle: string;
  newInV2Badge: string;
  yourNameSignOffLabel: string;
  approveScopeConfirmBtn: string;
  verifyingSealBtn: string;
  payNowDemoBtn: string;
  flagScopeIssueBtn: string;
  submitDisputeBtn: string;
  downloadPdfBtn: string;
  generatingPdfBtn: string;
  scanToPayTitle: string;
  scopeSealTitle: string;

  // Extended Localized Labels (Appended for Full 5-Language Parity)
  itemsLabel: string;
  addRowBtn: string;
  qtyLabel: string;
  unitLabel: string;
  rateLabel: string;
  selfCorrectedBadge: string;
  updatedRateBadge: string;
  revisedAdditionBadge: string;
  highValueWarningText: string;
  simulatorSheetTitle: string;
  simulatorSheetSubtitle: string;
  simVoiceWebhookBtn: string;
  simUpiWebhookBtn: string;
  demoVideoSheetSubtitle: string;
  watchOnYoutubeBtn: string;
  keytermsSheetSubtitle: string;
  loadingKeyterms: string;
  loadingLedger: string;
  billedLabel: string;
  paidLabel: string;
  settledBadge: string;
  openBtn: string;
  signOffLink: string;
  amountReceivedLabel: string;
  toneGentle: string;
  toneFirm: string;
  toneFinal: string;
  upiInvalidHint: string;
  gstinInvalidHint: string;
  closeSheetLabel: string;
}

export const UI_TRANSLATIONS: Record<TargetLanguage, UiStrings> = {
  en: {
    cloudLive: "Cloud Live",
    localDocker: "Local Docker",
    tabCreate: "Create",
    tabKhata: "Khata",
    tabBot: "Bot",
    micSpeak: "Speak",
    micStop: "Stop",
    menuSimulator: "AB0 Sandbox Simulator",
    menuDemoVideo: "Hackathon Demo Video",
    menuTradeKeyterms: "Top 50 Trade Keyterms",
    menuBusinessProfile: "Business Profile",
    menuOpenVerify: "Open Buyer /verify Page",
    menuClearBills: "Clear All Bills",
    clearBillsTitle: "Clear All Saved Bills?",
    clearBillsSubtitle: "Removes all bills, customers, payments, and WhatsApp bot history. Your Business Profile and Rate Memory stay intact.",
    clearBillsConfirmBtn: "Yes, Clear All Bills",
    appLanguageLabel: "App Language",

    voiceInputLanguage: "Voice Input Language",
    detectedPrefix: "Detected",
    quickVoiceScenarios: "Quick Voice Scenarios",
    tapToParseLive: "Tap to parse live",
    recentCustomers: "Recent Customers",
    tapOpen: "Tap open",
    tapMicInstruction: "Tap center Speak mic or type your bill below",
    listeningNow: "Listening... Tap Stop when finished",
    cancel: "Cancel",
    done: "Done",
    typeOrPasteLabel: "Or Type / Paste Voice Note (Wispr Flow)",
    typeOrPastePlaceholder: "e.g., Ramesh 5 buckets Royale paint 3200 each, labour 14000...",
    createBillBtn: "Create Bill",
    parsing: "Parsing...",

    safetyReadbackTitle: "5s Safety Readback",
    readbackMuted: "5s safety readback muted",
    unmuteReadback: "Unmute Readback",
    replay: "Replay",
    mute: "Mute",
    voiceReplyBtn: "Voice Reply",
    listeningCmd: "Listening...",
    confirmHaanBtn: "Confirm & Seal",
    undoBtn: "Undo",

    step1Title: "Step 1 · Verify & Fix",
    step2Title: "Step 2 · Dispatch",
    estimateLabel: "Estimate",
    invoiceLabel: "Invoice",
    needsRateBadge: "NEEDS RATE",
    confirmedBadge: "SEALED",
    customerLabel: "Customer",
    matchesLabel: "matches",
    rateTbdBadge: "Rate TBD",
    addRateBtn: "+ Add Rate",
    lastRatePrefix: "Last rate",
    subtotalLabel: "Subtotal",
    gst18Label: "GST (18%)",
    grandTotalLabel: "Grand Total",
    advanceLabel: "Advance",
    balanceDueLabel: "Balance Due",
    tamperSealedLabel: "Tamper-Sealed",
    speakFixBtn: "Speak Fix",
    confirmBillBtn: "Confirm Bill →",
    savingBtn: "Sealing...",
    newBillBtn: "+ New Bill",
    customerLangTitle: "Customer Language",
    ownerViewTab: "Owner View",
    customerViewTab: "Customer View",
    digitsLocked: "Digits Locked",
    translating: "Translating...",
    whatsappPhoneLabel: "Customer WhatsApp (+91 optional)",
    sendOnWhatsappBtn: "Send on WhatsApp",
    bilingualPdfBtn: "Bilingual PDF",
    buyerSignOffBtn: "Buyer Sign-Off",
    wisprDrawerTitle: "Noisy Site / Wispr Flow Dictation Fallback",
    wisprApplyBtn: "Apply Dictation",

    totalReceivableLabel: "Total Receivable",
    morningBriefingBtn: "Daily Briefing",
    stopAudioBtn: "Stop",
    askPlaceholder: 'Ask ledger: "Ramesh dues?", "Today sale?", "Who owes most?"',
    askBtn: "Ask AI",
    noSavedBills: "No bills in ledger yet.",
    paymentBtn: "+ Payment",
    addScopeV2Btn: "Add Scope v2",
    remindBtn: "Remind",
    recordPaymentTitle: "Record Payment",
    savePaymentBtn: "Save Payment",
    addScopeV2Title: "Add Scope Revision (v2+)",
    issueRevisedV2Btn: "Issue Revised Bill",
    remindTitle: "Send Payment Reminder",
    sendWhatsappReminderBtn: "Send on WhatsApp",
    previewAudioBtn: "Audio Preview",

    botTitle: "BoliBill WhatsApp Bot",
    botSubtitle: "Forward voice note → Bilingual PDF + UPI QR",
    simulatorBtn: "Simulator",
    botWelcome:
      "Welcome! Forward any 15-sec regional job-site voice note here to generate a bilingual PDF, UPI QR, and voice confirmation.",
    playAudioSummary: "Play Audio Summary",
    playingAudioSummary: "Playing Audio Summary (Tap to Stop)",
    openVerifyLinkBtn: "Open /verify Link",
    simulateUpiPayBtn: "Simulate UPI Pay",
    forward15sBtn: "Forward 15s Voice Note",
    forwardBuyerOrderBtn: "Forward Buyer Audio Order",
    processingBtn: "Processing...",

    profileTitle: "Business Profile",
    profileSubtitle: "Printed on PDF bills, UPI QR & app language",
    shopNameLabel: "Shop / Contractor Name",
    upiIdLabel: "UPI ID (for QR & Payment Link)",
    phoneLabel: "Phone",
    cityLabel: "City",
    gstinLabel: "GSTIN (Optional)",
    ownerLangFieldLabel: "Owner App & Voice Language",
    saveProfileBtn: "Save Profile",

    verifiedDigitalParchi: "Verified Digital Parchi",
    backBtn: "Back",
    pendingSignOffPill: "PENDING SIGN-OFF",
    scopeApprovedPill: "SCOPE APPROVED ✓",
    paidVerifiedPill: "PAID & VERIFIED ✓",
    disputedPill: "DISPUTED",
    supersededPill: "SUPERSEDED",
    sealMismatchPill: "SEAL MISMATCH",
    buyerLanguageLabel: "View in your language",
    listenAudioSummaryBtn: "Listen Audio Summary",
    itemsBreakdownTitle: "Items Breakdown",
    newInV2Badge: "NEW IN v2",
    yourNameSignOffLabel: "Your Name (for Scope Sign-Off)",
    approveScopeConfirmBtn: "Approve Scope & Confirm",
    verifyingSealBtn: "Verifying Seal...",
    payNowDemoBtn: "Pay Now (Webhook Demo)",
    flagScopeIssueBtn: "Flag Scope Issue",
    submitDisputeBtn: "Submit Dispute",
    downloadPdfBtn: "Download Bilingual PDF",
    generatingPdfBtn: "Generating PDF...",
    scanToPayTitle: "Scan UPI QR to Pay",
    scopeSealTitle: "SHA-256 Scope Seal",

    itemsLabel: "Items",
    addRowBtn: "Add Row",
    qtyLabel: "Qty",
    unitLabel: "Unit",
    rateLabel: "Rate (₹)",
    selfCorrectedBadge: "Self-corrected",
    updatedRateBadge: "Updated",
    revisedAdditionBadge: "Revised Addition",
    highValueWarningText:
      "High-value bill above ₹5,00,000 — please verify every rate carefully before sending.",
    simulatorSheetTitle: "AB0 Closed-Loop Sandbox Simulator",
    simulatorSheetSubtitle:
      "Trigger external webhooks live in Zero-Key Docker or Cloud mode:",
    simVoiceWebhookBtn: "1. Inbound WhatsApp Voice Note Webhook",
    simUpiWebhookBtn: "2. Inbound UPI Payment Callback (Auto-Paid)",
    demoVideoSheetSubtitle:
      "BoliBill — Voice-to-WhatsApp Quotes, Bills & UPI Links | Scaler × Wispr Flow Hackathon",
    watchOnYoutubeBtn: "Watch on YouTube",
    keytermsSheetSubtitle:
      "Auto-extracted from SQLite Rate Memory & historical bills",
    loadingKeyterms: "Loading trade keyterms...",
    loadingLedger: "Loading SQLite khata...",
    billedLabel: "Billed",
    paidLabel: "Paid",
    settledBadge: "Settled ✓",
    openBtn: "Open",
    signOffLink: "Sign-Off",
    amountReceivedLabel: "Amount Received (₹)",
    toneGentle: "Gentle",
    toneFirm: "Firm",
    toneFinal: "Final",
    upiInvalidHint: "Enter a valid UPI ID containing @ (e.g. name@upi)",
    gstinInvalidHint:
      "GSTIN must be 15 alphanumeric characters (e.g. 27AAAAA0000A1Z5)",
    closeSheetLabel: "Close sheet",
  },

  hi: {
    cloudLive: "क्लाउड लाइव",
    localDocker: "लोकल डॉकर",
    tabCreate: "बिल बनाएं",
    tabKhata: "खाता",
    tabBot: "बॉट",
    micSpeak: "बोलें",
    micStop: "रोकें",
    menuSimulator: "AB0 सैंडबॉक्स सिम्युलेटर",
    menuDemoVideo: "हैकथॉन डेमो वीडियो",
    menuTradeKeyterms: "टॉप 50 ट्रेड शब्द",
    menuBusinessProfile: "बिज़नेस प्रोफ़ाइल",
    menuOpenVerify: "ग्राहक /verify पेज खोलें",
    menuClearBills: "सभी बिल साफ़ करें",
    clearBillsTitle: "सभी सेव किए गए बिल हटाएं?",
    clearBillsSubtitle: "सभी बिल, ग्राहक, भुगतान और बॉट चैट हट जाएंगे। आपकी बिज़नेस प्रोफ़ाइल और रेट मेमोरी सुरक्षित रहेंगी।",
    clearBillsConfirmBtn: "हाँ, सभी बिल साफ़ करें",
    appLanguageLabel: "ऐप की भाषा",

    voiceInputLanguage: "बोलने की भाषा",
    detectedPrefix: "पहचानी गई",
    quickVoiceScenarios: "त्वरित वॉइस उदाहरण",
    tapToParseLive: "दबाकर जांचें",
    recentCustomers: "हाल के ग्राहक",
    tapOpen: "खोलें",
    tapMicInstruction: "बीच का 'बोलें' माइक दबाएं या नीचे टाइप करें",
    listeningNow: "सुन रहे हैं... पूरा होने पर 'रोकें' दबाएं",
    cancel: "रद्द करें",
    done: "हो गया",
    typeOrPasteLabel: "या बोलकर/टाइप करके लिखें (Wispr Flow)",
    typeOrPastePlaceholder: "जैसे: रमेश जी 5 बाल्टी रॉयल पेंट 3200 भाव, लेबर 14000...",
    createBillBtn: "बिल बनाएं",
    parsing: "बन रहा है...",

    safetyReadbackTitle: "5 सेकंड सुरक्षा रीप्ले",
    readbackMuted: "ऑडियो रीप्ले म्यूट है",
    unmuteReadback: "आवाज़ चालू करें",
    replay: "दोबारा सुनें",
    mute: "म्यूट",
    voiceReplyBtn: "बोलकर जवाब दें",
    listeningCmd: "सुन रहे हैं...",
    confirmHaanBtn: "हाँ, भेज दो",
    undoBtn: "वापस लें",

    step1Title: "चरण 1 · जांचें और सुधारें",
    step2Title: "चरण 2 · ग्राहक को भेजें",
    estimateLabel: "एस्टीमेट",
    invoiceLabel: "बिल / इनवॉइस",
    needsRateBadge: "रेट दर्ज करें",
    confirmedBadge: "सील पक्का",
    customerLabel: "ग्राहक",
    matchesLabel: "मिलान",
    rateTbdBadge: "रेट बाकी",
    addRateBtn: "+ रेट डालें",
    lastRatePrefix: "पिछला रेट",
    subtotalLabel: "उप-योग",
    gst18Label: "जीएसटी (18%)",
    grandTotalLabel: "कुल राशि",
    advanceLabel: "एडवांस",
    balanceDueLabel: "बकाया राशि",
    tamperSealedLabel: "SHA-256 सुरक्षित",
    speakFixBtn: "बोलकर बदलें",
    confirmBillBtn: "बिल पक्का करें →",
    savingBtn: "सेव हो रहा है...",
    newBillBtn: "+ नया बिल",
    customerLangTitle: "ग्राहक की भाषा",
    ownerViewTab: "मेरा व्यू",
    customerViewTab: "ग्राहक व्यू",
    digitsLocked: "अंक लॉक हैं",
    translating: "अनुवाद हो रहा है...",
    whatsappPhoneLabel: "ग्राहक व्हाट्सएप नंबर (+91 वैकल्पिक)",
    sendOnWhatsappBtn: "व्हाट्सएप पर भेजें",
    bilingualPdfBtn: "द्विभाषी PDF",
    buyerSignOffBtn: "ग्राहक मंज़ूरी",
    wisprDrawerTitle: "शोर वाली साइट / टेक्स्ट टाइप विकल्प",
    wisprApplyBtn: "बदलाव लागू करें",

    totalReceivableLabel: "कुल बकाया उधार",
    morningBriefingBtn: "आज का हिसाब सुनें",
    stopAudioBtn: "रोकें",
    askPlaceholder: 'खाते से पूछें: "रमेश जी का कितना बाकी है?", "आज की बिक्री?"',
    askBtn: "AI से पूछें",
    noSavedBills: "खाते में अभी कोई बिल नहीं है।",
    paymentBtn: "+ भुगतान",
    addScopeV2Btn: "काम जोड़ें v2",
    remindBtn: "रिमाइंडर",
    recordPaymentTitle: "भुगतान दर्ज करें",
    savePaymentBtn: "भुगतान सेव करें",
    addScopeV2Title: "नया काम जोड़ें (संशोधित v2+)",
    issueRevisedV2Btn: "संशोधित बिल जारी करें",
    remindTitle: "उधार रिमाइंडर भेजें",
    sendWhatsappReminderBtn: "व्हाट्सएप पर भेजें",
    previewAudioBtn: "ऑडियो सुनें",

    botTitle: "BoliBill व्हाट्सएप बॉट",
    botSubtitle: "वॉइस नोट भेजें → द्विभाषी PDF + UPI QR पाएं",
    simulatorBtn: "सिम्युलेटर",
    botWelcome:
      "नमस्ते! कोई भी 15 सेकंड का वॉइस नोट यहाँ फॉरवर्ड करें और तुरंत द्विभाषी PDF, UPI QR और वॉइस सारांश पाएं।",
    playAudioSummary: "ऑडियो सारांश सुनें",
    playingAudioSummary: "सारांश चल रहा है (रोकने के लिए दबाएं)",
    openVerifyLinkBtn: "/verify लिंक खोलें",
    simulateUpiPayBtn: "UPI भुगतान सिम्युलेट करें",
    forward15sBtn: "15s वॉइस नोट फॉरवर्ड करें",
    forwardBuyerOrderBtn: "ग्राहक ऑर्डर ऑडियो फॉरवर्ड",
    processingBtn: "प्रक्रिया जारी...",

    profileTitle: "बिज़नेस प्रोफ़ाइल",
    profileSubtitle: "PDF बिल, UPI QR और ऐप भाषा के लिए",
    shopNameLabel: "दुकान / ठेकेदार का नाम",
    upiIdLabel: "UPI ID (QR और भुगतान के लिए)",
    phoneLabel: "फ़ोन नंबर",
    cityLabel: "शहर",
    gstinLabel: "GSTIN (वैकल्पिक)",
    ownerLangFieldLabel: "दुकानदार ऐप और आवाज़ की भाषा",
    saveProfileBtn: "प्रोफ़ाइल सेव करें",

    verifiedDigitalParchi: "सत्यापित डिजिटल पर्ची",
    backBtn: "वापस",
    pendingSignOffPill: "मंज़ूरी बाकी",
    scopeApprovedPill: "काम मंज़ूर ✓",
    paidVerifiedPill: "भुगतान पूर्ण ✓",
    disputedPill: "आपत्ति दर्ज",
    supersededPill: "पुराना संस्करण",
    sealMismatchPill: "सील गड़बड़",
    buyerLanguageLabel: "अपनी भाषा में देखें",
    listenAudioSummaryBtn: "ऑडियो सारांश सुनें",
    itemsBreakdownTitle: "सामान और विवरण",
    newInV2Badge: "v2 में नया",
    yourNameSignOffLabel: "आपका नाम (मंज़ूरी के लिए)",
    approveScopeConfirmBtn: "काम और बिल मंज़ूर करें",
    verifyingSealBtn: "जांच हो रही है...",
    payNowDemoBtn: "अभी भुगतान करें (डेमो)",
    flagScopeIssueBtn: "गड़बड़ी बताएं",
    submitDisputeBtn: "आपत्ति दर्ज करें",
    downloadPdfBtn: "द्विभाषी PDF डाउनलोड करें",
    generatingPdfBtn: "PDF बन रहा है...",
    scanToPayTitle: "भुगतान के लिए UPI QR स्कैन करें",
    scopeSealTitle: "SHA-256 सुरक्षा सील",

    itemsLabel: "सामान",
    addRowBtn: "आइटम जोड़ें",
    qtyLabel: "मात्रा",
    unitLabel: "इकाई",
    rateLabel: "दर (₹)",
    selfCorrectedBadge: "स्वतः सुधारा गया",
    updatedRateBadge: "बदला गया",
    revisedAdditionBadge: "संशोधित जोड़",
    highValueWarningText:
      "₹5,00,000 से अधिक का बिल — भेजने से पहले हर दर ध्यान से जांच लें।",
    simulatorSheetTitle: "AB0 क्लोज्ड-लूप सैंडबॉक्स सिम्युलेटर",
    simulatorSheetSubtitle:
      "ज़ीरो-की डॉकर या क्लाउड मोड में लाइव वेबहुक चलाएं:",
    simVoiceWebhookBtn: "1. इनबाउंड व्हाट्सएप वॉइस नोट वेबहुक",
    simUpiWebhookBtn: "2. इनबाउंड UPI पेमेंट कॉलबैक (ऑटो-पेड)",
    demoVideoSheetSubtitle:
      "BoliBill — वॉइस से व्हाट्सएप कोटेशन, बिल और UPI लिंक डेमो",
    watchOnYoutubeBtn: "YouTube पर देखें",
    keytermsSheetSubtitle:
      "SQLite रेट मेमोरी और पुराने बिलों से निकाले गए व्यापार शब्द",
    loadingKeyterms: "ट्रेड शब्द लोड हो रहे हैं...",
    loadingLedger: "SQLite खाता लोड हो रहा है...",
    billedLabel: "कुल बिल",
    paidLabel: "प्राप्त",
    settledBadge: "पूरा जमा ✓",
    openBtn: "खोलें",
    signOffLink: "मंज़ूरी",
    amountReceivedLabel: "प्राप्त राशि (₹)",
    toneGentle: "विनम्र",
    toneFirm: "सख्त",
    toneFinal: "अंतिम",
    upiInvalidHint: "सही UPI ID डालें जिसमें @ हो (जैसे: name@upi)",
    gstinInvalidHint: "GSTIN 15 अक्षरों/अंकों का होना चाहिए (जैसे: 27AAAAA0000A1Z5)",
    closeSheetLabel: "शीट बंद करें",
  },

  mr: {
    cloudLive: "क्लाउड लाइव्ह",
    localDocker: "लोकल डॉकर",
    tabCreate: "बिल बनवा",
    tabKhata: "खाते",
    tabBot: "बॉट",
    micSpeak: "बोला",
    micStop: "थांबा",
    menuSimulator: "AB0 सँडबॉक्स सिम्युलेटर",
    menuDemoVideo: "हॅकाथॉन डेमो व्हिडिओ",
    menuTradeKeyterms: "टॉप ५० व्यापार शब्द",
    menuBusinessProfile: "व्यवसाय प्रोफाइल",
    menuOpenVerify: "ग्राहक /verify पान उघडा",
    menuClearBills: "सर्व बिले साफ करा",
    clearBillsTitle: "जतन केलेली सर्व बिले हटवायची का?",
    clearBillsSubtitle: "सर्व बिले, ग्राहक, पेमेंट्स आणि बॉट इतिहास हटवला जाईल. तुमची व्यवसाय प्रोफाइल आणि दर मेमरी सुरक्षित राहतील.",
    clearBillsConfirmBtn: "हो, सर्व बिले साफ करा",
    appLanguageLabel: "अ‍ॅपची भाषा",

    voiceInputLanguage: "बोलण्याची भाषा",
    detectedPrefix: "ओळखलेली भाषा",
    quickVoiceScenarios: "त्वरित व्हॉइस उदाहरणे",
    tapToParseLive: "तपासण्यासाठी दाबा",
    recentCustomers: "अलीकडील ग्राहक",
    tapOpen: "उघडा",
    tapMicInstruction: "मधले 'बोला' बटण दाबा किंवा खाली टाइप करा",
    listeningNow: "ऐकत आहोत... पूर्ण झाल्यावर 'थांबा' दाबा",
    cancel: "रद्द करा",
    done: "पूर्ण",
    typeOrPasteLabel: "किंवा टाइप / पेस्ट करा (Wispr Flow)",
    typeOrPastePlaceholder: "उदा. रमेशभाऊ ५ बकेट रॉयल पेंट ३२०० प्रमाणे, मजुरी १४०००...",
    createBillBtn: "बिल बनवा",
    parsing: "तयार होत आहे...",

    safetyReadbackTitle: "५ सेकंद खात्री रीप्ले",
    readbackMuted: "ऑडिओ रीप्ले म्युट आहे",
    unmuteReadback: "आवाज चालू करा",
    replay: "पुन्हा ऐका",
    mute: "म्युट",
    voiceReplyBtn: "बोलून उत्तर द्या",
    listeningCmd: "ऐकत आहोत...",
    confirmHaanBtn: "हो, पाठवा",
    undoBtn: "मागे घ्या",

    step1Title: "टप्पा १ · तपासा आणि सुधारा",
    step2Title: "टप्पा २ · ग्राहकाला पाठवा",
    estimateLabel: "अंदाजपत्रक",
    invoiceLabel: "बिल / पावती",
    needsRateBadge: "दर भरा",
    confirmedBadge: "सील पक्का",
    customerLabel: "ग्राहक",
    matchesLabel: "जुळले",
    rateTbdBadge: "दर बाकी",
    addRateBtn: "+ दर भरा",
    lastRatePrefix: "मागील दर",
    subtotalLabel: "उप-एकूण",
    gst18Label: "जीएसटी (18%)",
    grandTotalLabel: "एकूण रक्कम",
    advanceLabel: "आगाऊ (Advance)",
    balanceDueLabel: "बाकी रक्कम",
    tamperSealedLabel: "SHA-256 सुरक्षित",
    speakFixBtn: "बोलून बदला",
    confirmBillBtn: "बिल पक्के करा →",
    savingBtn: "जतन होत आहे...",
    newBillBtn: "+ नवीन बिल",
    customerLangTitle: "ग्राहकाची भाषा",
    ownerViewTab: "माझे व्ह्यू",
    customerViewTab: "ग्राहक व्ह्यू",
    digitsLocked: "आकडे लॉक",
    translating: "भाषांतर होत आहे...",
    whatsappPhoneLabel: "ग्राहक व्हॉट्सअ‍ॅप (+91 ऐच्छिक)",
    sendOnWhatsappBtn: "व्हॉट्सअ‍ॅपवर पाठवा",
    bilingualPdfBtn: "द्विभाषी PDF",
    buyerSignOffBtn: "ग्राहक मंजुरी",
    wisprDrawerTitle: "आवाज गोंधळ / टाइप पर्याय",
    wisprApplyBtn: "बदल लागू करा",

    totalReceivableLabel: "एकूण येणे बाकी",
    morningBriefingBtn: "आजचा हिशोब ऐका",
    stopAudioBtn: "थांबा",
    askPlaceholder: 'खात्याला विचारा: "पाटील यांचे किती बाकी?", "आजची विक्री?"',
    askBtn: "AI ला विचारा",
    noSavedBills: "खात्यात अद्याप बिल नाही.",
    paymentBtn: "+ जमा रक्कम",
    addScopeV2Btn: "वाढीव काम v2",
    remindBtn: "आठवण पाठवा",
    recordPaymentTitle: "जमा रक्कम नोंदवा",
    savePaymentBtn: "जमा जतन करा",
    addScopeV2Title: "वाढीव काम जोडा (सुधारित v2+)",
    issueRevisedV2Btn: "सुधारित बिल काढा",
    remindTitle: "उधारी आठवण पाठवा",
    sendWhatsappReminderBtn: "व्हॉट्सअ‍ॅपवर पाठवा",
    previewAudioBtn: "ऑडिओ ऐका",

    botTitle: "BoliBill व्हॉट्सअ‍ॅप बॉट",
    botSubtitle: "व्हॉइस नोट पाठवा → द्विभाषी PDF + UPI QR",
    simulatorBtn: "सिम्युलेटर",
    botWelcome:
      "नमस्कार! कोणतीही १५ सेकंदांची व्हॉइस नोट इथे फॉरवर्ड करा आणि त्वरित द्विभाषी PDF, UPI QR आणि आवाज सारांश मिळवा.",
    playAudioSummary: "आवाज सारांश ऐका",
    playingAudioSummary: "सारांश सुरू आहे (थांबवण्यासाठी दाबा)",
    openVerifyLinkBtn: "/verify लिंक उघडा",
    simulateUpiPayBtn: "UPI पेमेंट सिम्युलेट करा",
    forward15sBtn: "15s व्हॉइस नोट फॉरवर्ड",
    forwardBuyerOrderBtn: "ग्राहक ऑर्डर ऑडिओ फॉरवर्ड",
    processingBtn: "प्रक्रिया सुरू...",

    profileTitle: "व्यवसाय प्रोफाइल",
    profileSubtitle: "PDF बिल, UPI QR आणि अ‍ॅप भाषेसाठी",
    shopNameLabel: "दुकान / कंत्राटदाराचे नाव",
    upiIdLabel: "UPI ID (QR व पेमेंटसाठी)",
    phoneLabel: "फोन नंबर",
    cityLabel: "शहर",
    gstinLabel: "GSTIN (ऐच्छिक)",
    ownerLangFieldLabel: "मालकाची अ‍ॅप आणि आवाज भाषा",
    saveProfileBtn: "प्रोफाइल जतन करा",

    verifiedDigitalParchi: "प्रमाणित डिजिटल पावती",
    backBtn: "मागे",
    pendingSignOffPill: "मंजुरी बाकी",
    scopeApprovedPill: "काम मंजूर ✓",
    paidVerifiedPill: "पूर्ण जमा ✓",
    disputedPill: "आक्षेप नोंदवला",
    supersededPill: "जुनी आवृत्ती",
    sealMismatchPill: "सील अवैध",
    buyerLanguageLabel: "तुमच्या भाषेत पहा",
    listenAudioSummaryBtn: "आवाज सारांश ऐका",
    itemsBreakdownTitle: "कामाचा व सामानाचा तपशील",
    newInV2Badge: "v2 मध्ये नवीन",
    yourNameSignOffLabel: "तुमचे नाव (मंजुरीसाठी)",
    approveScopeConfirmBtn: "काम व बिल मंजूर करा",
    verifyingSealBtn: "तपासणी सुरू...",
    payNowDemoBtn: "आता पैसे भरा (डेमो)",
    flagScopeIssueBtn: "चूक कळवा",
    submitDisputeBtn: "तक्रार नोंदवा",
    downloadPdfBtn: "द्विभाषी PDF डाउनलोड करा",
    generatingPdfBtn: "PDF तयार होत आहे...",
    scanToPayTitle: "पैसे भरण्यासाठी UPI QR स्कॅन करा",
    scopeSealTitle: "SHA-256 सुरक्षा सील",

    itemsLabel: "वस्तू",
    addRowBtn: "नवीन ओळ",
    qtyLabel: "प्रमाण",
    unitLabel: "एकक",
    rateLabel: "दर (₹)",
    selfCorrectedBadge: "स्वतः सुधारले",
    updatedRateBadge: "सुधारित",
    revisedAdditionBadge: "वाढीव काम",
    highValueWarningText:
      "₹5,00,000 पेक्षा जास्त रकमेचे बिल — पाठवण्यापूर्वी सर्व दर तपासा.",
    simulatorSheetTitle: "AB0 सँडबॉक्स सिम्युलेटर",
    simulatorSheetSubtitle:
      "झिरो-की डॉकर किंवा क्लाउड मोडमध्ये थेट वेबहुक चालवा:",
    simVoiceWebhookBtn: "1. इनबाउंड व्हॉट्सअ‍ॅप व्हॉइस नोट वेबहुक",
    simUpiWebhookBtn: "2. इनबाउंड UPI पेमेंट कॉलबॅक (ऑटो-पेड)",
    demoVideoSheetSubtitle:
      "BoliBill — व्हॉइसवरून व्हॉट्सअ‍ॅप कोटेशन, बिल आणि UPI लिंक डेमो",
    watchOnYoutubeBtn: "YouTube वर पहा",
    keytermsSheetSubtitle:
      "SQLite दर मेमरी आणि मागील बिलांमधून काढलेले व्यापार शब्द",
    loadingKeyterms: "व्यापार शब्द लोड होत आहेत...",
    loadingLedger: "SQLite खाते लोड होत आहे...",
    billedLabel: "एकूण बिल",
    paidLabel: "जमा",
    settledBadge: "पूर्ण जमा ✓",
    openBtn: "उघडा",
    signOffLink: "मंजुरी",
    amountReceivedLabel: "मिळालेली रक्कम (₹)",
    toneGentle: "नम्र",
    toneFirm: "ठाम",
    toneFinal: "अंतिम",
    upiInvalidHint: "@ असलेला वैध UPI ID टाका (उदा. name@upi)",
    gstinInvalidHint: "GSTIN १५ अक्षरे/अंकांचा असावा (उदा. 27AAAAA0000A1Z5)",
    closeSheetLabel: "शीट बंद करा",
  },

  kn: {
    cloudLive: "ಕ್ಲೌಡ್ ಲೈವ್",
    localDocker: "ಲೋಕಲ್ ಡಾಕರ್",
    tabCreate: "ಬಿಲ್ ಮಾಡಿ",
    tabKhata: "ಖಾತಾ",
    tabBot: "ಬಾಟ್",
    micSpeak: "ಮಾತನಾಡಿ",
    micStop: "ನಿಲ್ಲಿಸಿ",
    menuSimulator: "AB0 ಸ್ಯಾಂಡ್‌ಬಾಕ್ಸ್ ಸಿಮ್ಯುಲೇಟರ್",
    menuDemoVideo: "ಹ್ಯಾಕಥಾನ್ ಡೆಮೋ ವೀಡಿಯೊ",
    menuTradeKeyterms: "ಟಾಪ್ 50 ವ್ಯಾಪಾರ ಪದಗಳು",
    menuBusinessProfile: "ವ್ಯವಹಾರ ಪ್ರೊಫೈಲ್",
    menuOpenVerify: "ಗ್ರಾಹಕ /verify ಪುಟ ತೆರೆಯಿರಿ",
    menuClearBills: "ಎಲ್ಲಾ ಬಿಲ್‌ಗಳನ್ನು ತೆರವುಗೊಳಿಸಿ",
    clearBillsTitle: "ಉಳಿಸಿದ ಎಲ್ಲಾ ಬಿಲ್‌ಗಳನ್ನು ಅಳಿಸಬೇಕೆ?",
    clearBillsSubtitle: "ಎಲ್ಲಾ ಬಿಲ್‌ಗಳು, ಗ್ರಾಹಕರು, ಪಾವತಿಗಳು ಮತ್ತು ಬಾಟ್ ಚಾಟ್ ಅಳಿಸಲಾಗುತ್ತದೆ. ನಿಮ್ಮ ವ್ಯಾಪಾರ ಪ್ರೊಫೈಲ್ ಮತ್ತು ದರ ಮೆಮೊರಿ ಸುರಕ್ಷಿತವಾಗಿರುತ್ತವೆ.",
    clearBillsConfirmBtn: "ಹೌದು, ಎಲ್ಲಾ ಬಿಲ್ ತೆರವುಗೊಳಿಸಿ",
    appLanguageLabel: "ಅಪ್ಲಿಕೇಶನ್ ಭಾಷೆ",

    voiceInputLanguage: "ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಭಾಷೆ",
    detectedPrefix: "ಗುರುತಿಸಿದ ಭಾಷೆ",
    quickVoiceScenarios: "ತ್ವರಿತ ಧ್ವನಿ ಉದಾಹರಣೆಗಳು",
    tapToParseLive: "ಪರೀಕ್ಷಿಸಲು ಒತ್ತಿ",
    recentCustomers: "ಇತ್ತೀಚಿನ ಗ್ರಾಹಕರು",
    tapOpen: "ತೆರೆಯಿರಿ",
    tapMicInstruction: "ಮಧ್ಯದ 'ಮಾತನಾಡಿ' ಮೈಕ್ ಒತ್ತಿ ಅಥವಾ ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ",
    listeningNow: "ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದೆ... ಮುಗಿದಾಗ ನಿಲ್ಲಿಸಿ ಒತ್ತಿ",
    cancel: "ರದ್ದು",
    done: "ಮುಗಿಯಿತು",
    typeOrPasteLabel: "ಅಥವಾ ಟೈಪ್ / ಪೇಸ್ಟ್ ಮಾಡಿ (Wispr Flow)",
    typeOrPastePlaceholder: "ಉದಾ: ರಮೇಶ್ 5 ಬಕೆಟ್ ರಾಯಲ್ ಪೇಂಟ್ 3200, ಕೂಲಿ 14000...",
    createBillBtn: "ಬಿಲ್ ರಚಿಸಿ",
    parsing: "ರಚಿಸಲಾಗುತ್ತಿದೆ...",

    safetyReadbackTitle: "5 ಸೆಕೆಂಡ್ ಧ್ವನಿ ಪರಿಶೀಲನೆ",
    readbackMuted: "ಧ್ವನಿ ಮ್ಯೂಟ್ ಆಗಿದೆ",
    unmuteReadback: "ಧ್ವನಿ ಆನ್ ಮಾಡಿ",
    replay: "ಮತ್ತೆ ಕೇಳಿ",
    mute: "ಮ್ಯೂಟ್",
    voiceReplyBtn: "ಮಾತನಾಡಿ ಉತ್ತರಿಸಿ",
    listeningCmd: "ಕೇಳುತ್ತಿದೆ...",
    confirmHaanBtn: "ಸರಿ, ಕಳುಹಿಸಿ",
    undoBtn: "ಹಿಂತಿರುಗಿಸಿ",

    step1Title: "ಹಂತ 1 · ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಸರಿಪಡಿಸಿ",
    step2Title: "ಹಂತ 2 · ಗ್ರಾಹಕರಿಗೆ ಕಳುಹಿಸಿ",
    estimateLabel: "ಅಂದಾಜು ಪಟ್ಟಿ",
    invoiceLabel: "ಬಿಲ್ / ಇನ್‌ವಾಯ್ಸ್",
    needsRateBadge: "ದರ ನಮೂದಿಸಿ",
    confirmedBadge: "ಸೀಲ್ ಆಗಿದೆ",
    customerLabel: "ಗ್ರಾಹಕ",
    matchesLabel: "ಹೊಂದಾಣಿಕೆ",
    rateTbdBadge: "ದರ ಬಾಕಿ",
    addRateBtn: "+ ದರ ಸೇರಿಸಿ",
    lastRatePrefix: "ಹಿಂದಿನ ದರ",
    subtotalLabel: "ಉಪ-ಮೊತ್ತ",
    gst18Label: "ಜಿಎಸ್‌ಟಿ (18%)",
    grandTotalLabel: "ಒಟ್ಟು ಮೊತ್ತ",
    advanceLabel: "ಮುಂಗಡ (Advance)",
    balanceDueLabel: "ಬಾಕಿ ಮೊತ್ತ",
    tamperSealedLabel: "SHA-256 ಸುರಕ್ಷಿತ",
    speakFixBtn: "ಮಾತನಾಡಿ ತಿದ್ದಿ",
    confirmBillBtn: "ಬಿಲ್ ದೃಢೀಕರಿಸಿ →",
    savingBtn: "ಉಳಿಸಲಾಗುತ್ತಿದೆ...",
    newBillBtn: "+ ಹೊಸ ಬಿಲ್",
    customerLangTitle: "ಗ್ರಾಹಕರ ಭಾಷೆ",
    ownerViewTab: "ಮಾಲೀಕರ ನೋಟ",
    customerViewTab: "ಗ್ರಾಹಕರ ನೋಟ",
    digitsLocked: "ಅಂಕಿ ಲಾಕ್",
    translating: "ಅನುವಾದಿಸಲಾಗುತ್ತಿದೆ...",
    whatsappPhoneLabel: "ಗ್ರಾಹಕರ ವಾಟ್ಸಾಪ್ (+91 ಐಚ್ಛಿಕ)",
    sendOnWhatsappBtn: "ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ಕಳುಹಿಸಿ",
    bilingualPdfBtn: "ದ್ವಿಭಾಷಾ PDF",
    buyerSignOffBtn: "ಗ್ರಾಹಕ ಒಪ್ಪಿಗೆ",
    wisprDrawerTitle: "ಶಬ್ದ ಪ್ರದೇಶ / ಪಠ್ಯ ಟೈಪ್ ಆಯ್ಕೆ",
    wisprApplyBtn: "ಅನ್ವಯಿಸಿ",

    totalReceivableLabel: "ಒಟ್ಟು ಬಾಕಿ ಮೊತ್ತ",
    morningBriefingBtn: "ಇಂದಿನ ಲೆಕ್ಕ ಕೇಳಿ",
    stopAudioBtn: "ನಿಲ್ಲಿಸಿ",
    askPlaceholder: 'ಖಾತಾ ಕೇಳಿ: "ರಮೇಶ್ ಬಾಕಿ ಎಷ್ಟು?", "ಇಂದಿನ ಮಾರಾಟ?"',
    askBtn: "AI ಕೇಳಿ",
    noSavedBills: "ಖಾತಾದಲ್ಲಿ ಇನ್ನೂ ಬಿಲ್ ಇಲ್ಲ.",
    paymentBtn: "+ ಪಾವತಿ",
    addScopeV2Btn: "ಕೆಲಸ ಸೇರಿಸಿ v2",
    remindBtn: "ಜ್ಞಾಪನೆ",
    recordPaymentTitle: "ಪಾವತಿ ದಾಖಲಿಸಿ",
    savePaymentBtn: "ಪಾವತಿ ಉಳಿಸಿ",
    addScopeV2Title: "ಹೆಚ್ಚುವರಿ ಕೆಲಸ ಸೇರಿಸಿ (v2+)",
    issueRevisedV2Btn: "ತಿದ್ದುಪಡಿ ಬಿಲ್ ನೀಡಿ",
    remindTitle: "ಬಾಕಿ ಜ್ಞಾಪನೆ ಕಳುಹಿಸಿ",
    sendWhatsappReminderBtn: "ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ಕಳುಹಿಸಿ",
    previewAudioBtn: "ಧ್ವನಿ ಕೇಳಿ",

    botTitle: "BoliBill ವಾಟ್ಸಾಪ್ ಬಾಟ್",
    botSubtitle: "ಧ್ವನಿ ಸಂದೇಶ ಕಳುಹಿಸಿ → ದ್ವಿಭಾಷಾ PDF + UPI QR",
    simulatorBtn: "ಸಿಮ್ಯುಲೇಟರ್",
    botWelcome:
      "ನಮಸ್ಕಾರ! ಯಾವುದೇ 15 ಸೆಕೆಂಡಿನ ಕೆಲಸದ ಧ್ವನಿ ಸಂದೇಶವನ್ನು ಇಲ್ಲಿ ಫಾರ್ವರ್ಡ್ ಮಾಡಿ — ದ್ವಿಭಾಷಾ PDF ಮತ್ತು UPI QR ತಕ್ಷಣ ಸಿಗುತ್ತದೆ.",
    playAudioSummary: "ಧ್ವನಿ ಸಾರಾಂಶ ಕೇಳಿ",
    playingAudioSummary: "ಸಾರಾಂಶ ಕೇಳಿಸುತ್ತಿದೆ (ನಿಲ್ಲಿಸಲು ಒತ್ತಿ)",
    openVerifyLinkBtn: "/verify ಲಿಂಕ್ ತೆರೆಯಿರಿ",
    simulateUpiPayBtn: "UPI ಪಾವತಿ ಸಿಮ್ಯುಲೇಟ್",
    forward15sBtn: "15s ಧ್ವನಿ ನೋಟ್ ಫಾರ್ವರ್ಡ್",
    forwardBuyerOrderBtn: "ಗ್ರಾಹಕ ಆರ್ಡರ್ ಫಾರ್ವರ್ಡ್",
    processingBtn: "ಪ್ರಕ್ರಿಯೆಯಲ್ಲಿದೆ...",

    profileTitle: "ವ್ಯವಹಾರ ಪ್ರೊಫೈಲ್",
    profileSubtitle: "PDF ಬಿಲ್, UPI QR ಮತ್ತು ಅಪ್ಲಿಕೇಶನ್ ಭಾಷೆಗಾಗಿ",
    shopNameLabel: "ಅಂಗಡಿ / ಗುತ್ತಿಗೆದಾರರ ಹೆಸರು",
    upiIdLabel: "UPI ID (QR ಮತ್ತು ಪಾವತಿಗೆ)",
    phoneLabel: "ಫೋನ್ ಸಂಖ್ಯೆ",
    cityLabel: "ನಗರ",
    gstinLabel: "GSTIN (ಐಚ್ಛಿಕ)",
    ownerLangFieldLabel: "ಮಾಲೀಕರ ಅಪ್ಲಿಕೇಶನ್ ಮತ್ತು ಧ್ವನಿ ಭಾಷೆ",
    saveProfileBtn: "ಪ್ರೊಫೈಲ್ ಉಳಿಸಿ",

    verifiedDigitalParchi: "ದೃಢೀಕೃತ ಡಿಜಿಟಲ್ ರಸೀದಿ",
    backBtn: "ಹಿಂದೆ",
    pendingSignOffPill: "ಒಪ್ಪಿಗೆ ಬಾಕಿ",
    scopeApprovedPill: "ಕೆಲಸ ಒಪ್ಪಿಗೆ ✓",
    paidVerifiedPill: "ಪಾವತಿ ಪೂರ್ಣ ✓",
    disputedPill: "ತಕರಾರು",
    supersededPill: "ಹಳೆಯ ಆವೃತ್ತಿ",
    sealMismatchPill: "ಸೀಲ್ ದೋಷ",
    buyerLanguageLabel: "ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ ನೋಡಿ",
    listenAudioSummaryBtn: "ಧ್ವನಿ ಸಾರಾಂಶ ಕೇಳಿ",
    itemsBreakdownTitle: "ವಸ್ತುಗಳ ವಿವರ",
    newInV2Badge: "v2 ನಲ್ಲಿ ಹೊಸದು",
    yourNameSignOffLabel: "ನಿಮ್ಮ ಹೆಸರು (ಒಪ್ಪಿಗೆಗಾಗಿ)",
    approveScopeConfirmBtn: "ಕೆಲಸ ಮತ್ತು ಬಿಲ್ ಒಪ್ಪಿ",
    verifyingSealBtn: "ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ...",
    payNowDemoBtn: "ಈಗ ಪಾವತಿಸಿ (ಡೆಮೋ)",
    flagScopeIssueBtn: "ದೋಷ ತಿಳಿಸಿ",
    submitDisputeBtn: "ತಕರಾರು ಸಲ್ಲಿಸಿ",
    downloadPdfBtn: "ದ್ವಿಭಾಷಾ PDF ಡೌನ್‌ಲೋಡ್",
    generatingPdfBtn: "PDF ತಯಾರಾಗುತ್ತಿದೆ...",
    scanToPayTitle: "ಪಾವತಿಸಲು UPI QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ",
    scopeSealTitle: "SHA-256 ಭದ್ರತಾ ಸೀಲ್",

    itemsLabel: "ವಸ್ತುಗಳು",
    addRowBtn: "ಸಾಲು ಸೇರಿಸಿ",
    qtyLabel: "ಪ್ರಮಾಣ",
    unitLabel: "ಘಟಕ",
    rateLabel: "ದರ (₹)",
    selfCorrectedBadge: "ಸ್ವಯಂ ತಿದ್ದುಪಡಿ",
    updatedRateBadge: "ನವೀಕರಿಸಲಾಗಿದೆ",
    revisedAdditionBadge: "ತಿದ್ದುಪಡಿ ಸೇರ್ಪಡೆ",
    highValueWarningText:
      "₹5,00,000 ಕ್ಕಿಂತ ಹೆಚ್ಚಿನ ಮೊತ್ತದ ಬಿಲ್ — ಕಳುಹಿಸುವ ಮೊದಲು ದರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.",
    simulatorSheetTitle: "AB0 ಸ್ಯಾಂಡ್‌ಬಾಕ್ಸ್ ಸಿಮ್ಯುಲೇಟರ್",
    simulatorSheetSubtitle:
      "ಲೋಕಲ್ ಡಾಕರ್ ಅಥವಾ ಕ್ಲೌಡ್ ಮೋಡ್‌ನಲ್ಲಿ ವೆಬ್‌ಹುಕ್‌ಗಳನ್ನು ಪರೀಕ್ಷಿಸಿ:",
    simVoiceWebhookBtn: "1. ಒಳಬರುವ ವಾಟ್ಸಾಪ್ ಧ್ವನಿ ಸಂದೇಶ ವೆಬ್‌ಹುಕ್",
    simUpiWebhookBtn: "2. ಒಳಬರುವ UPI ಪಾವತಿ ಕಾಲ್‌ಬ್ಯಾಕ್ (ಸ್ವಯಂ ಪಾವತಿ)",
    demoVideoSheetSubtitle:
      "BoliBill — ಧ್ವನಿಯಿಂದ ವಾಟ್ಸಾಪ್ ಅಂದಾಜು, ಬಿಲ್ ಮತ್ತು UPI ಲಿಂಕ್ ಡೆಮೋ",
    watchOnYoutubeBtn: "YouTube ನಲ್ಲಿ ವೀಕ್ಷಿಸಿ",
    keytermsSheetSubtitle:
      "SQLite ದರ ಮೆಮೊರಿ ಮತ್ತು ಹಿಂದಿನ ಬಿಲ್‌ಗಳಿಂದ ತೆಗೆದ ವ್ಯಾಪಾರ ಪದಗಳು",
    loadingKeyterms: "ವ್ಯಾಪಾರ ಪದಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗುತ್ತಿದೆ...",
    loadingLedger: "SQLite ಖಾತಾ ಲೋಡ್ ಆಗುತ್ತಿದೆ...",
    billedLabel: "ಒಟ್ಟು ಬಿಲ್",
    paidLabel: "ಪಾವತಿಸಿದ",
    settledBadge: "ಪೂರ್ಣ ಪಾವತಿ ✓",
    openBtn: "ತೆರೆಯಿರಿ",
    signOffLink: "ಒಪ್ಪಿಗೆ",
    amountReceivedLabel: "ಸ್ವೀಕರಿಸಿದ ಮೊತ್ತ (₹)",
    toneGentle: "ಸೌಮ್ಯ",
    toneFirm: "ದೃಢ",
    toneFinal: "ಅಂತಿಮ",
    upiInvalidHint: "@ ಹೊಂದಿರುವ ಮಾನ್ಯ UPI ID ನಮೂದಿಸಿ (ಉದಾ. name@upi)",
    gstinInvalidHint:
      "GSTIN 15 ಅಕ್ಷರ/ಅಂಕಿಗಳನ್ನು ಹೊಂದಿರಬೇಕು (ಉದಾ. 27AAAAA0000A1Z5)",
    closeSheetLabel: "ಶೀಟ್ ಮುಚ್ಚಿ",
  },

  ta: {
    cloudLive: "கிளவுட் லைவ்",
    localDocker: "லோக்கல் டாக்கர்",
    tabCreate: "பில் உருவாக்கு",
    tabKhata: "கணக்கு",
    tabBot: "பாட்",
    micSpeak: "பேசு",
    micStop: "நிறுத்து",
    menuSimulator: "AB0 சோதனை சிமுலேட்டர்",
    menuDemoVideo: "ஹேக்கத்தான் டெமோ வீடியோ",
    menuTradeKeyterms: "டாப் 50 தொழில் சொற்கள்",
    menuBusinessProfile: "வணிக சுயவிவரம்",
    menuOpenVerify: "வாடிக்கையாளர் /verify பக்கம்",
    menuClearBills: "அனைத்து பில்களையும் அழி",
    clearBillsTitle: "சேமித்த அனைத்து பில்களையும் அழிக்கவா?",
    clearBillsSubtitle: "அனைத்து பில்கள், வாடிக்கையாளர்கள், பண வரவுகள் மற்றும் பாட் வரலாறு நீக்கப்படும். வணிக சுயவிவரம் மற்றும் விலை நினைவகம் பாதுகாப்பாக இருக்கும்.",
    clearBillsConfirmBtn: "ஆம், அனைத்தையும் அழி",
    appLanguageLabel: "செயலி மொழி",

    voiceInputLanguage: "பேசும் மொழி",
    detectedPrefix: "கண்டறிந்த மொழி",
    quickVoiceScenarios: "விரைவு குரல் மாதிரிகள்",
    tapToParseLive: "சோதிக்க அழுத்தவும்",
    recentCustomers: "சமீபத்திய வாடிக்கையாளர்கள்",
    tapOpen: "திற",
    tapMicInstruction: "நடுவில் உள்ள 'பேசு' மைக்கை அழுத்தவும் அல்லது தட்டச்சு செய்யவும்",
    listeningNow: "கேட்கிறது... முடிந்ததும் 'நிறுத்து' அழுத்தவும்",
    cancel: "ரத்து",
    done: "முடிந்தது",
    typeOrPasteLabel: "அல்லது தட்டச்சு செய்யவும் (Wispr Flow)",
    typeOrPastePlaceholder: "எ.கா: ரமேஷ் 5 பக்கெட் ராயல் பெயிண்ட் 3200, கூலி 14000...",
    createBillBtn: "பில் உருவாக்கு",
    parsing: "உருவாகிறது...",

    safetyReadbackTitle: "5 விநாடி குரல் சரிபார்ப்பு",
    readbackMuted: "குரல் மியூட் செய்யப்பட்டது",
    unmuteReadback: "ஒலியை இயக்கு",
    replay: "மீண்டும் கேள்",
    mute: "மியூட்",
    voiceReplyBtn: "பேசி பதில் சொல்",
    listeningCmd: "கேட்கிறது...",
    confirmHaanBtn: "சரி, அனுப்பு",
    undoBtn: "திரும்பப் பெறு",

    step1Title: "படி 1 · சரிபார்த்து திருத்து",
    step2Title: "படி 2 · வாடிக்கையாளருக்கு அனுப்பு",
    estimateLabel: "மதிப்பீடு",
    invoiceLabel: "பில் / ரசீது",
    needsRateBadge: "விலை உள்ளிடு",
    confirmedBadge: "சீல் உறுதி",
    customerLabel: "வாடிக்கையாளர்",
    matchesLabel: "பொருத்தங்கள்",
    rateTbdBadge: "விலை இல்லை",
    addRateBtn: "+ விலை சேர்",
    lastRatePrefix: "முந்தைய விலை",
    subtotalLabel: "கூட்டுத்தொகை",
    gst18Label: "ஜிஎஸ்டி (18%)",
    grandTotalLabel: "மொத்த தொகை",
    advanceLabel: "முன்பணம் (Advance)",
    balanceDueLabel: "பாக்கி தொகை",
    tamperSealedLabel: "SHA-256 பாதுகாப்பு",
    speakFixBtn: "பேசி திருத்து",
    confirmBillBtn: "பில் உறுதி செய் →",
    savingBtn: "சேமிக்கிறது...",
    newBillBtn: "+ புதிய பில்",
    customerLangTitle: "வாடிக்கையாளர் மொழி",
    ownerViewTab: "உரிமையாளர் பார்வை",
    customerViewTab: "வாடிக்கையாளர் பார்வை",
    digitsLocked: "எண்கள் பூட்டு",
    translating: "மொழிபெயர்க்கிறது...",
    whatsappPhoneLabel: "வாடிக்கையாளர் வாட்ஸ்அப் (+91 விருப்பம்)",
    sendOnWhatsappBtn: "வாட்ஸ்அப்பில் அனுப்பு",
    bilingualPdfBtn: "இருமொழி PDF",
    buyerSignOffBtn: "வாடிக்கையாளர் ஒப்புதல்",
    wisprDrawerTitle: "சத்தமான இடம் / தட்டச்சு மாற்று",
    wisprApplyBtn: "திருத்தத்தை சேர்",

    totalReceivableLabel: "மொத்த வரவேண்டிய பாக்கி",
    morningBriefingBtn: "இன்றைய கணக்கு கேள்",
    stopAudioBtn: "நிறுத்து",
    askPlaceholder: 'கணக்கு கேள்: "ரமேஷ் பாக்கி எவ்வளவு?", "இன்றைய விற்பனை?"',
    askBtn: "AI கேள்",
    noSavedBills: "கணக்கில் இன்னும் பில்கள் இல்லை.",
    paymentBtn: "+ பணம் வரவு",
    addScopeV2Btn: "கூடுதல் வேலை v2",
    remindBtn: "நினைவூட்டல்",
    recordPaymentTitle: "பணம் வரவு பதிவு",
    savePaymentBtn: "வரவை சேமி",
    addScopeV2Title: "கூடுதல் வேலை சேர் (v2+)",
    issueRevisedV2Btn: "திருத்திய பில் வெளியிடு",
    remindTitle: "பாக்கி நினைவூட்டல் அனுப்பு",
    sendWhatsappReminderBtn: "வாட்ஸ்அப்பில் அனுப்பு",
    previewAudioBtn: "குரல் கேள்",

    botTitle: "BoliBill வாட்ஸ்அப் பாட்",
    botSubtitle: "குரல் பதிவு அனுப்பு → இருமொழி PDF + UPI QR",
    simulatorBtn: "சிமுலேட்டர்",
    botWelcome:
      "வணக்கம்! 15 விநாடி வேலை குரல் பதிவை இங்கே ஃபார்வர்ட் செய்யவும் — இருமொழி PDF மற்றும் UPI QR உடனே கிடைக்கும்.",
    playAudioSummary: "குரல் சுருக்கம் கேள்",
    playingAudioSummary: "ஒலிக்கிறது (நிறுத்த அழுத்தவும்)",
    openVerifyLinkBtn: "/verify இணைப்பை திற",
    simulateUpiPayBtn: "UPI பணம் செலுத்து சோதனை",
    forward15sBtn: "15s குரல் பதிவு ஃபார்வர்ட்",
    forwardBuyerOrderBtn: "வாடிக்கையாளர் ஆர்டர் ஃபார்வர்ட்",
    processingBtn: "செயலாக்கம்...",

    profileTitle: "வணிக சுயவிவரம்",
    profileSubtitle: "PDF பில், UPI QR மற்றும் செயலி மொழிக்கு",
    shopNameLabel: "கடை / ஒப்பந்ததாரர் பெயர்",
    upiIdLabel: "UPI ID (QR & பணம் பெற)",
    phoneLabel: "தொலைபேசி எண்",
    cityLabel: "நகரம்",
    gstinLabel: "GSTIN (விருப்பம்)",
    ownerLangFieldLabel: "உரிமையாளர் செயலி & குரல் மொழி",
    saveProfileBtn: "சுயவிவரத்தை சேமி",

    verifiedDigitalParchi: "சரிபார்க்கப்பட்ட டிஜிட்டல் ரசீது",
    backBtn: "பின்",
    pendingSignOffPill: "ஒப்புதல் நிலுவை",
    scopeApprovedPill: "வேலை ஒப்புதல் ✓",
    paidVerifiedPill: "பணம் செலுத்தப்பட்டது ✓",
    disputedPill: "புகார்",
    supersededPill: "பழைய பதிப்பு",
    sealMismatchPill: "சீல் பிழை",
    buyerLanguageLabel: "உங்கள் மொழியில் பார்க்க",
    listenAudioSummaryBtn: "குரல் சுருக்கம் கேள்",
    itemsBreakdownTitle: "பொருட்கள் விவரம்",
    newInV2Badge: "v2 புதியது",
    yourNameSignOffLabel: "உங்கள் பெயர் (ஒப்புதலுக்கு)",
    approveScopeConfirmBtn: "வேலை & பில்லை உறுதி செய்",
    verifyingSealBtn: "சரிபார்க்கிறது...",
    payNowDemoBtn: "இப்போது செலுத்து (டெமோ)",
    flagScopeIssueBtn: "சிக்கலை தெரிவி",
    submitDisputeBtn: "புகாரை சமர்ப்பி",
    downloadPdfBtn: "இருமொழி PDF பதிவிறக்கு",
    generatingPdfBtn: "PDF உருவாகிறது...",
    scanToPayTitle: "பணம் செலுத்த UPI QR ஸ்கேன் செய்க",
    scopeSealTitle: "SHA-256 பாதுகாப்பு சீல்",

    itemsLabel: "பொருட்கள்",
    addRowBtn: "வரிசை சேர்",
    qtyLabel: "அளவு",
    unitLabel: "அலகு",
    rateLabel: "விலை (₹)",
    selfCorrectedBadge: "தானாக திருத்தப்பட்டது",
    updatedRateBadge: "புதுப்பிக்கப்பட்டது",
    revisedAdditionBadge: "திருத்தப்பட்ட சேர்க்கை",
    highValueWarningText:
      "₹5,00,000-க்கு மேல் உள்ள பில் — அனுப்பும் முன் ஒவ்வொரு விலையையும் சரிபார்க்கவும்.",
    simulatorSheetTitle: "AB0 சோதனை சிமுலேட்டர்",
    simulatorSheetSubtitle:
      "லோக்கல் டாக்கர் அல்லது கிளவுட் முறையில் வெப்ஹூக்குகளை சோதிக்கவும்:",
    simVoiceWebhookBtn: "1. உள்வரும் வாட்ஸ்அப் குரல் செய்தி வெப்ஹூக்",
    simUpiWebhookBtn: "2. உள்வரும் UPI பண வரவு கால்பேக் (தானியங்கி)",
    demoVideoSheetSubtitle:
      "BoliBill — குரல் வழியாக வாட்ஸ்அப் பில் மற்றும் UPI இணைப்பு டெமோ",
    watchOnYoutubeBtn: "YouTube-ல் பார்க்க",
    keytermsSheetSubtitle:
      "SQLite விலை நினைவகம் மற்றும் பழைய பில்களிலிருந்து எடுத்த சொற்கள்",
    loadingKeyterms: "தொழில் சொற்கள் ஏற்றப்படுகிறது...",
    loadingLedger: "SQLite கணக்கு ஏற்றப்படுகிறது...",
    billedLabel: "பில் தொகை",
    paidLabel: "பெற்றது",
    settledBadge: "முழுவதும் பெற்றது ✓",
    openBtn: "திற",
    signOffLink: "ஒப்புதல்",
    amountReceivedLabel: "பெற்ற தொகை (₹)",
    toneGentle: "மென்மையான",
    toneFirm: "உறுதியான",
    toneFinal: "இறுதி",
    upiInvalidHint: "@ கொண்ட சரியான UPI ID உள்ளிடவும் (எ.கா. name@upi)",
    gstinInvalidHint:
      "GSTIN 15 எழுத்துகள்/எண்கள் கொண்டதாக இருக்க வேண்டும் (எ.கா. 27AAAAA0000A1Z5)",
    closeSheetLabel: "தாளை மூடு",
  },
};

export function getUiStrings(lang?: TargetLanguage | string | null): UiStrings {
  const clean = String(lang || "en")
    .trim()
    .toLowerCase();
  if (clean.startsWith("hi")) return UI_TRANSLATIONS.hi;
  if (clean.startsWith("mr")) return UI_TRANSLATIONS.mr;
  if (clean.startsWith("kn")) return UI_TRANSLATIONS.kn;
  if (clean.startsWith("ta")) return UI_TRANSLATIONS.ta;
  return UI_TRANSLATIONS.en;
}
