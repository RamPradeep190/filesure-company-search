import rawCompanies from "./companies.generated.json";
import type { CompanyRecord } from "../types/index.ts";

/**
 * Validated, normalized company dataset generated at build time from companies.csv
 * by `npm run data:generate` (Phase 3). Do not edit companies.generated.json manually.
 */
export const companies: readonly CompanyRecord[] = rawCompanies as readonly CompanyRecord[];
