import type { ConfirmationCommand, CustomerRecord } from "../types";
import {
  normalizeDevanagariInput,
  titleCaseCustomer,
  transliterateIndicToLatin,
} from "./indic";
import { normalizeIndianNumbers } from "./numbers";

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

export interface CustomerDisambiguationResult {
  exact?: CustomerRecord;
  matches: CustomerRecord[];
  needsDisambiguation: boolean;
}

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

  // 6. Voice/text Udhaar reminder trigger:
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
): CustomerDisambiguationResult {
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
