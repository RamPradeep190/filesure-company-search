export type CompanyState =
  | "Delhi"
  | "Gujarat"
  | "Karnataka"
  | "Kerala"
  | "Maharashtra"
  | "Rajasthan"
  | "Tamil Nadu"
  | "Telangana"
  | "Uttar Pradesh"
  | "West Bengal";

export type CompanyStatus =
  | "Active"
  | "Amalgamated"
  | "Strike Off"
  | "Under Liquidation";

export type EntityType = "PTC" | "PLC";

/**
 * Exact legal display values preserved verbatim from companies.csv.
 * Normalized matching keys live separately in CompanySearchKeys.
 */
export interface CompanyDisplay {
  readonly companyNumber: string;
  readonly name: string;
  readonly oldName: string | null;
  readonly state: CompanyState;
  readonly incorporated: string;
  readonly status: CompanyStatus;
  readonly paidUpCapitalInr: number;
}

/**
 * Precomputed search-only keys populated by the Phase 3 data pipeline.
 * Never rendered verbatim as legal company text.
 */
export interface CompanySearchKeys {
  readonly cinNormalized: string;
  readonly nameNormalized: string;
  readonly nameCore: string;
  readonly nameCoreTokens: readonly string[];
  readonly nameHasIndiaModifier: boolean;
  readonly nameHasParenIndia: boolean;
  readonly oldNameNormalized: string | null;
  readonly oldNameCore: string | null;
  readonly oldNameCoreTokens: readonly string[];
}

export interface CompanyRecord extends CompanyDisplay {
  readonly entityType: EntityType;
  readonly searchKeys: CompanySearchKeys;
}
