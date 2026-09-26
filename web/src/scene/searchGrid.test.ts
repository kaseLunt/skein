import { describe, expect, test } from 'vitest';
import type { SearchGrid, SensorLimits } from '../transport/types';
import { cellCenter, fieldOfRegardM } from './searchGrid';

/** A 10 × 8 grid of 100 m cells. */
const grid: SearchGrid = { cell_m: 100, cols: 10, rows: 8 };
/** The engine's defaults (see fixtures/view-config.json). */
const sensor: SensorLimits = { max_range_m: 1500, min_depression_deg: 10, vehicle_height_m: 2 };

describe('the search grid the engine resolved', () => {
  test('numbers its cells row by row from the south-west corner, as CellGrid::center', () => {
    expect(cellCenter(0, grid)).toEqual({ e: 50, n: 50 });
    expect(cellCenter(9, grid)).toEqual({ e: 950, n: 50 });
    // Cell 34 of a 10-column grid of 100 m cells has its centre at (450, 350).
    expect(cellCenter(34, grid)).toEqual({ e: 450, n: 350 });
    expect(cellCenter(34, { ...grid, cols: 12, cell_m: 200 })).toEqual({ e: 2100, n: 500 });
  });
});

describe('the field of regard on flat ground', () => {
  test('is cut by the depression limit low down, as the engine test finds (1,406.5 m at 250 m up)', () => {
    // skein-engine query::tests::the_footprint_is_the_ground_the_sensor_could_observe.
    expect(fieldOfRegardM(sensor, 250)).toBeCloseTo(1406.5, 1);
  });

  test('is cut by the slant range high up', () => {
    const drop = 400 - 2;
    expect(fieldOfRegardM(sensor, 400)).toBeCloseTo(Math.sqrt(1500 * 1500 - drop * drop), 6);
    expect(fieldOfRegardM({ ...sensor, min_depression_deg: 0 }, 250)).toBeCloseTo(Math.sqrt(1500 * 1500 - 248 * 248), 6);
  });

  test('is empty on the ground and beyond the slant range', () => {
    expect(fieldOfRegardM(sensor, 1)).toBe(0);
    expect(fieldOfRegardM(sensor, 1600)).toBe(0);
  });
});
