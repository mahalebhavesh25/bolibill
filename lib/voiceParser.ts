import { calculateBillTotals } from "./paise";
import type {
  Bill,
  BillItem,
  BillLanguage,
  ConfirmationCommand,
  CustomerRecord,
  DocType,
  ParseResult,
  TargetLanguage,
} from "./types";

/**
 * Known Indian trade units recognized in contractor/hardware speech.
 * Maps spoken variants to canonical display unit labels.
 */
const UNIT_ALIASES: Record<string, string> = {
  bucket: "bucket",
  buckets: "bucket",
  balti: "bucket",
  badli: "bucket",
  badlya: "bucket",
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
  goni: "bag",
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

/**
 * Ensures strings passed to jsPDF's built-in Helvetica font stay within clean
 * printable ASCII so Devanagari/Unicode glyphs never render as garbled characters.
 */
export function toPdfAscii(input: string): string {
  return String(input || "")
    .replace(/₹/g, "Rs. ")
    .replace(/[—–]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

const DEVANAGARI_VOCAB: Array<[RegExp, string]> = [
  [/साढ़े|साढे/g, "saade"],
  [/सवा/g, "sawa"],
  [/पौने/g, "paune"],
  [/डेढ़|डेढ/g, "dedh"],
  [/ढाई/g, "dhai"],
  [/आधा/g, "aadha"],
  [/हज़ार|हजार/g, "hazaar"],
  [/लाख/g, "lakh"],
  [/(?<![\u0900-\u097F])सौ(?![\u0900-\u097F])/g, "sau"],
  [/प्रतिशत|परसेंट/g, "percent"],
  [/शून्य/g, "shunya"],
  [/(?<![\u0900-\u097F])एक(?![\u0900-\u097F])/g, "ek"],
  [/(?<![\u0900-\u097F])दोन(?![\u0900-\u097F])/g, "do"],
  [/(?<![\u0900-\u097F])दो(?![\u0900-\u097F])/g, "do"],
  [/तीन/g, "teen"],
  [/(?<![\u0900-\u097F])चार(?![\u0900-\u097F])/g, "chaar"],
  [/पांच|पाँच/g, "paanch"],
  [/(?<![\u0900-\u097F])(?:छह|छे)(?![\u0900-\u097F])/g, "chhe"],
  [/सात/g, "saat"],
  [/आठ/g, "aath"],
  [/(?<![\u0900-\u097F])नौ(?![\u0900-\u097F])/g, "nau"],
  [/(?<![\u0900-\u097F])दस(?![\u0900-\u097F])/g, "das"],
  [/वन/g, "one"],
  [/टू/g, "two"],
  [/थ्री/g, "three"],
  [/फोर|फ़ोर/g, "four"],
  [/फाइव|फ़ाइव|फायु/g, "five"],
  [/सिक्स/g, "six"],
  [/सेवन/g, "seven"],
  [/एट/g, "eight"],
  [/नाइन/g, "nine"],
  [/टेन/g, "ten"],
  [/पचास|फिफ्टी/g, "pachas"],
  [/बीस/g, "bees"],
  [/तीस/g, "tees"],
  [/चालीस/g, "chalis"],
  [/थाउजेंड|थाउज़ेंड|थाउजंड/g, "hazaar"],
  [/हंड्रेड|हन्ड्रेड/g, "sau"],
  [/बकेट्स|बकेट|बकेत|बाल्टी|बादली/g, "bucket"],
  [/डब्बा|डिब्बा/g, "dabba"],
  [/पेटी/g, "peti"],
  [/कॉइल/g, "coil"],
  [/स्क्वेयर\s*फीट/g, "sqft"],
  [/रनिंग\s*फीट/g, "running feet"],
  [/दिन|दिवस/g, "din"],
  [/पीस|नग/g, "piece"],
  [/इच|ईच|प्रत्येकी|प्रत्येक/g, "each"],
  [/इंच/g, "inch"],
  [/टोटल/g, "total"],
  [/रेट/g, "rate"],
  [/ओनली/g, "only"],
  [/पर\s+(?=बकेट|पीस|स्क्वेयर|केजी|किलो|बैग|लीटर|bucket|piece|sqft|kg|bag|litre|unit)/g, "per"],
  [/किलो/g, "kg"],
  [/बैग|बोरी|गोणी/g, "bag"],
  [/लीटर/g, "litre"],
  [/एस्टीमेट|एस्टिमेट|इस्टीमेट|अंदाजपत्रक/g, "estimate"],
  [/अनुमान/g, "anumaan"],
  [/इनवॉइस|इन्वॉइस/g, "invoice"],
  [/बिल/g, "bill"],
  [/बनाओ|बनवा|बनव/g, "banao"],
  [/जीके|जी\s+के/g, "ji ke"],
  [/जी\s+का|यांचे|यांचा/g, "ji ka"],
  [/जी\s+की/g, "ji ki"],
  [/(?<![\u0900-\u097F])जी(?![\u0900-\u097F])/g, "ji"],
  [/(?<![\u0900-\u097F])(?:सर|भाऊ|भाई|साहेब)(?![\u0900-\u097F])/g, "ji"],
  [/(?<![\u0900-\u097F])(?:के|की|का|यांचे|यांचा|यांची)(?![\u0900-\u097F])/g, "ka"],
  [/और/g, "aur"],
  [/नहीं/g, "nahi"],
  [/कर\s*दो/g, "kar do"],
  [/बदल\s*दो/g, "badal do"],
  [/हटा\s*दो/g, "hata do"],
  [/लगाओ/g, "lagao"],
  [/जीएसटी/g, "GST"],
  [/एडवांस|ऐडवांस|अडवांस/g, "advance"],
  [/रुपये|रुपए/g, "rupaye"],
  [/लेबर|लेवर/g, "labour"],
  [/पुट्टी|पुटी/g, "putty"],
  [/प्राइमर/g, "primer"],
  [/पेंटिंग/g, "painting"],
  [/पेंट/g, "paint"],
  [/सीमेंट|सिमेंट/g, "cement"],
  [/वायर/g, "wire"],
  [/पाइप/g, "pipe"],
  [/रॉयल|रोयाल/g, "Royale"],
  [/एशियन\s*पेंट्स?/g, "Asian Paints"],
  [/वॉटरप्रूफिंग/g, "waterproofing"],
  [/फिनोलेक्स/g, "Finolex"],
  [/एंकर/g, "Anchor"],
  [/अल्ट्राटेक/g, "Ultratech"],
  [/भावेश/g, "Bhavesh"],
  [/रमेश/g, "Ramesh"],
  [/सुरेश/g, "Suresh"],
  [/सही\s*है/g, "sahi hai"],
  [/ठीक\s*है|ठिक\s*है/g, "theek hai"],
  [/भेज\s*दो/g, "bhej do"],
  [/वापस\s*करो/g, "wapas karo"],
  [/सबसे\s*(?:ज्यादा|ज़्यादा|अधिक)/g, "sabse zyada"],
  [/(?<![\u0900-\u097F])ने(?![\u0900-\u097F])/g, "ne"],
  [/(?<![\u0900-\u097F])(?:को|यांना|ला)(?![\u0900-\u097F])/g, "ko"],
  [/(?<![\u0900-\u097F])से(?![\u0900-\u097F])/g, "se"],
  [/(?<![\u0900-\u097F])किया(?![\u0900-\u097F])/g, "kiya"],
  [/(?<![\u0900-\u097F])(?:जमा|दिया|दिए|दिलं|दिले)(?![\u0900-\u097F])/g, "jama"],
  [/(?<![\u0900-\u097F])(?:बाकी|बकाया|बाकीचे)(?![\u0900-\u097F])/g, "baaki"],
  [/(?<![\u0900-\u097F])(?:उधार|उधारी)(?![\u0900-\u097F])/g, "udhaar"],
  [/(?<![\u0900-\u097F])(?:कितना|कितनी|कितने|किती)(?![\u0900-\u097F])/g, "kitna"],
  [/(?<![\u0900-\u097F])(?:है|हैं|आहे|आहेत)(?![\u0900-\u097F])/g, "hai"],
  [/(?<![\u0900-\u097F])आज(?![\u0900-\u097F])/g, "aaj"],
  [/(?<![\u0900-\u097F])कुल(?![\u0900-\u097F])/g, "kul"],
  [/(?<![\u0900-\u097F])(?:सेल|बिक्री|कमाई|धंदा)(?![\u0900-\u097F])/g, "sale"],
  [/(?<![\u0900-\u097F])हिसाब(?![\u0900-\u097F])/g, "hisaab"],
  [/(?<![\u0900-\u097F])(?:रिमाइंडर|रिमाइंड)(?![\u0900-\u097F])/g, "reminder"],
  [/(?<![\u0900-\u097F])(?:भेजो|भेजें|भेजना|पाठवा)(?![\u0900-\u097F])/g, "bhejo"],
  [/(?<![\u0900-\u097F])(?:किसका|किसकी|किसके|किस|कोणाचे|कोणाला)(?![\u0900-\u097F])/g, "kis"],
  [/(?<![\u0900-\u097F])पैसे(?![\u0900-\u097F])/g, "paise"],
  [/(?<![\u0900-\u097F])(?:हां|हाँ)(?![\u0900-\u097F])/g, "haan"],
  [/पिछला/g, "pichla"],
  [/[।॥]+/g, ","],
];

const INDIC_INDEPENDENT_VOWELS: Record<string, string> = {
  // Devanagari
  "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "ri",
  "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e",
  // Kannada
  "ಅ": "a", "ಆ": "a", "ಇ": "i", "ಈ": "i", "ಉ": "u", "ಊ": "u", "ಋ": "ri",
  "ಎ": "e", "ಏ": "e", "ಐ": "ai", "ಒ": "o", "ಓ": "o", "ಔ": "au",
  // Tamil
  "அ": "a", "ஆ": "a", "இ": "i", "ஈ": "i", "உ": "u", "ஊ": "u",
  "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au",
};

const INDIC_CONSONANTS: Record<string, string> = {
  // Devanagari
  "क": "k", "क़": "k", "ख": "kh", "ख़": "kh", "ग": "g", "ग़": "g", "घ": "gh", "ङ": "n",
  "च": "ch", "छ": "chh", "ज": "j", "ज़": "z", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ड़": "r", "ढ": "dh", "ढ़": "rh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "फ़": "f", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "ळ": "l", "व": "v",
  "श": "sh", "ष": "sh", "स": "s", "ह": "h",
  // Kannada
  "ಕ": "k", "ಖ": "kh", "ಗ": "g", "ಘ": "gh", "ಙ": "n",
  "ಚ": "ch", "ಛ": "chh", "ಜ": "j", "ಝ": "jh", "ಞ": "n",
  "ಟ": "t", "ಠ": "th", "ಡ": "d", "ಢ": "dh", "ಣ": "n",
  "ತ": "t", "ಥ": "th", "ದ": "d", "ಧ": "dh", "ನ": "n",
  "ಪ": "p", "ಫ": "ph", "ಬ": "b", "ಭ": "bh", "ಮ": "m",
  "ಯ": "y", "ರ": "r", "ಲ": "l", "ಳ": "l", "ವ": "v",
  "ಶ": "sh", "ಷ": "sh", "ಸ": "s", "ಹ": "h",
  // Tamil
  "க": "k", "ங": "n", "ச": "ch", "ஜ": "j", "ஞ": "n",
  "ட": "t", "ண": "n", "த": "t", "ந": "n", "ன": "n",
  "ப": "p", "ம": "m", "ய": "y", "ர": "r", "ற": "r",
  "ல": "l", "ள": "l", "ழ": "zh", "வ": "v",
  "ஶ": "sh", "ஷ": "sh", "ஸ": "s", "ஹ": "h",
};

const INDIC_MATRAS: Record<string, string> = {
  // Devanagari
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
  // Kannada
  "ಾ": "a", "ಿ": "i", "ೀ": "i", "ು": "u", "ೂ": "u", "ೃ": "ri",
  "ೆ": "e", "ೇ": "e", "ೈ": "ai", "ೊ": "o", "ೋ": "o", "ೌ": "au",
  // Tamil
  "ா": "a", "ி": "i", "ீ": "i", "ு": "u", "ூ": "u",
  "ெ": "e", "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au",
};

const INDIC_HALANTS = new Set(["्", "್", "்"]);
const INDIC_NASALS = new Set(["ं", "ँ", "ಂ", "ಃ", "ஂ"]);
const INDIC_NUKTA = new Set(["़"]);

/**
 * Deterministically transliterates Devanagari, Kannada, and Tamil script words into
 * phonetic Latin so arbitrary customer names (e.g. "अमित", "पाटील", "ರಮೇಶ್", "ரமேஷ்")
 * match saved SQLite customers in Zero-Key mode.
 */
export function transliterateIndicToLatin(input: string): string {
  const src = String(input || "")
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] || d)
    .replace(/[೦-೯]/g, (d) => String(d.charCodeAt(0) - 0x0ce6))
    .replace(/[௦-௯]/g, (d) => String(d.charCodeAt(0) - 0x0be6));

  let out = "";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (INDIC_NUKTA.has(ch)) continue;
    if (INDIC_NASALS.has(ch)) {
      out += "n";
      continue;
    }
    if (ch in INDIC_INDEPENDENT_VOWELS) {
      out += INDIC_INDEPENDENT_VOWELS[ch];
      continue;
    }
    if (ch in INDIC_CONSONANTS) {
      // Combine consonant + nukta if present
      let cons = INDIC_CONSONANTS[ch];
      if (src[i + 1] && INDIC_NUKTA.has(src[i + 1])) {
        const pair = ch + src[i + 1];
        if (pair in INDIC_CONSONANTS) cons = INDIC_CONSONANTS[pair];
        i += 1;
      }
      const next = src[i + 1];
      if (next && INDIC_HALANTS.has(next)) {
        out += cons;
        i += 1;
        continue;
      }
      if (next && next in INDIC_MATRAS) {
        out += cons + INDIC_MATRAS[next];
        i += 1;
        continue;
      }
      // Word-final schwa deletion when followed by space, punctuation, or EOS
      const isWordEnd =
        !next ||
        !/[\u0900-\u097F\u0C80-\u0CFF\u0B80-\u0BFF]/.test(next);
      out += isWordEnd && out.length > 0 && /[^\s]$/.test(out) ? cons : cons + "a";
      continue;
    }
    if (ch in INDIC_MATRAS) {
      out += INDIC_MATRAS[ch];
      continue;
    }
    if (INDIC_HALANTS.has(ch)) continue;
    out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Normalizes Devanagari digits and common Hindi/Marathi billing words into
 * Romanized tokens so the zero-key deterministic parser handles hi-IN speech gracefully.
 */
export function normalizeDevanagariInput(input: string): string {
  let out = input.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] || d);
  for (const [pattern, replacement] of DEVANAGARI_VOCAB) {
    out = out.replace(pattern, ` ${replacement} `);
  }
  return out.replace(/\s+/g, " ").trim();
}

function makeId(prefix = "item"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Deterministic arithmetic recomputation for a Bill.
 * All line subtotals, 18% GST, grand total, advance amount, and review flags
 * are computed strictly in TypeScript code.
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
    paidPaise: totals.paidPaise,
    balanceDuePaise: totals.balanceDuePaise,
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
  let text = normalizeDevanagariInput(input)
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

  // Fix Hindi STT phonetic confusion where "each" after "<unit> <rate>" is transcribed as "इंच" ("inch")
  text = text.replace(
    new RegExp(`(\\b(?:${UNIT_PATTERN})\\s+(?:(?:@|at|rate)\\s*)?\\d+(?:\\.\\d+)?)\\s+inch\\b`, "gi"),
    "$1 each"
  );

  // Collapse multiple spaces
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Deterministic pan-India transcript language detector (Upgrade 1):
 * Inspects native Unicode script blocks + Marathi/Hinglish lexical markers.
 */
export function detectTranscriptLanguage(text: string): TargetLanguage {
  const raw = String(text || "").trim();
  if (!raw) return "hi";

  // 1. Kannada Unicode block
  if (/[\u0C80-\u0CFF]/.test(raw)) return "kn";

  // 2. Tamil Unicode block
  if (/[\u0B80-\u0BFF]/.test(raw)) return "ta";

  // 3. Marathi markers (Devanagari Marathi or Romanized Marathi)
  const marathiScriptRegex =
    /(?:आहे|आहेत|बनव|बनवा|प्रत्येकी|भाऊ|यांचे|यांचा|त्यांचे|बादली|गोणी|नग|साठी|कृपया|अंदाजपत्रक|(?<![\u0900-\u097F])दोन(?![\u0900-\u097F]))/;
  const marathiRomanRegex =
    /\b(aahe|aahet|ahe|banav|banva|pratyeki|don|bhau|yaanche|yancha|yanche|tyanche|kade|sathi|madhe|badli|goni|divas|krupaya)\b/i;

  if (marathiScriptRegex.test(raw) || marathiRomanRegex.test(raw)) {
    return "mr";
  }

  // 4. Devanagari Hindi or Hinglish markers
  if (/[\u0900-\u097F]/.test(raw)) return "hi";

  const hinglishMarkers =
    /\b(ka|ke|ki|banao|bhejo|lagao|hata|nahi|kar\s+do|karo|aur|dabba|peti|din|aadha|hazaar|lakh|saade|dedh|dhai|sawa|rupaye|mein|liye|chahiye|jama|baaki|kitna)\b/i;
  if (hinglishMarkers.test(raw)) return "hi";

  // 5. Pure English
  return "en";
}

export function getShortLanguageLabel(lang?: string | null): string {
  switch (String(lang || "hi").toLowerCase().split("-")[0]) {
    case "mr":
      return "Marathi";
    case "kn":
      return "Kannada";
    case "ta":
      return "Tamil";
    case "en":
      return "English";
    case "hi":
    default:
      return "Hindi";
  }
}

export function getLanguageChipLabel(lang?: string | null): string {
  switch (String(lang || "hi").toLowerCase().split("-")[0]) {
    case "mr":
      return "मराठी";
    case "kn":
      return "ಕನ್ನಡ";
    case "ta":
      return "தமிழ்";
    case "en":
      return "English";
    case "hi":
    default:
      return "हिन्दी";
  }
}

function detectLanguage(rawTranscript: string): BillLanguage {
  const detected = detectTranscriptLanguage(rawTranscript);
  return detected === "en" ? "en-IN" : "hi-IN";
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
  "குலಕರ್ಣி": "Kulkarni",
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

export function normalizeUnit(rawUnit?: string): string {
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

/**
 * Builds the localized 5-second TTS verification readback script across all 5 supported languages.
 */
export function buildReadbackText(
  bill: Bill,
  preferredLang?: TargetLanguage | string
): string {
  const count = bill.items.length;
  const totalFormatted = bill.grandTotal.toLocaleString("en-IN");
  const advFormatted = bill.advanceAmount.toLocaleString("en-IN");
  const cleanPref = String(preferredLang || "").trim().toLowerCase();
  const resolved: TargetLanguage =
    cleanPref.startsWith("mr")
      ? "mr"
      : cleanPref.startsWith("kn")
        ? "kn"
        : cleanPref.startsWith("ta")
          ? "ta"
          : cleanPref.startsWith("hi")
            ? "hi"
            : cleanPref.startsWith("en")
              ? "en"
              : bill.language === "hi-IN"
                ? "hi"
                : "en";

  if (resolved === "mr") {
    const docMr = bill.docType === "Estimate" ? "अंदाजपत्रक" : "बिल";
    const advPart =
      bill.advancePct > 0 ? `, ${bill.advancePct}% आगाऊ ${advFormatted} रुपये` : "";
    const gstPart = bill.gstEnabled ? " (18% GST सह)" : "";
    return `${bill.customerName} यांचे ${docMr} तयार आहे: ${count} वस्तू, एकूण ${totalFormatted} रुपये${gstPart}${advPart}. पाठवण्यासाठी 'हो' म्हणा किंवा बदलण्यासाठी Speak Fix दाबा.`;
  }

  if (resolved === "kn") {
    const docKn = bill.docType === "Estimate" ? "ಅಂದಾಜು ಪಟ್ಟಿ" : "ಬಿಲ್";
    const advPart =
      bill.advancePct > 0 ? `, ${bill.advancePct}% ಮುಂಗಡ ${advFormatted} ರೂಪಾಯಿ` : "";
    const gstPart = bill.gstEnabled ? " (18% GST ಸಹಿತ)" : "";
    return `${bill.customerName} ಅವರ ${docKn} ಸಿದ್ಧವಾಗಿದೆ: ${count} ವಸ್ತುಗಳು, ಒಟ್ಟು ${totalFormatted} ರೂಪಾಯಿ${gstPart}${advPart}. ಕಳುಹಿಸಲು 'Confirm' ಒತ್ತಿ ಅಥವಾ ತಿದ್ದಲು Speak Fix ಒತ್ತಿ.`;
  }

  if (resolved === "ta") {
    const docTa = bill.docType === "Estimate" ? "மதிப்பீடு" : "பில்";
    const advPart =
      bill.advancePct > 0 ? `, ${bill.advancePct}% முன்பணம் ${advFormatted} ரூபாய்` : "";
    const gstPart = bill.gstEnabled ? " (18% GST உடன்)" : "";
    return `${bill.customerName} அவர்களுக்கான ${docTa} தயார்: ${count} பொருட்கள், மொத்தம் ${totalFormatted} ரூபாய்${gstPart}${advPart}. அனுப்ப Confirm அழுத்தவும் அல்லது மாற்ற Speak Fix அழுத்தவும்.`;
  }

  if (resolved === "hi") {
    const docLabelHi = bill.docType === "Estimate" ? "estimate" : "bill";
    const advPart =
      bill.advancePct > 0
        ? `, ${bill.advancePct}% advance ${advFormatted} rupaye`
        : "";
    const gstPart = bill.gstEnabled ? " (18% GST sahit)" : "";
    const reviewPart = bill.items.some((i) => i.needsReview)
      ? " Kuch items ka rate check kar lijiye."
      : "";
    return `${bill.customerName} ka ${docLabelHi} taiyaar hai: ${count} items, total ${totalFormatted} rupaye${gstPart}${advPart}.${reviewPart} Bhejne ke liye Send dabaiye ya badalne ke liye Speak Fix dabaiye.`;
  }

  const advEn =
    bill.advancePct > 0
      ? `, ${bill.advancePct}% advance ₹${advFormatted}`
      : "";
  const gstEn = bill.gstEnabled ? " including 18% GST" : "";
  return `${bill.docType} for ${bill.customerName} is ready: ${count} items, grand total ₹${totalFormatted}${gstEn}${advEn}. Tap Confirm to send or Speak Fix to edit.`;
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

export type LedgerIntent =
  | {
      type: "record_payment";
      customerQuery: string;
      amountRupees: number;
      amountPaise: number;
      mode: string;
    }
  | {
      type: "customer_balance";
      customerQuery: string;
    }
  | {
      type: "daily_sale";
    }
  | {
      type: "pending_summary";
    }
  | {
      type: "top_debtors";
    }
  | {
      type: "send_reminder";
      customerQuery?: string;
    }
  | {
      type: "bill_parse";
    };

/**
 * Detects spoken ledger queries, daily sales checks, or partial payment updates
 * before defaulting to new-bill extraction.
 */
export function detectLedgerIntent(transcript: string): LedgerIntent {
  const preNormalized = normalizeIndianNumbers(transcript).trim();
  const normalized = transliterateIndicToLatin(preNormalized)
    .replace(/\b(?:eshtu|evvalavu|evalavu|kati)\b/gi, "kitna")
    .replace(/\b(?:baki|bakki|niluvai|udri)\b/gi, "baaki")
    .replace(/[?!।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return { type: "bill_parse" };

  // 1. Partial or full repayment:
  //    "Ramesh ji ne 5,000 jama kiya", "Suresh paid 2500 via UPI", "Bhavesh ne 1500 cash diya"
  const payMatchHi = normalized.match(
    /^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:ne|se)\s+(\d+(?:\.\d+)?)\s*(?:rs|rupaye|rupees)?\s*(?:cash|upi|gpay|phonepe|paytm|bank)?\s*(?:jama|paid|diya|diye|mila|received|bheja)(?:\s+(?:kiya|kiye|hai|hain|via\s+\w+))?/i
  );
  if (payMatchHi) {
    const amountRupees = Number(payMatchHi[2]);
    if (Number.isFinite(amountRupees) && amountRupees > 0) {
      const mode = /\b(upi|gpay|phonepe|paytm|online)\b/i.test(normalized)
        ? "UPI"
        : /\b(cash|nagad)\b/i.test(normalized)
          ? "Cash"
          : "Cash";
      return {
        type: "record_payment",
        customerQuery: titleCaseCustomer(payMatchHi[1]),
        amountRupees,
        amountPaise: Math.round(amountRupees * 100),
        mode,
      };
    }
  }

  const payMatchEn = normalized.match(
    /^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:paid|deposited|sent|cleared)\s+(\d+(?:\.\d+)?)(?:\s*(?:rs|rupees|via\s+\w+|[a-z]+))*/i
  );
  if (payMatchEn) {
    const amountRupees = Number(payMatchEn[2]);
    if (Number.isFinite(amountRupees) && amountRupees > 0) {
      const mode = /\b(upi|gpay|phonepe|paytm|online)\b/i.test(normalized)
        ? "UPI"
        : "Cash";
      return {
        type: "record_payment",
        customerQuery: titleCaseCustomer(payMatchEn[1]),
        amountRupees,
        amountPaise: Math.round(amountRupees * 100),
        mode,
      };
    }
  }

  // 2. Daily sales check: "Aaj ki kul sale?", "Today's total sale"
  if (
    /\b(?:aaj|today|todays|today's)\b.*\b(?:sale|kamai|bikri|hisaab|hisab|billing)\b/i.test(
      normalized
    ) &&
    !/\b(estimate|bill\s+banao|bucket|coil|bag)\b/i.test(normalized)
  ) {
    return { type: "daily_sale" };
  }

  // 3. Customer balance query: "Ramesh ji ka kitna baaki hai?", "Suresh ka udhaar kitna hai"
  const balMatch = normalized.match(
    /^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:ka|ke|ki)\s+(?:kitna\s+)?(?:baaki|baki|udhaar|udhar|balance|pending|due)/i
  );
  if (balMatch && !/\b(?:banao|estimate|invoice)\b/i.test(normalized)) {
    return {
      type: "customer_balance",
      customerQuery: titleCaseCustomer(balMatch[1]),
    };
  }

  const balEnMatch = normalized.match(
    /\b(?:balance|pending|udhaar|due)\s+(?:for|of)\s+([A-Za-z][A-Za-z0-9\s.]{1,40})$/i
  );
  if (balEnMatch) {
    return {
      type: "customer_balance",
      customerQuery: titleCaseCustomer(balEnMatch[1]),
    };
  }

  // 4. Top debtors ranking: "Sabse zyada baaki kis par hai?", "Who owes the most?"
  if (
    (/\b(?:sabse\s+zyada|highest|top|maximum|max)\b.*\b(?:udhaar|udhar|baaki|baki|pending|due|owes?)\b/i.test(
      normalized
    ) ||
      /\bwho\s+owes\s+(?:the\s+)?most\b/i.test(normalized)) &&
    !/\b(?:banao|estimate|invoice)\b/i.test(normalized)
  ) {
    return { type: "top_debtors" };
  }

  // 5. Overall pending summary: "Kitna udhaar baaki hai?"
  if (
    /\b(?:kitna|total)\b.*\b(?:udhaar|udhar|baaki|baki|pending)\b/i.test(normalized) &&
    !/\b(?:banao|estimate|invoice)\b/i.test(normalized)
  ) {
    return { type: "pending_summary" };
  }

  // 5. Voice/text Udhaar reminder trigger:
  //    "Remind bhejo", "Reminder bhejo", "Ramesh ji ko remind bhejo", "Send reminder to Ramesh"
  const remindCustPrefix = normalized.match(
    /^([A-Za-z][A-Za-z0-9\s.]{1,40}?)\s+(?:ko|ke\s+liye|sathi|for|to)\s+(?:udhaar\s+|payment\s+|due\s+)?(?:remind|reminder)\s*(?:bhejo|bhej\s*do|bhejna|bhejein|pathva|karo|kar\s*do|send)\b/i
  );
  if (remindCustPrefix && !/\b(?:banao|estimate|invoice|bucket|coil|bag)\b/i.test(normalized)) {
    return {
      type: "send_reminder",
      customerQuery: titleCaseCustomer(remindCustPrefix[1]),
    };
  }

  const remindEnTo = normalized.match(
    /\b(?:send|dispatch)\s+(?:a\s+|an\s+)?(?:payment\s+|udhaar\s+)?reminder(?:\s+(?:to|for)\s+([A-Za-z][A-Za-z0-9\s.]{1,40}))?$/i
  );
  if (remindEnTo && !/\b(?:banao|estimate|invoice|bucket|coil|bag)\b/i.test(normalized)) {
    return {
      type: "send_reminder",
      customerQuery: remindEnTo[1] ? titleCaseCustomer(remindEnTo[1]) : undefined,
    };
  }

  if (
    /\b(?:remind|reminder)\s*(?:bhejo|bhej\s*do|bhejna|bhejein|pathva|karo|kar\s*do|send)\b/i.test(
      normalized
    ) &&
    !/\b(?:banao|estimate|invoice|bucket|coil|bag)\b/i.test(normalized)
  ) {
    return { type: "send_reminder" };
  }

  return { type: "bill_parse" };
}

function normalizeCustomerLookupKey(raw: string): {
  latin: string;
  phonetic: string;
  skeleton: string;
} {
  const latin = transliterateIndicToLatin(normalizeDevanagariInput(raw))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+(?:ji|sir|bhau|saheb|bhai|madam)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const phonetic = latin
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/aa/g, "a")
    .replace(/([a-z])\1+/g, "$1");
  const skeleton = phonetic.replace(
    /(?<=[bcdfghjklmnpqrstvwxyz])a(?=[bcdfghjklmnpqrstvwxyz])/g,
    ""
  );
  return { latin, phonetic, skeleton };
}

/**
 * Resolves ambiguous spoken first names across multiple saved DB customers
 * (e.g. "Ramesh" or "रमेश जी" -> ["Ramesh Sharma", "Ramesh Patil"]).
 */
export function disambiguateCustomerMatches(
  query: string,
  customers: CustomerRecord[]
): {
  exact?: CustomerRecord;
  matches: CustomerRecord[];
  needsDisambiguation: boolean;
} {
  const qKey = normalizeCustomerLookupKey(query);
  if (!qKey.latin) {
    return { matches: [], needsDisambiguation: false };
  }

  const forwardMatches = customers.filter((c) => {
    const cKey = normalizeCustomerLookupKey(c.name);
    return (
      Boolean(cKey.latin) &&
      (cKey.latin.includes(qKey.latin) ||
        cKey.phonetic.includes(qKey.phonetic) ||
        (qKey.skeleton.length >= 4 && cKey.skeleton.includes(qKey.skeleton)))
    );
  });

  if (forwardMatches.length > 1) {
    return {
      matches: forwardMatches,
      needsDisambiguation: true,
    };
  }

  if (forwardMatches.length === 1) {
    return {
      exact: forwardMatches[0],
      matches: forwardMatches,
      needsDisambiguation: false,
    };
  }

  const exactMatch = customers.find((c) => {
    const cKey = normalizeCustomerLookupKey(c.name);
    return cKey.latin === qKey.latin || cKey.phonetic === qKey.phonetic;
  });
  if (exactMatch) {
    return { exact: exactMatch, matches: [exactMatch], needsDisambiguation: false };
  }

  const reverseMatches = customers.filter((c) => {
    const cKey = normalizeCustomerLookupKey(c.name);
    return (
      Boolean(cKey.latin) &&
      (qKey.latin.includes(cKey.latin) ||
        qKey.phonetic.includes(cKey.phonetic))
    );
  });

  if (reverseMatches.length === 1) {
    return {
      exact: reverseMatches[0],
      matches: reverseMatches,
      needsDisambiguation: false,
    };
  }

  return {
    matches: reverseMatches,
    needsDisambiguation: reverseMatches.length > 1,
  };
}

/**
 * Hands-free confirmation/undo command classifier for F3 voice loop.
 */
export function parseConfirmationCommand(transcript: string): ConfirmationCommand {
  const normalized = normalizeIndianNumbers(transcript).toLowerCase().trim();
  if (!normalized) return "fix";

  // Price/qty edit phrases always stay "fix"
  if (/\d+\s+(?:nahi|badal|kar\s*do)/i.test(normalized)) {
    return "fix";
  }

  if (
    /\b(undo|wapas\s*karo|wapas|pichla|revert|cancel|galat\s*hai)\b/i.test(
      normalized
    )
  ) {
    return "undo";
  }

  if (
    /^(?:haan|han|ha|yes|ok|okay|sahi\s*hai|theek\s*hai|thik\s*hai|bhej\s*do|bhejo|confirm|lock\s*karo|done)(?:\s+(?:bhej\s*do|kar\s*do|ji|hai|sir))?[!.]*$/i.test(
      normalized
    ) ||
    /\b(sahi\s*hai|theek\s*hai|thik\s*hai|bhej\s*do|confirm|haan\s+bhej\s*do)\b/i.test(normalized)
  ) {
    return "confirm";
  }

  return "fix";
}
