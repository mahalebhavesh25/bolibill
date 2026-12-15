import { normalizeDevanagariInput } from "./indic";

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

export const UNIT_PATTERN: string = Object.keys(UNIT_ALIASES)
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

export function normalizeUnit(rawUnit?: string): string {
  if (!rawUnit) return "unit";
  const key = rawUnit.toLowerCase().replace(/\s+/g, " ").trim();
  return UNIT_ALIASES[key] || key;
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
  text = text.replace(fracBaseRegex, (match, frac: string, base: string, scale?: string) => {
    const baseVal = parseBase(base);
    if (Number.isNaN(baseVal)) return match;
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
    (_match, frac: string, scale: string) => {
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
  text = text.replace(baseScaleRegex, (match, base: string, scale: string) => {
    const baseVal = parseBase(base);
    if (Number.isNaN(baseVal)) return match;
    return String(Math.round(baseVal * scaleMultiplier(scale)));
  });

  // 4. "pachas percent" / "50 percent" -> "50%"
  const pctRegex = new RegExp(`\\b(${baseToken})\\s+(?:percent|pratishat|%)`, "gi");
  text = text.replace(pctRegex, (match, base: string) => {
    const baseVal = parseBase(base);
    if (Number.isNaN(baseVal)) return match;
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
