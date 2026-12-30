// CIVITA-wide Physical Quantities Library (CIVITA-ADR-EDB-0023, DAT-D05 and DAT-D14; Workstream 08, Task 08.10).
//
// Dependency-free scientific consistency checks of the library and dimensional utilities shared by CIVITA interfaces
// (civita-schema CI, Experimental Database validators and the CIVITA Browser). Structural validation against
// libraries/physical_quantities/physical_quantities.schema.json is performed separately with a JSON Schema validator.
// The module never modifies a library and never infers dimensions, categories or definitions.

/** The seven ISQ base quantities (ISO 80000-1), in the order of the dimensional definition. */
export const ISQ_BASE_QUANTITIES = Object.freeze([
  "length", "mass", "time", "electric_current", "thermodynamic_temperature", "amount_of_substance", "luminous_intensity",
]);
export const CANONICAL_IDENTIFIER = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
export const LIBRARY_PATH = "libraries/physical_quantities/physical_quantities.json";
export const CATEGORIES_PATH = "libraries/physical_quantities/physical_quantity_categories.json";
export const SCHEMA_PATH = "libraries/physical_quantities/physical_quantities.schema.json";
const ENTRY_KEYS = Object.freeze(["term", "definition", "dimension", "category", "aliases", "notes", "broader_quantity"]);
const CATEGORY_KEYS = Object.freeze(["term", "definition"]);

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && value.trim() !== "" && value === value.trim();

/** True when value is a complete ISQ dimensional definition with integer or half-integer exponents. */
export function isDimension(value) {
  return isObject(value) && Object.keys(value).length === ISQ_BASE_QUANTITIES.length
    && ISQ_BASE_QUANTITIES.every((name) => Number.isFinite(value[name]) && Number.isInteger(value[name] * 2));
}

/** Product of a dimension with a rational power: dimension^power. */
export function raiseDimension(dimension, power) {
  return Object.fromEntries(ISQ_BASE_QUANTITIES.map((name) => [name, dimension[name] * power + 0]));
}

export const DIMENSION_ONE = Object.freeze(Object.fromEntries(ISQ_BASE_QUANTITIES.map((name) => [name, 0])));

export function equalDimensions(a, b) {
  return ISQ_BASE_QUANTITIES.every((name) => a[name] === b[name]);
}

/** Conventional dimension symbols, for display only: L, M, T, I, Θ, N, J. */
const SYMBOLS = { length: "L", mass: "M", time: "T", electric_current: "I", thermodynamic_temperature: "Θ",
  amount_of_substance: "N", luminous_intensity: "J" };
export function formatDimension(dimension) {
  const parts = ISQ_BASE_QUANTITIES.filter((name) => dimension[name] !== 0)
    .map((name) => (dimension[name] === 1 ? SYMBOLS[name] : `${SYMBOLS[name]}^${dimension[name]}`));
  return parts.length ? parts.join(" ") : "1";
}

/** Terms of the categories vocabulary, or issues when it is malformed. */
export function checkCategories(vocabulary) {
  const issues = [];
  const terms = [];
  if (!isObject(vocabulary) || vocabulary.vocabulary_name !== "physical_quantity_categories" || vocabulary.field_name !== "category"
    || !Array.isArray(vocabulary.entries)) {
    issues.push({ path: "categories", message: "must be the physical_quantity_categories vocabulary with an entries array" });
    return { issues, terms };
  }
  vocabulary.entries.forEach((entry, index) => {
    const at = `categories/entries/${index}`;
    if (!isObject(entry) || Object.keys(entry).some((key) => !CATEGORY_KEYS.includes(key))) {
      issues.push({ path: at, message: `must be an object with ${CATEGORY_KEYS.join(" and ")}` });
      return;
    }
    if (typeof entry.term !== "string" || !CANONICAL_IDENTIFIER.test(entry.term)) issues.push({ path: `${at}/term`, message: "must be a canonical identifier" });
    else if (terms.includes(entry.term)) issues.push({ path: `${at}/term`, message: `${entry.term} is duplicated` });
    else terms.push(entry.term);
    if (!isText(entry.definition)) issues.push({ path: `${at}/definition`, message: "must be a nonempty scientific definition" });
  });
  return { issues, terms };
}

/**
 * Scientific consistency of the library beyond its JSON Schema: unique canonical identifiers, complete dimensional
 * definitions, admissible categories, resolvable and acyclic broader-quantity references, and aliases that are
 * neither duplicated nor identical to an identifier. Returns a list of { path, message } issues.
 */
export function checkPhysicalQuantitiesLibrary(library, categoriesVocabulary) {
  const { issues, terms: categories } = checkCategories(categoriesVocabulary);
  if (!isObject(library) || !Array.isArray(library.entries)) {
    issues.push({ path: "entries", message: "must be an array" });
    return issues;
  }
  if (library.metadata?.version !== "1.0.0" || library.metadata?.status !== "draft") {
    issues.push({ path: "metadata", message: "must remain version 1.0.0, status draft (CIVITA-ADR-0004)" });
  }
  const terms = new Map();
  library.entries.forEach((entry, index) => {
    const at = `entries/${index}`;
    if (!isObject(entry)) return issues.push({ path: at, message: "must be an object" });
    for (const key of Object.keys(entry)) if (!ENTRY_KEYS.includes(key)) issues.push({ path: `${at}/${key}`, message: "is not an admissible entry property" });
    if (typeof entry.term !== "string" || !CANONICAL_IDENTIFIER.test(entry.term)) {
      return issues.push({ path: `${at}/term`, message: "must be a lowercase underscore-separated canonical identifier" });
    }
    if (terms.has(entry.term)) issues.push({ path: `${at}/term`, message: `${entry.term} is duplicated` });
    terms.set(entry.term, entry);
    if (!isText(entry.definition)) issues.push({ path: `${at}/definition`, message: "must be a nonempty scientific definition" });
    if (!isDimension(entry.dimension)) issues.push({ path: `${at}/dimension`, message: "must state integer or half-integer exponents of the seven ISQ base quantities" });
    if (!categories.includes(entry.category)) issues.push({ path: `${at}/category`, message: `${entry.category} is not an adopted category` });
  });
  const aliases = new Map();
  library.entries.forEach((entry, index) => {
    if (!isObject(entry) || !terms.has(entry.term)) return;
    for (const alias of entry.aliases ?? []) {
      if (terms.has(alias)) issues.push({ path: `entries/${index}/aliases`, message: `${alias} is an identifier, not an alias` });
      else if (aliases.has(alias) && aliases.get(alias) !== entry.term) issues.push({ path: `entries/${index}/aliases`, message: `${alias} is an alias of ${aliases.get(alias)}` });
      aliases.set(alias, entry.term);
    }
    if (entry.broader_quantity === undefined) return;
    if (entry.broader_quantity === entry.term) return issues.push({ path: `entries/${index}/broader_quantity`, message: "must not reference the entry itself" });
    if (!terms.has(entry.broader_quantity)) return issues.push({ path: `entries/${index}/broader_quantity`, message: `${entry.broader_quantity} is not an entry` });
    const seen = new Set([entry.term]);
    for (let next = entry.broader_quantity; next !== undefined; next = terms.get(next)?.broader_quantity) {
      if (seen.has(next)) { issues.push({ path: `entries/${index}/broader_quantity`, message: "broader_quantity references form a cycle" }); break; }
      seen.add(next);
    }
  });
  return issues;
}

/**
 * Lookup used by entity validators: returns { status, entry } for a quantity identifier. status is "adopted" when
 * the identifier is an entry, "unknown" when it is not, and "unavailable" when no library was supplied, so that
 * callers can classify a check as passed, failed or not evaluated without assuming dimensions.
 */
export function createPhysicalQuantityLookup(library) {
  if (!isObject(library) || !Array.isArray(library.entries)) return () => ({ status: "unavailable" });
  const entries = new Map(library.entries.filter(isObject).map((entry) => [entry.term, entry]));
  return (term) => (entries.has(term) ? { status: "adopted", entry: entries.get(term) } : { status: "unknown" });
}
