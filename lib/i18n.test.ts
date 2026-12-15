import { describe, expect, it } from "vitest";
import { useIsolatedTestDb } from "@/test/helpers/testDb";
import { getUiStrings, OWNER_LANGUAGE_OPTIONS, UI_TRANSLATIONS } from "./i18n";
import { buildMorningBriefing } from "./ledgerService";
import { buildReadbackText, parseVoiceBill } from "./voiceParser";
import type { TargetLanguage } from "./types";

describe("5-Language UI Dictionary (lib/i18n.ts)", () => {
  useIsolatedTestDb({ prefix: "bolibill-i18n-" });
  const langs: TargetLanguage[] = ["en", "hi", "mr", "kn", "ta"];

  it("provides every UI string key non-empty across all 5 languages", () => {
    const baseKeys = Object.keys(UI_TRANSLATIONS.en).sort();
    for (const lang of langs) {
      const pack = getUiStrings(lang);
      expect(Object.keys(pack).sort()).toEqual(baseKeys);
      for (const k of baseKeys) {
        expect((pack as unknown as Record<string, string>)[k]?.trim().length).toBeGreaterThan(0);
      }
    }
    expect(OWNER_LANGUAGE_OPTIONS.map((o) => o.code)).toEqual(langs);
    expect(UI_TRANSLATIONS.en.morningBriefingBtn).toBe("Daily Briefing");
    expect(UI_TRANSLATIONS.en.morningBriefingBtn).not.toMatch(/aaj ka hisaab/i);
    expect(UI_TRANSLATIONS.en.remindTitle).not.toMatch(/udhaar/i);
    expect(UI_TRANSLATIONS.en.menuClearBills).toBe("Clear All Bills");
  });

  it("generates distinct localized 5s readback scripts across en, hi, mr, kn, and ta", () => {
    const { bill } = parseVoiceBill("Ramesh ji ka bill: Royale 2 bucket 3200 each");
    const mrText = buildReadbackText(bill, "mr");
    const knText = buildReadbackText(bill, "kn");
    const taText = buildReadbackText(bill, "ta");
    const hiText = buildReadbackText(bill, "hi");
    const enText = buildReadbackText(bill, "en");

    expect(mrText).toContain("रुपये");
    expect(knText).toContain("ರೂಪಾಯಿ");
    expect(taText).toContain("ரூபாய்");
    expect(hiText).toContain("rupaye");
    expect(enText).toContain("grand total");
  });

  it("generates Kannada and Tamil morning briefings in addition to Marathi/Hindi/English", () => {
    const kn = buildMorningBriefing("kn");
    const ta = buildMorningBriefing("ta");
    expect(kn.script).toMatch(/ನಮಸ್ಕಾರ/);
    expect(ta.script).toMatch(/வணக்கம்/);
  });
});
