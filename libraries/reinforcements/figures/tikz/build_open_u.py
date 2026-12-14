"""Generate TikZ projections. Dimensions in mm. Reference example only."""

import numpy as np
from shapely import MultiPoint, union_all

from itertools import product
from math import pi, sqrt

# leg_length is the projected distance from the base centerline to the hook crown centerline.
D = 6
B = 12
R = (D + B) / 2
W = 74
p = 35
Lh = 17
leg_length = 70
h1 = h2 = leg_length - R


def line(a, b):
    return np.array([a, b])


def arc(x, y, a, b, r):
    t = np.deg2rad(np.linspace(a, b, 2 * int(abs(a - b)) + 1))
    return np.stack([x + r * np.cos(t), y + r * np.sin(t)], 1)


left = arc(-37 + R, h1, 45, 180, R)
right = arc(37 - R, h2, 0, 135, R)
parts = [
    line(left[0] + Lh * np.array([1, -1]) / sqrt(2), left[0]),
    left,
    line([-37, h1], [-37, R]),
    arc(-37 + R, R, 180, 270, R),
    line([-37 + R, 0], [37 - R, 0]),
    arc(37 - R, R, 270, 360, R),
    line([37, R], [37, h2]),
    right,
    line(right[-1], right[-1] + Lh * np.array([-1, -1]) / sqrt(2)),
]
P = [np.c_[np.full(len(a), 34.0), a + [52, 21]] for a in parts]
assert np.isclose(np.ptp(np.vstack(P)[:, 2]), leg_length)
L = W - 2 * R + pi * R + h1 + h2 - 2 * R + 1.5 * pi * R + 2 * Lh
assert abs(sum(np.linalg.norm(np.diff(a, axis=0), axis=1).sum() for a in P) - L) < 0.001
from shapely import LineString

for i, c in enumerate(parts):
    for j in range(i + 2, len(parts)):
        assert LineString(c).distance(LineString(parts[j])) > D
print("Hook centers, developed length:", h1, h2, L)
# Confirm the four contact radii and check the rest of the centerline.
for side in [-1, 1]:
    for z in [R, leg_length - R]:
        axis = np.array([side * (W / 2 - R), z])
        distances = np.linalg.norm(np.vstack(parts) - axis, axis=1)
        assert np.isclose(distances.min(), (D + B) / 2)
        assert np.count_nonzero(np.isclose(distances, R)) >= 180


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
with open("open_u_paths.tex", "w") as f:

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
        emit(r"\coordinate (refpt) at " + fmt(proj([34, 52, 21])) + ";")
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
                poly(union_all(shapes), "bar,fill=CivitaAxes!45!white")
                for j in [[0, 1], [7, 8]]:
                    poly(union_all([shapes[m] for m in j]))
                emit(r"\draw[cl] " + chain(proj(P[4] + off)) + ";")
            elif name == "Side":
                poly(union_all(shapes), "bar,fill=CivitaAxes!45!white")
                # Paint the far end before the near leg.
                poly(MultiPoint(proj(rings[-1][-1] + off)).convex_hull, "face")
                poly(union_all(shapes[:4]))
                emit(r"\draw[cl] " + chain(proj(P[2] + off)) + ";")
            else:
                poly(union_all(shapes))
                if name == "Iso":
                    poly(MultiPoint(proj(rings[0][0] + off)).convex_hull, "face")
                else:
                    emit(r"\draw[cl] " + chain(proj(np.vstack(P))) + ";")
        emit("}")
