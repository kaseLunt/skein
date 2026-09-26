import type { SearchGrid, SensorLimits, Vec2 } from '../transport/types';

/*
 * The search grid and the sensor as the engine resolved them (`SessionInfo.search`, `.sensor`,
 * from `WasmSim.viewConfigJson`): every reader of a cell index or a footprint goes through here,
 * so no engine default or grid formula is restated in the web app.
 */

/** The centre of search-grid cell `cell`, as `CellGrid::center`: row by row from the south-west corner. */
export function cellCenter(cell: number, grid: SearchGrid): Vec2 {
  const c = cell % grid.cols;
  const r = Math.floor(cell / grid.cols);
  return { e: (c + 0.5) * grid.cell_m, n: (r + 0.5) * grid.cell_m };
}

/**
 * The field of regard's radius on flat ground `aglM` below the sensor, m: out to where the line of
 * sight to a vehicle's top dips less than the minimum depression, or runs past the slant range
 * (`skein_model::sensor::observable` without the terrain). 0 when the sensor sees no ground.
 */
export function fieldOfRegardM(sensor: SensorLimits, aglM: number): number {
  const drop = aglM - sensor.vehicle_height_m;
  if (!(drop > 0) || drop >= sensor.max_range_m) return 0;
  const byRange = Math.sqrt(sensor.max_range_m * sensor.max_range_m - drop * drop);
  const tan = Math.tan((sensor.min_depression_deg * Math.PI) / 180);
  return tan > 0 ? Math.min(byRange, drop / tan) : byRange;
}
