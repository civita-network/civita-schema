# CIVITA Common Specifications

## JSON filename convention

- Use lowercase letters and underscores in CIVITA JSON filenames, omitting the `civita_` prefix.
- Use `.schema.json` for formal JSON Schema documents, such as [the metadata schema](metadata.schema.json).
- Use `.json` for other specifications, including database hierarchies, controlled vocabularies, and scientific libraries.
- Retain the `civita` namespace in globally unique metadata identifiers, such as `civita.experimental.database_hierarchy`.
- Keep existing filenames that already follow this convention. All new specification files must follow it.

## Literature sources

The [literature sources schema](literature_sources.schema.json) and [source types vocabulary](source_types.json) are shared by the CIVITA Experimental and Computational Databases. Each database assigns its own `source_id` values in the `SRC0001` format. A matching ID in the other database does not establish that two records describe the same publication. Record `authors` as a single string in publication order.

### Validate literature source records

The `x-civita-vocabulary` annotation on `source_type` names the vocabulary file relative to the schema file. Run [the schema generator](build_literature_sources_schema.mjs) with Node.js before dataset validation. It reads the `term` values from that file and emits a Draft 2020-12 validation schema with an `enum` for `source_type`. Use the generated schema to validate every record in the dataset's `literature_sources` collection. An unknown `source_type` fails validation.

To validate one record with Node.js and PowerShell 7.5 or later, run these commands from the repository root:

```powershell
$schema = node ./build_literature_sources_schema.mjs | Out-String
if ($LASTEXITCODE -ne 0) { throw 'Could not build the literature sources schema' }
if (-not (Test-Json -LiteralPath ./literature_source.json -Schema $schema)) {
    throw 'Invalid literature source record'
}
```

## Keywords

The [keywords schema](keywords.schema.json) defines free-text keyword records for both CIVITA databases. The `source_id` in each record identifies a literature source within the same database.

At final submission, validate the `keywords` array against the schema. Its `minItems: 3` sets a minimum for the whole array. A dataset with multiple literature sources also needs a count for every source listed in `literature_sources`, including sources with zero keyword records. Count only records whose `source_id` matches the source. Reject the final submission if any source has fewer than three keywords. Defer both minimums when saving work in progress.

This PowerShell 7.5 example assumes `$dataset` contains the final submission and its source references have already been checked.

```powershell
$keywordJson = ConvertTo-Json -InputObject @($dataset.keywords) -Depth 5
if (-not (Test-Json -Json $keywordJson -SchemaFile ./keywords.schema.json)) {
    throw 'Invalid keyword collection'
}
foreach ($source in $dataset.literature_sources) {
    $count = @($dataset.keywords | Where-Object { $_.source_id -ceq $source.source_id }).Count
    if ($count -lt 3) {
        throw "Fewer than three keywords for $($source.source_id)"
    }
}
```

## Geometry library

The [CIVITA Geometry Library](geometry_library.json) is the shared registry of geometry types, their parametrizations, and their local coordinate systems. Each geometry instance records its local identifier and parameter values together with the global `geometry_type_id` and `geometry_type_version` that define their meaning.

The authoritative [reference figures](figures/geometries/) are maintained with the JSON definitions. Resolve the library and its repository-relative figure paths at the same immutable commit or release. Update the JSON and figure together when a geometry changes. Draft definitions can be corrected at their existing versions before the first release. A change to the interpretation of a released geometry requires a new geometry type version.

`metadata.version` identifies the library specification as a whole. The root-level `version` mirrors it for compatibility. Each geometry type retains its independent version, which identifies the definition used by existing instances.

The figures in `civita-documentation` are legacy copies. Stage 2 will synchronize them from the common library and generate the corresponding LaTeX from a pinned revision.

### Derived parameters and geometric constraints

A geometry definition's `parameters` array lists the independent inputs supplied by an instance. Resolve the geometry by `geometry_type_id` and `geometry_type_version`. Independent numerical parameters use `number` or `integer`. Both support the same inclusive and exclusive numerical bounds, including fractional limits. An `integer` value or default must be a finite integer within the bounds, with no rounding or coercion. An integer definition must admit at least one integer. A categorical parameter uses `string` and requires an `enum`. Use the declared `default` when an optional parameter is omitted. Apply any `geometric_constraints` and calculate `derived_parameters` from the inputs. Each derived parameter has type `number` and may declare its own bounds.

Every numerical independent or derived parameter requires an explicit `unit`. Use `"1"` for a dimensionless quantity such as a count or ratio. The spellings `"none"`, `"-"`, `"unitless"`, `"dimensionless"`, and the empty string are invalid. Lengths use `mm` and angles use explicit angular units. Categorical parameters omit `unit`.

Derived values, constraint sides, and profile coordinate expressions accept finite decimal literals matching `[0-9]+(\.[0-9]+)?`, names of `number` and `integer` independent parameters in the same definition, parentheses, and the binary operators `+`, `-`, `*`, and `/`. Examples include `12`, `12.5`, `0.5 * notch_width`, and `0.5 * (length - 2 * dogbone_head_length)`. Spaces between tokens are allowed. Leading or trailing decimal points, scientific notation, unary signs, exponentiation, function calls, and references to derived or categorical parameters are rejected. Use a scientifically equivalent parametrization when the grammar cannot express the original relation.

Evaluate parentheses first, then multiplication and division, then addition and subtraction. Operators at the same precedence group from left to right. Constraint entries compare the `left` and `right` expressions using `>`, `>=`, `<`, or `<=`. Equality at the boundary satisfies `>=` and `<=`. Division by zero and nonfinite results fail validation.

The library specifies these rules. [`scripts/geometry_library_validation.mjs`](scripts/geometry_library_validation.mjs) provides a reference implementation that applications can reuse or follow.

### Validation

The library is validated in three layers:

1. **Structural.** [`geometry_library.schema.json`](geometry_library.schema.json) (JSON Schema Draft 2020-12) defines library metadata, geometry definitions, parameters, constraint operators, and reference-system fields, including the structured `profile_convention`. It imports [`metadata.schema.json`](metadata.schema.json) and fixes metadata `type` to `library`. Use additional prose fields ending in `_convention` for geometry-specific reference-system conventions, such as `stacking_convention` for repeated entities.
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

`validateGeometryLibraries` runs structural and semantic validation of both libraries. It uses the generic and standardized library JSON files, both library schemas, `metadata.schema.json`, `scripts/geometry_library_validation.mjs`, and the dependencies in `package.json` and `package-lock.json`. With Node.js 24 LTS, run `npm ci` in the package root. To validate a standalone candidate `geometry.json`, add it to the generic library in memory using the command below. `geometry.json` may be anywhere on disk.

```bash
node --input-type=module - /path/to/geometry.json <<'JS'
import { readFileSync } from "node:fs";
import { readJson, validateGeometryLibraries } from "./scripts/geometry_library_validation.mjs";

const candidate = JSON.parse(readFileSync(process.argv[2], "utf8"));
const library = readJson("geometry_library.json");
if (Object.hasOwn(library.geometries, candidate.name)) {
  throw new Error(`Candidate name already exists: ${candidate.name}`);
}
library.geometries = { ...library.geometries, [candidate.name]: candidate };
const result = await validateGeometryLibraries(library, readJson("standard_geometry_library.json"));
for (const { message } of result.errors) console.error(message);
process.exitCode = result.valid ? 0 : 1;
JS
```

This command validates the candidate's figure path field structurally. Figure-file verification is a separate check that requires `geometry_figure_design_standard.json`, the referenced SVGs, companion PDFs and TikZ sources, and the shared TikZ style. The full `npm run validate:geometry` command invokes `scripts/validate_geometry_library.mjs` and also needs Git and complete authoritative `origin/main` history to verify standardized entries and identifier allocation. Candidate validation is part of scientific review. Scientific approval remains a maintainer decision.

#### Scientific regression snapshot

The tests compare the seven approved definitions with [`tests/fixtures/geometry_library_reference.json`](tests/fixtures/geometry_library_reference.json). Routine validation must never update this snapshot automatically. A proposed change to an approved definition requires scientific review. After approval, the snapshot may be deliberately updated under the existing CIVITA geometry-type versioning rules. The library-wide version identifies the specification as a whole and is managed separately. Published interpretations must remain reproducible from the immutable commits or releases that contain the corresponding definitions and figures.

## Standardized Geometry Library

### Generic and standardized geometries

CIVITA maintains two complementary geometry libraries in this repository.

- The **Generic Geometry Library**, [`geometry_library.json`](geometry_library.json), defines geometry types such as `cylinder` and `dogbone`. Each type has a globally unique identifier, a version, independent parameters, a local coordinate system, and geometric constraints. The library is authoritative for parameter names, types, canonical units, bounds, and constraints. It contains seven approved types. New generic types require scientific approval.
- The **Standardized Geometry Library**, [`standard_geometry_library.json`](standard_geometry_library.json), contains curated machine-readable representations of externally standardized geometries, such as a designated section in a published standard or a manufacturer catalog. A standardized geometry defines no new parameters. Each entry maps one external designation to exactly one generic geometry type and version and fixes some or all of its independent parameters.

### Library entries

Each entry in `entries` identifies one designation in one edition of one external standard or catalog.

| Property | Meaning |
| --- | --- |
| `standard_geometry_id` | Unique CIVITA identifier, `GLOB-SGEO0001` to `GLOB-SGEO8999` (see [identifier allocation](#identifiers-and-designations)). |
| `status` | Lifecycle state: `draft`, `released`, or `deprecated`. |
| `issuing_organization` | Organization that issues the standard or catalog. |
| `standard_reference` | Number or title of the standard or catalog. |
| `edition` | Edition, year, or revision. |
| `designation` | Official designation of the configuration. |
| `geometry_type_id`, `geometry_type_version` | The single compatible generic geometry type and version. |
| `nominal_parameters` | Independent generic parameters fixed by the standard. Numerical values are JSON numbers in the canonical units of the generic definition. The referenced generic parameter's type determines whether the value must be integral. Categorical values are strings. |
| `original_dimensions` | Required for every numeric nominal parameter fixed by the standard. Each item has the fields described in [original dimensions and unit conversion](#original-dimensions-and-unit-conversion). |
| `authoritative_reference` | Mandatory `citation` of the authoritative edition, with optional `locator` (table, figure, or section) and `url`. |
| `approximations` | Geometric features that the generic representation omits or simplifies. An empty array asserts an exact representation. |
| `display_name`, `notes` | Optional descriptive text. |

The top-level `deprecations` array holds the administrative deprecation records, kept separate from the scientific definitions. See [deprecation records](#deprecation-records).

[`standard_geometry_library.schema.json`](standard_geometry_library.schema.json) (Draft 2020-12) defines the structure. The library follows these rules:

- **One generic geometry per entry.** Each entry references exactly one generic type and version, which must resolve in the Generic Geometry Library.
- **Documented simplifications.** A simplified generic representation is permitted when every omitted feature is listed in `approximations`.
- **Distinct editions.** Different editions receive distinct identifiers, even when the dimensions are unchanged.
- **No fallback categories.** The library contains no `other`, placeholder, or unidentified entries.
- **On-demand expansion.** Entries are added when a dataset needs them. Each addition requires scientific review and explicit approval. Contributors may request a missing designation, but a request is not mandatory. A configuration without a released entry is recorded as a generic geometry with complete parameters and without a standard reference.

The production library contains no entries and no deprecation records, because no standardized geometry has been scientifically approved. Synthetic entries for automated tests are kept in [`tests/fixtures/synthetic_standard_geometry_library.json`](tests/fixtures/synthetic_standard_geometry_library.json). They describe no real standard.

### Original dimensions and unit conversion

Each `original_dimensions` item records one dimension as reported by the external source.

| Field | Meaning |
| --- | --- |
| `parameter` | The numerical nominal parameter that the dimension defines. |
| `original_value` | Decimal string with the written precision of the source, such as `"12.30"`. It is never rounded or rewritten. |
| `original_unit` | The unit as printed, one of the supported units below. |
| `source_locator` | Optional. The table, figure, page, or section of the authoritative reference that contains the dimension. The entry-level `authoritative_reference` remains mandatory. |
| `canonical_rounding` | Required only when the canonical value was deliberately rounded: `decimal_places` (a nonnegative integer) and a `justification`. |

Every original value is checked against its canonical nominal value using the exact factors below. A dimensionless value with an explicit original unit of `1` uses the factor of one. Missing or unknown original units fail validation.

| Original unit | Canonical unit | Factor | Basis |
| --- | --- | --- | --- |
| `1` | `1` | 1 | SI dimensionless unit |
| `mm` | `mm` | 1 | SI |
| `cm` | `mm` | 10 | SI prefix, exact |
| `m` | `mm` | 1000 | SI prefix, exact |
| `in` | `mm` | 25.4 | Exact by the 1959 international yard and pound agreement (NIST Special Publication 811, Appendix B) |
| `ft` | `mm` | 304.8 | Exact by the same agreement |

The validator separates three cases:

- **Exact conversion.** The product of the original decimal value and the factor is computed in exact decimal arithmetic. Without `canonical_rounding`, that exact product, read as a JSON number, must equal the canonical value. For example, `"12.30"` in gives exactly 312.42 mm.
- **Numerical representation.** Comparing the exact product as a JSON number accounts for binary floating-point representation without a tolerance. For example, `2.3 * 25.4` evaluates to `58.419999999999995` in floating point, but the exact product 58.42 is accepted. The value `58.419999999999995` is rejected.
- **Deliberate rounding.** A rounded canonical value requires `canonical_rounding`. The canonical value must have at most `decimal_places` decimal places. It must lie within half a unit in that decimal place of the exact product, which means it is the exact product rounded to the nearest multiple of 10<sup>−k</sup>. Documented rounding that is not actually applied is rejected.

Any other difference is rejected as `conversion_mismatch`, and an unsupported unit is rejected as `unsupported_original_unit`. No stored value is changed during validation.

### Entry lifecycle and validation contexts

Records are validated in one of three explicit contexts.

| Context | Purpose | `draft` | `released` | `deprecated` |
| --- | --- | --- | --- | --- |
| `new_submission` | A dataset being submitted. | Reject | Accept | Reject |
| `historical_dataset` | An existing dataset. | Reject | Accept | Accept with a warning |
| `draft_preview` | Review of draft library entries. Not a formal submission or publication. | Accept | Accept | Accept with a warning |

The same complete geometric parameter and constraint validation applies in every context. Validation never changes an entry's status.

### Deprecation records

A released entry that is withdrawn becomes `deprecated`, and its scientific definition stays identical. The administrative information is a separate record in the top-level `deprecations` array:

| Field | Meaning |
| --- | --- |
| `standard_geometry_id` | The deprecated entry. |
| `effective_date` | Effective deprecation date, `YYYY-MM-DD`. |
| `reason` | Reason for deprecation. |
| `replacement_standard_geometry_id` | Optional replacement, which must be an existing `released` entry other than the deprecated one. |

Each deprecated entry has exactly one record, and only deprecated entries have records. A record cannot contain scientific definition properties. The validation warning for a deprecated entry reports its effective date, reason, and replacement.

### Immutability of released definitions

A released definition is immutable. The only permitted change is the status transition from `released` to `deprecated`, which keeps every other property identical. A correction or a new edition requires a new entry with a new identifier.

The standard validation command enforces this in its `standard-library immutability` stage. The stage compares the working library with a **release baseline**, which is the same library file read from Git history at a baseline revision. The baseline therefore cannot be edited together with the working library. For each entry that is released or deprecated in the baseline, the stage rejects these changes:

- deletion;
- identifier reassignment;
- replacement with another definition, or modification of any property other than `status`;
- a status change other than `released` to `deprecated`.

It also rejects a deprecated entry that was never released. Newly released entries are listed in the stage output for review. Draft entries are not protected.

Fetch `origin/main` before validating. The production CLI compares against that ref and reads its first-parent library history. The `--release-baseline=<revision>` option and `CIVITA_STANDARD_GEOMETRY_BASELINE_REF` environment variable can assert the expected commit. The assertion must resolve to the same commit as the authoritative ref. GitHub Actions pins the ref in its isolated checkout to the pull request's base commit or the prior `main` commit for a push. It fetches the full history.

Production validation fails when the baseline is unavailable or invalid, including in default CLI mode. An authoritative revision where the library has never existed is a valid initial baseline with zero released definitions. The Git history also detects changes to previously released definitions. A separate synthetic fixture can exercise the reserved test identifier range without invoking the production baseline check.

The baseline protects released definitions only to the extent that the baseline branch itself is protected. Protected-branch settings and any release tagging are repository governance decisions outside this specification.

### Identifiers and designations

| Identifier range | Use |
| --- | --- |
| `GLOB-SGEO0000` | Prohibited. |
| `GLOB-SGEO0001` to `GLOB-SGEO8999` | Production. |
| `GLOB-SGEO9000` to `GLOB-SGEO9999` | Reserved exclusively for synthetic test fixtures. Rejected in the production library. |

Allocate new production identifiers in ascending order, starting at `GLOB-SGEO0001` or one above the highest previously assigned identifier. The production validator reads reservations from authoritative Git history, so an identifier remains reserved after its draft is removed. Existing snapshots may contain gaps. Keep original source values and units for numeric dimensions fixed by the standard. Contributor-defined dimensions and derived values are recorded through their existing generic geometry conventions.

Validate a synthetic fixture with `--synthetic-test-fixture` on the command line, or with `{ identifierRange: "synthetic_test" }` in code. In that mode its identifiers must lie in the reserved range, and the immutability stage is reported as not applicable.

Placeholder designations are rejected. Before comparison, a designation is normalized: case and Unicode compatibility forms are folded, and runs of spaces, hyphens, underscores, slashes, and periods become one underscore. The rejected normalized forms are `other`, `others`, `unknown`, `unidentified`, `unspecified`, `not_specified`, `not_applicable`, `n_a`, `na`, `none`, and `generic`. Normalization is used only for this check. The stored designation is never changed, and official designations such as `Type IV` or `BT-54` are unaffected.

### Versions and publication references

Under the CIVITA pre-release policy, both geometry libraries and their schemas keep version `1.0.0` with status `draft` until their first formal release, which establishes the authoritative versioned baseline. Unreleased development changes do not increment these versions.

During development, records may be validated against any local civita-schema checkout. A formally published dataset must identify the Generic and Standardized Geometry Library definitions it uses through immutable Git revisions or formally released versions. The location of this revision information in the canonical single-JSON dataset has not been decided. No dataset-level field is defined for it yet.

### Geometry records

Every experimental dataset is one JSON file. A geometry record embeds the complete generic `parameters` object. A record for a standardized geometry also names the library entry in `standard_geometry`. The parameters fixed by the standard and the parameters supplied by the contributor are in the same `parameters` object. In this synthetic example, `GLOB-SGEO9001` fixes `diameter` and the contributor supplies `length`:

```json
{
  "geometry_id": "GEO0002",
  "source_id": "SRC0001",
  "standard_geometry": "GLOB-SGEO9001",
  "geometry_type_id": "GLOB-GEO0003",
  "geometry_type_version": "1.0.0",
  "parameters": { "diameter": 152.4, "length": 304.8 }
}
```

CSV uploads, Excel templates, web-form entry, and AI-assisted extraction are alternative ways to acquire data. They must all produce this canonical JSON representation. Acquisition-specific fields, such as CSV filenames, are not part of the record. For a standardized geometry, a collection tool fills in and locks the parameters fixed by the standard, asks the contributor for the remaining independent parameters, and assembles the complete `parameters` object.

### Validate standardized geometries

[`scripts/geometry_library_validation.mjs`](scripts/geometry_library_validation.mjs) is the single authoritative geometry validation implementation. Consumer repositories call it instead of reimplementing geometry rules.

`validateStandardGeometryLibrarySemantics(standardLibrary, library, { identifierRange })` checks the Standardized Geometry Library against the Generic Geometry Library:

- identifier format, allocation range, and uniqueness;
- uniqueness of each standard, edition, and designation combination;
- absence of placeholder designations;
- a lifecycle status of `draft`, `released`, or `deprecated`;
- resolution of the generic type and version;
- the name, type, bounds, and `enum` of each nominal parameter;
- the constraints and derived parameters that depend only on nominal values;
- original dimensions, including their unit conversion;
- deprecation records.

`validateGeometryRecordSemantics(library, standardLibrary, record, { context })` validates the geometry content of one record. `context` is required, and `VALIDATION_CONTEXTS` exports its three values.

1. Without `standard_geometry`, validate `parameters` against the generic definition with `validateGeometryInstance`.
2. With `standard_geometry`, require exact membership in the library and apply the entry lifecycle for the context.
3. Require the entry's `geometry_type_id` and `geometry_type_version` to equal those of the record.
4. Require every nominal parameter of the entry to appear in `parameters` with exactly the standard value. A missing value is rejected even if the generic definition declares a default. Rounded, string-encoded, or otherwise modified values are rejected. There is no tolerance.
5. Validate the complete `parameters` object against the generic definition. This step requires the remaining independent parameters, rejects unknown and derived names, checks types and bounds, and evaluates the geometric constraints.

The result lists blocking `errors` and nonblocking `warnings`, and identifies the `standard_defined_parameters` and `contributor_parameters`. No value in a record or library is inserted or changed. A record whose values happen to equal a standard's values does not acquire a standard reference.

The standard validation command adds four stages for `standard_geometry_library.json`: `standard-library parse`, `standard-library structural`, `standard-library semantic`, and `standard-library immutability`. Use `--standard-geometry-library=<path>` to check another library file.

## License and Copyright

Original technical schemas, interface definitions, and the build script are licensed under [MIT](LICENSE). Eligible terms in `source_types.json` and public metadata use [CC0 1.0](LICENSE-CC0). See [the local license scope](LICENSING.md) for scientific documentation and linked assets. Copyright in original software contributions remains with the respective contributors or other applicable rights holders.

See the [CIVITA licensing policy](https://github.com/civita-network/civita/blob/main/LICENSING.md), [authors and attribution](https://github.com/civita-network/civita/blob/main/AUTHORS.md), and [contribution guidelines](https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md).
