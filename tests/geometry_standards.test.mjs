// Tests of the Geometry Standards vocabulary (libraries/geometry/geometry_standards.json)
// and of geometry record validation (scripts/geometry_standards_validation.mjs).
// Run with: node --test tests/geometry_standards.test.mjs
//
// Expected values are written out from the PCI Bridge Design Manual,
// Appendix B (Nov 11), and section areas are recomputed here from the source
// polygons, independently of the validator.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  REPOSITORY_ROOT,
  readJson,
  parseExpression,
  evaluateExpression,
  validateGeometryInstance,
} from "../scripts/geometry_library_validation.mjs";
import {
  GEOMETRY_STANDARDS_PATH,
  readGeometryStandards,
  validateGeometryResources,
  validateGeometryStandardsSemantics,
  validateGeometryRecordSemantics,
  composeStandardGeometryParameters,
  findDuplicateKeys,
  evaluateExpressionExact,
  decimalToRational,
  roundRational,
} from "../scripts/geometry_standards_validation.mjs";

const library = readJson("libraries/geometry/geometry_library.json");
const { standards, text: standardsText } = readGeometryStandards();
const clone = (value) => structuredClone(value);
const codes = (result) => result.errors.map((e) => e.code);

const EXPECTED_TERMS = {
  aashto_pci_type_i: "exact",
  aashto_pci_type_ii: "exact",
  aashto_pci_type_iii: "exact",
  aashto_pci_type_iv: "exact",
  aashto_pci_type_v: "approximate",
  aashto_pci_type_vi: "approximate",
  aashto_pci_bt_54: "approximate",
  aashto_pci_bt_63: "approximate",
  aashto_pci_bt_72: "approximate",
};

// Source dimensions in inches: AASHTO I-Beams table (Appendix B-7) and
// AASHTO-PCI Bulb-Tees drawing and table (Appendix B-9).
//            D1   D2   D3  D4   D5   D6  B1  B2  B3  B4   B5  B6
const SOURCE = {
  aashto_pci_type_i:   [28, 4,   0, 3,   5,   5, 12, 16, 6, 3,   0,  5],
  aashto_pci_type_ii:  [36, 6,   0, 3,   6,   6, 12, 18, 6, 3,   0,  6],
  aashto_pci_type_iii: [45, 7,   0, 4.5, 7.5, 7, 16, 22, 7, 4.5, 0,  7.5],
  aashto_pci_type_iv:  [54, 8,   0, 6,   9,   8, 20, 26, 8, 6,   0,  9],
  aashto_pci_type_v:   [63, 5,   3, 4,   10,  8, 42, 28, 8, 4,   13, 10],
  aashto_pci_type_vi:  [72, 5,   3, 4,   10,  8, 42, 28, 8, 4,   13, 10],
  aashto_pci_bt_54:    [54, 3.5, 2, 2,   4.5, 6, 42, 26, 6, 2,   16, 10],
  aashto_pci_bt_63:    [63, 3.5, 2, 2,   4.5, 6, 42, 26, 6, 2,   16, 10],
  aashto_pci_bt_72:    [72, 3.5, 2, 2,   4.5, 6, 42, 26, 6, 2,   16, 10],
};
const SYMBOLS = ["D1", "D2", "D3", "D4", "D5", "D6", "B1", "B2", "B3", "B4", "B5", "B6"];
const dims = (term) => Object.fromEntries(SYMBOLS.map((s, i) => [s, SOURCE[term][i]]));

// Areas of the dimensioned sections, Brice and Pickings (2021), Table A.1 (in2).
const BRICE_AREA = {
  aashto_pci_type_i: 276, aashto_pci_type_ii: 369, aashto_pci_type_iii: 559.5, aashto_pci_type_iv: 789,
  aashto_pci_type_v: 1013, aashto_pci_type_vi: 1085, aashto_pci_bt_54: 659, aashto_pci_bt_63: 713, aashto_pci_bt_72: 767,
};

// Canonical values (mm) required by the approved mapping.
const EXPECTED_MM = {
  aashto_pci_type_i: { depth: 711.2, web_thickness: 152.4, top_flange_width: 304.8, top_flange_thickness: 101.6, bottom_flange_width: 406.4, bottom_flange_thickness: 127, top_transition_height: 76.2, bottom_transition_height: 127 },
  aashto_pci_type_iv: { depth: 1371.6, web_thickness: 203.2, top_flange_width: 508, top_flange_thickness: 203.2, bottom_flange_width: 660.4, bottom_flange_thickness: 203.2, top_transition_height: 152.4, bottom_transition_height: 228.6 },
  aashto_pci_type_v: { depth: 1600.2, web_thickness: 203.2, top_flange_width: 1066.8, top_flange_thickness: 127, bottom_flange_width: 711.2, bottom_flange_thickness: 203.2, top_transition_height: 118.035, bottom_transition_height: 254 },
  aashto_pci_bt_72: { depth: 1828.8, web_thickness: 152.4, top_flange_width: 1066.8, top_flange_thickness: 88.9, bottom_flange_width: 660.4, bottom_flange_thickness: 152.4, top_transition_height: 62.089, bottom_transition_height: 114.3 },
};

const DIRECT_SYMBOL = {
  depth: "D1", web_thickness: "B3", top_flange_width: "B1", top_flange_thickness: "D2",
  bottom_flange_width: "B2", bottom_flange_thickness: "D6", bottom_transition_height: "D5",
};

/** Exact inch-to-mm conversion of a decimal in scaled integers, as a JSON number. */
function inchesToMm(value) {
  const [whole, fraction = ""] = String(value).split(".");
  const scaled = BigInt(whole + fraction) * 254n; // value * 25.4 * 10^(fraction.length + 1)
  const scale = fraction.length + 1;
  const digits = scaled.toString().padStart(scale + 1, "0");
  return Number(`${digits.slice(0, -scale)}.${digits.slice(-scale)}`);
}

/** Shoelace area of a closed polygon given as [[y, z], ...]. */
function polygonArea(points) {
  let twice = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [y1, z1] = points[i];
    const [y2, z2] = points[(i + 1) % points.length];
    twice += y1 * z2 - y2 * z1;
  }
  return Math.abs(twice) / 2;
}

/** The published section polygon in inches, including both top flange tapers. */
function sourcePolygon(term) {
  const { D1, D2, D3, D4, D5, D6, B1, B2, B3, B4 } = dims(term);
  const right = [
    [B2 / 2, 0], [B2 / 2, D6], [B3 / 2, D6 + D5], [B3 / 2, D1 - D2 - D3 - D4],
    [B3 / 2 + B4, D1 - D2 - D3], [B1 / 2, D1 - D2], [B1 / 2, D1],
  ];
  const left = right.map(([y, z]) => [-y, z]).reverse();
  return [...right, ...left];
}

/** The generic profile polygon of i_section_prism, from its library vertices. */
function genericPolygon(parameters) {
  const definition = library.geometries.i_section_prism;
  const value = (x) => (typeof x === "number" ? x : evaluateExpression(parseExpression(x), parameters, x));
  return definition.reference_system.profile_convention.vertices_yz.map(([y, z]) => [value(y), value(z)]);
}

function standardRecord(term, overrides = {}) {
  const composed = composeStandardGeometryParameters(standards, library, term, { length: 10000 });
  assert.ok(composed.valid, JSON.stringify(composed.errors));
  const record = { geometry_id: "GEO0001", source_id: "SRC0001", ...composed.record_fields };
  record.parameters = { ...record.parameters, ...overrides };
  return record;
}

describe("vocabulary integrity", () => {
  test("the authoritative vocabulary and Geometry Library pass structural and semantic validation", async () => {
    const result = await validateGeometryResources(library, standards, { standardsText });
    assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  });

  test("metadata identifies a draft global vocabulary", () => {
    assert.equal(standards.metadata.id, "civita.common.geometry_standards");
    assert.equal(standards.metadata.type, "vocabulary");
    assert.equal(standards.metadata.status, "draft");
  });

  test("contains exactly the nine approved terms with their representation", () => {
    assert.deepEqual(Object.keys(standards.entries).sort(), Object.keys(EXPECTED_TERMS).sort());
    for (const [term, representation] of Object.entries(EXPECTED_TERMS)) {
      assert.equal(standards.entries[term].representation, representation, term);
    }
  });

  test("terms are unique, lowercase, underscore-separated, and not numeric identifiers", () => {
    assert.deepEqual(findDuplicateKeys(standardsText), []);
    for (const term of Object.keys(standards.entries)) {
      assert.match(term, /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
      assert.doesNotMatch(term, /^(glob|sgeo|geo)[_0-9]/);
    }
    assert.ok(!Object.values(standards.entries).some((e) => "geometry_standard_id" in e || "standard_geometry_id" in e));
  });

  test("duplicate terms in the JSON text are detected", () => {
    const duplicated = standardsText.replace('"aashto_pci_type_ii": {', '"aashto_pci_type_i": {');
    assert.deepEqual(findDuplicateKeys(duplicated), [{ path: "/entries", key: "aashto_pci_type_i" }]);
  });

  test("every entry resolves exactly one generic geometry: i_section_prism GLOB-GEO0008 1.0.0", () => {
    for (const entry of Object.values(standards.entries)) {
      assert.equal(entry.geometry_type_id, "GLOB-GEO0008");
      assert.equal(entry.geometry_type_version, "1.0.0");
    }
    assert.equal(library.geometries.i_section_prism.geometry_type_id, "GLOB-GEO0008");
    assert.equal(library.geometries.i_section_prism.version, "1.0.0");
  });

  test("provenance: source, edition, URL, and a locator for every original dimension", () => {
    for (const [term, entry] of Object.entries(standards.entries)) {
      const source = standards.sources[entry.source_id];
      assert.ok(source, term);
      for (const field of ["designation_organization", "publisher", "reference", "edition", "locator", "url", "retrieved"]) assert.ok(source[field], `${term} ${field}`);
      assert.match(source.edition, /Nov 11/);
      assert.deepEqual(Object.keys(entry.original_dimensions), SYMBOLS, term);
      for (const [symbol, dimension] of Object.entries(entry.original_dimensions)) {
        assert.equal(dimension.unit, "in", `${term} ${symbol}`);
        assert.equal(Number(dimension.value), dims(term)[symbol], `${term} ${symbol}`);
        assert.match(dimension.locator, /^Appendix B-(7|9),/, `${term} ${symbol}`);
      }
      assert.deepEqual(entry.contributor_parameters, ["length"], term);
    }
  });

  test("approximate entries state the area-only equivalence; exact entries map every parameter directly", () => {
    for (const [term, entry] of Object.entries(standards.entries)) {
      const mappings = Object.values(entry.standard_parameters).map((m) => m.mapping);
      if (entry.representation === "exact") {
        assert.ok(mappings.every((m) => m === "direct"), term);
      } else {
        assert.equal(entry.standard_parameters.top_transition_height.mapping, "area_preserving_equivalent", term);
        assert.ok(entry.limitations.some((l) => /No equivalence is claimed for the centroid location, moments of inertia, torsion constant, or structural response/.test(l)), term);
      }
    }
  });
});

describe("vocabulary semantic rejections", () => {
  const term = "aashto_pci_type_v";
  const mutate = (change) => {
    const copy = clone(standards);
    change(copy.entries[term], copy);
    return codes(validateGeometryStandardsSemantics(copy, library));
  };

  test("an entry referencing an unrelated generic geometry is rejected", () => {
    const result = mutate((e) => { e.geometry_type_id = "GLOB-GEO0003"; });
    assert.ok(result.includes("unknown_parameter"), result.join());
  });
  test("an unresolved generic geometry or version is rejected", () => {
    assert.ok(mutate((e) => { e.geometry_type_version = "9.0.0"; }).includes("unresolved_geometry_type"));
    assert.ok(mutate((e) => { e.geometry_type_id = "GLOB-GEO0999"; }).includes("unresolved_geometry_type"));
  });
  for (const bad of ["D1 +", "D1 ** 2", "sqrt(D1)", "-D1", "D1; process.exit()", "(D1"]) {
    test(`invalid formula syntax ${JSON.stringify(bad)} is rejected`, () => {
      assert.ok(mutate((e) => { e.standard_parameters.depth.expression = bad; }).includes("invalid_expression"));
    });
  }
  test("a formula with an undefined variable is rejected", () => {
    assert.ok(mutate((e) => { e.standard_parameters.top_transition_height.expression = "2 * D9 / (B1 - B3)"; }).includes("undefined_variable"));
    assert.ok(mutate((e) => { e.source_conditions[0].right = "B3 + 2 * B7"; }).includes("undefined_variable"));
  });
  test("a stored value that differs from its formula is rejected", () => {
    assert.ok(mutate((e) => { e.standard_parameters.depth.value = 1600; }).includes("value_mismatch"));
    assert.ok(mutate((e) => { e.standard_parameters.top_transition_height.value = 118.0353; }).includes("value_mismatch"));
    assert.ok(mutate((e) => { e.standard_parameters.top_transition_height.value = 118.03529411764706; }).includes("value_mismatch"));
  });
  test("an inexact conversion without documented rounding is rejected", () => {
    assert.ok(mutate((e) => { delete e.standard_parameters.top_transition_height.canonical_rounding; }).includes("inexact_conversion"));
  });
  test("rounding of an exactly convertible value is rejected", () => {
    assert.ok(mutate((e) => { e.standard_parameters.depth.canonical_rounding = { decimal_places: 3 }; }).includes("invalid_direct_mapping"));
  });
  test("a direct mapping must name one dimension", () => {
    assert.ok(mutate((e) => { e.standard_parameters.depth.expression = "D1 + 0"; }).includes("invalid_direct_mapping"));
  });
  test("a violated source condition is rejected", () => {
    assert.ok(mutate((e) => { e.original_dimensions.B5.value = "12"; }).includes("source_condition_violation"));
  });
  test("an exact classification with an equivalent mapping is rejected", () => {
    assert.ok(mutate((e) => { e.representation = "exact"; }).includes("representation_mismatch"));
  });
  test("an approximate entry without limitations is rejected", () => {
    assert.ok(mutate((e) => { e.limitations = []; }).includes("limitations_missing"));
  });
  test("derived parameters cannot be standard-defined", () => {
    assert.ok(mutate((e) => { e.standard_parameters.clear_web_height = { mapping: "direct", expression: "D1", value: 1600.2 }; }).includes("derived_parameter_mapped"));
  });
  test("every required parameter is standard-defined or contributor-supplied, never both", () => {
    assert.ok(mutate((e) => { e.contributor_parameters = []; }).includes("unresolvable_parameter"));
    assert.ok(mutate((e) => { e.contributor_parameters = ["length", "depth"]; }).includes("overlapping_parameter"));
  });
  test("generic constraints and derived bounds apply to the standard values", () => {
    const result = mutate((e) => {
      e.original_dimensions.D2.value = "60";
      e.standard_parameters.top_flange_thickness.value = 1524;
    });
    assert.ok(result.includes("constraint_violation") && result.includes("derived_bound_violation"), result.join());
  });
  test("unresolved and unused sources are rejected", () => {
    assert.ok(mutate((e) => { e.source_id = "unknown_source"; }).includes("unresolved_source"));
    assert.ok(mutate((e, copy) => { copy.sources.spare_source = clone(copy.sources[e.source_id]); }).includes("unused_source"));
  });
  test("an unsupported original unit is rejected", () => {
    assert.ok(mutate((e) => { e.original_dimensions.D3.unit = "furlong"; }).includes("unsupported_original_unit"));
  });
  test("a dimension that converts to another canonical unit than its parameter is rejected", () => {
    const copy = clone(library);
    copy.geometries.i_section_prism.parameters.find((p) => p.name === "depth").unit = "m";
    assert.ok(codes(validateGeometryStandardsSemantics(standards, copy)).includes("unit_mismatch"));
  });
  test("a source condition compares dimensions published in one unit", () => {
    assert.ok(mutate((e) => { e.original_dimensions.B4.unit = "mm"; e.original_dimensions.B4.value = "101.6"; }).includes("mixed_condition_units"));
  });
  test("dimensions in another unit are converted exactly before evaluation", () => {
    const result = mutate((e) => {
      for (const symbol of SYMBOLS) {
        const dimension = e.original_dimensions[symbol];
        dimension.value = String(inchesToMm(dimension.value));
        dimension.unit = "mm";
      }
      e.source_conditions = [];
    });
    assert.deepEqual(result, []);
  });
  test("terms must not be numeric identifiers", async () => {
    const copy = clone(standards);
    copy.entries.GLOB_SGEO0001 = copy.entries[term];
    assert.ok(codes(validateGeometryStandardsSemantics(copy, library)).includes("invalid_term"));
    const result = await validateGeometryResources(library, copy);
    assert.ok(codes(result).includes("schema"));
  });
});

describe("exact arithmetic", () => {
  test("rational evaluation and half-away-from-zero rounding", () => {
    const exact = evaluateExpressionExact(parseExpression("158 / 34 * 25.4"), {});
    assert.equal(roundRational(exact, 3), "118.035");
    assert.equal(roundRational(evaluateExpressionExact(parseExpression("88 / 36 * 25.4"), {}), 3), "62.089");
    assert.equal(roundRational(decimalToRational("0.0005"), 3), "0.001");
    assert.equal(roundRational(decimalToRational("0.1") , 0), "0");
  });
});

describe("numerical verification", () => {
  test("direct mappings equal the exactly converted source dimensions", () => {
    for (const [term, entry] of Object.entries(standards.entries)) {
      for (const [name, symbol] of Object.entries(DIRECT_SYMBOL)) {
        assert.equal(entry.standard_parameters[name].mapping, "direct", `${term} ${name}`);
        assert.equal(entry.standard_parameters[name].expression, symbol, `${term} ${name}`);
        assert.equal(entry.standard_parameters[name].value, inchesToMm(dims(term)[symbol]), `${term} ${name}`);
      }
      if (entry.representation === "exact") {
        assert.equal(entry.standard_parameters.top_transition_height.expression, "D4");
        assert.equal(entry.standard_parameters.top_transition_height.value, inchesToMm(dims(term).D4), term);
      }
    }
  });

  test("resolved parameters equal the approved values", () => {
    for (const [term, expected] of Object.entries(EXPECTED_MM)) {
      const actual = Object.fromEntries(Object.entries(standards.entries[term].standard_parameters).map(([n, m]) => [n, m.value]));
      assert.deepEqual(actual, expected, term);
    }
  });

  test("area-preserving equivalent top transition heights", () => {
    // Independent evaluation of h_t_eq = 2 A_exc_t / (b_t - t_w), A_exc_t = sum h_j ((w_start + w_end) / 2 - t_w).
    for (const [term, entry] of Object.entries(standards.entries)) {
      if (entry.representation !== "approximate") continue;
      const { D3, D4, B1, B3, B4 } = dims(term);
      const middle = B3 + 2 * B4;
      const excess = D3 * ((B1 + middle) / 2 - B3) + D4 * ((middle + B3) / 2 - B3);
      const heightIn = (2 * excess) / (B1 - B3);
      const expectedIn = term.startsWith("aashto_pci_bt") ? 88 / 36 : 158 / 34;
      assert.ok(Math.abs(heightIn - expectedIn) < 1e-12, term);
      assert.equal(entry.standard_parameters.top_transition_height.canonical_rounding.decimal_places, 3);
      assert.ok(Math.abs(entry.standard_parameters.top_transition_height.value - heightIn * 25.4) <= 0.0005 + 1e-9, term);
    }
  });

  test("source polygon areas reproduce the published areas of the dimensioned sections", () => {
    for (const term of Object.keys(EXPECTED_TERMS)) {
      assert.equal(polygonArea(sourcePolygon(term)), BRICE_AREA[term], term);
      const published = Number(standards.entries[term].published_properties.cross_sectional_area.value);
      assert.ok(Math.abs(published - BRICE_AREA[term]) <= 0.5, `${term}: PCI ${published} vs ${BRICE_AREA[term]}`);
    }
  });

  test("the generic area formula equals the generic polygon area, and the represented area equals the source area", () => {
    for (const [term, entry] of Object.entries(standards.entries)) {
      const parameters = { length: 10000, ...Object.fromEntries(Object.entries(entry.standard_parameters).map(([n, m]) => [n, m.value])) };
      const result = validateGeometryInstance(library, "GLOB-GEO0008", "1.0.0", parameters);
      assert.equal(result.valid, true, `${term}: ${JSON.stringify(result.errors)}`);
      const formula = result.derived_parameters.cross_sectional_area;
      const polygon = polygonArea(genericPolygon(parameters));
      assert.ok(Math.abs(formula - polygon) <= 1e-9 * polygon, `${term}: formula ${formula} vs polygon ${polygon}`);
      const sourceMm2 = BRICE_AREA[term] * 645.16;
      const tolerance = entry.representation === "exact"
        ? 1e-9 * sourceMm2
        : 0.0005 * (parameters.top_flange_width - parameters.web_thickness) / 2 + 1e-9 * sourceMm2;
      assert.ok(Math.abs(formula - sourceMm2) <= tolerance, `${term}: ${formula} vs ${sourceMm2} mm2`);
      assert.ok(result.derived_parameters.clear_web_height > 0, term);
    }
  });

  test("bulb-tee clear web heights equal the published Hw", () => {
    for (const [term, hw] of [["aashto_pci_bt_54", 36], ["aashto_pci_bt_63", 45], ["aashto_pci_bt_72", 54]]) {
      const { D1, D2, D3, D4, D5, D6 } = dims(term);
      assert.equal(D1 - D2 - D3 - D4 - D5 - D6, hw);
    }
  });
});

describe("geometry record validation", () => {
  const typeIParameters = { ...EXPECTED_MM.aashto_pci_type_i, length: 10000 };
  const genericRecord = { geometry_id: "GEO0001", source_id: "SRC0001", geometry_type_id: "GLOB-GEO0008", geometry_type_version: "1.0.0", parameters: typeIParameters };
  const check = (record) => validateGeometryRecordSemantics(library, standards, record);

  test("the illustrative standard record is valid", () => {
    const record = { geometry_id: "GEO0001", source_id: "SRC0001", standard_geometry: "aashto_pci_type_i", geometry_type_id: "GLOB-GEO0008", geometry_type_version: "1.0.0",
      parameters: { length: 10000, depth: 711.2, web_thickness: 152.4, top_flange_width: 304.8, top_flange_thickness: 101.6, bottom_flange_width: 406.4, bottom_flange_thickness: 127, top_transition_height: 76.2, bottom_transition_height: 127 } };
    const result = check(record);
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.deepEqual(result.contributor_parameters, ["length"]);
  });
  test("a generic-only record is valid", () => {
    assert.equal(check(genericRecord).valid, true);
  });
  test("every term composes a valid standard record from length alone", () => {
    for (const term of Object.keys(EXPECTED_TERMS)) {
      const result = check(standardRecord(term));
      assert.equal(result.valid, true, `${term}: ${JSON.stringify(result.errors)}`);
    }
  });
  test("generic fallback: a modified section is valid only without a standard claim", () => {
    const modified = { ...genericRecord, parameters: { ...typeIParameters, depth: 762 } };
    assert.equal(check(modified).valid, true);
    assert.ok(codes(check({ ...modified, standard_geometry: "aashto_pci_type_i" })).includes("standard_parameter_override"));
  });
  test("a missing length is rejected", () => {
    const record = standardRecord("aashto_pci_type_iv");
    delete record.parameters.length;
    assert.ok(codes(check(record)).includes("missing_required_parameter"));
  });
  test("an incompatible generic geometry or version is rejected", () => {
    assert.ok(codes(check({ ...standardRecord("aashto_pci_type_i"), geometry_type_id: "GLOB-GEO0003" })).includes("standard_geometry_type_mismatch"));
    assert.ok(codes(check({ ...standardRecord("aashto_pci_type_i"), geometry_type_version: "2.0.0" })).includes("standard_geometry_version_mismatch"));
  });
  test("an unknown term is rejected", () => {
    assert.ok(codes(check({ ...genericRecord, standard_geometry: "aashto_pci_type_vii" })).includes("unknown_geometry_standard"));
    assert.ok(codes(check({ ...genericRecord, standard_geometry: "AASHTO_PCI_TYPE_I" })).includes("unknown_geometry_standard"));
  });
  test("a retired GLOB-SGEO identifier is rejected", () => {
    assert.ok(codes(check({ ...genericRecord, standard_geometry: "GLOB-SGEO0001" })).includes("retired_standard_geometry_identifier"));
  });
  test("an overridden standard dimension is rejected", () => {
    assert.ok(codes(check(standardRecord("aashto_pci_type_iii", { web_thickness: 180 }))).includes("standard_parameter_override"));
  });
  test("approximation-derived dimensions other than the vocabulary value are rejected", () => {
    for (const value of [101.6, 118.03529411764706, 118.04, 118]) {
      assert.ok(codes(check(standardRecord("aashto_pci_type_v", { top_transition_height: value }))).includes("standard_parameter_override"), String(value));
    }
  });
  test("a missing standard-defined parameter is rejected", () => {
    const record = standardRecord("aashto_pci_bt_63");
    delete record.parameters.top_transition_height;
    assert.ok(codes(check(record)).includes("missing_standard_parameter"));
  });
  test("supplied derived parameters are rejected", () => {
    for (const name of ["clear_web_height", "cross_sectional_area"]) {
      assert.ok(codes(check(standardRecord("aashto_pci_type_ii", { [name]: 1 }))).includes("derived_parameter_supplied"), name);
    }
  });
  test("extra parameters are rejected", () => {
    assert.ok(codes(check(standardRecord("aashto_pci_type_ii", { deck_width: 2000 }))).includes("unknown_parameter"));
  });
  test("composition rejects overrides, unexpected parameters, and a missing contributor parameter", () => {
    assert.ok(codes(composeStandardGeometryParameters(standards, library, "aashto_pci_type_i", { length: 1, depth: 700 })).includes("standard_parameter_override"));
    assert.ok(codes(composeStandardGeometryParameters(standards, library, "aashto_pci_type_i", { length: 1, deck_width: 7 })).includes("unexpected_parameter"));
    assert.ok(codes(composeStandardGeometryParameters(standards, library, "aashto_pci_type_i", {})).includes("missing_contributor_parameter"));
    assert.ok(codes(composeStandardGeometryParameters(standards, library, "unknown_term", { length: 1 })).includes("unknown_geometry_standard"));
  });
  test("the composed parameters object is complete and ordered as the generic definition", () => {
    const { parameters } = standardRecord("aashto_pci_bt_54");
    assert.deepEqual(Object.keys(parameters), library.geometries.i_section_prism.parameters.map((p) => p.name));
  });
});

describe("acquisition validation (GS-AUDIT-01)", () => {
  const compose = (term, values) => composeStandardGeometryParameters(standards, library, term, values);
  const record = (fields) => validateGeometryRecordSemantics(library, standards, { geometry_id: "GEO0001", source_id: "SRC0001", ...fields });

  test("contributor-supplied lengths are validated like a stored record", () => {
    const cases = [
      [10000, true, []], [0.5, true, []], [0, false, ["bound_violation"]], [-1, false, ["bound_violation"]],
      ["10000", false, ["type_mismatch"]], [null, false, ["type_mismatch"]], [true, false, ["type_mismatch"]],
      [Infinity, false, ["nonfinite_number"]], [-Infinity, false, ["nonfinite_number"]], [NaN, false, ["nonfinite_number"]],
    ];
    for (const term of Object.keys(EXPECTED_TERMS)) {
      for (const [length, valid, expected] of cases) {
        const result = compose(term, { length });
        assert.equal(result.valid, valid, `${term} length=${String(length)}: ${JSON.stringify(result.errors)}`);
        assert.deepEqual(codes(result), expected, `${term} length=${String(length)}`);
        assert.equal(record(result.record_fields).valid, valid, `${term} length=${String(length)}: record validator disagrees`);
      }
    }
  });
  test("a valid composition reports the generic derived parameters", () => {
    const result = compose("aashto_pci_type_i", { length: 10000 });
    assert.equal(result.valid, true);
    assert.ok(Math.abs(result.derived_parameters.cross_sectional_area - 276 * 645.16) < 1e-6);
  });
  test("missing, unexpected, overriding, and derived contributor parameters are rejected once each", () => {
    assert.deepEqual(codes(compose("aashto_pci_type_i", {})), ["missing_contributor_parameter"]);
    assert.deepEqual(codes(compose("aashto_pci_type_i", undefined)), ["missing_contributor_parameter"]);
    assert.deepEqual(codes(compose("aashto_pci_type_i", { length: 10000, deck_width: 2000 })), ["unexpected_parameter"]);
    assert.deepEqual(codes(compose("aashto_pci_type_i", { length: 10000, cross_sectional_area: 1 })), ["unexpected_parameter"]);
    for (const value of [711.2, 762]) assert.deepEqual(codes(compose("aashto_pci_type_i", { length: 10000, depth: value })), ["standard_parameter_override"], String(value));
    assert.deepEqual(codes(compose("aashto_pci_type_v", { length: 10000, top_transition_height: 118.035 })), ["standard_parameter_override"]);
    assert.deepEqual(codes(compose("aashto_pci_type_i", [10000])), ["invalid_contributor_values", "missing_contributor_parameter"]);
  });
  test("the Experimental Database contract: valid compositions are records that validate", () => {
    for (const term of Object.keys(EXPECTED_TERMS)) {
      const result = compose(term, { length: 12000 });
      assert.equal(result.valid, true, term);
      assert.equal(record(result.record_fields).valid, true, term);
    }
  });
});

describe("extensibility with synthetic test-only entries (GS-AUDIT-06)", () => {
  const fixture = JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, "tests", "fixtures", "synthetic_geometry_standards.json"), "utf8"));
  const synthetic = {
    metadata: { ...standards.metadata, id: "civita.test.synthetic_geometry_standards", title: "Synthetic Geometry Standards (test only)" },
    conventions: standards.conventions,
    sources: fixture.sources,
    entries: fixture.entries,
  };
  const compose = (term, values) => composeStandardGeometryParameters(synthetic, library, term, values);

  test("general conventions carry no source-, unit-, geometry-, or method-specific assumption", () => {
    assert.equal(Object.hasOwn(standards, "units"), false);
    assert.equal(Object.hasOwn(standards, "supporting_references"), false);
    assert.deepEqual(Object.keys(standards), ["metadata", "conventions", "sources", "entries"]);
    const text = JSON.stringify(standards.conventions);
    for (const pattern of [/original_length|canonical_length/u, /1 in =|\(in\)|"in"/u, /inch/iu, /25\.4/u, /AASHTO/u, /PCI/u, /flange/iu, /i_section/iu, /h_t_eq|A_exc/u, /area_preserving/u, /\bmm\b/u, /decimal_places\b.*\b3\b/u]) {
      assert.doesNotMatch(text, pattern, String(pattern));
    }
  });
  test("source-specific information is held by the sources", () => {
    for (const source of Object.values(standards.sources)) {
      assert.ok(source.verification_references.length >= 1);
      for (const reference of source.verification_references) assert.ok(reference.reference && reference.use);
    }
  });
  test("the area-preserving formula is stated in the approximate entries only", () => {
    for (const [term, entry] of Object.entries(standards.entries)) {
      for (const [name, mapping] of Object.entries(entry.standard_parameters)) {
        if (mapping.mapping === "direct") assert.equal(mapping.description, undefined, `${term} ${name}`);
        else assert.match(mapping.description, /A_exc_t = sum_j h_j \* \(\(w_j_start \+ w_j_end\) \/ 2 - t_w\).*h_t_eq = 2 \* A_exc_t \/ \(b_t - t_w\)/u, `${term} ${name}`);
      }
      const hasFormula = Object.values(entry.standard_parameters).some((m) => m.mapping === "area_preserving_equivalent");
      assert.equal(hasFormula, entry.representation === "approximate", term);
    }
  });
  test("a non-direct mapping without a method description is rejected structurally", async () => {
    const copy = clone(standards);
    delete copy.entries.aashto_pci_type_v.standard_parameters.top_transition_height.description;
    assert.equal((await validateGeometryResources(library, copy)).valid, false);
  });
  test("synthetic entries validate with the production conventions unchanged", async () => {
    const result = await validateGeometryResources(library, synthetic);
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.deepEqual(synthetic.conventions, standards.conventions);
    assert.deepEqual(Object.values(synthetic.entries).map((e) => e.geometry_type_id), ["GLOB-GEO0003", "GLOB-GEO0004", "GLOB-GEO0001"]);
    assert.deepEqual(Object.values(synthetic.entries).map((e) => e.contributor_parameters), [[], ["notch_offset", "notch_depth", "notch_width"], ["length"]]);
    assert.deepEqual([...new Set(Object.values(synthetic.entries).flatMap((e) => Object.values(e.original_dimensions).map((d) => d.unit)))], ["mm", "cm", "in"]);
  });
  test("a standard without contributor parameters composes from no input", () => {
    const result = compose("synthetic_cylinder_150_300", {});
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.deepEqual(result.record_fields.parameters, { length: 300, diameter: 150 });
    assert.deepEqual(codes(compose("synthetic_cylinder_150_300", { length: 600 })), ["standard_parameter_override"]);
  });
  test("several coupled contributor parameters are validated with the standard values", () => {
    const ok = compose("synthetic_notched_beam_15", { notch_offset: 0, notch_depth: 25, notch_width: 5 });
    assert.equal(ok.valid, true, JSON.stringify(ok.errors));
    assert.deepEqual(ok.record_fields.parameters, { length: 550, thickness: 150, depth: 150, notch_offset: 0, notch_depth: 25, notch_width: 5 });
    // notch_depth < depth couples a contributor parameter with a standard-defined one.
    assert.ok(codes(compose("synthetic_notched_beam_15", { notch_offset: 0, notch_depth: 150, notch_width: 5 })).includes("constraint_violation"));
    // notch_depth > 0.5 * notch_width couples two contributor parameters.
    assert.ok(codes(compose("synthetic_notched_beam_15", { notch_offset: 0, notch_depth: 2, notch_width: 5 })).includes("constraint_violation"));
    // notch_offset + 0.5 * notch_width < 0.5 * length couples contributor parameters with the standard length.
    assert.ok(codes(compose("synthetic_notched_beam_15", { notch_offset: 274, notch_depth: 25, notch_width: 5 })).includes("constraint_violation"));
    assert.deepEqual(codes(compose("synthetic_notched_beam_15", { notch_offset: 0, notch_depth: 25 })), ["missing_contributor_parameter"]);
    assert.deepEqual(codes(compose("synthetic_notched_beam_15", { notch_offset: 0, notch_depth: "25", notch_width: 5 })), ["type_mismatch"]);
    for (const result of [compose("synthetic_notched_beam_15", { notch_offset: 0, notch_depth: 150, notch_width: 5 }), ok]) {
      assert.equal(validateGeometryRecordSemantics(library, synthetic, result.record_fields).valid, result.valid);
    }
  });
  test("dimensions published in different units convert exactly", () => {
    const result = compose("synthetic_slab_strip_mixed_units", { length: 3000 });
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.deepEqual(result.record_fields.parameters, { length: 3000, thickness: 101.6, depth: 600 });
    const copy = clone(synthetic);
    copy.entries.synthetic_notched_beam_15.standard_parameters.length.value = 55;
    assert.ok(codes(validateGeometryStandardsSemantics(copy, library)).includes("value_mismatch"));
  });
  test("the synthetic entries are not in the production vocabulary", () => {
    for (const term of Object.keys(fixture.entries)) assert.equal(Object.hasOwn(standards.entries, term), false, term);
    for (const id of Object.keys(fixture.sources)) assert.equal(Object.hasOwn(standards.sources, id), false, id);
  });
});

describe("command-line interface", () => {
  const script = path.join(REPOSITORY_ROOT, "scripts", "validate_geometry_library.mjs");
  const run = (args = []) => spawnSync(process.execPath, [script, "--strict", ...args], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
  const temporary = (t, content) => {
    const dir = mkdtempSync(path.join(tmpdir(), "civita-geometry-standards-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "geometry_standards.json");
    writeFileSync(file, content);
    return file;
  };

  test("validates the authoritative vocabulary", () => {
    const cli = run();
    assert.equal(cli.status, 0, cli.stdout + cli.stderr);
    for (const stage of ["geometry-standards parse", "geometry-standards structural", "geometry-standards semantic"]) assert.match(cli.stdout, new RegExp(`\\[PASSED\\] ${stage}`));
    assert.match(cli.stdout, /9 terms \(4 exact, 5 approximate\)/);
    assert.doesNotMatch(cli.stdout, /standard-library/);
  });
  test("fails on duplicate terms", (t) => {
    const cli = run([`--geometry-standards=${temporary(t, standardsText.replace('"aashto_pci_type_ii": {', '"aashto_pci_type_i": {'))}`]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /\[FAILED\] geometry-standards structural/);
    assert.match(cli.stdout, /duplicate key "aashto_pci_type_i"/);
  });
  test("fails on a semantic error", (t) => {
    const copy = clone(standards);
    copy.entries.aashto_pci_bt_54.standard_parameters.depth.value = 1371;
    const cli = run([`--geometry-standards=${temporary(t, JSON.stringify(copy))}`]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /\[FAILED\] geometry-standards semantic/);
  });
  test("the vocabulary path is the documented one", () => {
    assert.equal(GEOMETRY_STANDARDS_PATH, "libraries/geometry/geometry_standards.json");
  });
});
