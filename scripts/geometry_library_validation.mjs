// Validation module for the CIVITA Geometry Library.
//
// Three validation layers are provided:
//   1. validateLibraryStructure  - JSON Schema (Draft 2020-12) validation of
//      geometry_library.json against geometry_library.schema.json. Requires a
//      standards-compliant validator (Ajv); see loadAjv.
//   2. validateLibrarySemantics  - internal consistency checks that JSON Schema
//      cannot express (identity, uniqueness, bounds, defaults, expressions,
//      profile conventions) plus checkFigureReferences for figure files.
//   3. validateGeometryInstance  - validation of one geometry instance against
//      the resolved library definition.
//   4. Standardized Geometry Library (standard_geometry_library.json):
//      validateStandardGeometryLibraryStructure and ...Semantics check the
//      library, compareWithReleaseBaseline and readReleaseBaseline enforce
//      released definitions against a Git release baseline,
//      checkReleasedEntryImmutability checks a released-definition snapshot,
//      and validateGeometryRecordSemantics validates a geometry record with an
//      optional standard_geometry reference in an explicit validation context.
//
// Only Node.js standard modules (and the git executable, for the release
// baseline) are used. Expressions are parsed by a small
// recursive-descent parser; nothing is evaluated with eval() or Function().

import { readFileSync, statSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

export const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const IDENTIFIER_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const SEMVER_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const GEOMETRY_TYPE_ID_PATTERN = /^GLOB-GEO[0-9]{4}$/;
const COMPARISON_OPERATORS = new Set([">", ">=", "<", "<="]);
const BOUND_KEYS = ["minimum", "exclusiveMinimum", "maximum", "exclusiveMaximum"];
const DIMENSIONLESS_UNIT_ALIASES = new Set(["none", "-", "unitless", "dimensionless"]);

// ---------------------------------------------------------------------------
// Expression grammar
//
//   expression := term (("+" | "-") term)*
//   term       := factor (("*" | "/") factor)*
//   factor     := NUMBER | IDENTIFIER | "(" expression ")"
//   NUMBER     := [0-9]+ ("." [0-9]+)?
//   IDENTIFIER := [A-Za-z_][A-Za-z0-9_]*
//
// Operators of equal precedence associate left to right. Unary operators,
// exponents, function calls, and any other syntax are rejected.
// ---------------------------------------------------------------------------

export class ExpressionError extends Error {
  constructor(message, expression, position) {
    super(position === undefined ? message : `${message} at position ${position}`);
    this.name = "ExpressionError";
    this.expression = expression;
    this.position = position;
  }
}

function tokenize(source) {
  if (typeof source !== "string") throw new ExpressionError("expression must be a string", source);
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === " ") { i += 1; continue; }
    const rest = source.slice(i);
    let m;
    if ((m = /^[0-9]+(\.[0-9]+)?/.exec(rest))) {
      if (/^[0-9.A-Za-z_]/.test(rest.slice(m[0].length))) {
        throw new ExpressionError(`malformed number "${rest.match(/^[0-9.A-Za-z_]+/)[0]}"`, source, i);
      }
      tokens.push({ kind: "number", text: m[0], value: Number(m[0]), position: i });
      i += m[0].length;
    } else if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) {
      tokens.push({ kind: "identifier", text: m[0], position: i });
      i += m[0].length;
    } else if ("+-*/()".includes(ch)) {
      tokens.push({ kind: ch, text: ch, position: i });
      i += 1;
    } else {
      throw new ExpressionError(`unsupported character "${ch}"`, source, i);
    }
  }
  if (tokens.length === 0) throw new ExpressionError("empty expression", source);
  return tokens;
}

/** Parse an expression into an abstract syntax tree. Throws ExpressionError. */
export function parseExpression(source) {
  const tokens = tokenize(source);
  let index = 0;
  const peek = () => tokens[index];
  const next = () => tokens[index++];

  function parseFactor() {
    const token = next();
    if (!token) throw new ExpressionError("unexpected end of expression", source);
    if (token.kind === "number") {
      if (!Number.isFinite(token.value)) throw new ExpressionError(`nonfinite literal "${token.text}"`, source, token.position);
      return { type: "number", value: token.value };
    }
    if (token.kind === "identifier") {
      if (peek()?.kind === "(") {
        throw new ExpressionError(`function call "${token.text}(...)" is not permitted`, source, token.position);
      }
      return { type: "identifier", name: token.text, position: token.position };
    }
    if (token.kind === "(") {
      const inner = parseSum();
      const closing = next();
      if (!closing || closing.kind !== ")") throw new ExpressionError("missing closing parenthesis", source, token.position);
      return inner;
    }
    if (token.kind === "+" || token.kind === "-") {
      throw new ExpressionError(`unary "${token.kind}" is not permitted`, source, token.position);
    }
    throw new ExpressionError(`unexpected "${token.text}"`, source, token.position);
  }

  function parseProduct() {
    let node = parseFactor();
    while (peek() && (peek().kind === "*" || peek().kind === "/")) {
      const op = next().kind;
      node = { type: "binary", operator: op, left: node, right: parseFactor() };
    }
    return node;
  }

  function parseSum() {
    let node = parseProduct();
    while (peek() && (peek().kind === "+" || peek().kind === "-")) {
      const op = next().kind;
      node = { type: "binary", operator: op, left: node, right: parseProduct() };
    }
    return node;
  }

  const tree = parseSum();
  if (index < tokens.length) {
    const token = tokens[index];
    throw new ExpressionError(token.kind === ")" ? "unmatched closing parenthesis" : `unexpected "${token.text}"`, source, token.position);
  }
  return tree;
}

/** Identifiers referenced by a parsed expression, in order of first use. */
export function expressionIdentifiers(tree) {
  const names = [];
  (function visit(node) {
    if (node.type === "identifier") { if (!names.includes(node.name)) names.push(node.name); }
    else if (node.type === "binary") { visit(node.left); visit(node.right); }
  })(tree);
  return names;
}

/** Evaluate a parsed expression with numerical values. Throws ExpressionError. */
export function evaluateExpression(tree, values, source = "") {
  const result = (function evaluate(node) {
    if (node.type === "number") return node.value;
    if (node.type === "identifier") {
      const value = values[node.name];
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ExpressionError(`identifier "${node.name}" has no finite numerical value`, source);
      }
      return value;
    }
    const left = evaluate(node.left);
    const right = evaluate(node.right);
    switch (node.operator) {
      case "+": return left + right;
      case "-": return left - right;
      case "*": return left * right;
      case "/":
        if (right === 0) throw new ExpressionError("division by zero", source);
        return left / right;
      default: throw new ExpressionError(`unsupported operator "${node.operator}"`, source);
    }
  })(tree);
  if (!Number.isFinite(result)) throw new ExpressionError("nonfinite result", source);
  return result;
}

/** True if the subtree contains no identifiers. */
function isConstant(node) {
  return node.type === "number" || (node.type === "binary" && isConstant(node.left) && isConstant(node.right));
}

/** Detect division by a constant subexpression equal to zero. */
function findConstantZeroDivision(node) {
  if (node.type !== "binary") return false;
  if (node.operator === "/" && isConstant(node.right)) {
    try { if (evaluateExpression(node.right, {}) === 0) return true; } catch { return true; }
  }
  return findConstantZeroDivision(node.left) || findConstantZeroDivision(node.right);
}

export function compare(left, operator, right) {
  switch (operator) {
    case ">": return left > right;
    case ">=": return left >= right;
    case "<": return left < right;
    case "<=": return left <= right;
    default: throw new Error(`unsupported comparison operator "${operator}"`);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNumericalParameterType = (type) => type === "number" || type === "integer";
const isParameterUnit = (unit) => typeof unit === "string" && unit.trim() !== "" && !DIMENSIONLESS_UNIT_ALIASES.has(unit);

function boundViolations(value, definition) {
  const violations = [];
  if ("minimum" in definition && !(value >= definition.minimum)) violations.push(`must be >= ${definition.minimum}`);
  if ("exclusiveMinimum" in definition && !(value > definition.exclusiveMinimum)) violations.push(`must be > ${definition.exclusiveMinimum}`);
  if ("maximum" in definition && !(value <= definition.maximum)) violations.push(`must be <= ${definition.maximum}`);
  if ("exclusiveMaximum" in definition && !(value < definition.exclusiveMaximum)) violations.push(`must be < ${definition.exclusiveMaximum}`);
  return violations;
}

/** Return the next representable integer above a finite integer, or Infinity. */
function nextInteger(value) {
  if (Math.abs(value) < 2 ** 53) return value + 1;
  // At larger magnitudes adjacent floating-point values are already integers.
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, value);
  bits.setBigUint64(0, bits.getBigUint64(0) + (value < 0 ? -1n : 1n));
  return bits.getFloat64(0);
}

/** Check that declared bounds admit at least one value. */
function boundsAreConsistent(definition) {
  const lower = "exclusiveMinimum" in definition
    ? { value: definition.exclusiveMinimum, strict: true }
    : "minimum" in definition ? { value: definition.minimum, strict: false } : null;
  const upper = "exclusiveMaximum" in definition
    ? { value: definition.exclusiveMaximum, strict: true }
    : "maximum" in definition ? { value: definition.maximum, strict: false } : null;
  const messages = [];
  if ("minimum" in definition && "exclusiveMinimum" in definition) messages.push("declares both minimum and exclusiveMinimum");
  if ("maximum" in definition && "exclusiveMaximum" in definition) messages.push("declares both maximum and exclusiveMaximum");
  for (const key of BOUND_KEYS) {
    if (key in definition && (typeof definition[key] !== "number" || !Number.isFinite(definition[key]))) {
      messages.push(`${key} must be a finite number`);
    }
  }
  if (lower && upper && Number.isFinite(lower.value) && Number.isFinite(upper.value)) {
    if (lower.value > upper.value || (lower.value === upper.value && (lower.strict || upper.strict))) {
      messages.push("lower bound exceeds upper bound; no value is admissible");
    }
  }
  if (definition.type === "integer" && messages.length === 0) {
    const first = lower?.strict && Number.isInteger(lower.value)
      ? nextInteger(lower.value)
      : Math.ceil(lower?.value ?? -Number.MAX_VALUE);
    if (!Number.isFinite(first) || boundViolations(first, definition).length) {
      messages.push("bounds admit no integer value");
    }
  }
  return messages;
}

// ---------------------------------------------------------------------------
// Layer 1: structural validation with a standards-compliant validator
// ---------------------------------------------------------------------------

/**
 * Load Ajv (Draft 2020-12) and its required ajv-formats plugin.
 * Resolution order: normal module resolution from this repository, then the
 * directory named by the CIVITA_AJV_DIR environment variable (a directory that
 * contains, or is, a node_modules folder with ajv installed).
 * Returns { Ajv2020, addFormats, source } or { unavailable: reason }.
 */
export async function loadAjv(env = process.env) {
  const attempts = [];
  const candidates = [{ label: "civita-schema module resolution", base: path.join(REPOSITORY_ROOT, "package.json") }];
  if (env.CIVITA_AJV_DIR) {
    const dir = path.resolve(env.CIVITA_AJV_DIR);
    candidates.push({ label: `CIVITA_AJV_DIR=${dir}`, base: path.join(dir, "package.json") });
    candidates.push({ label: `CIVITA_AJV_DIR=${dir}`, base: path.join(dir, "..", "package.json") });
  }
  for (const { label, base } of candidates) {
    let dependency = "Ajv (Draft 2020-12)";
    try {
      const require = createRequire(base);
      const ajvPath = require.resolve("ajv/dist/2020.js");
      const ajvModule = await import(pathToFileURL(ajvPath).href);
      const Ajv2020 = ajvModule.default?.default ?? ajvModule.default ?? ajvModule.Ajv2020;
      if (typeof Ajv2020 !== "function") throw new Error("Draft 2020-12 constructor not exported");
      const version = JSON.parse(readFileSync(require.resolve("ajv/package.json"), "utf8")).version;
      dependency = "ajv-formats";
      const formatsModule = await import(pathToFileURL(require.resolve("ajv-formats")).href);
      const addFormats = formatsModule.default?.default ?? formatsModule.default;
      if (typeof addFormats !== "function") throw new Error("format plugin not exported");
      return { Ajv2020, addFormats, source: `${label} (ajv ${version}, ajv-formats)` };
    } catch (error) {
      attempts.push(`${label}: ${dependency}: ${error.code ?? error.message}`);
    }
  }
  return { unavailable: `Structural validation dependencies unavailable. Tried ${attempts.join("; ")}. Run npm ci to install Ajv and ajv-formats.` };
}

/** Compile the Geometry Library schema with Ajv. Validates the schema itself against the Draft 2020-12 meta-schema. */
export function compileLibrarySchema(ajvBundle, root = REPOSITORY_ROOT) {
  const { Ajv2020, addFormats } = ajvBundle;
  if (typeof addFormats !== "function") throw new Error("ajv-formats is required for structural validation");
  // allowMatchingProperties: named reference-system conventions (for example
  // notch_convention) intentionally also satisfy the *_convention pattern rule.
  const ajv = new Ajv2020({ allErrors: true, strict: true, allowMatchingProperties: true, validateFormats: true });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "metadata", schemaType: "object" }); // CIVITA annotation on schema documents
  const metadataSchema = JSON.parse(readFileSync(path.join(root, "metadata.schema.json"), "utf8"));
  const librarySchema = JSON.parse(readFileSync(path.join(root, "libraries/geometry/geometry_library.schema.json"), "utf8"));
  ajv.addSchema(metadataSchema);
  return { validate: ajv.compile(librarySchema), formatsValidated: true };
}

export function validateLibraryStructure(compiled, library) {
  const valid = compiled.validate(library);
  const errors = valid ? [] : compiled.validate.errors.map((e) => ({
    code: "schema",
    path: e.instancePath || "/",
    message: `${e.instancePath || "/"} ${e.message}${e.params && Object.keys(e.params).length ? ` ${JSON.stringify(e.params)}` : ""}`,
  }));
  return { valid, errors };
}

// ---------------------------------------------------------------------------
// Layer 2: semantic validation of the library
// ---------------------------------------------------------------------------

/**
 * Check internal consistency of a parsed geometry library. Does not require
 * the JSON Schema to have passed; malformed parts are reported and skipped.
 * Returns { valid, errors: [{ code, path, message }] }.
 */
export function validateLibrarySemantics(library) {
  const errors = [];
  const add = (code, where, message) => errors.push({ code, path: where, message: `${where}: ${message}` });

  if (!isPlainObject(library)) {
    add("library_type", "/", "library must be a JSON object");
    return { valid: false, errors };
  }
  if (library.metadata?.version !== undefined && library.version !== library.metadata.version) {
    add("version_mismatch", "/version", `root version "${library.version}" differs from metadata.version "${library.metadata.version}"`);
  }

  let declaredIdPattern = null;
  const patternText = library.global_conventions?.geometry_type_identifier_pattern;
  if (typeof patternText === "string") {
    try { declaredIdPattern = new RegExp(patternText, "u"); }
    catch { add("id_pattern", "/global_conventions/geometry_type_identifier_pattern", "is not a valid regular expression"); }
  }
  const coordinateType = library.global_conventions?.coordinate_system_type;

  if (!isPlainObject(library.geometries)) {
    add("geometries_type", "/geometries", "must be an object of geometry definitions");
    return { valid: false, errors };
  }

  const seenIds = new Map();
  const seenNames = new Map();
  for (const [key, geometry] of Object.entries(library.geometries)) {
    const where = `/geometries/${key}`;
    if (!isPlainObject(geometry)) { add("geometry_type", where, "definition must be an object"); continue; }

    // Identity
    if (geometry.name !== key) add("name_key_mismatch", `${where}/name`, `name "${geometry.name}" does not match its key "${key}"`);
    if (typeof geometry.name !== "string" || !IDENTIFIER_PATTERN.test(geometry.name)) add("name_format", `${where}/name`, "must be lowercase_with_underscores");
    if (typeof geometry.geometry_type_id !== "string" || !GEOMETRY_TYPE_ID_PATTERN.test(geometry.geometry_type_id)) {
      add("id_format", `${where}/geometry_type_id`, `"${geometry.geometry_type_id}" does not match ^GLOB-GEO[0-9]{4}$`);
    } else if (declaredIdPattern && !declaredIdPattern.test(geometry.geometry_type_id)) {
      add("id_format", `${where}/geometry_type_id`, "does not match global_conventions.geometry_type_identifier_pattern");
    }
    if (typeof geometry.version !== "string" || !SEMVER_PATTERN.test(geometry.version)) {
      add("version_format", `${where}/version`, `"${geometry.version}" is not MAJOR.MINOR.PATCH`);
    }
    if (seenIds.has(geometry.geometry_type_id)) add("duplicate_id", `${where}/geometry_type_id`, `"${geometry.geometry_type_id}" is also used by ${seenIds.get(geometry.geometry_type_id)}`);
    else seenIds.set(geometry.geometry_type_id, key);
    if (seenNames.has(geometry.name)) add("duplicate_name", `${where}/name`, `"${geometry.name}" is also used by ${seenNames.get(geometry.name)}`);
    else seenNames.set(geometry.name, key);
    if (coordinateType && geometry.reference_system?.type !== coordinateType) {
      add("coordinate_system", `${where}/reference_system/type`, `must equal global coordinate_system_type "${coordinateType}"`);
    }

    // Independent parameters
    const numerical = new Set();
    const categorical = new Set();
    const independent = new Set();
    if (!Array.isArray(geometry.parameters)) {
      add("parameters_type", `${where}/parameters`, "must be an array");
    } else {
      geometry.parameters.forEach((parameter, i) => {
        const pWhere = `${where}/parameters/${i}`;
        if (!isPlainObject(parameter)) { add("parameter_type", pWhere, "must be an object"); return; }
        const { name, type } = parameter;
        if (typeof name !== "string" || !IDENTIFIER_PATTERN.test(name)) add("parameter_name", `${pWhere}/name`, `"${name}" must be lowercase_with_underscores`);
        if (independent.has(name)) add("duplicate_parameter", `${pWhere}/name`, `duplicate independent parameter "${name}"`);
        independent.add(name);
        if (typeof parameter.required !== "boolean") add("parameter_required", `${pWhere}/required`, "must be a boolean");
        if (parameter.required === true && "default" in parameter) add("required_with_default", `${pWhere}/default`, `required parameter "${name}" must not declare a default`);

        if (isNumericalParameterType(type)) {
          numerical.add(name);
          if (!isParameterUnit(parameter.unit)) add("numeric_unit", `${pWhere}/unit`, `numerical parameter "${name}" requires an explicit unit; use "1" for a dimensionless quantity`);
          if ("enum" in parameter) add("numeric_enum", `${pWhere}/enum`, `numerical parameter "${name}" must not declare enum`);
          for (const message of boundsAreConsistent(parameter)) add("bounds", pWhere, `parameter "${name}" ${message}`);
          if ("default" in parameter) {
            if (typeof parameter.default !== "number" || !Number.isFinite(parameter.default)) add("default_type", `${pWhere}/default`, `default of numerical parameter "${name}" must be a finite number`);
            else if (type === "integer" && !Number.isInteger(parameter.default)) add("default_type", `${pWhere}/default`, `default of integer parameter "${name}" must be an integer`);
            else for (const message of boundViolations(parameter.default, parameter)) add("default_bounds", `${pWhere}/default`, `default ${parameter.default} ${message}`);
          }
        } else if (type === "string") {
          categorical.add(name);
          for (const key of [...BOUND_KEYS, "unit"]) if (key in parameter) add("categorical_numeric_keyword", `${pWhere}/${key}`, `categorical parameter "${name}" must not declare ${key}`);
          const values = parameter.enum;
          if (!Array.isArray(values) || values.length === 0) {
            add("enum_missing", `${pWhere}/enum`, `categorical parameter "${name}" must declare a nonempty enum`);
          } else {
            values.forEach((value, j) => {
              if (typeof value !== "string" || !IDENTIFIER_PATTERN.test(value)) add("enum_value", `${pWhere}/enum/${j}`, `enum value ${JSON.stringify(value)} must be a lowercase_with_underscores string`);
            });
            if (new Set(values).size !== values.length) add("enum_duplicate", `${pWhere}/enum`, "enum values must be unique");
          }
          if ("default" in parameter) {
            if (typeof parameter.default !== "string") add("default_type", `${pWhere}/default`, `default of categorical parameter "${name}" must be a string`);
            else if (Array.isArray(values) && !values.includes(parameter.default)) add("default_not_in_enum", `${pWhere}/default`, `default "${parameter.default}" is not one of ${JSON.stringify(values)}`);
          }
        } else {
          add("parameter_type_unsupported", `${pWhere}/type`, `parameter "${name}" has unsupported type ${JSON.stringify(type)}; expected "number", "integer", or "string"`);
        }
      });
    }

    const derivedNames = new Set();
    if ("derived_parameters" in geometry) {
      if (!Array.isArray(geometry.derived_parameters)) add("derived_type", `${where}/derived_parameters`, "must be an array");
      else for (const derived of geometry.derived_parameters) if (isPlainObject(derived)) derivedNames.add(derived.name);
    }

    const checkExpression = (expression, exprWhere, context) => {
      let tree;
      try { tree = parseExpression(expression); }
      catch (error) { add("expression_syntax", exprWhere, `${context} "${expression}": ${error.message}`); return null; }
      for (const identifier of expressionIdentifiers(tree)) {
        if (numerical.has(identifier)) continue;
        if (categorical.has(identifier)) add("expression_categorical_reference", exprWhere, `${context} "${expression}" references categorical parameter "${identifier}"; only numerical independent parameters are permitted`);
        else if (derivedNames.has(identifier)) add("expression_derived_reference", exprWhere, `${context} "${expression}" references derived parameter "${identifier}"; only numerical independent parameters are permitted`);
        else add("expression_unknown_identifier", exprWhere, `${context} "${expression}" references unknown identifier "${identifier}"`);
      }
      if (findConstantZeroDivision(tree)) add("expression_division_by_zero", exprWhere, `${context} "${expression}" divides by a constant zero`);
      return tree;
    };

    // Derived parameters
    const derivedSeen = new Set();
    (Array.isArray(geometry.derived_parameters) ? geometry.derived_parameters : []).forEach((derived, i) => {
      const dWhere = `${where}/derived_parameters/${i}`;
      if (!isPlainObject(derived)) { add("derived_type", dWhere, "must be an object"); return; }
      const { name } = derived;
      if (typeof name !== "string" || !IDENTIFIER_PATTERN.test(name)) add("parameter_name", `${dWhere}/name`, `"${name}" must be lowercase_with_underscores`);
      if (derivedSeen.has(name)) add("duplicate_derived", `${dWhere}/name`, `duplicate derived parameter "${name}"`);
      derivedSeen.add(name);
      if (independent.has(name)) add("derived_shadows_independent", `${dWhere}/name`, `derived parameter "${name}" duplicates an independent parameter name`);
      if (derived.type !== "number") add("derived_type_unsupported", `${dWhere}/type`, `derived parameter "${name}" must have type "number"`);
      if (!isParameterUnit(derived.unit)) add("numeric_unit", `${dWhere}/unit`, `derived parameter "${name}" requires an explicit unit; use "1" for a dimensionless quantity`);
      for (const message of boundsAreConsistent(derived)) add("bounds", dWhere, `derived parameter "${name}" ${message}`);
      checkExpression(derived.expression, `${dWhere}/expression`, `derived parameter "${name}" expression`);
    });

    // Geometric constraints
    if ("geometric_constraints" in geometry && !Array.isArray(geometry.geometric_constraints)) {
      add("constraints_type", `${where}/geometric_constraints`, "must be an array");
    }
    (Array.isArray(geometry.geometric_constraints) ? geometry.geometric_constraints : []).forEach((constraint, i) => {
      const cWhere = `${where}/geometric_constraints/${i}`;
      if (!isPlainObject(constraint)) { add("constraint_type", cWhere, "must be an object"); return; }
      if (!COMPARISON_OPERATORS.has(constraint.operator)) add("constraint_operator", `${cWhere}/operator`, `unsupported operator ${JSON.stringify(constraint.operator)}; expected one of ${[...COMPARISON_OPERATORS].join(" ")}`);
      checkExpression(constraint.left, `${cWhere}/left`, "constraint left side");
      checkExpression(constraint.right, `${cWhere}/right`, "constraint right side");
    });

    // Structured profile convention
    const profile = geometry.reference_system?.profile_convention;
    if (isPlainObject(profile)) {
      const pcWhere = `${where}/reference_system/profile_convention`;
      const axes = typeof profile.plane === "string" ? profile.plane.split("-") : [];
      if (axes.length !== 2) {
        add("profile_plane", `${pcWhere}/plane`, `invalid plane ${JSON.stringify(profile.plane)}`);
      } else {
        const expectedKey = `vertices_${axes.join("")}`;
        for (const key of ["vertices_xy", "vertices_xz", "vertices_yz"]) {
          if (key in profile && key !== expectedKey) add("profile_vertices_plane", `${pcWhere}/${key}`, `does not match plane "${profile.plane}" (expected ${expectedKey})`);
        }
        if (!(expectedKey in profile)) add("profile_vertices_missing", pcWhere, `missing ${expectedKey} for plane "${profile.plane}"`);
        if (isPlainObject(profile.reentrant_corner)) {
          const keys = Object.keys(profile.reentrant_corner).sort();
          if (keys.join() !== [...axes].sort().join()) add("profile_corner_axes", `${pcWhere}/reentrant_corner`, `coordinates must be ${axes.join(" and ")}`);
        }
        const normal = ["x", "y", "z"].find((axis) => !axes.includes(axis));
        if (profile.extrusion?.axis !== normal) add("profile_extrusion_axis", `${pcWhere}/extrusion/axis`, `must be "${normal}", the normal to plane "${profile.plane}"`);
      }
      const coordinates = [];
      for (const key of ["vertices_xy", "vertices_xz", "vertices_yz"]) {
        if (Array.isArray(profile[key])) profile[key].forEach((vertex, i) => Array.isArray(vertex) && vertex.forEach((c, j) => coordinates.push([c, `${pcWhere}/${key}/${i}/${j}`])));
      }
      if (isPlainObject(profile.reentrant_corner)) for (const [axis, c] of Object.entries(profile.reentrant_corner)) coordinates.push([c, `${pcWhere}/reentrant_corner/${axis}`]);
      if (isPlainObject(profile.extrusion)) for (const key of ["from", "distance"]) coordinates.push([profile.extrusion[key], `${pcWhere}/extrusion/${key}`]);
      for (const [c, cWhere] of coordinates) {
        if (typeof c === "string") checkExpression(c, cWhere, "profile coordinate");
        else if (typeof c !== "number" || !Number.isFinite(c)) add("profile_coordinate", cWhere, "must be a finite number or an expression");
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Figure references
// ---------------------------------------------------------------------------

/**
 * Check the SVG, PDF, and TikZ files of every geometry and the shared style.
 * File locations follow tikz_implementation in geometry_figure_design_standard.json.
 */
export function checkFigureReferences(library, root = REPOSITORY_ROOT) {
  const errors = [];
  const checked = [];
  const add = (code, where, message) => errors.push({ code, path: where, message: `${where}: ${message}` });
  const standard = JSON.parse(readFileSync(path.join(root, "libraries/geometry/geometry_figure_design_standard.json"), "utf8"));
  const tikz = standard.tikz_implementation;
  const rootReal = realpathSync(root);

  const checkFile = (relative, where, label) => {
    if (typeof relative !== "string" || relative === "" || path.isAbsolute(relative) || relative.includes("\\") || relative.split("/").includes("..")) {
      add("figure_path_unsafe", where, `${label} path ${JSON.stringify(relative)} must be a repository-relative path without ".."`);
      return false;
    }
    const absolute = path.resolve(rootReal, relative);
    let real;
    try { real = realpathSync(absolute); }
    catch { add("figure_missing", where, `${label} ${relative} does not exist`); return false; }
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
      add("figure_path_unsafe", where, `${label} ${relative} resolves outside the repository`);
      return false;
    }
    const stats = statSync(real);
    if (!stats.isFile()) { add("figure_not_file", where, `${label} ${relative} is not a file`); return false; }
    if (stats.size === 0) { add("figure_empty", where, `${label} ${relative} is empty`); return false; }
    checked.push(relative);
    return true;
  };

  checkFile(tikz.shared_style_path, "/tikz_implementation/shared_style_path", "shared TikZ style");
  for (const [key, geometry] of Object.entries(library.geometries ?? {})) {
    const where = `/geometries/${key}/reference_system/figure/path`;
    const figurePath = geometry?.reference_system?.figure?.path;
    const name = geometry?.name ?? key;
    const expectedSvg = tikz.generated_outputs.svg.replaceAll("{geometry_name}", name);
    if (figurePath !== expectedSvg) add("figure_path_template", where, `"${figurePath}" differs from the design-standard path "${expectedSvg}"`);
    checkFile(figurePath, where, "SVG figure");
    checkFile(tikz.generated_outputs.pdf.replaceAll("{geometry_name}", name), where, "PDF figure");
    checkFile(tikz.geometry_source_path.replaceAll("{geometry_name}", name), where, "TikZ source");
  }
  return { valid: errors.length === 0, errors, checked };
}

// ---------------------------------------------------------------------------
// Layer 3: geometry-instance validation
// ---------------------------------------------------------------------------

/** Find the definition with exactly this geometry_type_id and version. */
export function resolveGeometryDefinition(library, geometryTypeId, geometryTypeVersion) {
  return Object.values(library?.geometries ?? {}).find(
    (geometry) => geometry?.geometry_type_id === geometryTypeId && geometry?.version === geometryTypeVersion,
  ) ?? null;
}

/**
 * Validate independent parameter values against the resolved library definition.
 * All geometry-specific rules are read from the library. The input is not mutated.
 * Returns { valid, errors, resolved_parameters, derived_parameters }.
 */
export function validateGeometryInstance(library, geometryTypeId, geometryTypeVersion, parameters) {
  const errors = [];
  const add = (code, message, extra = {}) => errors.push({ code, message, ...extra });
  const result = () => ({ valid: errors.length === 0, errors, resolved_parameters: resolved, derived_parameters: derived });
  const resolved = {};
  const derived = {};

  const definition = resolveGeometryDefinition(library, geometryTypeId, geometryTypeVersion);
  if (!definition) {
    const known = Object.values(library?.geometries ?? {}).filter((g) => g?.geometry_type_id === geometryTypeId).map((g) => g.version);
    add("unresolved_geometry_type", known.length
      ? `geometry type ${geometryTypeId} has no version ${JSON.stringify(geometryTypeVersion)} (available: ${known.join(", ")})`
      : `unknown geometry type ${JSON.stringify(geometryTypeId)}`);
    return result();
  }
  const label = `${definition.name} (${definition.geometry_type_id} ${definition.version})`;
  if (!isPlainObject(parameters)) {
    add("parameters_type", `${label}: parameters must be an object`);
    return result();
  }

  const definitions = new Map(definition.parameters.map((p) => [p.name, p]));
  for (const name of Object.keys(parameters)) {
    if (!definitions.has(name)) {
      const isDerived = (definition.derived_parameters ?? []).some((d) => d.name === name);
      add(isDerived ? "derived_parameter_supplied" : "unknown_parameter", isDerived
        ? `${label}: "${name}" is a derived parameter and must not be supplied`
        : `${label}: unknown parameter "${name}"`, { parameter: name });
    }
  }

  for (const parameter of definition.parameters) {
    const { name } = parameter;
    const supplied = Object.hasOwn(parameters, name);
    if (!supplied && (parameter.required || !("default" in parameter))) {
      if (parameter.required) add("missing_required_parameter", `${label}: missing required parameter "${name}"`, { parameter: name });
      continue;
    }
    const value = supplied ? parameters[name] : parameter.default;
    if (checkParameterValue(parameter, value, label, add)) resolved[name] = value;
  }
  if (errors.length > 0) return result(); // constraints need complete, well-typed numerical inputs

  const numericalValues = Object.fromEntries(
    definition.parameters.filter((p) => isNumericalParameterType(p.type) && Object.hasOwn(resolved, p.name)).map((p) => [p.name, resolved[p.name]]),
  );
  for (const constraint of definition.geometric_constraints ?? []) {
    const text = `${constraint.left} ${constraint.operator} ${constraint.right}`;
    try {
      const left = evaluateExpression(parseExpression(constraint.left), numericalValues, constraint.left);
      const right = evaluateExpression(parseExpression(constraint.right), numericalValues, constraint.right);
      if (!compare(left, constraint.operator, right)) add("constraint_violation", `${label}: geometric constraint ${text} is violated (${left} ${constraint.operator} ${right} is false)`, { constraint: text });
    } catch (error) {
      add("constraint_evaluation", `${label}: geometric constraint ${text} could not be evaluated: ${error.message}`, { constraint: text });
    }
  }
  for (const parameter of definition.derived_parameters ?? []) {
    try {
      const value = evaluateExpression(parseExpression(parameter.expression), numericalValues, parameter.expression);
      derived[parameter.name] = value;
      for (const message of boundViolations(value, parameter)) add("derived_bound_violation", `${label}: derived "${parameter.name}" = ${parameter.expression} = ${value} ${message}`, { parameter: parameter.name });
    } catch (error) {
      add("derived_evaluation", `${label}: derived "${parameter.name}" could not be evaluated: ${error.message}`, { parameter: parameter.name });
    }
  }
  return result();
}

/**
 * Check one supplied value against its independent parameter definition:
 * declared type, finiteness, numerical bounds, and categorical enum.
 * Reports through add(code, message, extra). Returns false when the value has
 * the wrong type or is nonfinite, so that it must not be used further.
 */
function checkParameterValue(parameter, value, label, add) {
  const { name } = parameter;
  if (isNumericalParameterType(parameter.type)) {
    if (typeof value !== "number") { add("type_mismatch", `${label}: "${name}" must be a number, got ${JSON.stringify(value)}`, { parameter: name }); return false; }
    if (!Number.isFinite(value)) { add("nonfinite_number", `${label}: "${name}" must be finite, got ${value}`, { parameter: name }); return false; }
    if (parameter.type === "integer" && !Number.isInteger(value)) { add("type_mismatch", `${label}: "${name}" must be an integer, got ${value}`, { parameter: name }); return false; }
    for (const message of boundViolations(value, parameter)) add("bound_violation", `${label}: "${name}" = ${value} ${message}${parameter.unit ? ` ${parameter.unit}` : ""}`, { parameter: name });
  } else if (parameter.type === "string") {
    if (typeof value !== "string") { add("type_mismatch", `${label}: "${name}" must be a string, got ${JSON.stringify(value)}`, { parameter: name }); return false; }
    if (Array.isArray(parameter.enum) && !parameter.enum.includes(value)) add("enum_violation", `${label}: "${name}" = "${value}" is not one of ${JSON.stringify(parameter.enum)}`, { parameter: name });
  }
  return true;
}

// ---------------------------------------------------------------------------
// Layer 4: Standardized Geometry Library (standard_geometry_library.json)
//
// CIVITA maintains two complementary libraries. The Generic Geometry Library
// (geometry_library.json) defines geometry types, independent parameters,
// coordinate systems, and constraints. The Standardized Geometry Library
// contains curated representations of externally standardized geometries.
// Each standardized entry references exactly one generic geometry type and
// version and fixes the nominal values of some of its independent parameters.
// The generic library remains authoritative for parameter names, types,
// bounds, and constraints. No value is modified by any function here.
//
// Entry lifecycle: draft (not eligible for published datasets), released
// (immutable, usable by new and existing datasets), deprecated (previously
// released, retained unchanged; usable by existing datasets only). Deprecation
// metadata is kept in the separate top-level deprecations array.
// ---------------------------------------------------------------------------

const STANDARD_GEOMETRY_ID_PATTERN = /^GLOB-SGEO([0-9]{4})$/;
const DECIMAL_STRING_PATTERN = /^-?[0-9]+(\.[0-9]+)?$/;
const ISO_DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const LIFECYCLE_STATES = new Set(["draft", "released", "deprecated"]);

/**
 * Identifier allocation. GLOB-SGEO0000 is prohibited. GLOB-SGEO0001 to
 * GLOB-SGEO8999 is the production range. GLOB-SGEO9000 to GLOB-SGEO9999 is
 * reserved exclusively for synthetic test fixtures.
 */
export const IDENTIFIER_RANGES = Object.freeze({
  production: Object.freeze({ first: 1, last: 8999 }),
  synthetic_test: Object.freeze({ first: 9000, last: 9999 }),
});

// Placeholder or unidentified designations, compared after normalization.
const PLACEHOLDER_DESIGNATIONS = new Set([
  "other", "others", "unknown", "unidentified", "unspecified", "not_specified",
  "not_applicable", "n_a", "na", "none", "generic",
]);

/**
 * Normalization used only to recognize placeholder designations. It folds
 * case and Unicode compatibility forms and collapses spaces, hyphens,
 * underscores, slashes, and periods to one underscore. The stored designation
 * is never changed.
 */
export function normalizeDesignation(designation) {
  return String(designation).normalize("NFKC").trim().toLowerCase().replace(/[\s\-_/.]+/gu, "_").replace(/^_+|_+$/gu, "");
}

/**
 * Original units with exact conversion factors to their canonical units.
 * An explicit dimensionless unit is represented by 1 in both fields.
 * The SI prefixes are exact by definition. The inch (25.4 mm) and the foot
 * (304.8 mm) are exact by the 1959 international yard and pound agreement
 * (NIST Special Publication 811, Appendix B). Factors are decimal strings so
 * that conversions are computed exactly.
 */
export const ORIGINAL_UNIT_CONVERSIONS = Object.freeze({
  "1": Object.freeze({ canonical_unit: "1", factor: "1" }),
  mm: Object.freeze({ canonical_unit: "mm", factor: "1" }),
  cm: Object.freeze({ canonical_unit: "mm", factor: "10" }),
  m: Object.freeze({ canonical_unit: "mm", factor: "1000" }),
  in: Object.freeze({ canonical_unit: "mm", factor: "25.4" }),
  ft: Object.freeze({ canonical_unit: "mm", factor: "304.8" }),
});

/**
 * Validation contexts for geometry records. A context must always be given
 * explicitly.
 *   new_submission      a dataset being submitted: released entries only
 *   historical_dataset  an existing dataset: released, and deprecated with a warning
 *   draft_preview       review of draft entries, never a formal submission or
 *                       publication: draft and released, and deprecated with a warning
 */
export const VALIDATION_CONTEXTS = Object.freeze({
  NEW_SUBMISSION: "new_submission",
  HISTORICAL_DATASET: "historical_dataset",
  DRAFT_PREVIEW: "draft_preview",
});
const CONTEXT_VALUES = new Set(Object.values(VALIDATION_CONTEXTS));
// status -> context -> "accept" | "warn" | "reject"
const LIFECYCLE_POLICY = Object.freeze({
  draft: { new_submission: "reject", historical_dataset: "reject", draft_preview: "accept" },
  released: { new_submission: "accept", historical_dataset: "accept", draft_preview: "accept" },
  deprecated: { new_submission: "reject", historical_dataset: "warn", draft_preview: "warn" },
});

// --- Exact decimal arithmetic for unit conversion ----------------------------

/** Parse a decimal string into { int: BigInt, scale } meaning int / 10^scale. */
function parseDecimal(text) {
  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(text);
  if (!match) return null;
  const fraction = match[3] ?? "";
  const int = BigInt(`${match[1]}${match[2]}${fraction}`);
  return { int, scale: fraction.length };
}

/** Exact decimal value of a finite JavaScript number (its shortest round-trip form). */
function numberToDecimal(value) {
  const text = String(value);
  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-]?[0-9]+))?$/.exec(text);
  if (!match) return null;
  const fraction = match[3] ?? "";
  let int = BigInt(`${match[1]}${match[2]}${fraction}`);
  let scale = fraction.length - Number(match[4] ?? 0);
  if (scale < 0) { int *= 10n ** BigInt(-scale); scale = 0; }
  return { int, scale };
}

const multiplyDecimal = (a, b) => ({ int: a.int * b.int, scale: a.scale + b.scale });
const alignDecimal = (d, scale) => d.int * 10n ** BigInt(scale - d.scale);
const absBig = (x) => (x < 0n ? -x : x);

function decimalToString({ int, scale }) {
  const negative = int < 0n;
  let digits = absBig(int).toString().padStart(scale + 1, "0");
  let text = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  if (scale) text = text.replace(/0+$/u, "").replace(/\.$/u, "");
  return `${negative ? "-" : ""}${text}`;
}

/** Number of decimal places needed to write a decimal exactly. */
function decimalPlaces({ int, scale }) {
  let s = scale;
  let i = int;
  while (s > 0 && i % 10n === 0n) { i /= 10n; s -= 1; }
  return s;
}

/**
 * Check one original dimension against its canonical nominal value.
 * Exact case: the exactly converted original value, parsed as a JSON number,
 * must equal the canonical number. This accounts for binary floating-point
 * representation without any numerical tolerance.
 * Documented rounding (canonical_rounding.decimal_places = k): the canonical
 * value must be written with at most k decimal places and lie within half a
 * unit in the k-th decimal place of the exact converted value, computed in
 * exact decimal arithmetic; that is, it must be the exact value rounded to the
 * nearest multiple of 10^-k.
 * Returns an array of { code, message, field }.
 */
export function checkOriginalDimensionConversion(dimension, canonicalValue, canonicalUnit) {
  const problems = [];
  if (!Object.hasOwn(ORIGINAL_UNIT_CONVERSIONS, dimension.original_unit)) {
    problems.push({ code: "unsupported_original_unit", field: "original_unit", message: `original unit ${JSON.stringify(dimension.original_unit)} has no documented exact conversion factor (supported: ${Object.keys(ORIGINAL_UNIT_CONVERSIONS).join(", ")})` });
    return problems;
  }
  const conversion = ORIGINAL_UNIT_CONVERSIONS[dimension.original_unit];
  if (conversion.canonical_unit !== canonicalUnit) {
    problems.push({ code: "unsupported_conversion", field: "original_unit", message: `original unit ${dimension.original_unit} converts to ${conversion.canonical_unit}, but the generic parameter uses ${JSON.stringify(canonicalUnit)}` });
    return problems;
  }
  const original = parseDecimal(dimension.original_value);
  const canonical = typeof canonicalValue === "number" && Number.isFinite(canonicalValue) ? numberToDecimal(canonicalValue) : null;
  if (!original || !canonical) return problems; // reported by the format and type checks
  const exact = multiplyDecimal(original, parseDecimal(conversion.factor));
  const exactText = decimalToString(exact);
  const rounding = dimension.canonical_rounding;

  if (rounding === undefined) {
    if (Number(exactText) !== canonicalValue) {
      problems.push({ code: "conversion_mismatch", field: "original_value", message: `${dimension.original_value} ${dimension.original_unit} x ${conversion.factor} = ${exactText} ${canonicalUnit} exactly, but the canonical value is ${canonicalValue}; document deliberate rounding in canonical_rounding or correct the value` });
    }
    return problems;
  }
  const k = rounding?.decimal_places;
  if (!Number.isInteger(k) || k < 0) return problems; // reported by the structural check
  if (Number(exactText) === canonicalValue) {
    problems.push({ code: "rounding_not_applied", field: "canonical_rounding", message: `canonical value ${canonicalValue} equals the exact conversion ${exactText}; remove canonical_rounding` });
    return problems;
  }
  if (decimalPlaces(canonical) > k) {
    problems.push({ code: "rounding_inconsistent", field: "canonical_rounding", message: `canonical value ${canonicalValue} has more than the documented ${k} decimal places` });
    return problems;
  }
  const scale = Math.max(exact.scale, canonical.scale, k + 1);
  const difference = absBig(alignDecimal(exact, scale) - alignDecimal(canonical, scale));
  const halfUnit = 5n * 10n ** BigInt(scale - k - 1);
  if (difference > halfUnit) {
    problems.push({ code: "rounding_inconsistent", field: "canonical_rounding", message: `canonical value ${canonicalValue} is not ${exactText} rounded to ${k} decimal places` });
  }
  return problems;
}

// --- Library schema and semantics ---------------------------------------------

/** Compile the Standardized Geometry Library schema with Ajv (Draft 2020-12). */
export function compileStandardGeometryLibrarySchema(ajvBundle, root = REPOSITORY_ROOT) {
  const { Ajv2020, addFormats } = ajvBundle;
  if (typeof addFormats !== "function") throw new Error("ajv-formats is required for structural validation");
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "metadata", schemaType: "object" }); // CIVITA annotation on schema documents
  ajv.addSchema(JSON.parse(readFileSync(path.join(root, "metadata.schema.json"), "utf8")));
  const schema = JSON.parse(readFileSync(path.join(root, "libraries/geometry/standard_geometry_library.schema.json"), "utf8"));
  return { validate: ajv.compile(schema), formatsValidated: true };
}

/** Structural validation of a parsed Standardized Geometry Library with a compiled schema. */
export function validateStandardGeometryLibraryStructure(compiled, standardLibrary) {
  return validateLibraryStructure(compiled, standardLibrary);
}

/** Find the entry with exactly this standardized geometry identifier. */
export function resolveStandardGeometry(standardLibrary, standardGeometryId) {
  if (!Array.isArray(standardLibrary?.entries)) return null;
  return standardLibrary.entries.find((entry) => entry?.standard_geometry_id === standardGeometryId) ?? null;
}

/** Find the deprecation record of a standardized geometry identifier. */
export function resolveDeprecation(standardLibrary, standardGeometryId) {
  if (!Array.isArray(standardLibrary?.deprecations)) return null;
  return standardLibrary.deprecations.find((d) => d?.standard_geometry_id === standardGeometryId) ?? null;
}

function isValidIsoDate(text) {
  const match = ISO_DATE_PATTERN.exec(text ?? "");
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Check the Standardized Geometry Library against the Generic Geometry
 * Library. Does not require the JSON Schema to have passed; malformed parts
 * are reported and skipped.
 * options.identifierRange: "production" (default) or "synthetic_test".
 * Returns { valid, errors: [{ code, path, message }] }.
 */
export function validateStandardGeometryLibrarySemantics(standardLibrary, library, options = {}) {
  const errors = [];
  const add = (code, where, message) => errors.push({ code, path: where, message: `${where}: ${message}` });
  const rangeName = options?.identifierRange ?? "production";
  const range = IDENTIFIER_RANGES[rangeName];
  if (!range) throw new TypeError(`identifierRange must be one of ${Object.keys(IDENTIFIER_RANGES).join(", ")}; got ${JSON.stringify(rangeName)}`);

  if (!isPlainObject(standardLibrary)) {
    add("standard_library_type", "/", "the Standardized Geometry Library must be a JSON object");
    return { valid: false, errors };
  }
  let declaredPattern = null;
  const patternText = standardLibrary.conventions?.standard_geometry_identifier_pattern;
  if (typeof patternText === "string") {
    try { declaredPattern = new RegExp(patternText, "u"); }
    catch { add("id_pattern", "/conventions/standard_geometry_identifier_pattern", "is not a valid regular expression"); }
  }
  if (!Array.isArray(standardLibrary.entries)) {
    add("entries_type", "/entries", "must be an array of standardized geometry entries");
    return { valid: false, errors };
  }

  const seenIds = new Map();
  const seenDesignations = new Map();
  standardLibrary.entries.forEach((entry, index) => {
    const where = `/entries/${index}`;
    if (!isPlainObject(entry)) { add("entry_type", where, "entry must be an object"); return; }
    const id = entry.standard_geometry_id;

    // Identity and identifier allocation.
    const idMatch = typeof id === "string" ? STANDARD_GEOMETRY_ID_PATTERN.exec(id) : null;
    if (!idMatch) {
      add("id_format", `${where}/standard_geometry_id`, `${JSON.stringify(id)} does not match ^GLOB-SGEO[0-9]{4}$`);
    } else {
      const number = Number(idMatch[1]);
      if (declaredPattern && !declaredPattern.test(id)) add("id_format", `${where}/standard_geometry_id`, "does not match conventions.standard_geometry_identifier_pattern");
      if (number === 0) add("id_prohibited", `${where}/standard_geometry_id`, `${id} is prohibited`);
      else if (number < range.first || number > range.last) {
        add("id_range", `${where}/standard_geometry_id`, rangeName === "production"
          ? `${id} is outside the production range GLOB-SGEO0001 to GLOB-SGEO8999; GLOB-SGEO9000 to GLOB-SGEO9999 is reserved for synthetic test fixtures`
          : `${id} is outside the synthetic test range GLOB-SGEO9000 to GLOB-SGEO9999`);
      }
    }
    if (seenIds.has(id)) add("duplicate_id", `${where}/standard_geometry_id`, `"${id}" is also used by /entries/${seenIds.get(id)}`);
    else seenIds.set(id, index);
    const designationKey = JSON.stringify(["issuing_organization", "standard_reference", "edition", "designation"]
      .map((k) => (typeof entry[k] === "string" ? entry[k].trim() : entry[k])));
    if (seenDesignations.has(designationKey)) add("duplicate_designation", where, `issuing organization, standard, edition, and designation duplicate /entries/${seenDesignations.get(designationKey)}`);
    else seenDesignations.set(designationKey, index);
    if (typeof entry.designation === "string" && PLACEHOLDER_DESIGNATIONS.has(normalizeDesignation(entry.designation))) {
      add("fallback_designation", `${where}/designation`, `"${entry.designation}" is a placeholder, not an identified external designation`);
    }
    if (!isPlainObject(entry.authoritative_reference)
        || typeof entry.authoritative_reference.citation !== "string"
        || entry.authoritative_reference.citation.trim() === "") {
      add("missing_authoritative_citation", `${where}/authoritative_reference/citation`, "a nonempty citation for the authoritative edition is required");
    }
    if (!LIFECYCLE_STATES.has(entry.status)) {
      add("lifecycle_status", `${where}/status`, `${JSON.stringify(entry.status)} is not one of draft, released, deprecated`);
    }

    // Exactly one compatible generic geometry type and version.
    const definition = resolveGeometryDefinition(library, entry.geometry_type_id, entry.geometry_type_version);
    if (!definition) {
      add("unresolved_geometry_type", `${where}/geometry_type_id`, `generic geometry ${JSON.stringify(entry.geometry_type_id)} version ${JSON.stringify(entry.geometry_type_version)} does not resolve in the Generic Geometry Library`);
      return;
    }
    const label = `${id} -> ${definition.name} (${definition.geometry_type_id} ${definition.version})`;

    // Nominal parameters: independent parameters of the generic definition only.
    const nominal = entry.nominal_parameters;
    if (!isPlainObject(nominal) || Object.keys(nominal).length === 0) {
      add("nominal_parameters_type", `${where}/nominal_parameters`, "must be a nonempty object of independent parameter values");
      return;
    }
    const definitions = new Map(definition.parameters.map((p) => [p.name, p]));
    const derivedNames = new Set((definition.derived_parameters ?? []).map((d) => d.name));
    const numericalValues = {};
    let wellTyped = true;
    for (const [name, value] of Object.entries(nominal)) {
      const pWhere = `${where}/nominal_parameters/${name}`;
      const parameter = definitions.get(name);
      if (!parameter) {
        wellTyped = false;
        if (derivedNames.has(name)) add("derived_parameter_supplied", pWhere, `${label}: "${name}" is a derived parameter and cannot be fixed by a standard`);
        else add("unknown_parameter", pWhere, `${label}: unknown parameter "${name}"`);
        continue;
      }
      if (!checkParameterValue(parameter, value, label, (code, message) => add(code, pWhere, message))) wellTyped = false;
      else if (isNumericalParameterType(parameter.type)) numericalValues[name] = value;
    }

    // Constraints and derived parameters fully determined by the nominal values.
    if (wellTyped) {
      const determined = (expression) => {
        try { return expressionIdentifiers(parseExpression(expression)).every((n) => Object.hasOwn(numericalValues, n)); }
        catch { return false; }
      };
      for (const constraint of definition.geometric_constraints ?? []) {
        if (!determined(constraint.left) || !determined(constraint.right)) continue;
        const text = `${constraint.left} ${constraint.operator} ${constraint.right}`;
        try {
          const left = evaluateExpression(parseExpression(constraint.left), numericalValues, constraint.left);
          const right = evaluateExpression(parseExpression(constraint.right), numericalValues, constraint.right);
          if (!compare(left, constraint.operator, right)) add("nominal_constraint_violation", `${where}/nominal_parameters`, `${label}: geometric constraint ${text} is violated by the nominal values (${left} ${constraint.operator} ${right} is false)`);
        } catch (error) {
          add("nominal_constraint_evaluation", `${where}/nominal_parameters`, `${label}: geometric constraint ${text} could not be evaluated: ${error.message}`);
        }
      }
      for (const parameter of definition.derived_parameters ?? []) {
        if (!determined(parameter.expression)) continue;
        try {
          const value = evaluateExpression(parseExpression(parameter.expression), numericalValues, parameter.expression);
          for (const message of boundViolations(value, parameter)) add("nominal_derived_bound_violation", `${where}/nominal_parameters`, `${label}: derived "${parameter.name}" = ${value} ${message}`);
        } catch (error) {
          add("nominal_derived_evaluation", `${where}/nominal_parameters`, `${label}: derived "${parameter.name}" could not be evaluated: ${error.message}`);
        }
      }
    }

    // Original dimensions: decimal strings with the written precision and units of
    // the source, each consistent with its numerical nominal parameter.
    const tracedParameters = new Set();
    if ("original_dimensions" in entry) {
      if (!Array.isArray(entry.original_dimensions)) {
        add("original_dimensions_type", `${where}/original_dimensions`, "must be an array");
      } else {
        entry.original_dimensions.forEach((dimension, i) => {
          const dWhere = `${where}/original_dimensions/${i}`;
          if (!isPlainObject(dimension)) { add("original_dimension_type", dWhere, "must be an object"); return; }
          const { parameter, original_value: value, original_unit: unit } = dimension;
          if (tracedParameters.has(parameter)) add("duplicate_original_dimension", `${dWhere}/parameter`, `"${parameter}" is listed more than once`);
          tracedParameters.add(parameter);
          let numeric = false;
          if (!Object.hasOwn(nominal, parameter)) add("original_dimension_unknown_parameter", `${dWhere}/parameter`, `"${parameter}" is not a nominal parameter of this entry`);
          else if (typeof nominal[parameter] !== "number") add("original_dimension_non_numeric", `${dWhere}/parameter`, `"${parameter}" is not a numerical nominal parameter`);
          else numeric = true;
          const valueOk = typeof value === "string" && DECIMAL_STRING_PATTERN.test(value);
          if (!valueOk) add("original_dimension_value", `${dWhere}/original_value`, `${JSON.stringify(value)} must be a decimal string that retains the written precision`);
          const unitOk = typeof unit === "string" && unit.trim() !== "";
          if (!unitOk) add("original_dimension_unit", `${dWhere}/original_unit`, "must name the unit as printed in the source");
          if ("source_locator" in dimension && (typeof dimension.source_locator !== "string" || dimension.source_locator.trim() === "")) {
            add("source_locator", `${dWhere}/source_locator`, "must be a nonempty string when present");
          }
          if ("canonical_rounding" in dimension) {
            const r = dimension.canonical_rounding;
            if (!isPlainObject(r) || !Number.isInteger(r.decimal_places) || r.decimal_places < 0 || typeof r.justification !== "string" || r.justification.trim() === "") {
              add("canonical_rounding_type", `${dWhere}/canonical_rounding`, "must give a nonnegative integer decimal_places and a justification");
            }
          }
          if (numeric && valueOk && unitOk) {
            const unitOfParameter = definitions.get(parameter)?.unit;
            for (const problem of checkOriginalDimensionConversion(dimension, nominal[parameter], unitOfParameter)) {
              add(problem.code, `${dWhere}/${problem.field}`, `${label}: "${parameter}": ${problem.message}`);
            }
          }
        });
      }
    }
    for (const name of Object.keys(numericalValues)) {
      if (!tracedParameters.has(name)) {
        add("missing_original_dimension", `${where}/original_dimensions`, `${label}: numeric nominal parameter "${name}" requires its original value and unit`);
      }
    }
    if (!Array.isArray(entry.approximations)) {
      add("approximations_type", `${where}/approximations`, "must be an array; use [] for an exact representation");
    }
  });

  // Deprecation records: administrative metadata kept apart from the definitions.
  const deprecations = standardLibrary.deprecations;
  if (deprecations !== undefined && !Array.isArray(deprecations)) {
    add("deprecations_type", "/deprecations", "must be an array of deprecation records");
  }
  const recorded = new Map();
  (Array.isArray(deprecations) ? deprecations : []).forEach((record, index) => {
    const where = `/deprecations/${index}`;
    if (!isPlainObject(record)) { add("deprecation_type", where, "deprecation record must be an object"); return; }
    const id = record.standard_geometry_id;
    if (recorded.has(id)) add("duplicate_deprecation", `${where}/standard_geometry_id`, `${id} already has the deprecation record /deprecations/${recorded.get(id)}`);
    else recorded.set(id, index);
    const entry = resolveStandardGeometry(standardLibrary, id);
    if (!entry) add("deprecation_unknown_entry", `${where}/standard_geometry_id`, `${JSON.stringify(id)} is not an entry of the library`);
    else if (entry.status !== "deprecated") add("deprecation_status_mismatch", `${where}/standard_geometry_id`, `${id} has status ${JSON.stringify(entry.status)}; only deprecated entries have deprecation records`);
    if (!isValidIsoDate(record.effective_date)) add("deprecation_date", `${where}/effective_date`, `${JSON.stringify(record.effective_date)} is not a valid YYYY-MM-DD date`);
    if (typeof record.reason !== "string" || record.reason.trim() === "") add("deprecation_reason", `${where}/reason`, "a reason is required");
    if ("replacement_standard_geometry_id" in record) {
      const replacementId = record.replacement_standard_geometry_id;
      const replacement = resolveStandardGeometry(standardLibrary, replacementId);
      if (replacementId === id) add("deprecation_self_replacement", `${where}/replacement_standard_geometry_id`, `${id} cannot replace itself`);
      else if (!replacement) add("deprecation_unknown_replacement", `${where}/replacement_standard_geometry_id`, `${JSON.stringify(replacementId)} is not an entry of the library`);
      else if (replacement.status !== "released") add("deprecation_replacement_not_released", `${where}/replacement_standard_geometry_id`, `${replacementId} has status ${JSON.stringify(replacement.status)}; a replacement must be a released entry`);
    }
  });
  standardLibrary.entries.forEach((entry, index) => {
    if (entry?.status === "deprecated" && !recorded.has(entry.standard_geometry_id)) {
      add("missing_deprecation_record", `/entries/${index}`, `deprecated entry ${entry.standard_geometry_id} has no deprecation record`);
    }
  });
  return { valid: errors.length === 0, errors };
}

/** Validate both shared libraries before accepting them as scientific dependencies. */
export async function validateGeometryLibraries(library, standardLibrary, options = {}) {
  const ajv = await loadAjv();
  if (ajv.unavailable) throw new Error(ajv.unavailable);
  const results = [
    validateLibraryStructure(compileLibrarySchema(ajv), library),
    validateStandardGeometryLibraryStructure(compileStandardGeometryLibrarySchema(ajv), standardLibrary),
  ];
  if (results.every(({ valid }) => valid)) {
    results.push(validateLibrarySemantics(library));
    if (results.at(-1).valid) results.push(validateStandardGeometryLibrarySemantics(standardLibrary, library, options));
  }
  return { valid: results.every(({ valid }) => valid), errors: results.flatMap(({ errors }) => errors) };
}

// --- Immutability of released definitions ------------------------------------

/** Deterministic serialization with sorted object keys, for exact comparison. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isPlainObject(value)) return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  return JSON.stringify(value);
}

/** Properties of two entries that differ, ignoring status. */
function changedDefinitionProperties(expected, current) {
  const keys = new Set([...Object.keys(expected), ...Object.keys(current)]);
  keys.delete("status");
  return [...keys].filter((k) => canonicalJson(expected[k]) !== canonicalJson(current[k])).sort();
}

/**
 * Enforce immutability of released entries against a snapshot of released
 * definitions in which every entry is recorded with status released. The
 * library must still contain each one with every property identical, except
 * that status may be released or deprecated. Every released or deprecated
 * library entry must appear in the snapshot.
 * Returns { valid, errors: [{ code, path, message }] }.
 */
export function checkReleasedEntryImmutability(standardLibrary, releasedSnapshot) {
  const errors = [];
  const add = (code, where, message) => errors.push({ code, path: where, message: `${where}: ${message}` });
  const snapshotEntries = Array.isArray(releasedSnapshot?.entries) ? releasedSnapshot.entries : [];
  const snapshotIds = new Set();
  snapshotEntries.forEach((expected, index) => {
    const where = `/snapshot/entries/${index}`;
    if (!isPlainObject(expected)) { add("snapshot_entry_type", where, "snapshot entry must be an object"); return; }
    const id = expected.standard_geometry_id;
    snapshotIds.add(id);
    if (expected.status !== "released") add("snapshot_status", where, `snapshot entry ${id} must record its released definition with status "released"`);
    const current = resolveStandardGeometry(standardLibrary, id);
    if (!current) { add("released_entry_removed", where, `released entry ${id} is missing from the Standardized Geometry Library`); return; }
    if (current.status !== "released" && current.status !== "deprecated") {
      add("released_entry_status", where, `released entry ${id} has status ${JSON.stringify(current.status)}; only released or deprecated is permitted`);
    }
    const changed = changedDefinitionProperties(expected, current);
    if (changed.length) add("released_entry_modified", where, `released entry ${id} changed: ${changed.join(", ")}`);
  });
  (Array.isArray(standardLibrary?.entries) ? standardLibrary.entries : []).forEach((entry, index) => {
    if ((entry?.status === "released" || entry?.status === "deprecated") && !snapshotIds.has(entry.standard_geometry_id)) {
      add("unrecorded_release", `/entries/${index}`, `${entry.standard_geometry_id} has status ${entry.status} but its released definition is not recorded in the snapshot`);
    }
  });
  return { valid: errors.length === 0, errors };
}

/**
 * Compare the working library with a release baseline: the library as it was
 * at a protected historical revision (see readReleaseBaseline). A baseline of
 * null means that the library did not exist at that revision (zero released
 * definitions).
 *
 * For every baseline entry with status released or deprecated, the working
 * library must contain an entry with the same identifier and every property
 * except status identical, which also detects identifier reassignment. Status
 * may stay released, change from released to deprecated, or stay deprecated.
 * A working entry that is deprecated must have been released or deprecated in
 * the baseline. Newly released entries are reported, not rejected: a release
 * is a governance act that is reviewed when the change is approved.
 * Returns { valid, errors, baseline_released, newly_released, newly_deprecated }.
 */
export function compareWithReleaseBaseline(standardLibrary, baselineLibrary) {
  const errors = [];
  const add = (code, where, message) => errors.push({ code, path: where, message: `${where}: ${message}` });
  const baselineEntries = Array.isArray(baselineLibrary?.entries) ? baselineLibrary.entries : [];
  const protectedIds = new Map();
  for (const expected of baselineEntries) {
    if (!isPlainObject(expected) || (expected.status !== "released" && expected.status !== "deprecated")) continue;
    const id = expected.standard_geometry_id;
    protectedIds.set(id, expected.status);
    const where = `/entries/${id}`;
    const current = resolveStandardGeometry(standardLibrary, id);
    if (!current) { add("released_entry_removed", where, `${expected.status} entry ${id} of the release baseline is missing`); continue; }
    const allowed = expected.status === "released" ? ["released", "deprecated"] : ["deprecated"];
    if (!allowed.includes(current.status)) {
      add("released_entry_status", where, `${id} was ${expected.status} in the release baseline; status ${JSON.stringify(current.status)} is not permitted (allowed: ${allowed.join(", ")})`);
    }
    const changed = changedDefinitionProperties(expected, current);
    if (changed.length) add("released_entry_modified", where, `${id} differs from its released definition in: ${changed.join(", ")}`);
  }
  const newlyReleased = [];
  const newlyDeprecated = [];
  for (const entry of Array.isArray(standardLibrary?.entries) ? standardLibrary.entries : []) {
    const id = entry?.standard_geometry_id;
    if (entry?.status === "released" && !protectedIds.has(id)) newlyReleased.push(id);
    if (entry?.status === "deprecated") {
      if (!protectedIds.has(id)) add("deprecation_without_release", `/entries/${id}`, `${id} is deprecated but was not released in the release baseline`);
      else if (protectedIds.get(id) === "released") newlyDeprecated.push(id);
    }
  }
  return { valid: errors.length === 0, errors, baseline_released: protectedIds.size, newly_released: newlyReleased, newly_deprecated: newlyDeprecated };
}

/** Allocate after the highest ID in authoritative history, retaining reservations for removed drafts. */
export function validateStandardGeometryAllocations(standardLibrary, baseline) {
  const previous = new Set((baseline.library?.entries ?? []).map((entry) => entry.standard_geometry_id));
  const allocated = new Set(baseline.allocatedIds);
  const numberOf = (id) => Number(STANDARD_GEOMETRY_ID_PATTERN.exec(id)?.[1]);
  let next = Math.max(0, ...[...allocated].map(numberOf)) + 1;
  const entries = Array.isArray(standardLibrary?.entries) ? standardLibrary.entries : [];
  const proposed = new Set(entries.map((entry) => entry?.standard_geometry_id));
  const additions = [...proposed].filter((id) => {
    const number = numberOf(id);
    return number >= IDENTIFIER_RANGES.production.first && number <= IDENTIFIER_RANGES.production.last && !previous.has(id);
  }).sort();
  const errors = [];
  for (const id of additions) {
    const expected = `GLOB-SGEO${String(next).padStart(4, "0")}`;
    if (allocated.has(id)) {
      errors.push({ code: "reserved_standard_geometry_id", message: `${id} was previously assigned and remains reserved` });
    } else if (numberOf(id) !== next) {
      errors.push({ code: "nonsequential_standard_geometry_id", message: `${id} skips the next available production identifier ${expected}` });
    } else {
      next++;
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Read the Standardized Geometry Library at a Git revision and its first-parent
 * allocation history. If authoritativeRef is supplied, ref must identify that
 * same commit. An absent library is an initial baseline only if it never existed.
 */
export function readReleaseBaseline({ ref, authoritativeRef, root = REPOSITORY_ROOT, file } = {}) {
  const unavailable = (reason) => ({ status: "unavailable", ref, reason });
  if (typeof ref !== "string" || ref.trim() === "" || ref.startsWith("-")) {
    return unavailable("no release baseline revision was given");
  }
  const git = (...args) => spawnSync("git", ["--no-replace-objects", "-C", root, ...args], { encoding: "utf8" });
  const prefix = git("rev-parse", "--show-prefix");
  if (prefix.status !== 0) return unavailable(`${root} is not a Git checkout or Git is unavailable`);
  const currentFile = file ?? "libraries/geometry/standard_geometry_library.json";
  const withinRoot = path.relative(path.resolve(root), path.resolve(root, currentFile));
  if (withinRoot === "" || withinRoot.startsWith("..") || path.isAbsolute(withinRoot)) return unavailable(`${currentFile} is outside the repository`);
  const repositoryPrefix = prefix.stdout.trim();
  const currentPath = repositoryPrefix + withinRoot.split(path.sep).join("/");
  const legacyFile = "standard_geometry_library.json";
  const historyPaths = file === undefined ? [withinRoot, legacyFile] : [withinRoot];
  const treePaths = historyPaths.map((name) => repositoryPrefix + name.split(path.sep).join("/"));
  const resolveCommit = (revision) => git("rev-parse", "--verify", "--quiet", "--end-of-options", `${revision}^{commit}`);
  const commit = resolveCommit(ref);
  if (commit.status !== 0) return unavailable(`revision ${JSON.stringify(ref)} cannot be resolved; fetch it first`);
  const sha = commit.stdout.trim();
  if (authoritativeRef) {
    const authoritative = resolveCommit(authoritativeRef);
    if (authoritative.status !== 0) return unavailable(`authoritative revision ${authoritativeRef} is unavailable`);
    if (authoritative.stdout.trim() !== sha) return unavailable(`${ref} does not match the authoritative revision ${authoritativeRef}`);
  }
  const shallow = git("rev-parse", "--is-shallow-repository");
  if (shallow.status !== 0 || shallow.stdout.trim() !== "false") return unavailable("complete Git history is required for the baseline");
  const history = git("log", "--first-parent", "--format=%H", sha, "--", ...historyPaths);
  if (history.status !== 0) return unavailable(`could not read history of ${currentPath} at ${sha}`);

  const allocated = new Set();
  let library;
  let migrated = file !== undefined;
  const revisions = history.stdout.trim().split(/\s+/).filter(Boolean).reverse();
  for (const revision of revisions) {
    // At the relocation commit, both paths change but the catalog has one snapshot.
    const tree = git("ls-tree", "--full-tree", "--name-only", revision, "--", ...treePaths);
    const present = new Set(tree.stdout.trim().split("\n"));
    if (tree.status !== 0) return unavailable(`could not inspect the library paths at ${revision}`);
    migrated ||= present.has(currentPath);
    const relative = migrated ? currentPath : repositoryPrefix + legacyFile;
    if (!present.has(relative)) return unavailable(`could not read ${relative} at ${revision}`);
    const shown = git("show", `${revision}:${relative}`);
    if (shown.status !== 0) return unavailable(`could not read ${relative} at ${revision}`);
    let snapshot;
    try {
      snapshot = JSON.parse(shown.stdout);
    } catch (error) {
      return unavailable(`${relative} at ${revision} is not valid JSON: ${error.message}`);
    }
    if (!Array.isArray(snapshot?.entries) || snapshot.entries.some((entry) => {
      if (!isPlainObject(entry) || !LIFECYCLE_STATES.has(entry.status)) return true;
      const id = STANDARD_GEOMETRY_ID_PATTERN.exec(entry.standard_geometry_id);
      if (!id || Number(id[1]) === 0) return true;
      return authoritativeRef && Number(id[1]) > IDENTIFIER_RANGES.production.last;
    })) {
      return unavailable(`${relative} at ${revision} has invalid entries`);
    }
    const comparison = compareWithReleaseBaseline(snapshot, library);
    if (!comparison.valid) return unavailable(`${relative} at ${revision}: ${comparison.errors[0].message}`);
    const previousIds = new Set((library?.entries ?? []).map((entry) => entry.standard_geometry_id));
    for (const { standard_geometry_id: id } of snapshot.entries) {
      if (allocated.has(id) && !previousIds.has(id)) return unavailable(`${relative} at ${revision} reuses reserved identifier ${id}`);
    }
    for (const { standard_geometry_id: id } of snapshot.entries) allocated.add(id);
    library = snapshot;
  }
  // If the path has never appeared, there is no initial catalog to protect.
  const tree = git("ls-tree", "--full-tree", "--name-only", sha, "--", ...treePaths);
  const effectivePath = migrated ? currentPath : repositoryPrefix + legacyFile;
  if (tree.status !== 0 || tree.stdout.trim().split("\n").includes(effectivePath) !== Boolean(library)) {
    return unavailable(`cannot establish the state of ${effectivePath} at ${sha}`);
  }
  return { status: library ? "found" : "absent", ref, commit: sha, library, allocatedIds: [...allocated] };
}

// --- Record validation ----------------------------------------------------------

/**
 * Validate the geometry content of one geometry record: geometry_type_id,
 * geometry_type_version, the optional standard_geometry reference, and the
 * complete parameters object.
 *
 * options.context is required: "new_submission", "historical_dataset", or
 * "draft_preview".
 *
 * Without standard_geometry, the parameters are validated against the generic
 * definition only. With standard_geometry:
 *   - the entry must exist in the Standardized Geometry Library;
 *   - lifecycle, by context:
 *       draft       rejected, rejected, accepted (draft_preview only)
 *       released    accepted in every context
 *       deprecated  rejected for new_submission; accepted with a warning otherwise
 *   - the entry must reference the same generic type and version;
 *   - every nominal parameter fixed by the standard must appear in parameters
 *     with exactly the standard value (strict equality, no tolerance).
 * The complete parameters object, including contributor-defined parameters,
 * is then validated against the generic definition. The same geometric checks
 * apply in every context. Nothing is inserted into or changed in the record,
 * and no entry status is changed.
 *
 * Assumes the library has passed validateStandardGeometryLibrarySemantics.
 * Returns { valid, errors, warnings, context, resolved_parameters, derived_parameters,
 *           standard_geometry_entry, standard_defined_parameters, contributor_parameters }.
 */
export function validateGeometryRecordSemantics(library, standardLibrary, record, options = {}) {
  const context = options?.context;
  if (!CONTEXT_VALUES.has(context)) {
    throw new TypeError(`validateGeometryRecordSemantics requires options.context to be one of ${[...CONTEXT_VALUES].join(", ")}; got ${JSON.stringify(context)}`);
  }
  const errors = [];
  const warnings = [];
  const add = (code, message, extra = {}) => errors.push({ code, message, ...extra });
  const typeId = record?.geometry_type_id;
  const typeVersion = record?.geometry_type_version;
  const parameters = record?.parameters;
  let entry = null;

  if (isPlainObject(record) && Object.hasOwn(record, "standard_geometry")) {
    const id = record.standard_geometry;
    entry = resolveStandardGeometry(standardLibrary, id);
    if (!entry) {
      add("unknown_standard_geometry", `standard_geometry ${JSON.stringify(id)} is not an entry of the Standardized Geometry Library`);
    } else {
      const decision = LIFECYCLE_POLICY[entry.status]?.[context];
      if (decision === undefined) {
        add("standard_geometry_status", `standard_geometry ${id} has unsupported lifecycle status ${JSON.stringify(entry.status)}`);
      } else if (entry.status === "draft" && decision === "reject") {
        add("draft_standard_geometry", `standard_geometry ${id} is a draft entry under development or review; it can be referenced only in draft_preview validation, never by a submitted or published dataset`);
      } else if (entry.status === "deprecated") {
        const deprecation = resolveDeprecation(standardLibrary, id);
        const detail = deprecation
          ? ` (effective ${deprecation.effective_date}: ${deprecation.reason}${deprecation.replacement_standard_geometry_id ? `; replacement ${deprecation.replacement_standard_geometry_id}` : ""})`
          : "";
        if (decision === "reject") add("deprecated_standard_geometry", `standard_geometry ${id} is deprecated and cannot be selected for a new submission${detail}`);
        else warnings.push({ code: "deprecated_standard_geometry", message: `standard_geometry ${id} is deprecated${detail}`, ...(deprecation?.replacement_standard_geometry_id ? { replacement: deprecation.replacement_standard_geometry_id } : {}) });
      }
      if (entry.geometry_type_id !== typeId) {
        add("standard_geometry_type_mismatch", `standard_geometry ${id} is defined for generic geometry ${entry.geometry_type_id}, not ${JSON.stringify(typeId)}`);
      } else if (entry.geometry_type_version !== typeVersion) {
        add("standard_geometry_version_mismatch", `standard_geometry ${id} is defined for ${entry.geometry_type_id} version ${entry.geometry_type_version}, not ${JSON.stringify(typeVersion)}`);
      }
      if (isPlainObject(parameters) && isPlainObject(entry.nominal_parameters)) {
        for (const [name, nominalValue] of Object.entries(entry.nominal_parameters)) {
          if (!Object.hasOwn(parameters, name)) {
            add("missing_standard_parameter", `standard_geometry ${id} fixes "${name}" = ${JSON.stringify(nominalValue)}; this value must be included in parameters`, { parameter: name });
          } else if (parameters[name] !== nominalValue) {
            add("standard_parameter_mismatch", `standard_geometry ${id} fixes "${name}" = ${JSON.stringify(nominalValue)}; parameters gives ${JSON.stringify(parameters[name])}`, { parameter: name });
          }
        }
      }
    }
  }

  const generic = validateGeometryInstance(library, typeId, typeVersion, parameters);
  errors.push(...generic.errors);
  const fixed = entry && isPlainObject(entry.nominal_parameters) ? Object.keys(entry.nominal_parameters) : [];
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    context,
    resolved_parameters: generic.resolved_parameters,
    derived_parameters: generic.derived_parameters,
    standard_geometry_entry: entry,
    standard_defined_parameters: fixed,
    contributor_parameters: isPlainObject(parameters) ? Object.keys(parameters).filter((n) => !fixed.includes(n)) : [],
  };
}

export function readJson(relative, root = REPOSITORY_ROOT) {
  return JSON.parse(readFileSync(path.join(root, relative), "utf8"));
}
