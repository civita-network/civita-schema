import { transverseGeometry } from "./transverse_reinforcement.mjs";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

export const REPOSITORY_ROOT = fileURLToPath(new URL("../", import.meta.url));
const LIBRARY_DIR = "libraries/reinforcements";
const TYPE_ID_PATTERN = /^GLOB-REINF[0-9]{4}$/;
const BOUND_KEYS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"];

function readJson(root, relativePath) {
  return JSON.parse(readFileSync(path.join(root, relativePath), "utf8"));
}

function makeAjv() {
  const ajv = new Ajv2020({
    allErrors: true,
    ownProperties: true,
    strict: true,
    // Catalog conditions refine types already declared in the main schema.
    strictTypes: false,
    strictRequired: false,
  });
  ajv.addKeyword({ keyword: "metadata", schemaType: "object" });
  return addFormats(ajv);
}

function instanceSchema(definition) {
  const properties = Object.fromEntries(definition.parameters.map(parameter => {
    const { name, required, unit, ...schema } = parameter;
    return [name, schema];
  }));
  return {
    type: "object",
    properties,
    required: definition.parameters.filter(parameter => parameter.required).map(parameter => parameter.name),
    additionalProperties: false,
    ...(definition.parameter_constraints ? { allOf: [definition.parameter_constraints] } : {}),
  };
}

function issue(code, path, message) {
  return { code, path, message };
}

function schemaIssues(errors, at = "") {
  return errors.map(error => issue("schema", at + error.instancePath, error.message));
}

function checkAsset(root, asset, extension, at, errors) {
  const subdirectory = ["svg", "pdf"].includes(extension) ? "generated" : "tikz";
  const expected = new RegExp("^" + LIBRARY_DIR + "/figures/" + subdirectory + "/[a-zA-Z0-9_]+\\." + extension + "$");
  if (typeof asset !== "string" || !expected.test(asset)) {
    errors.push(issue("figure_path", at, "Expected a repository-relative " + extension + " file under figures/" + subdirectory));
    return;
  }
  try {
    const absolute = realpathSync(path.resolve(root, asset));
    const relative = path.relative(realpathSync(root), absolute);
    if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative) ||
        !statSync(absolute).isFile() || !statSync(absolute).size) {
      throw new Error("File must be nonempty and inside the repository");
    }
  } catch {
    errors.push(issue("figure_file", at, "Missing, empty or out-of-repository asset: " + asset));
  }
}

function validBounds(parameter) {
  const { minimum = -Infinity, maximum = Infinity,
    exclusiveMinimum = -Infinity, exclusiveMaximum = Infinity } = parameter;
  if (parameter.type === "integer") {
    return Math.max(Math.ceil(minimum), Math.floor(exclusiveMinimum) + 1) <=
      Math.min(Math.floor(maximum), Math.ceil(exclusiveMaximum) - 1);
  }
  const low = Math.max(minimum, exclusiveMinimum);
  const high = Math.min(maximum, exclusiveMaximum);
  return low < high || (low === high && low > exclusiveMinimum && high < exclusiveMaximum);
}

function validateDefinition(definition, key, errors, root) {
  const at = "/reinforcements/" + key;
  if (definition.name !== key) errors.push(issue("name_mismatch", at, "The entry key must match its name"));
  const names = new Set();
  for (const [index, parameter] of [...definition.parameters, ...(definition.derived_parameters ?? [])].entries()) {
    const inputCount = definition.parameters.length;
    const field = index < inputCount ? "/parameters/" + index : "/derived_parameters/" + (index - inputCount);
    const location = at + field;
    if (names.has(parameter.name)) errors.push(issue("duplicate_parameter", location, "Duplicate parameter: " + parameter.name));
    names.add(parameter.name);
    if (BOUND_KEYS.some(bound => Object.hasOwn(parameter, bound)) && !validBounds(parameter)) {
      errors.push(issue("parameter_bounds", location, "Bounds admit no value of the declared type"));
    }
  }
  try {
    makeAjv().compile(instanceSchema(definition));
  } catch (error) {
    errors.push(issue("instance_schema", at, error.message));
  }
  for (const [name, figure] of Object.entries(definition.reference_system.figures)) {
    const location = at + "/reference_system/figures/" + name;
    checkAsset(root, figure.path, "svg", location + "/path", errors);
    checkAsset(root, figure.pdf_path, "pdf", location + "/pdf_path", errors);
    checkAsset(root, figure.source_path, "tex", location + "/source_path", errors);
    for (const [index, source] of (figure.supporting_sources ?? []).entries()) {
      const extension = path.extname(source).slice(1);
      const field = location + "/supporting_sources/" + index;
      if (extension === "tex" || extension === "py") checkAsset(root, source, extension, field, errors);
      else errors.push(issue("figure_path", field, "Expected a TikZ or Python supporting source"));
    }
  }
}

export function readReinforcementLibrary(root = REPOSITORY_ROOT) {
  return readJson(root, LIBRARY_DIR + "/reinforcement_library.json");
}

export function validateReinforcementLibrary(library, root = REPOSITORY_ROOT) {
  const ajv = makeAjv();
  const metadataSchema = readJson(root, "metadata.schema.json");
  const schema = readJson(root, LIBRARY_DIR + "/reinforcement_library.schema.json");
  const standard = readJson(root, LIBRARY_DIR + "/reinforcement_figure_design_standard.json");
  const metadata = ajv.compile(metadataSchema);
  const validate = ajv.compile(schema);
  const errors = [];
  if (!metadata(schema.metadata)) errors.push(...schemaIssues(metadata.errors, "/library_schema/metadata"));
  if (!metadata(standard.metadata)) errors.push(...schemaIssues(metadata.errors, "/figure_standard/metadata"));
  if (!validate(library)) return { valid: false, errors: [...errors, ...schemaIssues(validate.errors)] };

  if (library.version !== library.metadata.version) {
    errors.push(issue("version_mismatch", "/version", "Library version must match metadata.version"));
  }
  const ids = new Set();
  const pattern = library.global_conventions.reinforcement_type_identifier_pattern;
  if (pattern !== TYPE_ID_PATTERN.source) {
    errors.push(issue("identifier_pattern", "/global_conventions", "Expected the declared reinforcement identifier pattern"));
  }
  for (const [key, definition] of Object.entries(library.reinforcements)) {
    if (ids.has(definition.reinforcement_type_id)) {
      errors.push(issue("duplicate_identifier", "/reinforcements/" + key, "Duplicate reinforcement type identifier"));
    }
    ids.add(definition.reinforcement_type_id);
    validateDefinition(definition, key, errors, root);
  }
  checkAsset(root, standard.tikz_implementation?.shared_style_path, "tex", "/figure_standard/shared_style_path", errors);
  return { valid: errors.length === 0, errors };
}

// Compare decimal sums without rounding a touching interval into an overlap.
// Inputs are the decimal representations of finite JSON numbers.
function compareSums(left, right) {
  const terms = [...left, ...right].map(value => {
    const [digits, exponent = "0"] = value.toString().split("e");
    const [whole, fraction = ""] = digits.split(".");
    return { coefficient: BigInt(whole + fraction), power: Number(exponent) - fraction.length };
  });
  const power = Math.min(...terms.map(term => term.power));
  const balance = terms.reduce((sum, term, index) => {
    const scaled = term.coefficient * 10n ** BigInt(term.power - power);
    return index < left.length ? sum + scaled : sum - scaled;
  }, 0n);
  return balance < 0n ? -1 : balance > 0n ? 1 : 0;
}

function checkUnbondedSegments(segments, length, startRadius, endRadius, errors) {
  const intervals = segments.map((segment, index) => ({ ...segment, index }));
  intervals.sort((a, b) => a.start_distance - b.start_distance);
  for (const [position, interval] of intervals.entries()) {
    const at = "/unbonded_segments/" + interval.index;
    const { start_distance: start, unbonded_length: extent } = interval;
    if (start < startRadius || compareSums([start, extent, endRadius], [length]) > 0) {
      errors.push(issue("unbonded_bounds", at, "Interval must lie within the straight longitudinal portion"));
    }
    const previous = intervals[position - 1];
    if (previous && compareSums([previous.start_distance, previous.unbonded_length], [start]) > 0) {
      errors.push(issue("unbonded_overlap", at, "Unbonded intervals must have disjoint interiors"));
    }
  }
}

const standardBars = new Map(Object.entries(
  readJson(REPOSITORY_ROOT, LIBRARY_DIR + "/bar_designations.json").entries
));

const SECTION_INPUTS = ["bar_designation", "bar_nominal_diameter", "bar_nominal_area"];
const positiveFinite = value => typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * The single nominal section resolver shared by every reinforcement type (CIVITA-ADR-EDB-0008).
 * Exactly one of bar_designation, bar_nominal_diameter and bar_nominal_area is submitted.
 * A designation supplies both tabulated dimensions independently; an explicit dimension
 * determines the other through the circular section. Returns { diameter, area, source }, or
 * undefined after recording validation errors. A malformed designation vocabulary is a
 * dependency error and throws instead of failing the submitted parameters.
 */
function resolveBarSection(parameters, barDesignations, errors) {
  const supplied = SECTION_INPUTS.filter(key => Object.hasOwn(parameters, key));
  if (supplied.length !== 1) {
    errors.push(issue("section_input", supplied.length ? "/" + supplied[1] : "",
      "Submit exactly one of " + SECTION_INPUTS.join(", ") +
      (supplied.length ? "; received " + supplied.join(", ") : "; received none")));
    return undefined;
  }
  const [source] = supplied;
  if (source === "bar_designation") {
    const vocabulary = barDesignations ?? standardBars;
    if (typeof vocabulary?.get !== "function") {
      throw new TypeError("options.barDesignations must be a Map keyed by designation");
    }
    const designation = parameters.bar_designation;
    const entry = vocabulary.get(designation);
    if (entry === undefined) {
      errors.push(issue("unresolved_designation", "/bar_designation", "No authoritative entry for " + designation));
      return undefined;
    }
    const { bar_nominal_diameter: diameter, bar_nominal_area: area } = entry ?? {};
    if (!positiveFinite(diameter) || !positiveFinite(area)) {
      throw new TypeError("Bar designation entry " + JSON.stringify(designation) +
        " lacks a finite positive bar_nominal_diameter and bar_nominal_area");
    }
    return { diameter, area, source };
  }
  const value = parameters[source];
  const diameter = source === "bar_nominal_diameter" ? value : Math.sqrt(value) * (2 / Math.sqrt(Math.PI));
  const area = source === "bar_nominal_area" ? value : Math.PI / 4 * value ** 2;
  if (!positiveFinite(diameter) || !positiveFinite(area)) {
    errors.push(issue("section_range", "/" + source, "Resolved nominal dimensions must be finite and positive"));
    return undefined;
  }
  return { diameter, area, source };
}

function longitudinalGeometry(parameters, diameter, area, errors) {
  const { bar_count: count, bar_spacing: spacing, bar_length: length, rebar_bent: bent,
    bend_location: location, bend_radius: radius, bend_length: leg, unbonded_segments: segments = [] } = parameters;
  const startBend = bent && (location === "start" || location === "both");
  const endBend = bent && (location === "end" || location === "both");
  const ends = Number(startBend) + Number(endBend);
  const mitered = bent && radius === undefined;

  if (count > 1 && spacing <= diameter) {
    errors.push(issue("bar_spacing", "/bar_spacing", "Bar spacing must exceed the nominal diameter"));
  }
  if (radius !== undefined) {
    if (radius <= diameter / 2 || radius > leg || ends * radius > length) {
      errors.push(issue("bend_radius", "/bend_radius", "Radius must exceed half the diameter, fit the leg and fit both longitudinal reference ends"));
    }
  }
  if (mitered && leg < diameter / 2) {
    errors.push(issue("miter_leg", "/bend_length", "Mitered leg length must be at least half the diameter"));
  }
  if ((mitered && ends === 2 && length < diameter - Math.max(1e-8, 1e-6 * diameter)) || (mitered && ends === 1 && length < diameter / 2)) {
    errors.push(issue("bar_length", "/bar_length", "Longitudinal length does not satisfy the applicable bend limit"));
  }
  checkUnbondedSegments(segments, length, startBend ? radius ?? 0 : 0, endBend ? radius ?? 0 : 0, errors);

  const developed = bent ? length + ends * (leg - (2 - Math.PI / 2) * (radius ?? 0)) : length;
  const derived = {
    number_of_bent_ends: ends,
    total_nominal_area: count * area,
    layer_width: count > 1 ? diameter + (count - 1) * spacing : diameter,
    ...(count > 1 ? { clear_spacing: spacing - diameter } : {}),
    developed_bar_length: developed,
  };
  return derived;
}

function validateComponent(name, parameters, { barDesignations } = {}) {
  const errors = [];
  const section = resolveBarSection(parameters, barDesignations, errors);
  if (!section) return { valid: false, errors };
  const { diameter, area, source } = section;
  const layer = name === "longitudinal_bar_layer";
  const derived = layer ? longitudinalGeometry(parameters, diameter, area, errors)
    : transverseGeometry(parameters, diameter, errors, source);
  if (!derived || errors.length) return { valid: false, errors };
  const total = layer ? parameters.bar_count * derived.developed_bar_length : derived.total_developed_length;
  derived.reinforcement_nominal_volume = total * area;
  derived.reinforcement_geometric_volume = total * (Math.PI / 4 * diameter ** 2);
  for (const [key, value] of Object.entries(derived)) {
    if (!Number.isFinite(value)) errors.push(issue("nonfinite_derived", "/" + key, "Derived value is not finite"));
  }
  if (errors.length) return { valid: false, errors };
  // Isolate computational defaults, the resolved section and nested end/interval data from the submitted record.
  const resolved = { ...structuredClone(parameters), bar_nominal_diameter: diameter, bar_nominal_area: area };
  if (layer) resolved.unbonded_segments ??= [];
  else if (parameters.profile !== "open_u") resolved.in_plane_angle ??= 0;
  const idealized = layer && parameters.rebar_bent && parameters.bend_radius === undefined;
  return {
    valid: true, errors, resolved_parameters: resolved, derived_parameters: derived,
    idealized_derived_parameters: idealized
      ? ["developed_bar_length", "reinforcement_nominal_volume", "reinforcement_geometric_volume"] : [],
  };
}

/** Resolve one exact type/version. Inputs are never modified. */
export function validateReinforcementInstance(library, typeId, version, parameters, options) {
  const definition = Object.values(library.reinforcements).find(
    entry => entry.reinforcement_type_id === typeId && entry.version === version);
  if (!definition) {
    return { valid: false, errors: [issue("unresolved_type", "/reinforcement_type_id", "Unknown reinforcement type/version")] };
  }
  const validate = makeAjv().compile(instanceSchema(definition));
  if (!validate(parameters)) return { valid: false, errors: schemaIssues(validate.errors) };
  if (["longitudinal_bar_layer", "stirrup_set", "crosstie_set"].includes(definition.name)) {
    return validateComponent(definition.name, parameters, options);
  }
  return { valid: false, errors: [issue("unsupported_type", "/reinforcement_type_id", "No semantic validator for the resolved type")] };
}
