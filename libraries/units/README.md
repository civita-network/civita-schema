# CIVITA-wide Units Library

**Units** is the CIVITA-wide Units Library: a global controlled vocabulary of unit identifiers that every CIVITA component may reference. [`units_types.json`](units_types.json) in this folder is its single authoritative implementation ([CIVITA-ADR-0017](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-0017-civita-wide-units-library.md), Workstream 08, Task 08.09).

## Origin and scientific status

The initial library is the controlled units vocabulary previously maintained by the Experimental Database at `concrete-experimental-database-vocab/units_types.json` of [civita-experimental-database-schema](https://github.com/civita-network/civita-experimental-database-schema). It was transferred byte for byte, with no entry, identifier, metadata, ordering or formatting change. [`transfer_provenance.json`](transfer_provenance.json) records the source commit, path, size, number of entries (285) and SHA-256 checksum (`a132c6d71fac98cb696b85910e5931967ee12824b820ce2c97e8a27c555a1a90`).

The transfer establishes ownership and accessibility only. The file keeps its original metadata, including `"version": "1.0"` and its description, which still names the Experimental Database where the vocabulary originated. It defines unit identifiers only: it contains no dimensions, conversion factors, aliases, quantity admissibility rules or display symbols. No entry is a newly approved scientific definition. Comprehensive scientific development of the library, including any representation standard, dimensional consistency framework, conversions and quantity compatibility, is an ongoing activity under Task 08.09 and requires individually approved scientific decisions. Do not add, remove, rename, merge or reinterpret entries outside that procedure.

Publication on `main` is not a formal release (CIVITA-ADR-0004).

## Access from CIVITA modules

Every CIVITA module obtains the library from this repository; no module maintains an independent copy.

- **Local development and validation.** Read `libraries/units/units_types.json` from a local civita-schema checkout. Experimental Database tooling uses the existing `CIVITA_COMMON_SCHEMA_DIR` convention to locate that checkout.
- **Reproducible references.** Published datasets, reports and derived artifacts identify the library by an immutable Git commit, for example `https://raw.githubusercontent.com/civita-network/civita-schema/<commit>/libraries/units/units_types.json`, or by a formally released version once one exists.
- **Continuous integration.** Workflows check out civita-schema at a pinned or current commit, as for the Geometry and Reinforcement Libraries; no runtime request to GitHub is needed during validation.
- **CIVITA Browser.** Global Resources → Controlled Vocabularies → Units reads this file from GitHub, resolved to one commit, and links to it.

Modules that do not currently use the vocabulary are not required to adopt it; adoption by an entity schema or validator is a separate scientific decision.

### Compatibility copy

The Experimental Database keeps a **nonauthoritative compatibility copy** at its original path, byte-identical to this file, because existing consumers (the Appendix C vocabulary catalog of civita-documentation) still read it there. It is generated only by `tools/units/sync_units_library.mjs` in civita-experimental-database-schema, which also verifies it against this file; it must never be edited by hand. Its retirement conditions are recorded in that repository's [vocabulary README](https://github.com/civita-network/civita-experimental-database-schema/blob/main/concrete-experimental-database-vocab/README.md#units-library-compatibility-copy).

## Verification

```sh
npm ci
npm run test:units
```

The test checks that the file is valid JSON without duplicate keys, preserves the original top-level structure and contains 285 unique string identifiers, and that its SHA-256 equals `current_sha256` of the provenance record. An approved scientific revision updates `current_sha256` together with the file; the transfer record itself is immutable.
