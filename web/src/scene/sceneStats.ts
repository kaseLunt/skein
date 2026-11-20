/**
 * What the scene drew last, for the tests (`window.__skeinSceneStats`): never read by the view. `trailSegments`, the
 * solid trail segments drawn in the latest frame (`Trails`, M1.5b Task 8); `drSegments`, the dotted ones drawn with them,
 * stale tracks' dead-reckoned tails (M1.5c Task 12; ruling 4); `trailBuilds`, the frames that rebuilt and uploaded both
 * since the start, never reset (a frame whose inputs are unchanged rebuilds nothing: Task 8 review m-4);
 * `footprintLoops` and `footprintClipped`, the selected drone's footprint outline loops drawn and the segments its buffer
 * left out (Task 9, L15); `footprintBuilds`, the times its cells and outline were computed and uploaded since the start,
 * never reset (only for another cell set: an answer again for the tick shown, or a new one with the same cells, computes
 * nothing); `pulsesDrawn`, the jump pulses drawn since the start, never reset (Task 10, H7); `lostUndrawn`, the lost tracks' squares
 * due in the latest frame and left out past `MAX_LOST_MARKS`, the oldest (M1.5c Task 8 review m-4); `outlineCut`, the
 * out-of-contact outlines' segments the latest frame left out past their sets' buffers (`MAX_OUTLINE_SEGMENTS`; M2a Task
 * 12c, ruling (3)), 0 while every segment fits. What each layer the
 * Layers panel toggles drew in its latest frame, read from what it handed the GPU, so a layer that reads its toggle and
 * ignores it shows here (M1.5c Task 13, C13; its review I-1): `linkSegments`, the custody and handover links;
 * `roadSegments`, the roads; `contextShown`, 1 while the context ring draws, else 0; `contourAlpha`, the contours' weight
 * in the terrain shader; `errorLineSegments`, Truth's error lines, what all five of its sets drew (`drawErrorLines`): the
 * vehicles' and the silent drones' (M2a Task 10, U1), full and dimmed, and the selected drone's (design batch Q16);
 * `imageryOn`, 1 while the terrain shader draws the Imagery drape, else 0 (M1.5d Task 3, the Basemap control);
 * `gridSegments`, the MGRS grid's segments, 0 while it is off, hidden in
 * 3D or not yet built (M1.5d Task 4), only those in view (culled to the canvas's ground: M1.5d Task 10), and `gridStep`,
 * their step, 100 or 1000 m, 0 while none is drawn; `commsSegments`, Truth's true links, what the Comms layer's five sets
 * drew (`Comms`, M2a Task 11: solid, weak and broken, chevrons among the solid, and the solid and weak sets' dim twins, design
 * batch Q13), 0 while it is off or outside Truth, `commsBroken`, of those the broken set's, the cut links' halves drawn
 * only at the selected drone (Task 13 review I-1), `commsDimLinks`, the links the dim twins drew, each once, chevrons
 * not counted: the links a selection set aside (Task 16), and `commsCut`, the segments the latest frame left out past the
 * five sets' buffers (`MAX_COMMS_SEGMENTS`; the final review's F-8), 0 while every segment fits;
 * `outlineSegments`, the out-of-contact groups' outlines, what both their sets drew (`GroupOutlines`), 0 in Truth while the
 * Comms layer is on (the design-lead's ruling (c), M2a Task 11) and under View as; `measuredRegionSegments`, the measured
 * interference region's (`InterferenceLayer`), 0 while its layer is off, under View as, and in Truth while the Comms layer
 * is on, as the outlines (`measuredRegionState`). The trails' are `trailSegments` and `drSegments`. `sourceFootprintBuilds`
 * and `measuredRegionBuilds`, the times Truth's source footprints and the measured region were computed and uploaded since
 * the start, never reset: only for a new truth answer or radio picture, or a gate that changed (a frame carrying the picture
 * already drawn builds nothing); `measuredClusterBuilds`, the times the region's label split its cells into clusters
 * (`interferenceClusters`, in `LabelLayer`) since the start, never reset, likewise only for a new picture.
 */
export const sceneStats = {
  trailSegments: 0,
  drSegments: 0,
  trailBuilds: 0,
  footprintLoops: 0,
  footprintClipped: 0,
  footprintBuilds: 0,
  pulsesDrawn: 0,
  lostUndrawn: 0,
  outlineCut: 0,
  linkSegments: 0,
  roadSegments: 0,
  contextShown: 0,
  contourAlpha: 0,
  errorLineSegments: 0,
  imageryOn: 0,
  gridSegments: 0,
  gridStep: 0,
  commsSegments: 0,
  commsBroken: 0,
  commsDimLinks: 0,
  commsCut: 0,
  outlineSegments: 0,
  sourceMarkers: 0,
  sourceFootprintSegments: 0,
  measuredRegionSegments: 0,
  sourceFootprintBuilds: 0,
  measuredRegionBuilds: 0,
  measuredClusterBuilds: 0,
};
