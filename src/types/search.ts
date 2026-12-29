import type { CompanyRecord, CompanyState, CompanyStatus } from "./company";

/**
 * Simplified 7-tier ranking hierarchy (ordered highest to lowest confidence).
 * Distinct precision sub-scores break ties deterministically within each tier.
 */
export type MatchTier =
  | "cin_exact"
  | "cin_partial"
  | "cin_fuzzy"
  | "current_name"
  | "old_name"
  | "current_approx"
  | "old_approx";

export type MatchField = "company_number" | "name" | "old_name" | "none";

export type SearchState =
  | "idle"
  | "filtered_browse"
  | "results"
  | "filtered_out"
  | "zero_results"
  | "invalid_input"
  | "guidance_or_broad"
  | "input_too_long";

export interface SearchFilters {
  readonly state: CompanyState | null;
  readonly status: CompanyStatus | null;
}

/**
 * Provenance explaining why a company matched the query.
 * Approximate CIN matches MUST set isApproximate=true and provide verificationWarning.
 */
export interface MatchDetail {
  readonly tier: MatchTier;
  readonly field: MatchField;
  readonly matchedValue: string;
  readonly precisionScore: number;
  readonly isApproximate: boolean;
  readonly editDistance: number;
  readonly ocrCorrections: number;
  readonly label: string;
  readonly verificationWarning: string | null;
}

export interface SearchResultItem {
  readonly company: CompanyRecord;
  readonly match: MatchDetail;
}

export interface SearchGuidance {
  readonly title: string;
  readonly message: string;
  readonly suggestions: readonly string[];
  readonly canClearFilters: boolean;
  readonly canTrimQuery: boolean;
}

export interface SearchMeta {
  readonly rawQuery: string;
  readonly effectiveQuery: string;
  readonly totalDatasetCount: number;
  readonly unfilteredCount: number;
  readonly filteredCount: number;
  readonly hasApproximateCinMatches: boolean;
}

export interface SearchResponse {
  readonly state: SearchState;
  readonly results: readonly SearchResultItem[];
  readonly filters: SearchFilters;
  readonly meta: SearchMeta;
  readonly guidance: SearchGuidance | null;
}

export interface SearchConfig {
  readonly maxQueryLength: number;
  readonly cinFuzzyMaxDistance: number;
  readonly cinFuzzyMinLength: number;
  readonly cinFuzzyMaxLength: number;
}

/**
 * UI-independent contract to be implemented by the Phase 4 search engine.
 * Consumers (React UI or future backend adapter) depend solely on this signature.
 */
export type SearchEngine = (
  records: readonly CompanyRecord[],
  query: string,
  filters: SearchFilters,
  config?: Partial<SearchConfig>,
) => SearchResponse;
