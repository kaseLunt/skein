import { describe, expect, test } from 'vitest';
import { ACTIVITY_CODE } from '../transport/frame';
import { countsHidden } from './LabelLayer';
import { COVER_PRIORITY } from './labelSolver';
import { LAST_WORD, PRIORITY, ageClock, altitudeAmplifier, altitudeText, areaLabelText, badgeText, droneGhostLabel, droneLabel, ghostLabel, groupLabel, lostLabel, notInPictureText, stationLabel, tierOf, trackLabel } from './labels';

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
    expect(droneLabel(7, ACTIVITY_CODE.Search, 249.6, 'near')?.line2).toBe('250 M AGL');
    expect(droneLabel(7, ACTIVITY_CODE.Handover, 150, 'mid')).toEqual({ line1: 'D7', mono: true, line2: 'HANDOVER', tone: 'plain', priority: PRIORITY.alert });
  });

  test('every drone label at the near tier carries its altitude, a handover too', () => {
    expect(droneLabel(3, ACTIVITY_CODE.Custody, 182, 'near')).toEqual({ line1: 'D3', mono: true, line2: '180 M AGL', tone: 'plain', priority: PRIORITY.held });
    expect(droneLabel(3, ACTIVITY_CODE.Handover, 182, 'near')?.line2).toBe('HANDOVER · 180 M AGL');
    expect(droneLabel(3, ACTIVITY_CODE.Patrol, 96, 'near')).toEqual({ line1: 'D3', mono: true, line2: '100 M AGL', tone: 'plain', priority: PRIORITY.search });
  });
});

describe('the altitude figure (spec §7.2)', () => {
  test('is the height above ground to the nearest 10 m, never below the ground, its datum named as every height is (Task 8 review m-6)', () => {
    expect(altitudeText(184.9)).toBe('180 m AGL');
    expect(altitudeText(185)).toBe('190 m AGL');
    expect(altitudeText(1004)).toBe('1000 m AGL');
    expect(altitudeText(3)).toBe('0 m AGL');
    expect(altitudeText(-6)).toBe('0 m AGL');
  });

  test('on the map it is an amplifier: the same figure in upper case with its datum (2525D field X; C14)', () => {
    expect([altitudeAmplifier(184.9), altitudeAmplifier(185), altitudeAmplifier(1004), altitudeAmplifier(3), altitudeAmplifier(-6)]).toEqual(['180 M AGL', '190 M AGL', '1000 M AGL', '0 M AGL', '0 M AGL']);
  });
});

describe('one age format (C14)', () => {
  test('whole seconds, minutes unbounded, never below 0:00: it changes at most once a second (rule 7)', () => {
    expect([ageClock(0), ageClock(9.99), ageClock(12.4), ageClock(59.9), ageClock(60), ageClock(725.2), ageClock(3600), ageClock(-3)]).toEqual(['0:00', '0:09', '0:12', '0:59', '1:00', '12:05', '60:00', '0:00']);
  });
});

describe('track labels', () => {
  test('name the track by its station number (F38) and flag only exceptions', () => {
    expect(trackLabel(39, 12, 3, 0.4, true, false)).toEqual({ line1: 'T039', mono: true, line2: '', tone: 'plain', priority: PRIORITY.held });
    expect(trackLabel(39, 12, 3, 0.4, false, false)).toEqual({ line1: 'T039', mono: true, line2: 'UNHELD', tone: 'attention', priority: PRIORITY.alert });
    expect(trackLabel(39, 12, 3, 14.7, true, false)).toEqual({ line1: 'T039', mono: true, line2: 'STALE 0:14', tone: 'attention', priority: PRIORITY.alert });
    expect(trackLabel(39, 12, 3, 1, true, true)).toEqual({ line1: 'T039', mono: true, line2: 'HIGH', tone: 'plain', priority: PRIORITY.high });
  });

  test("a track with no station number (a drone's own, under View as) reads its own identity, never a T name", () => {
    expect(trackLabel(0, 12, 3, 0.4, true, false)).toEqual({ line1: 'D12·#3', mono: true, line2: '', tone: 'plain', priority: PRIORITY.held });
  });

  test('a high-priority track keeps its HIGH mark with any exception', () => {
    expect(trackLabel(7, 4, 1, 0.4, false, true)).toEqual({ line1: 'T007', mono: true, line2: 'UNHELD · HIGH', tone: 'attention', priority: PRIORITY.high });
    // Stale from 10 s now (OD22): past the step, as 9.2 s was past the old 5 s one.
    expect(trackLabel(7, 4, 1, 12.4, true, true)).toEqual({ line1: 'T007', mono: true, line2: 'STALE 0:12 · HIGH', tone: 'attention', priority: PRIORITY.high });
    expect(trackLabel(7, 4, 1, 0.4, true, true, true)).toEqual({ line1: 'T007', mono: true, line2: '1 OF 2 · HIGH', tone: 'attention', priority: PRIORITY.high });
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
    expect(badgeText(0, 6)).toBe('6 SEARCHING');
    expect(badgeText(4, 2)).toBe('4 CUSTODY · 2 SEARCHING');
    expect(badgeText(3, 0)).toBe('3 CUSTODY');
    expect(badgeText(0, 2, 1)).toBe('2 SEARCHING · 1 IDLE');
  });
});

describe('a silent drone says how long since the station heard it (M2 §9, OD22; upper case, S6)', () => {
  test('`LAST 0:42` in the attention ink at the alert priority; with its height at the near tier', () => {
    expect(LAST_WORD).toBe('LAST');
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'near', 42.9)).toEqual({ line1: 'D37', mono: true, line2: 'LAST 0:42 · 250 M AGL', tone: 'attention', priority: PRIORITY.alert });
    expect(droneLabel(37, ACTIVITY_CODE.Search, 251, 'mid', 42.9)?.line2).toBe('LAST 0:42');
    expect(droneLabel(37, ACTIVITY_CODE.Search, 251, 'mid', 725)?.line2).toBe('LAST 12:05');
  });

  test("a grouped drone leaves the middle tier to its group's label; every drone is badged at the far tier, the silent counted out", () => {
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'mid', 42.9, true)).toBeNull();
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'far', 42.9)).toBeNull();
    expect(badgeText(4, 2, 0, 3)).toBe('4 CUSTODY · 2 SEARCHING · 3 OUT');
  });

  test("at the near tier a grouped drone's own label ranks just below the alert, its alert riding on its group's label: above every held label, under the cover pass, never a hidden alert; an ungrouped one keeps the alert's rank (the controller's ruling on Task 13: Far Valleys' near-tier crowding; Q1's precedent)", () => {
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'near', 42.9, true)).toEqual({ line1: 'D37', mono: true, line2: 'LAST 0:42 · 250 M AGL', tone: 'attention', priority: PRIORITY.grouped });
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'near', 42.9, false)?.priority).toBe(PRIORITY.alert);
    // Its group's label stays the alert, so it places first; the member places after it and above every held label.
    expect(groupLabel(4, 42.2).priority).toBe(PRIORITY.alert);
    expect(PRIORITY.areaPending < PRIORITY.grouped && PRIORITY.grouped < PRIORITY.alert && PRIORITY.grouped > PRIORITY.held).toBe(true);
    // Below the cover pass's rank and the hidden-alert count's: it yields to crowding and is never counted hidden.
    expect(PRIORITY.grouped).toBeLessThan(COVER_PRIORITY);
    expect(countsHidden(PRIORITY.grouped)).toBe(false);
  });

  test("a group's label counts its drones and says when the station last heard any of them (M2 §9)", () => {
    expect(groupLabel(4, 42.2)).toEqual({ line1: '4 OUT', mono: false, line2: 'LAST 0:42', tone: 'attention', priority: PRIORITY.alert });
  });
});

test("the exercise boundary's label ranks below every other but the MGRS grid's figures, so it hides first among them (F15; D3)", () => {
  for (const [kind, p] of Object.entries(PRIORITY)) if (kind !== 'boundary' && kind !== 'grid') expect(p, kind).toBeGreaterThan(PRIORITY.boundary);
  expect(PRIORITY.grid).toBeLessThan(PRIORITY.boundary);
});

describe('map amplifiers in upper case, one age format (2525D §5.3.6; C14)', () => {
  test("a track's line 2: UNHELD, STALE 0:12, 1 OF 2, HIGH, each with HIGH after it where set; nothing while fresh and met", () => {
    const line2 = (age: number, held: boolean, high = false, short = false) => trackLabel(39, 12, 3, age, held, high, short).line2;
    expect([line2(3, false), line2(12.4, true), line2(3, true, false, true), line2(3, true, true), line2(12.4, true, true), line2(9.9, true)]).toEqual(['UNHELD', 'STALE 0:12', '1 OF 2', 'HIGH', 'STALE 0:12 · HIGH', '']);
    expect(trackLabel(39, 12, 3, 12.4, true, false).tone).toBe('attention');
    expect(ageClock(72.9)).toBe('1:12');
  });

  test('the worst condition wins (ruling 3): unheld over stale, stale over short, and HIGH after any (Task 2 review m-4)', () => {
    const line2 = (age: number, held: boolean, short: boolean, high = false) => trackLabel(39, 12, 3, age, held, high, short).line2;
    expect([line2(12.4, false, true), line2(12.4, false, false), line2(12.4, true, true), line2(3, true, true), line2(12.4, false, true, true)]).toEqual(['UNHELD', 'UNHELD', 'STALE 0:12', '1 OF 2', 'UNHELD · HIGH']);
  });

  test("a drone's altitude carries its datum; a handover says so; cluster badges are upper case", () => {
    expect(droneLabel(37, ACTIVITY_CODE.Custody, 251, 'near')?.line2).toBe('250 M AGL');
    expect(droneLabel(37, ACTIVITY_CODE.Handover, 251, 'near')?.line2).toBe('HANDOVER · 250 M AGL');
    expect(badgeText(4, 2, 1)).toBe('4 CUSTODY · 2 SEARCHING · 1 IDLE');
  });
});

test('an untracked ghost reads V8 · NOT IN PICTURE, just below a selected or HIGH label; a tracked one V4 at the lowest (design §4.5)', () => {
  expect(ghostLabel(7, true)).toEqual({ line1: 'V8', mono: true, line2: 'NOT IN PICTURE', tone: 'truth', priority: PRIORITY.untracked });
  expect(ghostLabel(3)).toEqual({ line1: 'V4', mono: true, line2: '', tone: 'truth', priority: PRIORITY.ghost });
  expect(PRIORITY.high > PRIORITY.untracked && PRIORITY.untracked > PRIORITY.alert).toBe(true);
  // No other label stands at its priority, so the layer can count the placed untracked labels by it (`writeLabels`).
  expect(Object.entries(PRIORITY).filter(([, p]) => p === PRIORITY.untracked).map(([k]) => k)).toEqual(['untracked']);
});

test("a drone ghost reads D37 over TRUE POSITION in the truth gray at the lowest priority, as a tracked vehicle ghost's (U1)", () => {
  expect(droneGhostLabel(37)).toEqual({ line1: 'D37', mono: true, line2: 'TRUE POSITION', tone: 'truth', priority: PRIORITY.ghost });
});

test("an area's label: its name, its priority and the drones inside, the Areas list's `44 inside`, heard in words; a pending area's the same with pending for its priority (OD43)", () => {
  expect(areaLabelText('Highway corridor · P2', 44, false)).toEqual({ line1: 'Highway corridor · P2 · 44', line2: '', tone: 'plain', priority: PRIORITY.area, heard: ' drones inside' });
  // None inside reads 0, never a blank; one drone is one drone.
  expect(areaLabelText('Junction watch · P1', 0, false)).toEqual({ line1: 'Junction watch · P1 · 0', line2: '', tone: 'plain', priority: PRIORITY.area, heard: ' drones inside' });
  expect(areaLabelText('North road · P2', 1, false).heard).toBe(' drone inside');
  // A pending area: the figure as the Areas list shows it on its pending row, its own rank.
  expect(areaLabelText('Junction west · pending', 3, true)).toEqual({ line1: 'Junction west · pending · 3', line2: '', tone: 'plain', priority: PRIORITY.areaPending, heard: ' drones inside' });
  // What a screen reader hears: the words, then the unseen ones after them.
  const heard = (t: { line1: string; heard?: string }) => `${t.line1}${t.heard ?? ''}`;
  expect([heard(areaLabelText('Highway corridor · P2', 44, false)), heard(areaLabelText('North road · P2', 1, false))]).toEqual(['Highway corridor · P2 · 44 drones inside', 'North road · P2 · 1 drone inside']);
  // None yet (Task 12e: under View as, before the frame holds the viewed drone's answer): its name and priority alone, heard
  // as they read, never a 0 the frame does not hold.
  expect(areaLabelText('Highway corridor · P2', null, false)).toEqual({ line1: 'Highway corridor · P2', line2: '', tone: 'plain', priority: PRIORITY.area });
  expect(areaLabelText('Junction west · pending', null, true)).toEqual({ line1: 'Junction west · pending', line2: '', tone: 'plain', priority: PRIORITY.areaPending });
});

test("the lens bar's count of untracked vehicles out of sight: `2 not in picture`, and nothing at none (design §4.5)", () => {
  expect([notInPictureText(2), notInPictureText(12), notInPictureText(1), notInPictureText(0)]).toEqual(['2 not in picture', '12 not in picture', '1 not in picture', '']);
});

test("a lost track's label: its number, then LOST · LAST MEASURED and the time, in text ink at the alert priority (ruling 4)", () => {
  expect(lostLabel(41, 2800, 10)).toEqual({ line1: 'T041', mono: true, line2: 'LOST · LAST MEASURED T+04:40', tone: 'plain', priority: PRIORITY.alert });
  // The real case (Task 1 review): Cut Off seed 1's T006, last measured at tick 2,999.
  expect([lostLabel(6, 2999, 10).line1, lostLabel(6, 2999, 10).line2]).toEqual(['T006', 'LOST · LAST MEASURED T+04:59']);
});

test("the station's label says its mast is up (U12)", () => {
  expect(stationLabel(null)).toEqual({ line1: 'GS', mono: true, line2: '', tone: 'plain', priority: PRIORITY.station });
  expect(stationLabel(90).line2).toBe('MAST 90 M');
});


test('M2b degraded labels keep uppercase amplifiers and reserve amber for custody dependence', () => {
  expect(droneLabel(7, ACTIVITY_CODE.Search, 250, 'far', null, false, 'jammed', 0, false)).toMatchObject({ line1: 'D7', line2: 'JAMMED', tone: 'plain' });
  expect(droneLabel(7, ACTIVITY_CODE.Custody, 250, 'mid', null, false, 'deaf', 14, true)).toMatchObject({ line2: 'DEAF 0:14', tone: 'attention' });
  expect(droneLabel(7, ACTIVITY_CODE.Custody, 250, 'near', null, false, 'jammed')?.line2).toBe('JAMMED · 250 M AGL');
  // A deaf drone that has never heard the station has no clock to read: DEAF alone, never DEAF 0:00 (counted from tick 0).
  expect(droneLabel(7, ACTIVITY_CODE.Search, 250, 'far', null, false, 'deaf', null, false)).toMatchObject({ line2: 'DEAF' });
  expect(droneLabel(7, ACTIVITY_CODE.Search, 250, 'near', null, false, 'deaf', null, false)?.line2).toBe('DEAF · 250 M AGL');
  // Amber and the alert rank go together; a degraded drone nothing depends on ranks as its activity does (M2 §9).
  for (const [condition, text] of [['jammed', 'JAMMED'], ['deaf', 'DEAF 0:14']] as const) {
    expect(droneLabel(7, ACTIVITY_CODE.Search, 250, 'mid', null, false, condition, 14, true)).toMatchObject({ line2: text, tone: 'attention', priority: PRIORITY.alert });
    expect(droneLabel(7, ACTIVITY_CODE.Custody, 250, 'mid', null, false, condition, 14, false)).toMatchObject({ line2: text, tone: 'plain', priority: PRIORITY.held });
    expect(droneLabel(7, ACTIVITY_CODE.Search, 250, 'mid', null, false, condition, 14, false)).toMatchObject({ line2: text, tone: 'plain', priority: PRIORITY.search });
    expect(droneLabel(7, ACTIVITY_CODE.Handover, 250, 'mid', null, false, condition, 14, false)).toMatchObject({ tone: 'plain', priority: PRIORITY.alert });
  }
  // Contact loss takes precedence over a stale last-reported classification.
  expect(droneLabel(7, ACTIVITY_CODE.Custody, 250, 'mid', 20, false, 'jammed')?.line2).toBe('LAST 0:20');
});
