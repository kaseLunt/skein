import { expect, test } from 'vitest';
import type { DroneView, StationDroneInfo } from '../transport/types';
import { radioCardData, radioFacts } from './stationCard';

test('View as cannot fall back to station radio knowledge while its own query is pending', () => {
  const station = { id: 1, tick: 10, radio: { noise_dbm: 777, neighbors: [] }, heard_station: 9, deaf: true } as unknown as StationDroneInfo;
  expect(radioCardData('view', 1, 10, station, undefined)).toBeNull();
  const own = { id: 1, tick: 10, radio: { noise_dbm: -90, neighbors: [] }, heard_station: 8, deaf: false } as unknown as DroneView;
  expect(radioCardData('view', 1, 10, station, own)?.radio?.noise_dbm).toBe(-90);
  expect(radioCardData('picture', 1, 10, station, own)?.radio?.noise_dbm).toBe(777);
});

test('radio facts distinguish deaf, jammed and an unmeasured radio without source inference', () => {
  expect(radioFacts({radio: null, heard_station: null, deaf: true}, 10).map((f) => f.value)).toEqual(['never', 'Not measured', 'DEAF', '0']);
});
