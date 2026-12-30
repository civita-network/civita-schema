// Validates the CIVITA-wide Physical Quantities Library (Task 08.10): JSON Schema conformance of the library and
// scientific consistency checks of scripts/physical_quantities_validation.mjs. Usage:
//   node scripts/validate_physical_quantities.mjs [library.json [categories.json]]
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { CATEGORIES_PATH, LIBRARY_PATH, SCHEMA_PATH, checkPhysicalQuantitiesLibrary } from "./physical_quantities_validation.mjs";

const require = createRequire(import.meta.url);
const Ajv2020 = require("ajv/dist/2020").default;
const root = new URL("../", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));

export function validatePhysicalQuantitiesLibrary(library, categories, schema = read(SCHEMA_PATH)) {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  ajv.addKeyword("metadata");
  const validate = ajv.compile(schema);
  const issues = validate(library) ? [] : validate.errors.map((error) => ({ path: error.instancePath || "/", message: error.message }));
  return [...issues, ...checkPhysicalQuantitiesLibrary(library, categories)];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [libraryPath = LIBRARY_PATH, categoriesPath = CATEGORIES_PATH] = process.argv.slice(2);
  const issues = validatePhysicalQuantitiesLibrary(read(libraryPath), read(categoriesPath));
  for (const { path, message } of issues) console.error(`${path}: ${message}`);
  if (issues.length) process.exit(1);
  const count = read(libraryPath).entries.length;
  console.log(`Physical Quantities Library valid: ${count} ${count === 1 ? "entry" : "entries"}.`);
}
