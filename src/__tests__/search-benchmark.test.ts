import { describe, expect, it } from "vitest";
import benchmarkData from "../../docs/phase-1/benchmark-queries.json";
import { companies } from "../data/index.ts";
import { searchCompanies } from "../lib/search/index.ts";
import type {
  CompanyState,
  CompanyStatus,
  SearchEngine,
} from "../types/index.ts";

interface BenchmarkCase {
  readonly id: string;
  readonly category: string;
  readonly description: string;
  readonly query?: string;
  readonly queryRepeat?: {
    readonly text: string;
    readonly count: number;
  };
  readonly filters: {
    readonly state: CompanyState | null;
    readonly status: CompanyStatus | null;
  };
  readonly expected: {
    readonly top1Cin?: string;
    readonly top1AnyOf?: readonly string[];
    readonly mustIncludeCins?: readonly string[];
    readonly mustExcludeCins?: readonly string[];
    readonly exactCount?: number;
    readonly minCount?: number;
    readonly minUnfilteredCount?: number;
    readonly matchField?: string;
    readonly tier?: string;
    readonly isApproximate?: boolean;
    readonly editDistance?: number;
    readonly state?: string;
    readonly guidanceIncludes?: string;
    readonly maxQueryLength?: number;
    readonly mustNotCrash?: boolean;
    readonly renderAsPlainText?: boolean;
  };
}

// Compile-time check that searchCompanies satisfies the Phase 2 SearchEngine contract.
const engine: SearchEngine = searchCompanies;
const cases = benchmarkData.cases as readonly BenchmarkCase[];

describe("Phase 4 benchmark suite (all 59 verified Phase 1 cases)", () => {
  it("loads all 59 benchmark cases and 600 dataset records", () => {
    expect(cases).toHaveLength(59);
    expect(companies).toHaveLength(600);
  });

  for (const tc of cases) {
    it(`${tc.id} (${tc.category}): ${tc.description}`, () => {
      const query =
        tc.queryRepeat !== undefined
          ? tc.queryRepeat.text.repeat(tc.queryRepeat.count)
          : (tc.query ?? "");

      const response = engine(companies, query, tc.filters);
      const resultCins = response.results.map((r) => r.company.companyNumber);
      const top1 = response.results[0];
      const exp = tc.expected;

      if (exp.state !== undefined) {
        expect(response.state).toBe(exp.state);
      }

      if (exp.exactCount !== undefined) {
        expect(response.results).toHaveLength(exp.exactCount);
      }

      if (exp.minCount !== undefined) {
        expect(response.results.length).toBeGreaterThanOrEqual(exp.minCount);
      }

      if (exp.minUnfilteredCount !== undefined) {
        expect(response.meta.unfilteredCount).toBeGreaterThanOrEqual(
          exp.minUnfilteredCount,
        );
      }

      if (exp.top1Cin !== undefined) {
        expect(top1?.company.companyNumber).toBe(exp.top1Cin);
      }

      if (exp.top1AnyOf !== undefined) {
        expect(top1).toBeDefined();
        expect(exp.top1AnyOf).toContain(top1?.company.companyNumber);
      }

      if (exp.mustIncludeCins !== undefined) {
        for (const cin of exp.mustIncludeCins) {
          expect(resultCins, `expected ${cin} in results`).toContain(cin);
        }
      }

      if (exp.mustExcludeCins !== undefined) {
        for (const cin of exp.mustExcludeCins) {
          expect(resultCins, `expected ${cin} excluded`).not.toContain(cin);
        }
      }

      if (exp.matchField !== undefined) {
        expect(top1?.match.field).toBe(exp.matchField);
      }

      if (exp.tier !== undefined) {
        expect(top1?.match.tier).toBe(exp.tier);
        if (exp.tier === "cin_fuzzy") {
          expect(top1?.match.verificationWarning).not.toBeNull();
          expect(response.meta.hasApproximateCinMatches).toBe(true);
        }
      }

      if (exp.isApproximate !== undefined) {
        expect(top1?.match.isApproximate).toBe(exp.isApproximate);
      }

      if (exp.editDistance !== undefined) {
        expect(top1?.match.editDistance).toBe(exp.editDistance);
      }

      if (exp.guidanceIncludes !== undefined) {
        expect(response.guidance).not.toBeNull();
        const combined = [
          response.guidance?.title ?? "",
          response.guidance?.message ?? "",
          ...(response.guidance?.suggestions ?? []),
        ].join(" ");
        expect(combined).toContain(exp.guidanceIncludes);
      }

      if (exp.renderAsPlainText === true) {
        // Engine never strips/executes or mutates rawQuery; UI renders it strictly as text.
        expect(response.meta.rawQuery).toBe(query);
      }

      // Every returned item must honor active filters.
      for (const item of response.results) {
        if (tc.filters.state !== null) {
          expect(item.company.state).toBe(tc.filters.state);
        }
        if (tc.filters.status !== null) {
          expect(item.company.status).toBe(tc.filters.status);
        }
      }

      // No duplicate companyNumber rows may appear in a single response.
      expect(new Set(resultCins).size).toBe(resultCins.length);
    });
  }
});
