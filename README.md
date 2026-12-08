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
- [Standardized Geometry Library](libraries/geometry/README.md#standardized-geometry-library) maps external designations to versioned generic geometry types.
- Reinforcement is planned for `libraries/reinforcement/`. Its library, schema, documentation, and figures will be added after approval. The longitudinal bar layer draft remains a scientific input for that work.

<a id="candidate-validation-without-figure-files"></a>

### Geometry library

See the [geometry documentation](libraries/geometry/README.md), including [candidate validation](libraries/geometry/README.md#candidate-validation-without-figure-files).

### Standardized Geometry Library

See the [standardized geometry documentation](libraries/geometry/README.md#standardized-geometry-library).

## License and Copyright

Original technical schemas and interface definitions are licensed under [MIT](LICENSE). Eligible public metadata uses [CC0 1.0](LICENSE-CC0). See [the local license scope](LICENSING.md) for scientific documentation and linked assets. Copyright in original software contributions remains with the respective contributors or other applicable rights holders.

See the [CIVITA licensing policy](https://github.com/civita-network/civita/blob/main/LICENSING.md), [authors and attribution](https://github.com/civita-network/civita/blob/main/AUTHORS.md), and [contribution guidelines](https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md).
