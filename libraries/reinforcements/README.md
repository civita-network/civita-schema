# Reinforcement Library

The figures use the CIVITA prism coordinate system and the four-view presentation of the [Geometry Library](../geometry/README.md).

| Configuration | PDF | SVG |
| --- | --- | --- |
| Single straight bar | [PDF](figures/generated/longitudinal_bar_layer_single_straight.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_straight.svg) |
| Layer of straight bars | [PDF](figures/generated/longitudinal_bar_layer_straight_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_straight_layer.svg) |
| Layer with bends at both ends | [PDF](figures/generated/longitudinal_bar_layer_bent_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_bent_layer.svg) |
| Layer with a bend at the reference start only | [PDF](figures/generated/longitudinal_bar_layer_single_bend_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_bend_layer.svg) |
| Closed rectangular stirrup set | [PDF](figures/generated/stirrup_set_closed_rectangular.pdf) | [SVG](figures/generated/stirrup_set_closed_rectangular.svg) |
| Open U-stirrup set | [PDF](figures/generated/stirrup_set_open_u.pdf) | [SVG](figures/generated/stirrup_set_open_u.svg) |
| Crosstie set | [PDF](figures/generated/crosstie_set.pdf) | [SVG](figures/generated/crosstie_set.svg) |

The [TikZ sources](figures/tikz/) include the shared drawing style. Run `python3 build_bar_paths.py` from that directory to regenerate the two-ended projection paths. Add `--bend-location start` to regenerate the one-ended projection paths. From the same directory, run `python3 build_closed_stirrup.py`, `python3 build_open_u.py`, and `python3 build_crosstie_paths.py` to regenerate the illustrated examples. Install NumPy, SciPy and Shapely 2 for the stirrup projections. Build the figure sources with `pdflatex -halt-on-error -no-shell-escape` and place the PDFs in `figures/generated/` and convert each PDF to SVG with `pdftocairo -svg`.

## JSON specifications

- [Reinforcement Library](reinforcement_library.json) defines `longitudinal_bar_layer`, `stirrup_set`, and `crosstie_set`.
- [Reinforcement Library Schema](reinforcement_library.schema.json) validates the catalog structure using the shared CIVITA metadata schema.
- [Reinforcement Figure Design Standard](reinforcement_figure_design_standard.json) specifies the four-view presentation, dimensioning, and source and output formats.

The former combined draft has been split. Use `stirrup_set` (GLOB-REINF0002) with profile `closed_rectangular` or `open_u`. For crossties use `crosstie_set` (GLOB-REINF0003) and omit `profile`. Recheck existing draft inputs against the new parameter schemas before reuse.

Both stirrup profiles use two inward 135° hooks with one straight tail length. The stirrup diameter D and common corner longitudinal bar diameter B determine all four centerline radii, R = (D + B)/2.

- The [closed rectangular example](../../tests/fixtures/stirrup_set_closed_rectangular.json) uses distributed inclination, closure offsets of ±D/2 and b = R. Each geometry still requires a clearance check.
- The [open U example](../../tests/fixtures/stirrup_set_open_u.json) is planar. One `leg_length` measures both legs from the base centerline to the hook crown centerline.

## Crossties

The [synthetic example](../../tests/fixtures/crosstie_set.json) corresponds to the four views above. The signed `length_direction` points from end 1 toward end 2 before rotation. Project the two outermost bend centerline points onto the extended main straight centerline. Their separation is `length` and their midpoint locates the piece. This also applies when the hooks return on opposite sides.

Both hooks use the same centerline radius R = (D + B)/2, where D is the crosstie diameter and B is `long_bar_nominal_diameter` for both engaged bars. In the example, `length` is 72 mm and `straight_length` is 54 mm. Each end specifies a 90°, 135° or 180° angle, turn viewed from the positive spacing axis while tracing toward the tip, and positive straight tail length. The two longitudinal bars belong to the layout and contribute no volume to this component.

### Earlier draft inputs

Check the reference convention before migrating any record. The draft ID and version alone cannot distinguish the conventions.

- For the draft already using projected bend extrema, rename `span` to `length` and `span_direction` to `length_direction`.
- For virtual intersections, recover each incoming tangency by moving toward the central segment by R tan(θ/2) for 90° and 135° hooks. The old 180° reference was already at tangency. Use the midpoint between tangencies for the start coordinates and add 2R to their separation to obtain `length`.
- Verify both hooks, longitudinal diameters, radii, turns and tail lengths before conversion. The new schema excludes `kind`, radius overrides and per-end diameters. Missing details, unhooked ends, zero tails or incompatible radii require review.

### Updating the drawing

The Python generator illustrates the fixed 90° and 135° example. It uses Python 3.10+ and the standard library. From `figures/tikz/`, run `python3 build_crosstie_paths.py --check` to compare the illustrated inputs with the fixture and the generated TikZ with the tracked source without writing files. After an intentional change, regenerate the TikZ, PDF and SVG as described above, rerun the check and inspect all four views. Check the centerline projections, hook arrows, tail tangencies and labels against the updated fixture. The source check does not render the PDF or SVG.

## Validation

From the repository root, run:

```sh
npm ci
npm run validate:reinforcement
npm run test:reinforcement
```

The catalog command checks the shared metadata, the catalog schema, entry identifiers and names, parameter definitions, and the referenced figure files. It also checks that the component parameter schemas compile. The test command exercises component validation with synthetic inputs. Both commands run in the repository's required validation job.

Applications can call `validateReinforcementInstance(library, typeId, version, parameters, options)` from `scripts/reinforcement_library_validation.mjs`. For `longitudinal_bar_layer`, it resolves the exact entry, validates the submitted values, and returns resolved and derived parameters for valid inputs without changing the submission. Values derived from an unspecified bend radius are flagged when they depend on the mitered reconstruction. Omitted and empty unbonded intervals both resolve to fully bonded reinforcement.

For a standard bar, pass `options.barDesignations` as a map from the designation to its authoritative `bar_nominal_diameter` and `bar_nominal_area`. See the [designation vocabulary](bar_designations.json). The validator reports unresolved designations until the caller supplies the corresponding entry.

For `stirrup_set` and `crosstie_set`, the API checks the input schema and returns `unsupported_type` for structurally valid submissions. The fixture outputs are reference values. Both entries still need executable section resolution, spacing, fit and interference checks, and calculation of their nine derived quantities. For crossties this includes positive straight length, separation of the two longitudinal cylinders, and clearance of both returns and flat tips. Verifying actual longitudinal bars requires the assembled layout (four for each stirrup, two for each crosstie).

Host-solid containment, layout and material relationships, and the scientific accuracy of figure annotations require separate checks.
