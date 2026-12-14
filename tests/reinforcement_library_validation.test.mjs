import crossTie from "./fixtures/crosstie_set.json" with { type: "json" };
import closed from "./fixtures/stirrup_set_closed_rectangular.json" with { type: "json" };
import openU from "./fixtures/stirrup_set_open_u.json" with { type: "json" };
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readReinforcementLibrary,
  validateReinforcementLibrary,
  validateReinforcementInstance,
} from "../scripts/reinforcement_library_validation.mjs";

const library = readReinforcementLibrary();
const entry = library.reinforcements.longitudinal_bar_layer;
function validate(input, options) {
  return validateReinforcementInstance(library, entry.reinforcement_type_id, entry.version, input, options);
}
function reject(result, code) {
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === code), JSON.stringify(result.errors));
}
function derived(input, options) {
  const result = validate(input, options);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  return result.derived_parameters;
}

// Synthetic inputs exercise individual rules without describing experimental records.
const bar = Object.freeze({
  bar_count: 1, bar_direction: "x", start_x: -35, start_y: 4, start_z: 0,
  bar_length: 100, bar_nominal_diameter: 10, rebar_bent: false,
});
const layer = { ...bar, bar_count: 3, spacing_direction: "y", bar_spacing: 20 };
const bends = { ...layer, rebar_bent: true, bend_location: "both",
  bend_direction: "+z", bend_length: 25, bend_radius: 10 };
const interval = (start_distance, unbonded_length) => ({ start_distance, unbonded_length });
const omit = (source, key) => Object.fromEntries(Object.entries(source).filter(([candidate]) => candidate !== key));

test("published catalog passes structure, metadata, definition and figure checks", () => {
  assert.deepEqual(validateReinforcementLibrary(library), { valid: true, errors: [] });
});

for (const [label, change, error] of [
  ["entry key and name disagree", (copy, e) => { e.name = "renamed"; }, "name_mismatch"],
  ["duplicate type ID", (copy, e) => {
    copy.reinforcements.duplicate = { ...e, name: "duplicate" };
  }, "duplicate_identifier"],
  ["duplicate parameter name", (copy, e) => { e.parameters.push(e.parameters[0]); }, "duplicate_parameter"],
  ["derived name duplicates an input", (copy, e) => {
    e.derived_parameters[0].name = e.parameters[0].name;
  }, "duplicate_parameter"],
  ["impossible integer bounds", (copy, e) => { e.parameters[0].maximum = 0.9; }, "parameter_bounds"],
  ["library version disagrees with metadata", copy => { copy.version = "1.1.0"; }, "version_mismatch"],
  ["figure asset has the wrong format", (copy, e) => {
    const figure = e.reference_system.figures.single_straight;
    figure.path = figure.pdf_path;
  }, "figure_path"],
  ["figure asset is missing", (copy, e) => {
    e.reference_system.figures.single_straight.path = "libraries/reinforcements/figures/generated/missing.svg";
  }, "figure_file"],
  ["figure path escapes the library", (copy, e) => {
    e.reference_system.figures.single_straight.path = "../unrelated.svg";
  }, "schema"],
]) {
  test("catalog rejects " + label, () => {
    const copy = structuredClone(library);
    change(copy, copy.reinforcements.longitudinal_bar_layer);
    reject(validateReinforcementLibrary(copy), error);
  });
}

test("single straight bar derives area, dimensions, and volume", () => {
  assert.deepEqual(derived(bar), {
    number_of_bent_ends: 0, total_nominal_area: 25 * Math.PI, layer_width: 10,
    developed_bar_length: 100, layer_geometric_volume: 2500 * Math.PI,
  });
  assert.equal(validate(bar).resolved_parameters.start_x, -35);
  reject(validateReinforcementInstance(library, entry.reinforcement_type_id, "9.0.0", bar), "unresolved_type");
});

test("custom diameter and area are mutually exclusive", () => {
  const noDiameter = omit(bar, "bar_nominal_diameter");
  const areaOnly = validate({ ...noDiameter, bar_nominal_area: 25 * Math.PI });
  assert.equal(areaOnly.valid, true);
  assert.ok(Math.abs(areaOnly.resolved_parameters.bar_nominal_diameter - 10) < 1e-12);
  reject(validate(noDiameter), "schema");
  reject(validate({ ...bar, bar_nominal_area: 25 * Math.PI }), "schema");
});

test("standard designation requires matching catalog diameter and area", () => {
  const input = { ...bar, bar_designation: "synthetic_designation", bar_nominal_area: 79 };
  const registry = new Map([[input.bar_designation, { bar_nominal_area: 79, bar_nominal_diameter: 10 }]]);
  const options = { barDesignations: registry };
  reject(validate(input), "unresolved_designation");
  reject(validate({ ...input, bar_nominal_area: 80 }, options), "designation_mismatch");
  reject(validate(omit(input, "bar_nominal_area"), options), "schema");
  const output = derived(input, options);
  assert.equal(output.total_nominal_area, 79);
  assert.equal(output.layer_geometric_volume, 2500 * Math.PI);
});

for (const [name, input] of [
  ["missing spacing", omit(layer, "bar_spacing")],
  ["spacing parallel to bar", { ...layer, spacing_direction: "x" }],
  ["spacing for one bar", { ...bar, bar_spacing: 20, spacing_direction: "y" }],
  ["bends for straight bar", { ...bar, bend_radius: 10 }],
  ["bend direction along the bar axis", { ...bends, bend_direction: "-x" }],
  ["bend direction along the spacing axis", { ...bends, bend_direction: "+y" }],
  ["bent bar without location", omit(bends, "bend_location")],
  ["unknown field", { ...bar, layer_width: 10 }],
  ["nonfinite coordinates", { ...bar, start_z: Infinity }],
  ["nonfinite radius", { ...bends, bend_radius: NaN }],
  ["null unbonded intervals", { ...bar, unbonded_segments: null }],
  ["zero unbonded length", { ...bar, unbonded_segments: [interval(0, 0)] }],
]) {
  test("instance structure rejects " + name, () => reject(validate(input), "schema"));
}

test("spacing is strictly greater than diameter and width includes outer surfaces", () => {
  reject(validate({ ...layer, bar_spacing: 10 }), "bar_spacing");
  reject(validate({ ...layer, bar_spacing: 9 }), "bar_spacing");
  assert.equal(derived(layer).layer_width, 50);
  assert.equal(derived(layer).clear_spacing, 10);
});

test("rounded bend bounds and derived length implement the agreed inequalities", () => {
  reject(validate({ ...bends, bend_radius: 5 }), "bend_radius");
  reject(validate({ ...bends, bend_radius: 26 }), "bend_radius");
  reject(validate({ ...bends, bar_length: 19 }), "bend_radius");
  assert.equal(derived({ ...bends, bar_length: 20 }).number_of_bent_ends, 2);
  assert.equal(derived({ ...bends, bend_radius: 25 }).number_of_bent_ends, 2);
  assert.equal(derived(bends).developed_bar_length, 100 + 2 * (25 - (2 - Math.PI / 2) * 10));
  assert.deepEqual(validate(bends).idealized_derived_parameters, []);
});

test("miter thresholds are inclusive per leg and strict for two bent reference ends", () => {
  const single = omit({ ...bends, bend_location: "start", bar_length: 5, bend_length: 5 }, "bend_radius");
  assert.equal(derived(single).developed_bar_length, 10);
  reject(validate({ ...single, bend_length: 4.9 }), "miter_leg");
  reject(validate({ ...single, bar_length: 4.9 }), "bar_length");
  reject(validate({ ...single, bend_location: "both", bar_length: 10 }), "bar_length");
  const result = validate({ ...single, bend_location: "both", bar_length: 11 });
  assert.equal(result.derived_parameters.developed_bar_length, 21);
  assert.deepEqual(result.idealized_derived_parameters, ["developed_bar_length", "layer_geometric_volume"]);
});

test("omitted and empty unbonded segments resolve to the same fully bonded condition", () => {
  const omitted = validate(bar);
  const empty = validate({ ...bar, unbonded_segments: [] });
  assert.deepEqual(omitted, empty);
  assert.deepEqual(omitted.resolved_parameters.unbonded_segments, []);
  assert.equal(Object.hasOwn(bar, "unbonded_segments"), false);
});

test("unbonded intervals may touch and be unordered, and must stay within the straight portion", () => {
  const touching = [interval(50, 40), interval(10, 40)];
  const result = validate({ ...bends, unbonded_segments: touching });
  assert.equal(result.valid, true);
  assert.deepEqual(result.resolved_parameters.unbonded_segments, touching);
  reject(validate({ ...bends, unbonded_segments: [interval(9, 20)] }), "unbonded_bounds");
  reject(validate({ ...bends, unbonded_segments: [interval(80, 11)] }), "unbonded_bounds");
  reject(validate({ ...bends, unbonded_segments: [interval(10, 20), interval(29, 1)] }), "unbonded_overlap");
  assert.equal(validate({ ...bends, bend_location: "start", unbonded_segments: [interval(10, 90)] }).valid, true);
  assert.equal(validate({ ...bends, bend_location: "end", unbonded_segments: [interval(0, 90)] }).valid, true);
  const miter = omit(bends, "bend_radius");
  assert.equal(validate({ ...miter, unbonded_segments: [interval(0, 100)] }).valid, true);
});

test("decimal interval endpoints compare without binary addition artifacts", () => {
  assert.equal(validate({ ...bar, bar_length: 0.5,
    unbonded_segments: [interval(0.1, 0.2), interval(0.3, 0.2)] }).valid, true);
  reject(validate({ ...bar, bar_length: 0.3,
    unbonded_segments: [interval(0.1, 0.20000000000000004)] }), "unbonded_bounds");
});

test("nonfinite derived quantities fail instance validation", () => {
  reject(validate({ ...bar, bar_length: 1e308 }), "nonfinite_derived");
});

test("a draft reinforcement may omit figure assets, while a released entry requires them", () => {
  const copy = structuredClone(library);
  const draft = copy.reinforcements.stirrup_set;
  assert.deepEqual(Object.keys(draft.reference_system.figures).sort(), [
    "closed_rectangular", "open_u",
  ]);
  draft.reference_system.figures = {};
  assert.equal(validateReinforcementLibrary(copy).valid, true);
  draft.status = "released";
  reject(validateReinforcementLibrary(copy), "schema");
});

const stirrup = library.reinforcements.stirrup_set;
const checkSet = (input, type = stirrup) =>
  validateReinforcementInstance(library, type.reinforcement_type_id, type.version, input);

for (const example of [closed, openU]) {
  const input = example.parameters;
  test(input.profile + " accepts the illustrated schema and reserves semantic validation", () => {
    assert.equal(example.reinforcement_type_id, stirrup.reinforcement_type_id);
    assert.equal(example.reinforcement_type_version, stirrup.version);
    reject(checkSet(input), "unsupported_type");
    reject(checkSet(omit({ ...input, piece_count: 1 }, "piece_spacing")), "unsupported_type");
    reject(checkSet(omit({ ...input, bar_nominal_area: 28 }, "bar_nominal_diameter")), "unsupported_type");
    for (const key of ["piece_spacing", "hook_tail_length", "corner_long_bar_nominal_diameter", "profile"]) {
      reject(checkSet(omit(input, key)), "schema");
    }
    for (const patch of [{ piece_count: 1 }, { hook_radius: 9 }, { corner_radius: 9 },
      { hook_tail_length: 0 }, { corner_long_bar_nominal_diameter: 0 }, { bar_nominal_area: 28 },
      { end_1: { kind: "none" } }, { unbonded_segments: [] }]) {
      reject(checkSet({ ...input, ...patch }), "schema");
    }
  });
  test(input.profile + " reference outputs agree with the illustrated centerline", () => {
    const expected = example.expected_derived_parameters;
    assert.deepEqual(Object.keys(expected).sort(), stirrup.derived_parameters.map(p => p.name).sort());
    const d = input.bar_nominal_diameter;
    const r = (d + input.corner_long_bar_nominal_diameter) / 2;
    const w = input.width ?? input.base_width;
    const h = input.height ?? input.leg_length;
    const thickness = example === closed ? 2 * d : d;
    const extra = s => Math.hypot(s, d / 2) - s;
    const leg = h - 2 * r;
    const quarter = Math.PI * r / 2;
    const body = example === closed
      ? 2 * (w - 2 * r) + 3 * quarter + extra(leg + quarter) + extra(leg + quarter / 2 - r)
      : w - 2 * r + 2 * quarter;
    const length = body + 2 * leg + 3 * quarter + 2 * input.hook_tail_length;
    const total = length * input.piece_count;
    const values = {
      hook_radius: r, corner_radius: r, overall_width: w + d, overall_height: h + d,
      overall_thickness: thickness, set_extent: thickness + (input.piece_count - 1) * input.piece_spacing,
      developed_piece_length: length, total_developed_length: total,
      reinforcement_volume: total * Math.PI * d ** 2 / 4,
    };
    for (const [key, value] of Object.entries(values)) assert.ok(Math.abs(expected[key] - value) < 1e-8, key);
  });
}

test("closed stirrups and planar U stirrups enforce distinct inputs", () => {
  const rect = closed.parameters;
  const u = openU.parameters;
  reject(checkSet({ ...rect, in_plane_angle: 359 }), "unsupported_type");
  reject(checkSet({ ...u, opening_direction: "-z" }), "unsupported_type");
  for (const input of [
    omit(rect, "closure_corner"), omit(rect, "height"), { ...rect, in_plane_angle: 360 },
    { ...rect, width_side_hook: { hook_tail_length: 20 } }, { ...rect, leg_length: 70 },
    omit(u, "leg_length"), { ...u, leg_1_length: 70, leg_2_length: 75 },
    { ...u, opening_direction: "+x" }, { ...u, opening_direction: "-x" },
    { ...u, in_plane_angle: 0 }, { ...u, closure_corner: rect.closure_corner },
  ]) reject(checkSet(input), "schema");
});

test("crossties have a dedicated type and independent end details", () => {
  const type = library.reinforcements.crosstie_set;
  assert.equal(type.reinforcement_type_id, "GLOB-REINF0003");
  const tie = crossTie.parameters;
  assert.equal(type.reinforcement_type_id, crossTie.reinforcement_type_id);
  reject(checkSet(tie, type), "unsupported_type");
  reject(checkSet(tie), "schema");
  reject(checkSet(openU.parameters, type), "schema");
  for (const input of [{ ...tie, profile: "crosstie" }, { ...tie, length_direction: "+x" },
    { ...tie, end_1: { kind: "none" } }, { ...tie, end_2: omit(tie.end_2, "hook_turn") },
    { ...tie, end_1: { ...tie.end_1, hook_radius: 9 } }, omit(tie, "end_1"),
    omit(tie, "length"), { ...tie, length: 0 }, { ...tie, span: tie.length },
    omit(tie, "length_direction"), { ...tie, span_direction: tie.length_direction },
    omit(tie, "long_bar_nominal_diameter"), { ...tie, long_bar_nominal_diameter: 0 },
    { ...tie, end_2: { ...tie.end_2, long_bar_nominal_diameter: 12 } },
    omit(tie, "piece_spacing")]) reject(checkSet(input, type), "schema");
});

test("crosstie schema permits independent hook choices at both ends", () => {
  const type = library.reinforcements.crosstie_set;
  const tie = crossTie.parameters;
  const choices = [90, 135, 180].flatMap(hook_angle =>
    ["clockwise", "counterclockwise"].map(hook_turn => ({ hook_angle, hook_turn })));
  // A schema pass still reaches unsupported_type until the geometry validator exists.
  for (const first of choices) {
    for (const second of choices) {
      reject(checkSet({ ...tie, end_1: { ...tie.end_1, ...first },
        end_2: { ...tie.end_2, ...second } }, type), "unsupported_type");
    }
  }
  for (const end of ["end_1", "end_2"]) {
    reject(checkSet(omit(tie, end), type), "schema");
    for (const key of ["hook_angle", "hook_turn", "hook_tail_length"]) {
      reject(checkSet({ ...tie, [end]: omit(tie[end], key) }, type), "schema");
    }
    for (const patch of [{ hook_angle: 45 }, { hook_turn: "left" }, { hook_tail_length: 0 },
      { hook_radius: 9 }, { long_bar_nominal_diameter: 12 }]) {
      reject(checkSet({ ...tie, [end]: { ...tie[end], ...patch } }, type), "schema");
    }
  }
});

test("crosstie orientation uses a signed transverse axis and single pieces omit pitch", () => {
  const type = library.reinforcements.crosstie_set;
  const single = omit({ ...crossTie.parameters, piece_count: 1 }, "piece_spacing");
  for (const axis of ["x", "y", "z"]) {
    for (const direction of ["+x", "-x", "+y", "-y", "+z", "-z"]) {
      reject(checkSet({ ...single, spacing_direction: axis, length_direction: direction }, type),
        direction[1] === axis ? "schema" : "unsupported_type");
    }
  }
  reject(checkSet({ ...single, piece_spacing: 35 }, type), "schema");
  reject(checkSet({ ...single, in_plane_angle: 360 }, type), "schema");
  reject(checkSet(omit(single, "in_plane_angle"), type), "unsupported_type");
});

test("illustrated crosstie dimensions, flat tips and nominal volume agree with the fixture", () => {
  const type = library.reinforcements.crosstie_set;
  assert.equal(type.version, crossTie.reinforcement_type_version);
  const { parameters: p, expected_derived_parameters: expected } = crossTie;
  const { end_1: left, end_2: right, piece_count: count, bar_nominal_diameter: d } = p;
  assert.deepEqual([left.hook_angle, left.hook_turn, right.hook_angle, right.hook_turn],
    [90, "clockwise", 135, "counterclockwise"]);
  const r = (d + p.long_bar_nominal_diameter) / 2;
  const straight = p.length - 2 * r;
  assert.ok(straight >= p.long_bar_nominal_diameter && p.piece_spacing > d);
  const developed = straight + 5 * Math.PI * r / 4 + left.hook_tail_length + right.hook_tail_length;
  // The straight tails in this example stay inside the lateral bounds of the bends.
  // The upper right tip projects only the normal component of the section radius.
  const topLeft = r + left.hook_tail_length;
  const topRight = r + (r + right.hook_tail_length + d / 2) / Math.SQRT2;
  const values = {
    hook_radius: r, straight_length: straight, overall_width: p.length + d,
    overall_height: Math.max(topLeft, topRight) + d / 2, overall_thickness: d,
    developed_piece_length: developed, total_developed_length: count * developed,
    set_extent: (count - 1) * p.piece_spacing + d,
    reinforcement_volume: count * developed * Math.PI * d ** 2 / 4,
  };
  assert.deepEqual(Object.keys(values).sort(), type.derived_parameters.map(p => p.name).sort());
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(values).sort());
  for (const [key, value] of Object.entries(values)) assert.ok(Math.abs(value - expected[key]) < 1e-8, key);
});
