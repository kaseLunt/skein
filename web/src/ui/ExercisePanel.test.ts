import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test } from 'vitest';
import { useRadio } from '../state/radio';
import { useStore } from '../state/store';
import type { InterferenceTruth, SessionInfo } from '../transport/types';
import { EXERCISE_SOURCE_CAP, ExercisePanel, exercisePanelShown } from './ExercisePanel';

/** The tick the landed frame stands at; the answer is current once it is no later. */
const TICK = 100;

function truthWith(count: number): InterferenceTruth {
  const jammers = Array.from({ length: count }, (_, i) => ({ id: i + 1, site: { e: 1200 + i, n: 3400 }, pos: { e: 1200 + i, n: 3400, u: 2 }, active: i % 2 === 0, power_w: 1, footprint: [0] }));
  return { tick: TICK, grid: { cell_m: 500, cols: 1, rows: 1 }, jammers };
}

/**
 * A server render reads zustand's initial state (its server snapshot), so the answer goes into the initial state for the
 * render and the store is put back after.
 */
function render(count: number): string {
  const initial = useRadio.getInitialState();
  const kept = { ...initial };
  Object.assign(initial, { placing: null, truth: truthWith(count) });
  try {
    return renderToStaticMarkup(createElement(ExercisePanel, { session: { tickHz: 10 } as unknown as SessionInfo }));
  } finally {
    Object.assign(initial, kept);
  }
}

describe('the exercise panel', () => {
  beforeEach(() => {
    useStore.setState({ tool: 'select', lens: 'picture', curr: { tick: TICK } as never });
  });

  test('D26 allows four sources; with four placed or scheduled both Place buttons are disabled with a note', () => {
    expect(EXERCISE_SOURCE_CAP).toBe(4);
    const full = render(4);
    expect(full.match(/<button[^>]*disabled=""[^>]*>Place \d+ W<\/button>/g)).toHaveLength(2);
    expect(full).toContain('At most 4 sources. Lift one to place another.');
    // A lift stays possible at the cap.
    expect(full).toContain('Lift J4');
  });

  test('below the cap the Place buttons are enabled and there is no note', () => {
    const open = render(3);
    expect(open).not.toContain('disabled');
    expect(open).not.toContain('At most');
  });

  test('coordinates are set in the mono face, and the panel wears the hatched frame class', () => {
    const html = render(1);
    expect(html).toMatch(/<span class="mono muted small">E 1200 · N 3400 m<\/span>/);
    expect(html).toContain('class="list-slot exercise-panel"');
    const css = readFileSync(new URL('./app.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.exercise-panel \{[^}]*border-image: repeating-linear-gradient\(45deg/);
    expect(css).toMatch(/\.exercise-panel \.muted \{/);
    expect(css).toMatch(/\.exercise-panel \.small \{/);
  });
});

describe('the lens-bar tag', () => {
  test('shows with the panel in the slot, and not under a card below 1500 px or with another panel open', () => {
    expect(exercisePanelShown('exercise', false, false)).toBe(true);
    expect(exercisePanelShown('exercise', true, false)).toBe(true);
    expect(exercisePanelShown('exercise', false, true)).toBe(true);
    expect(exercisePanelShown('exercise', true, true)).toBe(false);
    expect(exercisePanelShown('tracks', false, false)).toBe(false);
    expect(exercisePanelShown(null, false, false)).toBe(false);
  });

  test('the lens bar mounts EXERCISE once, after the lens tag and before the Comms words, in the tag type', () => {
    const chrome = readFileSync(new URL('./StageChrome.tsx', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(chrome).toContain("const EXERCISE_TAG = 'EXERCISE';");
    expect(chrome.match(/data-testid="exercise-tag"/g)).toHaveLength(1);
    expect(chrome).toContain('{exerciseShown && (');
    const [tag, exercise, comms] = ['data-testid="lens-tag"', 'data-testid="exercise-tag"', '<CommsCount lens={lens} />'].map((s) => chrome.indexOf(s));
    expect([tag >= 0, tag < exercise, exercise < comms]).toEqual([true, true, true]);
    expect(chrome).toContain('className="lens-tag exercise-tag"');
  });
});
