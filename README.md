# CIVITA Common Specifications

## JSON filename convention

- Use lowercase letters and underscores in CIVITA JSON filenames, omitting the `civita_` prefix.
- Use `.schema.json` for formal JSON Schema documents, such as [the metadata schema](metadata.schema.json).
- Use `.json` for other specifications, including database hierarchies, controlled vocabularies, and scientific libraries.
- Retain the `civita` namespace in globally unique metadata identifiers, such as `civita.experimental.database_hierarchy`.
- Keep existing filenames that already follow this convention. All new specification files must follow it.

## Experimental Database resources

The [Experimental Database schema repository](https://github.com/civita-network/civita-experimental-database-schema#literature-sources) maintains Literature Sources, Keywords, the Literature Source Types vocabulary, and their validation instructions.

## Global scientific libraries

- [Generic Geometry Library](libraries/geometry/README.md#geometry-library) defines geometry types, parameters, constraints, and local coordinate systems.
- [Reinforcement Library](libraries/reinforcements/README.md) provides draft longitudinal bar layers, stirrups and crossties with semantic validation and reference figures.

<a id="candidate-validation-without-figure-files"></a>

### Geometry library

See the [geometry documentation](libraries/geometry/README.md), including [candidate validation](libraries/geometry/README.md#candidate-validation-without-figure-files).

## Global controlled vocabularies

- [Geometry Standards](libraries/geometry/README.md#geometry-standards-vocabulary) maps external designations, such as AASHTO and AASHTO-PCI beams, to exactly one versioned generic geometry each, with source provenance and the formulas of every standard-defined parameter.
- [Bar Designations](libraries/reinforcements/bar_designations.json) lists source-attributed nominal reinforcing bar designations.
- [Units](libraries/units/README.md), the CIVITA-wide Units Library, is the single authoritative vocabulary of unit identifiers for all CIVITA components ([`units_types.json`](libraries/units/units_types.json), CIVITA-ADR-0017). Its initial content is the unchanged former Experimental Database units vocabulary; its scientific development continues under Workstream 08, Task 08.09.
- [Physical Quantities](libraries/physical_quantities/README.md), the CIVITA-wide Physical Quantities Library ([`physical_quantities.json`](libraries/physical_quantities/physical_quantities.json), CIVITA-ADR-EDB-0023, DAT-D14), is the shared vocabulary of physical quantities with their definitions, dimensional definitions and scientific categories, maintained under Workstream 08, Task 08.10. Its architecture, schema and validators are implemented; no entry or category is adopted until the proposed initial entries (PQ-P01) and categories (PQ-P02) are approved.

## License and Copyright

Original technical schemas and interface definitions are licensed under [MIT](LICENSE). Eligible public metadata uses [CC0 1.0](LICENSE-CC0). See [the local license scope](LICENSING.md) for scientific documentation and linked assets. Copyright in original software contributions remains with the respective contributors or other applicable rights holders.

See the [CIVITA licensing policy](https://github.com/civita-network/civita/blob/main/LICENSING.md), [authors and attribution](https://github.com/civita-network/civita/blob/main/AUTHORS.md), and [contribution guidelines](https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md).
