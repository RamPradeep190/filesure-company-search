import type {
  CompanyRecord,
  MatchDetail,
  SearchConfig,
  SearchFilters,
  SearchGuidance,
  SearchResponse,
  SearchResultItem,
} from "../../types/index.ts";
import {
  DEFAULT_SEARCH_CONFIG,
  MATCH_TIER_LABELS,
  MATCH_TIER_RANK,
  STATUS_PRIORITY,
} from "./constants.ts";
import {
  damerauLevenshtein,
  foldCinOcr,
  getMaxNameFuzzyDistance,
} from "./distance.ts";
import {
  normalizeCin,
  normalizeCompanyName,
  normalizeWhitespace,
  type NormalizedNameParts,
} from "./normalize.ts";

const PURE_DIGITS_RE = /^\d+$/;
const CIN_PREFIX_SHAPE_RE = /^[UL](?:\d{4,}|[0-9OIL]{4,5}[A-Z]{2})/;
const CIN_MIDDLE_SHAPE_RE = /^[A-Z]{2}\d{4}(?:PTC|PLC)?$/;
const CIN_COMPACT_ALNUM_RE = /^[A-Z0-9]{10,}$/;
const NON_CIN_PUNCT_RE = /['";<>={}[\]()+\\]/;
const DIGIT_RE = /\d/g;

function resolveConfig(overrides?: Partial<SearchConfig>): SearchConfig {
  if (overrides === undefined) {
    return DEFAULT_SEARCH_CONFIG;
  }
  return {
    maxQueryLength:
      overrides.maxQueryLength ?? DEFAULT_SEARCH_CONFIG.maxQueryLength,
    cinFuzzyMaxDistance:
      overrides.cinFuzzyMaxDistance ??
      DEFAULT_SEARCH_CONFIG.cinFuzzyMaxDistance,
    cinFuzzyMinLength:
      overrides.cinFuzzyMinLength ?? DEFAULT_SEARCH_CONFIG.cinFuzzyMinLength,
    cinFuzzyMaxLength:
      overrides.cinFuzzyMaxLength ?? DEFAULT_SEARCH_CONFIG.cinFuzzyMaxLength,
  };
}

function hasActiveFilters(filters: SearchFilters): boolean {
  return filters.state !== null || filters.status !== null;
}

function matchesFilters(
  company: CompanyRecord,
  filters: SearchFilters,
): boolean {
  if (filters.state !== null && company.state !== filters.state) {
    return false;
  }
  if (filters.status !== null && company.status !== filters.status) {
    return false;
  }
  return true;
}

/**
 * Deterministic comparator implementing the approved 7-tier ranking hierarchy
 * and tie-breakers:
 *   1. Match tier rank (ascending 1..7)
 *   2. Within-tier precisionScore (descending)
 *   3. Status priority (Active -> Under Liquidation -> Amalgamated -> Strike Off)
 *   4. Legal name (ascending, case-insensitive)
 *   5. State (ascending)
 *   6. companyNumber (ascending — guaranteed unique total order)
 */
function compareResults(a: SearchResultItem, b: SearchResultItem): number {
  const tierDiff = MATCH_TIER_RANK[a.match.tier] - MATCH_TIER_RANK[b.match.tier];
  if (tierDiff !== 0) {
    return tierDiff;
  }

  const scoreDiff = b.match.precisionScore - a.match.precisionScore;
  if (scoreDiff !== 0) {
    return scoreDiff;
  }

  const statusDiff =
    STATUS_PRIORITY[a.company.status] - STATUS_PRIORITY[b.company.status];
  if (statusDiff !== 0) {
    return statusDiff;
  }

  const nameDiff = a.company.name
    .toLowerCase()
    .localeCompare(b.company.name.toLowerCase());
  if (nameDiff !== 0) {
    return nameDiff;
  }

  const stateDiff = a.company.state.localeCompare(b.company.state);
  if (stateDiff !== 0) {
    return stateDiff;
  }

  return a.company.companyNumber.localeCompare(b.company.companyNumber);
}

function isCinIntent(rawQuery: string, cinCandidate: string): boolean {
  if (cinCandidate.length < 4 || NON_CIN_PUNCT_RE.test(rawQuery)) {
    return false;
  }
  if (PURE_DIGITS_RE.test(cinCandidate)) {
    return true;
  }
  if (CIN_PREFIX_SHAPE_RE.test(cinCandidate)) {
    return true;
  }
  if (CIN_MIDDLE_SHAPE_RE.test(cinCandidate)) {
    return true;
  }
  if (CIN_COMPACT_ALNUM_RE.test(cinCandidate)) {
    const digits = cinCandidate.match(DIGIT_RE)?.length ?? 0;
    return digits / cinCandidate.length >= 0.35;
  }
  return false;
}

function buildCinFuzzyWarning(
  editDistance: number,
  ocrCorrections: number,
): string {
  if (editDistance === 0 && ocrCorrections > 0) {
    return `Approximate CIN match: ${ocrCorrections} lookalike character${ocrCorrections === 1 ? "" : "s"} adjusted (O/I/L). Verify the exact registration number before relying on it.`;
  }
  const ocrNote =
    ocrCorrections > 0
      ? ` and ${ocrCorrections} lookalike character${ocrCorrections === 1 ? "" : "s"} adjusted`
      : "";
  return `Approximate CIN match: ${editDistance} character difference${editDistance === 1 ? "" : "s"}${ocrNote}. Verify the exact registration number before relying on it.`;
}

function matchByCin(
  records: readonly CompanyRecord[],
  cinCandidate: string,
  config: SearchConfig,
): SearchResultItem[] {
  // Tier 1: exact normalized CIN match
  for (const company of records) {
    if (company.searchKeys.cinNormalized === cinCandidate) {
      return [
        {
          company,
          match: {
            tier: "cin_exact",
            field: "company_number",
            matchedValue: company.companyNumber,
            precisionScore: 1000,
            isApproximate: false,
            editDistance: 0,
            ocrCorrections: 0,
            label: MATCH_TIER_LABELS.cin_exact,
            verificationWarning: null,
          },
        },
      ];
    }
  }

  // Tier 2: partial CIN match (prefix preferred over substring)
  // Scoped strictly below cinFuzzyMinLength (default 4..18 chars) so near-full-length
  // truncated CINs (19..23 chars) go through cin_fuzzy and display a verification warning.
  if (cinCandidate.length < config.cinFuzzyMinLength) {
    const partialMatches: SearchResultItem[] = [];
    for (const company of records) {
      const cin = company.searchKeys.cinNormalized;
      if (cin.startsWith(cinCandidate)) {
        partialMatches.push({
          company,
          match: {
            tier: "cin_partial",
            field: "company_number",
            matchedValue: company.companyNumber,
            precisionScore: 200,
            isApproximate: false,
            editDistance: 0,
            ocrCorrections: 0,
            label: MATCH_TIER_LABELS.cin_partial,
            verificationWarning: null,
          },
        });
      } else if (cin.includes(cinCandidate)) {
        partialMatches.push({
          company,
          match: {
            tier: "cin_partial",
            field: "company_number",
            matchedValue: company.companyNumber,
            precisionScore: 100,
            isApproximate: false,
            editDistance: 0,
            ocrCorrections: 0,
            label: MATCH_TIER_LABELS.cin_partial,
            verificationWarning: null,
          },
        });
      }
    }
    if (partialMatches.length > 0) {
      return partialMatches;
    }
    return [];
  }

  // Tier 3: controlled CIN typo / OCR lookalike tolerance (19..23 chars)
  if (cinCandidate.length > config.cinFuzzyMaxLength) {
    return [];
  }

  const { folded, ocrCorrections } = foldCinOcr(cinCandidate);
  const fuzzyCandidates: SearchResultItem[] = [];
  let minEditDistance = config.cinFuzzyMaxDistance + 1;

  for (const company of records) {
    const dist = damerauLevenshtein(
      folded,
      company.searchKeys.cinNormalized,
      config.cinFuzzyMaxDistance,
    );
    if (dist <= config.cinFuzzyMaxDistance) {
      if (dist < minEditDistance) {
        minEditDistance = dist;
      }
      fuzzyCandidates.push({
        company,
        match: {
          tier: "cin_fuzzy",
          field: "company_number",
          matchedValue: company.companyNumber,
          precisionScore:
            1000 - dist * 200 - Math.min(ocrCorrections, 10) * 5,
          isApproximate: true,
          editDistance: dist,
          ocrCorrections,
          label: MATCH_TIER_LABELS.cin_fuzzy,
          verificationWarning: buildCinFuzzyWarning(dist, ocrCorrections),
        },
      });
    }
  }

  // Retain only the minimum edit distance group to avoid noisy neighbors.
  return fuzzyCandidates.filter(
    (item) => item.match.editDistance === minEditDistance,
  );
}

interface FieldTokenMatch {
  readonly isExactAll: boolean;
  readonly prefixCount: number;
  readonly fuzzyCount: number;
  readonly totalEditDistance: number;
  readonly inOrder: boolean;
}

function matchTokensAgainstField(
  queryTokens: readonly string[],
  targetTokens: readonly string[],
): FieldTokenMatch | null {
  if (targetTokens.length === 0 || queryTokens.length === 0) {
    return null;
  }

  let prefixCount = 0;
  let fuzzyCount = 0;
  let totalEditDistance = 0;
  let prevTargetIdx = -1;
  let inOrder = true;

  for (const qToken of queryTokens) {
    let bestKind: "none" | "fuzzy" | "prefix" | "exact" = "none";
    let bestDist = Number.POSITIVE_INFINITY;
    let bestIdx = -1;
    const maxFuzzy = getMaxNameFuzzyDistance(qToken.length);

    for (let tIdx = 0; tIdx < targetTokens.length; tIdx++) {
      const tToken = targetTokens[tIdx];
      if (tToken === undefined) {
        continue;
      }

      if (tToken === qToken) {
        bestKind = "exact";
        bestDist = 0;
        bestIdx = tIdx;
        break;
      }

      if (tToken.startsWith(qToken)) {
        if (bestKind !== "prefix") {
          bestKind = "prefix";
          bestDist = 0;
          bestIdx = tIdx;
        }
        continue;
      }

      if (maxFuzzy > 0 && bestKind !== "prefix") {
        const dist = damerauLevenshtein(qToken, tToken, maxFuzzy);
        if (dist <= maxFuzzy && dist < bestDist) {
          bestKind = "fuzzy";
          bestDist = dist;
          bestIdx = tIdx;
        }
      }
    }

    if (bestKind === "none") {
      return null;
    }

    if (bestIdx < prevTargetIdx) {
      inOrder = false;
    }
    prevTargetIdx = bestIdx;

    if (bestKind === "prefix") {
      prefixCount += 1;
    } else if (bestKind === "fuzzy") {
      fuzzyCount += 1;
      totalEditDistance += bestDist;
    }
  }

  return {
    isExactAll: prefixCount === 0 && fuzzyCount === 0,
    prefixCount,
    fuzzyCount,
    totalEditDistance,
    inOrder,
  };
}

function computeModifierBonus(
  query: NormalizedNameParts,
  targetNormalized: string,
  targetCoreTokenCount: number,
  queryTokenCount: number,
  targetHasIndia: boolean,
  targetHasParenIndia: boolean,
  inOrder: boolean,
): number {
  let bonus = 0;
  if (query.normalized === targetNormalized) {
    bonus += 400;
  }
  if (queryTokenCount === targetCoreTokenCount) {
    bonus += 200;
  }
  if (query.hasParenIndia && targetHasParenIndia) {
    bonus += 120;
  } else if (query.hasIndiaModifier && targetHasIndia) {
    bonus += 60;
  } else if (!query.hasIndiaModifier && !targetHasIndia) {
    bonus += 40;
  }
  if (inOrder) {
    bonus += 20;
  }
  return bonus;
}

function evaluateNameField(
  query: NormalizedNameParts,
  queryTokens: readonly string[],
  targetNormalized: string,
  targetCoreTokens: readonly string[],
  targetHasIndia: boolean,
  targetHasParenIndia: boolean,
  field: "name" | "old_name",
  matchedValue: string,
): MatchDetail | null {
  const tokenMatch = matchTokensAgainstField(queryTokens, targetCoreTokens);
  if (tokenMatch === null) {
    return null;
  }

  const modifierBonus = computeModifierBonus(
    query,
    targetNormalized,
    targetCoreTokens.length,
    queryTokens.length,
    targetHasIndia,
    targetHasParenIndia,
    tokenMatch.inOrder,
  );

  if (tokenMatch.isExactAll) {
    const tier = field === "name" ? "current_name" : "old_name";
    return {
      tier,
      field,
      matchedValue,
      precisionScore: modifierBonus,
      isApproximate: false,
      editDistance: 0,
      ocrCorrections: 0,
      label: MATCH_TIER_LABELS[tier],
      verificationWarning: null,
    };
  }

  const tier = field === "name" ? "current_approx" : "old_approx";
  const baseScore =
    tokenMatch.fuzzyCount === 0
      ? 500
      : 300 - tokenMatch.totalEditDistance * 50 - tokenMatch.fuzzyCount * 10;

  return {
    tier,
    field,
    matchedValue,
    precisionScore: baseScore + modifierBonus,
    isApproximate: tokenMatch.fuzzyCount > 0,
    editDistance: tokenMatch.totalEditDistance,
    ocrCorrections: 0,
    label: MATCH_TIER_LABELS[tier],
    verificationWarning: null,
  };
}

function matchByName(
  records: readonly CompanyRecord[],
  queryParts: NormalizedNameParts,
): SearchResultItem[] {
  // Deduplicate repeated tokens while preserving order ("Bluepeak Bluepeak" -> ["bluepeak"]).
  const seenTokens = new Set<string>();
  const uniqueQueryTokens: string[] = [];
  for (const token of queryParts.coreTokens) {
    if (!seenTokens.has(token)) {
      seenTokens.add(token);
      uniqueQueryTokens.push(token);
    }
  }

  const matches: SearchResultItem[] = [];

  for (const company of records) {
    const keys = company.searchKeys;
    const currentMatch = evaluateNameField(
      queryParts,
      uniqueQueryTokens,
      keys.nameNormalized,
      keys.nameCoreTokens,
      keys.nameHasIndiaModifier,
      keys.nameHasParenIndia,
      "name",
      company.name,
    );

    const oldMatch =
      company.oldName !== null && keys.oldNameNormalized !== null
        ? evaluateNameField(
            queryParts,
            uniqueQueryTokens,
            keys.oldNameNormalized,
            keys.oldNameCoreTokens,
            false,
            false,
            "old_name",
            company.oldName,
          )
        : null;

    let chosen: MatchDetail | null = currentMatch;
    if (oldMatch !== null) {
      if (chosen === null) {
        chosen = oldMatch;
      } else {
        const currentRank = MATCH_TIER_RANK[chosen.tier];
        const oldRank = MATCH_TIER_RANK[oldMatch.tier];
        if (
          oldRank < currentRank ||
          (oldRank === currentRank &&
            oldMatch.precisionScore > chosen.precisionScore)
        ) {
          chosen = oldMatch;
        }
      }
    }

    if (chosen !== null) {
      matches.push({ company, match: chosen });
    }
  }

  return matches;
}

function makeGuidance(
  title: string,
  message: string,
  suggestions: readonly string[],
  canClearFilters = false,
  canTrimQuery = false,
): SearchGuidance {
  return {
    title,
    message,
    suggestions,
    canClearFilters,
    canTrimQuery,
  };
}

/**
 * Pure, UI-independent company search and 7-tier ranking engine.
 * Implements the Phase 2 SearchEngine contract and Phase 1 domain rules.
 */
export function searchCompanies(
  records: readonly CompanyRecord[],
  query: string,
  filters: SearchFilters,
  configOverrides?: Partial<SearchConfig>,
): SearchResponse {
  const config = resolveConfig(configOverrides);
  const filtersActive = hasActiveFilters(filters);

  if (query.length > config.maxQueryLength) {
    return {
      state: "input_too_long",
      results: [],
      filters,
      meta: {
        rawQuery: query,
        effectiveQuery: "",
        totalDatasetCount: records.length,
        unfilteredCount: 0,
        filteredCount: 0,
        hasApproximateCinMatches: false,
      },
      guidance: makeGuidance(
        "Search query is too long",
        `Please shorten your search to ${config.maxQueryLength} characters or fewer.`,
        [
          "Enter just the company's distinctive name words (for example, Bluepeak Chemicals).",
          "Paste a 21-character company_number (CIN) without extra surrounding text.",
        ],
        false,
        true,
      ),
    };
  }

  const trimmed = normalizeWhitespace(query);

  if (trimmed.length === 0) {
    if (!filtersActive) {
      return {
        state: "idle",
        results: [],
        filters,
        meta: {
          rawQuery: query,
          effectiveQuery: "",
          totalDatasetCount: records.length,
          unfilteredCount: 0,
          filteredCount: 0,
          hasApproximateCinMatches: false,
        },
        guidance: makeGuidance(
          "Search Indian companies",
          "Search by current legal name, previous company name, or company registration number (CIN).",
          [
            "Current name (for example, Bluepeak Chemicals)",
            "Previous name (for example, Everline Foods Pvt Ltd)",
            "Company number (for example, U61825MH1991PTC101233 or 100000)",
          ],
        ),
      };
    }

    const browsed: SearchResultItem[] = records
      .filter((company) => matchesFilters(company, filters))
      .map(
        (company): SearchResultItem => ({
          company,
          match: {
            tier: "current_name",
            field: "none",
            matchedValue: "",
            precisionScore: 0,
            isApproximate: false,
            editDistance: 0,
            ocrCorrections: 0,
            label: "Filtered result",
            verificationWarning: null,
          },
        }),
      )
      .sort(compareResults);

    return {
      state: "filtered_browse",
      results: browsed,
      filters,
      meta: {
        rawQuery: query,
        effectiveQuery: "",
        totalDatasetCount: records.length,
        unfilteredCount: records.length,
        filteredCount: browsed.length,
        hasApproximateCinMatches: false,
      },
      guidance: null,
    };
  }

  const cinCandidate = normalizeCin(trimmed);
  if (cinCandidate.length === 0) {
    return {
      state: "invalid_input",
      results: [],
      filters,
      meta: {
        rawQuery: query,
        effectiveQuery: "",
        totalDatasetCount: records.length,
        unfilteredCount: 0,
        filteredCount: 0,
        hasApproximateCinMatches: false,
      },
      guidance: makeGuidance(
        "No searchable characters found",
        "Your query contains only punctuation or symbols.",
        [
          "Enter letters from a current or previous company name.",
          "Enter digits or characters from a company_number (CIN).",
        ],
      ),
    };
  }

  const cinMode = isCinIntent(trimmed, cinCandidate);
  let unfilteredMatches: SearchResultItem[];
  let effectiveQuery: string;

  if (cinMode) {
    effectiveQuery = cinCandidate;
    unfilteredMatches = matchByCin(records, cinCandidate, config);
  } else {
    const queryParts = normalizeCompanyName(trimmed);
    if (queryParts.coreTokens.length === 0) {
      return {
        state: "guidance_or_broad",
        results: [],
        filters,
        meta: {
          rawQuery: query,
          effectiveQuery: queryParts.normalized,
          totalDatasetCount: records.length,
          unfilteredCount: 0,
          filteredCount: 0,
          hasApproximateCinMatches: false,
        },
        guidance: makeGuidance(
          "Please be more specific",
          "Legal suffixes like Private Limited, Pvt Ltd, Limited, or India match most companies and cannot narrow your search.",
          [
            "Add the company's distinctive name (for example, Devgiri Chemicals).",
            "Search by company_number (CIN) for an exact legal match.",
          ],
        ),
      };
    }

    effectiveQuery = queryParts.core;
    unfilteredMatches = matchByName(records, queryParts);
  }

  unfilteredMatches.sort(compareResults);
  const filteredMatches = filtersActive
    ? unfilteredMatches.filter((item) => matchesFilters(item.company, filters))
    : unfilteredMatches;

  if (filteredMatches.length > 0) {
    return {
      state: "results",
      results: filteredMatches,
      filters,
      meta: {
        rawQuery: query,
        effectiveQuery,
        totalDatasetCount: records.length,
        unfilteredCount: unfilteredMatches.length,
        filteredCount: filteredMatches.length,
        hasApproximateCinMatches: filteredMatches.some(
          (item) => item.match.tier === "cin_fuzzy",
        ),
      },
      guidance: null,
    };
  }

  if (unfilteredMatches.length > 0) {
    const count = unfilteredMatches.length;
    return {
      state: "filtered_out",
      results: [],
      filters,
      meta: {
        rawQuery: query,
        effectiveQuery,
        totalDatasetCount: records.length,
        unfilteredCount: count,
        filteredCount: 0,
        hasApproximateCinMatches: false,
      },
      guidance: makeGuidance(
        "No matches under active filters",
        `${count} matching compan${count === 1 ? "y exists" : "ies exist"} in other states or statuses.`,
        [
          "Clear one or both filters to view matching companies.",
          "Verify whether the company is registered in a different state or status (such as Strike Off or Amalgamated).",
        ],
        true,
        false,
      ),
    };
  }

  return {
    state: "zero_results",
    results: [],
    filters,
    meta: {
      rawQuery: query,
      effectiveQuery,
      totalDatasetCount: records.length,
      unfilteredCount: 0,
      filteredCount: 0,
      hasApproximateCinMatches: false,
    },
    guidance: cinMode
      ? makeGuidance(
          "No matching company number found",
          "No registered company matched that company_number, even allowing controlled spelling and OCR checks.",
          [
            "Check the 21-character company_number format (e.g., U61825MH1991PTC101233).",
            "Try searching by the last 6 digits or by the company's current or previous name.",
          ],
          filtersActive,
        )
      : makeGuidance(
          "No matching companies found",
          filtersActive
            ? "We could not find a company matching that query anywhere in the registry — even outside your active filters."
            : "We could not find a company matching that current name or previous name.",
          [
            "Check spelling or try fewer words.",
            "Remove legal suffixes such as Private Limited or Pvt Ltd.",
            "Try searching by a former name or 21-character company_number (CIN).",
          ],
          filtersActive,
        ),
  };
}
