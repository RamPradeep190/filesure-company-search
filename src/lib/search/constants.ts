import type {
  CompanyState,
  CompanyStatus,
  EntityType,
  MatchTier,
  SearchConfig,
  SearchFilters,
} from "../../types/index.ts";

export const COMPANY_STATES: readonly CompanyState[] = [
  "Delhi",
  "Gujarat",
  "Karnataka",
  "Kerala",
  "Maharashtra",
  "Rajasthan",
  "Tamil Nadu",
  "Telangana",
  "Uttar Pradesh",
  "West Bengal",
] as const;

export const COMPANY_STATUSES: readonly CompanyStatus[] = [
  "Active",
  "Amalgamated",
  "Strike Off",
  "Under Liquidation",
] as const;

export const ENTITY_TYPES: readonly EntityType[] = ["PTC", "PLC"] as const;

/**
 * Ordered from highest (index 0) to lowest (index 6) match confidence.
 */
export const MATCH_TIERS: readonly MatchTier[] = [
  "cin_exact",
  "cin_partial",
  "cin_fuzzy",
  "current_name",
  "old_name",
  "current_approx",
  "old_approx",
] as const;

export const MATCH_TIER_RANK: Readonly<Record<MatchTier, number>> = {
  cin_exact: 1,
  cin_partial: 2,
  cin_fuzzy: 3,
  current_name: 4,
  old_name: 5,
  current_approx: 6,
  old_approx: 7,
};

export const MATCH_TIER_LABELS: Readonly<Record<MatchTier, string>> = {
  cin_exact: "Exact CIN match",
  cin_partial: "Partial CIN match",
  cin_fuzzy: "Approximate CIN match — verify",
  current_name: "Current name match",
  old_name: "Matched previous name",
  current_approx: "Partial / similar name match",
  old_approx: "Similar previous name",
};

/**
 * Deterministic status ordering for equal-score tie-breaking.
 * Surfaces active entities first during name collisions.
 */
export const STATUS_PRIORITY: Readonly<Record<CompanyStatus, number>> = {
  Active: 1,
  "Under Liquidation": 2,
  Amalgamated: 3,
  "Strike Off": 4,
};

export const DEFAULT_SEARCH_CONFIG: SearchConfig = {
  maxQueryLength: 120,
  cinFuzzyMaxDistance: 2,
  cinFuzzyMinLength: 19,
  cinFuzzyMaxLength: 23,
};

/**
 * Length-scaled Damerau-Levenshtein thresholds calibrated against companies.csv
 * to prevent close-vocabulary cross-matches (e.g., Aarohan vs Manthan, dist 3).
 */
export const NAME_FUZZY_THRESHOLDS = {
  shortMaxLength: 3,
  shortMaxDistance: 0,
  mediumMaxLength: 5,
  mediumMaxDistance: 1,
  longMaxDistance: 2,
} as const;

/**
 * Numeric slot indices inside a canonical 21-char CIN:
 * [U/L][5 digits][2-letter state][4-digit year][PTC/PLC][6 digits]
 * Used by Phase 4 for conservative positional OCR lookalike folding (O->0, I/L->1).
 */
export const CIN_DIGIT_SLOT_RANGES: readonly (readonly [number, number])[] = [
  [1, 6],
  [8, 12],
  [15, 21],
] as const;

export const LEGAL_STOPWORDS: ReadonlySet<string> = new Set([
  "private",
  "pvt",
  "limited",
  "ltd",
  "india",
]);

export const EMPTY_FILTERS: SearchFilters = {
  state: null,
  status: null,
};
