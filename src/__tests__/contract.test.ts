import { describe, expect, it } from "vitest";
import benchmarkData from "../../docs/phase-1/benchmark-queries.json";
import {
  COMPANY_STATES,
  COMPANY_STATUSES,
  DEFAULT_SEARCH_CONFIG,
  EMPTY_FILTERS,
  MATCH_TIERS,
  MATCH_TIER_LABELS,
  MATCH_TIER_RANK,
  NAME_FUZZY_THRESHOLDS,
  STATUS_PRIORITY,
} from "../lib/search";
import type { CompanyRecord, SearchEngine, SearchResponse } from "../types";

interface BenchmarkCase {
  readonly id: string;
  readonly filters: {
    readonly state: string | null;
    readonly status: string | null;
  };
  readonly expected: {
    readonly tier?: string;
    readonly maxQueryLength?: number;
  };
}

const cases = benchmarkData.cases as readonly BenchmarkCase[];

describe("Phase 2 search contract and Phase 1 alignment", () => {
  it("defines the simplified 7-tier ranking hierarchy in strict ascending order", () => {
    expect(MATCH_TIERS).toEqual([
      "cin_exact",
      "cin_partial",
      "cin_fuzzy",
      "current_name",
      "old_name",
      "current_approx",
      "old_approx",
    ]);

    const ranks = MATCH_TIERS.map((tier) => MATCH_TIER_RANK[tier]);
    expect(ranks).toEqual([1, 2, 3, 4, 5, 6, 7]);

    for (const tier of MATCH_TIERS) {
      expect(MATCH_TIER_LABELS[tier].length).toBeGreaterThan(0);
    }
  });

  it("covers every state, status, tier, and query-length bound referenced in benchmark-queries.json", () => {
    expect(cases.length).toBeGreaterThanOrEqual(50);

    const stateSet = new Set<string>(COMPANY_STATES);
    const statusSet = new Set<string>(COMPANY_STATUSES);
    const tierSet = new Set<string>(MATCH_TIERS);

    for (const tc of cases) {
      if (tc.filters.state !== null) {
        expect(stateSet.has(tc.filters.state), `${tc.id} state`).toBe(true);
      }
      if (tc.filters.status !== null) {
        expect(statusSet.has(tc.filters.status), `${tc.id} status`).toBe(true);
      }
      if (tc.expected.tier !== undefined) {
        expect(tierSet.has(tc.expected.tier), `${tc.id} tier`).toBe(true);
      }
      if (tc.expected.maxQueryLength !== undefined) {
        expect(tc.expected.maxQueryLength).toBe(
          DEFAULT_SEARCH_CONFIG.maxQueryLength,
        );
      }
    }
  });

  it("keeps status priority deterministic across all 4 company statuses", () => {
    expect(COMPANY_STATUSES).toHaveLength(4);
    const priorities = COMPANY_STATUSES.map((status) => STATUS_PRIORITY[status]);
    expect(new Set(priorities).size).toBe(COMPANY_STATUSES.length);
  });

  it("calibrates fuzzy thresholds to block Aarohan/Manthan (distance 3) cross-matches", () => {
    expect(NAME_FUZZY_THRESHOLDS.shortMaxDistance).toBe(0);
    expect(NAME_FUZZY_THRESHOLDS.mediumMaxDistance).toBe(1);
    expect(NAME_FUZZY_THRESHOLDS.longMaxDistance).toBe(2);
    expect(DEFAULT_SEARCH_CONFIG.cinFuzzyMaxDistance).toBe(2);
    expect(DEFAULT_SEARCH_CONFIG.cinFuzzyMinLength).toBe(19);
    expect(DEFAULT_SEARCH_CONFIG.cinFuzzyMaxLength).toBe(23);
  });

  it("supports a pure UI-independent SearchEngine contract without React or DOM", () => {
    const sampleRecord: CompanyRecord = {
      companyNumber: "U61825MH1991PTC101233",
      name: "Bluepeak Chemicals Private Limited",
      oldName: null,
      state: "Maharashtra",
      incorporated: "1991-09-28",
      status: "Active",
      paidUpCapitalInr: 38800000,
      entityType: "PTC",
      searchKeys: {
        cinNormalized: "U61825MH1991PTC101233",
        nameNormalized: "bluepeak chemicals private limited",
        nameCore: "bluepeak chemicals",
        nameCoreTokens: ["bluepeak", "chemicals"],
        nameHasIndiaModifier: false,
        nameHasParenIndia: false,
        oldNameNormalized: null,
        oldNameCore: null,
        oldNameCoreTokens: [],
      },
    };

    const stubEngine: SearchEngine = (records, query, filters) => ({
      state: "idle",
      results: [],
      filters,
      meta: {
        rawQuery: query,
        effectiveQuery: query.trim(),
        totalDatasetCount: records.length,
        unfilteredCount: 0,
        filteredCount: 0,
        hasApproximateCinMatches: false,
      },
      guidance: null,
    });

    const response: SearchResponse = stubEngine(
      [sampleRecord],
      "",
      EMPTY_FILTERS,
    );

    expect(response.state).toBe("idle");
    expect(response.meta.totalDatasetCount).toBe(1);
    expect(response.results).toEqual([]);
  });
});
