// Automated tests for the CIVITA Standardized Geometry Library and for
// geometry records that reference it.
// Run from the civita-schema root:
//   npm ci
//   npm run test:geometry
//
// All standardized geometry entries used here come from
// tests/fixtures/synthetic_standard_geometry_library.json. They are synthetic,
// use the reserved GLOB-SGEO9xxx range, and describe no real standard.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  REPOSITORY_ROOT,
  readJson,
  loadAjv,
  compileStandardGeometryLibrarySchema,
  validateStandardGeometryLibraryStructure,
  validateStandardGeometryLibrarySemantics,
  checkReleasedEntryImmutability,
  readReleaseBaseline,
  compareWithReleaseBaseline,
  validateGeometryRecordSemantics,
  resolveStandardGeometry,
  VALIDATION_CONTEXTS,
} from "../scripts/geometry_library_validation.mjs";

const LIBRARY = readJson("libraries/geometry/geometry_library.json");
const STANDARD_LIBRARY = readJson("libraries/geometry/standard_geometry_library.json");
const SYNTHETIC = readJson("tests/fixtures/synthetic_standard_geometry_library.json");
const SYNTHETIC_RELEASED = readJson("tests/fixtures/synthetic_standard_geometry_library_released_reference.json");
const { NEW_SUBMISSION, HISTORICAL_DATASET } = VALIDATION_CONTEXTS;
const CONTEXTS = [NEW_SUBMISSION, HISTORICAL_DATASET];

const ajvBundle = await loadAjv({});
assert.equal(ajvBundle.unavailable, undefined, ajvBundle.unavailable);
const compiled = compileStandardGeometryLibrarySchema(ajvBundle);
const structural = (standardLibrary) => validateStandardGeometryLibraryStructure(compiled, standardLibrary);
const SYNTHETIC_RANGE = { identifierRange: "synthetic_test" };
const semanticCodes = (standardLibrary, library = LIBRARY) => validateStandardGeometryLibrarySemantics(standardLibrary, library, SYNTHETIC_RANGE).errors.map((e) => e.code);
const codes = (result) => result.errors.map((e) => e.code);
const synthetic = () => structuredClone(SYNTHETIC);
const syntheticEntry = (id) => structuredClone(resolveStandardGeometry(SYNTHETIC, id));
const withEntry = (entry) => {
  const v = synthetic();
  v.entries = [entry];
  v.deprecations = v.deprecations.filter((d) => d.standard_geometry_id === entry.standard_geometry_id);
  return v;
};
const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === "object" && deepFreeze(v)); return Object.freeze(o); };

const id = (name) => LIBRARY.geometries[name].geometry_type_id;
const version = (name) => LIBRARY.geometries[name].version;

// Generic reference instances (identical to the Generic Geometry Library regression instances).
const GENERIC_INSTANCES = {
  prism: { length: 400, thickness: 100, depth: 100 },
  cube: { length: 150 },
  cylinder: { length: 200, diameter: 100 },
  notched_prism: { length: 500, thickness: 100, depth: 150, notch_offset: 0, notch_depth: 50, notch_width: 10 },
  dogbone: {
    length: 170, width: 112, dogbone_central_length: 46, dogbone_central_width: 52,
    dogbone_head_length: 32, dogbone_thickness: 24, transition_type: "curved_transition",
  },
  ell_shape: { thickness: 40, ell_length_1: 150, ell_depth_1: 130, ell_length_2: 50, ell_depth_2: 80 },
  notched_cylinder: { length: 300, diameter: 150, notch_depth: 30, notch_width: 10 },
};
const genericRecord = (name, parameters = GENERIC_INSTANCES[name]) => ({
  geometry_id: "GEO0001", source_id: "SRC0001",
  geometry_type_id: id(name), geometry_type_version: version(name), parameters: structuredClone(parameters),
});

// Synthetic standardized records.
const CYLINDER_STANDARD = {
  geometry_id: "GEO0002", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9001",
  geometry_type_id: "GLOB-GEO0003", geometry_type_version: "1.0.0",
  parameters: { diameter: 152.4, length: 304.8 },
};
const DOGBONE_STANDARD = {
  geometry_id: "GEO0003", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9003",
  geometry_type_id: "GLOB-GEO0005", geometry_type_version: "1.0.0",
  parameters: {
    width: 112, dogbone_central_width: 52, dogbone_thickness: 24, transition_type: "curved_transition",
    length: 170, dogbone_central_length: 46, dogbone_head_length: 32,
  },
};
const DEPRECATED_STANDARD = {
  geometry_id: "GEO0005", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9005",
  geometry_type_id: "GLOB-GEO0003", geometry_type_version: "1.0.0",
  parameters: { diameter: 101.6, length: 203.2 },
};
const DRAFT_STANDARD = {
  geometry_id: "GEO0006", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9006",
  geometry_type_id: "GLOB-GEO0001", geometry_type_version: "1.0.0",
  parameters: { thickness: 312.42, depth: 312.42, length: 1200 },
};
const record = (base, changes = {}) => ({ ...structuredClone(base), ...structuredClone(changes) });
const withParameters = (base, changes) => record(base, { parameters: { ...base.parameters, ...changes } });
const withoutParameter = (base, name) => { const r = record(base); delete r.parameters[name]; return r; };
const checkRecord = (r, { standardLibrary = SYNTHETIC, library = LIBRARY, context = NEW_SUBMISSION } = {}) =>
  validateGeometryRecordSemantics(library, standardLibrary, r, { context });

describe("integer nominal parameters (synthetic standard)", () => {
  const integerStandard = (count = 2, originalUnit = "1") => {
    const library = structuredClone(LIBRARY);
    const geometry = structuredClone(library.geometries.cylinder);
    Object.assign(geometry, { name: "test_cylinder", geometry_type_id: "GLOB-GEO0099" });
    geometry.parameters.push({
      name: "test_count", type: "integer", unit: "1", required: true, minimum: 0, description: "Synthetic count.",
    });
    geometry.geometric_constraints = [{ left: "test_count * diameter", operator: "<=", right: "2 * diameter" }];
    geometry.derived_parameters = [{
      name: "test_total", type: "number", unit: "mm", expression: "test_count * diameter", maximum: 304.8,
      description: "Synthetic test quantity.",
    }];
    library.geometries.test_cylinder = geometry;
    const entry = syntheticEntry("GLOB-SGEO9001");
    entry.geometry_type_id = geometry.geometry_type_id;
    entry.nominal_parameters.test_count = count;
    entry.original_dimensions.push({ parameter: "test_count", original_value: String(count), original_unit: originalUnit });
    return { library, standardLibrary: withEntry(entry) };
  };

  test("accepts an integer nominal value with explicit original unit 1 and <= at equality", () => {
    const { library, standardLibrary } = integerStandard();
    assert.deepEqual(structural(standardLibrary).errors, []);
    assert.deepEqual(semanticCodes(standardLibrary, library), []);
    const input = { ...CYLINDER_STANDARD, geometry_type_id: "GLOB-GEO0099", parameters: { ...CYLINDER_STANDARD.parameters, test_count: 2 } };
    const checked = checkRecord(input, { library, standardLibrary });
    assert.deepEqual(checked.errors, []);
    assert.deepEqual(checked.derived_parameters, { test_total: 304.8 });
    input.parameters.test_count = 1.5;
    assert.deepEqual(codes(checkRecord(input, { library, standardLibrary })), ["standard_parameter_mismatch", "type_mismatch"]);
  });

  test("rejects fractional and string nominal values using the generic integer definition", () => {
    for (const value of [1.5, "2"]) {
      const { library, standardLibrary } = integerStandard(value);
      assert.deepEqual(structural(standardLibrary).errors, []);
      assert.ok(semanticCodes(standardLibrary, library).includes("type_mismatch"));
    }
  });

  test("evaluates nominal constraints and derived bounds using integer values", () => {
    const { library, standardLibrary } = integerStandard(3);
    assert.deepEqual(semanticCodes(standardLibrary, library), ["nominal_constraint_violation", "nominal_derived_bound_violation"]);
  });

  test("keeps source unit and value coverage and rejects unknown units", () => {
    const { library, standardLibrary } = integerStandard();
    const dimensions = standardLibrary.entries[0].original_dimensions;
    const countDimension = dimensions.pop();
    assert.deepEqual(semanticCodes(standardLibrary, library), ["missing_original_dimension"]);
    dimensions.push(countDimension);
    for (const unit of ["unitless", "constructor"]) {
      countDimension.original_unit = unit;
      assert.deepEqual(semanticCodes(standardLibrary, library), ["unsupported_original_unit"]);
    }
    countDimension.original_unit = "mm";
    assert.deepEqual(semanticCodes(standardLibrary, library), ["unsupported_conversion"]);
    delete countDimension.original_unit;
    assert.equal(structural(standardLibrary).valid, false);
    assert.deepEqual(semanticCodes(standardLibrary, library), ["original_dimension_unit"]);
  });
});

// ---------------------------------------------------------------------------

describe("authoritative Standardized Geometry Library", () => {
  test("is structurally valid", () => assert.deepEqual(structural(STANDARD_LIBRARY).errors, []));
  test("is semantically valid against the Generic Geometry Library", () => {
    assert.deepEqual(validateStandardGeometryLibrarySemantics(STANDARD_LIBRARY, LIBRARY).errors, []);
  });
  test("is a draft library specification at its pre-release version, referenced through standard_geometry", () => {
    assert.equal(STANDARD_LIBRARY.metadata.id, "civita.common.standard_geometry_library");
    assert.equal(STANDARD_LIBRARY.metadata.type, "library");
    assert.equal(STANDARD_LIBRARY.metadata.version, "1.0.0");
    assert.equal(STANDARD_LIBRARY.metadata.status, "draft");
    assert.equal(STANDARD_LIBRARY.library_name, "standard_geometry_library");
    assert.equal(STANDARD_LIBRARY.field_name, "standard_geometry");
  });
  test("contains no entries until entries are scientifically approved", () => {
    assert.deepEqual(STANDARD_LIBRARY.entries, []);
  });
  test("contains no synthetic test identifiers", () => {
    for (const entry of STANDARD_LIBRARY.entries) assert.doesNotMatch(entry.standard_geometry_id, /^GLOB-SGEO9/);
  });
});

describe("immutability of released definitions", () => {
  test("the authoritative library matches its Git release baseline (origin/main)", () => {
    const baseline = readReleaseBaseline({ ref: "origin/main" });
    assert.notEqual(baseline.status, "unavailable", baseline.reason);
    assert.deepEqual(compareWithReleaseBaseline(STANDARD_LIBRARY, baseline.library ?? null).errors, []);
  });
  test("the synthetic library matches its snapshot, including a released -> deprecated transition", () => {
    assert.deepEqual(checkReleasedEntryImmutability(SYNTHETIC, SYNTHETIC_RELEASED).errors, []);
    assert.equal(resolveStandardGeometry(SYNTHETIC, "GLOB-SGEO9005").status, "deprecated");
    assert.equal(resolveStandardGeometry(SYNTHETIC_RELEASED, "GLOB-SGEO9005").status, "released");
  });
  const immutabilityCodes = (mutate) => {
    const v = synthetic(); mutate(v);
    return checkReleasedEntryImmutability(v, SYNTHETIC_RELEASED).errors.map((e) => e.code);
  };
  const entryOf = (v, x) => v.entries.find((e) => e.standard_geometry_id === x);
  test("a modified nominal value of a released entry is detected", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9001").nominal_parameters.diameter = 152.5; }), ["released_entry_modified"]);
  });
  test("a modified nominal value of a deprecated entry is detected", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9005").nominal_parameters.diameter = 101.5; }), ["released_entry_modified"]);
  });
  test("a modified original value string of a released entry is detected", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9001").original_dimensions[0].original_value = "6.0"; }), ["released_entry_modified"]);
  });
  test("added or removed descriptive properties of a released entry are detected", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9002").notes = "added later"; }), ["released_entry_modified"]);
    assert.deepEqual(immutabilityCodes((v) => { delete entryOf(v, "GLOB-SGEO9001").display_name; }), ["released_entry_modified"]);
  });
  test("removal of a released entry is detected", () => {
    assert.deepEqual(immutabilityCodes((v) => { v.entries = v.entries.filter((e) => e.standard_geometry_id !== "GLOB-SGEO9002"); }), ["released_entry_removed"]);
  });
  test("a released entry returned to draft is detected", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9001").status = "draft"; }), ["released_entry_status"]);
  });
  test("the released -> deprecated transition alone is permitted", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9001").status = "deprecated"; }), []);
  });
  test("a released or deprecated entry absent from the snapshot is detected", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9006").status = "released"; }), ["unrecorded_release"]);
  });
  test("a snapshot that records a definition with another status is rejected", () => {
    const snapshot = structuredClone(SYNTHETIC_RELEASED); snapshot.entries[0].status = "deprecated";
    assert.deepEqual(checkReleasedEntryImmutability(SYNTHETIC, snapshot).errors.map((e) => e.code), ["snapshot_status"]);
  });
  test("draft entries may still change", () => {
    assert.deepEqual(immutabilityCodes((v) => { entryOf(v, "GLOB-SGEO9006").approximations = ["Chamfers omitted."]; }), []);
  });
});

describe("synthetic library fixture", () => {
  test("is clearly identified as synthetic", () => {
    assert.match(SYNTHETIC.metadata.title, /^SYNTHETIC TEST FIXTURE/);
    for (const entry of SYNTHETIC.entries) {
      assert.match(entry.standard_geometry_id, /^GLOB-SGEO9[0-9]{3}$/);
      assert.match(entry.authoritative_reference.citation, /SYNTHETIC/);
    }
  });
  test("is structurally valid", () => assert.deepEqual(structural(SYNTHETIC).errors, []));
  test("is semantically valid", () => assert.deepEqual(validateStandardGeometryLibrarySemantics(SYNTHETIC, LIBRARY, SYNTHETIC_RANGE).errors, []));
  test("covers all three lifecycle states", () => {
    assert.deepEqual([...new Set(SYNTHETIC.entries.map((e) => e.status))].sort(), ["deprecated", "draft", "released"]);
  });
  test("different editions with unchanged dimensions have distinct identifiers", () => {
    const [a, b] = ["GLOB-SGEO9001", "GLOB-SGEO9002"].map((x) => resolveStandardGeometry(SYNTHETIC, x));
    assert.equal(a.designation, b.designation);
    assert.notEqual(a.edition, b.edition);
    assert.deepEqual(a.nominal_parameters, b.nominal_parameters);
  });
  test("each entry references exactly one generic geometry type and version", () => {
    for (const entry of SYNTHETIC.entries) {
      assert.equal(typeof entry.geometry_type_id, "string");
      assert.equal(typeof entry.geometry_type_version, "string");
      const matches = Object.values(LIBRARY.geometries).filter((g) => g.geometry_type_id === entry.geometry_type_id && g.version === entry.geometry_type_version);
      assert.equal(matches.length, 1, entry.standard_geometry_id);
    }
  });
});

describe("original dimensional precision", () => {
  test("original values are kept as written, including trailing zeros", () => {
    const dims = resolveStandardGeometry(SYNTHETIC, "GLOB-SGEO9006").original_dimensions;
    assert.deepEqual(dims.map((d) => [d.original_value, d.original_unit]), [["12.30", "in"], ["12.30", "in"]]);
    const raw = JSON.stringify(SYNTHETIC);
    assert.ok(raw.includes('"original_value":"12.30"'));
    assert.ok(raw.includes('"original_value":"4.00"'));
  });
  test("canonical nominal values remain JSON numbers", () => {
    for (const entry of SYNTHETIC.entries) {
      for (const d of entry.original_dimensions ?? []) assert.equal(typeof entry.nominal_parameters[d.parameter], "number");
    }
  });
  test("validation does not alter original dimension strings", () => {
    const v = deepFreeze(synthetic());
    const before = JSON.stringify(v);
    validateStandardGeometryLibrarySemantics(v, LIBRARY);
    structural(v);
    assert.equal(JSON.stringify(v), before);
  });
  for (const [label, value] of [["a number", 12.3], ["scientific notation", "1.23e1"], ["a leading decimal point", ".5"], ["a trailing decimal point", "12."], ["a unit suffix", "12.30 in"]]) {
    test(`original value as ${label} is rejected`, () => {
      const entry = syntheticEntry("GLOB-SGEO9006"); entry.original_dimensions[0].original_value = value;
      assert.equal(structural(withEntry(entry)).valid, false);
      assert.ok(semanticCodes(withEntry(entry)).includes("original_dimension_value"));
    });
  }
  test("missing original unit is rejected", () => {
    const entry = syntheticEntry("GLOB-SGEO9006"); delete entry.original_dimensions[0].original_unit;
    assert.equal(structural(withEntry(entry)).valid, false);
    assert.deepEqual(semanticCodes(withEntry(entry)), ["original_dimension_unit"]);
  });
  test("former value and unit property names are rejected", () => {
    const entry = syntheticEntry("GLOB-SGEO9001"); entry.original_dimensions = [{ parameter: "diameter", value: "6", unit: "in" }];
    assert.equal(structural(withEntry(entry)).valid, false);
  });
});

describe("library structural validation", () => {
  for (const field of ["standard_geometry_id", "status", "issuing_organization", "standard_reference", "edition", "designation",
    "geometry_type_id", "geometry_type_version", "nominal_parameters", "authoritative_reference", "approximations"]) {
    test(`missing ${field} is rejected`, () => {
      const entry = syntheticEntry("GLOB-SGEO9001"); delete entry[field];
      assert.equal(structural(withEntry(entry)).valid, false);
    });
  }
  test("unknown entry property is rejected", () => {
    assert.equal(structural(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), category: "other" })).valid, false);
  });
  test("a second generic geometry reference is rejected", () => {
    assert.equal(structural(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), geometry_types: ["GLOB-GEO0001"] })).valid, false);
  });
  test("empty nominal_parameters is rejected", () => {
    assert.equal(structural(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), nominal_parameters: {} })).valid, false);
  });
  test("blank edition is rejected", () => {
    assert.equal(structural(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), edition: "  " })).valid, false);
  });
  test("malformed identifier is rejected", () => {
    for (const bad of ["SGEO9001", "GLOB-SGEO901", "GLOB-GEO0003", "glob-sgeo9001"]) {
      assert.equal(structural(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), standard_geometry_id: bad })).valid, false, bad);
    }
  });
  test("lifecycle states other than draft, released, and deprecated are rejected", () => {
    for (const status of ["approved", "withdrawn", "superseded"]) {
      const v = withEntry({ ...syntheticEntry("GLOB-SGEO9001"), status });
      assert.equal(structural(v).valid, false, status);
      assert.deepEqual(semanticCodes(v), ["lifecycle_status"]);
    }
  });
  test("the former vocabulary_name key is rejected", () => {
    const v = synthetic(); delete v.library_name; v.vocabulary_name = "standard_geometry_types";
    assert.equal(structural(v).valid, false);
  });
});

describe("library semantic validation", () => {
  test("duplicate identifier", () => {
    const v = synthetic(); v.entries.push({ ...syntheticEntry("GLOB-SGEO9003"), standard_geometry_id: "GLOB-SGEO9001", edition: "2099" });
    assert.ok(semanticCodes(v).includes("duplicate_id"));
  });
  test("same designation and edition of the same standard under two identifiers", () => {
    const v = synthetic(); v.entries.push({ ...syntheticEntry("GLOB-SGEO9001"), standard_geometry_id: "GLOB-SGEO9099" });
    assert.deepEqual(semanticCodes(v), ["duplicate_designation"]);
  });
  test("fallback designation", () => {
    for (const designation of ["other", "Other", " unknown "]) {
      assert.deepEqual(semanticCodes(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), designation })), ["fallback_designation"]);
    }
  });
  test("unresolved generic geometry type", () => {
    assert.deepEqual(semanticCodes(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), geometry_type_id: "GLOB-GEO0999" })), ["unresolved_geometry_type"]);
  });
  test("unresolved generic geometry version", () => {
    assert.deepEqual(semanticCodes(withEntry({ ...syntheticEntry("GLOB-SGEO9001"), geometry_type_version: "2.0.0" })), ["unresolved_geometry_type"]);
  });
  test("nominal parameter unknown to the generic geometry", () => {
    const entry = syntheticEntry("GLOB-SGEO9001"); entry.nominal_parameters.flange_width = 300;
    assert.deepEqual(semanticCodes(withEntry(entry)), ["unknown_parameter"]);
  });
  test("derived parameter fixed as a nominal parameter", () => {
    const entry = syntheticEntry("GLOB-SGEO9003"); entry.nominal_parameters.dogbone_transition_width = 30;
    assert.deepEqual(semanticCodes(withEntry(entry)), ["derived_parameter_supplied"]);
  });
  test("nominal parameter of the wrong type", () => {
    const entry = syntheticEntry("GLOB-SGEO9001"); entry.nominal_parameters.diameter = "152.4";
    assert.ok(semanticCodes(withEntry(entry)).includes("type_mismatch"));
  });
  test("nominal parameter outside its generic bounds", () => {
    const entry = syntheticEntry("GLOB-SGEO9001");
    entry.nominal_parameters.diameter = 0;
    entry.original_dimensions[0].original_value = "0";
    assert.deepEqual(semanticCodes(withEntry(entry)), ["bound_violation"]);
  });
  test("nominal categorical value outside its enum", () => {
    const entry = syntheticEntry("GLOB-SGEO9003"); entry.nominal_parameters.transition_type = "rounded";
    assert.deepEqual(semanticCodes(withEntry(entry)), ["enum_violation"]);
  });
  test("geometric constraint fully determined and violated by nominal values", () => {
    const entry = syntheticEntry("GLOB-SGEO9003"); entry.nominal_parameters.dogbone_central_width = 112;
    entry.original_dimensions.find(({ parameter }) => parameter === "dogbone_central_width").original_value = "112";
    // width > dogbone_central_width fails, and the derived transition width (0) violates its bound.
    assert.deepEqual(semanticCodes(withEntry(entry)), ["nominal_constraint_violation", "nominal_derived_bound_violation"]);
  });
  test("constraints involving contributor parameters are deferred to the record", () => {
    assert.deepEqual(semanticCodes(withEntry(syntheticEntry("GLOB-SGEO9003"))), []);
  });
  test("original dimension of a parameter that is not nominal", () => {
    const entry = syntheticEntry("GLOB-SGEO9001"); entry.original_dimensions.push({ parameter: "length", original_value: "12", original_unit: "in" });
    assert.deepEqual(semanticCodes(withEntry(entry)), ["original_dimension_unknown_parameter"]);
  });
  test("duplicate original dimension", () => {
    const entry = syntheticEntry("GLOB-SGEO9001"); entry.original_dimensions.push({ parameter: "diameter", original_value: "6.0", original_unit: "in" });
    assert.deepEqual(semanticCodes(withEntry(entry)), ["duplicate_original_dimension"]);
  });
  test("original dimension of a categorical parameter", () => {
    const entry = syntheticEntry("GLOB-SGEO9003"); entry.original_dimensions.push({ parameter: "transition_type", original_value: "1", original_unit: "1" });
    assert.deepEqual(semanticCodes(withEntry(entry)), ["original_dimension_non_numeric"]);
  });
  test("malformed structures are reported without crashing", () => {
    for (const bad of [null, [], { entries: {} }, { entries: [null, 5] }]) assert.equal(validateStandardGeometryLibrarySemantics(bad, LIBRARY).valid, false);
  });
});

describe("validation context", () => {
  test("a context is required", () => {
    for (const options of [undefined, {}, { context: "development" }, { context: "draft" }]) {
      assert.throws(() => validateGeometryRecordSemantics(LIBRARY, SYNTHETIC, CYLINDER_STANDARD, options), TypeError);
    }
  });
  test("the result reports the context used", () => {
    for (const context of CONTEXTS) assert.equal(checkRecord(CYLINDER_STANDARD, { context }).context, context);
  });
});

describe("generic geometry records (no standard_geometry)", () => {
  for (const context of CONTEXTS) {
    for (const name of Object.keys(GENERIC_INSTANCES)) {
      test(`existing valid ${name} record (${context})`, () => {
        const result = checkRecord(genericRecord(name), { standardLibrary: STANDARD_LIBRARY, context });
        assert.deepEqual(result.errors, []);
        assert.deepEqual(result.warnings, []);
        assert.equal(result.standard_geometry_entry, null);
        assert.deepEqual(result.standard_defined_parameters, []);
      });
    }
  }
  test("invalid generic type identifier", () => {
    assert.deepEqual(codes(checkRecord({ ...genericRecord("cylinder"), geometry_type_id: "GLOB-GEO0999" })), ["unresolved_geometry_type"]);
  });
  test("invalid generic version", () => {
    assert.deepEqual(codes(checkRecord({ ...genericRecord("cylinder"), geometry_type_version: "1.0.1" })), ["unresolved_geometry_type"]);
  });
  test("missing generic parameter", () => {
    assert.deepEqual(codes(checkRecord(genericRecord("cylinder", { length: 200 }))), ["missing_required_parameter"]);
  });
  test("incorrect parameter type", () => {
    assert.deepEqual(codes(checkRecord(genericRecord("cylinder", { length: 200, diameter: "100" }))), ["type_mismatch"]);
  });
  test("invalid geometric constraint", () => {
    assert.deepEqual(codes(checkRecord(genericRecord("ell_shape", { ...GENERIC_INSTANCES.ell_shape, ell_length_2: 150 }))), ["constraint_violation"]);
  });
  test("unsupported extra parameter", () => {
    assert.deepEqual(codes(checkRecord(genericRecord("cylinder", { length: 200, diameter: 100, flange_width: 10 }))), ["unknown_parameter"]);
  });
  test("parameters matching a standard do not imply a standard reference", () => {
    const result = checkRecord(genericRecord("cylinder", { length: 304.8, diameter: 152.4 }));
    assert.equal(result.valid, true);
    assert.equal(result.standard_geometry_entry, null);
  });
});

describe("lifecycle-aware validation of standardized records", () => {
  for (const context of CONTEXTS) {
    test(`released entry is accepted (${context})`, () => {
      const result = checkRecord(CYLINDER_STANDARD, { context });
      assert.deepEqual(result.errors, []);
      assert.deepEqual(result.warnings, []);
    });
    test(`draft entry is rejected (${context})`, () => {
      assert.deepEqual(codes(checkRecord(DRAFT_STANDARD, { context })), ["draft_standard_geometry"]);
    });
  }
  test("deprecated entry is rejected for a new submission", () => {
    assert.deepEqual(codes(checkRecord(DEPRECATED_STANDARD, { context: NEW_SUBMISSION })), ["deprecated_standard_geometry"]);
  });
  test("deprecated entry remains valid for a historical dataset, with a warning", () => {
    const result = checkRecord(DEPRECATED_STANDARD, { context: HISTORICAL_DATASET });
    assert.equal(result.valid, true);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings.map((w) => w.code), ["deprecated_standard_geometry"]);
  });
  test("deprecated entry still enforces its full scientific definition for historical datasets", () => {
    assert.deepEqual(codes(checkRecord(withParameters(DEPRECATED_STANDARD, { diameter: 101.5 }), { context: HISTORICAL_DATASET })), ["standard_parameter_mismatch"]);
    assert.deepEqual(codes(checkRecord(withoutParameter(DEPRECATED_STANDARD, "length"), { context: HISTORICAL_DATASET })), ["missing_required_parameter"]);
  });
  test("a released entry deprecated later keeps existing records valid only as history", () => {
    const v = synthetic(); v.entries.find((e) => e.standard_geometry_id === "GLOB-SGEO9001").status = "deprecated";
    assert.deepEqual(checkReleasedEntryImmutability(v, SYNTHETIC_RELEASED).errors, []);
    assert.equal(checkRecord(CYLINDER_STANDARD, { standardLibrary: v, context: HISTORICAL_DATASET }).valid, true);
    assert.deepEqual(codes(checkRecord(CYLINDER_STANDARD, { standardLibrary: v, context: NEW_SUBMISSION })), ["deprecated_standard_geometry"]);
  });
  test("lifecycle errors are reported together with other errors", () => {
    assert.deepEqual(codes(checkRecord(withParameters(DRAFT_STANDARD, { thickness: 312.4 }), { context: HISTORICAL_DATASET })), ["draft_standard_geometry", "standard_parameter_mismatch"]);
  });
});

describe("standardized geometry records (synthetic library)", () => {
  test("valid standardized record with contributor-defined length", () => {
    const result = checkRecord(CYLINDER_STANDARD);
    assert.deepEqual(result.errors, []);
    assert.equal(result.standard_geometry_entry.standard_geometry_id, "GLOB-SGEO9001");
    assert.deepEqual(result.standard_defined_parameters, ["diameter"]);
    assert.deepEqual(result.contributor_parameters, ["length"]);
  });
  test("the record keeps one complete parameters object", () => {
    const result = checkRecord(DOGBONE_STANDARD);
    assert.deepEqual(Object.keys(DOGBONE_STANDARD.parameters).sort(), [...result.standard_defined_parameters, ...result.contributor_parameters].sort());
  });
  test("valid additional contributor-defined parameters with constraints evaluated on the complete object", () => {
    const result = checkRecord(DOGBONE_STANDARD);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.contributor_parameters.sort(), ["dogbone_central_length", "dogbone_head_length", "length"]);
    assert.equal(result.derived_parameters.dogbone_transition_width, 30);
  });
  test("a standard that fixes every parameter needs no contributor parameter", () => {
    const r = { geometry_id: "GEO0004", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9004", geometry_type_id: "GLOB-GEO0001", geometry_type_version: "1.0.0", parameters: { thickness: 100, depth: 100, length: 400 } };
    const result = checkRecord(r);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.contributor_parameters, []);
  });
  test("invalid standardized identifier", () => {
    assert.deepEqual(codes(checkRecord(record(CYLINDER_STANDARD, { standard_geometry: "GLOB-SGEO9999" }))), ["unknown_standard_geometry"]);
  });
  test("no standardized identifier resolves in the empty authoritative library", () => {
    for (const context of CONTEXTS) assert.deepEqual(codes(checkRecord(CYLINDER_STANDARD, { standardLibrary: STANDARD_LIBRARY, context })), ["unknown_standard_geometry"]);
  });
  test("incompatible standardized and generic types", () => {
    const r = record(CYLINDER_STANDARD, { geometry_type_id: "GLOB-GEO0001", parameters: { diameter: 152.4, length: 400, thickness: 100, depth: 100 } });
    const c = codes(checkRecord(r));
    assert.ok(c.includes("standard_geometry_type_mismatch"), c.join());
    assert.ok(c.includes("unknown_parameter"), c.join());
  });
  test("incompatible versions (generic version resolves)", () => {
    const library = structuredClone(LIBRARY);
    library.geometries.cylinder_v1_1 = { ...structuredClone(LIBRARY.geometries.cylinder), version: "1.1.0" };
    const r = record(CYLINDER_STANDARD, { geometry_type_version: "1.1.0" });
    assert.deepEqual(codes(checkRecord(r, { library })), ["standard_geometry_version_mismatch"]);
  });
  test("incompatible versions (generic version does not resolve)", () => {
    assert.deepEqual(codes(checkRecord(record(CYLINDER_STANDARD, { geometry_type_version: "2.0.0" }))), ["standard_geometry_version_mismatch", "unresolved_geometry_type"]);
  });
  test("missing fixed nominal parameter", () => {
    assert.deepEqual(codes(checkRecord(withoutParameter(CYLINDER_STANDARD, "diameter"))), ["missing_standard_parameter", "missing_required_parameter"]);
  });
  test("missing fixed nominal parameter that has a generic default", () => {
    // transition_type is optional with a default in the generic library, but the standard fixes it explicitly.
    assert.deepEqual(codes(checkRecord(withoutParameter(DOGBONE_STANDARD, "transition_type"))), ["missing_standard_parameter"]);
  });
  for (const [label, value, expected] of [
    ["slightly modified", 152.40001, ["standard_parameter_mismatch"]],
    ["rounded", 152, ["standard_parameter_mismatch"]],
    ["string-encoded", "152.4", ["standard_parameter_mismatch", "type_mismatch"]],
  ]) {
    test(`modified standard-defined nominal parameter (${label})`, () => {
      assert.deepEqual(codes(checkRecord(withParameters(CYLINDER_STANDARD, { diameter: value }))), expected);
    });
  }
  test("modified standard-defined categorical parameter", () => {
    assert.deepEqual(codes(checkRecord(withParameters(DOGBONE_STANDARD, { transition_type: "linear_transition" }))), ["standard_parameter_mismatch"]);
  });
  test("missing required contributor-defined parameter", () => {
    assert.deepEqual(codes(checkRecord(withoutParameter(CYLINDER_STANDARD, "length"))), ["missing_required_parameter"]);
  });
  test("invalid contributor-defined parameter value", () => {
    assert.deepEqual(codes(checkRecord(withParameters(CYLINDER_STANDARD, { length: -1 }))), ["bound_violation"]);
    assert.deepEqual(codes(checkRecord(withParameters(CYLINDER_STANDARD, { length: "300" }))), ["type_mismatch"]);
  });
  test("contributor-defined parameters that violate a constraint together with fixed values", () => {
    // length > 2 * head + central fails, and the derived transition length becomes negative.
    assert.deepEqual(codes(checkRecord(withParameters(DOGBONE_STANDARD, { length: 100 }))), ["constraint_violation", "derived_bound_violation"]);
  });
  test("unsupported extra parameter", () => {
    assert.deepEqual(codes(checkRecord(withParameters(CYLINDER_STANDARD, { flange_width: 10 }))), ["unknown_parameter"]);
  });
  test("derived parameter supplied with a standardized record", () => {
    assert.deepEqual(codes(checkRecord(withParameters(DOGBONE_STANDARD, { dogbone_transition_width: 30 }))), ["derived_parameter_supplied"]);
  });
  test("contributor records and libraries are never modified", () => {
    for (const context of CONTEXTS) {
      for (const base of [withParameters(CYLINDER_STANDARD, { diameter: 152.40001 }), DEPRECATED_STANDARD, DRAFT_STANDARD]) {
        const input = deepFreeze(structuredClone(base));
        const standardLibrary = deepFreeze(synthetic());
        const before = JSON.stringify([input, standardLibrary]);
        checkRecord(input, { standardLibrary, context });
        assert.equal(JSON.stringify([input, standardLibrary]), before);
      }
    }
  });
});

describe("command-line interface: Standardized Geometry Library stages", () => {
  const script = path.join(REPOSITORY_ROOT, "scripts", "validate_geometry_library.mjs");
  const env = { ...process.env };
  delete env.CIVITA_AJV_DIR;
  const run = (args = []) => {
    const cli = spawnSync(process.execPath, [script, "--strict", ...args], { cwd: REPOSITORY_ROOT, encoding: "utf8", env });
    assert.ifError(cli.error);
    return cli;
  };
  function temporaryLibrary(t, content) {
    const dir = mkdtempSync(path.join(tmpdir(), "civita-standard-geometry-library-test-"));
    const file = path.join(dir, "standard_geometry_library.json");
    writeFileSync(file, content);
    t.after(() => { unlinkSync(file); rmdirSync(dir); });
    return file;
  }

  test("strict mode validates the authoritative library", () => {
    const cli = run();
    assert.equal(cli.status, 0, cli.stdout + cli.stderr);
    for (const stage of ["standard-library parse", "standard-library structural", "standard-library semantic"]) {
      assert.ok(cli.stdout.includes(`[PASSED] ${stage}`), cli.stdout);
    }
    assert.match(cli.stdout, /\[PASSED\] standard-library semantic - 0 standardized geometry entries/);
  });
  test("the synthetic fixture passes when named explicitly", () => {
    const cli = run(["--synthetic-test-fixture", `--standard-geometry-library=${path.join("tests", "fixtures", "synthetic_standard_geometry_library.json")}`]);
    assert.equal(cli.status, 0, cli.stdout + cli.stderr);
    assert.match(cli.stdout, /\[PASSED\] standard-library semantic - 7 standardized geometry entries \(synthetic test fixture\)/);
    assert.match(cli.stdout, /\[NOT APPLICABLE\] standard-library immutability - synthetic test fixture/);
  });
  test("an inconsistent library fails", (t) => {
    const v = synthetic(); v.entries[0].geometry_type_version = "9.9.9";
    const cli = run(["--synthetic-test-fixture", `--standard-geometry-library=${temporaryLibrary(t, JSON.stringify(v))}`]);
    assert.equal(cli.status, 1, cli.stdout + cli.stderr);
    assert.match(cli.stdout, /\[FAILED\] standard-library semantic/);
  });
  test("invalid library JSON fails", (t) => {
    const cli = run([`--standard-geometry-library=${temporaryLibrary(t, "{")}`]);
    assert.equal(cli.status, 1, cli.stdout + cli.stderr);
    assert.match(cli.stdout, /\[FAILED\] standard-library parse/);
  });
});
