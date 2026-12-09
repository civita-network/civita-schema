# Reinforcement figures

The figures use the CIVITA prism coordinate system and the four-view presentation of the [Geometry Library](../geometry/README.md).

| Configuration | PDF | SVG |
| --- | --- | --- |
| Single straight bar | [PDF](figures/generated/longitudinal_bar_layer_single_straight.pdf) | [SVG](figures/generated/longitudinal_bar_layer_single_straight.svg) |
| Layer of straight bars | [PDF](figures/generated/longitudinal_bar_layer_straight_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_straight_layer.svg) |
| Layer with bends at both ends | [PDF](figures/generated/longitudinal_bar_layer_bent_layer.pdf) | [SVG](figures/generated/longitudinal_bar_layer_bent_layer.svg) |

The [TikZ sources](figures/tikz/) include the shared drawing style. Run `python3 build_bar_paths.py` from that directory to regenerate the bent bar projection paths. Build the figure sources with `pdflatex -halt-on-error -no-shell-escape` and convert each PDF to SVG with `pdftocairo -svg`.

The reinforcement library JSON and schema are planned.
