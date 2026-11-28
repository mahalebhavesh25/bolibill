import type { Bill, BillItem, BillLanguage, DocType, ParseResult } from "./types";

/**
 * Known Indian trade units recognized in contractor/hardware speech.
 * Maps spoken variants to canonical display unit labels.
 */
const UNIT_ALIASES: Record<string, string> = {
  bucket: "bucket",
  buckets: "bucket",
  balti: "bucket",
  dabba: "dabba",
  dabbe: "dabba",
  box: "dabba",
  boxes: "dabba",
  peti: "peti",
  petis: "peti",
  carton: "peti",
  coil: "coil",
  coils: "coil",
  bundle: "coil",
  sqft: "sqft",
  "sq ft": "sqft",
  "square feet": "sqft",
  "square foot": "sqft",
  "running feet": "running feet",
  "running foot": "running feet",
  rft: "running feet",
  feet: "running feet",
  foot: "running feet",
  din: "din",
  day: "din",
  days: "din",
  piece: "piece",
  pieces: "piece",
  pcs: "piece",
  pc: "piece",
  nag: "piece",
  kg: "kg",
  kilo: "kg",
  kilos: "kg",
  kilogram: "kg",
  bag: "bag",
  bags: "bag",
  bori: "bag",
  katta: "bag",
  litre: "litre",
  litres: "litre",
  liter: "litre",
  liters: "litre",
  ltr: "litre",
  ltrs: "litre",
};

const UNIT_PATTERN = Object.keys(UNIT_ALIASES)
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/\s+/g, "\\s+"))
  .join("|");

/**
 * Basic Hindi/Hinglish spoken number words (0-100).
 */
const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  shunya: 0,
  ek: 1,
  one: 1,
  do: 2,
  two: 2,
  teen: 3,
  three: 3,
  chaar: 4,
  char: 4,
  four: 4,
  paanch: 5,
  panch: 5,
  five: 5,
  chhah: 6,
  chhe: 6,
  che: 6,
  six: 6,
  saat: 7,
  sat: 7,
  seven: 7,
  aath: 8,
  ath: 8,
  eight: 8,
  nau: 9,
  nine: 9,
  das: 10,
  ten: 10,
  gyarah: 11,
  barah: 12,
  terah: 13,
  chaudah: 14,
  pandrah: 15,
  solah: 16,
  satrah: 17,
  atharah: 18,
  unnis: 19,
  bees: 20,
  bis: 20,
  pachees: 25,
  pachis: 25,
  tees: 30,
  tis: 30,
  chalis: 40,
  chaalis: 40,
  pachas: 50,
  pachaas: 50,
  saath: 60,
  sath: 60,
  sattar: 70,
  assi: 80,
  nabbe: 90,
};

const HIGH_VALUE_THRESHOLD = 500000;

function makeId(prefix = "item"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Deterministic arithmetic recomputation for a Bill.
 * All line subtotals, 18% GST, grand total, advance amount, and review flags
 * are computed strictly in TypeScript code.
 */
export function recalculateBill(bill: Bill): Bill {
  const items: BillItem[] = bill.items.map((item) => {
    const qty = Number.isFinite(item.qty) && item.qty >= 0 ? item.qty : 0;
    const rate = Number.isFinite(item.rate) && item.rate >= 0 ? item.rate : 0;
    const subtotal = Math.round(qty * rate);

    let needsReview = false;
    let warning: string | undefined;

    if (qty <= 0) {
      needsReview = true;
      warning = "Qty missing — confirm count";
    } else if (rate <= 0) {
      needsReview = true;
      warning = "Rate missing — tap to enter ₹";
    }

    return {
      ...item,
      qty,
      rate,
      subtotal,
      needsReview,
      warning,
    };
  });

  const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
  const gstAmount = bill.gstEnabled ? Math.round(subtotal * 0.18) : 0;
  const grandTotal = subtotal + gstAmount;
  const advancePct = Math.max(0, Math.min(100, Math.round(bill.advancePct || 0)));
  const advanceAmount = Math.round((grandTotal * advancePct) / 100);
  const highValueWarning = grandTotal > HIGH_VALUE_THRESHOLD;

  return {
    ...bill,
    items,
    subtotal,
    gstAmount,
    grandTotal,
    advancePct,
    advanceAmount,
    highValueWarning,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Normalizes Indian spoken number phrases, fractions, and multipliers into
 * clean Arabic numerals before line-item parsing.
 *
 * Examples:
 * - "saade chaar hazaar" -> "4500"
 * - "dedh hazaar" -> "1500"
 * - "dhai hazaar" -> "2500"
 * - "sawa do hazaar" -> "2250"
 * - "ek lakh" -> "100000"
 * - "pachas percent" -> "50%"
 */
export function normalizeIndianNumbers(input: string): string {
  let text = input
    .replace(/₹/g, " ")
    .replace(/\brs\.?\s*/gi, " ")
    .replace(/\brupaye?\b|\brupees?\b/gi, " ")
    // Strip thousands commas inside numbers: "3,200" -> "3200", "5,00,000" -> "500000"
    .replace(/(\d),(?=\d)/g, "$1");

  const wordAlt = Object.keys(NUMBER_WORDS).join("|");
  const baseToken = `(?:\\d+(?:\\.\\d+)?|${wordAlt})`;

  const parseBase = (tok: string): number => {
    const clean = tok.toLowerCase().trim();
    if (clean in NUMBER_WORDS) return NUMBER_WORDS[clean];
    const n = Number(clean);
    return Number.isFinite(n) ? n : NaN;
  };

  const scaleMultiplier = (unit?: string): number => {
    if (!unit) return 1;
    const u = unit.toLowerCase();
    if (u.startsWith("haza") || u.startsWith("haja") || u === "k") return 1000;
    if (u.startsWith("lakh") || u.startsWith("lac")) return 100000;
    if (u === "sau" || u === "hundred") return 100;
    return 1;
  };

  // 1. Fractions with optional base + multiplier:
  //    "saade chaar hazaar" -> 4500, "sawa do hazaar" -> 2250, "paune teen hazaar" -> 2750
  const fracBaseRegex = new RegExp(
    `\\b(saade|sadhe|sade|sawa|paune)\\s+(${baseToken})(?:\\s+(hazaar|hajar|hazar|lakh|lakhs|lac|sau|hundred|k))?\\b`,
    "gi"
  );
  text = text.replace(fracBaseRegex, (_, frac: string, base: string, scale?: string) => {
    const baseVal = parseBase(base);
    if (Number.isNaN(baseVal)) return _;
    const f = frac.toLowerCase();
    let val = baseVal;
    if (f.startsWith("sa") && f !== "sawa") val = baseVal + 0.5;
    else if (f === "sawa") val = baseVal + 0.25;
    else if (f === "paune") val = Math.max(0, baseVal - 0.25);
    return String(Math.round(val * scaleMultiplier(scale)));
  });

  // 2. Standalone fractions with multiplier:
  //    "dedh hazaar" -> 1500, "dhai hazaar" -> 2500, "sawa hazaar" -> 1250, "aadha lakh" -> 50000
  text = text.replace(
    /\b(dedh|dhai|dhaai|sawa|aadha|adha)\s+(hazaar|hajar|hazar|lakh|lakhs|lac|sau|hundred|k)\b/gi,
    (_, frac: string, scale: string) => {
      const f = frac.toLowerCase();
      let factor = 1;
      if (f === "dedh") factor = 1.5;
      else if (f === "dhai" || f === "dhaai") factor = 2.5;
      else if (f === "sawa") factor = 1.25;
      else if (f === "aadha" || f === "adha") factor = 0.5;
      return String(Math.round(factor * scaleMultiplier(scale)));
    }
  );

  // 3. Base + multiplier: "ek lakh" -> 100000, "chaar hazaar" -> 4000, "14 hazaar" -> 14000
  const baseScaleRegex = new RegExp(
    `\\b(${baseToken})\\s+(hazaar|hajar|hazar|lakh|lakhs|lac|sau|hundred)\\b`,
    "gi"
  );
  text = text.replace(baseScaleRegex, (_, base: string, scale: string) => {
    const baseVal = parseBase(base);
    if (Number.isNaN(baseVal)) return _;
    return String(Math.round(baseVal * scaleMultiplier(scale)));
  });

  // 4. "pachas percent" / "50 percent" -> "50%"
  const pctRegex = new RegExp(`\\b(${baseToken})\\s+(?:percent|pratishat|%)`, "gi");
  text = text.replace(pctRegex, (_, base: string) => {
    const baseVal = parseBase(base);
    if (Number.isNaN(baseVal)) return _;
    return `${baseVal}%`;
  });

  // 5. Replace remaining standalone Indian number words with digits,
  //    protecting Hindi verb + "do" phrases like "kar do", "hata do", "laga do"
  const standaloneWordRegex = new RegExp(`\\b(${wordAlt})\\b`, "gi");
  text = text.replace(standaloneWordRegex, (match, word: string, offset: number, full: string) => {
    const w = word.toLowerCase();
    if (w === "do") {
      const before = full.slice(Math.max(0, offset - 15), offset).toLowerCase();
      if (/\b(?:kar|hata|laga|bhej|badal|daal|rakh|de|bol|likh|bata|chhod|band)\s+$/.test(before)) {
        return match;
      }
    }
    if (w in NUMBER_WORDS) {
      return String(NUMBER_WORDS[w]);
    }
    return match;
  });

  // Collapse multiple spaces
  return text.replace(/\s+/g, " ").trim();
}

function detectLanguage(rawTranscript: string): BillLanguage {
  if (/[\u0900-\u097F]/.test(rawTranscript)) return "hi-IN";
  const hindiMarkers =
    /\b(ka|ke|ki|banao|bhejo|lagao|hata|nahi|kar\s+do|karo|aur|dabba|peti|din|aadha|hazaar|lakh|saade|dedh|dhai|sawa|rupaye|mein|liye|chahiye)\b/i;
  return hindiMarkers.test(rawTranscript) ? "hi-IN" : "en-IN";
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

function extractCustomerAndBody(normalized: string): {
  customerName: string;
  body: string;
} {
  // Look for patterns like:
  // "Ramesh ji ke 2BHK painting ka estimate banao: <items>"
  // "Suresh electrician ka bill banao: <items>"
  // "Ramesh ji ke bill mein <items>"
  let working = normalized.trim();
  let customerName = "";

  // Check if there is a colon separating header from items
  const colonIdx = working.indexOf(":");
  if (colonIdx !== -1 && colonIdx < 90) {
    const header = working.slice(0, colonIdx).trim();
    const rest = working.slice(colonIdx + 1).trim();
    const custMatch = header.match(/^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:ke|ka|ki|for)\b/i);
    if (custMatch) {
      customerName = titleCaseCustomer(custMatch[1]);
    }
    working = rest;
  } else {
    // No colon: check leading "... banao" or "... bill mein"
    const introMatch = working.match(
      /^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:ke|ka|ki)\s+(?:[^,.;:]*?\b(?:estimate|bill|invoice|quotation)\b\s*(?:banao|banado|bna|mein|me)?)\s*(.*)$/i
    );
    if (introMatch) {
      customerName = titleCaseCustomer(introMatch[1]);
      working = introMatch[2].trim();
    } else {
      const simpleCust = working.match(/^([A-Za-z][A-Za-z0-9\s.]{1,35}?)\s+(?:ke|ka|ki)\s+(?:bill|estimate)\s*(.*)$/i);
      if (simpleCust) {
        customerName = titleCaseCustomer(simpleCust[1]);
        working = simpleCust[2].trim();
      }
    }
  }

  return {
    customerName: customerName || "Walk-in Customer",
    body: working,
  };
}

function titleCaseCustomer(raw: string): string {
  const words = raw.trim().split(/\s+/);
  return words
    .map((w, idx) => {
      if (idx > 0 && w.toLowerCase() === "ji") return "ji";
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}

function cleanItemName(raw: string): string {
  const trimmed = raw
    .replace(/^[\s,.\-—–:]+|[\s,.\-—–:]+$/g, "")
    .replace(/^(?:and|aur|extra\s+add|add)\s+/i, "")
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

function normalizeUnit(rawUnit?: string): string {
  if (!rawUnit) return "unit";
  const key = rawUnit.toLowerCase().replace(/\s+/g, " ").trim();
  return UNIT_ALIASES[key] || key;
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
    .trim();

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
    .replace(/\b(?:gst\s*(?:lagao|laga\s*do|hata\s*do|hatao|add|off)|no\s+gst|with\s+gst)\b/gi, "")
    .replace(/^[\s,.\-—–]+|[\s,.\-—–]+$/g, "")
    .trim();

  if (!text) return null;

  // Pattern 1: "<name> <qty> <unit> <rate> [each]"
  const p1 = new RegExp(
    `^(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s+(${UNIT_PATTERN})\\s+(?:@|at|rate)?\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:each|per\\s+${UNIT_PATTERN}|ka|ke))?$`,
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

  // Pattern 2: "<qty> <unit> <name> <rate> [each]"
  const p2 = new RegExp(
    `^(\\d+(?:\\.\\d+)?)\\s+(${UNIT_PATTERN})\\s+(.+?)\\s+(?:@|at|rate)?\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:each|ka|ke))?$`,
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
    `^(.+?)\\s+(${UNIT_PATTERN})\\s+(?:@|at|rate)?\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:each|ka|ke))?$`,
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

  // Pattern 5: Lump-sum "<name> <rate>" e.g. "putty aur primer 4500", "labour 14000"
  const p5 = /^(.+?)\s+(\d+(?:\.\d+)?)(?:\s*(?:each|total|lump\s*sum))?$/i;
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
  // Collapse "nahi, 4 nahi 5..." -> "nahi 4 nahi 5..." before splitting on commas
  const prepped = body
    .replace(/\b(nahi|sorry|actually)\s*,\s*/gi, "$1 ")
    .replace(/[.!?]+$/g, "");

  // First split on explicit punctuation: comma, semicolon, em-dash, hyphen-dash
  const primaryParts = prepped
    .split(/[,;—–]+|\s+-\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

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

/**
 * Builds the localized 5-second TTS verification readback script.
 */
export function buildReadbackText(bill: Bill): string {
  const count = bill.items.length;
  const totalFormatted = bill.grandTotal.toLocaleString("en-IN");
  const docLabelHi = bill.docType === "Estimate" ? "estimate" : "bill";

  if (bill.language === "hi-IN") {
    const advPart =
      bill.advancePct > 0
        ? `, ${bill.advancePct}% advance ${bill.advanceAmount.toLocaleString("en-IN")} rupaye`
        : "";
    const gstPart = bill.gstEnabled ? " (18% GST sahit)" : "";
    const reviewPart = bill.items.some((i) => i.needsReview)
      ? " Kuch items ka rate check kar lijiye."
      : "";
    return `${bill.customerName} ka ${docLabelHi} taiyaar hai: ${count} items, total ${totalFormatted} rupaye${gstPart}${advPart}.${reviewPart} Bhejne ke liye Send dabaiye ya badalne ke liye Speak Fix dabaiye.`;
  }

  const advEn =
    bill.advancePct > 0
      ? `, ${bill.advancePct}% advance ₹${bill.advanceAmount.toLocaleString("en-IN")}`
      : "";
  const gstEn = bill.gstEnabled ? " including 18% GST" : "";
  return `${bill.docType} for ${bill.customerName} is ready: ${count} items, grand total ₹${totalFormatted}${gstEn}${advEn}. Tap Send to share or Speak Fix to edit.`;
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
  const language = existingBill?.language || detectLanguage(raw);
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
      const stripped = cleanClause.replace(/\b(add\s*karo|add\s*kar\s*do|add|jodo|daal\s*do)\b/gi, "").trim();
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
