# Reinforcement Library

The figures use the CIVITA prism coordinate system and the four-view presentation of the [Geometry Library](../geometry/README.md).

| Configuration | PDF | SVG |
| --- | --- | --- |
| Single straight bar | [PDF](figures/generated/longitudinal_bar_layer_single_straight.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_straight.svg) |
| Layer of straight bars | [PDF](figures/generated/longitudinal_bar_layer_straight_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_straight_layer.svg) |
| Layer with bends at both ends | [PDF](figures/generated/longitudinal_bar_layer_bent_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_bent_layer.svg) |
| Layer with a bend at the reference start only | [PDF](figures/generated/longitudinal_bar_layer_single_bend_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_bend_layer.svg) |
| Closed rectangular stirrup set | [PDF](figures/generated/stirrup_or_crosstie_set_closed_rectangular.pdf) | [SVG](figures/generated/stirrup_or_crosstie_set_closed_rectangular.svg) |
| Open U-stirrup set | [PDF](figures/generated/stirrup_or_crosstie_set_open_u.pdf) | [SVG](figures/generated/stirrup_or_crosstie_set_open_u.svg) |
| Crosstie set | [PDF](figures/generated/stirrup_or_crosstie_set_crosstie.pdf) | [SVG](figures/generated/stirrup_or_crosstie_set_crosstie.svg) |

The [TikZ sources](figures/tikz/) include the shared drawing style. Run `python3 build_bar_paths.py` from that directory to regenerate the two-ended projection paths. Add `--bend-location start` to regenerate the one-ended projection paths. Run `python3 build_stirrup_paths.py` from the same directory to regenerate the three stirrup and crosstie sources. Build the figure sources with `pdflatex -halt-on-error -no-shell-escape` and convert each PDF to SVG with `pdftocairo -svg`.

## JSON specifications

- [Reinforcement Library](reinforcement_library.json) defines `longitudinal_bar_layer` and the draft `stirrup_or_crosstie_set` for closed rectangular stirrups, open U-stirrups, and crossties.
- [Reinforcement Library Schema](reinforcement_library.schema.json) validates the catalog structure using the shared CIVITA metadata schema.
- [Reinforcement Figure Design Standard](reinforcement_figure_design_standard.json) specifies the four-view presentation, dimensioning, and source and output formats.

These specifications are drafts. The stirrup and crosstie entry defines the input shape and reconstruction rules. Executable semantic validation for this entry is pending.

## Validation

From the repository root, run:

```sh
npm ci
npm run validate:reinforcement
npm run test:reinforcement
```

The catalog command checks the shared metadata, the catalog schema, entry identifiers and names, parameter definitions, and the referenced figure files. It also checks that the component parameter schemas compile. The test command exercises component validation with synthetic inputs. Both commands run in the repository's required validation job.

Applications can call `validateReinforcementInstance(library, typeId, version, parameters, options)` from `scripts/reinforcement_library_validation.mjs`. It resolves the exact entry, validates the submitted values, and returns resolved and derived parameters for valid inputs without changing the submission. Values derived from an unspecified bend radius are flagged when they depend on the mitered reconstruction. Omitted and empty unbonded intervals both resolve to fully bonded reinforcement.

For a standard bar, pass `options.barDesignations` as a map from the designation to its authoritative `bar_nominal_diameter` and `bar_nominal_area`. The CIVITA designation vocabulary is pending. The validator reports unresolved designations until the caller supplies the corresponding entry.

Host-solid containment, layout and material relationships, and the scientific accuracy of figure annotations require separate checks.
