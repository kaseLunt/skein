/**
 * What the scene drew last, for the tests (`window.__skeinSceneStats`): never read by the view. `trailSegments`, the
 * solid trail segments drawn in the latest frame (`Trails`, M1.5b Task 8); `drSegments`, the dotted ones drawn with them,
 * stale tracks' dead-reckoned tails (M1.5c Task 12; ruling 4); `trailBuilds`, the frames that rebuilt and uploaded both
 * since the start, never reset (a frame whose inputs are unchanged rebuilds nothing: Task 8 review m-4);
 * `footprintLoops` and `footprintClipped`, the selected drone's footprint outline loops drawn and the segments its buffer
 * left out (Task 9, L15); `footprintBuilds`, the times its cells and outline were computed and uploaded since the start,
 * never reset (only for another cell set: an answer again for the tick shown, or a new one with the same cells, computes
 * nothing); `pulsesDrawn`, the jump pulses drawn since the start, never reset (Task 10, H7); `lostUndrawn`, the lost tracks' squares
 * due in the latest frame and left out past `MAX_LOST_MARKS`, the oldest (M1.5c Task 8 review m-4); `linkSegments`, the
 * custody and handover links drawn in the latest frame, none while the Layers panel hides them (M1.5c Task 13, C13).
 */
export const sceneStats = { trailSegments: 0, drSegments: 0, trailBuilds: 0, footprintLoops: 0, footprintClipped: 0, footprintBuilds: 0, pulsesDrawn: 0, lostUndrawn: 0, linkSegments: 0 };
