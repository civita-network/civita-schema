// Regression tests of the CIVITA-wide Physical Quantities Library (CIVITA-ADR-EDB-0023, DAT-D14; Task 08.10).
// The fixtures under tests/fixtures/physical_quantities are synthetic test data, not CIVITA scientific definitions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DIMENSION_ONE, ISQ_BASE_QUANTITIES, checkPhysicalQuantitiesLibrary, createPhysicalQuantityLookup, equalDimensions,
  formatDimension, isDimension, raiseDimension,
} from "../scripts/physical_quantities_validation.mjs";
import { validatePhysicalQuantitiesLibrary } from "../scripts/validate_physical_quantities.mjs";

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const library = read("libraries/physical_quantities/physical_quantities.json");
const categories = read("libraries/physical_quantities/physical_quantity_categories.json");
const register = read("libraries/physical_quantities/reconciliation_register.json");
const synthetic = read("tests/fixtures/physical_quantities/synthetic_library.json");
const syntheticCategories = read("tests/fixtures/physical_quantities/synthetic_categories.json");
const clone = (value) => structuredClone(value);
const issuesOf = (lib, cats = syntheticCategories) => validatePhysicalQuantitiesLibrary(lib, cats);

test("authoritative library: valid draft resource with no adopted entry pending PQ-P01 and PQ-P02", () => {
  assert.deepEqual(issuesOf(library, categories), []);
  assert.equal(library.metadata.version, "1.0.0");
  assert.equal(library.metadata.status, "draft");
  assert.deepEqual(library.entries, [], "no entry is adopted before explicit approval (DAT-D14)");
  assert.deepEqual(categories.entries, [], "no category is adopted before explicit approval (DAT-D14)");
  assert.match(library.metadata.description, /PQ-P01/);
  assert.equal(library.categories_vocabulary, "physical_quantity_categories.json");
});

test("synthetic library: schema and scientific consistency checks pass", () => {
  assert.deepEqual(issuesOf(synthetic), []);
});

test("rejects duplicate identifiers, noncanonical identifiers and undeclared properties", () => {
  const duplicate = clone(synthetic);
  duplicate.entries.push(clone(duplicate.entries[0]));
  assert.ok(issuesOf(duplicate).some(({ message }) => /duplicated/.test(message)));
  const noncanonical = clone(synthetic);
  noncanonical.entries[0].term = "Synthetic-Force";
  assert.ok(issuesOf(noncanonical).length > 0);
  const extra = clone(synthetic);
  extra.entries[0].units = "N";
  assert.ok(issuesOf(extra).some(({ path }) => /units/.test(path) || path === "/entries/0"));
});

test("requires a definition, a complete dimensional definition and an adopted category", () => {
  for (const key of ["definition", "dimension", "category"]) {
    const missing = clone(synthetic);
    delete missing.entries[0][key];
    assert.ok(issuesOf(missing).length > 0, key);
  }
  const incomplete = clone(synthetic);
  delete incomplete.entries[0].dimension.luminous_intensity;
  assert.ok(issuesOf(incomplete).some(({ path }) => /dimension/.test(path)));
  const third = clone(synthetic);
  third.entries[0].dimension.length = 1 / 3;
  assert.ok(issuesOf(third).some(({ path }) => /dimension/.test(path)), "exponents are integers or half-integers");
  const category = clone(synthetic);
  category.entries[0].category = "synthetic_unadopted";
  assert.ok(issuesOf(category).some(({ message }) => /not an adopted category/.test(message)));
  assert.ok(issuesOf(synthetic, categories).some(({ message }) => /not an adopted category/.test(message)),
    "no synthetic entry is admissible against the empty authoritative categories");
});

test("broader quantities resolve without self-reference or cycles; aliases are not identifiers", () => {
  const unresolved = clone(synthetic);
  unresolved.entries[3].broader_quantity = "synthetic_missing";
  assert.ok(issuesOf(unresolved).some(({ message }) => /is not an entry/.test(message)));
  const self = clone(synthetic);
  self.entries[3].broader_quantity = "synthetic_strength";
  assert.ok(issuesOf(self).some(({ message }) => /itself/.test(message)));
  const cycle = clone(synthetic);
  cycle.entries[1].broader_quantity = "synthetic_strength";
  assert.ok(issuesOf(cycle).some(({ message }) => /cycle/.test(message)));
  const alias = clone(synthetic);
  alias.entries[0].aliases = ["synthetic_stress"];
  assert.ok(issuesOf(alias).some(({ message }) => /identifier, not an alias/.test(message)));
  const shared = clone(synthetic);
  shared.entries[0].aliases = ["synthetic sigma"];
  assert.ok(issuesOf(shared).some(({ message }) => /alias of/.test(message)));
});

test("distinct quantities with coinciding dimensions, including dimensionless quantities, remain distinct", () => {
  const lookup = createPhysicalQuantityLookup(synthetic);
  const stress = lookup("synthetic_stress").entry;
  const pressure = lookup("synthetic_pressure").entry;
  assert.ok(equalDimensions(stress.dimension, pressure.dimension));
  assert.notEqual(stress.term, pressure.term);
  assert.ok(equalDimensions(lookup("synthetic_strain").entry.dimension, DIMENSION_ONE));
  assert.ok(equalDimensions(lookup("synthetic_rotation").entry.dimension, DIMENSION_ONE));
});

test("lookup distinguishes adopted, unknown and unavailable quantities", () => {
  assert.equal(createPhysicalQuantityLookup(synthetic)("synthetic_force").status, "adopted");
  assert.equal(createPhysicalQuantityLookup(synthetic)("force").status, "unknown");
  assert.equal(createPhysicalQuantityLookup(library)("force").status, "unknown");
  assert.equal(createPhysicalQuantityLookup(undefined)("force").status, "unavailable");
});

test("dimensional utilities", () => {
  assert.equal(ISQ_BASE_QUANTITIES.length, 7);
  const stress = synthetic.entries[1].dimension;
  assert.ok(isDimension(stress));
  assert.equal(formatDimension(stress), "L^-1 M T^-2");
  assert.equal(formatDimension(raiseDimension(stress, 2)), "L^-2 M^2 T^-4");
  assert.equal(formatDimension(raiseDimension(stress, 0)), "1");
  assert.equal(formatDimension(synthetic.entries[6].dimension), "L^-0.5 M T^-2");
  assert.ok(!isDimension({ ...stress, length: Number.NaN }));
});

test("reconciliation register: reviewed sources recorded without modifying accepted entities", () => {
  assert.equal(register.metadata.status, "draft");
  const bySource = (name) => register.records.filter(({ source }) => source === name);
  const loading = bySource("Loading Histories");
  assert.equal(loading.length, 61, "all 61 Loading Histories quantities are reviewed");
  assert.equal(new Set(loading.map(({ identifier }) => identifier)).size, 61);
  assert.equal(bySource("Measurement Devices").length, 4);
  for (const record of register.records) {
    assert.ok(record.action.startsWith("none") || record.action.startsWith("preserved"), record.identifier);
    assert.ok(typeof record.relation === "string" && record.relation.length > 0);
  }
  const other = register.records.find(({ identifier }) => identifier === "other");
  assert.equal(other.proposed_library_term, null, "fallback terms are never mapped");
});
