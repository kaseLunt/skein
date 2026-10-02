/**
 * What the scene drew last, for the tests (`window.__skeinSceneStats`): never read by the view. `trailSegments`, the
 * trail segments drawn in the latest frame (`Trails`, M1.5b Task 8); `trailBuilds`, the frames that rebuilt and uploaded
 * them since the start, never reset (a frame whose inputs are unchanged rebuilds nothing: Task 8 review m-4);
 * `footprintLoops` and `footprintClipped`, the selected drone's footprint outline loops and the segments its buffer left
 * out (Task 9, L15); `pulsesDrawn`, the jump pulses drawn since the start, never reset (Task 10, H7).
 */
export const sceneStats = { trailSegments: 0, trailBuilds: 0, footprintLoops: 0, footprintClipped: 0, pulsesDrawn: 0 };
