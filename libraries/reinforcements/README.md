# Reinforcement Library

The figures use the CIVITA prism coordinate system and the four-view presentation of the [Geometry Library](../geometry/README.md).

## Host geometry and reference system

The reinforcement types are global parametrizations. A reinforcement component is a local record of the database or application that uses it, and it references a host geometry: a geometry record defined within the same database. The component is defined in the right-handed Cartesian reference system of its host geometry. The corresponding global geometry type in the Geometry Library establishes the origin, coordinate axes and positive directions. The Reinforcement Library introduces no independent coordinate system, and it does not prescribe the field names or identifier formats that a database uses for host geometry and material references.

The figures draw a prism as an illustrative host geometry to communicate each parametrization. The reinforcement definitions also apply to other compatible host geometries. Geometric compatibility, including containment and cover, is evaluated when a component or layout is associated with a specific geometry record.

## Figures

| Configuration | PDF | SVG |
| --- | --- | --- |
| Single straight bar | [PDF](figures/generated/longitudinal_bar_layer_single_straight.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_straight.svg) |
| Layer of straight bars | [PDF](figures/generated/longitudinal_bar_layer_straight_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_straight_layer.svg) |
| Layer with bends at both ends | [PDF](figures/generated/longitudinal_bar_layer_bent_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_bent_layer.svg) |
| Layer with a bend at the reference start only | [PDF](figures/generated/longitudinal_bar_layer_single_bend_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_bend_layer.svg) |
| Closed rectangular stirrup set | [PDF](figures/generated/stirrup_set_closed_rectangular.pdf) | [SVG](figures/generated/stirrup_set_closed_rectangular.svg) |
| Open U-stirrup set | [PDF](figures/generated/stirrup_set_open_u.pdf) | [SVG](figures/generated/stirrup_set_open_u.svg) |
| Crosstie set | [PDF](figures/generated/crosstie_set.pdf) | [SVG](figures/generated/crosstie_set.svg) |

The seven figures illustrate parametrization and orientation. Use the JSON records for dimensions. The drawings are qualitative and unsuitable for measurement or fabrication.

The [TikZ sources](figures/tikz/) use [synthetic JSON examples](../../tests/fixtures/) for the component dimensions. From the repository root, install NumPy 2.3.5 and Shapely 2.1.2 in a Python 3.12 virtual environment. Run `npm run check:reinforcement-figures` to rebuild the seven generated sources in a temporary directory and compare them with the committed files. This is separate from semantic validation and visual review.

After an intentional change run the relevant commands in `figures/tikz/`.

```sh
python3 -B build_bar_paths.py --bend-location straight
python3 -B build_bar_paths.py --bend-location both
python3 -B build_bar_paths.py --bend-location start
python3 -B build_closed_stirrup.py
python3 -B build_open_u.py
python3 -B build_crosstie_paths.py
```

Compile the affected main files with `pdflatex -halt-on-error -no-shell-escape`, convert each PDF with `pdftocairo -svg` and place both files in `figures/generated/`. Inspect the four panels for visibility, label placement and consistency with the fixture.

### Published figure integrity

The [integrity manifest](figures/integrity.json) binds each reviewed PDF and SVG to a content revision of its drawing inputs. The source SHA-256 covers the sorted repository paths and individual SHA-256 digests of the main TikZ file, declared supporting sources, shared style and JSON fixture. Text inputs use LF line endings. The published files are checked byte for byte. Resolve all three hashes at the same library commit.

Run `npm run validate:reinforcement` to check the manifest and catalog. The separate regeneration check rebuilds the generated sources. Neither operation overwrites a drawing or approves a visual change. After rebuilding and visually reviewing both formats, update only the affected records from the repository root, for example with

```sh
node scripts/reinforcement_figure_integrity.mjs --record crosstie_set
npm run validate:reinforcement
npm run check:reinforcement-figures
```

Supply the main file names without extensions. A shared input change requires reviewing each affected figure. Keep sources, rendered files and the reviewed manifest together in the same revision. A digest detects subsequent changes but cannot establish that the reviewed drawing was correct.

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

Both hooks use the same centerline radius R = (D + B)/2, where D is the crosstie diameter and B is `longitudinal_bar_nominal_diameter` for both engaged bars. In the example, `length` is 72 mm and `straight_length` is 54 mm. Each end specifies a 90°, 135° or 180° angle, turn viewed from the positive spacing axis while tracing toward the tip, and positive straight tail length. The two longitudinal bars belong to the layout and contribute no volume to this component.

The host origin is $O$. The first piece reference point $P_1$ has coordinates `start_x`, `start_y`, `start_z`. For a repeated set, $P_i=P_1+(i-1)p\mathbf n$ with one-based indexing. Panel (d) looks from $+\mathbf n=+x$ along $-x$. The example has $\mathbf u=+y$ and $\mathbf v=+z$.

### Why two crosstie clearance checks follow from the construction

Let $r=D/2$, $b=B/2$, $R=r+b$. At one end let $T$ be the incoming tangency, $t$ the outward unit tangent and $w$ the unit direction from $T$ toward its bend center $C=T+Rw$. For a permitted angle $\theta$ the outward radial unit vector at the outgoing tangency is $m=\sin(\theta)t-\cos(\theta)w$. Every point $X$ of the finite straight tail satisfies

$$
m\cdot(X-C)\ge R-r=b
$$

because the tail runs perpendicular to $m$. The other bend center $C'$ is displaced from $C$ by $-s t$ for same-side hooks or $-s t-2Rw$ for opposite-side hooks, with $s=L-2R>0$. Hence $m\cdot(C'-C)\le0$ since $\sin(\theta)\ge0$ and $\cos(\theta)\le0$. The entire opposite longitudinal disk lies at or below $b$ in this projection. Tangency is possible.

For the main straight, write a point as $X=T-a t+q w$ in the midplane, where $0\le a\le s$ and $|q|\le r$. Then $m\cdot(X-C)=-a\sin(\theta)+(R-q)\cos(\theta)\le0$. The midplane contains the widest sections of these planar sweeps. This proves clearance from the main straight and nonpenetration of the opposite cylinder for all permitted turns and tail lengths. Opposing bends and tails still require explicit checks. Revisit these bounds if angles, section geometry or the common radius convention change.

### Earlier draft inputs

Check the reference convention before migrating any record. The draft ID and version alone cannot distinguish the conventions.

- For the draft already using projected bend extrema, rename `span` to `length` and `span_direction` to `length_direction`.
- For virtual intersections, recover each incoming tangency by moving toward the central segment by R tan(θ/2) for 90° and 135° hooks. The old 180° reference was already at tangency. Use the midpoint between tangencies for the start coordinates and add 2R to their separation to obtain `length`.
- Verify both hooks, longitudinal diameters, radii, turns and tail lengths before conversion. The new schema excludes `kind`, radius overrides and per-end diameters. Missing details, unhooked ends, zero tails or incompatible radii require review.

### Updating the drawing

The generator illustrates three pieces along +x with length along +y, zero rotation, a clockwise 90° first hook and a counterclockwise 135° second hook. It reads an explicit diameter, pitch and angle from the reference example. The illustrative host is fixed at 146 × 104 × 110 mm. The dimension lines, local frame, view limits and annotation offsets assume this example. Other valid component records, including single pieces and area-only inputs, may require a different drawing setup. Inspect text clearance and bounds after changing any dimensions, even when generation succeeds.

The generator uses Python 3.10+ and the standard library. From `figures/tikz/`, run `python3 -B build_crosstie_paths.py --check` to compare the illustrated inputs with the fixture and the generated TikZ with the tracked source without writing files. After an intentional change, regenerate the TikZ, PDF and SVG as described above, rerun the check and inspect all four views. Check the centerline projections, hook arrows, tail tangencies and labels against the updated fixture. The source check does not render the PDF or SVG.

## Cross-section input

All three parametrizations share one cross-section rule ([CIVITA-ADR-EDB-0008](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-EDB-0008-reinforcement-cross-section-inputs.md)). Submit exactly one of `bar_designation`, `bar_nominal_diameter` and `bar_nominal_area`. Each entry's `parameter_constraints` encode this rule as an exclusive `oneOf`, and the validator enforces it again before resolving the section.

- **Standard bar.** Submit only `bar_designation`, an entry key of the [designation vocabulary](bar_designations.json). Validation retrieves the nominal diameter D and nominal area A independently from that entry. It does not derive either value from the other. An unknown designation is rejected. A nominal dimension submitted with a designation is rejected, even when it equals the tabulated value. Redundant inputs are never removed, ignored or corrected silently.
- **Non-standardized bar.** Submit only `bar_nominal_diameter` or only `bar_nominal_area`. Validation calculates A = πD²/4 or D = √(4A/π). Submitting both is rejected, even when they are consistent, and so is submitting neither. Submitted and resolved dimensions must be finite and positive.

The submitted object keeps only the chosen input. The independent `resolved_parameters` object contains the resolved D and A, in mm and mm², for computation. Validation never inserts them into the submission.

| Submitted section input | Result |
| --- | --- |
| `{"bar_designation": "astm_a615_a615m_2016_4"}` | Valid. Resolved D = 12.7 mm and A = 129 mm² from the vocabulary |
| `{"bar_designation": "bs_4449_2005_a2_2009_10"}` | Valid. Both values from its vocabulary entry |
| `{"bar_nominal_diameter": 10}` | Valid. Resolved A = 25π mm² |
| `{"bar_nominal_area": 113}` | Valid. Resolved D = √(452/π) mm |
| `{"bar_designation": "astm_a615_a615m_2016_4", "bar_nominal_diameter": 12.7}` | Invalid. The designation already defines the section |
| `{"bar_designation": "astm_a615_a615m_2016_4", "bar_nominal_diameter": 12.7, "bar_nominal_area": 129}` | Invalid, even though both values match the entry |
| `{"bar_nominal_diameter": 10, "bar_nominal_area": 78.54}` | Invalid. Submit one nominal dimension only |
| `{"bar_designation": "unknown_bar"}` | Invalid. No authoritative entry |
| No section input | Invalid |

`reinforcement_nominal_volume` multiplies the total developed length by the resolved nominal area A. `reinforcement_geometric_volume` multiplies it by the circular area πD²/4 of the resolved nominal diameter. For a non-standardized bar the two agree within floating-point precision. For a standard bar they can differ, because the vocabulary tabulates D and A independently. For example, `astm_a615_a615m_2016_4` has A = 129 mm², while πD²/4 = 126.68 mm².

## Validation

From the repository root, run:

```sh
npm ci
npm run validate:reinforcement
npm run test:reinforcement
```

The catalog command checks the shared metadata, the catalog schema, entry identifiers and names, parameter definitions, and the referenced figure files. It also checks that the component parameter schemas compile. The test command exercises component validation with synthetic inputs. Both commands run in the repository's required validation job.

Call `validateReinforcementInstance(library, typeId, version, parameters, options)` from `scripts/reinforcement_library_validation.mjs` for all three entries. A successful result includes resolved and derived values, preserving the submitted orientation and leaving the input unchanged. The default [designation vocabulary](bar_designations.json) may be replaced by an authoritative `options.barDesignations` Map keyed by designation. Each entry must provide finite positive `bar_nominal_diameter` and `bar_nominal_area` values. Section input errors return the codes `schema`, `section_input`, `unresolved_designation` or `section_range`. A malformed vocabulary is a dependency error: it throws a `TypeError` and does not return a validation result.

- Longitudinal layers check spacing, bend fit, mitered ends and unbonded intervals. Omitted and empty intervals both mean fully bonded. The developed length and both volumes are flagged as idealized for a mitered reconstruction.
- Stirrup and crosstie checks use four and two nominal longitudinal cylinders respectively. Tangency follows from concentric radii and tangent straight runs. Planar checks use finite rectangles and circular sectors. Closed stirrups use a numerical surface search with extended sweeps clipped at four tangent bisectors. A resolution error fails validation.
- For signed clearance `g` in mm, contact includes both boundaries of `±max(1e-8, 1e-6 D)`. Contact within one piece is permitted. Repeated pieces require pitch strictly greater than 2D for closed stirrups and D otherwise, including longitudinal layers.
- Both volumes use total developed length. Multiply by the resolved nominal area for `reinforcement_nominal_volume` and by πD²/4 of the resolved nominal diameter for `reinforcement_geometric_volume`. Exclude nominal reference cylinders.

Persist only the submitted component parameters. The API returns an independent `resolved_parameters` object for computation, including applicable defaults and the complete nominal section. Keep this object and derived values separate from the original submission.

A component pass covers intrinsic checks only. When a layout is assembled and assigned to a geometry, cross-record validation by the consuming database or application must check the material and host geometry references, containment including voids, cover, actual engaged bars and interactions with other components.

## Draft compatibility

Record the full library Git commit SHA once in dataset or submission metadata. Resolve historical submissions against their original revision before migration. Confirm the meaning of `layer_geometric_volume` and `reinforcement_volume` before mapping either output. Stirrups and crossties now use `longitudinal_bar_nominal_diameter` in place of `corner_long_bar_nominal_diameter` and `long_bar_nominal_diameter`, respectively. Keep the transverse diameter separate. Draft inputs that combined `bar_designation` with nominal dimensions no longer validate. Revise each one explicitly to the designation alone, after confirming that its dimensions match the vocabulary entry, and record the revision.
