import { RATES, type Selection } from '../state/store';

/*
 * The tour's steps as data (docs/specs/2026-11-20-guide-and-tour.md): one per north-star moment as built today. Each opens
 * a committed scenario at a seed and a second, sets the lens, the Comms layer, the selection and the speed, plays, and
 * shows captions keyed by simulated second. `steps.test.ts` checks every step against the scenario files, and
 * `e2e/guide.spec.ts` each scene's figures at its start; every figure a caption quotes names its measurement here.
 *
 * Captions say what is on screen at their second on their seed, so they are timed round what the run does:
 * - Step 1 starts at T+05:34, not T+05:00: Valley Watch seed 1 reads 11/12 held from tick 3330 to 3795 with no dip (two
 *   tracks merge at 3315 and the count reads 10/12 until 3329), and the twelfth vehicle is found at tick 3796, where its
 *   third caption starts.
 * - Step 2 is Crossing seed 6, the handover `sim::tests::a_custodian_about_to_lose_sight_hands_over_before_it_does` pins:
 *   D1 is outbid by D2 at tick 1229, predicting the loss 14 s ahead, and hands over at 1234. Half a second at 1×, so the
 *   run pauses there once (`hold`). The count reads 3/4 from tick 1209 to 1221, a merge where the vehicles cross, and
 *   the last caption says so.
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
  /** The run pauses here, once, so a moment that lasts half a second can be read. */
  hold?: boolean;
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
  captions: Caption[];
}

const D1: Selection = { kind: 'drone', id: 1 };
const D3: Selection = { kind: 'drone', id: 3 };

export const STEPS: readonly Step[] = [
  {
    title: 'Held at a glance',
    scenario: '/valley-watch.json',
    seed: 1,
    start: 334,
    lens: 'picture',
    comms: false,
    select: null,
    speed: 4,
    captions: [
      { at: 334, text: 'Fifty drones (blue) search five areas of desert for moving vehicles and keep the ones they find (yellow) in view. Each drone chooses its own task.' },
      { at: 352, text: 'The count at the top, 11/12 held, is how many vehicles a drone is watching right now, out of the 12 in this scenario. One has not been found yet: 1 untracked.' },
      { at: 379.6, text: '12/12 held: a drone has just found the twelfth vehicle.' },
      { at: 396, text: 'The list on the left names each tracked vehicle and the drone holding it. Click a row, or any drone or vehicle on the map, to open its card.' },
    ],
  },
  {
    title: 'Hand off before losing sight',
    scenario: '/crossing.json',
    seed: 6,
    start: 112,
    lens: 'picture',
    comms: false,
    select: D1,
    speed: 1,
    captions: [
      { at: 112, text: 'A small scene at real speed: six drones, four vehicles, flat ground. D1 is selected: it is ringed on the map and its card is open. The thin outline is the ground its camera can see.' },
      {
        at: 122.9,
        hold: true,
        text: 'Paused to read. D1 had just taken vehicle T003, but predicts it will lose sight of it in 14 s. So D2, right beside the vehicle, outbids it. D1’s card says it is handing over, and still watching until D2 reports. Press Play to go on.',
      },
      { at: 123.4, text: 'Handed over: D1 is back to searching and D2 holds T003, which had a drone watching it throughout. The dip to 3/4 just before was two tracks merging where the vehicles crossed: a limit of the tracker, not of the handover.' },
      // docs/perf/m2a/keep-station.json: Valley Watch, 20 seeds, transfers 3,921 before the rule and 1,193 after.
      { at: 133, text: 'Handovers are rare on purpose. A drone that can follow its vehicle keeps it: over 20 runs of the 50-drone scene, that rule cut custody transfers from 3,921 to 1,193.' },
    ],
  },
  {
    title: 'Jammed',
    scenario: '/valley-watch-contested.json',
    seed: 1,
    start: 290,
    lens: 'picture',
    comms: true,
    select: null,
    speed: 2,
    captions: [
      { at: 290, text: 'The same valley, now with a radio model: a drone or the ground station knows only what reaches it over a radio link. At T+05:00 a source of interference switches on east of the ground station.' },
      { at: 302, text: 'The source is on. Each line is a radio link it has degraded, as the ground station knows from the drones’ reports: dotted where the link is weak, solid with an arrowhead where it now works one way only.' },
      // docs/perf/m2b/check-interference.json: the first raised cell 21 or 22 ticks after switch-on in each of 20 seeds.
      {
        at: 314,
        comms: false,
        text: 'Links hidden, to see the rest. A drone labelled JAMMED measures interference on its own radio; DEAF, it no longer hears the station. The hatched cells, Interference (measured), are where the station has such reports: within 2.2 s of switch-on in 20 test runs.',
      },
      {
        at: 332,
        lens: 'truth',
        text: 'Truth: the simulator’s own view, which the operator’s picture never receives. The grey mark east of the ground station is the source, and the wide hatching its footprint. The measured cells show where radios suffer; they do not locate the source.',
      },
    ],
  },
  {
    title: 'Cut off, still working',
    scenario: '/cut-off.json',
    seed: 1,
    start: 285,
    lens: 'picture',
    comms: false,
    select: null,
    speed: 4,
    captions: [
      { at: 285, text: 'Fifty drones, all in contact: Mesh 50/50 at the top. At T+05:00 a scripted break in the radio network cuts 15 of them off for two minutes.' },
      // docs/perf/m2a/check-contact.json: silent 4.9 s after the cut and heard again 0.9 s after the heal, on all 20 seeds.
      { at: 305, text: 'Mesh 35/50 · 1 group out. After 5 s of silence the station rings each missing drone where it last heard it, and badges the group: 15 OUT, with the time since.' },
      {
        at: 335,
        lens: 'truth',
        text: 'Truth: the small grey outlines are where the silent drones really are. They have moved on from where they were last heard: each keeps searching and tracking on the instructions it last received.',
      },
      { at: 385, lens: 'picture', text: 'Back to the operator’s picture, which is poorer for now: it cannot show what the silent drones see. The break heals at T+07:00.' },
      { at: 421, text: 'Heard again: Mesh 50/50. The count rises to 12/12 held as the returning drones report vehicles they kept watching. In 20 test runs every cut-off drone was heard within 0.9 s of the heal.' },
    ],
  },
  {
    title: 'Reach restored, and why',
    scenario: '/far-valleys.json',
    seed: 1,
    start: 470,
    lens: 'picture',
    comms: false,
    select: null,
    speed: 2,
    captions: [
      { at: 470, text: 'Six drones work a valley that the ground station’s radio cannot reach: 6 OUT, last heard over seven minutes ago, 0/6 held. At T+08:01 the station raises its antenna mast from 2 m to 90 m.' },
      // docs/perf/m2a-ui/check-mast.json: six out in one group before the raise, heard within 1.0 s of it, on all 20 seeds.
      { at: 483, text: 'Mast up: MAST 90 M at the station. All six drones are heard within a second, and the vehicles they had been watching appear at once: 6/6 held.' },
      { at: 495, select: D3, text: 'D3 is now selected. Its card says what it is doing and why: holding T003 since T+04:26, more than three minutes before the station could hear it. Show factors opens the numbers behind the choice.' },
      { at: 520, text: 'Your turn. Press 3 to see only what D3 itself knows; 1 returns to the operator’s picture and 2 shows Truth. Click any drone or vehicle to read its card.' },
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

/** The store's rate for a step's speed: 1× is the first of `RATES`, each next one double. */
export function rateOf(speed: Step['speed']): number {
  return RATES[Math.log2(speed)];
}

/** How long the tour's scripted playback runs, s: each step from its start to its last caption, at its speed. */
export function scriptedSeconds(steps: readonly Step[] = STEPS): number {
  return steps.reduce((sum, s) => sum + (s.captions[s.captions.length - 1].at - s.start) / s.speed, 0);
}
