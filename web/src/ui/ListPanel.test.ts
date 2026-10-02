import { describe, expect, test } from 'vitest';
import type { Frame } from '../transport/frame';
import { frameShows, selectedKeyOf } from './ListPanel';
import type { ListRow } from './lists';

const at = (tick: number) => ({ tick }) as Frame;

describe('the list after a seek or a jump (final review m-2)', () => {
  test("reads its rows again once the display frame shows what the store shows: its lens, the drone it views, the latest frame's tick", () => {
    const c = { lens: 'picture' as const, viewDrone: null, tick: 3100 };
    expect(frameShows(c, { lens: 'picture', viewDrone: null, curr: at(3100) })).toBe(true);
    // A seek landed at tick 1: the display frame shows 3100 until the scene draws the landing.
    expect(frameShows(c, { lens: 'picture', viewDrone: null, curr: at(1) })).toBe(false);
    // Another lens's frame, another drone's, or no frame yet.
    expect(frameShows(c, { lens: 'view', viewDrone: 12, curr: at(3100) })).toBe(false);
    expect(frameShows({ ...c, lens: 'view', viewDrone: 5 }, { lens: 'view', viewDrone: 12, curr: at(3100) })).toBe(false);
    expect(frameShows(c, { lens: 'picture', viewDrone: null, curr: null })).toBe(false);
  });

  test("names the selected row once a read holds it, so the scroll that brings it into view waits for its row (notes §4.1)", () => {
    const row = (key: string, origin: number, seq: number) => ({ key, select: { kind: 'track', origin, seq } }) as ListRow;
    const selected = { kind: 'track' as const, origin: 12, seq: 26 };
    // The read before the jump has no row for the track it selects; the next one does.
    expect(selectedKeyOf([row('track:3', 4, 1)], selected)).toBeNull();
    expect(selectedKeyOf([row('track:3', 4, 1), row('track:39', 12, 26)], selected)).toBe('track:39');
    // A row that selects nothing (Truth's ghost) is never the selected one; nor is any row with nothing selected.
    expect(selectedKeyOf([{ key: 'vehicle:1', select: null } as ListRow], selected)).toBeNull();
    expect(selectedKeyOf([row('track:39', 12, 26)], null)).toBeNull();
  });
});
