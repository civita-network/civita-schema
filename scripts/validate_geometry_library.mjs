#!/usr/bin/env node
// Validate the authoritative CIVITA Geometry Library and the Geometry
// Standards controlled vocabulary.
//
// Usage (from the civita-schema root):
//   node scripts/validate_geometry_library.mjs [--strict]
//     [--geometry-standards=geometry_standards.json] [library.json]
//
// Stages:
//   1. structural  JSON Schema Draft 2020-12 validation against
//                  geometry_library.schema.json (requires Ajv and ajv-formats)
//   2. semantic    internal consistency checks and expression parsing
//   3. figures     SVG, PDF, TikZ source, and shared style files
//   4. geometry-standards structural
//                  duplicate keys and JSON Schema validation of
//                  geometry_standards.json against geometry_standards.schema.json
//   5. geometry-standards semantic
//                  sources, generic geometry references, parameter coverage,
//                  exact evaluation of the mapping expressions, unit
//                  conversion, rounding, source conditions, bounds, and
//                  constraints, checked against the validated Geometry Library
//
// Dependencies are located through normal module resolution or CIVITA_AJV_DIR.
// If either is unavailable, the structural stages are reported as SKIPPED.
// With --strict any skipped stage fails the command.
// Exit status: 0 if no executed stage failed, 1 otherwise.

import path from "node:path";
import { readFileSync } from "node:fs";
import {
  REPOSITORY_ROOT,
  loadAjv,
  compileLibrarySchema,
  validateLibraryStructure,
  validateLibrarySemantics,
  checkFigureReferences,
} from "./geometry_library_validation.mjs";
import {
  GEOMETRY_STANDARDS_PATH,
  compileGeometryStandardsSchema,
  validateGeometryStandardsStructure,
  validateGeometryStandardsSemantics,
  findDuplicateKeys,
} from "./geometry_standards_validation.mjs";

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const fileArgument = args.find((a) => !a.startsWith("--"));
const libraryPath = path.resolve(REPOSITORY_ROOT, fileArgument ?? "libraries/geometry/geometry_library.json");
const standardsOption = args.find((a) => a.startsWith("--geometry-standards="));
const standardsPath = path.resolve(REPOSITORY_ROOT, standardsOption ? standardsOption.slice("--geometry-standards=".length) : GEOMETRY_STANDARDS_PATH);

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

let standards;
let standardsText;
try {
  standardsText = readFileSync(standardsPath, "utf8");
  standards = JSON.parse(standardsText);
  report("geometry-standards parse", "PASSED", path.relative(REPOSITORY_ROOT, standardsPath) || standardsPath);
} catch (error) {
  report("geometry-standards parse", "FAILED", `${standardsPath}: ${error.message}`);
}
if (standards !== undefined) {
  const duplicates = findDuplicateKeys(standardsText).map(({ path: where, key }) => ({ message: `${where}: duplicate key ${JSON.stringify(key)}` }));
  if (ajv.unavailable) {
    report("geometry-standards structural", duplicates.length ? "FAILED" : "SKIPPED", ajv.unavailable, duplicates);
  } else {
    try {
      const { valid, errors } = validateGeometryStandardsStructure(compileGeometryStandardsSchema(ajv), standards);
      report("geometry-standards structural", valid && !duplicates.length ? "PASSED" : "FAILED", `geometry_standards.schema.json via ${ajv.source}`, [...duplicates, ...errors]);
    } catch (error) {
      report("geometry-standards structural", "FAILED", `schema compilation failed: ${error.message}`);
    }
  }
  const standardsSemantic = validateGeometryStandardsSemantics(standards, library);
  const entries = Object.values(standards?.entries ?? {});
  const exact = entries.filter((e) => e?.representation === "exact").length;
  report("geometry-standards semantic", standardsSemantic.valid ? "PASSED" : "FAILED", `${entries.length} terms (${exact} exact, ${entries.length - exact} approximate)`, standardsSemantic.errors);
}

const failed = results.some((r) => r.status === "FAILED") || (strict && results.some((r) => r.status === "SKIPPED"));
console.log(failed ? "Geometry Library validation FAILED." : `Geometry Library validation completed${results.some((r) => r.status === "SKIPPED") ? " with skipped stages" : ""}.`);
process.exit(failed ? 1 : 0);
