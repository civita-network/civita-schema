# Geometry Library and Geometry Standards

## Geometry library

[Propose a generic geometry through a reviewed GitHub pull request](../../CONTRIBUTING.md).

The [CIVITA Geometry Library](geometry_library.json) is the shared registry of geometry types, their parametrizations, and their local coordinate systems. Each geometry instance records its local identifier and parameter values together with the global `geometry_type_id` and `geometry_type_version` that define their meaning.

The authoritative [reference figures](figures/) are maintained with the JSON definitions. Resolve the library and its repository-relative figure paths at the same immutable commit or release. Update the JSON and figure together when a geometry changes. Draft definitions can be corrected at their existing versions before the first release. A change to the interpretation of a released geometry requires a new geometry type version.

`metadata.version` identifies the library specification as a whole. The root-level `version` mirrors it for compatibility. Each geometry type retains its independent version, which identifies the definition used by existing instances.

The figures in `civita-documentation` are legacy copies. Stage 2 will synchronize them from the common library and generate the corresponding LaTeX from a pinned revision.

### Derived parameters and geometric constraints

A geometry definition's `parameters` array lists the independent inputs supplied by an instance. Resolve the geometry by `geometry_type_id` and `geometry_type_version`. Independent numerical parameters use `number` or `integer`. Both support the same inclusive and exclusive numerical bounds, including fractional limits. An `integer` value or default must be a finite integer within the bounds, with no rounding or coercion. An integer definition must admit at least one integer. A categorical parameter uses `string` and requires an `enum`. Use the declared `default` when an optional parameter is omitted. Apply any `geometric_constraints` and calculate `derived_parameters` from the inputs. Each derived parameter has type `number` and may declare its own bounds.

Every numerical independent or derived parameter requires an explicit `unit`. Use `"1"` for a dimensionless quantity such as a count or ratio. The spellings `"none"`, `"-"`, `"unitless"`, `"dimensionless"`, and the empty string are invalid. Lengths use `mm` and angles use explicit angular units. Categorical parameters omit `unit`.

Derived values, constraint sides, and profile coordinate expressions accept finite decimal literals matching `[0-9]+(\.[0-9]+)?`, names of `number` and `integer` independent parameters in the same definition, parentheses, and the binary operators `+`, `-`, `*`, and `/`. Examples include `12`, `12.5`, `0.5 * notch_width`, and `0.5 * (length - 2 * dogbone_head_length)`. Spaces between tokens are allowed. Leading or trailing decimal points, scientific notation, unary signs, exponentiation, function calls, and references to derived or categorical parameters are rejected. Use a scientifically equivalent parametrization when the grammar cannot express the original relation.

Evaluate parentheses first, then multiplication and division, then addition and subtraction. Operators at the same precedence group from left to right. Constraint entries compare the `left` and `right` expressions using `>`, `>=`, `<`, or `<=`. Equality at the boundary satisfies `>=` and `<=`. Division by zero and nonfinite results fail validation.

The library specifies these rules. [`scripts/geometry_library_validation.mjs`](../../scripts/geometry_library_validation.mjs) provides a reference implementation that applications can reuse or follow.

### Validation

The library is validated in three layers:

1. **Structural.** [`geometry_library.schema.json`](geometry_library.schema.json) (JSON Schema Draft 2020-12) defines library metadata, geometry definitions, parameters, constraint operators, and reference-system fields, including the structured `profile_convention`. It imports [`metadata.schema.json`](../../metadata.schema.json) and fixes metadata `type` to `library`. Use additional prose fields ending in `_convention` for geometry-specific reference-system conventions, such as `stacking_convention` for repeated entities.
2. **Semantic.** Relationships that JSON Schema cannot express are checked by the validator:
   - each `geometries` key matches its `name`, and identifiers and names are unique;
   - parameter names are unique, and derived names do not repeat independent ones;
   - numerical bounds admit a value of the declared type, and each `default` matches its type, lies in its `enum` or bounds, and appears only on optional parameters;
   - every expression parses and references only numerical independent parameters;
   - profile vertices and the extrusion axis match the declared plane.
3. **Figures.** The validator checks that each geometry's SVG, PDF, and TikZ source, and the shared TikZ style, exist inside the repository and are nonempty. File locations follow `tikz_implementation` in the figure design standard.

Run the validator and tests from the repository root with Node.js 24 LTS:

```bash
npm ci
npm run validate:geometry
npm run test:geometry
```

The lockfile pins the development dependencies [Ajv](https://ajv.js.org/) and `ajv-formats`. The standard command runs in strict mode and requires JSON parsing, structural validation with format checks, semantic validation, and figure-reference validation to pass. A failed or unavailable stage yields exit status 1. The test suite requires both locally resolvable dependencies and always runs the structural cases. GitHub Actions runs the same commands for relevant changes pushed to `main` or proposed in pull requests targeting `main`, and supports manual runs.

`validateGeometryInstance(library, geometry_type_id, geometry_type_version, parameters)` validates one instance against the exact resolved definition. It rejects unresolved types or versions, missing required parameters, unknown or derived parameter names, wrong types, nonfinite numbers, out-of-bounds values, and values outside an `enum`. It then evaluates the geometric constraints, calculates the derived parameters, and checks their bounds. It returns `valid`, `errors`, `resolved_parameters` (submitted values plus the defaults of omitted optional parameters, such as `transition_type: "curved_transition"` for a dogbone), and `derived_parameters`. Defaults are not inserted into the submitted record. All rules are read from the library entry, so new geometry types that follow these conventions need no code changes.

The validator does not prove that a geometry's constraints can be satisfied together. Division by an expression that evaluates to zero is detected for specific instances. The validator checks that the prose in `validation_conventions` and `global_conventions` is present.

#### Candidate validation without figure files

`validateGeometryResources` runs structural and semantic validation of the Geometry Library and the Geometry Standards vocabulary. It uses `geometry_library.json`, `geometry_standards.json`, their schemas, `metadata.schema.json`, `scripts/geometry_library_validation.mjs`, `scripts/geometry_standards_validation.mjs`, and the dependencies in `package.json` and `package-lock.json`. With Node.js 24 LTS, run `npm ci` in the package root. To validate a standalone candidate `geometry.json`, add it to the library in memory using the command below. `geometry.json` may be anywhere on disk.

```bash
node --input-type=module - /path/to/geometry.json <<'JS'
import { readFileSync } from "node:fs";
import { readJson } from "./scripts/geometry_library_validation.mjs";
import { readGeometryStandards, validateGeometryResources } from "./scripts/geometry_standards_validation.mjs";

const candidate = JSON.parse(readFileSync(process.argv[2], "utf8"));
const library = readJson("libraries/geometry/geometry_library.json");
if (Object.hasOwn(library.geometries, candidate.name)) {
  throw new Error(`Candidate name already exists: ${candidate.name}`);
}
library.geometries = { ...library.geometries, [candidate.name]: candidate };
const result = await validateGeometryResources(library, readGeometryStandards().standards);
for (const { message } of result.errors) console.error(message);
process.exitCode = result.valid ? 0 : 1;
JS
```

This command validates the candidate's figure path field structurally. Figure-file verification is a separate check that requires `geometry_figure_design_standard.json`, the referenced SVGs, companion PDFs and TikZ sources, and the shared TikZ style. The full `npm run validate:geometry` command invokes `scripts/validate_geometry_library.mjs`. Candidate validation is part of scientific review. Scientific approval remains a maintainer decision.

Vetted working group members submit candidate Geometry packages to the [private unified contribution archive](https://github.com/civita-network/civita-contributions). See [candidate submission guidance](../../CONTRIBUTING.md). Administrative archival is followed by separate scientific review and approval before any authoritative Geometry Library integration.

#### Scientific regression snapshot

The tests compare the eight approved definitions with [`tests/fixtures/geometry_library_reference.json`](../../tests/fixtures/geometry_library_reference.json). Routine validation must never update this snapshot automatically. A proposed change to an approved definition requires scientific review. After approval, the snapshot may be deliberately updated under the existing CIVITA geometry-type versioning rules. The library-wide version identifies the specification as a whole and is managed separately. Published interpretations must remain reproducible from the immutable commits or releases that contain the corresponding definitions and figures.

## Geometry Standards vocabulary

<a id="standardized-geometry-library"></a>

[`geometry_standards.json`](geometry_standards.json) is the global controlled vocabulary of externally standardized geometries (CIVITA-ADR-EDB-0013). It replaces the former Standardized Geometry Library, which never contained an approved entry and was removed. The ADR records which decisions of CIVITA-ADR-EDB-0001 it supersedes. Earlier revisions remain in the Git history.

### Generic and standard geometries

- A **generic geometry** is a type of the [Geometry Library](geometry_library.json), such as `i_section_prism`. It defines the independent parameters, canonical units, coordinate system, constraints, and derived parameters. In **generic mode** the contributor supplies every independent parameter.
- A **standard geometry** is one designation of an external standard or catalog, such as the AASHTO Type IV beam. It is a vocabulary term and defines no new parameters. Each term references exactly one generic geometry type and version. It determines every parameter of that geometry except its `contributor_parameters`. In **standard mode** the contributor selects the term and supplies only those parameters.

A standard-defined value cannot be overridden while the record claims the standard. A geometry that differs from the standard in any dimension is recorded in generic mode without `standard_geometry`. Generic mode is always available.

### Information hierarchy

The vocabulary holds information at three levels. Each fact is recorded once, at the most general level where it is true.

| Level | Property | Holds |
| --- | --- | --- |
| General vocabulary | `metadata`, `conventions` | Resource metadata and conventions that apply to every entry, whatever its source, country, original units, generic geometry, or approximation method: term naming, editions, the generic geometry reference, acquisition modes, the canonical record, units, original dimensions, expressions, mappings, representation, precision, source conditions, published properties, and scope. |
| Authoritative source | `sources` | One record per source edition, shared by the entries that cite it: designation organization, publisher, reference, edition, locator, URL, retrieval date, file checksum, notes, and the `verification_references` used to verify that source. |
| Standard designation | `entries` | The term and everything specific to one designation: its generic geometry, representation, original dimensions with their units and locators, mappings, the formula of each equivalence method it uses, rounding, contributor parameters, published properties, and limitations. |

The general level fixes no original unit and no approximation method. Each original dimension declares its own unit, and each equivalence mapping describes its method. A new source, unit, generic geometry, or approved method is therefore added to the source or entry level, to the validator's conversion table, or to the mapping enumeration of the schema. The general conventions do not change. The Geometry Library remains the only definition of the generic parametrization; entries do not repeat it.

### Entries

Each entry is keyed by its term. Terms are lowercase words joined by underscores. They contain no numeric identifier.

| Property | Meaning |
| --- | --- |
| `designation`, `description` | The designation as published, and a short description. |
| `source_id` | The source edition in `sources`, with the designation organization, publisher, reference, edition, locator, URL, retrieval date, file checksum, notes, and verification references. |
| `geometry_type_id`, `geometry_type_version` | The single generic geometry, which must resolve in the Geometry Library. |
| `representation` | `exact` when every standard parameter is a direct, exactly converted source dimension and the source conditions show that the generic geometry reproduces the published geometry. `approximate` when at least one parameter is determined by an equivalence mapping; the limitations state what is preserved. |
| `original_dimensions` | The published dimensions as decimal strings with the source's precision, each with its `unit`, a description, and a source locator. |
| `source_conditions` | Exact relations between the original dimensions that justify the mapping, such as a taper that spans the full flange projection. |
| `standard_parameters` | For each standard-defined generic parameter, the `mapping`, the `expression` in original dimensions, optional `canonical_rounding`, and the resolved canonical `value`. `mapping` is `direct` or the name of an approved equivalence method; currently the only method is `area_preserving_equivalent`. A non-direct mapping carries a `description` stating its method and formula for that geometry. |
| `contributor_parameters` | Independent parameters that the contributor supplies, possibly none. `length` for the AASHTO and AASHTO-PCI beams. |
| `published_properties` | Properties published by the source, each with its own unit and locator, recorded for verification only. |
| `limitations` | Simplifications and scope limits of the representation. |

Each term resolves to exactly one source edition, as GEO-19 of CIVITA-ADR-EDB-0001 requires. The current terms carry no qualifier and denote the edition recorded in their source. Any other edition receives a new term, made by appending an edition qualifier to the designation term, even if its dimensions are unchanged. Once a term is formally released, its dimensions are never changed. CIVITA-ADR-EDB-0013 records this convention.

### Evaluation, units, and precision

Standard parameters are stored in the canonical unit that the Geometry Library defines for each parameter. The validator converts each original dimension exactly from its own unit to its canonical unit, which must be the unit of every parameter the dimension maps to. It then evaluates each `expression` with the CIVITA expression grammar of the Geometry Library (decimal literals, identifiers, `+`, `-`, `*`, `/`, and parentheses) exactly in rational arithmetic. No code is executed. Source conditions compare published values, so the dimensions in one condition share one unit.

The conversion table is part of the validator (`ORIGINAL_UNIT_CONVERSIONS`). Supporting another unit or quantity adds a row here and in the validator.

| Original unit | Canonical unit | Factor | Basis |
| --- | --- | --- | --- |
| `mm` | `mm` | 1 | SI |
| `cm` | `mm` | 10 | SI prefix, exact |
| `m` | `mm` | 1000 | SI prefix, exact |
| `in` | `mm` | 25.4 | Exact by the 1959 international yard and pound agreement (NIST Special Publication 811, Appendix B) |
| `ft` | `mm` | 304.8 | Exact by the same agreement |

A direct mapping names one dimension. Its `value` must equal the exact converted dimension, such as 28 in = 711.2 mm. An expression whose exact result has no terminating decimal expansion requires `canonical_rounding` on its mapping. Its `value` is the exact result rounded half away from zero to `decimal_places`. The stored `value` therefore follows from the source and the formula and is checked, never trusted. Unnecessary rounding and any other difference are rejected.

### Current entries

All nine terms reference `i_section_prism` (`GLOB-GEO0008`, version `1.0.0`) and use `length` as their only contributor parameter. Their dimensions are published in inches in the PCI Bridge Design Manual, Appendix B, AASHTO/PCI Standard Products, revision Nov 11, which forms two sources: AASHTO I-Beams and AASHTO-PCI Bulb-Tees. Geren and Tadros (1994) and Brice and Pickings (2021), recorded as verification references of both sources, corroborate them.

#### Area-preserving equivalent top transition (approximate entries)

This method is specific to `i_section_prism`, whose top transition is one linear segment spanning the full flange projection beyond the web. Where the published top flange has several linear tapers, CIVITA uses the approved area-preserving equivalent (CIVITA-ADR-EDB-0013, GS-09). Each approximate entry states it in the `description` of its `top_transition_height` mapping:

- A_exc_t = Σ h_j · ((w_j_start + w_j_end) / 2 − t_w), over the tapers j of height h_j between widths w_j_start and w_j_end;
- h_t_eq = 2 · A_exc_t / (b_t − t_w).

Here b_t is the top flange width and t_w the web width. The equivalent preserves the gross cross-sectional area. It makes no claim of equivalence for the centroid location, moments of inertia, torsion constant, or structural response. The heights are rounded to 0.001 mm. The resulting area differs from the exact area by less than 0.0005 mm × (b_t − t_w) / 2.

#### Mappings

| Term | Designation | Representation | `top_transition_height` |
| --- | --- | --- | --- |
| `aashto_pci_type_i` | AASHTO Type I | exact | D4 = 3 in = 76.2 mm |
| `aashto_pci_type_ii` | AASHTO Type II | exact | D4 = 3 in = 76.2 mm |
| `aashto_pci_type_iii` | AASHTO Type III | exact | D4 = 4.5 in = 114.3 mm |
| `aashto_pci_type_iv` | AASHTO Type IV | exact | D4 = 6 in = 152.4 mm |
| `aashto_pci_type_v` | AASHTO Type V | approximate | 158/34 in = 118.035 mm |
| `aashto_pci_type_vi` | AASHTO Type VI | approximate | 158/34 in = 118.035 mm |
| `aashto_pci_bt_54` | AASHTO-PCI BT-54 | approximate | 88/36 in = 62.089 mm |
| `aashto_pci_bt_63` | AASHTO-PCI BT-63 | approximate | 88/36 in = 62.089 mm |
| `aashto_pci_bt_72` | AASHTO-PCI BT-72 | approximate | 88/36 in = 62.089 mm |

The other standard parameters map directly: `depth` = D1, `top_flange_thickness` = D2, `bottom_transition_height` = D5, `bottom_flange_thickness` = D6, `top_flange_width` = B1, `bottom_flange_width` = B2, `web_thickness` = B3. The gross areas of the represented sections equal the published areas of the dimensioned sections: 276, 369, 559.5, 789, 1013, 1085, 659, 713, and 767 in². PCI rounds the Type III area to 560 in². Composite girders, decks, and assemblies are outside the scope of these entries.

### Geometry records

A geometry record keeps one complete `parameters` object. Standard-defined and contributor-supplied values are not separated, and derived parameters such as `clear_web_height` and `cross_sectional_area` are not stored. The vocabulary preserves the provenance of every standard value.

```json
{
  "geometry_id": "GEO0001",
  "source_id": "SRC0001",
  "standard_geometry": "aashto_pci_type_i",
  "geometry_type_id": "GLOB-GEO0008",
  "geometry_type_version": "1.0.0",
  "parameters": {
    "length": 10000,
    "depth": 711.2,
    "web_thickness": 152.4,
    "top_flange_width": 304.8,
    "top_flange_thickness": 101.6,
    "bottom_flange_width": 406.4,
    "bottom_flange_thickness": 127,
    "top_transition_height": 76.2,
    "bottom_transition_height": 127
  }
}
```

Spreadsheets, web forms, and AI-assisted extraction must all produce this canonical record. In standard mode a collection tool calls `composeStandardGeometryParameters(standards, library, term, { length })`. It fills in and locks the standard values, takes only the contributor parameters, and assembles the complete `parameters` object in the order of the generic definition. It then validates the composed fields with `validateGeometryRecordSemantics`, the check applied to stored records: types, finite values, bounds, and geometric constraints, including constraints between contributor and standard values. A composition is reported valid only if the resulting record is valid. A value such as `0`, `-1`, `"10000"`, `null`, or a nonfinite number is rejected.

### Validation

[`scripts/geometry_standards_validation.mjs`](../../scripts/geometry_standards_validation.mjs) is the single authoritative implementation for the vocabulary and for geometry records. It builds on `geometry_library_validation.mjs`. Consumer repositories, including the Experimental Database, call it and do not reimplement its rules.

`npm run validate:geometry` checks the vocabulary in two stages after the Geometry Library. The structural stage checks [`geometry_standards.schema.json`](geometry_standards.schema.json) and rejects duplicate keys. The semantic stage, `validateGeometryStandardsSemantics(standards, library)`, checks the following:

- term naming and resolution of each source;
- resolution of exactly one generic geometry and version;
- that mapped parameters exist in that geometry, are numerical, and are not derived;
- the syntax and variables of each expression, which may use only original dimensions;
- exact evaluation, unit conversion, rounding, and the stored values;
- the source conditions and the classification as exact or approximate;
- that every required parameter is standard-defined or contributor-supplied, but not both;
- the bounds, geometric constraints, and derived-parameter bounds that depend only on standard values, such as a positive `clear_web_height`.

`validateGeometryRecordSemantics(library, standards, record)` validates one record:

1. Without `standard_geometry`, validate `parameters` against the generic definition with `validateGeometryInstance`.
2. With `standard_geometry`, require an exact term of the vocabulary. A retired `GLOB-SGEO` identifier is rejected with its own code.
3. Require the record's `geometry_type_id` and `geometry_type_version` to equal those of the term.
4. Require every standard parameter to appear with exactly the vocabulary value, without tolerance. Reject any other generic parameter that is not a contributor parameter.
5. Validate the complete object against the generic definition. This step requires the contributor parameters, rejects unknown and derived names, checks types and bounds, and evaluates the constraints.

The result lists `errors` and identifies the `standard_defined_parameters` and `contributor_parameters`. No value is inserted or changed.

### Versions and publication references

Under the CIVITA pre-release policy (CIVITA-ADR-0004), the vocabulary and its schema keep version `1.0.0` with status `draft` until their first formal release. Public visibility in the CIVITA Browser is not a formal release. A formally published dataset must identify the Geometry Library and vocabulary revisions it uses through immutable Git revisions or formally released versions.
