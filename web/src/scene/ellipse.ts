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
  if (!Number.isFinite(cee) || !Number.isFinite(cen) || !Number.isFinite(cnn)) {
    out.major = 0;
    out.minor = 0;
    out.angle = 0;
    return out;
  }
  const mean = (cee + cnn) / 2;
  const radius = Math.hypot((cee - cnn) / 2, cen);
  const major = k * Math.sqrt(Math.max(mean + radius, 0));
  const minor = k * Math.sqrt(Math.max(mean - radius, 0));
  const angle = 0.5 * Math.atan2(2 * cen, cee - cnn);
  // Defence in depth (Review Focus 2, as Task 4's linalg NaN guard): a finite input should
  // always give a finite ellipse, but a non-finite result here must never reach Tracks.tsx's
  // instance matrices, so fall back to a zero-size ellipse rather than propagate it.
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(angle)) {
    out.major = 0;
    out.minor = 0;
    out.angle = 0;
    return out;
  }
  out.major = major;
  out.minor = minor;
  out.angle = angle;
  return out;
}
