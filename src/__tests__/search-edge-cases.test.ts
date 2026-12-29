import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import benchmarkData from "../../docs/phase-1/benchmark-queries.json";
import { companies } from "../data/index.ts";
import {
  DEFAULT_SEARCH_CONFIG,
  EMPTY_FILTERS,
  STATUS_PRIORITY,
  damerauLevenshtein,
  foldCinOcr,
  searchCompanies,
} from "../lib/search/index.ts";
import type { CompanyState, CompanyStatus } from "../types/index.ts";

describe("Phase 4 regression tests, invariants, and performance", () => {
  it("computes true Damerau-Levenshtein accurately including non-adjacent transpositions", () => {
    expect(damerauLevenshtein("abc", "abc")).toBe(0);
    expect(damerauLevenshtein("ca", "abc")).toBe(2);
    expect(damerauLevenshtein("zpehyrus", "zephyrus")).toBe(1);
    expect(damerauLevenshtein("sayadrya", "sahyadriya")).toBe(2);
    expect(damerauLevenshtein("aarohn", "manthan")).toBe(4);
    expect(damerauLevenshtein("aarohn", "manthan", 2)).toBeGreaterThan(2);
    expect(damerauLevenshtein("sayadrya", "sahyadriya", 2)).toBe(2);
    expect(damerauLevenshtein("101323", "101233", 2)).toBe(1);
  });

  it("folds OCR lookalikes only in canonical 21-char CIN numeric slots", () => {
    // Letter slots (state code MH, entity type PTC) must remain untouched.
    const untouched = foldCinOcr("U61825ML1991PTC101233");
    expect(untouched).toEqual({
      folded: "U61825ML1991PTC101233",
      ocrCorrections: 0,
    });

    // Digit-slot OCR lookalikes (O->0, I/L->1) are counted and folded.
    const folded = foldCinOcr("U61825MHI99LPTCLOL233");
    expect(folded).toEqual({
      folded: "U61825MH1991PTC101233",
      ocrCorrections: 5,
    });

    // Non-21-char strings are returned unchanged.
    const short = foldCinOcr("U61825MHI99L");
    expect(short).toEqual({
      folded: "U61825MHI99L",
      ocrCorrections: 0,
    });
  });

  it("recovers a 2-digit substitution CIN typo without OCR folding and enforces 19..23 length gate", () => {
    // 2 digit edits from U61825MH1991PTC101233
    const dist2 = searchCompanies(
      companies,
      "U61825MH1991PTC101299",
      EMPTY_FILTERS,
    );
    expect(dist2.state).toBe("results");
    expect(dist2.results).toHaveLength(1);
    expect(dist2.results[0]?.company.companyNumber).toBe(
      "U61825MH1991PTC101233",
    );
    expect(dist2.results[0]?.match.tier).toBe("cin_fuzzy");
    expect(dist2.results[0]?.match.editDistance).toBe(2);
    expect(dist2.results[0]?.match.ocrCorrections).toBe(0);
    expect(dist2.results[0]?.match.isApproximate).toBe(true);
    expect(dist2.meta.hasApproximateCinMatches).toBe(true);

    // 19 chars (2 omissions from 21 chars): routed through cin_fuzzy with warning
    const len19 = searchCompanies(
      companies,
      "U61825MH1991PTC1012",
      EMPTY_FILTERS,
    );
    expect(len19.results[0]?.company.companyNumber).toBe(
      "U61825MH1991PTC101233",
    );
    expect(len19.results[0]?.match.tier).toBe("cin_fuzzy");
    expect(len19.results[0]?.match.editDistance).toBe(2);
    expect(len19.results[0]?.match.isApproximate).toBe(true);

    // 18 chars (strictly below cinFuzzyMinLength=19): intentional partial CIN prefix
    const len18 = searchCompanies(
      companies,
      "U61825MH1991PTC101",
      EMPTY_FILTERS,
    );
    expect(len18.results[0]?.company.companyNumber).toBe(
      "U61825MH1991PTC101233",
    );
    expect(len18.results[0]?.match.tier).toBe("cin_partial");

    // 19 chars with 2 deletions inside (not a prefix): hits cin_fuzzy
    const len19Mid = searchCompanies(
      companies,
      "U61825MH1991PTC1233",
      EMPTY_FILTERS,
    );
    expect(len19Mid.results[0]?.company.companyNumber).toBe(
      "U61825MH1991PTC101233",
    );
    expect(len19Mid.results[0]?.match.tier).toBe("cin_fuzzy");
    expect(len19Mid.results[0]?.match.editDistance).toBe(2);

    // 23 chars (2 extra chars): inside gate, hits cin_fuzzy
    const len23 = searchCompanies(
      companies,
      "U61825MH1991PTC10123399",
      EMPTY_FILTERS,
    );
    expect(len23.results[0]?.company.companyNumber).toBe(
      "U61825MH1991PTC101233",
    );
    expect(len23.results[0]?.match.tier).toBe("cin_fuzzy");

    // 24 chars (3 extra chars): exceeds gate and distance > 2 -> zero_results
    const len24 = searchCompanies(
      companies,
      "U61825MH1991PTC101233999",
      EMPTY_FILTERS,
    );
    expect(len24.state).toBe("zero_results");
    expect(len24.results).toHaveLength(0);
  });

  it("distinguishes filtered_out on cin_fuzzy matches when active state filter disagrees", () => {
    const res = searchCompanies(companies, "U61825MH1991PTC101234", {
      state: "Karnataka",
      status: null,
    });
    expect(res.state).toBe("filtered_out");
    expect(res.results).toHaveLength(0);
    expect(res.meta.unfilteredCount).toBe(1);
    expect(res.meta.hasApproximateCinMatches).toBe(false);
    expect(res.guidance?.canClearFilters).toBe(true);
  });

  it("enforces exact maxQueryLength boundary (120 allowed vs 121 rejected)", () => {
    const len120 = `${" ".repeat(86)}Bluepeak Chemicals Private Limited`;
    expect(len120.length).toBe(DEFAULT_SEARCH_CONFIG.maxQueryLength);
    const ok = searchCompanies(companies, len120, EMPTY_FILTERS);
    expect(ok.state).toBe("results");
    expect(ok.results[0]?.company.companyNumber).toBe("U61825MH1991PTC101233");

    const len121 = `${len120} `;
    expect(len121.length).toBe(DEFAULT_SEARCH_CONFIG.maxQueryLength + 1);
    const tooLong = searchCompanies(companies, len121, EMPTY_FILTERS);
    expect(tooLong.state).toBe("input_too_long");
    expect(tooLong.guidance?.canTrimQuery).toBe(true);
  });

  it("respects SearchConfig overrides", () => {
    const blocked = searchCompanies(
      companies,
      "U61825MH1991PTC101299",
      EMPTY_FILTERS,
      { cinFuzzyMaxDistance: 1 },
    );
    expect(blocked.state).toBe("zero_results");

    const shortened = searchCompanies(companies, "Bluepeak Chemicals", EMPTY_FILTERS, {
      maxQueryLength: 10,
    });
    expect(shortened.state).toBe("input_too_long");
  });

  it("handles empty dataset, duplicate query tokens, and whitespace + active filter gracefully", () => {
    expect(searchCompanies([], "", EMPTY_FILTERS).state).toBe("idle");
    expect(
      searchCompanies([], "Bluepeak", EMPTY_FILTERS).state,
    ).toBe("zero_results");
    expect(
      searchCompanies([], "U61825MH1991PTC101233", EMPTY_FILTERS).state,
    ).toBe("zero_results");

    const dupTokens = searchCompanies(
      companies,
      "Bluepeak   Bluepeak,  (Chemicals)!",
      EMPTY_FILTERS,
    );
    expect(dupTokens.results[0]?.company.companyNumber).toBe(
      "U61825MH1991PTC101233",
    );

    const wsWithFilter = searchCompanies(companies, "   \t  ", {
      state: "Telangana",
      status: "Active",
    });
    expect(wsWithFilter.state).toBe("filtered_browse");
    expect(wsWithFilter.results.length).toBeGreaterThan(0);
    for (const item of wsWithFilter.results) {
      expect(item.company.state).toBe("Telangana");
      expect(item.company.status).toBe("Active");
    }
  });

  it("maintains strict deterministic ordering across status priority and unique companyNumber", () => {
    const res = searchCompanies(companies, "Manthan Logistics", EMPTY_FILTERS);
    expect(res.results.length).toBeGreaterThanOrEqual(7);

    // Within current_name matches of identical precisionScore, Active must precede Amalgamated.
    const curExact = res.results.filter(
      (r) =>
        r.match.tier === "current_name" &&
        r.company.name === "Manthan Logistics Private Limited",
    );
    expect(curExact).toHaveLength(5);
    for (let i = 1; i < curExact.length; i++) {
      const prev = curExact[i - 1]!;
      const curr = curExact[i]!;
      const pDiff =
        STATUS_PRIORITY[prev.company.status] -
        STATUS_PRIORITY[curr.company.status];
      expect(pDiff).toBeLessThanOrEqual(0);
      if (pDiff === 0 && prev.company.state === curr.company.state) {
        expect(
          prev.company.companyNumber.localeCompare(curr.company.companyNumber),
        ).toBeLessThan(0);
      }
    }

    // Repeated calls must return identical CIN ordering.
    const repeat = searchCompanies(companies, "Manthan Logistics", EMPTY_FILTERS);
    expect(repeat.results.map((r) => r.company.companyNumber)).toEqual(
      res.results.map((r) => r.company.companyNumber),
    );
  });

  it("offers Clear filters on zero_results only when a filter is active, and guards oversized whitespace", () => {
    const zeroNameWithFilter = searchCompanies(companies, "Nilgirica Software", {
      state: "Karnataka",
      status: null,
    });
    expect(zeroNameWithFilter.state).toBe("zero_results");
    expect(zeroNameWithFilter.guidance?.canClearFilters).toBe(true);

    const zeroCinWithFilter = searchCompanies(companies, "U99999XX2025PTC999999", {
      state: null,
      status: "Active",
    });
    expect(zeroCinWithFilter.state).toBe("zero_results");
    expect(zeroCinWithFilter.guidance?.canClearFilters).toBe(true);

    const zeroNoFilter = searchCompanies(
      companies,
      "Nilgirica Software",
      EMPTY_FILTERS,
    );
    expect(zeroNoFilter.state).toBe("zero_results");
    expect(zeroNoFilter.guidance?.canClearFilters).toBe(false);

    const longSpaces = searchCompanies(companies, " ".repeat(150), EMPTY_FILTERS);
    expect(longSpaces.state).toBe("input_too_long");
    expect(longSpaces.guidance?.canTrimQuery).toBe(true);
  });

  it("matches middle CIN segments such as state+year+entityType fragments", () => {
    const res = searchCompanies(companies, "MH1991PTC", EMPTY_FILTERS);
    expect(res.state).toBe("results");
    expect(res.results.length).toBeGreaterThanOrEqual(1);
    expect(
      res.results.some((r) => r.company.companyNumber === "U61825MH1991PTC101233"),
    ).toBe(true);
    expect(res.results[0]?.match.tier).toBe("cin_partial");

    const stateYear = searchCompanies(companies, "dl2015", EMPTY_FILTERS);
    expect(stateYear.state).toBe("results");
    expect(
      stateYear.results.some((r) => r.company.companyNumber === "U42279DL2015PLC104384"),
    ).toBe(true);
  });

  it("ranks prefix matches ahead of fuzzy matches within current_approx", () => {
    const res = searchCompanies(companies, "Blupeak", EMPTY_FILTERS);
    expect(res.results[0]?.match.tier).toBe("current_approx");
    expect(res.results[0]?.match.isApproximate).toBe(true);

    const prefixRes = searchCompanies(companies, "Orchidale Elec", EMPTY_FILTERS);
    expect(prefixRes.results[0]?.match.tier).toBe("current_approx");
    expect(prefixRes.results[0]?.match.isApproximate).toBe(false);
  });

  it("self-retrieves all 600 companies at rank #1 by exact companyNumber", () => {
    for (const company of companies) {
      const res = searchCompanies(
        companies,
        company.companyNumber,
        EMPTY_FILTERS,
      );
      expect(res.state).toBe("results");
      expect(res.results).toHaveLength(1);
      expect(res.results[0]?.company.companyNumber).toBe(company.companyNumber);
      expect(res.results[0]?.match.tier).toBe("cin_exact");
    }
  });

  it("measures real search latency across all 59 benchmark cases and worst-case scans", () => {
    const rawCases = benchmarkData.cases as readonly {
      readonly id: string;
      readonly query?: string;
      readonly queryRepeat?: { readonly text: string; readonly count: number };
      readonly filters: {
        readonly state: CompanyState | null;
        readonly status: CompanyStatus | null;
      };
    }[];

    const prepared = rawCases.map((tc) => ({
      id: tc.id,
      query:
        tc.queryRepeat !== undefined
          ? tc.queryRepeat.text.repeat(tc.queryRepeat.count)
          : (tc.query ?? ""),
      filters: tc.filters,
    }));

    // Warm up JIT
    for (const p of prepared) {
      searchCompanies(companies, p.query, p.filters);
    }

    // Measure 5 passes across all 59 cases
    const timingsMs: number[] = [];
    for (let pass = 0; pass < 5; pass++) {
      for (const p of prepared) {
        const start = performance.now();
        searchCompanies(companies, p.query, p.filters);
        timingsMs.push(performance.now() - start);
      }
    }

    timingsMs.sort((a, b) => a - b);
    const mean = timingsMs.reduce((a, b) => a + b, 0) / timingsMs.length;
    const median = timingsMs[Math.floor(timingsMs.length * 0.5)] ?? 0;
    const p95 = timingsMs[Math.floor(timingsMs.length * 0.95)] ?? 0;
    const max = timingsMs[timingsMs.length - 1] ?? 0;

    // Worst-case full-table fuzzy CIN scan (no match -> checks all 600 CINs)
    const cinFuzzyStart = performance.now();
    searchCompanies(companies, "U61825MH1991PTC109999", EMPTY_FILTERS);
    const cinFuzzyMs = performance.now() - cinFuzzyStart;

    console.log(
      `[Phase 4 Benchmark] samples=${timingsMs.length} | mean=${mean.toFixed(3)}ms | median=${median.toFixed(3)}ms | p95=${p95.toFixed(3)}ms | max=${max.toFixed(3)}ms | worst-case-cin-fuzzy=${cinFuzzyMs.toFixed(3)}ms`,
    );

    // Confirm real measured median comfortably meets the < 5 ms design target.
    expect(median).toBeLessThan(5);
  });
});
