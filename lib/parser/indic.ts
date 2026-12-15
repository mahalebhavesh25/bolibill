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

/**
 * Formats an extracted customer name in title case while keeping honorific "ji" lowercase.
 */
export function titleCaseCustomer(raw: string): string {
  const words = raw.trim().split(/\s+/);
  return words
    .map((w, idx) => {
      if (idx > 0 && w.toLowerCase() === "ji") return "ji";
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}
