"""Generate TikZ projections. Dimensions in mm. Reference example only."""

import numpy as np
from shapely import MultiPoint, union_all
from scipy.spatial import cKDTree
from itertools import product
from math import pi, sqrt


D = 6
B = 12
R = (D + B) / 2
H = 66
W = 74
Lh = 17
p = 35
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
o = np.array([28, 24])
parts = [
    line(o + e - Lh * d, o + e),
    arc(28, 24, -45, 90),
    line([28, 33], [-28, 33]),
    arc(-28, 24, 90, 180),
    line([-37, 24], [-37, -24]),
    arc(-28, -24, 180, 270),
    line([-28, -33], [28, -33]),
    arc(28, -24, 270, 360),
    line([37, -24], [37, 24 - b]),
    line([37, 24 - b], [37, 24]),
    arc(28, 24, 0, 135),
    line(o - e, o - e - Lh * d),
]
lens = [17, 3 * q, 56, 2 * q, 48, 2 * q, 56, 2 * q, 48 - b, b, 3 * q, 17]


def path(i):
    a = parts[i]
    s = sum(lens[:i]) + np.linspace(0, lens[i], len(a))
    x = -3 * np.clip((17 + 4 * q + 56 + S - s) / S, 0, 1) + 3 * np.clip(
        (s - (17 + 4 * q + 112 + S + 2 * q)) / C, 0, 1
    )
    return np.c_[34 + x, a + [52, 54]]


P = [path(i) for i in range(len(parts))]


def sample(i):
    a = P[i]
    return np.stack(
        [
            np.interp(np.linspace(0, 1, 10001), np.linspace(0, 1, len(a)), v)
            for v in a.T
        ],
        1,
    )


for i in [0, 1, 2]:
    for j in [8, 9, 10, 11]:
        dist = cKDTree(sample(i)).query(sample(j))[0].min()
        print(i, j, dist)
        assert dist > 5.999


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
    return a[:, None, :] + 3 * (
        np.cos(theta)[:, None] * u[:, None, :] + np.sin(theta)[:, None] * v[:, None, :]
    )


rings = list(map(section, P))
with open("stirrup_paths.tex", "w") as f:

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
        emit(r"\coordinate (refpt) at " + fmt(proj([34, 52, 54])) + ";")
        for k in range(1 if name == "End" else 3):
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
                        r"\draw[CivitaBar,line width=.62pt] "
                        + chain(linework.simplify(0.025).coords)
                        + ";"
                    )
            if name == "End":
                for u, v in product([-28, 28], [-24, 24]):
                    emit(
                        r"\draw[longbar] "
                        + fmt(proj([0, 52 + u, 54 + v]))
                        + " circle[radius=4.8pt];"
                    )
                emit(r"\draw[cl] " + chain(proj(np.vstack(P))) + ";")
        emit("}")
