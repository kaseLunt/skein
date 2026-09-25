/**
 * Semi-axes (m) and orientation of an uncertainty ellipse on the ground. `angle` is the major
 * axis's direction in radians, counter-clockwise from east toward north, which is also the
 * three.js rotation about +Y that turns a model's local +X onto that direction.
 */
export interface Ellipse {
  major: number;
  minor: number;
  angle: number;
}

/**
 * The `k`σ ellipse of the position covariance `[[cee, cen], [cen, cnn]]`, from the closed-form
 * eigen-decomposition of a symmetric 2 × 2 matrix. Writes into `out` so the frame loop never
 * allocates. Display only: the engine never sees the result.
 */
export function ellipseInto(out: Ellipse, cee: number, cen: number, cnn: number, k = 2): Ellipse {
  const mean = (cee + cnn) / 2;
  const radius = Math.hypot((cee - cnn) / 2, cen);
  out.major = k * Math.sqrt(Math.max(mean + radius, 0));
  out.minor = k * Math.sqrt(Math.max(mean - radius, 0));
  out.angle = 0.5 * Math.atan2(2 * cen, cee - cnn);
  return out;
}
