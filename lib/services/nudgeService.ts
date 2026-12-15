import { synthesizeSarvamTtsBase64 } from "@/lib/ai/sarvamClient";
import { getConfiguredApiKey } from "@/lib/env";
import { hydrateBillSnapshotIfNeeded } from "@/lib/http/security";
import { formatINRFromPaise, fromPaise } from "@/lib/integrity";
import {
  checkNudgeCooldown,
  getBillRowById,
  LedgerNotFoundError,
  logWhatsAppMessage,
  recordNudgeInLedger,
  updateCustomerPreferredLang,
} from "@/lib/ledgerService";
import { normalizeTargetLanguage } from "@/lib/translateBridge";
import type { Bill, TargetLanguage } from "@/lib/types";

export type NudgeTone = "gentle" | "firm" | "final";

export interface DispatchNudgeInput {
  billId: string;
  tone?: string;
  targetLang?: string;
  langOverridden?: boolean;
  preview?: boolean;
  synthesizeAudio?: boolean;
  force?: boolean;
  billSnapshot?: Bill;
}

export type DispatchNudgeOutcome =
  | {
      cooldownActive: true;
      retryAfterSeconds: number;
    }
  | {
      cooldownActive: false;
      mode: "cloud" | "local-zero-key";
      billId: string;
      tone: NudgeTone;
      targetLang: TargetLanguage;
      amountPaise: number;
      message: string;
      audioBase64: string | null;
      scriptFallback: string | null;
      spokenFallback: string;
      nudgeId: string | null;
      messageRecordId: string | null;
    };

const TARGET_LANG_TO_SARVAM: Record<TargetLanguage, string> = {
  en: "en-IN",
  hi: "hi-IN",
  mr: "mr-IN",
  kn: "kn-IN",
  ta: "ta-IN",
};

export function normalizeNudgeTone(raw?: string): NudgeTone {
  const lower = String(raw || "gentle").trim().toLowerCase();
  return lower === "firm" || lower === "final" ? lower : "gentle";
}

export function buildRegionalNudgeText(
  customerName: string,
  billId: string,
  balanceDuePaise: number,
  tone: NudgeTone,
  lang: TargetLanguage
): string {
  const amt = formatINRFromPaise(balanceDuePaise);
  const shortId = billId.slice(-6).toUpperCase();

  if (lang === "mr") {
    if (tone === "firm") {
      return `नमस्कार ${customerName}, बिल #${shortId} मधील ${amt} बाकी आहेत. कृपया आज UPI ने पेमेंट पूर्ण करा.`;
    }
    if (tone === "final") {
      return `अंतिम स्मरणपत्र: ${customerName}, बिल #${shortId} (${amt}) आज पूर्ण करणे गरजेचे आहे. कृपया त्वरित UPI करा.`;
    }
    return `नमस्कार ${customerName}, आपल्या बिल #${shortId} चे ${amt} बाकी आहेत. वेळ मिळेल तेव्हा UPI करा. धन्यवाद!`;
  }

  if (lang === "kn") {
    if (tone === "firm") {
      return `ನಮಸ್ಕಾರ ${customerName}, ಬಿಲ್ #${shortId} ಬಾಕಿ ${amt} ಇದೆ. ದಯವಿಟ್ಟು ಇಂದೇ UPI ಮೂಲಕ ಪಾವತಿಸಿ.`;
    }
    if (tone === "final") {
      return `ಅಂತಿಮ ಜ್ಞಾಪನೆ: ${customerName}, ಬಿಲ್ #${shortId} (${amt}) ಇಂದೇ UPI ಮೂಲಕ ತಕ್ಷಣ ಪಾವತಿಸಿ.`;
    }
    return `ನಮಸ್ಕಾರ ${customerName}, ಬಿಲ್ #${shortId} ರ ${amt} ಬಾಕಿ ಇದೆ. ಅನುಕೂಲವಾದಾಗ UPI ಮಾಡಿ. ಧನ್ಯವಾದಗಳು!`;
  }

  if (lang === "ta") {
    if (tone === "firm") {
      return `வணக்கம் ${customerName}, பில் #${shortId} நிலுவை ${amt} உள்ளது. தயவுசெய்து இன்றே UPI மூலம் செலுத்தவும்.`;
    }
    if (tone === "final") {
      return `இறுதி நினைவூட்டல்: ${customerName}, பில் #${shortId} (${amt}) தொகையை உடனடியாக UPI மூலம் செலுத்தவும்.`;
    }
    return `வணக்கம் ${customerName}, பில் #${shortId} க்கான ${amt} நிலுவையில் உள்ளது. வசதிப்படும்போது UPI செய்யவும். நன்றி!`;
  }

  if (lang === "en") {
    if (tone === "firm") {
      return `Hello ${customerName}, your invoice #${shortId} balance of ${amt} is overdue. Please settle via UPI today.`;
    }
    if (tone === "final") {
      return `Final Reminder for ${customerName}: please clear ${amt} for bill #${shortId} via UPI immediately.`;
    }
    return `Hi ${customerName}, gentle reminder for ${amt} due on bill #${shortId}. Kindly pay via UPI at your convenience.`;
  }

  if (tone === "firm") {
    return `नमस्ते ${customerName}, बिल #${shortId} के ${amt} काफी दिनों से बाकी हैं। कृपया आज UPI से भुगतान पूरा करें।`;
  }
  if (tone === "final") {
    return `अंतिम रिमाइंडर: ${customerName}, बिल #${shortId} का ${amt} भुगतान आज ज़रूर पूरा करें और UPI स्क्रीनशॉट भेजें।`;
  }
  return `नमस्ते ${customerName}, आपके बिल #${shortId} का ${amt} बकाया है। सुविधा अनुसार UPI कर दीजिए। धन्यवाद!`;
}

export function buildSpokenFallbackText(
  customerName: string,
  billId: string,
  balanceDuePaise: number,
  tone: NudgeTone,
  lang: TargetLanguage,
  localizedText: string
): string {
  const rupees = fromPaise(balanceDuePaise);
  const shortId = billId.slice(-6).toUpperCase();

  if (lang === "kn") {
    if (tone === "firm") {
      return `Namaskara ${customerName}, bill ${shortId} baki ${rupees} rupees ide. Dayavittu inday UPI mulaka pavatisi.`;
    }
    if (tone === "final") {
      return `Antima jnapane: ${customerName}, bill ${shortId}, ${rupees} rupees inday UPI mulaka takshana pavatisi.`;
    }
    return `Namaskara ${customerName}, bill ${shortId} du ${rupees} rupees baki ide. Anukulavadaga UPI madi. Dhanyavadagalu!`;
  }

  if (lang === "ta") {
    if (tone === "firm") {
      return `Vanakkam ${customerName}, bill ${shortId} niluvai ${rupees} rupees ullathu. Dayavuseithu indray UPI moolam seluthavum.`;
    }
    if (tone === "final") {
      return `Iruthi ninaivuttal: ${customerName}, bill ${shortId}, ${rupees} rupees udanadiyaga UPI moolam seluthavum.`;
    }
    return `Vanakkam ${customerName}, bill ${shortId} kkana ${rupees} rupees niluvaiyil ullathu. Vasathippadumpothu UPI seiyavum. Nandri!`;
  }

  if (lang === "mr") {
    if (tone === "firm") {
      return `Namaskar ${customerName}, bill ${shortId} madhil ${rupees} rupees baaki aahet. Krupaya aaj UPI kara.`;
    }
    if (tone === "final") {
      return `Antim smaranpatra: ${customerName}, bill ${shortId}, ${rupees} rupees aaj UPI kara.`;
    }
    return `Namaskar ${customerName}, aaple bill ${shortId} che ${rupees} rupees baaki aahet. Vel milel teva UPI kara.`;
  }

  if (lang === "hi") {
    if (tone === "firm") {
      return `Namaste ${customerName}, bill ${shortId} ke ${rupees} rupees baaki hain. Kripya aaj UPI kar dein.`;
    }
    if (tone === "final") {
      return `Final reminder: ${customerName}, bill ${shortId} ka ${rupees} rupees aaj zaroor clear karein.`;
    }
    return `Namaste ${customerName}, aapke bill ${shortId} ka ${rupees} rupees baaki hai. Suvidha anusar UPI kar dijiye.`;
  }

  return localizedText;
}

async function trySynthesizeVoiceNote(
  text: string,
  targetLang: TargetLanguage
): Promise<string | null> {
  const apiKey = getConfiguredApiKey("SARVAM_API_KEY");
  if (!apiKey) return null;
  return synthesizeSarvamTtsBase64(
    apiKey,
    text,
    TARGET_LANG_TO_SARVAM[targetLang] || "hi-IN"
  );
}

/**
 * Generates or dispatches a multilingual payment reminder nudge, hydrating cold
 * serverless snapshots, enforcing tone cooldowns, and optionally synthesizing
 * a Sarvam cloud voice note.
 */
export async function dispatchPaymentNudge(
  input: DispatchNudgeInput
): Promise<DispatchNudgeOutcome> {
  let bill = getBillRowById(input.billId);
  if (!bill) {
    hydrateBillSnapshotIfNeeded(input.billId, input.billSnapshot);
    bill = getBillRowById(input.billId);
  }
  if (!bill) {
    throw new LedgerNotFoundError("Bill not found.", { billId: input.billId });
  }

  const tone = normalizeNudgeTone(input.tone);

  if (!input.preview && !input.force) {
    const cd = checkNudgeCooldown(bill.id, tone);
    if (cd.cooldownActive) {
      return {
        cooldownActive: true,
        retryAfterSeconds: cd.retryAfterSeconds,
      };
    }
  }

  const resolvedLang = input.targetLang
    ? normalizeTargetLanguage(input.targetLang)
    : bill.customerLangExplicit
      ? normalizeTargetLanguage(bill.customerLang)
      : normalizeTargetLanguage(bill.customerLang || "hi");

  if (input.langOverridden && input.targetLang) {
    updateCustomerPreferredLang(bill.customerId, resolvedLang);
  }

  const amountPaise =
    bill.balanceDuePaise > 0 ? bill.balanceDuePaise : bill.grandTotalPaise;
  const message = buildRegionalNudgeText(
    bill.customerName,
    bill.id,
    amountPaise,
    tone,
    resolvedLang
  );

  const shouldSynthesize = Boolean(input.synthesizeAudio) || !input.preview;
  const audioBase64 = shouldSynthesize
    ? await trySynthesizeVoiceNote(message, resolvedLang)
    : null;
  const mode: "cloud" | "local-zero-key" = audioBase64
    ? "cloud"
    : "local-zero-key";
  const spokenFallback = buildSpokenFallbackText(
    bill.customerName,
    bill.id,
    amountPaise,
    tone,
    resolvedLang,
    message
  );

  const nudgeRecord = input.preview
    ? null
    : recordNudgeInLedger({
        billId: bill.id,
        customerId: bill.customerId,
        tone,
        targetLang: resolvedLang,
        channel: "whatsapp",
        deliveryStatus: "sent",
      });

  const logged = input.preview
    ? null
    : logWhatsAppMessage({
        direction: "outbound",
        phone: bill.customerPhone,
        billId: bill.id,
        deliveryStatus: "sent",
        payload: {
          type: "voice_nudge",
          tone,
          targetLang: resolvedLang,
          amountPaise,
          amountRupees: fromPaise(amountPaise),
          message,
          hasAudio: Boolean(audioBase64),
        },
      });

  return {
    cooldownActive: false,
    mode,
    billId: bill.id,
    tone,
    targetLang: resolvedLang,
    amountPaise,
    message,
    audioBase64,
    scriptFallback: audioBase64 ? null : message,
    spokenFallback,
    nudgeId: nudgeRecord?.id ?? null,
    messageRecordId: logged?.record.id ?? null,
  };
}
