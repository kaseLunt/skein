import { describe, expect, test } from 'vitest';
import { FIT_INSET } from './cameraMath';
import { MID_TIER_MPP, flightScale, groundOffset, insetCentre, stageTarget } from './flight';

describe('flying the camera (design §5 F35)', () => {
  test('the camera looks where the goal stands at the inset centre, on a north-up map and on a turned one', () => {
    // To 1e-9 m: 0.1 px/m has no exact binary value, so the inverse lands an ulp or two off (−159.99999999999997).
    const near = (v: number) => expect.closeTo(v, 9);
    // North up at 10 m/px: east is +x, north −y. The inset centre is 16 px left of the canvas's and 12 px below it.
    const north: [number, number, number, number] = [0.1, 0, 0, -0.1];
    expect(groundOffset(north, -16, 12)).toEqual({ de: near(-160), dn: near(-120) });
    expect(stageTarget({ e: 1000, n: 2000 }, north, -16, 12)).toEqual({ e: near(1160), n: near(2120) });
    // Turned so north points right and east down.
    const turned: [number, number, number, number] = [0, 0.1, 0.1, 0];
    expect(groundOffset(turned, 10, 0)).toEqual({ de: near(0), dn: near(100) });
  });

  test("the inset centre is the visible stage's, less the fit's inset", () => {
    // The inset is 56 px at the top (the lens bar's row) and 24 px elsewhere (`FIT_INSET`).
    expect([FIT_INSET.top, FIT_INSET.left, FIT_INSET.right, FIT_INSET.bottom]).toEqual([56, 24, 24, 24]);
    expect(insetCentre(1552, 744, { left: 272, top: 0, right: 1232, bottom: 744 })).toEqual({ dx: -24, dy: 16 });
  });

  test('a fly keeps the scale, except for a badged drone (the middle tier), a box, a fit and a zoom step', () => {
    const at = { mpp: 20, drone: false, insetW: 900, insetH: 660, fitMpp: 15.4, minMpp: 0.5, maxMpp: 23 };
    expect(flightScale({ kind: 'selection' }, at)).toBe(20);
    expect(flightScale({ kind: 'selection' }, { ...at, drone: true })).toBe(MID_TIER_MPP);
    expect(flightScale({ kind: 'selection' }, { ...at, mpp: 8, drone: true })).toBe(8);
    expect(flightScale({ kind: 'box', e0: 0, n0: 0, e1: 900, n1: 330 }, at)).toBe(1.25);
    expect(flightScale({ kind: 'fit' }, at)).toBe(15.4);
    expect([flightScale({ kind: 'zoom', factor: 2 }, at), flightScale({ kind: 'zoom', factor: 0.5 }, at)]).toEqual([10, 23]);
  });
});
