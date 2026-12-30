# CIVITA-wide Physical Quantities Library

**Physical Quantities** is the CIVITA-wide library of physical quantities: a shared Workstream 08 resource that every CIVITA component may reference (Task 08.10). It was established by decision DAT-D14 of [CIVITA-ADR-EDB-0023](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-EDB-0023-data-entity.md) (Data entity) and is not owned by the Experimental Database.

| File | Content |
| --- | --- |
| [`physical_quantities.json`](physical_quantities.json) | The authoritative library: metadata, conventions and adopted entries. |
| [`physical_quantities.schema.json`](physical_quantities.schema.json) | JSON Schema (Draft 2020-12) of the library and its entries. |
| [`physical_quantity_categories.json`](physical_quantity_categories.json) | Controlled vocabulary of scientific categories admissible as entry `category`. |
| [`reconciliation_register.json`](reconciliation_register.json) | Register of existing CIVITA quantity and dimension definitions reviewed for the initial library. |

## Approval status

| Element | Status |
| --- | --- |
| Library architecture (DAT-D14): entry structure, general quantities with selective specialization, distinct identifiers for distinct quantities with coinciding dimensions, no comprehensive ontology | Approved; implemented in the schema and validators. |
| Dimensional representation: exponents of the seven ISQ base quantities, integers or half-integers | Implementation convention of the DAT-D14 "authoritative dimensional definition", chosen under standing implementation authority; submitted for confirmation. |
| Initial entries | **Not adopted.** 42 candidate entries prepared from existing approved definitions are proposed as decision **PQ-P01** in the Task 08.10 records of civita-project-management. |
| Initial categories | **Not adopted.** Nine candidate categories are proposed as decision **PQ-P02**. |

Until PQ-P01 and PQ-P02 are approved, `entries` and the category vocabulary are empty, and **no quantity identifier is admissible**. Validators that reference the library therefore reject every `quantity` identifier: they never fall back to unapproved terms. The candidate entries conform to the schema and are checked with the same validator, so an approved entry can be transferred to this file unchanged.

Existing approved quantity definitions are context-specific. The 61 Loading Histories quantities (CIVITA-ADR-EDB-0021) are defined as external loading or control quantities, for example *force: externally applied force acting on the specimen*, and the Measurement Devices parameters (CIVITA-ADR-EDB-0022, MD-04) name dimensions, not quantities. The general definitions required by DAT-D14 are therefore new or materially generalized wording and require explicit approval. Accepted entities are not reopened or modified: their vocabularies remain unchanged, and the register records only their relationships to the proposed entries.

## Entry structure

| Property | Requirement |
| --- | --- |
| `term` | Required. Unique lowercase, underscore-separated controlled identifier. |
| `definition` | Required. Scientific definition. |
| `dimension` | Required. Exponents of the seven ISQ base quantities (`length`, `mass`, `time`, `electric_current`, `thermodynamic_temperature`, `amount_of_substance`, `luminous_intensity`). All-zero exponents denote dimension one. |
| `category` | Required. A term of `physical_quantity_categories.json`. |
| `aliases` | Optional. Alternative names for search and documentation; never admissible identifiers. |
| `notes` | Optional. Explanatory notes. |
| `broader_quantity` | Optional. Identifier of a more general entry of this library; references must resolve and must not form a cycle. |

No other property is admissible. Direction, coordinate system, measurement location, sign convention, statistical descriptor and units do not independently generate specialized quantities; this is a scientific review responsibility, not an automated check.

## Units and dimensional limitations

Units are identified by the CIVITA-wide [Units Library](../units/README.md) (CIVITA-ADR-0017), which is preserved unchanged and its compatibility mechanism in the Experimental Database is unaffected. The Units Library defines identifiers only, without dimensions. Consequently:

- the dimensional compatibility of a unit with a quantity cannot be evaluated and is reported as **not evaluated**, never as passed;
- units of transformed statistics, for example the square of a stress unit for a variance, have no Units Library identifier.

Both are recorded as dependencies of Task 08.09.

## Validation

```sh
npm ci
npm run validate:physical-quantities
npm run test:physical-quantities
```

[`scripts/physical_quantities_validation.mjs`](../../scripts/physical_quantities_validation.mjs) is dependency-free and is shared by CIVITA interfaces. It checks unique canonical identifiers, complete dimensional definitions, adopted categories, resolvable and acyclic broader-quantity references and aliases, and provides the dimensional utilities and a lookup that distinguishes **adopted**, **unknown** and **unavailable** quantities, so that consumers report a check as passed, failed or not evaluated without assuming dimensions. [`scripts/validate_physical_quantities.mjs`](../../scripts/validate_physical_quantities.mjs) adds JSON Schema validation. The test fixtures under `tests/fixtures/physical_quantities/` are synthetic and are not scientific definitions.

## Access from CIVITA modules

As for the Units Library: read the file from a civita-schema checkout (Experimental Database tooling uses `CIVITA_COMMON_SCHEMA_DIR`), cite an immutable commit in reproducible references, and let the CIVITA Browser read it under Global Resources → Controlled Vocabularies → Physical Quantities.

Publication on `main` is not a formal release (CIVITA-ADR-0004).
