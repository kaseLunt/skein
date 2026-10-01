import { describe, expect, test } from 'vitest';
import { ACTIVITY_CODE } from '../transport/frame';
import { PRIORITY, altitudeText, badgeText, droneLabel, tierOf, trackLabel } from './labels';

describe('label tiers (spec §9 rule 5)', () => {
  test('detail follows zoom', () => {
    expect(tierOf(20)).toBe('far');
    expect(tierOf(13)).toBe('mid');
    expect(tierOf(16)).toBe('mid');
    expect(tierOf(5)).toBe('near');
    expect(tierOf(2)).toBe('near');
  });

  test('searching drones become badges at the middle tier, every drone at the far tier', () => {
    expect(droneLabel(12, ACTIVITY_CODE.Search, 250, 'mid')).toBeNull();
    expect(droneLabel(12, ACTIVITY_CODE.Custody, 180, 'mid')).toEqual({ line1: 'D12', mono: true, line2: '', tone: 'plain', priority: PRIORITY.held });
    expect(droneLabel(12, ACTIVITY_CODE.Custody, 180, 'far')).toBeNull();
    // Near: everything labelled, with the altitude above ground.
    expect(droneLabel(7, ACTIVITY_CODE.Search, 249.6, 'near')?.line2).toBe('250 m');
    expect(droneLabel(7, ACTIVITY_CODE.Handover, 150, 'mid')).toEqual({ line1: 'D7', mono: true, line2: 'handover', tone: 'plain', priority: PRIORITY.alert });
  });

  test('every drone label at the near tier carries its altitude, a handover too', () => {
    expect(droneLabel(3, ACTIVITY_CODE.Custody, 182, 'near')).toEqual({ line1: 'D3', mono: true, line2: '180 m', tone: 'plain', priority: PRIORITY.held });
    expect(droneLabel(3, ACTIVITY_CODE.Handover, 182, 'near')?.line2).toBe('handover · 180 m');
    expect(droneLabel(3, ACTIVITY_CODE.Patrol, 96, 'near')).toEqual({ line1: 'D3', mono: true, line2: '100 m', tone: 'plain', priority: PRIORITY.search });
  });
});

describe('the altitude figure (spec §7.2)', () => {
  test('is the height above ground to the nearest 10 m, never below the ground', () => {
    expect(altitudeText(184.9)).toBe('180 m');
    expect(altitudeText(185)).toBe('190 m');
    expect(altitudeText(1004)).toBe('1000 m');
    expect(altitudeText(3)).toBe('0 m');
    expect(altitudeText(-6)).toBe('0 m');
  });
});

describe('track labels', () => {
  test('name the track by its station number (F38) and flag only exceptions', () => {
    expect(trackLabel(39, 12, 3, 0.4, true, false)).toEqual({ line1: 'T039', mono: true, line2: '', tone: 'plain', priority: PRIORITY.held });
    expect(trackLabel(39, 12, 3, 0.4, false, false)).toEqual({ line1: 'T039', mono: true, line2: 'unheld', tone: 'attention', priority: PRIORITY.alert });
    expect(trackLabel(39, 12, 3, 14.7, true, false)).toEqual({ line1: 'T039', mono: true, line2: 'stale 14 s', tone: 'ramp', priority: PRIORITY.alert, rampS: 14.7 });
    expect(trackLabel(39, 12, 3, 1, true, true)).toEqual({ line1: 'T039', mono: true, line2: 'HIGH', tone: 'plain', priority: PRIORITY.high });
  });

  test("a track with no station number (a drone's own, under View as) reads its own identity, never a T name", () => {
    expect(trackLabel(0, 12, 3, 0.4, true, false)).toEqual({ line1: 'D12·#3', mono: true, line2: '', tone: 'plain', priority: PRIORITY.held });
  });

  test('a high-priority track keeps its HIGH mark with any exception', () => {
    expect(trackLabel(7, 4, 1, 0.4, false, true)).toEqual({ line1: 'T007', mono: true, line2: 'unheld · HIGH', tone: 'attention', priority: PRIORITY.high });
    expect(trackLabel(7, 4, 1, 9.2, true, true)).toEqual({ line1: 'T007', mono: true, line2: 'stale 9 s · HIGH', tone: 'ramp', priority: PRIORITY.high, rampS: 9.2 });
  });

  test('outrank each other as selected > high priority > alerts > the rest', () => {
    expect(PRIORITY.selected).toBeGreaterThan(PRIORITY.high);
    expect(PRIORITY.high).toBeGreaterThan(PRIORITY.alert);
    expect(PRIORITY.alert).toBeGreaterThan(PRIORITY.held);
    expect(PRIORITY.held).toBeGreaterThan(PRIORITY.search);
  });
});

describe('badges', () => {
  test('count what they stand for', () => {
    expect(badgeText(0, 6)).toBe('6 searching');
    expect(badgeText(4, 2)).toBe('4 custody · 2 searching');
    expect(badgeText(3, 0)).toBe('3 custody');
    expect(badgeText(0, 2, 1)).toBe('2 searching · 1 idle');
  });
});

test("the exercise boundary's label ranks below every other, so it hides first (F15)", () => {
  for (const [kind, p] of Object.entries(PRIORITY)) if (kind !== 'boundary') expect(p, kind).toBeGreaterThan(PRIORITY.boundary);
});
