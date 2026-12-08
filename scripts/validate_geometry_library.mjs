#!/usr/bin/env node
// Validate the authoritative CIVITA Generic and Standardized Geometry Libraries.
//
// Usage (from the civita-schema root):
//   node scripts/validate_geometry_library.mjs [--strict]
//     [--standard-geometry-library=standard_geometry_library.json]
//     [--synthetic-test-fixture] [--release-baseline=<git revision>] [library.json]
//
// Stages:
//   1. structural  JSON Schema Draft 2020-12 validation against
//                  geometry_library.schema.json (requires Ajv and ajv-formats)
//   2. semantic    internal consistency checks and expression parsing
//   3. figures     SVG, PDF, TikZ source, and shared style files
//   4. standard-library structural
//                  JSON Schema validation of standard_geometry_library.json
//                  against standard_geometry_library.schema.json
//   5. standard-library semantic
//                  identifiers, designations, lifecycle status, and nominal parameters checked
//                  against the validated Generic Geometry Library
//   6. standard-library immutability and allocation
//                  compare against origin/main and its first-parent history.
//                  --release-baseline and CIVITA_STANDARD_GEOMETRY_BASELINE_REF
//                  can assert the expected revision of that authoritative ref.
//
// --synthetic-test-fixture validates a synthetic test library, whose
// identifiers must lie in GLOB-SGEO9000 to GLOB-SGEO9999. Without it the
// production range GLOB-SGEO0001 to GLOB-SGEO8999 applies. The immutability
// stage does not apply to synthetic fixtures and is reported as NOT APPLICABLE.
//
// Dependencies are located through normal module resolution or CIVITA_AJV_DIR.
// If either is unavailable, the structural stage is reported as SKIPPED.
// Production validation fails when it cannot verify the historical baseline,
// even without --strict. With --strict any skipped stage fails the command.
// Exit status: 0 if no executed stage failed, 1 otherwise.

import path from "node:path";
import { readFileSync, realpathSync } from "node:fs";
import {
  REPOSITORY_ROOT,
  loadAjv,
  compileLibrarySchema,
  validateLibraryStructure,
  validateLibrarySemantics,
  checkFigureReferences,
  compileStandardGeometryLibrarySchema,
  validateStandardGeometryLibraryStructure,
  validateStandardGeometryLibrarySemantics,
  readReleaseBaseline,
  compareWithReleaseBaseline,
  validateStandardGeometryAllocations,
} from "./geometry_library_validation.mjs";

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const fileArgument = args.find((a) => !a.startsWith("--"));
const libraryPath = path.resolve(REPOSITORY_ROOT, fileArgument ?? "libraries/geometry/geometry_library.json");
const standardLibraryOption = args.find((a) => a.startsWith("--standard-geometry-library="));
const syntheticTestFixture = args.includes("--synthetic-test-fixture");
const baselineOption = args.find((a) => a.startsWith("--release-baseline="));
const baselineRef = baselineOption?.slice("--release-baseline=".length) ?? process.env.CIVITA_STANDARD_GEOMETRY_BASELINE_REF ?? "origin/main";
const productionLibraryPath = path.join(REPOSITORY_ROOT, "libraries/geometry/standard_geometry_library.json");
const standardLibraryPath = standardLibraryOption
  ? path.resolve(REPOSITORY_ROOT, standardLibraryOption.slice("--standard-geometry-library=".length))
  : productionLibraryPath;

const results = [];
const report = (stage, status, detail, errors = []) => {
  results.push({ stage, status });
  console.log(`[${status}] ${stage}${detail ? ` - ${detail}` : ""}`);
  for (const error of errors) console.log(`    ${error.message}`);
};

let library;
try {
  library = JSON.parse(readFileSync(libraryPath, "utf8"));
  report("parse", "PASSED", path.relative(REPOSITORY_ROOT, libraryPath) || libraryPath);
} catch (error) {
  report("parse", "FAILED", `${libraryPath}: ${error.message}`);
  process.exit(1);
}

const ajv = await loadAjv();
if (ajv.unavailable) {
  report("structural", "SKIPPED", ajv.unavailable);
} else {
  try {
    const compiled = compileLibrarySchema(ajv);
    const { valid, errors } = validateLibraryStructure(compiled, library);
    report("structural", valid ? "PASSED" : "FAILED", `geometry_library.schema.json via ${ajv.source}`, errors);
  } catch (error) {
    report("structural", "FAILED", `schema compilation failed: ${error.message}`);
  }
}

const semantic = validateLibrarySemantics(library);
const geometryCount = Object.keys(library.geometries ?? {}).length;
report("semantic", semantic.valid ? "PASSED" : "FAILED", `${geometryCount} geometry definitions`, semantic.errors);

try {
  const figures = checkFigureReferences(library);
  report("figures", figures.valid ? "PASSED" : "FAILED", `${figures.checked.length} files checked`, figures.errors);
} catch (error) {
  report("figures", "FAILED", error.message);
}

let standardLibrary;
try {
  if (syntheticTestFixture && realpathSync(standardLibraryPath) === realpathSync(productionLibraryPath)) {
    throw new Error("--synthetic-test-fixture requires a separate synthetic library file");
  }
  standardLibrary = JSON.parse(readFileSync(standardLibraryPath, "utf8"));
  report("standard-library parse", "PASSED", path.relative(REPOSITORY_ROOT, standardLibraryPath) || standardLibraryPath);
} catch (error) {
  report("standard-library parse", "FAILED", `${standardLibraryPath}: ${error.message}`);
}
if (standardLibrary !== undefined) {
  let standardCompiled;
  if (ajv.unavailable) {
    report("standard-library structural", "SKIPPED", ajv.unavailable);
  } else {
    try {
      standardCompiled = compileStandardGeometryLibrarySchema(ajv);
      const { valid, errors } = validateStandardGeometryLibraryStructure(standardCompiled, standardLibrary);
      report("standard-library structural", valid ? "PASSED" : "FAILED", `standard_geometry_library.schema.json via ${ajv.source}`, errors);
    } catch (error) {
      report("standard-library structural", "FAILED", `schema compilation failed: ${error.message}`);
    }
  }
  const standardLibrarySemantic = validateStandardGeometryLibrarySemantics(standardLibrary, library, { identifierRange: syntheticTestFixture ? "synthetic_test" : "production" });
  const entryCount = Array.isArray(standardLibrary?.entries) ? standardLibrary.entries.length : 0;
  report("standard-library semantic", standardLibrarySemantic.valid ? "PASSED" : "FAILED", `${entryCount} standardized geometry entries${syntheticTestFixture ? " (synthetic test fixture)" : ""}`, standardLibrarySemantic.errors);

  if (syntheticTestFixture) {
    // Synthetic fixtures are never released; their immutability rules are exercised by the automated tests.
    report("standard-library immutability", "NOT APPLICABLE", "synthetic test fixture");
  } else {
    const baseline = readReleaseBaseline({ ref: baselineRef, authoritativeRef: "refs/remotes/origin/main" });
    if (baseline.status === "unavailable") {
      report("standard-library immutability", "FAILED", `release baseline unavailable: ${baseline.reason}`);
    } else if (!standardCompiled) {
      report("standard-library immutability", "FAILED", "structural validation is required to verify the baseline");
    } else {
      const baselineErrors = baseline.library
        ? validateStandardGeometryLibraryStructure(standardCompiled, baseline.library).errors : [];
      if (baseline.library && !baselineErrors.length) {
        baselineErrors.push(...validateStandardGeometryLibrarySemantics(baseline.library, library).errors);
      }
      if (baselineErrors.length) {
        report("standard-library immutability", "FAILED", "release baseline is invalid", baselineErrors);
      } else {
        const comparison = compareWithReleaseBaseline(standardLibrary, baseline.library);
        const allocation = validateStandardGeometryAllocations(standardLibrary, baseline);
        const where = `${baselineRef} (${baseline.commit.slice(0, 12)})`;
        const notes = [
          baseline.status === "absent" ? "library absent at baseline" : null,
          `${comparison.baseline_released} released definitions protected`,
          comparison.newly_released.length ? `newly released: ${comparison.newly_released.join(", ")}` : null,
          comparison.newly_deprecated.length ? `newly deprecated: ${comparison.newly_deprecated.join(", ")}` : null,
        ].filter(Boolean).join("; ");
        report("standard-library immutability", comparison.valid ? "PASSED" : "FAILED", `against ${where}: ${notes}`, comparison.errors);
        report("standard-library allocation", allocation.valid ? "PASSED" : "FAILED", `against ${where}`, allocation.errors);
      }
    }
  }
}

const failed = results.some((r) => r.status === "FAILED") || (strict && results.some((r) => r.status === "SKIPPED"));
console.log(failed ? "Geometry Library validation FAILED." : `Geometry Library validation completed${results.some((r) => r.status === "SKIPPED") ? " with skipped stages" : ""}.`);
process.exit(failed ? 1 : 0);
