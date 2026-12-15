// Canonical closed stirrup, origin on the closure bar. Coordinates are along
// reflected U, V and the positive spacing axis. The ordinary perimeter is a
// convex rounded rectangle in projection with R > r = D/2. Its normal strips
// have disjoint interiors. The two returns are D apart in depth. The only
// remaining nonlocal pairs are a return vs the perimeter, on either side.
const { PI, SQRT1_2: h, cos, sin, hypot, min, max, abs } = Math;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);

// Parameter s is projected length. The section basis is the outward radial
// direction and the unit binormal of the space curve (including on helices).
function run(x, y, z, angle, length, slope, radius = 0) {
  const scale = 1 / hypot(1, slope);
  function point(s, a, r) {
    const t = angle + (radius ? s / radius : 0);
    const radial = radius + r * cos(a),
      vertical = r * sin(a) * scale;
    const along = (radius ? 0 : s) - vertical * slope;
    return [
      x + radial * cos(t) - along * sin(t),
      y + radial * sin(t) + along * cos(t),
      z + s * slope + vertical,
    ];
  }
  function tangent(s) {
    const t = angle + (radius ? s / radius : 0);
    return [-sin(t) * scale, cos(t) * scale, slope * scale];
  }
  return { point, tangent, length, slope, radius, planes: [], lo: 0, hi: length };
}

// Extend both sweeps and intersect their closed solids with complementary
// half spaces. Their union includes both traces on the plane, including any
// exposed annulus where a helix and a planar bend have unequal cut profiles.
function trim(before, after, r, tol) {
  const at = after.point(0, 0, 0);
  const a = before.tangent(before.length),
    b = after.tangent(0);
  const normal = a.map((v, i) => v + b[i]);
  const side = (p) => dot(normal, sub(p, at));
  before.planes.push((p) => -side(p));
  after.planes.push(side);
  // On circular portions the next 45° bounds the cut. For a line use
  // the exact maximum axial reach of the oblique cut.
  const reach = (piece) =>
    piece.radius ? (piece.radius * PI) / 4 : (r * hypot(...sub(a, b))) / hypot(...normal);
  before.hi += reach(before);
  after.lo -= reach(after);
  // A cut must span every section fiber, including the inside of a bend.
  // At a fixed station the signed plane coordinate is c + A cos(a) + B sin(a).
  // Bound its complete disk analytically, without sampling the perimeter.
  const extent = (piece, s, sign) => {
    const c = side(piece.point(s, 0, 0));
    const a = side(piece.point(s, 0, r)) - c,
      b = side(piece.point(s, PI / 2, r)) - c;
    return sign * c - hypot(a, b);
  };
  return (
    hypot(...sub(before.point(before.length, 0, 0), at)) <= tol &&
    extent(before, before.hi, 1) >= -tol &&
    extent(after, after.lo, -1) >= -tol
  );
}

// Test the two independent coordinates of the body surface against the
// complete return, analytically eliminating its curve parameter. Each patch
// lies within 'err' of the convex hull of its corners by linear interpolation
// in each direction (max second derivative times interval squared / 8).
// Support planes prune separated patches, including grazing flat ends.
function hits(piece, R, r, L, tol, swap, budget) {
  const transform = swap ? ([x, y, z]) => [y, x, -z] : (p) => p;
  const at = (s, a) => piece.point(s, a, r);
  const curvature = piece.radius ? (R + 2 * r) / R / R : 0;
  const limit = r - tol;
  if (limit <= 0) return false;
  function search(s0, s1, a0, a1, depth) {
    if (--budget.remaining < 0) return true;
    const ds = s1 - s0,
      da = a1 - a0;
    const err = (curvature * ds * ds + r * da * da) / 8;
    const corners = [at(s0, a0), at(s0, a1), at(s1, a0), at(s1, a1)];
    for (const plane of piece.planes) if (corners.every((p) => plane(p) < -2 * err)) return false;
    const points = corners.map(transform);
    const s = (s0 + s1) / 2,
      a = (a0 + a1) / 2;
    const mid = at(s, a);
    const [x, y, z] = transform(mid);
    // In return coordinates, z=-r. The outgoing tail lies on
    // (x-y)/sqrt(2)=R and runs from t=0 to t=L along -(1,1)/sqrt(2).
    const t = -(x + y) * h,
      u = (x - y) * h - R,
      v = z + r;
    const inside = piece.planes.every((plane) => plane(mid) >= 0);
    if (inside && t >= 0 && t <= L && hypot(u, v) < limit) return true;
    if (inside && t <= 0 && y <= 0 && hypot(hypot(x, y) - R, v) < limit) return true;
    const beyond = (fn, bound) => points.every((p) => fn(...p) > bound + err);
    if (beyond((x, y, z) => z + r, limit) || beyond((x, y, z) => -z - r, limit)) return false;
    const norm = hypot(u, v);
    const tail =
      !beyond((x, y) => (x + y) * h, 0) &&
      !beyond((x, y) => -(x + y) * h, L) &&
      !(norm > 0 && beyond((x, y, z) => (u * ((x - y) * h - R) + v * (z + r)) / norm, limit));
    // The remaining 45° of the hook lies in y<=0, x+y>=0. The
    // shared quadrant and the opposing constant-offset side are tangent.
    let bend = !beyond((x, y) => y, 0) && !beyond((x, y) => -(x + y) * h, 0);
    if (bend) {
      const rho = hypot(x, y),
        radial = rho - R;
      const scale = hypot(radial, v);
      if (
        radial >= 0 &&
        scale > 0 &&
        beyond((X, Y, Z) => (radial * ((X * x + Y * y) / rho - R) + v * (Z + r)) / scale, limit)
      )
        bend = false;
      // Convex radial distance is maximized at a corner of the hull.
      if (
        radial < 0 &&
        points.every(([X, Y, Z]) => (radial * (hypot(X, Y) - R) + v * (Z + r)) / scale > limit + err)
      )
        bend = false;
    }
    if (!tail && !bend) return false;
    // Unresolved contact at the classification boundary is limited by the
    // numerical precision of the surface coordinates.
    const span = hypot(1, piece.slope) * ds * (piece.radius ? 1 + (2 * r) / R : 1);
    if (max(span, r * da) < tol * 0.001 || depth >= 110) return false;
    if (span > r * da) return search(s0, s, a0, a1, depth + 1) || search(s, s1, a0, a1, depth + 1);
    return search(s0, s1, a0, a, depth + 1) || search(s0, s1, a, a1, depth + 1);
  }
  for (let i = 0; i < 4; i++)
    if (search(piece.lo, piece.hi, (i * PI) / 2, ((i + 1) * PI) / 2, 0)) return true;
  return false;
}

export function closedInterference(w, k, R, r, L, tol) {
  const q = (PI * R) / 4,
    m = r / (k + 2 * q),
    n = r / (k + q - R);
  const pieces = [
    run(0, R, -r, PI / 2, w, 0),
    run(-w, 0, -r, PI / 2, q, 0, R),
    run(-w, 0, -r, (3 * PI) / 4, q, m, R),
    run(-w, 0, -r + q * m, PI, k, m),
    run(-w, -k, -q * m, PI, q, m, R),
    run(-w, -k, 0, (5 * PI) / 4, q, 0, R),
    run(-w, -k - R, 0, (3 * PI) / 2, w, 0),
    run(0, -k, 0, (3 * PI) / 2, q, 0, R),
    run(0, -k, 0, (7 * PI) / 4, q, n, R),
    run(R, -k, q * n, 0, k - R, n),
    run(R, -R, r, 0, R, 0),
  ];
  for (const i of [2, 5, 8, 10]) {
    if (!trim(pieces[i - 1], pieces[i], r, tol)) return "junction";
  }
  const budget = { remaining: 200000 };
  const collision = pieces.some(
    (piece) => hits(piece, R, r, L, tol, false, budget) || hits(piece, R, r, L, tol, true, budget),
  );
  return budget.remaining < 0 ? "resolution" : collision;
}
