import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXPECTED_CSV_HEADERS,
  measurePayloadSizes,
  serializeRecords,
  validateAndNormalizeCsv,
} from "../../scripts/data-pipeline.ts";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const CSV_PATH = path.join(ROOT, "companies.csv");
const GENERATED_JSON_PATH = path.join(
  ROOT,
  "src",
  "data",
  "companies.generated.json",
);
const HEADER_LINE = EXPECTED_CSV_HEADERS.join(",");

describe("Phase 3 CSV ingestion and validation pipeline", () => {
  const csvText = readFileSync(CSV_PATH, "utf8");

  it("validates all 600 companies.csv records with zero errors and zero warnings", () => {
    const result = validateAndNormalizeCsv(csvText);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.summary.totalRows).toBe(600);
    expect(result.summary.validCount).toBe(600);
    expect(result.summary.skippedCount).toBe(0);
    expect(result.summary.uniqueCinCount).toBe(600);
    expect(result.summary.oldNamePopulatedCount).toBe(90);
    expect(result.summary.oldNameEmptyCount).toBe(510);
    expect(result.summary.entityTypeCounts).toEqual({ PTC: 506, PLC: 94 });
    expect(Object.keys(result.summary.stateCounts)).toHaveLength(10);
    expect(Object.keys(result.summary.statusCounts)).toHaveLength(4);
    expect(result.summary.exactDuplicateNameGroups).toBe(132);
    expect(result.summary.exactDuplicateNameRows).toBe(308);
  });

  it("preserves original legal names, abbreviations, parentheses, and CINs verbatim", () => {
    const result = validateAndNormalizeCsv(csvText);
    const byCin = new Map(result.records.map((r) => [r.companyNumber, r]));

    const quillon = byCin.get("U91543WB1991PTC100411");
    expect(quillon).toBeDefined();
    expect(quillon?.name).toBe("Quillon Agro India Private Limited");
    expect(quillon?.oldName).toBe("Everline Foods Pvt Ltd");
    expect(quillon?.searchKeys.oldNameNormalized).toBe(
      "everline foods private limited",
    );
    expect(quillon?.searchKeys.oldNameCore).toBe("everline foods");
    expect(quillon?.searchKeys.nameHasIndiaModifier).toBe(true);

    const lotusfield = byCin.get("U79601GJ1996PLC163431");
    expect(lotusfield).toBeDefined();
    expect(lotusfield?.name).toBe("Lotusfield Chemicals (India) Limited");
    expect(lotusfield?.entityType).toBe("PLC");
    expect(lotusfield?.searchKeys.nameHasParenIndia).toBe(true);
    expect(lotusfield?.searchKeys.nameCore).toBe("lotusfield chemicals");
    expect(lotusfield?.oldName).toBe("Devgiri Chemicals Limited");
  });

  it("preserves identical company names as independent records keyed by unique CIN", () => {
    const result = validateAndNormalizeCsv(csvText);

    const manthan = result.records.filter(
      (r) => r.name === "Manthan Logistics Private Limited",
    );
    expect(manthan).toHaveLength(5);
    expect(new Set(manthan.map((r) => r.companyNumber)).size).toBe(5);

    const devgiriTnActive = result.records.filter(
      (r) =>
        r.name === "Devgiri Chemicals Private Limited" &&
        r.state === "Tamil Nadu" &&
        r.status === "Active",
    );
    expect(devgiriTnActive.map((r) => r.companyNumber).sort()).toEqual([
      "U52469TN2007PTC116303",
      "U82121TN2018PTC174117",
    ]);
  });

  it("matches the generated JSON artifact byte-for-byte with measured non-zero sizes", () => {
    const result = validateAndNormalizeCsv(csvText);
    const serialized = serializeRecords(result.records);
    const onDisk = readFileSync(GENERATED_JSON_PATH, "utf8");
    expect(onDisk).toBe(serialized);

    const metrics = measurePayloadSizes(csvText, serialized);
    expect(metrics.csvBytes).toBe(61117);
    expect(metrics.jsonBytes).toBeGreaterThan(metrics.csvBytes);
    expect(metrics.gzipBytes).toBeGreaterThan(0);
    expect(metrics.gzipBytes).toBeLessThan(metrics.jsonBytes);
    expect(metrics.brotliBytes).toBeGreaterThan(0);
    expect(metrics.brotliBytes).toBeLessThan(metrics.jsonBytes);
  }, 15_000);

  it("handles UTF-8 BOM, RFC 4180 quotes, blank old_name, and whitespace padding safely", () => {
    const sample =
      "\uFEFF" +
      `${HEADER_LINE}\n` +
      'U61825MH1991PTC101233,"Bluepeak Chemicals Private Limited",   ,  Maharashtra  ,1991-09-28,Active,38800000\n';

    const result = validateAndNormalizeCsv(sample);
    expect(result.errors).toEqual([]);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.oldName).toBeNull();
    expect(result.records[0]?.state).toBe("Maharashtra");
    expect(result.warnings.some((w) => w.code === "WHITESPACE_PADDING")).toBe(
      true,
    );
  });

  it("reports meaningful errors for bad headers, empty CSV, and malformed CSV quotes", () => {
    const emptyResult = validateAndNormalizeCsv("");
    expect(emptyResult.errors[0]?.code).toBe("EMPTY_CSV");

    const badHeader = validateAndNormalizeCsv("cin,title\n1,Test\n");
    expect(badHeader.errors[0]?.code).toBe("INVALID_HEADER");

    const unclosedQuote = validateAndNormalizeCsv(
      `${HEADER_LINE}\nU61825MH1991PTC101233,"Unclosed Name,,Maharashtra,1991-09-28,Active,38800000\n`,
    );
    expect(unclosedQuote.errors[0]?.code).toBe("CSV_PARSE_ERROR");
  });

  it("rejects malformed rows, duplicate CINs, cross-field mismatches, invalid dates, and bad capital", () => {
    const badCsv = [
      HEADER_LINE,
      // Row 2: valid anchor row
      "U61825MH1991PTC101233,Bluepeak Chemicals Private Limited,,Maharashtra,1991-09-28,Active,38800000",
      // Row 3: duplicate CIN
      "U61825MH1991PTC101233,Another Name Private Limited,,Maharashtra,1991-09-28,Active,1000000",
      // Row 4: bad CIN format + unknown state + bad date + unknown status + non-integer capital
      "BAD_CIN,,Bad Old,Atlantis,2023-02-30,Dormant,-500",
      // Row 5: state mismatch + year mismatch + PTC/PLC mismatches on name and old_name
      "U12345KA2000PTC100001,Test Infra Limited,Old Infra Limited,Maharashtra,2005-06-10,Active,100.5",
      // Row 6: zero capital
      "U12345DL2010PLC100002,Test Steel Limited,,Delhi,2010-01-01,Active,0",
    ].join("\n");

    const result = validateAndNormalizeCsv(badCsv);
    expect(result.records).toHaveLength(1);
    expect(result.summary.skippedCount).toBe(4);

    const codes = result.errors.map((e) => `${e.row}:${e.code}`);
    expect(codes).toContain("3:DUPLICATE_CIN");
    expect(codes).toContain("4:INVALID_CIN_FORMAT");
    expect(codes).toContain("4:MISSING_REQUIRED_FIELD");
    expect(codes).toContain("4:INVALID_STATE");
    expect(codes).toContain("4:INVALID_DATE");
    expect(codes).toContain("4:INVALID_STATUS");
    expect(codes).toContain("4:INVALID_CAPITAL");
    expect(codes).toContain("5:CIN_STATE_MISMATCH");
    expect(codes).toContain("5:CIN_YEAR_MISMATCH");
    expect(codes).toContain("5:ENTITY_TYPE_SUFFIX_MISMATCH");
    expect(codes).toContain("5:OLD_NAME_TYPE_MISMATCH");
    expect(codes).toContain("5:INVALID_CAPITAL");
    expect(codes).toContain("6:INVALID_CAPITAL");

    const wrongCols = validateAndNormalizeCsv(
      `${HEADER_LINE}\nU61825MH1991PTC101233,Only Two\n`,
    );
    expect(wrongCols.errors[0]?.code).toBe("CSV_PARSE_ERROR");
  });
});
