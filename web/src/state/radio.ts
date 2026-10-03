import { create } from 'zustand';
import type { InterferenceTruth, StationDroneInfo } from '../transport/types';
/** Privileged exercise data has its own store; Picture selectors never read it. */
export const useRadio = create<{
    exerciseOpen: boolean;
    placing: 1 | 10 | null;
    comms: boolean;
    truth: InterferenceTruth | null;
    stationDrone: StationDroneInfo | null;
}>(() => ({ exerciseOpen: false, placing: null, comms: false, truth: null, stationDrone: null }));
export function toggleExercise(): void {
    useRadio.setState((s) => ({ exerciseOpen: !s.exerciseOpen, placing: null }));
}
export function toggleComms(): void { useRadio.setState((s) => ({ comms: !s.comms })); }
