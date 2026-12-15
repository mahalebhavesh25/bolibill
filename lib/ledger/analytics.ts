import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../db";
import { formatINRFromPaise, fromPaise } from "../integrity";
import type { PilotEventRecord } from "../types";
import { makeEntityId, rowToBill } from "./tx";

export interface MorningBriefingCustomer {
  customerId: string;
  customerName: string;
  pendingBalancePaise: number;
  pendingBalanceRupees: number;
  billCount: number;
  oldestCreatedAt: string;
}

export interface MorningBriefingResult {
  totalPendingPaise: number;
  totalPendingRupees: number;
  pendingBillCount: number;
  topOverdueCustomers: MorningBriefingCustomer[];
  script: string;
  language: string;
}

export function buildMorningBriefing(
  lang = "hi-en",
  db: DatabaseSync = getDb()
): MorningBriefingResult {
  const rows = db
    .prepare(
      `SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.preferred_lang AS customer_lang
       FROM bills b
       LEFT JOIN customers c ON c.id = b.customer_id
       WHERE b.balance_due_paise > 0 AND b.status IN ('PENDING', 'SCOPE_APPROVED', 'PARTIAL', 'DISPUTED')
       ORDER BY b.created_at ASC`
    )
    .all();

  const bills = rows.map(rowToBill);
  let totalPendingPaise = 0;

  const byCustomer = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      pendingBalancePaise: number;
      billCount: number;
      oldestCreatedAt: string;
    }
  >();

  for (const b of bills) {
    totalPendingPaise += b.balanceDuePaise;
    const entry = byCustomer.get(b.customerId) || {
      customerId: b.customerId,
      customerName: b.customerName,
      pendingBalancePaise: 0,
      billCount: 0,
      oldestCreatedAt: b.createdAt,
    };
    entry.pendingBalancePaise += b.balanceDuePaise;
    entry.billCount += 1;
    if (b.createdAt < entry.oldestCreatedAt) {
      entry.oldestCreatedAt = b.createdAt;
    }
    byCustomer.set(b.customerId, entry);
  }

  const topOverdueCustomers = Array.from(byCustomer.values())
    .sort((a, b) => b.pendingBalancePaise - a.pendingBalancePaise)
    .slice(0, 2)
    .map((c) => ({
      ...c,
      pendingBalanceRupees: fromPaise(c.pendingBalancePaise),
    }));

  const totalText = formatINRFromPaise(totalPendingPaise).replace("Rs. ", "");
  const c1 = topOverdueCustomers[0];
  const c2 = topOverdueCustomers[1];

  let script = "";
  const cleanLang = String(lang || "hi").trim().toLowerCase();
  const isMr = cleanLang.startsWith("mr");
  const isKn = cleanLang.startsWith("kn");
  const isTa = cleanLang.startsWith("ta");
  const isEn = cleanLang.startsWith("en");

  if (bills.length === 0) {
    script = isMr
      ? "Namaskar! Aaj kontahi udhaar baaki nahi aahe. Sarv hisaab clear aahe."
      : isKn
        ? "ನಮಸ್ಕಾರ! ಇಂದು ಯಾವುದೇ ಬಾಕಿ ಹಣ ಇಲ್ಲ. ಎಲ್ಲಾ ಲೆಕ್ಕಾಚಾರ ಪೂರ್ಣವಾಗಿದೆ."
        : isTa
          ? "வணக்கம்! இன்று எந்த பாக்கியும் இல்லை. அனைத்து கணக்குகளும் முடிந்துவிட்டன."
          : isEn
            ? "Good morning! You have zero pending udhaar today. All accounts are settled."
            : "Namaste! Aaj koi udhaar baaki nahi hai. Saara hisaab clear hai.";
  } else if (isMr) {
    const topPart = c1
      ? ` Sarvat jaasta baaki ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` aani ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} kade aahe.`
      : "";
    script = `Namaskar! Aajcha hisaab: ${bills.length} billanmadhe ekun Rs. ${totalText} udhaar baaki aahe.${topPart} Reminder pathavnyasathi 'Remind' var tap kara.`;
  } else if (isKn) {
    const topPart = c1
      ? ` ಅತಿ ಹೆಚ್ಚು ಬಾಕಿ ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` ಮತ್ತು ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} ಅವರಲ್ಲಿದೆ.`
      : "";
    script = `ನಮಸ್ಕಾರ! ಇಂದಿನ ಲೆಕ್ಕ: ${bills.length} ಬಿಲ್‌ಗಳಲ್ಲಿ ಒಟ್ಟು Rs. ${totalText} ಬಾಕಿ ಇದೆ.${topPart} ಜ್ಞಾಪನೆ ಕಳುಹಿಸಲು 'Remind' ಒತ್ತಿ.`;
  } else if (isTa) {
    const topPart = c1
      ? ` அதிக பாக்கி ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` மற்றும் ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} இடமிருந்து வரவேண்டும்.`
      : "";
    script = `வணக்கம்! இன்றைய கணக்கு: ${bills.length} பில்களில் மொத்தம் Rs. ${totalText} பாக்கி உள்ளது.${topPart} நினைவூட்டல் அனுப்ப 'Remind' அழுத்தவும்.`;
  } else if (isEn) {
    const topPart = c1
      ? ` Highest pending: ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` and ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""}.`
      : "";
    script = `Morning briefing: Rs. ${totalText} pending across ${bills.length} bills.${topPart}`;
  } else {
    const topPart = c1
      ? ` Sabse zyada baaki ${c1.customerName} (${formatINRFromPaise(c1.pendingBalancePaise)})${c2 ? ` aur ${c2.customerName} (${formatINRFromPaise(c2.pendingBalancePaise)})` : ""} par hai.`
      : "";
    script = `Namaste! Aaj ka hisaab: ${bills.length} bills mein kul Rs. ${totalText} udhaar baaki hai.${topPart} Reminder bhejne ke liye bolo 'Remind bhejo'.`;
  }

  return {
    totalPendingPaise,
    totalPendingRupees: fromPaise(totalPendingPaise),
    pendingBillCount: bills.length,
    topOverdueCustomers,
    script,
    language: lang,
  };
}

export function logPilotEvent(
  input: {
    eventType: string;
    timeToBillMs?: number | null;
    language?: string | null;
    speakFixCount?: number;
    billId?: string | null;
    customerId?: string | null;
    simulated?: boolean;
  },
  db: DatabaseSync = getDb()
): PilotEventRecord {
  const id = makeEntityId("evt");
  const createdAt = new Date().toISOString();
  const timeToBillMs =
    typeof input.timeToBillMs === "number" && Number.isFinite(input.timeToBillMs)
      ? Math.round(input.timeToBillMs)
      : null;
  const speakFixCount = Math.max(0, Math.round(input.speakFixCount || 0));

  db.prepare(
    `INSERT INTO pilot_events (id, event_type, time_to_bill_ms, language, speak_fix_count, bill_id, customer_id, simulated, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.eventType,
    timeToBillMs,
    input.language || null,
    speakFixCount,
    input.billId || null,
    input.customerId || null,
    input.simulated ? 1 : 0,
    createdAt
  );

  return {
    id,
    eventType: input.eventType,
    timeToBillMs,
    language: input.language || null,
    speakFixCount,
    billId: input.billId || null,
    customerId: input.customerId || null,
    simulated: Boolean(input.simulated),
    createdAt,
  };
}

export function getPilotMetrics(db: DatabaseSync = getDb()): {
  totalBills: number;
  totalEvents: number;
  medianTimeToBillMs: number;
  speakFixRatePct: number;
  languageBreakdown: Record<string, number>;
  events: PilotEventRecord[];
} {
  const billRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM bills")
    .get<{ cnt?: number }>();
  const eventRows = db
    .prepare("SELECT * FROM pilot_events ORDER BY created_at DESC LIMIT 200")
    .all();

  const events: PilotEventRecord[] = eventRows.map((r) => ({
    id: String(r.id),
    eventType: String(r.event_type),
    timeToBillMs:
      r.time_to_bill_ms === null || r.time_to_bill_ms === undefined
        ? null
        : Number(r.time_to_bill_ms),
    language: r.language ? String(r.language) : null,
    speakFixCount: Number(r.speak_fix_count || 0),
    billId: r.bill_id ? String(r.bill_id) : null,
    customerId: r.customer_id ? String(r.customer_id) : null,
    simulated: Number(r.simulated || 0) === 1,
    createdAt: String(r.created_at),
  }));

  const timings = events
    .map((e) => e.timeToBillMs)
    .filter((v): v is number => typeof v === "number" && v > 0)
    .sort((a, b) => a - b);

  let medianTimeToBillMs = 0;
  if (timings.length > 0) {
    const mid = Math.floor(timings.length / 2);
    medianTimeToBillMs =
      timings.length % 2 === 0
        ? Math.round((timings[mid - 1] + timings[mid]) / 2)
        : timings[mid];
  }

  const eventsWithFix = events.filter(
    (e) => e.speakFixCount > 0 || e.eventType === "speak_fix"
  ).length;
  const speakFixRatePct =
    events.length > 0 ? Math.round((eventsWithFix * 100) / events.length) : 0;

  const languageBreakdown: Record<string, number> = {};
  for (const e of events) {
    const lang = e.language || "unknown";
    languageBreakdown[lang] = (languageBreakdown[lang] || 0) + 1;
  }

  return {
    totalBills: Number(billRow?.cnt || 0),
    totalEvents: events.length,
    medianTimeToBillMs,
    speakFixRatePct,
    languageBreakdown,
    events,
  };
}
