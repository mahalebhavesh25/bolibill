import { NextRequest, NextResponse } from "next/server";
import { getConfiguredApiKey } from "@/lib/env";
import { fromPaise, toPaise } from "@/lib/integrity";
import { listBillsFromLedger, type LedgerBillRow } from "@/lib/ledgerService";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import type { CustomerRecord, TargetLanguage } from "@/lib/types";
import {
  detectLedgerIntent,
  disambiguateCustomerMatches,
} from "@/lib/voiceParser";

export const dynamic = "force-dynamic";

const PRIMARY_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODEL = "gemini-3.1-flash-lite";

type KhataAiIntent =
  | "customer_balance"
  | "daily_sale"
  | "pending_summary"
  | "top_debtors"
  | "send_reminder"
  | "record_payment";

interface CustomerSummaryInput {
  customerId: string;
  customerName: string;
  phone?: string | null;
  preferredLang?: string;
  preferredLangExplicit?: boolean;
  billCount: number;
  totalBilledPaise: number;
  totalPaidPaise: number;
  runningBalancePaise: number;
}

interface GeminiKhataClassification {
  intent?: KhataAiIntent;
  matchedCustomerIds?: string[];
  customerQuery?: string;
  amountRupees?: number | null;
  paymentMode?: "UPI" | "Cash" | null;
}

function cleanGeminiJsonText(rawText: string): string {
  return rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

async function classifyKhataQueryWithGemini(
  query: string,
  customers: CustomerSummaryInput[],
  apiKey: string
): Promise<GeminiKhataClassification | null> {
  const roster = customers.slice(0, 60).map((c) => ({
    id: c.customerId,
    name: c.customerName,
  }));

  const systemPrompt = `You classify Khata / Udhaar ledger search queries for Indian contractors and shopkeepers.
Queries may be in Hindi, Marathi, Kannada, Tamil, Devanagari, Hinglish, or English (e.g. "रमेश जी का कितना बाकी है?", "पाटील यांचे किती बाकी?", "who owes the most?", "aaj ki bikri?", "Ramesh ne 5000 UPI diye", "Amit ko reminder bhejo").
Return ONLY valid JSON:
{
  "intent": "customer_balance" | "daily_sale" | "pending_summary" | "top_debtors" | "send_reminder" | "record_payment",
  "matchedCustomerIds": ["exact id from roster"],
  "customerQuery": "clean Latin/English name extracted if any, e.g. Ramesh",
  "amountRupees": number or null,
  "paymentMode": "UPI" | "Cash" | null
}
Rules:
- Match customer names phonetically across Devanagari/Kannada/Tamil/English (e.g. "रमेश जी" matches "Ramesh ji" or "Ramesh Sharma"). If multiple customers match a first name, include ALL matching IDs in matchedCustomerIds.
- NEVER compute money totals or balances; return intent and customer IDs only.`;

  const userPrompt = `Customer Roster:\n${JSON.stringify(roster)}\n\nUser Query:\n${query}`;

  for (const model of [PRIMARY_MODEL, FALLBACK_MODEL]) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.1,
            },
          }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (res.status === 429 || res.status === 404 || res.status >= 500) {
        continue;
      }
      if (!res.ok) return null;
      const payload = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!raw) return null;
      return JSON.parse(cleanGeminiJsonText(raw)) as GeminiKhataClassification;
    } catch {
      continue;
    }
  }
  return null;
}

function formatKhataAnswer(
  kind:
    | "daily_sale"
    | "pending_summary"
    | "no_pending"
    | "top_debtors"
    | "reminder_not_found"
    | "reminder_ready"
    | "payment_multi"
    | "payment_recording"
    | "balance_multi"
    | "balance_single"
    | "not_found",
  lang: TargetLanguage,
  v: {
    amount?: string;
    count?: number;
    summary?: string;
    name?: string;
    hint?: string;
    mode?: string;
  } = {}
): string {
  const amt = v.amount || "0";
  const cnt = v.count ?? 0;
  switch (kind) {
    case "daily_sale":
      return lang === "en"
        ? `Today's total sale: ₹${amt}`
        : lang === "mr"
          ? `आजची एकूण विक्री: ₹${amt}`
          : lang === "kn"
            ? `ಇಂದಿನ ಒಟ್ಟು ಮಾರಾಟ: ₹${amt}`
            : lang === "ta"
              ? `இன்றைய மொத்த விற்பனை: ₹${amt}`
              : `Aaj ki kul sale: ₹${amt}`;
    case "pending_summary":
      return lang === "en"
        ? `Total pending dues: ₹${amt} (${cnt} bills)`
        : lang === "mr"
          ? `एकूण येणे बाकी: ₹${amt} (${cnt} बिले)`
          : lang === "kn"
            ? `ಒಟ್ಟು ಬಾಕಿ ಮೊತ್ತ: ₹${amt} (${cnt} ಬಿಲ್‌ಗಳು)`
            : lang === "ta"
              ? `மொத்த பாக்கி தொகை: ₹${amt} (${cnt} பில்கள்)`
              : `Kul pending udhaar: ₹${amt} (${cnt} bills)`;
    case "no_pending":
      return lang === "en"
        ? "Zero pending dues — all accounts settled."
        : lang === "mr"
          ? "कोणतीही उधारी बाकी नाही — सर्व हिशोब पूर्ण आहे."
          : lang === "kn"
            ? "ಯಾವುದೇ ಬಾಕಿ ಇಲ್ಲ — ಎಲ್ಲಾ ಲೆಕ್ಕ ಪೂರ್ಣವಾಗಿದೆ."
            : lang === "ta"
              ? "எந்த பாக்கியும் இல்லை — அனைத்தும் முடிந்தது."
              : "Koi pending udhaar nahi hai — sab clear hai.";
    case "top_debtors":
      return lang === "en"
        ? `Highest dues: ${v.summary}`
        : lang === "mr"
          ? `सर्वाधिक बाकी: ${v.summary}`
          : lang === "kn"
            ? `ಅತಿ ಹೆಚ್ಚು ಬಾಕಿ: ${v.summary}`
            : lang === "ta"
              ? `அதிக பாக்கி: ${v.summary}`
              : `Sabse zyada baaki: ${v.summary}`;
    case "reminder_not_found":
      return lang === "en"
        ? `No pending dues found for ${v.hint}.`
        : lang === "mr"
          ? `${v.hint} यांच्याकडे कोणतीही बाकी नाही.`
          : lang === "kn"
            ? `${v.hint} ಅವರಲ್ಲಿ ಬಾಕಿ ಕಂಡುಬಂದಿಲ್ಲ.`
            : lang === "ta"
              ? `${v.hint} மீது பாக்கி எதுவும் இல்லை.`
              : `${v.hint} par koi pending udhaar nahi mila.`;
    case "reminder_ready":
      return lang === "en"
        ? `Reminder ready for ${v.name} (₹${amt}).`
        : lang === "mr"
          ? `${v.name} यांच्यासाठी रिमाइंडर तयार (₹${amt}).`
          : lang === "kn"
            ? `${v.name} ಅವರಿಗೆ ಜ್ಞಾಪನೆ ಸಿದ್ಧ (₹${amt}).`
            : lang === "ta"
              ? `${v.name} க்கு நினைவூட்டல் தயார் (₹${amt}).`
              : `Reminder ready for ${v.name} (₹${amt}).`;
    case "payment_multi":
      return lang === "mr"
        ? `"${v.hint}" साठी एकापेक्षा जास्त ग्राहक आहेत. ₹${amt} (${v.mode}) नोंदवण्यासाठी निवडा:`
        : lang === "kn"
          ? `"${v.hint}" ಹೆಸರಿಗೆ ಹಲವು ಗ್ರಾಹಕರಿದ್ದಾರೆ. ₹${amt} (${v.mode}) ದಾಖಲಿಸಲು ಆಯ್ಕೆಮಾಡಿ:`
          : lang === "ta"
            ? `"${v.hint}" க்கு பல வாடிக்கையாளர்கள் உள்ளனர். ₹${amt} (${v.mode}) பதிவு செய்ய தேர்ந்தெடுக்கவும்:`
            : `Multiple customers match "${v.hint}". Select below to record ₹${amt} (${v.mode}):`;
    case "payment_recording":
      return lang === "mr"
        ? `${v.name} साठी ₹${amt} (${v.mode}) नोंदवत आहोत...`
        : lang === "kn"
          ? `${v.name} ಗೆ ₹${amt} (${v.mode}) ದಾಖಲಿಸಲಾಗುತ್ತಿದೆ...`
          : lang === "ta"
            ? `${v.name} க்கு ₹${amt} (${v.mode}) பதிவு செய்கிறது...`
            : `Recording ₹${amt} (${v.mode}) for ${v.name}...`;
    case "balance_multi":
      return lang === "mr"
        ? `"${v.hint}" साठी अनेक ग्राहक जुळले. खालील निवडा:`
        : lang === "kn"
          ? `"${v.hint}" ಗೆ ಹಲವು ಗ್ರಾಹಕರು ಹೊಂದಾಣಿಕೆಯಾದರು. ಕೆಳಗೆ ಆಯ್ಕೆಮಾಡಿ:`
          : lang === "ta"
            ? `"${v.hint}" க்கு பல வாடிக்கையாளர்கள் பொருந்தினர். கீழே தேர்ந்தெடுக்கவும்:`
            : `Multiple customers match "${v.hint}". Select below:`;
    case "balance_single":
      return lang === "en"
        ? `${v.name}: ₹${amt} due (${cnt} ${cnt === 1 ? "bill" : "bills"})`
        : lang === "mr"
          ? `${v.name}: ₹${amt} बाकी (${cnt} बिले)`
          : lang === "kn"
            ? `${v.name}: ₹${amt} ಬಾಕಿ (${cnt} ಬಿಲ್)`
            : lang === "ta"
              ? `${v.name}: ₹${amt} பாக்கி (${cnt} பில்)`
              : `${v.name}: ₹${amt} baaki (${cnt} ${cnt === 1 ? "bill" : "bills"})`;
    case "not_found":
    default:
      return lang === "mr"
        ? `"${v.hint}" नावाचा ग्राहक खात्यात सापडला नाही.`
        : lang === "kn"
          ? `"${v.hint}" ಹೆಸರಿನ ಗ್ರಾಹಕರು ಖಾತಾದಲ್ಲಿ ಕಂಡುಬಂದಿಲ್ಲ.`
          : lang === "ta"
            ? `"${v.hint}" என்ற வாடிக்கையாளர் கணக்கில் இல்லை.`
            : `No saved customer found matching "${v.hint}".`;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      query?: string;
      customers?: CustomerSummaryInput[];
      bills?: LedgerBillRow[];
      responseLang?: TargetLanguage | string;
    };

    const query = String(body.query || "").trim();
    const responseLang: TargetLanguage = body.responseLang
      ? normalizeTargetLanguage(body.responseLang)
      : "hi";
    if (!query) {
      return NextResponse.json(
        { error: "Query text is required." },
        { status: 400 }
      );
    }

    // Read SQLite first, merging client-supplied rows for Vercel cold-container continuity
    const dbLedger = listBillsFromLedger();
    const billsMap = new Map<string, LedgerBillRow>();
    for (const b of dbLedger.bills) billsMap.set(b.id, b);
    for (const b of body.bills || []) {
      if (b?.id && !billsMap.has(b.id)) billsMap.set(b.id, b);
    }
    const allBills = Array.from(billsMap.values());

    const customersMap = new Map<string, CustomerSummaryInput>();
    for (const c of dbLedger.customers) customersMap.set(c.customerId, c);
    for (const c of body.customers || []) {
      if (c?.customerId && !customersMap.has(c.customerId)) {
        customersMap.set(c.customerId, c);
      }
    }
    const allCustomers = Array.from(customersMap.values());

    const customerRecords: CustomerRecord[] = allCustomers.map((c) => ({
      id: c.customerId,
      name: c.customerName,
      phone: c.phone || null,
      preferredLang: (c.preferredLang || "en") as CustomerRecord["preferredLang"],
      preferredLangExplicit: Boolean(c.preferredLangExplicit),
      createdAt: "",
    }));

    // Deterministic intent detection (upgraded with Indic transliteration)
    const detIntent = detectLedgerIntent(query);

    let mode: "gemini-cloud" | "local-zero-key" = "local-zero-key";
    let aiClassification: GeminiKhataClassification | null = null;
    const geminiKey = getConfiguredApiKey("GEMINI_API_KEY");
    if (geminiKey) {
      aiClassification = await classifyKhataQueryWithGemini(
        query,
        allCustomers,
        geminiKey
      );
      if (aiClassification?.intent) {
        mode = "gemini-cloud";
      }
    }

    const resolvedIntent: KhataAiIntent =
      aiClassification?.intent ||
      (detIntent.type === "bill_parse" ? "customer_balance" : detIntent.type);

    const openBills = allBills.filter(
      (b) =>
        b.status !== "PAID" &&
        b.status !== "SUPERSEDED" &&
        b.status !== "VOIDED" &&
        b.status !== "INTEGRITY_FAILED" &&
        b.balanceDuePaise > 0
    );

    if (resolvedIntent === "daily_sale") {
      const todayIso = new Date().toISOString().slice(0, 10);
      const todayTotalPaise = allBills
        .filter(
          (b) =>
            b.createdAt.startsWith(todayIso) &&
            b.status !== "SUPERSEDED" &&
            b.status !== "VOIDED" &&
            b.status !== "INTEGRITY_FAILED"
        )
        .reduce((sum, b) => sum + b.grandTotalPaise, 0);
      return NextResponse.json(
        {
          ok: true,
          mode,
          intent: "daily_sale",
          answer: formatKhataAnswer("daily_sale", responseLang, {
            amount: fromPaise(todayTotalPaise).toLocaleString("en-IN"),
          }),
          matchedCustomerIds: [],
          needsDisambiguation: false,
          disambiguationOptions: [],
        },
        { status: 200 }
      );
    }

    if (resolvedIntent === "pending_summary") {
      const totalReceivablePaise = openBills.reduce(
        (sum, b) => sum + b.balanceDuePaise,
        0
      );
      return NextResponse.json(
        {
          ok: true,
          mode,
          intent: "pending_summary",
          answer: formatKhataAnswer("pending_summary", responseLang, {
            amount: fromPaise(totalReceivablePaise).toLocaleString("en-IN"),
            count: openBills.length,
          }),
          matchedCustomerIds: openBills.map((b) => b.customerId),
          needsDisambiguation: false,
          disambiguationOptions: [],
        },
        { status: 200 }
      );
    }

    if (resolvedIntent === "top_debtors") {
      const debtors = [...allCustomers]
        .filter((c) => c.runningBalancePaise > 0)
        .sort((a, b) => b.runningBalancePaise - a.runningBalancePaise)
        .slice(0, 3);
      if (debtors.length === 0) {
        return NextResponse.json(
          {
            ok: true,
            mode,
            intent: "top_debtors",
            answer: formatKhataAnswer("no_pending", responseLang),
            matchedCustomerIds: [],
            needsDisambiguation: false,
            disambiguationOptions: [],
          },
          { status: 200 }
        );
      }
      const summaryParts = debtors.map(
        (d) =>
          `${d.customerName} (₹${fromPaise(d.runningBalancePaise).toLocaleString("en-IN")})`
      );
      return NextResponse.json(
        {
          ok: true,
          mode,
          intent: "top_debtors",
          answer: formatKhataAnswer("top_debtors", responseLang, {
            summary: summaryParts.join(", "),
          }),
          matchedCustomerIds: debtors.map((d) => d.customerId),
          needsDisambiguation: false,
          disambiguationOptions: [],
        },
        { status: 200 }
      );
    }

    // Resolve candidate customers (prefer valid AI matched IDs, then deterministic Indic/phonetic matching)
    const validIds = new Set(allCustomers.map((c) => c.customerId));
    const aiMatchedRecords = (aiClassification?.matchedCustomerIds || [])
      .filter((id) => validIds.has(id))
      .map((id) => customerRecords.find((c) => c.id === id)!)
      .filter(Boolean);

    const searchHint =
      aiClassification?.customerQuery?.trim() ||
      ("customerQuery" in detIntent && detIntent.customerQuery
        ? detIntent.customerQuery
        : query);

    const detMatch = disambiguateCustomerMatches(searchHint, customerRecords);
    const resolvedMatches =
      aiMatchedRecords.length > 0
        ? aiMatchedRecords
        : detMatch.matches.length > 0
          ? detMatch.matches
          : detMatch.exact
            ? [detMatch.exact]
            : [];

    if (resolvedIntent === "send_reminder") {
      const targetCustomer =
        resolvedMatches.length === 1 ? resolvedMatches[0] : null;
      const targetBill = targetCustomer
        ? openBills.find((b) => b.customerId === targetCustomer.id)
        : [...openBills].sort(
            (a, b) => b.balanceDuePaise - a.balanceDuePaise
          )[0];

      if (!targetBill) {
        const msg =
          resolvedMatches.length === 0 && searchHint !== query
            ? formatKhataAnswer("reminder_not_found", responseLang, {
                hint: searchHint,
              })
            : formatKhataAnswer("no_pending", responseLang);
        return NextResponse.json(
          {
            ok: true,
            mode,
            intent: "send_reminder",
            answer: msg,
            matchedCustomerIds: [],
            needsDisambiguation: false,
            disambiguationOptions: [],
          },
          { status: 200 }
        );
      }

      const dueStr = fromPaise(targetBill.balanceDuePaise).toLocaleString(
        "en-IN"
      );
      return NextResponse.json(
        {
          ok: true,
          mode,
          intent: "send_reminder",
          answer: formatKhataAnswer("reminder_ready", responseLang, {
            name: targetBill.customerName,
            amount: dueStr,
          }),
          matchedCustomerIds: [targetBill.customerId],
          reminderBillId: targetBill.id,
          needsDisambiguation: false,
          disambiguationOptions: [],
        },
        { status: 200 }
      );
    }

    if (resolvedIntent === "record_payment") {
      const amountRupees =
        typeof aiClassification?.amountRupees === "number" &&
        aiClassification.amountRupees > 0
          ? aiClassification.amountRupees
          : detIntent.type === "record_payment"
            ? detIntent.amountRupees
            : 0;
      const paymentMode =
        aiClassification?.paymentMode ||
        (detIntent.type === "record_payment" ? detIntent.mode : "Cash");

      if (resolvedMatches.length > 1) {
        return NextResponse.json(
          {
            ok: true,
            mode,
            intent: "record_payment",
            answer: formatKhataAnswer("payment_multi", responseLang, {
              hint: searchHint,
              amount: amountRupees.toLocaleString("en-IN"),
              mode: paymentMode,
            }),
            matchedCustomerIds: resolvedMatches.map((m) => m.id),
            needsDisambiguation: true,
            disambiguationOptions: resolvedMatches,
            paymentIntent:
              amountRupees > 0
                ? {
                    amountRupees,
                    amountPaise: toPaise(amountRupees),
                    mode: paymentMode,
                  }
                : null,
          },
          { status: 200 }
        );
      }

      if (resolvedMatches.length === 1 && amountRupees > 0) {
        return NextResponse.json(
          {
            ok: true,
            mode,
            intent: "record_payment",
            answer: formatKhataAnswer("payment_recording", responseLang, {
              name: resolvedMatches[0].name,
              amount: amountRupees.toLocaleString("en-IN"),
              mode: paymentMode,
            }),
            matchedCustomerIds: [resolvedMatches[0].id],
            needsDisambiguation: false,
            disambiguationOptions: [],
            paymentIntent: {
              amountRupees,
              amountPaise: toPaise(amountRupees),
              mode: paymentMode,
            },
          },
          { status: 200 }
        );
      }
    }

    // Default: customer_balance / search
    if (resolvedMatches.length > 1) {
      return NextResponse.json(
        {
          ok: true,
          mode,
          intent: "customer_balance",
          answer: formatKhataAnswer("balance_multi", responseLang, {
            hint: searchHint,
          }),
          matchedCustomerIds: resolvedMatches.map((m) => m.id),
          needsDisambiguation: true,
          disambiguationOptions: resolvedMatches,
        },
        { status: 200 }
      );
    }

    if (resolvedMatches.length === 1) {
      const hit = customersMap.get(resolvedMatches[0].id);
      if (hit) {
        return NextResponse.json(
          {
            ok: true,
            mode,
            intent: "customer_balance",
            answer: formatKhataAnswer("balance_single", responseLang, {
              name: hit.customerName,
              amount: fromPaise(hit.runningBalancePaise).toLocaleString("en-IN"),
              count: hit.billCount,
            }),
            matchedCustomerIds: [hit.customerId],
            needsDisambiguation: false,
            disambiguationOptions: [],
          },
          { status: 200 }
        );
      }
    }

    return NextResponse.json(
      {
        ok: true,
        mode,
        intent: "customer_balance",
        answer: formatKhataAnswer("not_found", responseLang, {
          hint: searchHint,
        }),
        matchedCustomerIds: [],
        needsDisambiguation: false,
        disambiguationOptions: [],
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Invalid ledger query payload." },
      { status: 400 }
    );
  }
}
