"""Generate four-view CIVITA reference drawings for the planar crosstie."""

import argparse
from figure_inputs import example
from math import atan2, cos, degrees, hypot, pi, sin, sqrt, tan
from pathlib import Path


def add(a, b):
    return tuple(x + y for x, y in zip(a, b, strict=True))


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b, strict=True))


def mul(a, k):
    return tuple(x * k for x in a)


def unit(a):
    return mul(a, 1 / hypot(*a))


def left(a):
    return (-a[1], a[0])


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


data = example("crosstie_set", spacing_direction="x", length_direction="+y", in_plane_angle=0)
first, second = data["end_1"], data["end_2"]
if [(x["hook_angle"],x["hook_turn"]) for x in (first,second)] != [(90,"clockwise"),(135,"counterclockwise")]:
    raise ValueError("Update the illustrated hook turns and angle labels")
D = data["bar_nominal_diameter"]
R = D / 2
PITCH = data["piece_spacing"]
STATIONS = tuple(data["start_x"] + i * PITCH for i in range(data["piece_count"]))
HOST = (146, 104, 110)
S = 0.82


def tail_end(q, direction, radius, angle, tail):
    return add(q, mul(unit(direction), radius * tan(abs(angle) * pi / 360) + tail))


def round_path(vertices, radii):
    """Sample the centerline and its continuous tangent at ordinary and hook bends."""
    samples = [(vertices[0], unit(sub(vertices[1], vertices[0])))]
    marks = []
    for i, radius in enumerate(radii, 1):
        a, b, c = vertices[i - 1 : i + 2]
        t, w = unit(sub(b, a)), unit(sub(c, b))
        delta = atan2(cross(t, w), sum(x * y for x, y in zip(t, w)))
        sign = 1 if delta > 0 else -1
        trim = radius * tan(abs(delta) / 2)
        start = sub(b, mul(t, trim))
        end = add(b, mul(w, trim))
        center = add(start, mul(left(t), sign * radius))
        if sum(x * y for x, y in zip(sub(start, samples[-1][0]), t)) < -1e-8:
            raise ValueError(f"Adjacent bends consume the straight segment at {b}")
        angle = atan2(start[1] - center[1], start[0] - center[0])
        for j in range(97):
            q = angle + delta * j / 96
            samples.append(
                (
                    add(center, mul((cos(q), sin(q)), radius)),
                    mul((-sin(q), cos(q)), sign),
                )
            )
        middle = samples[-49][0]
        marks.append((b, start, end, center, middle, degrees(delta)))
    final_direction = unit(sub(vertices[-1], vertices[-2]))
    if (
        sum(x * y for x, y in zip(sub(vertices[-1], samples[-1][0]), final_direction))
        < -1e-8
    ):
        raise ValueError("The final hook tail is too short")
    samples.append((vertices[-1], final_direction))
    return samples, marks


# Illustrated example only. R is the section radius, not the bend radius.
B, LENGTH = data["longitudinal_bar_nominal_diameter"], data["length"]
RB = (D + B) / 2
Y, Z = data["start_y"], data["start_z"]
T1, T2 = (Y - LENGTH / 2 + RB, Z), (Y + LENGTH / 2 - RB, Z)
L1, L2 = first["hook_tail_length"], second["hook_tail_length"]


def make_profile():
    q1 = sub(T1, (RB, 0))
    q2 = add(T2, (RB * tan(second["hook_angle"] * pi / 360), 0))
    e1 = tail_end(q1, (0, 1), RB, first["hook_angle"], L1)
    e2 = tail_end(q2, (-1, 1), RB, second["hook_angle"], L2)
    return (mul(add(T1, T2), 0.5), [e1, q1, q2, e2], [RB, RB])


def coord(p):
    return f"({p[0]:.4f},{p[1]:.4f})"


def path(points, style, closed=False):
    return (
        r"\path["
        + style
        + "] "
        + " -- ".join(map(coord, points))
        + (" -- cycle;" if closed else ";")
    )


def named(name, point):
    return rf"\coordinate ({name}) at {coord(point)};"


def label(point, words, anchor="center", extra=""):
    return rf"\node[civita/label,anchor={anchor}{extra}] at {coord(point)} {{\CivitaParameter{{{words}}}}};"


def leader(start, elbow, text, anchor="west"):
    return [
        rf"\draw[civita/callout] {coord(elbow)} -- {coord(start)};",
        label(elbow, text, anchor, ",fill=white"),
    ]


def projected_solid(samples, station, projection):
    a, b = [], []
    centerlines = []
    for (y, z), (ty, tz) in samples:
        point = projection(station, y, z)
        along = sub(projection(station, y + ty, z + tz), point)
        ex = sub(projection(station + 1, y, z), point)
        transverse = left((ty, tz))
        ev = sub(projection(station, y + transverse[0], z + transverse[1]), point)
        j, k = cross(along, ex), cross(along, ev)
        norm = hypot(j, k)
        offset = mul(add(mul(ex, j), mul(ev, k)), R / norm)
        a.append(add(point, offset))
        b.append(sub(point, offset))
        centerlines.append(point)
    return a + b[::-1], centerlines


def end_disk(sample, station, projection):
    (y, z), tangent = sample
    ny, nz = left(tangent)
    return [
        projection(station + R * cos(a), y + R * ny * sin(a), z + R * nz * sin(a))
        for a in (2 * pi * i / 32 for i in range(32))
    ]


def axes(projection, names):
    o = projection(0, 0, 0)
    lines = [named("origin", o)]
    for j, key in enumerate("xyz"):
        if key in names:
            vector = [0, 0, 0]
            vector[j] = 15
            p = projection(*vector)
            alignment = {
                "x": "north east" if names == "xyz" else "north west",
                "y": "south west",
                "z": "west",
            }[key]
            lines.extend(
                [
                    named("axis-" + key, p),
                    rf"\CivitaAxis{{origin}}{{axis-{key}}}{{{alignment}}}{{{key}}}",
                ]
            )
    return lines + [
        (
            r"\CivitaOrigin[yshift=-2pt]{origin}{north}"
            if names == "xyz"
            else r"\CivitaOrigin{origin}{north east}"
        )
    ]


def panel(title, row, column, lines):
    return (
        rf"\begin{{CivitaPanel}}{{{row}}}{{{column}}}{{{title}}}"
        + "\n  "
        + "\n  ".join(lines)
        + "\n"
        + r"\end{CivitaPanel}"
    )


def dim(a, b, level, name, vertical=False, placement="left=1pt,rotate=90,anchor=south"):
    t = [named("dim-a", a), named("dim-b", b)]
    param = rf"{{\CivitaParameter{{{name}}}}}"
    if name == "piece_spacing":
        # Place the wide pitch label above its short dimension line.
        t += [rf"\draw[civita/dimension extension] {coord(pt)} -- {coord((pt[0],level))};" for pt in (a,b)]
        t.append(rf"\draw[civita/dimension] {coord((a[0],level))} -- {coord((b[0],level))} node[civita/label,midway,above=1pt] " + param + ";")
    elif vertical:
        t.append(
            rf"\CivitaVerticalDimension{{dim-a}}{{dim-b}}{{{level}}}{{{placement}}}"
            + param
        )
    else:
        t.append(rf"\CivitaHorizontalDimension{{dim-a}}{{dim-b}}{{{level}}}" + param)
    return t


def panel_3d(samples):
    def project(x, y, z):
        return (116 - 0.48 * x + 0.46 * y, 62 - 0.135 * (x + y) + 0.58 * z)

    edges = []
    for axis in range(3):
        others = [j for j in range(3) if j != axis]
        for j in (0, 1):
            for k in (0, 1):
                p = [0, 0, 0]
                p[others[0]] = HOST[others[0]] * j
                p[others[1]] = HOST[others[1]] * k
                q = p.copy()
                q[axis] = HOST[axis]
                edges.append((p, q, "civita/far host" if not any(p) else "civita/host"))
    lines = [path([project(*p), project(*q)], style, False) for p, q, style in edges]
    for station in STATIONS:
        solid, _ = projected_solid(samples, station, project)
        lines.append(path(solid, "civita/bar", True))
        for endpoint, sign in [(samples[0], -1), (samples[-1], 1)]:
            ty, tz = endpoint[1]
            # The positive x direction is toward the observer. The null
            # direction of this axonometric projection also has positive y,z.
            ny = 0.48 / 0.46
            nz = 0.135 * (1 + ny) / 0.58
            if sign * (ny * ty + nz * tz) > 0:
                lines.append(
                    path(end_disk(endpoint, station, project), "civita/tip", True)
                )
    # Indicate P1 on the orthographic projections where it is visible.
    return panel(
        "(a) 3D View",
        1,
        1,
        lines
        + axes(project, "xyz")
        + [
            r"\node[civita/label] at (106,23) {\CivitaParameter{in_plane_angle} $=0^\circ$};",
            label((106, 11), f"piece_count = {len(STATIONS)}"),
        ],
    )


def projected_station(samples, station, which, project):
    # At axial offset dx, the projected ordinate extends by the remaining
    # disk radius times the relevant transverse normal component.
    lo, hi = [], []
    for i in range(25):
        dx = R * cos(pi * i / 24)
        radial = sqrt(max(0, R**2 - dx**2))
        bounds = [
            (
                point[which] - radial * abs(left(tangent)[which]),
                point[which] + radial * abs(left(tangent)[which]),
            )
            for point, tangent in samples
        ]
        x = station + dx
        lo.append(project(x, min(p for p, q in bounds)))
        hi.append(project(x, max(q for p, q in bounds)))
    return lo + hi[::-1]


def panel_side(samples, reference, which):
    host = HOST[which + 1]

    def points(x, ordinate):
        return (44 + S * x, 38 + S * ordinate)

    def project(x, y, z):
        return points(x, (y, z)[which])

    lines = [
        path(
            [points(0, 0), points(HOST[0], 0), points(HOST[0], host), points(0, host)],
            "civita/host",
            True,
        )
    ]
    lines.extend(
        path(projected_station(samples, x, which, points), "civita/bar", True)
        for x in STATIONS
    )
    for station in STATIONS:
        low = min(pt[which] for pt, t in samples)
        high = max(pt[which] for pt, t in samples)
        lines.append(
            path([points(station, low), points(station, high)], "civita/centerline")
        )
    p = points(STATIONS[0], reference[which])
    lines.append(rf"\fill[CivitaBar] {coord(p)} circle[radius=1.3pt];")
    lines.append(rf"\node[civita/label,anchor=west,xshift=3pt] at {coord(p)} {{$P_1$}};")
    lines += dim(
        points(0, 0),
        p,
        31,
        "start_y" if which == 0 else "start_z",
        True,
        placement="left=2pt",
    )
    if which == 0:
        lines += dim(points(0, 0), p, 29, "start_x")
        top = max(point[which] + R * abs(left(t)[which]) for point, t in samples)
        lines += dim(
            points(STATIONS[0], top), points(STATIONS[1], top), 138, "piece_spacing"
        )
        lines.append(
            label((122, 15), "spacing_direction = x", extra=",text=CivitaAxes")
        )
        title, position = "(b) x-y View", (1, 2)
    else:
        x = STATIONS[-1]
        bottom = min(point[1] - R * abs(left(t)[1]) for point, t in samples)
        a, b = points(x - R, bottom), points(x + R, bottom)
        lines += [
            named("bar-left", a),
            named("bar-right", b),
            named("diam-level", (0, 29)),
            r"\draw[civita/dimension extension] (bar-left) -- (bar-left |- diam-level) (bar-right) -- (bar-right |- diam-level);",
            r"\draw[civita/extension] (bar-left |- diam-level) -- (bar-right |- diam-level);",
            r"\draw[civita/dimension,arrows=-CivitaArrow] ([xshift=-8pt]bar-left |- diam-level) -- (bar-left |- diam-level);",
            r"\draw[civita/dimension,arrows=-CivitaArrow] ([xshift=8pt]bar-right |- diam-level) -- (bar-right |- diam-level);",
            r"\node[civita/label] at (132,15) {$D=$ \CivitaParameter{bar_nominal_diameter}};",
        ]
        top = max(point[1] + R * abs(left(t)[1]) for point, t in samples)
        lines += dim(
            points(STATIONS[0] - R, top),
            points(STATIONS[-1] + R, top),
            143,
            "set_extent",
        )
        title, position = "(c) x-z View", (2, 1)
    return panel(title, *position, lines + axes(project, "xy" if which == 0 else "xz"))


def panel_end(samples, reference, vertices, marks):
    def points(y, z):
        return (70.86 + S * y, 38 + S * z)

    def project(x, y, z):
        return points(y, z)

    lines = [
        path(
            [
                points(0, 0),
                points(HOST[1], 0),
                points(HOST[1], HOST[2]),
                points(0, HOST[2]),
            ],
            "civita/host",
            True,
        )
    ]
    outline, centerline = projected_solid(samples, STATIONS[0], project)
    lines += [
        path(outline, "civita/bar", True),
        path(centerline, "civita/centerline", False),
    ]
    for m in marks:
        center = points(*m[3])
        lines.append(
            rf"\draw[draw=brown!80!black,fill=brown!19,line width=.55pt] {coord(center)} circle[radius={B*S/2}pt];"
        )
        lines.append(rf"\fill[CivitaBar] {coord(center)} circle[radius=.65pt];")
    lines.append(
        rf"\fill[CivitaBar] {coord(points(*reference))} circle[radius=1.35pt];"
    )
    outer = [(Y - LENGTH / 2, Z + RB), (Y + LENGTH / 2, Z + RB)]
    lines += dim(points(*outer[0]), points(*outer[1]), 54, "length")
    for pt in outer:
        lines.append(rf"\fill[CivitaBar] {coord(points(*pt))} circle[radius=.8pt];")
    lines += [
        r"\tikzset{detail/.style={civita/label,font=\sffamily\fontsize{7}{8}\selectfont},"
        r"turn/.style={draw=CivitaAxes,line width=.6pt,-{Latex[length=3.4pt,width=2.8pt]}},"
        r"tail/.style={draw=CivitaDimension,line width=.45pt,{Latex[length=3pt,width=2.3pt]}-{Latex[length=3pt,width=2.3pt]}}}",
    ]
    # Draw a directed angle from the incoming radius to the outgoing radius.
    for i, (angle, distance) in enumerate([(-90, 21), (135, 17)]):
        center = points(*marks[i][3])
        start, tip = (
            (marks[0][1], vertices[0]) if i == 0 else (marks[1][2], vertices[-1])
        )
        a, b = points(*start), points(*tip)
        normal = unit(sub(a, center))
        for deg in [-90, -90 + angle]:
            ray = (cos(deg * pi / 180), sin(deg * pi / 180))
            lines.append(
                path(
                    [
                        add(center, mul(ray, S * (RB + R) + 0.7)),
                        add(center, mul(ray, 16)),
                    ],
                    "civita/extension",
                )
            )
        lines.append(
            rf"\draw[turn] {coord(add(center,(0,-14)))} arc[start angle=-90,delta angle={angle},radius=14pt];"
        )
        # Offset both tail endpoints normal to the straight centerline.
        for point in [a, b]:
            lines.append(
                path(
                    [
                        add(point, mul(normal, R * S + 1)),
                        add(point, mul(normal, distance + 2)),
                    ],
                    "civita/extension",
                )
            )
        d1, d2 = [add(pt, mul(normal, distance)) for pt in (a, b)]
        lines.append(path([d1, d2], "tail"))
        place = add(mul(add(d1, d2), 0.5), mul(normal, 5))
        lines.append(rf"\node[detail] at {coord(place)} {{$L_{i+1}$}};")
    # The left bend spans the lower-left quadrant. Its radial arrow
    # terminates on the hook centerline. The diameter spans the right disk.
    c1, c2 = (points(*m[3]) for m in marks)
    radius_tip = add(c1, mul(unit((-1, -1)), S * RB))
    diameter = (B * S / 2, 0)
    lines += [
        r"\node[detail,font=\sffamily\fontsize{6.5}{7}\selectfont] at (113.5,145) {$B=$ \CivitaParameter{longitudinal_bar_nominal_diameter} \qquad $R=(D+B)/2$};",
        r"\node[detail,text=CivitaAxes] at (168,162) {viewed from $+n=+x$};",
        r"\draw[civita/axis] (33,111) -- (48,111) node[right,detail,text=CivitaAxes] {$u$};",
        r"\draw[civita/axis] (33,111) -- (33,126) node[above,detail,text=CivitaAxes] {$v$};",
        rf"\draw[draw=CivitaDimension,line width=.45pt,-{{Latex[length=2.6pt,width=2pt]}}] {coord(c1)} -- {coord(radius_tip)};",
        rf"\draw[civita/extension] {coord(c1)} -- ++(8,8) node[above,detail] {{$R$}};",
        rf"\draw[tail] {coord(sub(c2, diameter))} -- {coord(add(c2, diameter))};",
        rf"\draw[civita/extension] {coord(c2)} -- ++(-10,6) node[left,detail] {{$B$}};",
        rf"\node[detail,anchor=north,yshift=-3pt] at {coord(points(*reference))} {{$P_1$}};",
        r"\node[detail] at (41,84) {\CivitaParameter{end_1}};",
        r"\node[detail,text=CivitaAxes] at (41,74) {$90^\circ$};",
        r"\node[detail,text=CivitaAxes] at (41,65) {clockwise};",
        r"\node[detail] at (188,84) {\CivitaParameter{end_2}};",
        r"\node[detail,text=CivitaAxes] at (188,74) {$135^\circ$};",
        r"\node[detail,text=CivitaAxes] at (188,65) {counterclockwise};",
        r"\draw[draw=CivitaAxes,line width=.35pt] (53,82) -- (77.5,82) -- (80.8,83);",
        r"\draw[draw=CivitaAxes,line width=.35pt] (176,82) -- (152,82) -- (148,86);",
        label((113.5, 23), "length_direction = +y", extra=",text=CivitaAxes"),
        r"\node[detail] at (55,10) {$L_1=$ \CivitaParameter{end_1.hook_tail_length}};",
        r"\node[detail] at (172,10) {$L_2=$ \CivitaParameter{end_2.hook_tail_length}};",
    ]
    return panel("(d) y-z View", 2, 2, lines + axes(project, "yz"))


def generate():
    reference, vertices, radii = make_profile()
    samples, marks = round_path(vertices, radii)
    for (y, z), t in samples:
        assert R < y < HOST[1] - R and R < z < HOST[2] - R
    preamble = r"""% Generated by build_crosstie_paths.py. All dimensions in the source are illustrative.
\documentclass[border=1pt]{standalone}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{tikz}
\input{civita_geometry_style.tex}
\pdfmapfile{+lm.map}
\pdfinfoomitdate=1
\renewcommand{\CivitaPanelWidth}{227}
\renewcommand{\CivitaPanelHeight}{170}
\definecolor{CivitaBar}{HTML}{263D4C}
\tikzset{
  civita/host/.style={draw=CivitaConstruction,line width=.35pt,dash pattern=on 2pt off 2pt},
  civita/far host/.style={civita/host,draw=CivitaConstruction!55!white},
  civita/bar/.style={draw=CivitaBar,fill=CivitaBar!16!white,line width=.7pt},
  civita/tip/.style={civita/bar,fill=CivitaBar!28!white},
  civita/callout/.style={civita/extension,arrows=-CivitaArrow}
}
\begin{document}
\begin{tikzpicture}[civita/figure]
\CivitaCanvas
"""
    # Path outlines are closed before a separate centerline is drawn.
    text = (
        "\n".join(
            [
                preamble,
                panel_3d(samples),
                panel_side(samples, reference, 0),
                panel_side(samples, reference, 1),
                panel_end(samples, reference, vertices, marks),
                r"\end{tikzpicture}",
                r"\end{document}",
            ]
        )
        + "\n"
    )
    return text


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify fixture and TikZ without writing files",
    )
    args = parser.parse_args()
    output = Path(__file__).with_name("crosstie_set.tex")
    text = generate()
    if args.check:
        if output.read_text(encoding="utf-8") != text:
            raise SystemExit(
                "Crosstie TikZ is stale. Regenerate and review all four views."
            )
    else:
        output.write_text(text, encoding="utf-8")
