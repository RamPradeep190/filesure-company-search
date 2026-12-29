import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  measurePayloadSizes,
  serializeRecords,
  validateAndNormalizeCsv,
} from "./data-pipeline.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const CSV_PATH = path.join(ROOT_DIR, "companies.csv");
const OUTPUT_DIR = path.join(ROOT_DIR, "src", "data");
const OUTPUT_JSON_PATH = path.join(OUTPUT_DIR, "companies.generated.json");

function main(): number {
  const csvText = readFileSync(CSV_PATH, "utf8");
  const result = validateAndNormalizeCsv(csvText);

  if (result.warnings.length > 0) {
    console.warn(`Warnings (${result.warnings.length}):`);
    for (const warning of result.warnings) {
      console.warn(
        `  [row ${warning.row}] ${warning.field} (${warning.code}): ${warning.message}`,
      );
    }
  }

  if (result.errors.length > 0) {
    console.error(`Validation failed with ${result.errors.length} error(s):`);
    for (const error of result.errors) {
      console.error(
        `  [row ${error.row}] ${error.field} (${error.code}): ${error.message}`,
      );
    }
    return 1;
  }

  const jsonText = serializeRecords(result.records);
  mkdirSync(OUTPUT_DIR, { recursive: true });
  writeFileSync(OUTPUT_JSON_PATH, jsonText, "utf8");

  const metrics = measurePayloadSizes(csvText, jsonText);
  const { summary } = result;
  console.log("Phase 3 data pipeline succeeded:");
  console.log(
    `  Records: ${summary.validCount}/${summary.totalRows} valid (unique CINs: ${summary.uniqueCinCount}, duplicate name groups: ${summary.exactDuplicateNameGroups} covering ${summary.exactDuplicateNameRows} rows)`,
  );
  console.log(
    `  Old names: ${summary.oldNamePopulatedCount} populated, ${summary.oldNameEmptyCount} null | Types: PTC=${summary.entityTypeCounts.PTC}, PLC=${summary.entityTypeCounts.PLC}`,
  );
  console.log(
    `  Warnings: ${summary.warningCount} | Errors: ${summary.errorCount}`,
  );
  console.log(
    `  Payload: CSV=${metrics.csvBytes} B | JSON=${metrics.jsonBytes} B (${(metrics.jsonBytes / 1024).toFixed(2)} KiB) | gzip=${metrics.gzipBytes} B (${(metrics.gzipBytes / 1024).toFixed(2)} KiB) | brotli=${metrics.brotliBytes} B (${(metrics.brotliBytes / 1024).toFixed(2)} KiB)`,
  );
  console.log(`  Output: ${path.relative(ROOT_DIR, OUTPUT_JSON_PATH)}`);
  return 0;
}

process.exitCode = main();
