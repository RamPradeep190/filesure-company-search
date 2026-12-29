import { describe, expect, it } from "vitest";
import {
  buildCompanySearchKeys,
  canonicalizeLegalSuffix,
  normalizeCin,
  normalizeCompanyName,
  normalizeWhitespace,
  sanitizeToWords,
} from "../lib/search/index.ts";
import type { CompanyDisplay } from "../types/index.ts";

describe("Reusable normalization helpers (Phase 3)", () => {
  it("normalizes whitespace across spaces, tabs, and newlines", () => {
    expect(normalizeWhitespace("  Sahyadriya   Logistics\t\nIndia  ")).toBe(
      "Sahyadriya Logistics India",
    );
    expect(normalizeWhitespace("   \t\n  ")).toBe("");
  });

  it("canonicalizes formatted and lowercase CIN inputs", () => {
    expect(normalizeCin("  u91543-wb-1991 ptc 100411  ")).toBe(
      "U91543WB1991PTC100411",
    );
    expect(normalizeCin("U61825/MH_1991.PTC 101233")).toBe(
      "U61825MH1991PTC101233",
    );
  });

  it("equates Pvt Ltd, Pvt. Ltd., Private Ltd, and Private Limited variants", () => {
    const variants = [
      "Bluepeak Chemicals Private Limited",
      "Bluepeak Chemicals Pvt Ltd",
      "Bluepeak Chemicals Pvt. Ltd.",
      "Bluepeak Chemicals Pvt Limited",
      "Bluepeak Chemicals Private Ltd.",
    ];

    for (const variant of variants) {
      const parts = normalizeCompanyName(variant);
      expect(parts.normalized, variant).toBe("bluepeak chemicals private limited");
      expect(parts.core, variant).toBe("bluepeak chemicals");
      expect(parts.coreTokens, variant).toEqual(["bluepeak", "chemicals"]);
      expect(parts.hasIndiaModifier, variant).toBe(false);
      expect(parts.hasParenIndia, variant).toBe(false);
    }
  });

  it("equates Ltd, Ltd., and Limited suffixes for public companies", () => {
    expect(normalizeCompanyName("Girnar Infra Ltd.").normalized).toBe(
      "girnar infra limited",
    );
    expect(normalizeCompanyName("Girnar Infra Ltd").core).toBe("girnar infra");
    expect(canonicalizeLegalSuffix("girnar infra ltd")).toBe(
      "girnar infra limited",
    );
  });

  it("handles India and parenthesized (India) modifiers consistently", () => {
    const paren = normalizeCompanyName("Lotusfield Chemicals (India) Limited");
    expect(paren.normalized).toBe("lotusfield chemicals india limited");
    expect(paren.core).toBe("lotusfield chemicals");
    expect(paren.coreTokens).toEqual(["lotusfield", "chemicals"]);
    expect(paren.hasIndiaModifier).toBe(true);
    expect(paren.hasParenIndia).toBe(true);

    const spacedParen = normalizeCompanyName("Jaldhara Infra ( India ) Pvt. Ltd.");
    expect(spacedParen.core).toBe("jaldhara infra");
    expect(spacedParen.hasIndiaModifier).toBe(true);
    expect(spacedParen.hasParenIndia).toBe(true);

    const plainIndia = normalizeCompanyName("Quillon Agro India Private Limited");
    expect(plainIndia.core).toBe("quillon agro");
    expect(plainIndia.hasIndiaModifier).toBe(true);
    expect(plainIndia.hasParenIndia).toBe(false);
  });

  it("handles legal-suffix-only, symbols-only, emoji, and injection-like text safely", () => {
    expect(normalizeCompanyName("Private Limited").coreTokens).toEqual([]);
    expect(normalizeCompanyName("India").hasIndiaModifier).toBe(true);
    expect(normalizeCompanyName("India").coreTokens).toEqual([]);

    expect(sanitizeToWords("!!!@@@###$$$")).toBe("");
    expect(normalizeCompanyName("!!!@@@###$$$")).toEqual({
      normalized: "",
      core: "",
      coreTokens: [],
      hasIndiaModifier: false,
      hasParenIndia: false,
    });

    expect(normalizeCompanyName("🏢 Bluepeak Chemicals").coreTokens).toEqual([
      "bluepeak",
      "chemicals",
    ]);

    expect(normalizeCompanyName("(India)+.*[a-z]?[").hasIndiaModifier).toBe(true);
    expect(normalizeCompanyName("<script>alert(1)</script>").coreTokens).toEqual([
      "script",
      "alert",
      "1",
      "script",
    ]);
    expect(normalizeCompanyName("' OR 1=1 --").coreTokens).toEqual([
      "or",
      "1",
      "1",
    ]);
  });

  it("builds separate normalized keys without mutating display values", () => {
    const withOld: CompanyDisplay = {
      companyNumber: "U91543WB1991PTC100411",
      name: "Quillon Agro India Private Limited",
      oldName: "Everline Foods Pvt Ltd",
      state: "West Bengal",
      incorporated: "1991-10-04",
      status: "Active",
      paidUpCapitalInr: 47400000,
    };

    const keys = buildCompanySearchKeys(withOld);
    expect(keys).toEqual({
      cinNormalized: "U91543WB1991PTC100411",
      nameNormalized: "quillon agro india private limited",
      nameCore: "quillon agro",
      nameCoreTokens: ["quillon", "agro"],
      nameHasIndiaModifier: true,
      nameHasParenIndia: false,
      oldNameNormalized: "everline foods private limited",
      oldNameCore: "everline foods",
      oldNameCoreTokens: ["everline", "foods"],
    });
    expect(withOld.oldName).toBe("Everline Foods Pvt Ltd");

    const withoutOld: CompanyDisplay = {
      ...withOld,
      companyNumber: "U61825MH1991PTC101233",
      name: "Bluepeak Chemicals Private Limited",
      oldName: null,
    };
    const emptyOldKeys = buildCompanySearchKeys(withoutOld);
    expect(emptyOldKeys.oldNameNormalized).toBeNull();
    expect(emptyOldKeys.oldNameCore).toBeNull();
    expect(emptyOldKeys.oldNameCoreTokens).toEqual([]);
  });
});
