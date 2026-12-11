import { getConfiguredApiKey } from "./env";
import type { BillItem, TargetLanguage } from "./types";

export interface TranslateBridgeRequest {
  items: BillItem[];
  notes?: string;
  sourceLang?: TargetLanguage | string;
  targetLang: TargetLanguage;
}

export interface TranslatedBillItem extends BillItem {
  translatedName: string;
  translatedUnit: string;
}

export interface TranslateBridgeResult {
  targetLang: TargetLanguage;
  mode: "cloud" | "local-zero-key";
  items: TranslatedBillItem[];
  notes?: string;
  translatedNotes?: string;
}

type LangDictionary = Record<TargetLanguage, string>;

/**
 * Deterministic pan-India contractor trade glossary covering paint, electrical,
 * plumbing, hardware, waterproofing, and labour across EN / HI / MR / KN / TA.
 */
const TRADE_GLOSSARY: Array<[RegExp, LangDictionary]> = [
  [
    /asian\s*paints?\s*royale/i,
    {
      en: "Asian Paints Royale",
      hi: "एशियन पेंट्स रॉयल",
      mr: "एशियन पेंट्स रॉयल",
      kn: "ಏಷ್ಯನ್ ಪೇಂಟ್ಸ್ ರಾಯಲ್",
      ta: "ஏசியன் பெயிண்ட்ஸ் ராயல்",
    },
  ],
  [
    /\broyale\b/i,
    {
      en: "Royale Paint",
      hi: "रॉयल पेंट",
      mr: "रॉयल पेंट",
      kn: "ರಾಯಲ್ ಪೇಂಟ್",
      ta: "ராயல் பெயிண்ட்",
    },
  ],
  [
    /\bputty\b.*\bprimer\b/i,
    {
      en: "Putty & Primer",
      hi: "पुट्टी और प्राइमर",
      mr: "पुट्टी आणि प्रायमर",
      kn: "ಪುಟ್ಟಿ ಮತ್ತು ಪ್ರೈಮರ್",
      ta: "புட்டி மற்றும் பிரைமர்",
    },
  ],
  [
    /\bbirla\s*putty\b/i,
    {
      en: "Birla Putty",
      hi: "बिरला पुट्टी",
      mr: "बिरला पुट्टी",
      kn: "ಬಿರ್ಲಾ ಪುಟ್ಟಿ",
      ta: "பிர்லா புட்டி",
    },
  ],
  [
    /\bputty\b/i,
    {
      en: "Wall Putty",
      hi: "वॉल पुट्टी",
      mr: "वॉल पुट्टी",
      kn: "ವಾಲ್ ಪುಟ್ಟಿ",
      ta: "வால் புட்டி",
    },
  ],
  [
    /\bprimer\b/i,
    {
      en: "Primer",
      hi: "प्राइमर",
      mr: "प्रायमर",
      kn: "ಪ್ರೈಮರ್",
      ta: "பிரைமர்",
    },
  ],
  [
    /\bpainter\s*labou?r\b/i,
    {
      en: "Painter Labour",
      hi: "पेंटर मजदूरी / लेबर",
      mr: "पेंटर मजुरी / लेबर",
      kn: "ಪೇಂಟರ್ ಕೂಲಿ",
      ta: "பெயிண்டர் கூலி",
    },
  ],
  [
    /\blabou?r\b/i,
    {
      en: "Labour Charges",
      hi: "मजदूरी / लेबर",
      mr: "मजुरी / कामगार",
      kn: "ಕೂಲಿ ವೆಚ್ಚ",
      ta: "தொழிலாளர் கூலி",
    },
  ],
  [
    /\bfinolex\s*wire\b/i,
    {
      en: "Finolex Wire",
      hi: "फिनोलेक्स वायर",
      mr: "फिनोलेक्स वायर",
      kn: "ಫಿನೊಲೆಕ್ಸ್ ವೈರ್",
      ta: "பினோலெக்ஸ் வயர்",
    },
  ],
  [
    /\bwire\b/i,
    {
      en: "Electrical Wire",
      hi: "बिजली वायर",
      mr: "इलेक्ट्रिक वायर",
      kn: "ವಿದ್ಯುತ್ ತಂತಿ",
      ta: "மின் கம்பி",
    },
  ],
  [
    /\banchor\s*switches?\b/i,
    {
      en: "Anchor Switches",
      hi: "एंकर स्विच",
      mr: "अँकर स्विचेस",
      kn: "ಆಂಕರ್ ಸ್ವಿಚ್‌ಗಳು",
      ta: "ஆங்கர் சுவிட்சுகள்",
    },
  ],
  [
    /\bswitch(?:es)?\b/i,
    {
      en: "Switches",
      hi: "स्विच",
      mr: "स्विचेस",
      kn: "ಸ್ವಿಚ್‌ಗಳು",
      ta: "சுவிட்சுகள்",
    },
  ],
  [
    /\bastral\s*cpvc\s*pipe\b/i,
    {
      en: "Astral CPVC Pipe",
      hi: "एस्ट्रल सीपीवीसी पाइप",
      mr: "अ‍ॅस्ट्रल सीपीव्हीसी पाइप",
      kn: "ಆಸ್ಟ್ರಲ್ ಸಿಪಿವಿಸಿ ಪೈಪ್",
      ta: "ஆஸ்ட்ரல் சிபிவிசி பைப்",
    },
  ],
  [
    /\bjaquar\s*wall\s*mixer\b/i,
    {
      en: "Jaquar Wall Mixer",
      hi: "जगुआर वॉल मिक्सर",
      mr: "जॅक्वार वॉल मिक्सर",
      kn: "ಜಾಕ್ವಾರ್ ವಾಲ್ ಮಿಕ್ಸರ್",
      ta: "ஜாகுவார் வால் மிக்சர்",
    },
  ],
  [
    /\bwall\s*mixer\b/i,
    {
      en: "Wall Mixer",
      hi: "वॉल मिक्सर",
      mr: "वॉल मिक्सर",
      kn: "ವಾಲ್ ಮಿಕ್ಸರ್",
      ta: "வால் மிக்சர்",
    },
  ],
  [
    /\bpvc\s*pipe\b/i,
    {
      en: "PVC Pipe",
      hi: "पीवीसी पाइप",
      mr: "पीव्हीसी पाइप",
      kn: "ಪಿವಿಸಿ ಪೈಪ್",
      ta: "பிவிசி பைப்",
    },
  ],
  [
    /\bdr\.?\s*fixit\b/i,
    {
      en: "Dr. Fixit Waterproofing",
      hi: "डॉ. फिक्सिट वॉटरप्रूफिंग",
      mr: "डॉ. फिक्सिट वॉटरप्रूफिंग",
      kn: "ಡಾ. ಫಿಕ್ಸಿಟ್ ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್",
      ta: "டாக்டர் பிக்சிட் வாட்டர்ப்ரூபிங்",
    },
  ],
  [
    /\bwaterproofing\b/i,
    {
      en: "Waterproofing",
      hi: "वॉटरप्रूफिंग",
      mr: "वॉटरप्रूफिंग",
      kn: "ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್",
      ta: "வாட்டர்ப்ரூபிங்",
    },
  ],
  [
    /\bultratech\s*cement\b/i,
    {
      en: "Ultratech Cement",
      hi: "अल्ट्राटेक सीमेंट",
      mr: "अल्ट्राटेक सिमेंट",
      kn: "ಅಲ್ಟ್ರಾಟೆಕ್ ಸಿಮೆಂಟ್",
      ta: "அல்ட்ராடெக் சிமெண்ட்",
    },
  ],
  [
    /\bcement\b/i,
    {
      en: "Cement",
      hi: "सीमेंट",
      mr: "सिमेंट",
      kn: "ಸಿಮೆಂಟ್",
      ta: "சிமெண்ட்",
    },
  ],
  [
    /\bsand\b/i,
    {
      en: "Sand",
      hi: "रेत / बालू",
      mr: "वाळू",
      kn: "ಮರಳು",
      ta: "மணல்",
    },
  ],
  [
    /\bpaint\b/i,
    {
      en: "Paint",
      hi: "पेंट",
      mr: "पेंट",
      kn: "ಪೇಂಟ್",
      ta: "பெயிண்ட்",
    },
  ],
];

const WORD_GLOSSARY: Record<string, LangDictionary> = {
  asian: { en: "Asian", hi: "एशियन", mr: "एशियन", kn: "ಏಷ್ಯನ್", ta: "ஏசியன்" },
  paints: { en: "Paints", hi: "पेंट्स", mr: "पेंट्स", kn: "ಪೇಂಟ್ಸ್", ta: "பெயிண்ட்ஸ்" },
  royale: { en: "Royale", hi: "रॉयल", mr: "रॉयल", kn: "ರಾಯಲ್", ta: "ராயல்" },
  birla: { en: "Birla", hi: "बिरला", mr: "बिरला", kn: "ಬಿರ್ಲಾ", ta: "பிர்லா" },
  putty: { en: "Putty", hi: "पुट्टी", mr: "पुट्टी", kn: "ಪುಟ್ಟಿ", ta: "புட்டி" },
  primer: { en: "Primer", hi: "प्राइमर", mr: "प्रायमर", kn: "ಪ್ರೈಮರ್", ta: "பிரைமர்" },
  paint: { en: "Paint", hi: "पेंट", mr: "पेंट", kn: "ಪೇಂಟ್", ta: "பெயிண்ட்" },
  painter: { en: "Painter", hi: "पेंटर", mr: "पेंटर", kn: "ಪೇಂಟರ್", ta: "பெயிண்டர்" },
  plumbing: { en: "Plumbing", hi: "प्लंबिंग", mr: "प्लंबिंग", kn: "ಪ್ಲಂಬಿಂಗ್", ta: "பிளம்பிಂಗ್" },
  labour: { en: "Labour", hi: "मजदूरी", mr: "मजुरी", kn: "ಕೂಲಿ", ta: "கூலி" },
  labor: { en: "Labour", hi: "मजदूरी", mr: "मजुरी", kn: "ಕೂಲಿ", ta: "கூலி" },
  finolex: { en: "Finolex", hi: "फिनोलेक्स", mr: "फिनोलेक्स", kn: "ಫಿನೊಲೆಕ್ಸ್", ta: "பினோலெக்ஸ்" },
  wire: { en: "Wire", hi: "वायर", mr: "वायर", kn: "ವೈರ್", ta: "வயர்" },
  cable: { en: "Cable", hi: "केबल", mr: "केबल", kn: "ಕೇಬಲ್", ta: "கேபிள்" },
  copper: { en: "Copper", hi: "कॉपर", mr: "कॉपर", kn: "ತಾಮ್ರ", ta: "காப்பர்" },
  anchor: { en: "Anchor", hi: "एंकर", mr: "अँकर", kn: "ಆಂಕರ್", ta: "ஆங்கர்" },
  switches: { en: "Switches", hi: "स्विच", mr: "स्विचेस", kn: "ಸ್ವಿಚ್‌ಗಳು", ta: "சுவிட்சுகள்" },
  switch: { en: "Switch", hi: "स्विच", mr: "स्विच", kn: "ಸ್ವಿಚ್", ta: "சுவிட்ச்" },
  socket: { en: "Socket", hi: "सॉकेट", mr: "सॉकेट", kn: "ಸಾಕೆಟ್", ta: "சாக்கெட்" },
  mcb: { en: "MCB", hi: "एमसीबी", mr: "एमसीबी", kn: "ಎಂಸಿಬಿ", ta: "எம்சிபி" },
  box: { en: "Box", hi: "बॉक्स", mr: "बॉक्स", kn: "ಬಾಕ್ಸ್", ta: "பாக்ஸ்" },
  board: { en: "Board", hi: "बोर्ड", mr: "बोर्ड", kn: "ಬೋರ್ಡ್", ta: "போர்டு" },
  boards: { en: "Boards", hi: "बोर्ड", mr: "बोर्ड", kn: "ಬೋರ್ಡ್‌ಗಳು", ta: "போர்டுகள்" },
  circuit: { en: "Circuit", hi: "सर्किट", mr: "सर्किट", kn: "ಸರ್ಕ್ಯೂಟ್", ta: "சர்க்யூட்" },
  astral: { en: "Astral", hi: "एस्ट्रल", mr: "अ‍ॅस्ट्रल", kn: "ಆಸ್ಟ್ರಲ್", ta: "ஆஸ்ட்ரல்" },
  cpvc: { en: "CPVC", hi: "सीपीवीसी", mr: "सीपीव्हीसी", kn: "ಸಿಪಿವಿಸಿ", ta: "சிபிவிசி" },
  pvc: { en: "PVC", hi: "पीवीसी", mr: "पीव्हीसी", kn: "ಪಿವಿಸಿ", ta: "பிவிசி" },
  pipe: { en: "Pipe", hi: "पाइप", mr: "पाइप", kn: "ಪೈಪ್", ta: "பைப்" },
  pipes: { en: "Pipes", hi: "पाइप", mr: "पाइप्स", kn: "ಪೈಪ್‌ಗಳು", ta: "பைப்" },
  jaquar: { en: "Jaquar", hi: "जगुआर", mr: "जॅक्वार", kn: "ಜಾಕ್ವಾರ್", ta: "ஜாகுவார்" },
  wall: { en: "Wall", hi: "वॉल", mr: "वॉल", kn: "ವಾಲ್", ta: "வால்" },
  mixer: { en: "Mixer", hi: "मिक्सर", mr: "मिक्सर", kn: "ಮಿಕ್ಸರ್", ta: "மிக்சர்" },
  bathroom: { en: "Bathroom", hi: "बाथरूम", mr: "बाथरूम", kn: "ಬಾತ್ರೂಮ್", ta: "பாத்ரூம்" },
  kitchen: { en: "Kitchen", hi: "किचन", mr: "किचन", kn: "ಅಡುಗೆಮನೆ", ta: "சமையலறை" },
  waterproofing: { en: "Waterproofing", hi: "वॉटरप्रूफिंग", mr: "वॉटरप्रूफिंग", kn: "ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್", ta: "வாட்டர்ப்ரூபிங்" },
  ultratech: { en: "Ultratech", hi: "अल्ट्राटेक", mr: "अल्ट्राटेक", kn: "ಅಲ್ಟ್ರಾಟೆಕ್", ta: "அல்ட்ராடெக்" },
  cement: { en: "Cement", hi: "सीमेंट", mr: "सिमेंट", kn: "ಸಿಮೆಂಟ್", ta: "சிமெண்ட்" },
  sand: { en: "Sand", hi: "रेत", mr: "वाळू", kn: "ಮರಳು", ta: "மணல்" },
  brush: { en: "Brush", hi: "ब्रश", mr: "ब्रश", kn: "ಬ್ರಷ್", ta: "பிரஷ்" },
  roller: { en: "Roller", hi: "रोलर", mr: "रोलर", kn: "ರೋಲರ್", ta: "ரோலர்" },
  extra: { en: "Extra", hi: "अतिरिक्त", mr: "जादा", kn: "ಹೆಚ್ಚುವರಿ", ta: "கூடுதல்" },
  bucket: { en: "Bucket", hi: "बाल्टी", mr: "बादली", kn: "ಬಕೆಟ್", ta: "பக்கெட்" },
  neon: { en: "Neon", hi: "नियॉन", mr: "निऑन", kn: "ನಿಯಾನ್", ta: "நியான்" },
  special: { en: "Special", hi: "स्पेशल", mr: "स्पेशल", kn: "ವಿಶೇಷ", ta: "சிறப்பு" },
  tap: { en: "Tap", hi: "नल", mr: "नळ", kn: "ನಲ್ಲಿ", ta: "குழாய்" },
  valve: { en: "Valve", hi: "वाल्व", mr: "व्हॉल्व्ह", kn: "ವಾಲ್ವ್", ta: "வால்வு" },
  elbow: { en: "Elbow", hi: "एल्बो", mr: "एल्बो", kn: "ಎಲ್ಬೋ", ta: "எல்போ" },
  tile: { en: "Tile", hi: "टाइल", mr: "टाइल", kn: "ಟೈಲ್", ta: "டைல்" },
  tiles: { en: "Tiles", hi: "टाइल्स", mr: "टाइल्स", kn: "ಟೈಲ್ಸ್", ta: "டைல்ஸ்" },
  adhesive: { en: "Adhesive", hi: "एडहेसिव", mr: "ॲडहेसिव्ह", kn: "ಅಂಟು", ta: "பசை" },
  aur: { en: "&", hi: "और", mr: "आणि", kn: "ಮತ್ತು", ta: "மற்றும்" },
};

const UNIT_GLOSSARY: Record<string, LangDictionary> = {
  bucket: {
    en: "bucket",
    hi: "बाल्टी",
    mr: "बादली",
    kn: "ಬಕೆಟ್",
    ta: "பக்கெட்",
  },
  coil: {
    en: "coil",
    hi: "कॉइल",
    mr: "कॉइल",
    kn: "ಕಾಯಿಲ್",
    ta: "காயில்",
  },
  peti: {
    en: "peti",
    hi: "पेटी",
    mr: "पेटी",
    kn: "ಪೆಟ್ಟಿಗೆ",
    ta: "பெட்டி",
  },
  dabba: {
    en: "dabba",
    hi: "डब्बा",
    mr: "डबा",
    kn: "ಡಬ್ಬಿ",
    ta: "டப்பா",
  },
  bag: {
    en: "bag",
    hi: "बोरी",
    mr: "गोणी",
    kn: "ಚೀಲ",
    ta: "மூட்டை",
  },
  piece: {
    en: "piece",
    hi: "पीस",
    mr: "नग",
    kn: "ಪೀಸ್",
    ta: "துண்டு",
  },
  day: {
    en: "day",
    hi: "दिन",
    mr: "दिवस",
    kn: "ದಿನ",
    ta: "நாள்",
  },
  din: {
    en: "day",
    hi: "दिन",
    mr: "दिवस",
    kn: "ದಿನ",
    ta: "நாள்",
  },
  job: {
    en: "job",
    hi: "काम",
    mr: "काम",
    kn: "ಕೆಲಸ",
    ta: "வேலை",
  },
  sqft: {
    en: "sqft",
    hi: "वर्ग फुट",
    mr: "चौरस फूट",
    kn: "ಚದರ ಅಡಿ",
    ta: "சதுர அடி",
  },
  kg: {
    en: "kg",
    hi: "किलो",
    mr: "किलो",
    kn: "ಕೆ.ಜಿ.",
    ta: "கிலோ",
  },
  litre: {
    en: "litre",
    hi: "लीटर",
    mr: "लिटर",
    kn: "ಲೀಟರ್",
    ta: "லிட்டர்",
  },
};

function translateWordsOffline(text: string, targetLang: TargetLanguage): string | null {
  if (targetLang === "en") return text;
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  let hitCount = 0;
  const mapped = tokens.map((tok) => {
    const clean = tok.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, "");
    if (!clean) return tok;
    if (clean in WORD_GLOSSARY) {
      hitCount += 1;
      return WORD_GLOSSARY[clean][targetLang] || tok;
    }
    return tok;
  });

  if (hitCount === 0) return null;
  return mapped.join(" ");
}

function translateOfflineLabel(text: string, targetLang: TargetLanguage): string | null {
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  for (const [pattern, dict] of TRADE_GLOSSARY) {
    if (pattern.test(text)) {
      const m = text.match(pattern);
      const matchedWords = m?.[0]?.trim().split(/\s+/).filter(Boolean).length || 0;
      // Only return whole-phrase dictionary entry when it covers the full item or it's a single-word item
      if (matchedWords >= wordCount || wordCount <= 2) {
        if (matchedWords >= wordCount) {
          return dict[targetLang] || text;
        }
      }
    }
  }
  const composed = translateWordsOffline(text, targetLang);
  if (composed) return composed;
  for (const [pattern, dict] of TRADE_GLOSSARY) {
    if (pattern.test(text)) {
      return dict[targetLang] || text;
    }
  }
  return null;
}

export function translateUnitOffline(
  unit: string,
  targetLang: TargetLanguage
): string {
  const key = (unit || "unit").toLowerCase().trim();
  return UNIT_GLOSSARY[key]?.[targetLang] || unit;
}

const VALID_TARGET_LANGS = new Set<TargetLanguage>(["en", "hi", "mr", "kn", "ta"]);

export function normalizeTargetLanguage(raw?: string | null): TargetLanguage {
  const lower = String(raw || "en").toLowerCase().split("-")[0] as TargetLanguage;
  return VALID_TARGET_LANGS.has(lower) ? lower : "en";
}

async function translateUnknownStringsWithGemini(
  texts: string[],
  targetLang: TargetLanguage,
  apiKey: string
): Promise<string[] | null> {
  if (texts.length === 0) return [];
  const langNames: Record<TargetLanguage, string> = {
    en: "English",
    hi: "Hindi (Devanagari)",
    mr: "Marathi (Devanagari)",
    kn: "Kannada",
    ta: "Tamil",
  };
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Translate only these Indian hardware/construction item names/notes into ${langNames[targetLang]}. Return ONLY a JSON array of strings in exact order, keeping brand names accurate and NEVER modifying numbers:\n${JSON.stringify(texts)}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== texts.length) return null;
    return parsed.map((v, i) => (typeof v === "string" && v.trim() ? v.trim() : texts[i]));
  } catch {
    return null;
  }
}

/**
 * Asymmetric Buyer-Seller Language Bridge (AB2).
 * Translates descriptive names & notes while keeping numeric qty, rate, GST,
 * and paise subtotals strictly locked in TypeScript.
 */
export async function translateBillContent(
  input: TranslateBridgeRequest
): Promise<TranslateBridgeResult> {
  const targetLang = normalizeTargetLanguage(input.targetLang);
  const items = Array.isArray(input.items) ? input.items : [];

  const offlineNames: Array<string | null> = items.map((it) =>
    translateOfflineLabel(it.name, targetLang)
  );

  const missingIndices: number[] = [];
  const missingTexts: string[] = [];

  offlineNames.forEach((val, idx) => {
    if (!val && targetLang !== "en") {
      missingIndices.push(idx);
      missingTexts.push(items[idx].name);
    }
  });

  if (input.notes && input.notes.trim() && targetLang !== "en") {
    missingTexts.push(input.notes.trim());
  }

  let usedCloud = false;
  let cloudTranslations: string[] | null = null;
  const geminiKey = getConfiguredApiKey("GEMINI_API_KEY");

  if (geminiKey && missingTexts.length > 0) {
    cloudTranslations = await translateUnknownStringsWithGemini(
      missingTexts,
      targetLang,
      geminiKey
    );
    if (cloudTranslations) {
      usedCloud = true;
    }
  }

  const translatedItems: TranslatedBillItem[] = items.map((item, idx) => {
    let translatedName =
      targetLang === "en" ? item.name : offlineNames[idx] || item.name;
    if (cloudTranslations) {
      const missingPos = missingIndices.indexOf(idx);
      if (missingPos !== -1 && cloudTranslations[missingPos]) {
        translatedName = cloudTranslations[missingPos];
      }
    }

    return {
      ...item,
      // Numeric lock: preserve qty, rate, ratePaise, subtotal, subtotalPaise untouched
      qty: item.qty,
      rate: item.rate,
      ratePaise: item.ratePaise,
      subtotal: item.subtotal,
      subtotalPaise: item.subtotalPaise,
      translatedName,
      translatedUnit: translateUnitOffline(item.unit, targetLang),
    };
  });

  let translatedNotes = input.notes;
  if (input.notes && input.notes.trim()) {
    if (cloudTranslations && cloudTranslations.length > missingIndices.length) {
      translatedNotes = cloudTranslations[cloudTranslations.length - 1];
    } else if (targetLang === "hi") {
      translatedNotes =
        translateOfflineLabel(input.notes, "hi") ||
        `${input.notes.trim()} (अनुमान 7 दिनों के लिए वैध)`;
    } else if (targetLang === "mr") {
      translatedNotes =
        translateOfflineLabel(input.notes, "mr") ||
        `${input.notes.trim()} (अंदाजपत्रक 7 दिवसांसाठी वैध)`;
    }
  }

  return {
    targetLang,
    mode: usedCloud ? "cloud" : "local-zero-key",
    items: translatedItems,
    notes: input.notes,
    translatedNotes,
  };
}

export interface BilingualBillLabels {
  lang: TargetLanguage;
  languageName: string;
  estimateNative: string;
  invoiceNative: string;
  estimateHeader: string;
  invoiceHeader: string;
  customerNative: string;
  colItemNative: string;
  colQtyNative: string;
  colRateNative: string;
  colAmountNative: string;
  subtotalNative: string;
  gstNative: string;
  grandTotalNative: string;
  advanceNative: string;
  paidNative: string;
  balanceDueNative: string;
  payableNowNative: string;
  estimateValidityNative: string;
}

const BILINGUAL_LABEL_PACKS: Record<TargetLanguage, BilingualBillLabels> = {
  en: {
    lang: "en",
    languageName: "English",
    estimateNative: "",
    invoiceNative: "",
    estimateHeader: "ESTIMATE",
    invoiceHeader: "INVOICE",
    customerNative: "",
    colItemNative: "",
    colQtyNative: "",
    colRateNative: "",
    colAmountNative: "",
    subtotalNative: "",
    gstNative: "",
    grandTotalNative: "",
    advanceNative: "",
    paidNative: "",
    balanceDueNative: "",
    payableNowNative: "",
    estimateValidityNative: "",
  },
  hi: {
    lang: "hi",
    languageName: "हिन्दी (Hindi)",
    estimateNative: "अनुमान",
    invoiceNative: "पक्का बिल",
    estimateHeader: "Estimate / अनुमान",
    invoiceHeader: "Invoice / पक्का बिल",
    customerNative: "ग्राहक",
    colItemNative: "सामान",
    colQtyNative: "मात्रा",
    colRateNative: "दर",
    colAmountNative: "राशि",
    subtotalNative: "जोड़",
    gstNative: "जीएसटी",
    grandTotalNative: "कुल राशि",
    advanceNative: "अग्रिम",
    paidNative: "जमा",
    balanceDueNative: "बाकी",
    payableNowNative: "अभी देय",
    estimateValidityNative: "नोट: यह अनुमान 7 दिनों के लिए वैध है। बाजार भाव के अनुसार दर बदल सकती है।",
  },
  mr: {
    lang: "mr",
    languageName: "मराठी (Marathi)",
    estimateNative: "अंदाजपत्रक",
    invoiceNative: "पक्के बिल",
    estimateHeader: "Estimate / अंदाजपत्रक",
    invoiceHeader: "Invoice / पक्के बिल",
    customerNative: "ग्राहक",
    colItemNative: "वस्तू",
    colQtyNative: "प्रमाण",
    colRateNative: "दर",
    colAmountNative: "रक्कम",
    subtotalNative: "उप-एकूण",
    gstNative: "जीएसटी",
    grandTotalNative: "एकूण रक्कम",
    advanceNative: "आगाऊ",
    paidNative: "भरलेले",
    balanceDueNative: "बाकी",
    payableNowNative: "आता देय",
    estimateValidityNative: "टीप: हे अंदाजपत्रक 7 दिवसांसाठी वैध आहे. बाजारभावानुसार दर बदलू शकतात.",
  },
  kn: {
    lang: "kn",
    languageName: "ಕನ್ನಡ (Kannada)",
    estimateNative: "ಅಂದಾಜು ಪಟ್ಟಿ",
    invoiceNative: "ಬಿಲ್",
    estimateHeader: "Estimate / ಅಂದಾಜು ಪಟ್ಟಿ",
    invoiceHeader: "Invoice / ಬಿಲ್",
    customerNative: "ಗ್ರಾಹಕ",
    colItemNative: "ವಸ್ತು",
    colQtyNative: "ಪ್ರಮಾಣ",
    colRateNative: "ದರ",
    colAmountNative: "ಮೊತ್ತ",
    subtotalNative: "ಉಪ-ಒಟ್ಟು",
    gstNative: "ಜಿಎಸ್‌ಟಿ",
    grandTotalNative: "ಒಟ್ಟು ಮೊತ್ತ",
    advanceNative: "ಮುಂಗಡ",
    paidNative: "ಪಾವತಿಸಿದ",
    balanceDueNative: "ಬಾಕಿ",
    payableNowNative: "ಈಗ ಪಾವತಿಸಿ",
    estimateValidityNative: "ಸೂಚನೆ: ಈ ಅಂದಾಜು 7 ದಿನಗಳವರೆಗೆ ಮಾನ್ಯವಾಗಿರುತ್ತದೆ. ಮಾರುಕಟ್ಟೆ ದರಗಳಿಗೆ ಒಳಪಟ್ಟಿರುತ್ತದೆ.",
  },
  ta: {
    lang: "ta",
    languageName: "தமிழ் (Tamil)",
    estimateNative: "மதிப்பீடு",
    invoiceNative: "பில்",
    estimateHeader: "Estimate / மதிப்பீடு",
    invoiceHeader: "Invoice / பில்",
    customerNative: "வாடிக்கையாளர்",
    colItemNative: "பொருள்",
    colQtyNative: "அளவு",
    colRateNative: "விலை",
    colAmountNative: "தொகை",
    subtotalNative: "கூட்டுத்தொகை",
    gstNative: "ஜிஎஸ்டி",
    grandTotalNative: "மொத்த தொகை",
    advanceNative: "முன்பணம்",
    paidNative: "செலுத்தியது",
    balanceDueNative: "பாக்கி",
    payableNowNative: "இப்போது செலுத்தவும்",
    estimateValidityNative: "குறிப்பு: இந்த மதிப்பீடு 7 நாட்களுக்கு செல்லுபடியாகும். சந்தை விலைக்கு உட்பட்டது.",
  },
};

export function getBilingualBillLabels(
  lang: TargetLanguage | string | undefined
): BilingualBillLabels {
  const normalized = normalizeTargetLanguage(lang || "en");
  return BILINGUAL_LABEL_PACKS[normalized];
}

/**
 * Client-side helper invoking POST /api/translate so cloud Gemini translation
 * runs on the server for arbitrary unlisted items, falling back gracefully offline.
 */
export async function translateBillViaApi(
  input: TranslateBridgeRequest
): Promise<TranslateBridgeResult> {
  const targetLang = normalizeTargetLanguage(input.targetLang);
  if (targetLang === "en") {
    return translateBillContent({ ...input, targetLang: "en" });
  }
  try {
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, targetLang }),
    });
    if (res.ok) {
      const data = (await res.json()) as TranslateBridgeResult;
      if (Array.isArray(data?.items)) {
        return data;
      }
    }
  } catch {
    // Offline fallback below
  }
  return translateBillContent({ ...input, targetLang });
}
