// Validation module for the CIVITA Geometry Standards vocabulary
// (libraries/geometry/geometry_standards.json) and for geometry records that
// use the Geometry Library with an optional standard_geometry term.
//
// This is the single authoritative implementation of these rules (CIVITA-ADR-EDB-0013).
// Downstream tools, such as the Experimental Database record validator,
// import it and duplicate none of its rules.
//
//   validateGeometryStandardsStructure  JSON Schema (Draft 2020-12) validation
//                                       against geometry_standards.schema.json
//   validateGeometryStandardsSemantics  resolution of sources and generic
//                                       geometries, parameter coverage, exact
//                                       evaluation of the mapping expressions,
//                                       unit conversion, rounding, source
//                                       conditions, bounds, and constraints
//   validateGeometryResources           both of the above, after the Geometry
//                                       Library itself has been validated
//   composeStandardGeometryParameters   standard acquisition mode: the complete
//                                       parameters object from a term and the
//                                       contributor-supplied values, validated
//                                       like a stored record
//   validateGeometryRecordSemantics     one geometry record, generic or
//                                       standard
//
// Expressions use the CIVITA expression grammar of geometry_library_validation.mjs
// (decimal numbers, identifiers, + - * /, parentheses). They are evaluated here
// in exact rational arithmetic; nothing is evaluated with eval() or Function().

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  REPOSITORY_ROOT,
  ExpressionError,
  parseExpression,
  expressionIdentifiers,
  evaluateExpression,
  compare,
  loadAjv,
  compileLibrarySchema,
  validateLibraryStructure,
  validateLibrarySemantics,
  resolveGeometryDefinition,
  validateGeometryInstance,
  checkParameterValue,
} from "./geometry_library_validation.mjs";

export const GEOMETRY_STANDARDS_PATH = "libraries/geometry/geometry_standards.json";
export const GEOMETRY_STANDARDS_SCHEMA_PATH = "libraries/geometry/geometry_standards.schema.json";

const TERM_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const DECIMAL_PATTERN = /^[0-9]+(\.[0-9]+)?$/;
const RETIRED_IDENTIFIER_PATTERN = /^GLOB-SGEO[0-9]{4}$/;
const MAPPINGS = new Set(["direct", "area_preserving_equivalent"]);

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNumericalType = (type) => type === "number" || type === "integer";

/**
 * Units in which original dimensions may be published, each with the
 * canonical unit of the Geometry Library to which it converts and the exact
 * conversion factor as a decimal string. The inch (25.4 mm) and the foot
 * (304.8 mm) are exact by the 1959 international yard and pound agreement
 * (NIST Special Publication 811, Appendix B); the SI prefixes are exact by
 * definition. Supporting another unit or quantity adds an entry here; the
 * vocabulary conventions do not change.
 */
export const ORIGINAL_UNIT_CONVERSIONS = Object.freeze({
  mm: Object.freeze({ canonical_unit: "mm", factor: "1" }),
  cm: Object.freeze({ canonical_unit: "mm", factor: "10" }),
  m: Object.freeze({ canonical_unit: "mm", factor: "1000" }),
  in: Object.freeze({ canonical_unit: "mm", factor: "25.4" }),
  ft: Object.freeze({ canonical_unit: "mm", factor: "304.8" }),
});

// --- Exact rational arithmetic -------------------------------------------------

const absBig = (x) => (x < 0n ? -x : x);
function gcd(a, b) {
  a = absBig(a); b = absBig(b);
  while (b) [a, b] = [b, a % b];
  return a;
}
function rational(n, d = 1n) {
  if (d === 0n) throw new ExpressionError("division by zero");
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
const add = (a, b) => rational(a.n * b.d + b.n * a.d, a.d * b.d);
const subtract = (a, b) => rational(a.n * b.d - b.n * a.d, a.d * b.d);
const multiply = (a, b) => rational(a.n * b.n, a.d * b.d);
const divide = (a, b) => rational(a.n * b.d, a.d * b.n);
const compareRational = (a, b) => {
  const difference = a.n * b.d - b.n * a.d;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
};

/** Exact rational value of a decimal string, or null. */
export function decimalToRational(text) {
  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(String(text));
  if (!match) return null;
  const fraction = match[3] ?? "";
  return rational(BigInt(`${match[1]}${match[2]}${fraction}`), 10n ** BigInt(fraction.length));
}

/** Exact rational value of a finite JavaScript number, taken from its shortest round-trip decimal form. */
export function numberToRational(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-]?[0-9]+))?$/.exec(String(value));
  if (!match) return null;
  const fraction = match[3] ?? "";
  const exponent = Number(match[4] ?? 0) - fraction.length;
  const digits = BigInt(`${match[1]}${match[2]}${fraction}`);
  return exponent >= 0 ? rational(digits * 10n ** BigInt(exponent)) : rational(digits, 10n ** BigInt(-exponent));
}

/** Decimal string of a rational with a terminating expansion, or null. */
export function rationalToDecimal({ n, d }) {
  let rest = d;
  let twos = 0;
  let fives = 0;
  while (rest % 2n === 0n) { rest /= 2n; twos += 1; }
  while (rest % 5n === 0n) { rest /= 5n; fives += 1; }
  if (rest !== 1n) return null;
  const places = Math.max(twos, fives);
  return roundRational({ n, d }, places);
}

/** Decimal string of a rational rounded half away from zero to the given places. */
export function roundRational({ n, d }, places) {
  const scale = 10n ** BigInt(places);
  const magnitude = (2n * absBig(n) * scale + d) / (2n * d);
  let digits = magnitude.toString().padStart(places + 1, "0");
  let text = places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits;
  if (places) text = text.replace(/0+$/u, "").replace(/\.$/u, "");
  return `${n < 0n && magnitude !== 0n ? "-" : ""}${text}`;
}

/** Evaluate a parsed expression exactly. values maps identifiers to rationals. Throws ExpressionError. */
export function evaluateExpressionExact(tree, values, source = "") {
  return (function evaluate(node) {
    if (node.type === "number") {
      const value = decimalToRational(node.text ?? String(node.value));
      if (!value) throw new ExpressionError(`literal ${node.text ?? node.value} is not a decimal number`, source);
      return value;
    }
    if (node.type === "identifier") {
      if (!Object.hasOwn(values, node.name)) throw new ExpressionError(`undefined variable "${node.name}"`, source);
      return values[node.name];
    }
    const left = evaluate(node.left);
    const right = evaluate(node.right);
    switch (node.operator) {
      case "+": return add(left, right);
      case "-": return subtract(left, right);
      case "*": return multiply(left, right);
      case "/":
        if (right.n === 0n) throw new ExpressionError("division by zero", source);
        return divide(left, right);
      default: throw new ExpressionError(`unsupported operator "${node.operator}"`, source);
    }
  })(tree);
}

function compareExact(left, operator, right) {
  const order = compareRational(left, right);
  switch (operator) {
    case "=": return order === 0;
    case ">": return order > 0;
    case ">=": return order >= 0;
    case "<": return order < 0;
    case "<=": return order <= 0;
    default: throw new Error(`unsupported operator "${operator}"`);
  }
}

// --- Duplicate keys --------------------------------------------------------------

/**
 * Report object keys that occur more than once in the same object of a JSON
 * text. JSON.parse keeps only the last of duplicate keys, so duplicate terms
 * must be detected in the text. Returns [{ path, key }].
 */
export function findDuplicateKeys(text) {
  const duplicates = [];
  let i = 0;
  const skipSpace = () => { while (i < text.length && /\s/u.test(text[i])) i += 1; };
  const readString = () => {
    const start = i;
    i += 1;
    while (i < text.length && text[i] !== "\"") i += text[i] === "\\" ? 2 : 1;
    i += 1;
    return JSON.parse(text.slice(start, i));
  };
  function value(where) {
    skipSpace();
    const ch = text[i];
    if (ch === "{") {
      i += 1;
      const seen = new Set();
      skipSpace();
      if (text[i] === "}") { i += 1; return; }
      for (;;) {
        skipSpace();
        const key = readString();
        if (seen.has(key)) duplicates.push({ path: where || "/", key });
        seen.add(key);
        skipSpace();
        i += 1; // colon
        value(`${where}/${key}`);
        skipSpace();
        if (text[i++] === "}") return;
      }
    }
    if (ch === "[") {
      i += 1;
      skipSpace();
      if (text[i] === "]") { i += 1; return; }
      for (let index = 0; ; index += 1) {
        value(`${where}/${index}`);
        skipSpace();
        if (text[i++] === "]") return;
      }
    }
    if (ch === "\"") { readString(); return; }
    while (i < text.length && !/[\s,\]}]/u.test(text[i])) i += 1;
  }
  value("");
  return duplicates;
}

// --- Structure ---------------------------------------------------------------------

/** Compile geometry_standards.schema.json with Ajv (Draft 2020-12). */
export function compileGeometryStandardsSchema(ajvBundle, root = REPOSITORY_ROOT) {
  const { Ajv2020, addFormats } = ajvBundle;
  if (typeof addFormats !== "function") throw new Error("ajv-formats is required for structural validation");
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "metadata", schemaType: "object" });
  ajv.addSchema(JSON.parse(readFileSync(path.join(root, "metadata.schema.json"), "utf8")));
  const schema = JSON.parse(readFileSync(path.join(root, GEOMETRY_STANDARDS_SCHEMA_PATH), "utf8"));
  return { validate: ajv.compile(schema), formatsValidated: true };
}

/** Structural validation of the parsed vocabulary with a compiled schema. Returns { valid, errors }. */
export function validateGeometryStandardsStructure(compiled, standards) {
  return validateLibraryStructure(compiled, standards);
}

// --- Semantics ---------------------------------------------------------------------

/** Find the entry of a term, or null. */
export function resolveGeometryStandard(standards, term) {
  if (typeof term !== "string" || !isPlainObject(standards?.entries) || !Object.hasOwn(standards.entries, term)) return null;
  return standards.entries[term];
}

/**
 * Evaluate the standard parameters of one entry exactly.
 * Returns { values: { name: { exact, expected, value } }, errors }, where
 * expected is the decimal string the stored value must equal.
 */
function evaluateStandardParameters(entry, definition, where, report) {
  // Original values, their units, and their exact values in canonical units.
  const original = {};
  const units = {};
  const canonical = {};
  const canonicalUnits = {};
  for (const [symbol, dimension] of Object.entries(entry.original_dimensions ?? {})) {
    const at = `${where}/original_dimensions/${symbol}`;
    const value = isPlainObject(dimension) && DECIMAL_PATTERN.test(dimension.value ?? "") ? decimalToRational(dimension.value) : null;
    if (!value) { report("invalid_original_dimension", at, "value must be a nonnegative decimal string"); continue; }
    original[symbol] = value;
    units[symbol] = dimension.unit;
    const conversion = Object.hasOwn(ORIGINAL_UNIT_CONVERSIONS, dimension.unit) ? ORIGINAL_UNIT_CONVERSIONS[dimension.unit] : null;
    if (!conversion) {
      report("unsupported_original_unit", `${at}/unit`, `unit ${JSON.stringify(dimension.unit)} has no documented exact conversion (supported: ${Object.keys(ORIGINAL_UNIT_CONVERSIONS).join(", ")})`);
      continue;
    }
    canonical[symbol] = multiply(value, decimalToRational(conversion.factor));
    canonicalUnits[symbol] = conversion.canonical_unit;
  }

  // Source conditions compare published values, so their dimensions share one unit.
  for (const [index, condition] of (entry.source_conditions ?? []).entries()) {
    const at = `${where}/source_conditions/${index}`;
    try {
      const leftTree = parseExpression(condition.left);
      const rightTree = parseExpression(condition.right);
      const used = [...new Set([...expressionIdentifiers(leftTree), ...expressionIdentifiers(rightTree)])].filter((n) => Object.hasOwn(units, n));
      const conditionUnits = [...new Set(used.map((n) => units[n]))];
      if (conditionUnits.length > 1) {
        report("mixed_condition_units", at, `${condition.left} ${condition.operator} ${condition.right} combines dimensions in ${conditionUnits.join(" and ")}; a source condition compares published values in one unit`);
        continue;
      }
      const left = evaluateExpressionExact(leftTree, original, condition.left);
      const right = evaluateExpressionExact(rightTree, original, condition.right);
      if (!compareExact(left, condition.operator, right)) {
        report("source_condition_violation", at, `${condition.left} ${condition.operator} ${condition.right} does not hold for the original dimensions`);
      }
    } catch (error) {
      report(error.message.startsWith("undefined variable") ? "undefined_variable" : "invalid_expression", at, error.message);
    }
  }

  const parameters = new Map((definition?.parameters ?? []).map((p) => [p.name, p]));
  const derived = new Set((definition?.derived_parameters ?? []).map((p) => p.name));
  const values = {};
  for (const [name, mapping] of Object.entries(entry.standard_parameters ?? {})) {
    const at = `${where}/standard_parameters/${name}`;
    if (!isPlainObject(mapping)) continue;
    const parameter = parameters.get(name);
    if (definition && !parameter) {
      report(derived.has(name) ? "derived_parameter_mapped" : "unknown_parameter", at, derived.has(name)
        ? `"${name}" is a derived parameter of ${definition.name} and cannot be standard-defined`
        : `"${name}" is not a parameter of ${definition.name} (${definition.geometry_type_id} ${definition.version})`);
      continue;
    }
    if (parameter && !isNumericalType(parameter.type)) {
      report("unsupported_parameter_type", at, `"${name}" is a ${parameter.type} parameter; only numerical parameters can be mapped from dimensions`);
      continue;
    }
    if (!MAPPINGS.has(mapping.mapping)) continue; // structural
    let tree;
    try {
      tree = parseExpression(mapping.expression);
    } catch (error) {
      report("invalid_expression", at, `expression ${JSON.stringify(mapping.expression)}: ${error.message}`);
      continue;
    }
    const undefinedNames = expressionIdentifiers(tree).filter((symbol) => !Object.hasOwn(entry.original_dimensions ?? {}, symbol));
    if (undefinedNames.length) {
      report("undefined_variable", at, `expression ${JSON.stringify(mapping.expression)} uses undefined original dimension${undefinedNames.length > 1 ? "s" : ""} ${undefinedNames.join(", ")}`);
      continue;
    }
    if (mapping.mapping === "direct") {
      if (tree.type !== "identifier") report("invalid_direct_mapping", at, "a direct mapping must name exactly one original dimension");
      if (mapping.canonical_rounding !== undefined) report("invalid_direct_mapping", at, "a direct mapping is converted exactly and admits no canonical_rounding");
    }
    const symbols = expressionIdentifiers(tree);
    if (!symbols.every((symbol) => Object.hasOwn(canonical, symbol))) continue; // reported above
    const mismatched = parameter ? symbols.filter((symbol) => canonicalUnits[symbol] !== parameter.unit) : [];
    if (mismatched.length) {
      report("unit_mismatch", at, `"${name}" uses ${JSON.stringify(parameter.unit)}, but ${mismatched.map((symbol) => `${symbol} (${units[symbol]}) converts to ${canonicalUnits[symbol]}`).join(", ")}`);
      continue;
    }
    const canonicalUnit = parameter?.unit ?? canonicalUnits[symbols[0]];
    let exact;
    try {
      exact = evaluateExpressionExact(tree, canonical, mapping.expression);
    } catch (error) {
      report("expression_evaluation", at, error.message);
      continue;
    }
    const places = mapping.canonical_rounding?.decimal_places;
    let expected;
    if (places === undefined) {
      expected = rationalToDecimal(exact);
      if (expected === null) {
        report("inexact_conversion", at, `the exact value of ${mapping.expression} in ${canonicalUnit} has no terminating decimal expansion; document canonical_rounding`);
        continue;
      }
    } else {
      expected = roundRational(exact, places);
      if (rationalToDecimal(exact) === expected) report("rounding_not_applied", at, `the exact value ${expected} needs no canonical_rounding`);
    }
    const stored = numberToRational(mapping.value);
    if (!stored || compareRational(stored, decimalToRational(expected)) !== 0) {
      report("value_mismatch", at, `value ${JSON.stringify(mapping.value)} differs from ${mapping.expression} = ${expected} ${canonicalUnit}${places === undefined ? " (exact conversion)" : ` (rounded half away from zero to ${places} decimal places)`}`);
      continue;
    }
    values[name] = { exact, expected, value: mapping.value };
  }
  return values;
}

/**
 * Check the internal consistency of the vocabulary against the Geometry
 * Library. Does not require the JSON Schema to have passed; malformed parts
 * are reported and skipped. Returns { valid, errors: [{ code, path, message }] }.
 */
export function validateGeometryStandardsSemantics(standards, library) {
  const errors = [];
  const report = (code, where, message) => errors.push({ code, path: where, message: `${where}: ${message}` });
  if (!isPlainObject(standards?.entries)) {
    report("entries_missing", "/entries", "the vocabulary has no entries object");
    return { valid: false, errors };
  }
  const sources = isPlainObject(standards.sources) ? standards.sources : {};
  const usedSources = new Set();

  for (const [term, entry] of Object.entries(standards.entries)) {
    const where = `/entries/${term}`;
    if (!TERM_PATTERN.test(term)) report("invalid_term", where, "terms are lowercase words joined by single underscores");
    if (RETIRED_IDENTIFIER_PATTERN.test(term) || /^glob_/u.test(term)) report("invalid_term", where, "terms must not be numeric identifiers");
    if (!isPlainObject(entry)) { report("entry_type", where, "must be an object"); continue; }

    if (!Object.hasOwn(sources, entry.source_id)) report("unresolved_source", `${where}/source_id`, `source ${JSON.stringify(entry.source_id)} is not defined in sources`);
    else usedSources.add(entry.source_id);

    const definition = resolveGeometryDefinition(library, entry.geometry_type_id, entry.geometry_type_version);
    if (!definition) {
      report("unresolved_geometry_type", `${where}/geometry_type_id`, `no generic geometry ${entry.geometry_type_id} version ${entry.geometry_type_version} in the Geometry Library`);
    }

    const values = evaluateStandardParameters(entry, definition, where, report);
    const standardNames = Object.keys(entry.standard_parameters ?? {});
    const mappings = Object.values(entry.standard_parameters ?? {}).filter(isPlainObject);

    if (entry.representation === "exact" && mappings.some((m) => m.mapping !== "direct")) {
      report("representation_mismatch", `${where}/representation`, "an exact entry maps every standard parameter directly");
    }
    if (entry.representation === "approximate") {
      if (!mappings.some((m) => m.mapping !== "direct")) report("representation_mismatch", `${where}/representation`, "an approximate entry has at least one equivalent mapping; otherwise classify it as exact");
      if (!Array.isArray(entry.limitations) || entry.limitations.length === 0) report("limitations_missing", `${where}/limitations`, "an approximate entry states its limitations");
    }

    if (!definition) continue;
    const label = `${term} (${definition.name} ${definition.geometry_type_id} ${definition.version})`;
    const parameters = new Map(definition.parameters.map((p) => [p.name, p]));
    const contributors = Array.isArray(entry.contributor_parameters) ? entry.contributor_parameters : [];
    for (const name of contributors) {
      if (!parameters.has(name)) report("unknown_parameter", `${where}/contributor_parameters`, `"${name}" is not an independent parameter of ${definition.name}`);
      if (standardNames.includes(name)) report("overlapping_parameter", `${where}/contributor_parameters`, `"${name}" is both standard-defined and contributor-supplied`);
    }
    for (const parameter of definition.parameters) {
      if (parameter.required && !standardNames.includes(parameter.name) && !contributors.includes(parameter.name)) {
        report("unresolvable_parameter", `${where}/standard_parameters`, `required parameter "${parameter.name}" is neither standard-defined nor contributor-supplied`);
      }
    }

    // Bounds of each standard value, then every constraint and derived parameter
    // that depends on standard-defined parameters only.
    const numerical = {};
    for (const [name, { value }] of Object.entries(values)) {
      if (checkParameterValue(parameters.get(name), value, label, (code, message) => report(code, `${where}/standard_parameters/${name}`, message))) numerical[name] = value;
    }
    const complete = (text) => expressionIdentifiers(parseExpression(text)).every((n) => Object.hasOwn(numerical, n));
    for (const constraint of definition.geometric_constraints ?? []) {
      const text = `${constraint.left} ${constraint.operator} ${constraint.right}`;
      if (!complete(constraint.left) || !complete(constraint.right)) continue;
      const left = evaluateExpression(parseExpression(constraint.left), numerical, constraint.left);
      const right = evaluateExpression(parseExpression(constraint.right), numerical, constraint.right);
      if (!compare(left, constraint.operator, right)) report("constraint_violation", `${where}/standard_parameters`, `geometric constraint ${text} is violated (${left} ${constraint.operator} ${right} is false)`);
    }
    for (const parameter of definition.derived_parameters ?? []) {
      if (!complete(parameter.expression)) continue;
      const value = evaluateExpression(parseExpression(parameter.expression), numerical, parameter.expression);
      checkParameterValue({ ...parameter, type: "number" }, value, label, (code, message) => report(`derived_${code}`, `${where}/standard_parameters`, `derived ${message}`));
    }
  }
  for (const id of Object.keys(sources)) {
    if (!usedSources.has(id)) report("unused_source", `/sources/${id}`, "no entry references this source");
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Validate the Geometry Library and the Geometry Standards vocabulary
 * structurally and semantically. Throws if Ajv is unavailable.
 * Returns { valid, errors, library: {...}, standards: {...} }.
 */
export async function validateGeometryResources(library, standards, { root = REPOSITORY_ROOT, standardsText } = {}) {
  const ajv = await loadAjv();
  if (ajv.unavailable) throw new Error(ajv.unavailable);
  const libraryStructure = validateLibraryStructure(compileLibrarySchema(ajv, root), library);
  const librarySemantics = validateLibrarySemantics(library);
  const standardsStructure = validateGeometryStandardsStructure(compileGeometryStandardsSchema(ajv, root), standards);
  const standardsSemantics = validateGeometryStandardsSemantics(standards, library);
  const duplicates = standardsText === undefined ? [] : findDuplicateKeys(standardsText).map(({ path: where, key }) => ({
    code: "duplicate_key", path: where, message: `${where}: duplicate key ${JSON.stringify(key)}`,
  }));
  const errors = [
    ...libraryStructure.errors, ...librarySemantics.errors,
    ...standardsStructure.errors, ...duplicates, ...standardsSemantics.errors,
  ];
  return {
    valid: errors.length === 0,
    errors,
    library: { structure: libraryStructure, semantics: librarySemantics },
    standards: { structure: standardsStructure, semantics: standardsSemantics, duplicates },
  };
}

// --- Acquisition and records ---------------------------------------------------------

/**
 * Standard acquisition mode. Combine the standard-defined parameters of a term
 * with the contributor-supplied values into the complete parameters object of
 * a canonical geometry record, ordered as in the generic definition.
 *
 * The contributor values are first checked against the term: each contributor
 * parameter must be supplied, and nothing else may be supplied, in particular
 * no standard-defined parameter. The composed fields are then validated with
 * validateGeometryRecordSemantics, the same check applied to a stored record,
 * which applies the generic definition: required parameters, types, finite
 * values, bounds, and geometric constraints, including constraints that couple
 * contributor-supplied and standard-defined parameters. valid is true only if
 * the composed record would pass that check.
 *
 * Returns { valid, errors, record_fields: { standard_geometry, geometry_type_id,
 * geometry_type_version, parameters }, derived_parameters }. record_fields is
 * absent only when the term or its generic geometry cannot be resolved.
 */
export function composeStandardGeometryParameters(standards, library, term, contributorValues = {}) {
  const errors = [];
  const fail = (code, message, extra = {}) => errors.push({ code, message, ...extra });
  const entry = resolveGeometryStandard(standards, term);
  if (!entry) {
    fail("unknown_geometry_standard", `${JSON.stringify(term)} is not a term of the Geometry Standards vocabulary`);
    return { valid: false, errors };
  }
  const definition = resolveGeometryDefinition(library, entry.geometry_type_id, entry.geometry_type_version);
  if (!definition) {
    fail("unresolved_geometry_type", `${term} references ${entry.geometry_type_id} ${entry.geometry_type_version}, which is not in the Geometry Library`);
    return { valid: false, errors };
  }
  if (contributorValues !== undefined && contributorValues !== null && !isPlainObject(contributorValues)) {
    fail("invalid_contributor_values", `contributor values must be an object of parameter values, not ${Array.isArray(contributorValues) ? "an array" : typeof contributorValues}`);
    contributorValues = {};
  }
  const contributors = entry.contributor_parameters ?? [];
  for (const name of Object.keys(contributorValues ?? {})) {
    if (Object.hasOwn(entry.standard_parameters, name)) fail("standard_parameter_override", `${term} defines "${name}"; it cannot be supplied by the contributor`, { parameter: name });
    else if (!contributors.includes(name)) fail("unexpected_parameter", `"${name}" is not a contributor parameter of ${term} (expected: ${contributors.join(", ")})`, { parameter: name });
  }
  for (const name of contributors) {
    if (!Object.hasOwn(contributorValues ?? {}, name)) fail("missing_contributor_parameter", `${term} requires the contributor parameter "${name}"`, { parameter: name });
  }
  const parameters = {};
  for (const { name } of definition.parameters) {
    if (Object.hasOwn(entry.standard_parameters, name)) parameters[name] = entry.standard_parameters[name].value;
    else if (contributors.includes(name) && Object.hasOwn(contributorValues ?? {}, name)) parameters[name] = contributorValues[name];
  }
  const recordFields = { standard_geometry: term, geometry_type_id: entry.geometry_type_id, geometry_type_version: entry.geometry_type_version, parameters };
  // Missing contributor parameters are reported above; do not report them twice.
  const reported = new Set(errors.map((error) => error.parameter).filter(Boolean));
  const record = validateGeometryRecordSemantics(library, standards, recordFields);
  errors.push(...record.errors.filter((error) => !(error.code === "missing_required_parameter" && reported.has(error.parameter))));
  return {
    valid: errors.length === 0,
    errors,
    record_fields: recordFields,
    derived_parameters: record.derived_parameters,
  };
}

/**
 * Validate the semantics of one geometry record (geometries.schema.json).
 * Without standard_geometry the record is a generic geometry and its complete
 * parameters object is validated against the generic definition. With
 * standard_geometry the term must belong to the vocabulary, the record must
 * reference the same generic geometry and version, and parameters must
 * contain exactly the standard-defined values together with the contributor
 * parameters of the term and nothing else; the complete object is then
 * validated against the generic definition. No value is modified.
 * Assumes both resources have passed validateGeometryResources.
 * Returns { valid, errors, warnings, resolved_parameters, derived_parameters,
 *           geometry_standard_entry, standard_defined_parameters, contributor_parameters }.
 */
export function validateGeometryRecordSemantics(library, standards, record) {
  const errors = [];
  const fail = (code, message, extra = {}) => errors.push({ code, message, ...extra });
  const typeId = record?.geometry_type_id;
  const typeVersion = record?.geometry_type_version;
  const parameters = record?.parameters;
  let entry = null;
  let term;

  if (isPlainObject(record) && Object.hasOwn(record, "standard_geometry")) {
    term = record.standard_geometry;
    entry = resolveGeometryStandard(standards, term);
    if (!entry) {
      if (typeof term === "string" && RETIRED_IDENTIFIER_PATTERN.test(term)) {
        fail("retired_standard_geometry_identifier", `standard_geometry ${JSON.stringify(term)} uses a retired Standardized Geometry Library identifier; use a Geometry Standards term (CIVITA-ADR-EDB-0013)`);
      } else {
        fail("unknown_geometry_standard", `standard_geometry ${JSON.stringify(term)} is not a term of the Geometry Standards vocabulary`);
      }
    } else {
      if (entry.geometry_type_id !== typeId) {
        fail("standard_geometry_type_mismatch", `${term} is defined for generic geometry ${entry.geometry_type_id}, not ${JSON.stringify(typeId)}`);
      } else if (entry.geometry_type_version !== typeVersion) {
        fail("standard_geometry_version_mismatch", `${term} is defined for ${entry.geometry_type_id} version ${entry.geometry_type_version}, not ${JSON.stringify(typeVersion)}`);
      }
      if (isPlainObject(parameters)) {
        for (const [name, mapping] of Object.entries(entry.standard_parameters)) {
          if (!Object.hasOwn(parameters, name)) {
            fail("missing_standard_parameter", `${term} defines "${name}" = ${mapping.value}; the complete parameters object must include it`, { parameter: name });
          } else if (parameters[name] !== mapping.value) {
            fail("standard_parameter_override", `${term} defines "${name}" = ${mapping.value} (${mapping.mapping}: ${mapping.expression}); parameters gives ${JSON.stringify(parameters[name])}. Record a modified geometry without standard_geometry`, { parameter: name, expected: mapping.value });
          }
        }
        const definition = resolveGeometryDefinition(library, typeId, typeVersion);
        const known = new Set((definition?.parameters ?? []).map((p) => p.name));
        for (const name of Object.keys(parameters)) {
          if (known.has(name) && !Object.hasOwn(entry.standard_parameters, name) && !entry.contributor_parameters.includes(name)) {
            fail("unexpected_parameter", `"${name}" is neither standard-defined nor a contributor parameter of ${term}`, { parameter: name });
          }
        }
      }
    }
  }

  const generic = validateGeometryInstance(library, typeId, typeVersion, parameters);
  errors.push(...generic.errors);
  const fixed = entry ? Object.keys(entry.standard_parameters) : [];
  return {
    valid: errors.length === 0,
    errors,
    warnings: [],
    resolved_parameters: generic.resolved_parameters,
    derived_parameters: generic.derived_parameters,
    geometry_standard_entry: entry,
    standard_defined_parameters: fixed,
    contributor_parameters: isPlainObject(parameters) ? Object.keys(parameters).filter((n) => !fixed.includes(n)) : [],
  };
}

/** Read the vocabulary and return { standards, text }. */
export function readGeometryStandards(root = REPOSITORY_ROOT) {
  const text = readFileSync(path.join(root, GEOMETRY_STANDARDS_PATH), "utf8");
  return { standards: JSON.parse(text), text };
}
