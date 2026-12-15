import { calculateBillTotals, HIGH_VALUE_THRESHOLD } from "../paise";
import type { Bill, BillItem, DocType, ParseResult } from "../types";
import { titleCaseCustomer } from "./indic";
import { detectBillLanguage } from "./language";
import { normalizeIndianNumbers, normalizeUnit, UNIT_PATTERN } from "./numbers";
import { buildReadbackText } from "./readback";

function makeId(prefix = "item"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Deterministic arithmetic recomputation for a Bill.
 * All line subtotals, 18% GST, grand total, advance amount, integer paise fields,
 * and review flags are computed strictly in TypeScript code.
 */
export function recalculateBill(bill: Bill): Bill {
  const totals = calculateBillTotals(bill.items, {
    gstEnabled: bill.gstEnabled,
    advancePercent: bill.advancePct,
    paidPaise: bill.paidPaise,
  });

  const advancePct = Math.max(0, Math.min(100, Math.round(bill.advancePct || 0)));
  const highValueWarning = totals.grandTotal > HIGH_VALUE_THRESHOLD;

  return {
    ...bill,
    items: totals.items,
    subtotal: totals.subtotal,
    gstAmount: totals.gstAmount,
    grandTotal: totals.grandTotal,
    advancePct,
    advanceAmount: totals.advanceAmount,
    subtotalPaise: totals.subtotalPaise,
    gstPaise: totals.gstPaise,
    grandTotalPaise: totals.grandTotalPaise,
    advancePaise: totals.advancePaise,
    paidPaise: totals.paidPaise,
    balanceDuePaise: totals.balanceDuePaise,
    highValueWarning,
    updatedAt: new Date().toISOString(),
  };
}

function detectDocType(transcript: string, fallback: DocType = "Estimate"): DocType {
  if (/\b(estimate|quotation|quote|anumaan|andaza)\b/i.test(transcript)) {
    return "Estimate";
  }
  if (/\b(invoice|pakka\s+bill|bill\s+banao|ka\s+bill|order\s+bill|bill)\b/i.test(transcript)) {
    return "Invoice";
  }
  return fallback;
}

function detectGstFlag(transcript: string, current?: boolean): boolean {
  if (
    /\b(gst\s*(hata\s*do|hatao|mat\s*lagao|nikal\s*do|remove|off)|no\s+gst|without\s+gst|bina\s+gst)\b/i.test(
      transcript
    )
  ) {
    return false;
  }
  if (/\b(gst\s*(lagao|laga\s*do|add|jodo|on|include)|with\s+gst|18%?\s*gst|plus\s+gst)\b/i.test(transcript)) {
    return true;
  }
  return current ?? false;
}

function detectAdvancePct(transcript: string, current?: number): number {
  const pctMatch = transcript.match(/(\d+(?:\.\d+)?)\s*%\s*(?:advance|peshgi|token)/i);
  if (pctMatch) {
    return Math.min(100, Math.max(0, Number(pctMatch[1])));
  }
  const revPctMatch = transcript.match(/(?:advance|peshgi)\s*(\d+(?:\.\d+)?)\s*%/i);
  if (revPctMatch) {
    return Math.min(100, Math.max(0, Number(revPctMatch[1])));
  }
  if (/\b(aadha|adha|half)\s+advance\b/i.test(transcript)) {
    return 50;
  }
  if (/\b(no\s+advance|advance\s+hata\s*do)\b/i.test(transcript)) {
    return 0;
  }
  return current ?? 0;
}

const REGIONAL_CUSTOMER_ALIASES: Record<string, string> = {
  "சுரேஷ்": "Suresh",
  "ரமேஷ்": "Ramesh",
  "குலಕರ್ಣಿ": "Kulkarni",
  "ரமேஷ் ஜி": "Ramesh ji",
  "ರಮೇಶ್": "Ramesh",
  "ಕುಲಕರ್ಣಿ": "Kulkarni",
  "ಸುரேಶ್": "Suresh",
  "सुनील": "Sunil",
  "अनिल": "Anil",
  "देशमुख": "Deshmukh",
  "पाटील": "Patil",
};

function extractCustomerAndBody(normalized: string): {
  customerName: string;
  body: string;
} {
  // Look for patterns like:
  // "Ramesh ji ke 2BHK painting ka estimate banao: <items>"
  // "KeytermTest Shop: Neon Primer 2 bucket 1500 each"
  // "Ramesh ji 4 bucket Royale 3200"
  // "சுரேஷ் Anchor switches 2 peti 1920 each"
  let working = normalized
    .trim()
    .replace(/\s+(?:banav|banava|banao|banado|kara|kardo|kar\s+do|dya)\s*$/i, "")
    .trim();
  let customerName = "";

  // Check if there is a colon separating header from items
  const colonIdx = working.indexOf(":");
  if (colonIdx !== -1 && colonIdx < 90) {
    const header = working.slice(0, colonIdx).trim();
    const rest = working.slice(colonIdx + 1).trim();
    const engColonCust = header.match(
      /^(?:please\s+)?(?:make|create|prepare|draft|generate)?\s*(?:a\s+|an\s+)?(?:bill|estimate|invoice|quotation|quote)\s+(?:for|of|to)\s+([A-Za-z][A-Za-z0-9\s.]{1,40})$/i
    );
    const custMatch = header.match(
      /^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:ke|ka|ki|for|sathi|kade|yanchya|yanche|yaanche|cha|chi|che)\b/i
    );
    if (engColonCust) {
      customerName = titleCaseCustomer(engColonCust[1]);
    } else if (custMatch) {
      customerName = titleCaseCustomer(custMatch[1]);
    } else if (!/\d/.test(header) && header.split(/\s+/).length <= 5) {
      const strippedHeader = header
        .replace(/\s+(?:ka|ke|ki)?\s*(?:bill|estimate|invoice|quotation|order)\s*$/i, "")
        .trim();
      if (strippedHeader.length >= 2) {
        customerName =
          REGIONAL_CUSTOMER_ALIASES[strippedHeader] ||
          titleCaseCustomer(strippedHeader);
      }
    }
    working = rest;
  } else {
    // No colon: check leading "... banao/banav" or "... sathi/bill mein"
    const introMatch = working.match(
      /^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:ke|ka|ki|sathi|kade|yanchya|yanche|yaanche|cha|chi|che)\s+(?:[^,.;:]*?\b(?:estimate|bill|invoice|quotation)\b\s*(?:banao|banado|banav|banava|bna|mein|me|kara)?)\s*(.*)$/i
    );
    if (introMatch) {
      customerName = titleCaseCustomer(introMatch[1]);
      working = introMatch[2].trim();
    } else {
      const engCommaCust = working.match(
        /^(?:please\s+)?(?:make|create|prepare|draft|generate)?\s*(?:a\s+|an\s+)?(?:bill|estimate|invoice|quotation|quote)\s+(?:for|of|to)\s+([A-Za-z][A-Za-z0-9\s.]{1,35}?)\s*,\s*(.+)$/i
      );
      const engDigitCust =
        !engCommaCust &&
        working.match(
          /^(?:please\s+)?(?:make|create|prepare|draft|generate)?\s*(?:a\s+|an\s+)?(?:bill|estimate|invoice|quotation|quote)\s+(?:for|of|to)\s+([A-Za-z][A-Za-z0-9\s.]{1,35}?)\s+(?=\d)(.+)$/i
        );
      const engItemCust =
        !engCommaCust &&
        !engDigitCust &&
        working.match(
          /^(?:please\s+)?(?:make|create|prepare|draft|generate)?\s*(?:a\s+|an\s+)?(?:bill|estimate|invoice|quotation|quote)\s+(?:for|of|to)\s+([A-Za-z]{2,30}(?:\s+(?:ji|sir|bhau|saheb|bhai|madam))?)\s+(?=[A-Za-z].*\d)(.+)$/i
        );
      const marathiDirectCust = working.match(
        /^([A-Za-z][A-Za-z0-9\s.]{1,35}?)\s+(?:sathi|kade|yanchya|yanche|yaanche)\s+(.+)$/i
      );
      const engDirectMatch = engCommaCust || engDigitCust || engItemCust;
      if (engDirectMatch) {
        customerName = titleCaseCustomer(engDirectMatch[1]);
        working = engDirectMatch[2].trim();
      } else if (marathiDirectCust) {
        customerName = titleCaseCustomer(marathiDirectCust[1]);
        working = marathiDirectCust[2].trim();
      } else {
        const simpleCust = working.match(
          /^([A-Za-z][A-Za-z0-9\s.]{1,35}?)\s+(?:ke|ka|ki)\s+(?:bill|estimate)\s*(.*)$/i
        );
        if (simpleCust) {
          customerName = titleCaseCustomer(simpleCust[1]);
          working = simpleCust[2].trim();
        } else {
          const directHonorific = working.match(
            /^([A-Za-z][A-Za-z0-9\s.]{1,35}?\s+(?:ji|sir|bhau|saheb|bhai|madam))\s+(?=(?:\d|[A-Za-z].*\d))(.*)$/i
          );
          if (directHonorific) {
            customerName = titleCaseCustomer(directHonorific[1]);
            working = directHonorific[2].trim();
          } else {
            const regionalPrefix = working.match(
              /^([\u0900-\u097F\u0B80-\u0BFF\u0C80-\u0CFF]+(?:\s+(?:ji|सर|भाऊ|ಅವರು|அவர்கள்))?)\s+(?=[A-Za-z].*\d)(.+)$/
            );
            if (regionalPrefix) {
              const rawName = regionalPrefix[1].trim();
              customerName = REGIONAL_CUSTOMER_ALIASES[rawName] || rawName;
              working = regionalPrefix[2].trim();
            }
          }
        }
      }
    }
  }

  working = working
    .replace(/\s+(?:banav|banava|banao|banado|kara|kardo|kar\s+do|dya)\s*$/i, "")
    .trim();

  return {
    customerName: customerName || "Walk-in Customer",
    body: working,
  };
}

function cleanItemName(raw: string): string {
  const trimmed = raw
    .replace(/^[\s,.\-—–:]+|[\s,.\-—–:]+$/g, "")
    .replace(/^(?:and|aur|extra\s+add|add|of)\s+/i, "")
    .replace(/\b(each|per|ka|ke|ki|rate|at|@)\s*$/i, "")
    .trim();

  if (!trimmed) return "Misc Item";

  // Preserve casing for known brand words while capitalizing words cleanly
  return trimmed
    .split(/\s+/)
    .map((w) => {
      const lower = w.toLowerCase();
      if (lower === "aur") return "aur";
      if (lower === "pvc" || lower === "led" || lower === "upvc" || lower === "gi") {
        return lower.toUpperCase();
      }
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}

interface ParsedCorrection {
  targetHint?: string;
  oldNum?: number;
  newNum: number;
  unitHint?: string;
  fieldHint?: "qty" | "rate";
  label: string;
}

/**
 * Extracts spoken self-correction clauses from a segment or full utterance.
 * Handles patterns like:
 * - "4 nahi 5 bucket kar do"
 * - "nahi, 4 nahi 5 bucket kar do"
 * - "labour 14000 nahi 15000 kar do"
 * - "putty 4500 badal kar 5000 kar do"
 * - "Asian Paints Royale qty 5 kar do"
 */
function parseCorrectionClause(clause: string): ParsedCorrection | null {
  const cleaned = clause
    .replace(/\b(sorry|actually|nahi\s*sorry|wait|oops)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:nahi|no|arre|arey)\s+/i, "");

  // Pattern A: "<optional item> <oldNum> nahi <newNum> <optional unit> <optional kar do>"
  const nahiRegex = new RegExp(
    `^(?:([A-Za-z][A-Za-z0-9\\s&.-]{1,40}?)\\s+)?(\\d+(?:\\.\\d+)?)\\s+(?:nahi|na|not|instead\\s+of)\\s+(\\d+(?:\\.\\d+)?)(?:\\s+(${UNIT_PATTERN}))?(?:\\s*(?:kar\\s*do|karo|kardo|rakh\\s*do|rakho|badal\\s*do|each))?`,
    "i"
  );
  const mA = cleaned.match(nahiRegex);
  if (mA) {
    const targetHint = mA[1]?.trim();
    const oldNum = Number(mA[2]);
    const newNum = Number(mA[3]);
    const unitHint = mA[4] ? normalizeUnit(mA[4]) : undefined;
    const fieldHint: "qty" | "rate" | undefined = unitHint
      ? "qty"
      : oldNum >= 100 || newNum >= 100
        ? "rate"
        : undefined;
    return {
      targetHint,
      oldNum,
      newNum,
      unitHint,
      fieldHint,
      label: `${targetHint ? `${targetHint}: ` : ""}${oldNum} -> ${newNum}${unitHint ? ` ${unitHint}` : ""}`,
    };
  }

  // Pattern B: "<item> <newNum> <optional unit> kar do / badal do"
  const setRegex = new RegExp(
    `^([A-Za-z][A-Za-z0-9\\s&.-]{1,40}?)\\s+(?:ko\\s+)?(\\d+(?:\\.\\d+)?)(?:\\s+(${UNIT_PATTERN}))?\\s*(?:kar\\s*do|kardo|karo|badal\\s*do|set\\s*karo|change\\s*karo)$`,
    "i"
  );
  const mB = cleaned.match(setRegex);
  if (mB) {
    const targetHint = mB[1].trim();
    const newNum = Number(mB[2]);
    const unitHint = mB[3] ? normalizeUnit(mB[3]) : undefined;
    return {
      targetHint,
      newNum,
      unitHint,
      fieldHint: unitHint ? "qty" : newNum >= 100 ? "rate" : "qty",
      label: `${targetHint} -> ${newNum}${unitHint ? ` ${unitHint}` : ""}`,
    };
  }

  return null;
}

function scoreItemMatch(item: BillItem, corr: ParsedCorrection): number {
  let score = 0;

  if (corr.targetHint) {
    const hint = corr.targetHint.toLowerCase();
    const itemName = item.name.toLowerCase();
    if (itemName === hint) score += 100;
    else if (itemName.includes(hint) || hint.includes(itemName)) score += 60;
    else {
      const hintWords = hint.split(/\s+/).filter((w) => w.length > 2);
      for (const w of hintWords) {
        if (itemName.includes(w)) score += 25;
      }
    }
  }

  if (corr.unitHint && item.unit.toLowerCase() === corr.unitHint.toLowerCase()) {
    score += 40;
  }

  if (corr.oldNum !== undefined) {
    if (item.qty === corr.oldNum) score += 35;
    if (item.rate === corr.oldNum) score += 35;
  }

  return score;
}

function applyCorrectionToItems(
  items: BillItem[],
  corr: ParsedCorrection
): { applied: boolean; detail: string } {
  if (items.length === 0) return { applied: false, detail: "" };

  let bestIdx = -1;
  let bestScore = 0;

  items.forEach((item, idx) => {
    const s = scoreItemMatch(item, corr);
    if (s > bestScore) {
      bestScore = s;
      bestIdx = idx;
    }
  });

  // Fallback to most recently added item if correction has no item name (e.g. "nahi, 4 nahi 5 bucket kar do")
  if (bestIdx === -1 && !corr.targetHint) {
    bestIdx = items.length - 1;
  }

  if (bestIdx === -1) {
    return { applied: false, detail: "" };
  }

  const target = items[bestIdx];
  const updated = { ...target };

  // Decide whether to update qty or rate
  if (corr.fieldHint === "qty" || (corr.unitHint && target.unit === corr.unitHint)) {
    updated.qty = corr.newNum;
    if (corr.unitHint) updated.unit = corr.unitHint;
  } else if (corr.fieldHint === "rate") {
    updated.rate = corr.newNum;
  } else if (corr.oldNum !== undefined && target.qty === corr.oldNum && target.rate !== corr.oldNum) {
    updated.qty = corr.newNum;
  } else if (corr.oldNum !== undefined && target.rate === corr.oldNum) {
    updated.rate = corr.newNum;
  } else if (corr.newNum >= 100 && target.rate >= 100) {
    updated.rate = corr.newNum;
  } else {
    updated.qty = corr.newNum;
  }

  items[bestIdx] = updated;
  return {
    applied: true,
    detail: `Updated ${updated.name} (${corr.label})`,
  };
}

/**
 * Parses a single non-correction item clause into a BillItem.
 * Supports:
 * 1. "<name> <qty> <unit> <rate> [each]" -> e.g. "Asian Paints Royale 4 bucket 3200 each"
 * 2. "<qty> <unit> <name> <rate>" -> e.g. "4 bucket Asian Paints Royale 3200"
 * 3. "<name> <rate>" -> lump-sum e.g. "putty aur primer 4500", "labour 14000"
 * 4. "<name> <qty> <unit>" (missing rate -> needsReview)
 * 5. "<name>" (missing rate -> needsReview)
 */
function parseItemClause(clause: string): BillItem | null {
  let text = clause.trim();
  if (!text) return null;

  // Strip trailing/global directives already captured at bill level
  text = text
    .replace(/\b\d+(?:\.\d+)?\s*%\s*(?:advance|peshgi|token)\b/gi, "")
    .replace(/\b(?:aadha|adha|half)\s+advance\b/gi, "")
    .replace(
      /\b(?:\d+(?:\.\d+)?\s*%\s*gst|gst\s*(?:\d+(?:\.\d+)?\s*%|\b(?:lagao|laga\s*do|hata\s*do|hatao|add|off|include|on))|(?:no|without|with|plus|bina)\s+gst)\b/gi,
      ""
    )
    .replace(/\b(?:banav|banava|banao|banado|kara|kardo|dya)\s*$/i, "")
    .replace(/^[\s,.\-—–]+|[\s,.\-—–]+$/g, "")
    .trim();

  if (!text) return null;

  // Pattern 1: "<name> <qty> <unit> <rate> [each|pratyeki]"
  const p1 = new RegExp(
    `^(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s+(${UNIT_PATTERN})\\s+(?:@|at|rate)?\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:each|pratyeki|prati|per\\s+(?:${UNIT_PATTERN})|ka|ke))?$`,
    "i"
  );
  const m1 = text.match(p1);
  if (m1) {
    const name = cleanItemName(m1[1]);
    const qty = Number(m1[2]);
    const unit = normalizeUnit(m1[3]);
    const rate = Number(m1[4]);
    return {
      id: makeId(),
      name,
      qty,
      unit,
      rate,
      subtotal: Math.round(qty * rate),
      needsReview: false,
    };
  }

  // Pattern 2: "<qty> <unit> <name> <rate> [each|pratyeki]"
  const p2 = new RegExp(
    `^(\\d+(?:\\.\\d+)?)\\s+(${UNIT_PATTERN})\\s+(.+?)\\s+(?:@|at|rate)?\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:each|pratyeki|prati|per\\s+(?:${UNIT_PATTERN})|ka|ke|only))?$`,
    "i"
  );
  const m2 = text.match(p2);
  if (m2) {
    const qty = Number(m2[1]);
    const unit = normalizeUnit(m2[2]);
    const name = cleanItemName(m2[3]);
    const rate = Number(m2[4]);
    return {
      id: makeId(),
      name,
      qty,
      unit,
      rate,
      subtotal: Math.round(qty * rate),
      needsReview: false,
    };
  }

  // Pattern 3: "<name> <unit> <rate>" (implicit qty = 1, e.g. "extra primer bucket 1200")
  const p3 = new RegExp(
    `^(.+?)\\s+(${UNIT_PATTERN})\\s+(?:@|at|rate)?\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:each|pratyeki|prati|ka|ke))?$`,
    "i"
  );
  const m3 = text.match(p3);
  if (m3) {
    const name = cleanItemName(m3[1]);
    const unit = normalizeUnit(m3[2]);
    const rate = Number(m3[3]);
    return {
      id: makeId(),
      name,
      qty: 1,
      unit,
      rate,
      subtotal: Math.round(rate),
      needsReview: false,
    };
  }

  // Pattern 4: "<name> <qty> <unit>" (missing rate -> needsReview)
  const p4 = new RegExp(`^(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s+(${UNIT_PATTERN})$`, "i");
  const m4 = text.match(p4);
  if (m4) {
    const name = cleanItemName(m4[1]);
    const qty = Number(m4[2]);
    const unit = normalizeUnit(m4[3]);
    return {
      id: makeId(),
      name,
      qty,
      unit,
      rate: 0,
      subtotal: 0,
      needsReview: true,
      warning: "Rate missing — tap to enter ₹",
    };
  }

  // Pattern 4b: "<qty> <unit> <name>" (missing rate -> needsReview)
  const p4b = new RegExp(`^(\\d+(?:\\.\\d+)?)\\s+(${UNIT_PATTERN})\\s+(.+)$`, "i");
  const m4b = text.match(p4b);
  if (m4b) {
    const qty = Number(m4b[1]);
    const unit = normalizeUnit(m4b[2]);
    const name = cleanItemName(m4b[3]);
    return {
      id: makeId(),
      name,
      qty,
      unit,
      rate: 0,
      subtotal: 0,
      needsReview: true,
      warning: "Rate missing — tap to enter ₹",
    };
  }

  // Pattern 5: Lump-sum "<name> <rate>" e.g. "putty aur primer 4500", "labour 14000"
  const p5 = /^(.+?)\s+(\d+(?:\.\d+)?)(?:\s*(?:each|total|only|lump\s*sum))?$/i;
  const m5 = text.match(p5);
  if (m5) {
    const name = cleanItemName(m5[1]);
    const rate = Number(m5[2]);
    return {
      id: makeId(),
      name,
      qty: 1,
      unit: "job",
      rate,
      subtotal: Math.round(rate),
      needsReview: false,
    };
  }

  // Pattern 6: Text-only item with missing rate (ignore pure filler/correction words)
  if (
    text.length >= 3 &&
    !/^(aur|and|banao|estimate|bill|gst|advance|nahi|sorry|actually|haan|ok|okay|please|kar\s+do|hata\s+do)$/i.test(
      text
    )
  ) {
    return {
      id: makeId(),
      name: cleanItemName(text),
      qty: 1,
      unit: "unit",
      rate: 0,
      subtotal: 0,
      needsReview: true,
      warning: "Rate missing — tap to enter ₹",
    };
  }

  return null;
}

/**
 * Splits body into item/correction clauses while keeping "putty aur primer"
 * together (only splitting on "aur" when followed by a fresh item/price/unit
 * or after a numeric token).
 */
function splitClauses(body: string): string[] {
  // Collapse "nahi, 4 nahi 5..." -> "nahi 4 nahi 5..." before splitting on commas,
  // and split unpunctuated speech transitions after complete "<qty> <unit> <rate> [each]" or "<item> <price>" clauses.
  const unitRateBoundary = new RegExp(
    `(\\b\\d+(?:\\.\\d+)?\\s+(?:${UNIT_PATTERN})\\s+(?:(?:@|at|rate)\\s*)?\\d+(?:\\.\\d+)?(?:\\s*(?:each|pratyeki|prati|per\\s+(?:${UNIT_PATTERN})|ka|ke))?)\\s+(?=(?!nahi\\b|na\\b|not\\b|instead\\b|each\\b|pratyeki\\b|prati\\b|per\\b|total\\b|only\\b|percent\\b|advance\\b|kar\\b|karo\\b|kardo\\b|badal\\b|add\\b|jodo\\b|daal\\b)[A-Za-z\\d])`,
    "gi"
  );
  const lumpSumBoundary = new RegExp(
    `(\\b[A-Za-z][A-Za-z0-9\\s]{1,30}?\\s+\\d{3,}(?:\\.\\d+)?)\\s+(?=(?!nahi\\b|na\\b|not\\b|instead\\b|each\\b|pratyeki\\b|prati\\b|per\\b|total\\b|only\\b|percent\\b|advance\\b|kar\\b|badal\\b|gst\\b|${UNIT_PATTERN}\\b)[A-Za-z]{2,}(?:\\s+[A-Za-z0-9]+)*\\s+\\d)`,
    "gi"
  );

  const prepped = body
    .replace(/\b(nahi|sorry|actually)\s*,\s*/gi, "$1 ")
    .replace(/(?<!\d)\.(?!\d)\s+/g, ", ")
    .replace(/[.!?।॥]+$/g, "");

  // First split on explicit punctuation: comma, semicolon, em-dash, hyphen-dash
  const rawParts = prepped
    .split(/[,;—–।॥]+|\s+-\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Re-attach comma-split fragments of a single item (e.g. "Royal, 5 buckets, 3200 each")
  const pureQtyUnitRegex = new RegExp(`^\\d+(?:\\.\\d+)?\\s+(?:${UNIT_PATTERN})$`, "i");
  const pureRateRegex = new RegExp(
    `^(?:@|at|rate)?\\s*\\d+(?:\\.\\d+)?(?:\\s*(?:each|pratyeki|prati|inch|per\\s+(?:${UNIT_PATTERN})|ka|ke|total|only))?$`,
    "i"
  );
  const hasCompleteUnitRateRegex = new RegExp(
    `\\d+(?:\\.\\d+)?\\s+(?:${UNIT_PATTERN})\\s+(?:(?:@|at|rate)\\s*)?\\d+`,
    "i"
  );
  const directiveOrCorrRegex =
    /^(?:nahi|sorry|actually|gst|no\s+gst|with\s+gst|\d+(?:\.\d+)?%\s*advance|aadha\s+advance)/i;

  const mergedParts: string[] = [];
  for (const part of rawParts) {
    if (mergedParts.length > 0) {
      const prev = mergedParts[mergedParts.length - 1];
      if (!directiveOrCorrRegex.test(prev)) {
        if (pureQtyUnitRegex.test(part) && !/\d/.test(prev)) {
          mergedParts[mergedParts.length - 1] = `${prev} ${part}`;
          continue;
        }
        if (
          pureRateRegex.test(part) &&
          !hasCompleteUnitRateRegex.test(prev) &&
          !/\d\s*$/.test(prev)
        ) {
          mergedParts[mergedParts.length - 1] = `${prev} ${part}`;
          continue;
        }
      }
    }
    mergedParts.push(part);
  }

  // Split any unpunctuated multi-item runs after merged fragments
  const primaryParts = mergedParts.flatMap((part) =>
    part
      .replace(unitRateBoundary, "$1, ")
      .replace(lumpSumBoundary, "$1, ")
      .split(/,\s*/)
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const result: string[] = [];

  for (const part of primaryParts) {
    // Check if part starts with a correction trigger after a dash/comma
    if (/^(?:nahi|sorry|actually)\b/i.test(part)) {
      result.push(part);
      continue;
    }

    // Split on "aur" / "and" ONLY when the left side already ends with a number,
    // "each", or a unit, OR when the right side contains a correction/GST directive.
    // That preserves compound item names like "putty aur primer 4500"!
    const tokens = part.split(/\s+\b(?:aur|and)\b\s+/i);
    if (tokens.length === 1) {
      result.push(part);
      continue;
    }

    let buffer = tokens[0];
    for (let i = 1; i < tokens.length; i++) {
      const next = tokens[i];
      const bufferHasPriceOrQty = /\d\s*(?:each)?$/i.test(buffer.trim());
      const nextIsDirectiveOrPriced =
        /\d/.test(next) || /\b(gst|advance|nahi|kar\s+do)\b/i.test(next);

      if (bufferHasPriceOrQty && nextIsDirectiveOrPriced) {
        result.push(buffer.trim());
        buffer = next;
      } else {
        buffer = `${buffer} aur ${next}`;
      }
    }
    if (buffer.trim()) result.push(buffer.trim());
  }

  return result;
}

function buildWarnings(bill: Bill): string[] {
  const warnings: string[] = [];
  for (const item of bill.items) {
    if (item.needsReview) {
      warnings.push(`${item.name}: ${item.warning || "Needs review"}`);
    }
  }
  if (bill.highValueWarning) {
    warnings.push(
      `High-value bill (> ₹5,00,000): ₹${bill.grandTotal.toLocaleString("en-IN")}. Please double-check all rates before sending.`
    );
  }
  return warnings;
}

/**
 * Core deterministic parser: converts code-switched Hinglish/English voice transcript
 * into a structured Bill, supporting spoken Indian numbers, trade units, self-corrections,
 * and optional revision of an existingBill.
 */
export function parseVoiceBill(transcript: string, existingBill?: Bill): ParseResult {
  const raw = transcript.trim();
  const normalized = normalizeIndianNumbers(raw);
  const language = existingBill?.language || detectBillLanguage(raw);
  const docType = detectDocType(normalized, existingBill?.docType || "Estimate");
  const gstEnabled = detectGstFlag(normalized, existingBill?.gstEnabled);
  const advancePct = detectAdvancePct(normalized, existingBill?.advancePct);

  const { customerName, body } = extractCustomerAndBody(normalized);
  const clauses = splitClauses(body);

  const items: BillItem[] = existingBill ? existingBill.items.map((it) => ({ ...it })) : [];
  const appliedCorrections: string[] = [];

  for (const clause of clauses) {
    // Skip pure bill-level directive clauses
    if (
      /^(?:gst\s*(?:lagao|laga\s*do|hata\s*do|hatao|off)|no\s+gst|with\s+gst|\d+(?:\.\d+)?%\s*advance|aadha\s+advance)$/i.test(
        clause.trim()
      )
    ) {
      continue;
    }

    // Strip leading "nahi," / "sorry," if it's a correction clause
    const maybeCorrection = parseCorrectionClause(clause);
    if (maybeCorrection) {
      const res = applyCorrectionToItems(items, maybeCorrection);
      if (res.applied) {
        appliedCorrections.push(res.detail);
        continue;
      }
    }

    const parsedItem = parseItemClause(clause);
    if (parsedItem) {
      items.push(parsedItem);
    }
  }

  const now = new Date().toISOString();
  const nextVersion = existingBill ? (existingBill.version || 1) + 1 : 1;

  const draft: Bill = {
    id: existingBill?.id || makeId("bill"),
    billNumber:
      existingBill?.billNumber ||
      `BB-${Math.floor(1000 + Math.random() * 9000)}`,
    customerName: existingBill
      ? existingBill.customerName
      : customerName,
    docType,
    language,
    items,
    gstEnabled,
    subtotal: 0,
    gstAmount: 0,
    grandTotal: 0,
    advancePct,
    advanceAmount: 0,
    highValueWarning: false,
    status: existingBill?.status || "Pending",
    version: nextVersion,
    revisionLabel: nextVersion > 1 ? `Revised v${nextVersion}` : undefined,
    rawTranscript: existingBill ? `${existingBill.rawTranscript}\n+ ${raw}` : raw,
    createdAt: existingBill?.createdAt || now,
    updatedAt: now,
  };

  const bill = recalculateBill(draft);
  return {
    bill,
    appliedCorrections,
    warnings: buildWarnings(bill),
    readbackText: buildReadbackText(bill),
  };
}

/**
 * Applies a targeted spoken correction ("Speak Fix") onto an existing Bill in-place
 * without duplicating rows, and deterministically recomputes all totals.
 */
export function applyVoiceFix(bill: Bill, fixTranscript: string): ParseResult {
  const raw = fixTranscript.trim();
  const normalized = normalizeIndianNumbers(raw);

  const updatedBill: Bill = {
    ...bill,
    docType: detectDocType(normalized, bill.docType),
    gstEnabled: detectGstFlag(normalized, bill.gstEnabled),
    advancePct: detectAdvancePct(normalized, bill.advancePct),
    items: bill.items.map((it) => ({ ...it })),
  };

  const appliedCorrections: string[] = [];

  if (updatedBill.gstEnabled !== bill.gstEnabled) {
    appliedCorrections.push(updatedBill.gstEnabled ? "Enabled 18% GST" : "Removed GST");
  }
  if (updatedBill.advancePct !== bill.advancePct) {
    appliedCorrections.push(`Advance set to ${updatedBill.advancePct}%`);
  }
  if (updatedBill.docType !== bill.docType) {
    appliedCorrections.push(`Switched type to ${updatedBill.docType}`);
  }

  const clauses = splitClauses(normalized);
  for (const clause of clauses) {
    const cleanClause = clause.trim();
    if (!cleanClause) continue;

    // Skip bill-level GST/advance/docType directives already handled
    if (
      /^(?:gst\s*(?:lagao|laga\s*do|hata\s*do|hatao|off)|no\s+gst|with\s+gst|\d+(?:\.\d+)?%\s*advance|aadha\s+advance|estimate\s+kar\s+do|invoice\s+kar\s+do)$/i.test(
        cleanClause
      )
    ) {
      continue;
    }

    const corr = parseCorrectionClause(cleanClause);
    if (corr) {
      const res = applyCorrectionToItems(updatedBill.items, corr);
      if (res.applied) {
        appliedCorrections.push(res.detail);
        continue;
      }
    }

    // If the fix adds a brand-new item explicitly (e.g. "extra primer 1200 add karo")
    if (/\b(add|jodo|daal\s*do)\b/i.test(cleanClause)) {
      const stripped = cleanClause
        .replace(/\b(add\s*karo|add\s*kar\s*do|add|jodo|daal\s*do)\b/gi, "")
        .trim();
      const newItem = parseItemClause(stripped);
      if (newItem) {
        updatedBill.items.push(newItem);
        appliedCorrections.push(`Added ${newItem.name}`);
      }
    }
  }

  const recalculated = recalculateBill({
    ...updatedBill,
    rawTranscript: `${bill.rawTranscript}\n[Fix] ${raw}`,
  });

  return {
    bill: recalculated,
    appliedCorrections,
    warnings: buildWarnings(recalculated),
    readbackText: buildReadbackText(recalculated),
  };
}
