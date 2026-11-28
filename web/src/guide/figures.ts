/*
 * The words in the tour's captions that only the run itself can give: a count, a track's number, a clock time, a row's
 * holders, a label on the map. No file holds them, so the browser test (`e2e/guide.spec.ts`) reads each off the running
 * app and holds the page to it at the caption's first tick and at its last, and the unit test (`steps.test.ts`) holds that
 * every numeral in a caption is one of these or is derived there from its source file. Used by the tests alone; the app
 * does not import it.
 */

/** Where on the page a run figure is read. */
export type Readout =
  /** The status strip's custody figure, its breakdown beside it, and the Mesh readout. */
  | { at: 'custody' | 'breakdown' | 'mesh' }
  /** The Tracks list's row of the track named. */
  | { at: 'row'; track: string }
  /** The selected drone's card: its summary sentence, or its WHY line. The card is the caption's own selection. */
  | { at: 'summary' | 'reason' }
  /** The Orders panel's newest card: who holds the order, by the station's count. */
  | { at: 'order' }
  /** Some label on the map: a group's badge, the station's line, a drone's state. */
  | { at: 'label' }
  /**
   * The measured interference region's hatched cells, drawn on the map. Its one label is the label solver's to place or
   * leave out among fifty drones' (an area's priority), so the cells are read, and `shows` is the layer's name.
   */
  | { at: 'region' };

/**
 * One figure: caption `caption` of its step says `says`, and the page `shows` it. For as long as the caption does, read
 * at its first tick and its last (the tick before the next caption's); `when` narrows that to one end, where the caption
 * says so itself ("as the scene opens", "for a moment, … then").
 */
export interface RunFigure {
  caption: number;
  says: string;
  read: Readout;
  shows: string;
  when?: 'first' | 'last';
}

/** The run's own figures, step by step. */
export const RUN_FIGURES: readonly (readonly RunFigure[])[] = [
  // Step 1: Valley Watch seed 7. 11/12 from tick 4298 to 4569; the twelfth vehicle is in the count from 4570, to 5050.
  [
    { caption: 1, says: '11/12 held', read: { at: 'custody' }, shows: '11/12 held' },
    { caption: 1, says: '1 untracked', read: { at: 'breakdown' }, shows: '1 untracked' },
    { caption: 2, says: '12/12 held', read: { at: 'custody' }, shows: '12/12 held' },
  ],
  // Step 2: Valley Watch seed 5. D19 holds T017 from T+03:53; D35 takes it at tick 2775; D19 is outbid at 2781, the loss
  // predicted 18 s ahead, and has handed over at 2786. The row names both from 2776 to 2781, and D35 alone from 2782.
  [
    { caption: 0, says: 'has held vehicle T017 since T+03:53', read: { at: 'summary' }, shows: 'Holding T017 since T+03:53' },
    { caption: 1, says: 'lose sight of T017 in 18 s', read: { at: 'reason' }, shows: 'line of sight predicted lost in 18 s' },
    { caption: 1, says: 'D35, to its north-west, has outbid it', read: { at: 'reason' }, shows: 'Outbid by D35' },
    { caption: 1, says: 'it is handing over, and still watching until D35 reports', read: { at: 'summary' }, shows: 'Handing T017 over to D35 since T+04:38; it watches until D35 reports' },
    { caption: 1, says: 'held · D19 D35', read: { at: 'row', track: 'T017' }, shows: 'held · D19 D35', when: 'first' },
    { caption: 1, says: 'then D35 alone', read: { at: 'row', track: 'T017' }, shows: 'held · D35', when: 'last' },
    { caption: 2, says: 'D19 is back to searching', read: { at: 'summary' }, shows: 'Handed over to D35; back to search' },
    { caption: 2, says: 'held · D35', read: { at: 'row', track: 'T017' }, shows: 'held · D35' },
    { caption: 2, says: '11/12 held', read: { at: 'custody' }, shows: '11/12 held' },
    { caption: 3, says: 'it took custody of T017 from D19', read: { at: 'reason' }, shows: 'Took custody of T017 from D19' },
    { caption: 3, says: 'the next 20 s', read: { at: 'summary' }, shows: 'of the next 20 s' },
  ],
  // Step 3: Valley Watch (contested) seed 1. The source on at tick 3000; the station's first measured cell at 3021.
  [
    { caption: 2, says: 'JAMMED', read: { at: 'label' }, shows: 'JAMMED' },
    { caption: 2, says: 'The hatched cells, Interference (measured)', read: { at: 'region' }, shows: 'Interference (measured)' },
  ],
  // Step 4: Cut Off seed 1. The count leaves 50/50 at tick 3040; all 15 are out from 3049 and heard again from 4209,
  // when T009's row names D37, one of the 15, which has held it since T+02:09 (the row named D8 the tick before the heal).
  [
    { caption: 0, says: 'Mesh 50/50', read: { at: 'mesh' }, shows: 'Mesh 50/50', when: 'first' },
    { caption: 1, says: 'Mesh 35/50 · 1 group out', read: { at: 'mesh' }, shows: 'Mesh 35/50 · 1 group out' },
    { caption: 1, says: '15 OUT', read: { at: 'label' }, shows: '15 OUT' },
    { caption: 4, says: 'Mesh 50/50', read: { at: 'mesh' }, shows: 'Mesh 50/50' },
    { caption: 4, says: 'T009’s row reads held · D37', read: { at: 'row', track: 'T009' }, shows: 'held · D37' },
    { caption: 4, says: 'a returning drone reports a vehicle it held while cut off', read: { at: 'row', track: 'T009' }, shows: 'held · D37' },
  ],
  // Step 5: Stranded seed 1 with its order. All six out from tick 249; the order at the station at 280; D3 climbs at 327
  // and is heard again at 438, climbed and the relay; all six heard from 447; the station's count of the order whole from
  // 510; 3/3 held for half a minute and more from 889.
  [
    { caption: 1, says: 'Mesh 0/6 · 1 group out', read: { at: 'mesh' }, shows: 'Mesh 0/6 · 1 group out' },
    { caption: 1, says: '6 OUT', read: { at: 'label' }, shows: '6 OUT' },
    { caption: 1, says: 'received by 0 of 6', read: { at: 'order' }, shows: 'received by 0 of 6' },
    // The true height under the station's reading as the caption opens, and past it by its last tick.
    { caption: 2, says: 'Watch its true height pass', read: { at: 'label' }, shows: 'TRUE POSITION · 150 M AGL', when: 'first' },
    { caption: 2, says: 'Watch its true height pass', read: { at: 'label' }, shows: 'TRUE POSITION · 230 M AGL', when: 'last' },
    { caption: 2, says: 'the station’s last reading, 160 M AGL', read: { at: 'label' }, shows: ' · 160 M AGL' },
    { caption: 3, says: 'RELAY', read: { at: 'label' }, shows: 'RELAY · ' },
    { caption: 3, says: 'counts up to received by all 6', read: { at: 'order' }, shows: 'received by all 6', when: 'last' },
    { caption: 5, says: '3/3 held', read: { at: 'custody' }, shows: '3/3 held' },
    { caption: 5, says: 'its card says why it holds its place', read: { at: 'summary' }, shows: 'so it holds its place and takes no vehicle, and the team keeps its link through it' },
  ],
];

/** The ticks a figure is read at: its caption's first, its last (the tick before the next caption's), or both. */
export function figureTicks(captions: readonly { at: number }[], figure: RunFigure, tickHz: number): number[] {
  const first = Math.round(captions[figure.caption].at * tickHz);
  const next = captions[figure.caption + 1];
  const last = next ? Math.round(next.at * tickHz) - 1 : first;
  return figure.when === 'first' || last === first ? [first] : figure.when === 'last' ? [last] : [first, last];
}
