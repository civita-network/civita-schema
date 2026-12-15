"""Generate TikZ projections. Dimensions in mm. Reference example only."""

import numpy as np
from shapely import MultiPoint, union_all
from itertools import product
from math import pi, sqrt


from figure_inputs import HERE, example, stirrup_dimensions

data = example("stirrup_set_closed_rectangular", spacing_direction="x", profile="closed_rectangular",
               in_plane_angle=0, closure_corner="positive_width_positive_height")
X,Y,Z = (data["start_"+axis] for axis in "xyz")
D = data["bar_nominal_diameter"]
B = data["longitudinal_bar_nominal_diameter"]
R = (D + B) / 2
W = data["width"]
H = data["height"]
Lh = data["hook_tail_length"]
p = data["piece_spacing"]
b = R
q = pi * R / 4
S = H - 2 * R + 2 * q
C = H - 2 * R + q - b


def line(a, b):
    return np.array([a, b])


def arc(x, y, a, b):
    t = np.deg2rad(np.linspace(a, b, int(abs(a - b)) + 1))
    return np.stack([x + R * np.cos(t), y + R * np.sin(t)], 1)


d = np.ones(2) / sqrt(2)
e = np.array([1, -1]) * R / sqrt(2)
u, v = W/2-R, H/2-R
o = np.array([u, v])
parts = [
    line(o + e - Lh * d, o + e),
    arc(u, v, -45, 90),
    line([u, H/2], [-u, H/2]),
    arc(-u, v, 90, 180),
    line([-W/2, v], [-W/2, -v]),
    arc(-u, -v, 180, 270),
    line([-u, -H/2], [u, -H/2]),
    arc(u, -v, 270, 360),
    line([W/2, -v], [W/2, v - b]),
    line([W/2, v - b], [W/2, v]),
    arc(u, v, 0, 135),
    line(o - e, o - e - Lh * d),
]
lens = [Lh, 3 * q, 2*u, 2 * q, 2*v, 2 * q, 2*u, 2 * q, 2*v - b, b, 3 * q, Lh]


def path(i):
    a = parts[i]
    s = sum(lens[:i]) + np.linspace(0, lens[i], len(a))
    x = -D/2 * np.clip((Lh + 4 * q + 2*u + S - s) / S, 0, 1) + D/2 * np.clip(
        (s - (Lh + 4 * q + 4*u + S + 2 * q)) / C, 0, 1
    )
    return np.c_[X + x, a + [Y, Z]]


P = [path(i) for i in range(len(parts))]


def fmt(x):
    return "(%.3f,%.3f)" % tuple(x)


def chain(a):
    return "--".join(map(fmt, a))


def section(a):
    t = np.gradient(a, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    u = np.cross(t, [1, 0, 0])
    u /= np.linalg.norm(u, axis=1)[:, None]
    v = np.cross(t, u)
    theta = np.linspace(0, 2 * pi, 48, endpoint=False)
    return a[:, None, :] + D/2 * (
        np.cos(theta)[:, None] * u[:, None, :] + np.sin(theta)[:, None] * v[:, None, :]
    )


rings = list(map(section, P))
with open(HERE / "stirrup_paths.tex", "w") as f:

    f.write(stirrup_dimensions(data))

    def emit(s):
        print(s, file=f)

    def poly(g, sty="bar"):
        for h in getattr(g, "geoms", [g]):
            if h.area < 0.002:
                continue
            h = h.buffer(0.007).buffer(-0.007).simplify(0.026)
            emit(
                r"\path["
                + sty
                + ",even odd rule] "
                + " ".join(
                    chain(r.coords[:-1]) + "--cycle" for r in [h.exterior, *h.interiors]
                )
                + ";"
            )

    for name, M, O in [
        ("Iso", [[-0.49, 0.49, 0], [-0.061, -0.061, 0.73]], [100, 39]),
        ("Plan", [[0.80, 0, 0], [0, 0.80, 0]], [48, 27]),
        ("Side", [[0.80, 0, 0], [0, 0, 0.80]], [48, 25]),
        ("End", [[0, 0.80, 0], [0, 0, 0.80]], [48, 25]),
    ]:
        M = np.array(M).T

        def proj(a):
            return np.asarray(a) @ M + O

        emit(chr(92) + "newcommand{" + chr(92) + name + "Paths}{%")
        dims = np.array([138, 104, 108])
        for a in product([0, 1], repeat=3):
            for j in range(3):
                if (
                    a[j]
                    or not M[j].any()
                    or any(a[k] and not M[k].any() for k in range(3))
                ):
                    continue
                z = np.array(a) * dims
                emit(r"\draw[host] " + chain(proj([z, z + np.eye(3)[j] * dims])) + ";")
        for j, l in enumerate("xyz"):
            if M[j].any():
                emit(
                    r"\coordinate (axis-"
                    + l
                    + ") at "
                    + fmt(proj(np.eye(3)[j] * (10 if name == "Iso" else 12)))
                    + ";"
                )
        emit(r"\coordinate (origin) at " + fmt(O) + ";")
        emit(r"\coordinate (refpt) at " + fmt(proj([X, Y, Z])) + ";")
        for k in range(1 if name == "End" else data["piece_count"]):
            off = np.array([k * p, 0, 0])
            shapes = []
            for r in rings:
                rr = proj(r + off)
                shapes.append(
                    union_all(
                        [
                            MultiPoint(np.vstack([a, c])).convex_hull
                            for a, c in zip(rr, rr[1:])
                        ]
                    )
                )
            if name == "Plan":
                # View along -z. Draw the lower run and receding legs first.
                joint = MultiPoint(
                    proj(np.vstack([rings[8][-1], rings[9][0]]) + off)
                ).convex_hull
                poly(
                    union_all(shapes + [joint]).buffer(0.01).buffer(-0.01),
                    "bar,fill=CivitaAxes!45!white",
                )
                # The +x return covers part of the lower run. Its cut face points away.
                poly(union_all(shapes[10:]), "bar,fill=CivitaAxes!30!white")
                emit(r"\draw[cl] " + chain(proj(P[11] + off)) + ";")
                # The upper run hides the -x tail and half the lower run.
                poly(union_all(shapes[1:4]))
                emit(r"\draw[cl] " + chain(proj(P[2] + off)) + ";")
                continue
            if name == "Side":
                # Looking along +y, the leg with negative width is closest.
                # The rear leg and returns are occluded by this leg in projection.
                joint = MultiPoint(
                    proj(np.vstack([rings[8][-1], rings[9][0]]) + off)
                ).convex_hull
                poly(
                    union_all(shapes + [joint]).buffer(0.01).buffer(-0.01),
                    "bar,fill=CivitaAxes!45!white",
                )
                emit(r"\draw[cl] " + chain(proj(np.vstack(P[8:10]) + off)) + ";")
                # Beyond the crown, the return approaches the viewer along -y.
                # Trace the last 45 degrees and the tail over the rear leg.
                arc_return = proj(rings[10][90:] + off)
                visible = union_all(
                    [
                        MultiPoint(np.vstack([a, c])).convex_hull
                        for a, c in zip(arc_return, arc_return[1:])
                    ]
                    + [shapes[11]]
                )
                poly(visible, "bar,fill=CivitaAxes!30!white")
                emit(r"\draw[cl] " + chain(proj(P[11] + off)) + ";")
                poly(
                    MultiPoint(proj(rings[11][-1] + off)).convex_hull,
                    "bar,fill=CivitaAxes!56!white,line width=.48pt",
                )
                poly(union_all(shapes[3:6]))
                emit(r"\draw[cl] " + chain(proj(P[4] + off)) + ";")
                continue
            poly(union_all(shapes))
            if name == "Iso":
                # Restore the foreground hook with its end face hidden.
                poly(union_all(shapes[8:]), "bar,draw=none")
                a = proj(P[8][0] + off)
                from shapely import box

                boundary = (
                    union_all(shapes[8:])
                    .buffer(0.01)
                    .buffer(-0.01)
                    .boundary.difference(box(a[0] - 3, a[1] - 1, a[0] + 3, a[1] + 0.3))
                )
                for linework in getattr(boundary, "geoms", [boundary]):
                    emit(
                        r"\draw[CivitaBar,line width=.7pt] "
                        + chain(linework.simplify(0.025).coords)
                        + ";"
                    )
            if name == "End":
                for du, dv in product([-u, u], [-v, v]):
                    emit(
                        r"\draw[longbar] "
                        + fmt(proj([0, Y + du, Z + dv]))
                        + f" circle[radius={.4*B:g}pt];"
                    )
                emit(r"\draw[cl] " + chain(proj(np.vstack(P))) + ";")
        emit("}")
