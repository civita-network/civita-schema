// Intrinsic checks in the component frame. Translations, rotations and closure
// reflections are isometries. No specimen or layout data enter this calculation.
import { closedInterference } from "./stirrup_closure.mjs";

const { PI, SQRT1_2: h, abs, hypot, min, max } = Math;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const difference = (a, b) => [a[0] - b[0], a[1] - b[1]];
const move = (a, t, s) => [a[0] + s * t[0], a[1] + s * t[1]];

// Planar sweeps have maximal cross-section at the midplane. A flat-ended
// straight is a rectangle there. Use its actual rim, never a spherical cap.
function tail(start, t, length, r) {
  const normal = [-t[1], t[0]];
  const center = move(start, t, length / 2);
  const support = (axis) => (abs(dot(t, axis)) * length) / 2 + abs(dot(normal, axis)) * r;
  const corners = [start, move(start, t, length)].flatMap((p) => [move(p, normal, r), move(p, normal, -r)]);
  function distance(p) {
    const v = difference(p, center);
    return hypot(max(0, abs(dot(t, v)) - length / 2), max(0, abs(dot(normal, v)) - r));
  }
  return { center, support, corners, distance, axes: [t, normal] };
}

// Subtraction of projected lengths can round exact -tol contact down.
// Bound coordinate roundoff only in contact tests, never in the strict
// length or pitch inequalities.
function penetrates(distance, required, tol, scale) {
  return distance < required - tol - 4 * Number.EPSILON * scale;
}

function overlap(a, b, tol) {
  const delta = difference(a.center, b.center);
  return [...a.axes, ...b.axes].every(axis => {
    const required = a.support(axis) + b.support(axis);
    const scale = required + abs(dot(a.center, axis)) + abs(dot(b.center, axis));
    return penetrates(abs(dot(delta, axis)), required, tol, scale);
  });
}

// A hook and its nominal cylinder fill the angular sector from the axis to
// the outer radius. Clip a return rectangle to that wedge before measuring
// radial distance. Disk clearance follows from the crosstie tangent bound or the stirrup disk tests.
function entersBend(rect, center, start, end, outer, tol) {
  let poly = rect.corners.map((p) => difference(p, center));
  [poly[2], poly[3]] = [poly[3], poly[2]];
  for (const inward of [start, end]) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length];
      const da = dot(a, inward) - tol,
        db = dot(b, inward) - tol;
      if (da > 0) out.push(a);
      if (da > 0 !== db > 0) out.push(move(a, difference(b, a), da / (da - db)));
    }
    poly = out;
  }
  return poly.some((a, i) => {
    const edge = difference(poly[(i + 1) % poly.length], a);
    const closest = move(a, edge, max(0, min(1, -dot(a, edge) / (dot(edge, edge) || 1))));
    return hypot(...closest) < outer - tol;
  });
}

function tieGeometry(p, R, r, B, tol, error) {
  const straight = p.length - 2 * R;
  if (!(straight > 0)) return error("straight_length", "length", "Require length > 2R");
  const hooks = [p.end_1, p.end_2].map((end, i) => {
    const side = i === 0 ? -1 : 1;
    const turn = end.hook_turn === "clockwise" ? -1 : 1;
    const up = side * turn;
    const center = [(side * straight) / 2, up * R];
    // Exact quadrantal directions also avoid spurious projections of long 180° tails.
    const [sin, cos] = end.hook_angle === 90 ? [1, 0] : end.hook_angle === 135 ? [h, -h] : [0, -1];
    const start = move(center, [side * sin, -up * cos], R);
    const direction = [side * cos, up * sin];
    const line = tail(start, direction, end.hook_tail_length, r);
    return { center, line, side, up, direction, run: R * end.hook_angle * (PI / 180) + end.hook_tail_length };
  });
  const [a, b] = hooks;
  if (penetrates(hypot(...difference(a.center, b.center)), B, tol, p.length))
    error("longitudinal_overlap", "length", "The axes implied by length and both hook turns are closer than longitudinal_bar_nominal_diameter");
  // The two arcs lie beyond opposite central tangencies. A returning tail
  // can reach the other hook, or the other tail, even for disjoint cylinders.
  // Every outgoing ray stays beyond the supporting tangent of its bend.
  // Both the main straight and the other nominal disk are in the inward
  // half-plane of that tangent shifted inward by r (see library README).
  // The opposite hook extends outside its disk and must still be checked.
  if (overlap(a.line, b.line, tol))
    error("tail_overlap", "end_2", "The tails of end_1 and end_2 overlap. Check both hook_tail_length values, turns, angles and length.");
  for (const [i, hook] of hooks.entries()) {
    const other = hooks[1 - i];
    if (entersBend(
      hook.line,
      other.center,
      [other.side, 0],
      other.direction.map((x) => -x),
      R + r,
      tol,
    ))
      error("hook_interference", "end_" + (i + 1),
        `The tail of end_${i+1} intersects the bend of end_${2-i}. Check length and both hook geometries.`);
  }
  // The crown extrema are at 90°. The remaining extrema occur on the
  // incoming sections or on the outgoing tangency and tip rims.
  const points = hooks.flatMap(({ line, center, side, up }) => [
    ...line.corners,
    move(center, [side, 0], R + r),
    [center[0], -up * r],
  ]);
  function extent(i) {
    const coords = points.map((point) => point[i]);
    return max(...coords) - min(...coords);
  }
  return {
    straight_length: straight,
    overall_width: extent(0),
    overall_height: extent(1),
    developed_piece_length: straight + a.run + b.run,
  };
}

function stirrupGeometry(p, R, r, B, tol, error) {
  const closed = p.profile === "closed_rectangular";
  const W = closed ? p.width : p.base_width,
    H = closed ? p.height : p.leg_length;
  const w = W - 2 * R,
    k = H - 2 * R,
    L = p.hook_tail_length;
  if (!(w > 0 && k > 0) || w < B - tol || k < B - tol)
    return error(
      "longitudinal_overlap",
      closed ? "width" : "base_width",
      "Require positive runs and separated corner cylinders",
    );
  if (closed && !(k > R)) return error("ramp_fit", "height", "Require height > 3R for the closing ramp");
  // Only the two returns approach the interior of the rectangle. All other
  // projected sides and quarter bends are external tangents and concentric
  // arcs of the convex hull of the four longitudinal disks.
  const bars = [
    [0, 0],
    [-w, 0],
    [0, -k],
    [-w, -k],
  ];
  const returns = closed
    ? [tail([R * h, -R * h], [-h, -h], L, r), tail([-R * h, R * h], [-h, -h], L, r)]
    : [tail([-R * h, R * h], [-h, -h], L, r), tail([-w + R * h, R * h], [h, -h], L, r)];
  if (returns.some((line) => bars.some((c) => line.distance(c) < B / 2 - tol)))
    error("longitudinal_interference", "hook_tail_length", "Tail penetrates a nominal longitudinal cylinder");
  let length;
  if (closed) {
    const q = (PI * R) / 4,
      S = k + 2 * q,
      Sc = k + q - R;
    const extra = (s) => hypot(s, r) - s;
    length = 2 * w + 2 * k + 3 * PI * R + 2 * L + extra(S) + extra(Sc);
    if (returns.some((line) => line.corners.some(([x, y]) => x < -w - R - r - tol || y < -k - R - r - tol)))
      error("tail_envelope", "hook_tail_length", "Tail extends outside the closed envelope");
    const collision = closedInterference(w, k, R, r, L, tol);
    if (collision === "junction")
      return error("junction", "height", "A bisector cut does not span the extended section");
    if (collision === "resolution")
      return error("resolution", "height", "Unable to resolve closure clearance");
    if (collision)
      error("closure_interference", "hook_tail_length", "Closed return intersects the swept bar");
  } else {
    length = w + 2 * k + 2.5 * PI * R + 2 * L;
    // Symmetry puts the minimum horizontal separation at the inner tip rims.
    const gap = w - Math.SQRT2 * (R + L + r);
    if (gap < -tol - 4 * Number.EPSILON * w) error("opening", "hook_tail_length", "U returns interpenetrate");
    const base = tail([-w, -k - R], [1, 0], w, r);
    if (
      returns.some(
        (line) =>
          overlap(line, base, tol) ||
          entersBend(line, bars[2], [1, 0], [0, -1], R + r, tol) ||
          entersBend(line, bars[3], [-1, 0], [0, -1], R + r, tol),
      )
    )
      error("base_interference", "hook_tail_length", "U return intersects the base");
  }
  return {
    corner_radius: R,
    overall_width: W + 2 * r,
    overall_height: H + 2 * r,
    developed_piece_length: length,
  };
}

// D is the nominal diameter from the shared section resolver; sectionField names the submitted
// section input that determined it, for error paths only.
export function transverseGeometry(p, D, errors, sectionField = "bar_nominal_diameter") {
  const B = p.longitudinal_bar_nominal_diameter,
    r = D / 2,
    R = r + B / 2;
  const tol = max(1e-8, 1e-6 * D);
  const thickness = p.profile === "closed_rectangular" ? 2 * D : D;
  function error(code, field, message) {
    errors.push({ code, path: "/" + field, message });
  }
  if (!(R > r && Number.isFinite(R)))
    return error("section_range", "longitudinal_bar_nominal_diameter", "Unresolvable radius");
  const dimensions = [
    [sectionField, D],
    ["longitudinal_bar_nominal_diameter", B],
    ["width", p.width], ["height", p.height], ["base_width", p.base_width],
    ["leg_length", p.leg_length], ["length", p.length], ["hook_tail_length", p.hook_tail_length],
    ["end_1/hook_tail_length", p.end_1?.hook_tail_length],
    ["end_2/hook_tail_length", p.end_2?.hook_tail_length],
  ];
  const [field, scale] = dimensions.reduce((a, b) => b[1] > a[1] ? b : a);
  if (scale * Number.EPSILON > tol / 16)
    return error("resolution", field,
      `${field.replace("/", ".")} is too large relative to the contact tolerance for the resolved bar diameter.`);
  // Identical planar pieces occupy D. Closed pieces span ±D/2 plus the
  // section radius. The strict envelope test separates every pair at once.
  if (p.piece_count > 1 && p.piece_spacing <= thickness)
    return error("piece_spacing", "piece_spacing", "piece_spacing must strictly exceed the overall_thickness of one piece");
  const result = (p.profile ? stirrupGeometry : tieGeometry)(p, R, r, B, tol, error);
  if (!result || errors.length) return;
  return {
    ...result,
    hook_radius: R,
    overall_thickness: thickness,
    total_developed_length: p.piece_count * result.developed_piece_length,
    set_extent: thickness + (p.piece_count - 1) * (p.piece_spacing ?? 0),
  };
}
