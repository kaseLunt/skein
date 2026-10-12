import { describe, expect, test } from 'vitest';
import { usableView } from '../scene/viewLens';
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, StationDroneInfo } from '../transport/types';
import { type AnswersState, answersFor, answersKey, cardInfo, standsStill, stationAnswersKey, usableInfo } from './queryRule';

const at = (tick: number) => ({ tick }) as Frame;

describe('the one rule for drawing a drone query', () => {
  test('an answer is drawn with a frame at or after the tick it answers for, never an earlier one, and not before a first frame', () => {
    expect(answersFor(100, at(100))).toBe(true);
    expect(answersFor(100, at(250))).toBe(true);
    expect(answersFor(100, at(99))).toBe(false);
    expect(answersFor(100, null)).toBe(false);
  });

  test("the selected drone's query follows it as the View-as query does", () => {
    const info = { id: 4, tick: 3100 } as DroneInfo;
    const view = { view: { id: 4, tick: 3100 } } as DroneViewResult;
    const cases: [Frame | null, boolean][] = [
      [at(3100), true],
      [at(3140), true],
      [at(1000), false],
      [null, false],
    ];
    for (const [frame, drawn] of cases) {
      expect(usableInfo(info, frame)).toBe(drawn ? info : null);
      expect(usableView(view, frame)).toBe(drawn ? view : null);
    }
    expect(usableInfo(null, at(3100))).toBeNull();
  });
});

describe("a card's answers key (D4): its figures at FIGURE_HZ, read again at once when its answers change", () => {
  const info = (id: number, tick: number) => ({ id, tick }) as DroneInfo;
  const view = (tick: number) => ({ view: { id: 4, tick } }) as DroneViewResult;
  const base: AnswersState = { lens: 'picture', viewDrone: null, droneInfo: info(4, 3100), viewResult: null, curr: at(3100), seeks: 3, playing: true, landed: 3100, session: { durationTicks: 7200 } };

  test('a later answer about the same drone keeps the key: playing, the figures wait for their tick', () => {
    expect(answersKey({ ...base, droneInfo: info(4, 3105), curr: at(3106) }, 4)).toBe(answersKey(base, 4));
    expect(answersKey({ ...base, droneInfo: info(4, 3105), curr: at(3106) })).toBe(answersKey(base));
  });

  test('the first answer for a selection, an answer dropped by a seek or a branch, and one not yet drawable each change it', () => {
    const none = answersKey({ ...base, droneInfo: null }, 4);
    expect(answersKey(base, 4)).not.toBe(none);
    // An answer from a later tick than the frame shown (asked before a seek back) counts as none until the frame reaches it.
    expect(answersKey({ ...base, droneInfo: info(4, 3200) }, 4)).toBe(none);
    expect(answersKey({ ...base, droneInfo: info(4, 3200), curr: at(3200) }, 4)).not.toBe(none);
  });

  test("an answer about another drone changes it (a track's custodian handed over); a drone card counts another's as none", () => {
    expect(answersKey({ ...base, droneInfo: info(9, 3100) })).not.toBe(answersKey(base));
    expect(answersKey({ ...base, droneInfo: info(9, 3100) }, 4)).toBe(answersKey({ ...base, droneInfo: null }, 4));
  });

  test('a lens switch, another viewed drone and the View-as answer landing each change it', () => {
    const k = answersKey(base, 4);
    expect(answersKey({ ...base, lens: 'truth' }, 4)).not.toBe(k);
    expect(answersKey({ ...base, lens: 'view', viewDrone: 4 }, 4)).not.toBe(answersKey({ ...base, lens: 'view', viewDrone: 7 }, 4));
    const viewing = { ...base, lens: 'view', viewDrone: 4 };
    expect(answersKey({ ...viewing, viewResult: view(3100) }, 4)).not.toBe(answersKey(viewing, 4));
    // Not yet drawable: as none.
    expect(answersKey({ ...viewing, viewResult: view(3200) }, 4)).toBe(answersKey(viewing, 4));
  });

  test("standing still (paused, or at the run's end), the pause, a frame that lands after it and the answer for the tick shown each change it, so a paused card settles at once and then holds still; a seek's preview does not (Task 12d B4)", () => {
    // The visitor's case: paused at 3882 with the custodian's answer for 3878 drawn, the answer for 3882 still on its way.
    const playing = { ...base, droneInfo: info(4, 3878), curr: at(3882), landed: 3882 };
    const paused = { ...playing, playing: false };
    expect(answersKey(paused, 4)).not.toBe(answersKey(playing, 4));
    const settled = { ...paused, droneInfo: info(4, 3882) };
    expect([answersKey(settled, 4) === answersKey(paused, 4), answersKey(settled) === answersKey(paused)]).toEqual([false, false]);
    // Asked again while paused, the same tick's answer keeps it: nothing more to read.
    expect(answersKey({ ...settled, droneInfo: info(4, 3882) }, 4)).toBe(answersKey(settled, 4));
    // A frame that lands after the pause reads at once; a seek's preview while paused lands nothing, so it waits.
    expect(answersKey({ ...paused, curr: at(3883), landed: 3883 }, 4)).not.toBe(answersKey(paused, 4));
    expect(answersKey({ ...paused, curr: at(5000) }, 4)).toBe(answersKey(paused, 4));
    // Playing, the answer for the tick shown waits for the next read, as before.
    expect(answersKey({ ...playing, droneInfo: info(4, 3882) }, 4)).toBe(answersKey(playing, 4));
    // At the run's last tick no frame comes though the rate is kept: it stands still.
    const ended = { ...playing, session: { durationTicks: 3882 } };
    expect(answersKey({ ...ended, droneInfo: info(4, 3882) }, 4)).not.toBe(answersKey(ended, 4));
    // The View-as answer for the tick shown, likewise.
    const viewing = { ...paused, lens: 'view', viewDrone: 4, viewResult: view(3878) };
    expect(answersKey({ ...viewing, viewResult: view(3882) }, 4)).not.toBe(answersKey(viewing, 4));
  });

  test("a card's custodian answer: standing still, only the one for the tick shown, never an earlier tick's figure; playing, as the one rule allows (Task 12d B4)", () => {
    const [early, now, later] = [info(4, 3878), info(4, 3882), info(4, 3900)];
    expect([cardInfo(early, at(3882), true), cardInfo(now, at(3882), true), cardInfo(early, at(3882), false), cardInfo(later, at(3882), false), cardInfo(null, at(3882), true)]).toEqual([null, now, early, null, null]);
    expect(cardInfo(now, at(3882), true)).toBe(now);
    const still = (playing: boolean, tick: number) => standsStill({ playing, curr: at(tick), session: { durationTicks: 100 } });
    expect([still(false, 10), still(true, 100), still(true, 99), standsStill({ playing: true, curr: null, session: null })]).toEqual([true, true, false, false]);
  });

  test("every landing changes it, an answer held or none: a track card with no custodian's answer shows the landed tick at once (Task 2 review I1)", () => {
    // An unheld track's card holds no answer before the seek or after it: only the landing tells the two apart.
    const unheld = { ...base, droneInfo: null };
    expect(answersKey({ ...unheld, curr: at(150), seeks: 4 })).not.toBe(answersKey(unheld));
    expect(answersKey({ ...unheld, curr: at(150), seeks: 4 }, 4)).not.toBe(answersKey(unheld, 4));
    // A frame played on, or a seek's preview, counts no landing: the figures wait for their tick.
    expect(answersKey({ ...unheld, curr: at(3101) })).toBe(answersKey(unheld));
  });
});

describe("the station card's answers key (D4, as `answersKey` is the drone card's): its words at FIGURE_HZ, read again at once when its answer changes", () => {
  const station = (id: number, tick: number) => ({ id, tick }) as StationDroneInfo;
  const base = { lens: 'picture', curr: at(3700), seeks: 3, playing: true, landed: 3700, session: { durationTicks: 7200 }, stationInfo: station(37, 3700) };
  const none = { ...base, stationInfo: null };

  test("the station's first answer for D37 that may be drawn changes it; one not yet drawable (from a later tick) counts as none", () => {
    expect(stationAnswersKey(base, 37)).not.toBe(stationAnswersKey(none, 37));
    expect(stationAnswersKey({ ...base, stationInfo: station(37, 3800) }, 37)).toBe(stationAnswersKey(none, 37));
    expect(stationAnswersKey({ ...base, stationInfo: station(37, 3800), curr: at(3800) }, 37)).not.toBe(stationAnswersKey({ ...none, curr: at(3800) }, 37));
  });

  test("another drone's answer counts as none for D37; a landed seek and a lens switch each change it", () => {
    expect(stationAnswersKey({ ...base, stationInfo: station(5, 3700) }, 37)).toBe(stationAnswersKey(none, 37));
    expect(stationAnswersKey({ ...base, seeks: 4 }, 37)).not.toBe(stationAnswersKey(base, 37));
    expect(stationAnswersKey({ ...base, lens: 'truth' }, 37)).not.toBe(stationAnswersKey(base, 37));
  });

  test('playing, a later answer about the same drone changes nothing: its words wait for the next read', () => {
    expect(stationAnswersKey({ ...base, stationInfo: station(37, 3705), curr: at(3706) }, 37)).toBe(stationAnswersKey(base, 37));
  });

  test('standing still, the pause, a frame landing after it and the answer for the tick shown each change it (Task 12d B4)', () => {
    const playing = { ...base, stationInfo: station(37, 3698), curr: at(3700) };
    const paused = { ...playing, playing: false };
    expect(stationAnswersKey(paused, 37)).not.toBe(stationAnswersKey(playing, 37));
    expect(stationAnswersKey({ ...paused, curr: at(3701), landed: 3701 }, 37)).not.toBe(stationAnswersKey(paused, 37));
    const settled = { ...paused, stationInfo: station(37, 3700) };
    expect(stationAnswersKey(settled, 37)).not.toBe(stationAnswersKey(paused, 37));
    // Asked again while paused, the same tick's answer keeps it: nothing more to read.
    expect(stationAnswersKey({ ...settled, stationInfo: station(37, 3700) }, 37)).toBe(stationAnswersKey(settled, 37));
  });
});
