# Reinforcement Library

The figures use the CIVITA prism coordinate system and the four-view presentation of the [Geometry Library](../geometry/README.md).

| Configuration | PDF | SVG |
| --- | --- | --- |
| Single straight bar | [PDF](figures/generated/longitudinal_bar_layer_single_straight.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_straight.svg) |
| Layer of straight bars | [PDF](figures/generated/longitudinal_bar_layer_straight_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_straight_layer.svg) |
| Layer with bends at both ends | [PDF](figures/generated/longitudinal_bar_layer_bent_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_bent_layer.svg) |

The [TikZ sources](figures/tikz/) include the shared drawing style. Run `python3 build_bar_paths.py` from that directory to regenerate the bent bar projection paths. Build the figure sources with `pdflatex -halt-on-error -no-shell-escape` and convert each PDF to SVG with `pdftocairo -svg`.

## JSON specifications

- [Reinforcement Library](reinforcement_library.json) defines the first parametrization, `longitudinal_bar_layer`.
- [Reinforcement Library Schema](reinforcement_library.schema.json) validates the catalog structure using the shared CIVITA metadata schema.
- [Reinforcement Figure Design Standard](reinforcement_figure_design_standard.json) specifies the four-view presentation, dimensioning, and source and output formats.

These specifications are drafts. The standard bar designation vocabulary and executable semantic validation are pending.
