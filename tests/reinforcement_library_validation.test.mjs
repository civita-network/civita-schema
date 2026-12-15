import { verifyFigures } from "../scripts/reinforcement_figure_integrity.mjs";
import { closedInterference } from "../scripts/stirrup_closure.mjs";
import { readFileSync } from "node:fs";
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
// The authoritative designation vocabulary; tests never fabricate standardized bar properties.
const vocabulary = JSON.parse(readFileSync(new URL("../libraries/reinforcements/bar_designations.json", import.meta.url), "utf8")).entries;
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
    developed_bar_length: 100, reinforcement_nominal_volume: 2500 * Math.PI, reinforcement_geometric_volume: 2500 * Math.PI,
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

test("a standard designation alone defines the section, also with an injected vocabulary", () => {
  const designated = { ...omit(bar, "bar_nominal_diameter"), bar_designation: "astm_a615_a615m_2016_3" };
  const { bar_nominal_diameter: D, bar_nominal_area: A } = vocabulary.astm_a615_a615m_2016_3;
  const output = derived(designated);
  assert.equal(output.total_nominal_area, A);
  assert.equal(output.reinforcement_geometric_volume, 100 * (Math.PI / 4 * D ** 2));
  // An injected authoritative Map replaces the default vocabulary.
  const options = { barDesignations: new Map([["astm_a615_a615m_2016_3", vocabulary.astm_a615_a615m_2016_3]]) };
  assert.deepEqual(derived(designated, options), output);
  reject(validate({ ...designated, bar_designation: "astm_a615_a615m_2016_4" }, options), "unresolved_designation");
  reject(validate({ ...designated, bar_nominal_diameter: D }, options), "schema");
  reject(validate({ ...designated, bar_nominal_area: A }, options), "schema");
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

test("miter fit and contact between opposite legs of a single bar", () => {
  const single = omit({ ...bends, bend_location: "start", bar_length: 5, bend_length: 5 }, "bend_radius");
  assert.equal(derived(single).developed_bar_length, 10);
  reject(validate({ ...single, bend_length: 4.9 }), "miter_leg");
  reject(validate({ ...single, bar_length: 4.9 }), "bar_length");
  const touching = { ...single, bend_location: "both", bar_length: 10 };
  accept(validate(touching));
  accept(validate({ ...touching, bar_length: 10 - 1e-5 }));
  reject(validate({ ...touching, bar_length: 10 - 1.1e-5 }), "bar_length");
  reject(validate({ ...layer, bar_spacing: 10 }), "bar_spacing");
  const result = validate({ ...single, bend_location: "both", bar_length: 11 });
  assert.equal(result.derived_parameters.developed_bar_length, 21);
  assert.deepEqual(result.idealized_derived_parameters, ["developed_bar_length", "reinforcement_nominal_volume", "reinforcement_geometric_volume"]);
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

function accept(result) {
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  return result.derived_parameters;
}

const stirrup = library.reinforcements.stirrup_set;
const checkSet = (input, type = stirrup) =>
  validateReinforcementInstance(library, type.reinforcement_type_id, type.version, input);

for (const example of [closed, openU]) {
  const input = example.parameters;
  test(input.profile + " validates the illustrated geometry and section alternatives", () => {
    assert.equal(example.reinforcement_type_id, stirrup.reinforcement_type_id);
    assert.equal(example.reinforcement_type_version, stirrup.version);
    accept(checkSet(input));
    accept(checkSet(omit({ ...input, piece_count: 1 }, "piece_spacing")));
    accept(checkSet(omit({ ...input, bar_nominal_area: 28 }, "bar_nominal_diameter")));
    for (const key of ["piece_spacing", "hook_tail_length", "longitudinal_bar_nominal_diameter", "profile"]) {
      reject(checkSet(omit(input, key)), "schema");
    }
    for (const patch of [{ piece_count: 1 }, { hook_radius: 9 }, { corner_radius: 9 },
      { hook_tail_length: 0 }, { longitudinal_bar_nominal_diameter: 0 }, { bar_nominal_area: 28 },
      { end_1: { kind: "none" } }, { unbonded_segments: [] }]) {
      reject(checkSet({ ...input, ...patch }), "schema");
    }
  });
  test(input.profile + " reference outputs agree with the illustrated centerline", () => {
    const expected = example.expected_derived_parameters;
    assert.deepEqual(Object.keys(expected).sort(), stirrup.derived_parameters.map(p => p.name).sort());
    const d = input.bar_nominal_diameter;
    const r = (d + input.longitudinal_bar_nominal_diameter) / 2;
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
      reinforcement_nominal_volume: total * Math.PI * d ** 2 / 4,
      reinforcement_geometric_volume: total * Math.PI * d ** 2 / 4,
    };
    for (const [key, value] of Object.entries(values)) assert.ok(Math.abs(expected[key] - value) < 1e-8, key);
  });
}

test("closed stirrups and planar U stirrups enforce distinct inputs", () => {
  const rect = closed.parameters;
  const u = openU.parameters;
  accept(checkSet({ ...rect, in_plane_angle: 359 }));
  accept(checkSet({ ...u, opening_direction: "-z" }));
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
  accept(checkSet(tie, type));
  reject(checkSet(tie), "schema");
  reject(checkSet(openU.parameters, type), "schema");
  for (const input of [{ ...tie, profile: "crosstie" }, { ...tie, length_direction: "+x" },
    { ...tie, end_1: { kind: "none" } }, { ...tie, end_2: omit(tie.end_2, "hook_turn") },
    { ...tie, end_1: { ...tie.end_1, hook_radius: 9 } }, omit(tie, "end_1"),
    omit(tie, "length"), { ...tie, length: 0 }, { ...tie, span: tie.length },
    omit(tie, "length_direction"), { ...tie, span_direction: tie.length_direction },
    omit(tie, "longitudinal_bar_nominal_diameter"), { ...tie, longitudinal_bar_nominal_diameter: 0 },
    { ...tie, end_2: { ...tie.end_2, longitudinal_bar_nominal_diameter: 12 } },
    omit(tie, "piece_spacing")]) reject(checkSet(input, type), "schema");
});

test("all ten outputs for 36 independent hook configurations and invalid end inputs", () => {
  const type = library.reinforcements.crosstie_set;
  const tie = crossTie.parameters;
  const choices = [90, 135, 180].flatMap(hook_angle =>
    ["clockwise", "counterclockwise"].map(hook_turn => ({ hook_angle, hook_turn })));

  for (const first of choices) {
    for (const second of choices) {
      checkTieOutputs({ ...tie, end_1: { ...tie.end_1, ...first },
        end_2: { ...tie.end_2, ...second } }, 6, 9*Math.PI);
    }
  }
  for (const end of ["end_1", "end_2"]) {
    reject(checkSet(omit(tie, end), type), "schema");
    for (const key of ["hook_angle", "hook_turn", "hook_tail_length"]) {
      reject(checkSet({ ...tie, [end]: omit(tie[end], key) }, type), "schema");
    }
    for (const patch of [{ hook_angle: 45 }, { hook_turn: "left" }, { hook_tail_length: 0 },
      { hook_radius: 9 }, { longitudinal_bar_nominal_diameter: 12 }]) {
      reject(checkSet({ ...tie, [end]: { ...tie[end], ...patch } }, type), "schema");
    }
  }
});

test("crosstie orientation uses a signed transverse axis and single pieces omit pitch", () => {
  const type = library.reinforcements.crosstie_set;
  const single = omit({ ...crossTie.parameters, piece_count: 1 }, "piece_spacing");
  for (const axis of ["x", "y", "z"]) {
    for (const direction of ["+x", "-x", "+y", "-y", "+z", "-z"]) {
      const result = checkSet({ ...single, spacing_direction: axis, length_direction: direction }, type);
      if (direction[1] === axis) reject(result, "schema");
      else accept(result);
    }
  }
  reject(checkSet({ ...single, piece_spacing: 35 }, type), "schema");
  reject(checkSet({ ...single, in_plane_angle: 360 }, type), "schema");
  accept(checkSet(omit(single, "in_plane_angle"), type));
});

test("illustrated crosstie dimensions, flat tips and nominal volume agree with the fixture", () => {
  const type = library.reinforcements.crosstie_set;
  assert.equal(type.version, crossTie.reinforcement_type_version);
  const { parameters: p, expected_derived_parameters: expected } = crossTie;
  const { end_1: left, end_2: right, piece_count: count, bar_nominal_diameter: d } = p;
  assert.deepEqual([left.hook_angle, left.hook_turn, right.hook_angle, right.hook_turn],
    [90, "clockwise", 135, "counterclockwise"]);
  const r = (d + p.longitudinal_bar_nominal_diameter) / 2;
  const straight = p.length - 2 * r;
  assert.ok(straight >= p.longitudinal_bar_nominal_diameter && p.piece_spacing > d);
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
    reinforcement_nominal_volume: count * developed * Math.PI * d ** 2 / 4,
    reinforcement_geometric_volume: count * developed * Math.PI * d ** 2 / 4,
  };
  assert.deepEqual(Object.keys(values).sort(), type.derived_parameters.map(p => p.name).sort());
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(values).sort());
  for (const [key, value] of Object.entries(values)) assert.ok(Math.abs(value - expected[key]) < 1e-8, key);
});

const tieType = library.reinforcements.crosstie_set;
const tie = crossTie.parameters;
const rect = closed.parameters;
const u = openU.parameters;
const near = (x, y) => assert.ok(Math.abs(x - y) <= 1e-11 * Math.max(1, Math.abs(y)), x + " vs " + y);

for (const name of ["bent_layer", "single_bend_layer", "straight_layer", "single_straight"]) {
  test("validate longitudinal illustration " + name, () => {
    const file = new URL("./fixtures/longitudinal_bar_layer_" + name + ".json", import.meta.url);
    const f = JSON.parse(readFileSync(file, "utf8"));
    const p = f.parameters;
    const d = accept(validateReinforcementInstance(library, f.reinforcement_type_id, f.reinforcement_type_version, p));
    const bends = p.rebar_bent ? (p.bend_location === "both" ? 2 : 1) : 0;
    const length = p.bar_length + (bends ? bends * (p.bend_length + (Math.PI/2 - 2)*p.bend_radius) : 0);
    near(d.developed_bar_length, length);
    near(d.reinforcement_nominal_volume, length * p.bar_count * Math.PI * p.bar_nominal_diameter**2 / 4);
    near(d.reinforcement_geometric_volume, d.reinforcement_nominal_volume);
  });
}

for (const f of [closed, openU, crossTie]) {
  const name = f.parameters.profile ?? "crosstie";
  const type = f === crossTie ? tieType : stirrup;
  const p = f.parameters;
  test(name + " reproduces every reference output without modifying the input", () => {
    const original = structuredClone(p);
    const values = accept(checkSet(p, type));
    assert.deepEqual(p, original);
    assert.deepEqual(Object.keys(values).sort(), Object.keys(f.expected_derived_parameters).sort());
    for (const [key, expected] of Object.entries(f.expected_derived_parameters)) near(values[key], expected);
    const legacy = type === stirrup ? "corner_long_bar_nominal_diameter" : "long_bar_nominal_diameter";
    reject(checkSet({ ...omit(p, "longitudinal_bar_nominal_diameter"), [legacy]: 12 }, type), "schema");
  });
  test(name + " separates repeated envelopes strictly, including sub-tolerance differences", () => {
    const pitch = f === closed ? 12 : 6;
    for (const offset of [-1e-8, 0]) reject(checkSet({ ...p, piece_spacing: pitch + offset }, type), "piece_spacing");
    accept(checkSet({ ...p, piece_spacing: pitch + 1e-8 }, type));
    reject(checkSet({ ...p, piece_spacing: 1e308 }, type), "nonfinite_derived");
  });
}

test("all entries use tabulated area and swept circular area independently", () => {
  const section = { bar_designation: "astm_a615_a615m_2016_4" };
  for (const [type,p] of [[entry,layer], [stirrup,rect], [stirrup,u], [tieType,tie]]) {
    const input = { ...omit(p, "bar_nominal_diameter"), ...section, ...(p === u ? {base_width:100} : {}) };
    const d = accept(checkSet(input, type));
    const length = type === entry ? p.bar_count * d.developed_bar_length : d.total_developed_length;
    near(d.reinforcement_nominal_volume, 129 * length);
    near(d.reinforcement_geometric_volume, Math.PI * 6.35**2 * length);
    reject(checkSet({ ...input, bar_nominal_area: 129 }, type), "schema");
    reject(checkSet({ ...input, bar_nominal_area: 128 }, type), "schema");
  }
});

for (const [index, [D,B,width,height,hook_tail_length]] of [
  [6,12,200,30,36], [6,12,74,66,66], [10,4,400,21.001,0.001], [10,10,400,30.001,20],
].entries()) {
  test("closed audit CX-" + (index + 1) + " detects swept-solid penetration", () => {
    reject(checkSet({ ...rect, bar_nominal_diameter:D, longitudinal_bar_nominal_diameter:B,
      width, height, hook_tail_length }), "closure_interference");
  });
}

test("SC-1 clears the perimeter but hits the lower bar, SC-2 clears both", () => {
  // At t = 12.5 / sqrt(2) the lower bar axis is inside the tail rectangle.
  assert.equal(closedInterference(380,12.5,10,5,10,1e-5), false);
  reject(checkSet({ ...rect, bar_nominal_diameter:10, longitudinal_bar_nominal_diameter:10,
    width:400, height:32.5, hook_tail_length:10 }), "longitudinal_interference");
  accept(checkSet({ ...u, base_width:35, hook_tail_length:0.001 }));
});

test("OU-1 through OU-3 reject interference at the opening and base", () => {
  reject(checkSet({ ...u, base_width:30, hook_tail_length:0.001 }), "opening");
  reject(checkSet({ ...u, hook_tail_length:27.7 }), "opening");
  reject(checkSet({ ...u, base_width:300, leg_length:30, hook_tail_length:40 }), "base_interference");
});

test("U tip contact uses signed horizontal clearance including both tolerance boundaries", () => {
  for (const scale of [1, 0.0001]) {
    const tol = Math.max(1e-8, 6e-6 * scale);
    const at = gap => checkSet({ ...u, base_width:74*scale, leg_length:70*scale,
      bar_nominal_diameter:6*scale, longitudinal_bar_nominal_diameter:12*scale,
      hook_tail_length:(56*scale-gap)/Math.SQRT2-12*scale });
    for (const gap of [-tol, 0, tol, 2*tol]) accept(at(gap));
    reject(at(-1.01*tol), "opening");
  }
});

test("preserve local dimensions and submitted orientation across equivalent descriptions", () => {
  for (const [p,type] of [[rect,stirrup],[tie,tieType]]) {
    const rotated = { ...p, start_x:-450, in_plane_angle:359.5, spacing_direction:"z" };
    if (p === rect) rotated.closure_corner = "negative_width_negative_height";
    const result = checkSet(rotated, type);
    assert.deepEqual(accept(result), accept(checkSet(p,type)));
    assert.deepEqual(omit(result.resolved_parameters, "bar_nominal_area"), rotated);
  }
  reject(checkSet({ ...rect, width:1e308 }), "resolution");
  reject(checkSet({ ...rect, longitudinal_bar_nominal_diameter:4, height:15 }), "ramp_fit");
});

test("crosstie nominal axes depend on both turns and flat 180 degree returns may just meet", () => {
  const run = patch => checkSet({ ...tie, ...patch }, tieType);
  reject(run({length:18}), "straight_length");
  reject(run({length:29.99}), "longitudinal_overlap");
  accept(run({length:30}));
  accept(run({length:29.99, end_2:{...tie.end_2, hook_turn:"clockwise"}}));
  const end_1 = {...tie.end_1, hook_angle:180, hook_tail_length:27};
  const end_2 = {...tie.end_2, hook_angle:180, hook_tail_length:27};
  accept(run({ end_1, end_2 }));
  reject(run({ end_1, end_2:{...end_2, hook_tail_length:27.01} }), "tail_overlap");
  reject(run({ end_1:{...end_1, hook_tail_length:65}, end_2 }), "hook_interference");
});

test("all seven source revisions bind both rendered formats to reviewed bytes", () => {
  assert.equal(verifyFigures(), 7);
  for (const [suffix, expected] of [
    ["generated/crosstie_set.pdf", "pdf"], ["generated/crosstie_set.svg", "svg"],
    ["tikz/crosstie_set.tex", "source"], ["tikz/build_crosstie_paths.py", "source"],
    ["tikz/civita_geometry_style.tex", "source"], ["fixtures/crosstie_set.json", "source"],
  ]) {
    const changed = path => {
      const file = readFileSync(new URL("../" + path, import.meta.url));
      return path.endsWith(suffix) ? Buffer.concat([file, Buffer.from(" ")]) : file;
    };
    assert.throws(() => verifyFigures(changed), new RegExp("crosstie_set/" + expected + "_sha256"));
  }
});

test("computed defaults and nested objects are isolated from the submission", () => {
  for (const [type,p] of [[entry,bar], [stirrup,rect], [stirrup,u], [tieType,tie]]) {
    const input = omit(structuredClone(p), "in_plane_angle");
    const untouched = structuredClone(input);
    const result = checkSet(input, type);
    accept(result);
    const resolved = result.resolved_parameters;
    assert.ok(resolved.bar_nominal_area > 0);
    if (type === tieType || p === rect) assert.equal(resolved.in_plane_angle, 0);
    if (type === tieType) resolved.end_1.hook_tail_length = 500;
    assert.deepEqual(input, untouched);
  }
});

// Independent closed forms for short tails within the bend crowns in u.
// In v a 135° tip extends L/sqrt(2) beyond its outgoing tangency, with
// a further r/sqrt(2) from the tip rim. Mirror the heights for opposite sides.
function checkTieOutputs(p, D, A) {
  const R = (D + p.longitudinal_bar_nominal_diameter) / 2;
  const reach = ({hook_angle: angle, hook_tail_length: L}) =>
    angle === 90 ? R + L : angle === 180 ? 2 * R + D/2 : R + (R + D/2 + L) / Math.SQRT2;
  const a = reach(p.end_1), b = reach(p.end_2);
  const height = p.end_1.hook_turn === p.end_2.hook_turn ? a + b : Math.max(a, b) + D/2;
  const straight = p.length - 2*R;
  const length = straight + Math.PI * R * (p.end_1.hook_angle + p.end_2.hook_angle)/180
    + p.end_1.hook_tail_length + p.end_2.hook_tail_length;
  const total = length * p.piece_count;
  const expected = {
    hook_radius:R, straight_length:straight, overall_width:p.length+D, overall_height:height,
    overall_thickness:D, developed_piece_length:length, total_developed_length:total,
    set_extent:(p.piece_count-1)*p.piece_spacing+D, reinforcement_nominal_volume:total*A,
    reinforcement_geometric_volume:total*Math.PI*D*D/4,
  };
  const actual = accept(checkSet(p, tieType));
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
  for (const key of Object.keys(expected)) near(actual[key], expected[key]);
}

test("all ten crosstie outputs with a designated section or only an area", () => {
  checkTieOutputs({ ...omit(tie, "bar_nominal_diameter"), bar_designation:"astm_a615_a615m_2016_4" }, 12.7, 129);
  checkTieOutputs({ ...omit(tie, "bar_nominal_diameter"), bar_nominal_area:16*Math.PI }, 8, 16*Math.PI);
});

const returnTie = (angle, left, right, scale = 1) => ({
  ...tie, length:72*scale, bar_nominal_diameter:6*scale, longitudinal_bar_nominal_diameter:12*scale,
  end_1:{ ...tie.end_1, hook_angle:180, hook_tail_length:left*scale },
  end_2:{ ...tie.end_2, hook_angle:angle, hook_tail_length:right*scale },
});

for (const scale of [1, 0.0001]) {
  const tau = Math.max(1e-8, 6e-6 * scale);
  test("flat tip, side, rim and nominal cylinder limits with tolerance " + tau, () => {
    for (const factor of [-1.01, -1, -0.99, 0, 0.99, 1, 1.01]) {
      const gap = factor * tau;
      const offset = gap / scale;
      // The 180° tail starts at (-27,18). The 90° tail starts at (36,9).
      // At r=3, the side is at x=33 and the horizontal rim at y=15.
      const cases = [
        [returnTie(180, 27, 27-offset, scale), "tail_overlap"],
        [returnTie(90, 60-offset, 17, scale), "tail_overlap"],
        [returnTie(90, 100, 6-offset, scale), "tail_overlap"],
        [{ ...returnTie(90, 1, 1, scale), length:30*scale+gap }, "longitudinal_overlap"],
      ];
      for (const [p, code] of cases) {
        const result = checkSet(p, tieType);
        if (factor < -1) reject(result, code);
        else accept(result);
      }
    }
  });
}

test("a return tangent to the opposite bar clears a short tail and can govern width", () => {
  const p = returnTie(90, 100, 2);
  // Rim y=15 just touches the other longitudinal disk at y=9+6.
  // The leftmost crown is x=-39. The rightmost tip is x=-27+100.
  near(accept(checkSet(p, tieType)).overall_width, 112);
  p.end_2.hook_turn = "clockwise";
  near(accept(checkSet(p, tieType)).overall_width, 112);
});

test("strict pitch and positive straight length admit the next representable values", () => {
  function nextUp(x) {
    const value = new Float64Array([x]);
    new BigUint64Array(value.buffer)[0]++;
    return value[0];
  }
  const p = returnTie(180, 10, 10);
  p.end_2.hook_turn = "clockwise";
  reject(checkSet({ ...p, piece_spacing:6 }, tieType), "piece_spacing");
  reject(checkSet({ ...p, length:18 }, tieType), "straight_length");
  const values = accept(checkSet({ ...p, length:nextUp(18), piece_spacing:nextUp(6) }, tieType));
  assert.ok(values.straight_length > 0);
});

test("diagnostics identify extreme inputs and both ends of a collision", () => {
  for (const key of ["end_1", "end_2"]) {
    const p = {...tie, [key]:{...tie[key], hook_tail_length:1e300}};
    const result = checkSet(p, tieType);
    reject(result, "resolution");
    assert.equal(result.errors[0].path, "/" + key + "/hook_tail_length");
    assert.ok(result.errors[0].message.includes(key + ".hook_tail_length"));
  }
  const result = checkSet(returnTie(180, 28, 27), tieType);
  reject(result, "tail_overlap");
  assert.match(result.errors.find(e => e.code === "tail_overlap").message, /end_1.*end_2/);
});

// CIVITA-ADR-EDB-0008: exclusive cross-section input (CS-01) and section resolution (CS-02).
const SECTION_KEYS = ["bar_designation", "bar_nominal_diameter", "bar_nominal_area"];
const designated = "astm_a615_a615m_2016_4";
const tabulated = vocabulary[designated];
// The matrix uses the tabulated values, so redundant inputs agree with the vocabulary.
const sectionValues = {
  bar_designation: designated,
  bar_nominal_diameter: tabulated.bar_nominal_diameter,
  bar_nominal_area: tabulated.bar_nominal_area,
};
const withoutSection = p => Object.fromEntries(Object.entries(p).filter(([key]) => !SECTION_KEYS.includes(key)));
const sectionCases = [
  ["longitudinal_bar_layer", entry, withoutSection(layer)],
  ["stirrup_set closed_rectangular", stirrup, withoutSection(rect)],
  ["stirrup_set open_u", stirrup, { ...withoutSection(u), base_width: 100 }],
  ["crosstie_set", tieType, withoutSection(tie)],
];
const combinations = [0, 1, 2, 3, 4, 5, 6, 7].map(mask => SECTION_KEYS.filter((key, bit) => mask & (1 << bit)));
const sectionOf = keys => Object.fromEntries(keys.map(key => [key, sectionValues[key]]));
const isOneOfFailure = result => result.errors.some(error => error.code === "schema" && /oneOf/.test(error.message));

function deepFreeze(value) {
  if (value && typeof value === "object") Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

for (const [label, type, base] of sectionCases) {
  test(label + " accepts exactly one of the eight section input combinations", () => {
    assert.equal(combinations.length, 8);
    for (const keys of combinations) {
      const result = checkSet({ ...base, ...sectionOf(keys) }, type);
      if (keys.length === 1) {
        accept(result);
      } else {
        assert.equal(result.valid, false, keys.join("+") || "none");
        assert.ok(isOneOfFailure(result), JSON.stringify(result.errors));
      }
    }
  });

  test(label + " enforces the section rule in the validator independently of the catalog constraint", () => {
    const copy = structuredClone(library);
    const definition = Object.values(copy.reinforcements).find(e => e.reinforcement_type_id === type.reinforcement_type_id);
    assert.deepEqual(definition.parameter_constraints.allOf[0],
      { oneOf: SECTION_KEYS.map(key => ({ required: [key] })) });
    definition.parameter_constraints.allOf.splice(0, 1);
    for (const keys of combinations) {
      const result = validateReinforcementInstance(copy, type.reinforcement_type_id, type.version,
        { ...base, ...sectionOf(keys) });
      if (keys.length === 1) accept(result);
      else reject(result, "section_input");
    }
  });

  test(label + " resolves each section source and preserves the submission", () => {
    const sources = [
      ["bar_designation", { bar_designation: designated }, tabulated.bar_nominal_diameter, tabulated.bar_nominal_area],
      ["bar_nominal_diameter", { bar_nominal_diameter: 12.7 }, 12.7, Math.PI / 4 * 12.7 ** 2],
      ["bar_nominal_area", { bar_nominal_area: 129 }, Math.sqrt(4 * 129 / Math.PI), 129],
    ];
    const outputs = {};
    for (const [source, section, D, A] of sources) {
      const input = deepFreeze(structuredClone({ ...base, ...section }));
      const snapshot = structuredClone(input);
      const result = checkSet(input, type);
      const values = accept(result);
      const resolved = result.resolved_parameters;
      // Submitted parameters are unchanged and receive no resolved dimensions.
      assert.deepEqual(input, snapshot);
      assert.deepEqual(Object.keys(input).filter(key => SECTION_KEYS.includes(key)), [source]);
      // Resolved parameters hold the submission, the chosen input and both nominal dimensions.
      assert.equal(resolved[source], section[source]);
      if (source === "bar_designation") {
        assert.equal(resolved.bar_nominal_diameter, tabulated.bar_nominal_diameter);
        assert.equal(resolved.bar_nominal_area, tabulated.bar_nominal_area);
      } else {
        near(resolved.bar_nominal_diameter, D);
        near(resolved.bar_nominal_area, A);
      }
      for (const [key, value] of Object.entries(input)) {
        if (value && typeof value === "object") {
          assert.notEqual(resolved[key], value, key + " is aliased");
          assert.deepEqual(resolved[key], value, key);
        }
      }
      // Volumes use the resolved area and the circular area of the resolved diameter.
      const length = type === entry ? input.bar_count * values.developed_bar_length : values.total_developed_length;
      near(values.reinforcement_nominal_volume, length * resolved.bar_nominal_area);
      near(values.reinforcement_geometric_volume, length * Math.PI / 4 * resolved.bar_nominal_diameter ** 2);
      outputs[source] = values;
    }
    // A designation and an explicit diameter of the same D describe identical geometry.
    const areaDependent = ["total_nominal_area", "reinforcement_nominal_volume"];
    const geometry = values => Object.fromEntries(Object.entries(values).filter(([key]) => !areaDependent.includes(key)));
    assert.deepEqual(geometry(outputs.bar_designation), geometry(outputs.bar_nominal_diameter));
    // The tabulated area of this designation exceeds the circular area of its diameter.
    assert.ok(outputs.bar_designation.reinforcement_nominal_volume > outputs.bar_designation.reinforcement_geometric_volume);
    // An explicit area equal to the circular area of D reproduces every output of the explicit diameter.
    const circular = accept(checkSet({ ...base, bar_nominal_area: Math.PI / 4 * 12.7 ** 2 }, type));
    for (const [key, value] of Object.entries(outputs.bar_nominal_diameter)) near(circular[key], value);
    near(circular.reinforcement_nominal_volume, circular.reinforcement_geometric_volume);
  });
}

test("every authoritative designation resolves to exactly its tabulated diameter and area", () => {
  const single = withoutSection(bar);
  const entries = Object.entries(vocabulary);
  assert.ok(entries.length > 1);
  for (const [key, { bar_nominal_diameter: D, bar_nominal_area: A }] of entries) {
    assert.ok(Number.isFinite(D) && D > 0 && Number.isFinite(A) && A > 0, key);
    const result = validate({ ...single, bar_designation: key });
    accept(result);
    assert.equal(result.resolved_parameters.bar_nominal_diameter, D, key);
    assert.equal(result.resolved_parameters.bar_nominal_area, A, key);
    assert.equal(result.derived_parameters.total_nominal_area, A, key);
    assert.equal(result.derived_parameters.reinforcement_nominal_volume, 100 * A, key);
    assert.equal(result.derived_parameters.reinforcement_geometric_volume, 100 * (Math.PI / 4 * D ** 2), key);
  }
  // Independently tabulated values are not forced onto the circular relationship.
  assert.notEqual(tabulated.bar_nominal_area, Math.PI / 4 * tabulated.bar_nominal_diameter ** 2);
});

test("unknown, display-only and inherited designations are rejected", () => {
  const single = withoutSection(bar);
  for (const designation of ["unknown_bar", "#4", tabulated.designation, "ASTM_A615_A615M_2016_4",
    "__proto__", "constructor", "toString", " " + designated]) {
    reject(validate({ ...single, bar_designation: designation }), "unresolved_designation");
  }
  reject(validate({ ...single, bar_designation: "" }), "schema");
});

test("explicit nominal dimensions with a designation are rejected even when they match", () => {
  for (const [, type, base] of sectionCases) {
    for (const extra of [
      { bar_nominal_diameter: tabulated.bar_nominal_diameter },
      { bar_nominal_area: tabulated.bar_nominal_area },
      { bar_nominal_diameter: tabulated.bar_nominal_diameter, bar_nominal_area: tabulated.bar_nominal_area },
      { bar_nominal_diameter: 12, bar_nominal_area: 129 },
    ]) {
      const result = checkSet({ ...base, bar_designation: designated, ...extra }, type);
      assert.equal(result.valid, false);
      assert.ok(isOneOfFailure(result), JSON.stringify(result.errors));
    }
  }
});

test("non-standardized sections take exactly one positive finite nominal dimension", () => {
  const single = withoutSection(bar);
  const diameterOnly = validate({ ...single, bar_nominal_diameter: 16 });
  accept(diameterOnly);
  assert.equal(diameterOnly.resolved_parameters.bar_nominal_area, Math.PI / 4 * 16 ** 2);
  const areaOnly = validate({ ...single, bar_nominal_area: 201 });
  accept(areaOnly);
  near(areaOnly.resolved_parameters.bar_nominal_diameter, Math.sqrt(4 * 201 / Math.PI));
  // Both dimensions are rejected, including mathematically consistent values.
  for (const area of [Math.PI / 4 * 16 ** 2, 201]) {
    assert.ok(isOneOfFailure(validate({ ...single, bar_nominal_diameter: 16, bar_nominal_area: area })));
  }
  assert.ok(isOneOfFailure(validate(single)));
  for (const key of ["bar_nominal_diameter", "bar_nominal_area"]) {
    for (const value of [0, -0, -1, -Number.MIN_VALUE, NaN, Infinity, -Infinity, "10", null, true, [10], { value: 10 }]) {
      reject(validate({ ...single, [key]: value }), "schema");
    }
  }
  for (const value of [12, null, true, ["#4"], { key: designated }]) {
    reject(validate({ ...single, bar_designation: value }), "schema");
  }
});

test("overflow and underflow of the resolved section are rejected", () => {
  const single = withoutSection(bar);
  // The circular area overflows to Infinity or underflows to zero.
  reject(validate({ ...single, bar_nominal_diameter: 1e200 }), "section_range");
  reject(validate({ ...single, bar_nominal_diameter: 1e-170 }), "section_range");
  // The smallest positive area still yields a positive finite diameter.
  accept(validate({ ...single, bar_nominal_area: Number.MIN_VALUE }));
  // A finite section whose volume overflows fails the derived checks.
  reject(validate({ ...single, bar_nominal_area: Number.MAX_VALUE }), "nonfinite_derived");
  // An explicit undefined property counts as submitted for the exclusive section rule.
  reject(validate({ ...single, bar_nominal_diameter: 10, bar_nominal_area: undefined }), "section_input");
});

test("a malformed designation vocabulary is a dependency error, not a validation result", () => {
  const input = { ...withoutSection(bar), bar_designation: designated };
  assert.throws(() => validate(input, { barDesignations: { [designated]: tabulated } }), TypeError);
  const incomplete = new Map([[designated, omit(tabulated, "bar_nominal_area")]]);
  assert.throws(() => validate(input, { barDesignations: incomplete }), /lacks a finite positive/);
  const nonpositive = new Map([[designated, { ...tabulated, bar_nominal_diameter: 0 }]]);
  assert.throws(() => validate(input, { barDesignations: nonpositive }), /lacks a finite positive/);
});

test("idealization indicators are preserved for designated and area-only sections", () => {
  const mitered = omit({ ...withoutSection(bends), bend_location: "start" }, "bend_radius");
  for (const section of [{ bar_designation: "astm_a615_a615m_2016_3" }, { bar_nominal_area: 71 }, { bar_nominal_diameter: 9.5 }]) {
    const result = validate({ ...mitered, ...section });
    accept(result);
    assert.deepEqual(result.idealized_derived_parameters,
      ["developed_bar_length", "reinforcement_nominal_volume", "reinforcement_geometric_volume"]);
  }
  const rounded = validate({ ...withoutSection(bends), bar_designation: "astm_a615_a615m_2016_3" });
  accept(rounded);
  assert.deepEqual(rounded.idealized_derived_parameters, []);
});
