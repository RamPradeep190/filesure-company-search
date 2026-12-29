import type { CompanyDisplay, CompanySearchKeys } from "../../types/index.ts";
import { LEGAL_STOPWORDS } from "./constants.ts";

export interface NormalizedNameParts {
  readonly normalized: string;
  readonly core: string;
  readonly coreTokens: readonly string[];
  readonly hasIndiaModifier: boolean;
  readonly hasParenIndia: boolean;
}

const PAREN_INDIA_RE = /\(\s*india\s*\)/i;
const INDIA_WORD_RE = /\bindia\b/;
const NON_ALNUM_RE = /[^a-z0-9]+/g;
const MULTI_SPACE_RE = /\s+/g;
const CIN_STRIP_RE = /[^a-z0-9]/gi;
const PRIVATE_SUFFIX_RE = /\b(?:private|pvt)\s+(?:limited|ltd)\b/g;
const STANDALONE_LTD_RE = /\bltd\b/g;

/**
 * Collapses internal whitespace runs and trims leading/trailing whitespace.
 * Pure plain-text operation; safe for arbitrary user input.
 */
export function normalizeWhitespace(raw: string): string {
  return raw.trim().replace(MULTI_SPACE_RE, " ");
}

/**
 * Canonicalizes a CIN / company registration number query or field value
 * by removing spaces, hyphens, slashes, and punctuation and uppercasing.
 */
export function normalizeCin(raw: string): string {
  return raw.replace(CIN_STRIP_RE, "").toUpperCase();
}

/**
 * Converts arbitrary plain text into lowercase alphanumeric tokens separated by
 * single spaces. Strips punctuation, parentheses, dots, hyphens, and emojis.
 */
export function sanitizeToWords(raw: string): string {
  return raw.toLowerCase().replace(NON_ALNUM_RE, " ").trim().replace(MULTI_SPACE_RE, " ");
}

/**
 * Canonicalizes Indian corporate legal suffix variations on already-sanitized
 * lowercase word text:
 *   "pvt ltd" / "pvt limited" / "private ltd" / "private limited" -> "private limited"
 *   standalone "ltd" -> "limited"
 */
export function canonicalizeLegalSuffix(sanitizedLowerText: string): string {
  if (sanitizedLowerText.length === 0) {
    return "";
  }
  return sanitizedLowerText
    .replace(PRIVATE_SUFFIX_RE, "private limited")
    .replace(STANDALONE_LTD_RE, "limited")
    .trim()
    .replace(MULTI_SPACE_RE, " ");
}

/**
 * Normalizes a company name (current name, previous name, or user query) into
 * matching keys while keeping modifier signals ("India" / "(India)") intact.
 * Reused identically by Phase 3 ingestion and Phase 4 query processing.
 */
export function normalizeCompanyName(raw: string): NormalizedNameParts {
  const hasParenIndia = PAREN_INDIA_RE.test(raw);
  const wordsOnly = sanitizeToWords(raw);
  const hasIndiaModifier = hasParenIndia || INDIA_WORD_RE.test(wordsOnly);
  const normalized = canonicalizeLegalSuffix(wordsOnly);

  if (normalized.length === 0) {
    return {
      normalized: "",
      core: "",
      coreTokens: [],
      hasIndiaModifier,
      hasParenIndia,
    };
  }

  const coreTokens = normalized
    .split(" ")
    .filter((token) => token.length > 0 && !LEGAL_STOPWORDS.has(token));

  return {
    normalized,
    core: coreTokens.join(" "),
    coreTokens,
    hasIndiaModifier,
    hasParenIndia,
  };
}

/**
 * Builds precomputed search-only keys from preserved legal display fields.
 * Original display strings are never mutated.
 */
export function buildCompanySearchKeys(display: CompanyDisplay): CompanySearchKeys {
  const current = normalizeCompanyName(display.name);
  const previous =
    display.oldName !== null && display.oldName.trim().length > 0
      ? normalizeCompanyName(display.oldName)
      : null;

  return {
    cinNormalized: normalizeCin(display.companyNumber),
    nameNormalized: current.normalized,
    nameCore: current.core,
    nameCoreTokens: current.coreTokens,
    nameHasIndiaModifier: current.hasIndiaModifier,
    nameHasParenIndia: current.hasParenIndia,
    oldNameNormalized: previous !== null ? previous.normalized : null,
    oldNameCore: previous !== null ? previous.core : null,
    oldNameCoreTokens: previous !== null ? previous.coreTokens : [],
  };
}
