import { brotliCompressSync, gzipSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import {
  COMPANY_STATES,
  COMPANY_STATUSES,
  buildCompanySearchKeys,
} from "../src/lib/search/index.ts";
import type {
  CompanyDisplay,
  CompanyRecord,
  CompanyState,
  CompanyStatus,
  EntityType,
} from "../src/types/index.ts";

export const EXPECTED_CSV_HEADERS = [
  "company_number",
  "name",
  "old_name",
  "state",
  "incorporated",
  "status",
  "paid_up_capital_inr",
] as const;

export const STATE_CODE_TO_NAME: Readonly<Record<string, CompanyState>> = {
  DL: "Delhi",
  GJ: "Gujarat",
  KA: "Karnataka",
  KL: "Kerala",
  MH: "Maharashtra",
  RJ: "Rajasthan",
  TG: "Telangana",
  TN: "Tamil Nadu",
  UP: "Uttar Pradesh",
  WB: "West Bengal",
};

const ALLOWED_STATES = new Set<string>(COMPANY_STATES);
const ALLOWED_STATUSES = new Set<string>(COMPANY_STATUSES);
const CIN_PATTERN = /^([UL])(\d{5})([A-Z]{2})(\d{4})(PTC|PLC)(\d{6})$/;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const POSITIVE_INT_PATTERN = /^\d+$/;
const DOUBLE_SPACE_PATTERN = / {2,}/;

export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  readonly severity: ValidationSeverity;
  readonly row: number;
  readonly field: string;
  readonly code: string;
  readonly message: string;
  readonly value: string;
}

export interface IngestionSummary {
  readonly totalRows: number;
  readonly validCount: number;
  readonly skippedCount: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly uniqueCinCount: number;
  readonly exactDuplicateNameGroups: number;
  readonly exactDuplicateNameRows: number;
  readonly oldNamePopulatedCount: number;
  readonly oldNameEmptyCount: number;
  readonly stateCounts: Readonly<Record<string, number>>;
  readonly statusCounts: Readonly<Record<string, number>>;
  readonly entityTypeCounts: Readonly<Record<EntityType, number>>;
}

export interface IngestionResult {
  readonly records: readonly CompanyRecord[];
  readonly summary: IngestionSummary;
  readonly errors: readonly ValidationIssue[];
  readonly warnings: readonly ValidationIssue[];
}

export interface PayloadMetrics {
  readonly csvBytes: number;
  readonly jsonBytes: number;
  readonly gzipBytes: number;
  readonly brotliBytes: number;
}

function isValidCalendarDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function hasPrivateIndicator(name: string): boolean {
  return /\b(?:private|pvt)\b/i.test(name);
}

function incrementCount(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

function buildSummary(
  totalRows: number,
  records: readonly CompanyRecord[],
  errors: readonly ValidationIssue[],
  warnings: readonly ValidationIssue[],
): IngestionSummary {
  const nameCounts = new Map<string, number>();
  const stateCounts: Record<string, number> = {};
  const statusCounts: Record<string, number> = {};
  const entityTypeCounts: Record<EntityType, number> = { PTC: 0, PLC: 0 };
  let oldNamePopulatedCount = 0;

  for (const record of records) {
    nameCounts.set(record.name, (nameCounts.get(record.name) ?? 0) + 1);
    incrementCount(stateCounts, record.state);
    incrementCount(statusCounts, record.status);
    entityTypeCounts[record.entityType] += 1;
    if (record.oldName !== null) {
      oldNamePopulatedCount += 1;
    }
  }

  let exactDuplicateNameGroups = 0;
  let exactDuplicateNameRows = 0;
  for (const count of nameCounts.values()) {
    if (count > 1) {
      exactDuplicateNameGroups += 1;
      exactDuplicateNameRows += count;
    }
  }

  return {
    totalRows,
    validCount: records.length,
    skippedCount: totalRows - records.length,
    errorCount: errors.length,
    warningCount: warnings.length,
    uniqueCinCount: new Set(records.map((r) => r.companyNumber)).size,
    exactDuplicateNameGroups,
    exactDuplicateNameRows,
    oldNamePopulatedCount,
    oldNameEmptyCount: records.length - oldNamePopulatedCount,
    stateCounts,
    statusCounts,
    entityTypeCounts,
  };
}

/**
 * Parses, validates, and normalizes CSV company data using csv-parse (RFC 4180).
 * Original legal display values are preserved verbatim; identical names with
 * unique company numbers are retained as independent records.
 */
export function validateAndNormalizeCsv(csvText: string): IngestionResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const records: CompanyRecord[] = [];
  const seenCins = new Set<string>();

  let rawRows: string[][];
  try {
    rawRows = parse(csvText, {
      bom: true,
      columns: false,
      skip_empty_lines: false,
      trim: false,
      relax_column_count: false,
    }) as string[][];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    errors.push({
      severity: "error",
      row: 1,
      field: "csv",
      code: "CSV_PARSE_ERROR",
      message: `Failed to parse CSV: ${message}`,
      value: "",
    });
    return {
      records: [],
      summary: buildSummary(0, [], errors, warnings),
      errors,
      warnings,
    };
  }

  if (rawRows.length === 0) {
    errors.push({
      severity: "error",
      row: 1,
      field: "header",
      code: "EMPTY_CSV",
      message: "CSV file is empty and contains no header row.",
      value: "",
    });
    return {
      records: [],
      summary: buildSummary(0, [], errors, warnings),
      errors,
      warnings,
    };
  }

  const headerRow = rawRows[0] ?? [];
  const normalizedHeader = headerRow.map((cell) => cell.trim());
  const headerMatches =
    normalizedHeader.length === EXPECTED_CSV_HEADERS.length &&
    EXPECTED_CSV_HEADERS.every((expected, idx) => normalizedHeader[idx] === expected);

  if (!headerMatches) {
    errors.push({
      severity: "error",
      row: 1,
      field: "header",
      code: "INVALID_HEADER",
      message: `Expected header [${EXPECTED_CSV_HEADERS.join(", ")}], received [${headerRow.join(", ")}].`,
      value: headerRow.join(","),
    });
    return {
      records: [],
      summary: buildSummary(0, [], errors, warnings),
      errors,
      warnings,
    };
  }

  const dataRows = rawRows.slice(1);
  let totalRows = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2;
    const cells = dataRows[i];
    if (cells === undefined) {
      continue;
    }

    // Ignore trailing single empty line artifact only if strictly 1 empty cell at EOF
    if (cells.length === 1 && cells[0] === "" && i === dataRows.length - 1) {
      continue;
    }

    totalRows += 1;

    if (cells.length !== EXPECTED_CSV_HEADERS.length) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "row",
        code: "INVALID_COLUMN_COUNT",
        message: `Expected ${EXPECTED_CSV_HEADERS.length} columns, received ${cells.length}.`,
        value: cells.join(","),
      });
      continue;
    }

    const rowErrorsStart = errors.length;
    const getField = (idx: number, fieldName: string): string => {
      const raw = cells[idx] ?? "";
      const trimmed = raw.trim();
      if (raw !== trimmed) {
        warnings.push({
          severity: "warning",
          row: rowNumber,
          field: fieldName,
          code: "WHITESPACE_PADDING",
          message: `Field "${fieldName}" had leading or trailing whitespace.`,
          value: raw,
        });
      } else if (DOUBLE_SPACE_PATTERN.test(raw)) {
        warnings.push({
          severity: "warning",
          row: rowNumber,
          field: fieldName,
          code: "REPEATED_WHITESPACE",
          message: `Field "${fieldName}" contains repeated internal spaces.`,
          value: raw,
        });
      }
      return trimmed;
    };

    const companyNumber = getField(0, "company_number");
    const name = getField(1, "name");
    const oldNameRaw = getField(2, "old_name");
    const stateRaw = getField(3, "state");
    const incorporated = getField(4, "incorporated");
    const statusRaw = getField(5, "status");
    const capitalRaw = getField(6, "paid_up_capital_inr");

    if (companyNumber.length === 0) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "company_number",
        code: "MISSING_REQUIRED_FIELD",
        message: "company_number is required.",
        value: companyNumber,
      });
    }

    const cinMatch = CIN_PATTERN.exec(companyNumber);
    let entityType: EntityType = "PTC";
    if (companyNumber.length > 0 && cinMatch === null) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "company_number",
        code: "INVALID_CIN_FORMAT",
        message: `company_number "${companyNumber}" does not match ^([UL])(\\d{5})([A-Z]{2})(\\d{4})(PTC|PLC)(\\d{6})$.`,
        value: companyNumber,
      });
    } else if (cinMatch !== null) {
      const stateCode = cinMatch[3] ?? "";
      const cinYear = cinMatch[4] ?? "";
      const cinEntityType = cinMatch[5] as EntityType;
      entityType = cinEntityType;

      if (seenCins.has(companyNumber)) {
        errors.push({
          severity: "error",
          row: rowNumber,
          field: "company_number",
          code: "DUPLICATE_CIN",
          message: `Duplicate company_number "${companyNumber}" found; each record must have a unique registration number.`,
          value: companyNumber,
        });
      } else {
        seenCins.add(companyNumber);
      }

      const expectedState = STATE_CODE_TO_NAME[stateCode];
      if (stateRaw.length > 0 && expectedState !== undefined && expectedState !== stateRaw) {
        errors.push({
          severity: "error",
          row: rowNumber,
          field: "company_number",
          code: "CIN_STATE_MISMATCH",
          message: `CIN state code "${stateCode}" expects "${expectedState}", found "${stateRaw}".`,
          value: companyNumber,
        });
      }

      if (incorporated.length >= 4 && isValidCalendarDate(incorporated) && cinYear !== incorporated.slice(0, 4)) {
        errors.push({
          severity: "error",
          row: rowNumber,
          field: "company_number",
          code: "CIN_YEAR_MISMATCH",
          message: `CIN year "${cinYear}" does not match incorporated year "${incorporated.slice(0, 4)}".`,
          value: companyNumber,
        });
      }

      if (name.length > 0) {
        const isPrivate = hasPrivateIndicator(name);
        if ((cinEntityType === "PTC" && !isPrivate) || (cinEntityType === "PLC" && isPrivate)) {
          errors.push({
            severity: "error",
            row: rowNumber,
            field: "name",
            code: "ENTITY_TYPE_SUFFIX_MISMATCH",
            message: `CIN entity type "${cinEntityType}" conflicts with company name "${name}".`,
            value: name,
          });
        }
      }

      if (oldNameRaw.length > 0) {
        const isOldPrivate = hasPrivateIndicator(oldNameRaw);
        if ((cinEntityType === "PTC" && !isOldPrivate) || (cinEntityType === "PLC" && isOldPrivate)) {
          errors.push({
            severity: "error",
            row: rowNumber,
            field: "old_name",
            code: "OLD_NAME_TYPE_MISMATCH",
            message: `CIN entity type "${cinEntityType}" conflicts with old_name "${oldNameRaw}".`,
            value: oldNameRaw,
          });
        }
      }
    }

    if (name.length === 0) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "name",
        code: "MISSING_REQUIRED_FIELD",
        message: "name is required.",
        value: name,
      });
    }

    if (!ALLOWED_STATES.has(stateRaw)) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "state",
        code: "INVALID_STATE",
        message: `Unknown state "${stateRaw}".`,
        value: stateRaw,
      });
    }

    if (!isValidCalendarDate(incorporated)) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "incorporated",
        code: "INVALID_DATE",
        message: `Invalid ISO calendar date "${incorporated}".`,
        value: incorporated,
      });
    }

    if (!ALLOWED_STATUSES.has(statusRaw)) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "status",
        code: "INVALID_STATUS",
        message: `Unknown status "${statusRaw}".`,
        value: statusRaw,
      });
    }

    let paidUpCapitalInr = 0;
    if (!POSITIVE_INT_PATTERN.test(capitalRaw)) {
      errors.push({
        severity: "error",
        row: rowNumber,
        field: "paid_up_capital_inr",
        code: "INVALID_CAPITAL",
        message: `paid_up_capital_inr must be a positive integer, received "${capitalRaw}".`,
        value: capitalRaw,
      });
    } else {
      const parsed = Number(capitalRaw);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        errors.push({
          severity: "error",
          row: rowNumber,
          field: "paid_up_capital_inr",
          code: "INVALID_CAPITAL",
          message: `paid_up_capital_inr must be a positive safe integer, received "${capitalRaw}".`,
          value: capitalRaw,
        });
      } else {
        paidUpCapitalInr = parsed;
      }
    }

    if (errors.length > rowErrorsStart) {
      continue;
    }

    const display: CompanyDisplay = {
      companyNumber,
      name,
      oldName: oldNameRaw.length > 0 ? oldNameRaw : null,
      state: stateRaw as CompanyState,
      incorporated,
      status: statusRaw as CompanyStatus,
      paidUpCapitalInr,
    };

    records.push({
      ...display,
      entityType,
      searchKeys: buildCompanySearchKeys(display),
    });
  }

  return {
    records,
    summary: buildSummary(totalRows, records, errors, warnings),
    errors,
    warnings,
  };
}

export function serializeRecords(records: readonly CompanyRecord[]): string {
  return JSON.stringify(records);
}

export function measurePayloadSizes(
  csvText: string,
  serializedJson: string,
): PayloadMetrics {
  const csvBuffer = Buffer.from(csvText, "utf8");
  const jsonBuffer = Buffer.from(serializedJson, "utf8");
  return {
    csvBytes: csvBuffer.byteLength,
    jsonBytes: jsonBuffer.byteLength,
    gzipBytes: gzipSync(jsonBuffer, { level: 9 }).byteLength,
    brotliBytes: brotliCompressSync(jsonBuffer).byteLength,
  };
}
