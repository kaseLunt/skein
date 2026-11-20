import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeStationDrone } from '../transport/decode';
import type { FleetGroupFile } from '../transport/types';
import { ROSTER_CLASS, fleetGroupOf, radioFacts, rosterCard, stationBanner, stationCard } from './stationCard';

const [silent, heard] = (JSON.parse(readFileSync(new URL('../transport/fixtures/station-drone.json', import.meta.url), 'utf8')) as unknown[]).map((v) => decodeStationDrone(v));
const fleet = [
  { count: 36, launch_center: { e: 5115, n: 5115 }, launch_radius: 300, policy: 'custody' as const },
  { count: 14, launch_center: { e: 2000, n: 8000 }, launch_radius: 150 },
];
const session = { tickHz: 10, terrain: { header: { cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 471 } as never, heights: new Uint16Array(1024 * 1024) }, scenario: { ground_station: { e: 5115, n: 5115 }, fleet } };

describe("a silent drone's card is the station's record, frozen (M2 §9, D12, U8)", () => {
  test('the banner, in the past tense and sentence case, with how long since it was heard', () => {
    expect(stationBanner(silent, 10)).toBe('Out of contact · last 0:42 — as last heard at the station');
  });

  test("its summary and facts are its last heartbeat's: the slot by its own name, the station heard when", () => {
    const card = stationCard(silent, { coordFormat: 'mgrs' }, session);
    expect(card.summary).toBe('When last heard, at T+05:18, it was holding D12·#3. It had heard the station at T+05:17.');
    expect(card.facts.map((f) => f.label)).toEqual(['Position', 'Altitude', 'Speed', 'Task', 'Last report']);
    expect(card.facts.find((f) => f.label === 'Last report')!.value).toBe('T+05:18 · 0:42 ago');
  });

  test("its position, altitude and speed are its last report's: where it said it was, never where the station holds it now (`picture_pos`), its height over the ground beneath it (Task 9 review m-2)", () => {
    // The fixture tells the two places apart: reported at (4000, 3800), held by the station at (4020, 3785).
    expect([silent.pos, silent.picture_pos]).toEqual([{ e: 4000, n: 3800, u: 950 }, { e: 4020, n: 3785, u: 950 }]);
    // A tile rising 1 m a 10 m column eastward: the ground is 871 m under its report (E 4000), 873 m under `picture_pos`.
    const heights = new Uint16Array(1024 * 1024).map((_, i) => (i % 1024) * 10);
    const card = stationCard(silent, { coordFormat: 'mgrs' }, { ...session, terrain: { ...session.terrain, heights } });
    expect(card.facts.slice(0, 3).map((f) => `${f.label}: ${f.value}`)).toEqual(['Position: E 4000 m N 3800 m', 'Altitude: 79 m AGL · 950 m MSL', 'Speed: 5 m/s · 127° grid']);
  });

  test("a heard drone's RADIO section says when it last heard the station; its last report is M1.5b's own sixth fact, not repeated", () => {
    expect(radioFacts(heard, 10).map((f) => `${f.label}: ${f.value}`)).toEqual(['Heard GS: T+05:59', 'Noise + interference: Not measured', 'Classification: No degradation reported', 'Neighbors heard: 0']);
  });
});

describe("a never-heard drone's card holds roster facts only (OD28)", () => {
  test('its class and the tasking the scenario gives its fleet group; no position, no report', () => {
    const card = rosterCard(44, session);
    expect(card.summary).toBe('No report from D44 yet: the station knows it from the roster alone.');
    expect(card.facts.map((f) => `${f.label}: ${f.value}`)).toEqual([`Class: ${ROSTER_CLASS}`, 'Tasking: patrol · fleet group 2 of 2', 'Last report: none']);
    expect(rosterCard(3, session).facts[1].value).toBe('custody · fleet group 1 of 2');
    expect(rosterCard(3, { scenario: { fleet: fleet[0] } }).facts[1].value).toBe('custody');
  });

  test("each id's fleet group is the engine's (`Fleet::group_of`, through the `fleet-groups.json` fixture, D23)", () => {
    const pinned = JSON.parse(readFileSync(new URL('../transport/fixtures/fleet-groups.json', import.meta.url), 'utf8')) as { fleet: FleetGroupFile[]; groups: (number | null)[] };
    // Two groups of 3 and 2, ids 0 to 6: none outside the fleet, then group order.
    expect(pinned.groups).toEqual([null, 0, 0, 0, 1, 1, null]);
    expect(pinned.groups.map((_, id) => fleetGroupOf(pinned.fleet, id)?.index ?? null)).toEqual(pinned.groups);
  });
});
