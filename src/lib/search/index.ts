/**
 * Pure, framework-independent search module entry point.
 * Phase 4 implements searchCompanies, distance/OCR utilities, and 7-tier ranking.
 */
export {
  CIN_DIGIT_SLOT_RANGES,
  COMPANY_STATES,
  COMPANY_STATUSES,
  DEFAULT_SEARCH_CONFIG,
  EMPTY_FILTERS,
  ENTITY_TYPES,
  LEGAL_STOPWORDS,
  MATCH_TIERS,
  MATCH_TIER_LABELS,
  MATCH_TIER_RANK,
  NAME_FUZZY_THRESHOLDS,
  STATUS_PRIORITY,
} from "./constants.ts";

export {
  damerauLevenshtein,
  foldCinOcr,
  getMaxNameFuzzyDistance,
} from "./distance.ts";

export type { CinOcrFoldResult } from "./distance.ts";

export { searchCompanies } from "./engine.ts";

export {
  buildCompanySearchKeys,
  canonicalizeLegalSuffix,
  normalizeCin,
  normalizeCompanyName,
  normalizeWhitespace,
  sanitizeToWords,
} from "./normalize.ts";

export type { NormalizedNameParts } from "./normalize.ts";

export type {
  CompanyDisplay,
  CompanyRecord,
  CompanySearchKeys,
  CompanyState,
  CompanyStatus,
  EntityType,
  MatchDetail,
  MatchField,
  MatchTier,
  SearchConfig,
  SearchEngine,
  SearchFilters,
  SearchGuidance,
  SearchMeta,
  SearchResponse,
  SearchResultItem,
  SearchState,
} from "../../types/index.ts";
