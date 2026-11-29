import { RATES, type Selection } from '../state/store';
import type { RecordedInput } from '../transport/types';
import type { SlotPanel } from '../ui/lists';

/*
 * The tour's steps as data (docs/specs/2026-11-20-guide-and-tour.md): one per north-star moment as built today. Each opens
 * a committed scenario at a seed and a second, sets the lens, the Comms layer, the selection and the speed, plays, and
 * shows captions keyed by simulated second. `steps.test.ts` checks every step against the scenario files, and
 * `e2e/guide.spec.ts` each scene's figures at its start; every figure a caption quotes names its measurement here.
 *
 * Captions say what is on screen at their second on their seed, so they are timed round what the run does. Each scene is
 * found by its premise (`tools/tour/scenes.mjs`, which states it, searches for it and writes docs/perf/tour/scenes.json), and
 * `steps.test.ts` holds every caption that names a moment to that record. The scenes below are the run's since a teammate's
 * claim is read by position (v0.3.2), which made every run another run: the design note's addendum lists what moved.
 * - Step 1 is Valley Watch seed 7 from T+07:14 at 1×: the count reads 11/12 held from tick 4298 to 4569 with no dip, and
 *   the twelfth vehicle's track is confirmed at tick 4570, where its third caption starts. The count then stands at 12/12
 *   to tick 5050, past the end of the step: no count the captions do not teach is on screen while it is read. Seed 1,
 *   where the step first stood, finds its twelfth vehicle at tick 3866 and confirms a duplicate track 6.5 s later, so its
 *   count reads 13/12 · duplicates under the last caption; seed 7 is the first of seeds 1 to 20 with no such thing.
 * - Step 2 is Valley Watch seed 5, where custody of one vehicle passes from one drone to another ahead of a predicted
 *   loss of sight: D19 has held T017 since T+03:53 (45 s); at tick 2775 D35, which held no claim on it, takes it, and the
 *   station's row names both from 2776; at 2781 D19 is outbid, predicting the loss 18 s ahead, and watches until 2786,
 *   when D35 has reported; the count reads 11/12 to tick 2,915. The first seed of 1 to 20 with such a transfer, between a
 *   drone that had held the vehicle for 20 s and one that had not, in a run's first eight minutes. Half a second at 1×,
 *   so the run pauses there (`hold`), and the map is framed on the two drones and the vehicle (`frame`). The first
 *   caption does not read the row, which names both drones for the half second before the hold. The step ends on a
 *   second hold, at tick 2,886, while the count still reads what its captions say: 29 ticks on it reads otherwise.
 * - Step 5 is Stranded seed 1 with its order (docs/specs/2026-11-21-heal-console.md): six drones behind a ridge, 4 km
 *   north of the station, in the tile's top right corner, so the map is framed on them. The team is out from 24.9 s, the
 *   order is made at 28.0 s, D3 climbs at 32.7 s, the station hears it again at 43.8 s and the last of the six at 44.7 s,
 *   and the station's count of the order is whole at 51.0 s. Twenty-seven seconds, so it plays at 1× and holds on the
 *   order. The team's three vehicles are in the count by 52.7 s, but two tracks on one vehicle are merged three times
 *   after that and the count dips to 2/3 each time; it stands at 3/3 for half a minute and more from 88.9 s. That stretch
 *   has nothing to read, so one caption plays it at 8× (`Caption.speed`), and the step ends on the count at 88.9 s, at
 *   1× again.
 *   The climb is shown in Truth while the picture cannot know of it: the selected drone's ghost reads its true height
 *   beside the station's label for it, which stands at its last report's. The order is the scenario's own input log,
 *   carried in the step's address (`inputs`), and the Orders panel is open to show its line (`panel`).
 * - Pacing. Every caption but a step's last stays on screen long enough to read it (`readingSeconds`: its words at three
 *   a second, and two seconds more) at the step's speed; a hold waits for the visitor. So a step's speed and its caption
 *   times follow from its words and from the run: a caption that names a moment still starts on it, and the time before
 *   it is the reading of the caption before. Step 4's cut lasts two minutes of the run, so it plays at 4× and its three
 *   captions between the cut and the heal are short; the others play at 1×. Step 5's Truth caption has the 11.1 s between
 *   the climb and the station hearing of it.
 */

/** What the tour sets on the view beside the scene: the lens, the Comms layer and the selection. */
export interface StepView {
  lens: 'picture' | 'truth';
  comms: boolean;
  select: Selection | null;
}

/** A caption: its words from simulated second `at`, and what the view changes to there, if anything. */
export interface Caption extends Partial<StepView> {
  at: number;
  text: string;
  /** Playback pauses as it reaches this caption, on its own tick, so a moment that lasts half a second can be read. */
  hold?: boolean;
  /** The ground the map is framed on from this caption on, in place of the step's (`frameAt`). */
  frame?: Ground;
  /** The speed the run plays at from this caption on, in place of the step's (`speedAt`): a stretch with nothing to read is played faster. */
  speed?: Step['speed'];
}

/** A rectangle of ground, ENU m: what a step frames the map on. */
export interface Ground {
  e0: number;
  n0: number;
  e1: number;
  n1: number;
}

/** One step: its scene (`scenario`, `seed`, `start`), the view it opens in, its speed (1 is 1×) and its captions. */
export interface Step extends StepView {
  title: string;
  /** The scenario file as the `scenario` parameter names it: `/valley-watch.json`. */
  scenario: string;
  seed: number;
  /** The simulated second it opens at, where its first caption starts. */
  start: number;
  speed: 1 | 2 | 4 | 8 | 16;
  /** The ground the map is framed on, in the part of the stage the card leaves free; the whole exercise area without. */
  frame?: Ground;
  /** A recorded input log the scene replays, as the `inputs` parameter carries it: the order a step is about. */
  inputs?: readonly RecordedInput[];
  /** The list slot's panel the step opens with, where its captions read from one: the Orders panel. */
  panel?: SlotPanel;
  captions: Caption[];
}

const D3: Selection = { kind: 'drone', id: 3 };

/**
 * Stranded's order (`scenarios/inputs/stranded-order.json`, which `steps.test.ts` holds this to): a watch area north of
 * the team, made at tick 280, when no drone can hear the station.
 */
const STRANDED_ORDER: readonly RecordedInput[] = [
  {
    tick: 280,
    input: {
      AddWatchArea: {
        name: 'Loop west',
        priority: 2,
        polygon: [
          { e: 9000, n: 9400 },
          { e: 9400, n: 9400 },
          { e: 9400, n: 9750 },
          { e: 9000, n: 9750 },
        ],
      },
    },
  },
];
const D19: Selection = { kind: 'drone', id: 19 };
const D35: Selection = { kind: 'drone', id: 35 };

export const STEPS: readonly Step[] = [
  {
    title: 'Held at a glance',
    scenario: '/valley-watch.json',
    seed: 7,
    start: 434,
    lens: 'picture',
    comms: false,
    select: null,
    speed: 1,
    captions: [
      { at: 434, text: 'Fifty drones (blue) search five areas for moving vehicles and keep the ones they find (yellow) in view. Each drone chooses its own task.' },
      { at: 444, text: 'The count at the top, 11/12 held, is how many vehicles the ground station knows a drone is watching, out of the 12 in this scenario. One is not found yet: 1 untracked.' },
      { at: 457, text: '12/12 held: a drone has just found the twelfth vehicle.' },
      { at: 462.4, text: 'The list on the left names each tracked vehicle and the drone holding it. Click a row, or any drone or vehicle on the map, to open its card.' },
    ],
  },
  {
    title: 'Hand off before losing sight',
    scenario: '/valley-watch.json',
    seed: 5,
    start: 266,
    lens: 'picture',
    comms: false,
    select: D19,
    speed: 1,
    frame: { e0: 1150, n0: 2600, e1: 3000, n1: 4050 },
    captions: [
      { at: 266, text: 'The same valley on another run, closer in and at real speed. D19, ringed, has held vehicle T017 since T+03:53. The thin outline is the ground its camera can see.' },
      {
        at: 278.1,
        hold: true,
        text: 'D19 predicts it will lose sight of T017 in 18 s, and D35, to its north-west, has outbid it. D19’s card says it is handing over, and still watching until D35 reports. T017’s row names both for a moment, held · D19 D35, then D35 alone.',
      },
      { at: 278.6, text: 'Handed over. D19 is back to searching and the row reads held · D35. T017 was held throughout: the count stayed at 11/12 held.' },
      // D19's card says "Handed over to D35" until T+04:52, when it chooses its next search cell: D35's turn before that.
      // The step's last caption, and the run stops on it (`hold`). The count has read 11/12 since before the step opened
      // and reads it to tick 2,915 and no further: at 2,916 the station's links show T007 with no custodian for one tick
      // and the strip reads 10/12 held · 1 unheld, three seconds after the caption that says the count stayed. So the
      // step ends here, at tick 2,886, with no count on screen that its captions do not teach (`tools/tour/scenes.mjs`,
      // "The count on screen"). It was two captions, the second at T+04:59.6, played through that tick; as one, their
      // words are fewer, to fit the card (260 characters).
      // docs/perf/m2a/keep-station.json: Valley Watch, 20 seeds, transfers 3,921 before the rule and 1,193 after. The
      // pair is the rule's own before and after, read when the rule was built (M2a). On the code as it stands the same
      // 20 seeds give 1,155 (docs/perf/m2b/custody.json, each seed's churn summed), every run being another run since
      // v0.3.2: a later change's figure, and not what this rule cut the count to.
      {
        at: 288.6,
        hold: true,
        select: D35,
        text: 'D35 is selected. Its card says it took custody of T017 from D19, and how much of the next 20 s it expects to see it. Handovers are rare on purpose: a drone that can follow its vehicle keeps it. In 20 runs of this scene that cut transfers from 3,921 to 1,193.',
      },
    ],
  },
  {
    title: 'Jammed',
    scenario: '/valley-watch-contested.json',
    seed: 1,
    start: 288,
    lens: 'picture',
    comms: true,
    select: null,
    speed: 1,
    captions: [
      { at: 288, text: 'The same valley, now with a radio model: a drone or the ground station knows only what reaches it over a radio link. At T+05:00 a source of interference switches on east of the ground station.' },
      // The lines are the station's, from reports: none before its first measured cell, 2.2 s after the switch-on at most.
      // The Comms layer's lines, said so: the short line from a drone to the vehicle it holds is custody's, not a radio's.
      { at: 302.2, text: 'The source is on. The Comms layer’s lines are radio links that need attention, as the ground station knows from the drones’ reports: dotted where one is weak, an arrowhead where it works one way only, thick where part of the network hangs by that one link.' },
      // docs/perf/m2b/check-interference.json: the first raised cell 21 or 22 ticks after switch-on in each of 20 seeds.
      {
        at: 320,
        comms: false,
        text: 'Links hidden, to see the rest. A drone labelled JAMMED measures interference on its own radio; DEAF, it no longer hears the station. The hatched cells, Interference (measured), are where the station has such reports: within 2.2 s of switch-on in 20 test runs.',
      },
      {
        at: 337,
        lens: 'truth',
        text: 'Truth: the simulator’s own view, which the operator’s picture never receives. The grey mark east of the ground station is the source, and the wide hatching its footprint. The measured cells show where radios suffer; they do not locate the source.',
      },
    ],
  },
  {
    title: 'Cut off, still working',
    scenario: '/cut-off.json',
    seed: 1,
    start: 255,
    lens: 'picture',
    comms: false,
    select: null,
    speed: 4,
    captions: [
      { at: 255, text: 'Fifty drones, all in contact as the scene opens: Mesh 50/50 at the top. At T+05:00 a scripted break in the radio network cuts 15 of them off for two minutes.' },
      // docs/perf/m2a/check-contact.json: silent 4.9 s after the cut and heard again 0.9 s after the heal, on all 20 seeds.
      { at: 304.9, text: 'Mesh 35/50 · 1 group out. After 5 s of silence the station rings each missing drone where last heard, and badges the group: 15 OUT.' },
      { at: 348, lens: 'truth', text: 'Truth: the grey outlines are where the silent drones really are. Each keeps searching and tracking on the instructions it last received.' },
      { at: 386, lens: 'picture', text: 'Back to the operator’s picture: it cannot show what the silent drones see. The break heals at T+07:00.' },
      // D37, one of the 15, has held T009 since T+02:09 by its own record. The station gave the track to others while it was
      // silent; on the tick the last of the 15 is heard, its row names D37 again.
      { at: 420.9, text: 'Heard again: Mesh 50/50. T009’s row reads held · D37: a returning drone reports a vehicle it held while cut off. In 20 test runs every cut-off drone was heard within 0.9 s of the heal.' },
    ],
  },
  {
    title: 'Cut off by terrain, back by itself',
    scenario: '/stranded.json',
    seed: 1,
    start: 17,
    lens: 'picture',
    comms: false,
    select: null,
    speed: 1,
    inputs: STRANDED_ORDER,
    panel: 'orders',
    frame: { e0: 8700, n0: 8050, e1: 10230, n1: 9900 },
    captions: [
      { at: 17, text: 'Six drones search a valley about 4 km north of the ground station, behind a ridge that is about to block every radio link: watch Mesh.' },
      // docs/perf/m2c/check-reconnect.json, seed 1: the team out from 24.9 s, the order made at 28.0 s.
      { at: 28, hold: true, text: 'Cut off: Mesh 0/6 · 1 group out, each drone ringed where last heard: 6 OUT. An order goes out; its line on the left reads received by 0 of 6.' },
      // D3 climbs at 32.7 s, by its own rule: 10 s without the station. Its true height reads 150 M AGL then, under the
      // station's last report of it, and 230 M AGL by the tick before the station hears it.
      { at: 32.7, lens: 'truth', select: D3, text: 'Truth, D3 selected: it climbs on its own. Watch its true height pass the station’s last reading, 160 M AGL.' },
      // The station hears D3 again at 43.8 s, the last of the six at 44.7 s; its count of the order is whole at 51.0 s.
      // Nothing selected, so at the laptop's size the Orders panel is back in its slot, where a card would stand.
      { at: 43.8, lens: 'picture', select: null, text: 'The operator’s picture: the station hears D3, marked with a chevron and named RELAY. The other five return through it; the order’s line counts up to received by all 6.' },
      // The team's vehicles are all in the count by 52.7 s, and the picture is still settling: two tracks on one vehicle
      // are merged at 57.2, 78.0 and 88.0 s, the count reading 2/3 for a second or two each time. Played at 8×, four
      // seconds of the visitor's time, to the first tick from which it reads 3/3 for half a minute (889; it stands to
      // 151.7 s). The vehicles are north-west of the team, up to the tile's edge: the map is framed further north from
      // here, with D3, which stays where it climbed, still in it, 500 m above the frame's foot: at 1600 × 900
      // its label then stands above the stage's instruments whichever side of the mark the label solver puts it.
      { at: 55.8, speed: 8, frame: { e0: 8500, n0: 8300, e1: 10200, n1: 10240 }, text: 'Faster now, while the picture settles.' },
      // docs/perf/m2c/check-reconnect-none.json: with no climb, none of 100 seeds is heard again.
      { at: 88.9, speed: 1, select: D3, text: '3/3 held: every vehicle watched. The station can show it because each report reaches it through D3: its card says why it holds its place. With no climb the team is never heard again, in 100 of 100 runs.' },
    ],
  },
];

/** The caption a step shows at `tick`: the last whose second has come, the first before any has (a seek still settling). */
export function captionIndex(step: Step, tick: number, tickHz: number): number {
  let index = 0;
  for (let i = 1; i < step.captions.length; i++) if (tick >= Math.round(step.captions[i].at * tickHz)) index = i;
  return index;
}

/** The view at caption `index`: the step's own, then what each caption up to it changed. */
export function viewAt(step: Step, index: number): StepView {
  const view: StepView = { lens: step.lens, comms: step.comms, select: step.select };
  for (const c of step.captions.slice(0, index + 1)) {
    if (c.lens !== undefined) view.lens = c.lens;
    if (c.comms !== undefined) view.comms = c.comms;
    if (c.select !== undefined) view.select = c.select;
  }
  return view;
}

/** The ground the map is framed on at caption `index`: the last caption's up to it that names one, else the step's. */
export function frameAt(step: Step, index: number): Ground | undefined {
  for (let i = Math.min(index, step.captions.length - 1); i >= 0; i--) if (step.captions[i].frame) return step.captions[i].frame;
  return step.frame;
}

/**
 * What the view changes to as the card goes from caption `from` to caption `to`: what differs between their views, and
 * nothing else, so a lens or a selection the visitor set stays unless a caption between the two changes that same thing.
 * `from` null is the step's first showing on the page: its whole view. The same caption again (the card collapsed and
 * shown) changes nothing.
 */
export function viewChanges(step: Step, from: number | null, to: number): Partial<StepView> {
  const next = viewAt(step, to);
  if (from === null) return next;
  const was = viewAt(step, from);
  const out: Partial<StepView> = {};
  if (was.lens !== next.lens) out.lens = next.lens;
  if (was.comms !== next.comms) out.comms = next.comms;
  if (was.select !== next.select) out.select = next.select;
  return out;
}

/**
 * The tick the run is paused and stood on as the card goes from caption `from` to caption `to`: the first caption
 * marked `hold` that playback has just reached, or null. Only forward and only while the run plays into it (`playing`:
 * playing, and no seek under way), so a seek, a paused scrub and the card's first showing hold nothing; every time
 * playback reaches it, so the run never plays through the moment unread.
 */
export function holdTick(step: Step, from: number | null, to: number, playing: boolean, tickHz: number): number | null {
  if (from === null || !playing) return null;
  for (let i = from + 1; i <= to; i++) if (step.captions[i].hold) return Math.round(step.captions[i].at * tickHz);
  return null;
}

/** The speed the run plays at during caption `index`: the last caption's up to it that names one, else the step's. */
export function speedAt(step: Step, index: number): Step['speed'] {
  for (let i = Math.min(index, step.captions.length - 1); i >= 0; i--) if (step.captions[i].speed !== undefined) return step.captions[i].speed!;
  return step.speed;
}

/** The store's rate for a step's speed: 1× is the first of `RATES`, each next one double. */
export function rateOf(speed: Step['speed']): number {
  return RATES[Math.log2(speed)];
}

/**
 * How long a caption takes to read, s of real time: its words at three a second, and two seconds to find it and look
 * back at the map. Every caption but a step's last is on screen at least this long at the speed it plays at (`steps.test.ts`).
 */
export function readingSeconds(text: string): number {
  return text.trim().split(/\s+/).length / 3 + 2;
}

/** How long the tour's scripted playback runs, s: each step from its start to its last caption, each caption's stretch at its speed (`speedAt`). */
export function scriptedSeconds(steps: readonly Step[] = STEPS): number {
  return steps.reduce((sum, s) => sum + s.captions.slice(1).reduce((t, c, i) => t + (c.at - (i === 0 ? s.start : s.captions[i].at)) / speedAt(s, i), 0), 0);
}

/**
 * How long a step's page takes to open on its scene, s: 2.0, 1.8, 2.0, 2.0 and 1.5 s for the five steps on the desktop
 * they were timed on (the median of three loads each in a headless browser, from the address to the first caption),
 * 1.9 s on average, and longer on a slower machine. Each opens from a checkpoint of the engine's state at its start
 * (`web/tour/step-*.bin`, built by `tools/tour/build-checkpoints.mjs`). A step whose checkpoint the page cannot take
 * is simulated to its start, as every step was before there were checkpoints: step 1's scene then takes 8.7 s on the
 * same desktop. Simulated so, the five took 8.5, 5.8, 8.8, 8.6 and 0.3 s, and this stood at 7.
 */
export const LOAD_SECONDS = 2;

/**
 * How long the tour takes, s: each step's load, its playback to its last caption, the reading of that caption, and the
 * reading of a caption the run holds on, which playback does not count.
 */
export function tourSeconds(steps: readonly Step[] = STEPS, load = LOAD_SECONDS): number {
  const read = (s: Step) => s.captions.reduce((sum, c, i) => sum + (c.hold || i === s.captions.length - 1 ? readingSeconds(c.text) : 0), 0);
  return scriptedSeconds(steps) + steps.reduce((sum, s) => sum + load + read(s), 0);
}

/** How long the welcome says the tour takes, min: `tourSeconds`, to the nearest minute. */
export const TOUR_MINUTES = Math.round(tourSeconds() / 60);
