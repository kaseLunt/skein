// What the tour's scene search (tools/tour/scenes.mjs) computes with no run: the unbroken stretch of ticks a reading
// stands for, and a compass point in words. Tested in tools/tour/scenes.test.mjs.

/**
 * The unbroken stretch of indices round `at` on which `values` holds `value`: its first and its last index, or null
 * when `values[at]` is another value. `values` is indexed by tick and may have no entry before its first tick.
 */
export function stretchAround(values, at, value) {
  if (values[at] !== value) return null;
  let [from, until] = [at, at];
  while (values[from - 1] === value) from--;
  while (values[until + 1] === value) until++;
  return { from, until };
}

/** The first unbroken stretch of `value` in `values` that begins at index `from` or later, or null when there is none. */
export function firstStretch(values, from, value) {
  for (let i = Math.max(from, 0); i < values.length; i++) {
    if (values[i] === value && values[i - 1] !== value) return stretchAround(values, i, value);
    if (values[i] === value && i === from) return { from: i, until: stretchAround(values, i, value).until };
  }
  return null;
}

/** The eight compass points in words, clockwise from north, as a caption writes them. */
export const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/**
 * The compass point of the offset (`de` east, `dn` north), to the nearest of eight. Only its octant is read, by
 * comparing the two offsets and their doubles, so no angle is computed: a point is `north` when it lies within 22.5° of
 * north, where |de| < tan 22.5° × |dn|, and tan 22.5° is √2 − 1.
 */
export function compass(de, dn) {
  const T = Math.SQRT2 - 1;
  const [ae, an] = [Math.abs(de), Math.abs(dn)];
  if (ae <= T * an) return dn >= 0 ? 'north' : 'south';
  if (an <= T * ae) return de >= 0 ? 'east' : 'west';
  return `${dn >= 0 ? 'north' : 'south'}-${de >= 0 ? 'east' : 'west'}`;
}
