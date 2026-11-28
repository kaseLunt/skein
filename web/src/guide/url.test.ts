import { describe, expect, test } from 'vitest';
import { replayInputs, startFlags, startParams } from '../startParams';
import { STEPS } from './steps';
import { START_PARAMS, bareVisit, scenarioUrl, settledUrl, stepUrl, tourStep, withoutTour } from './url';

const root = { pathname: '/', search: '' };

describe('the guide’s URLs (docs/specs/2026-11-20-guide-and-tour.md)', () => {
  test('`tour=<n>` names a step, 1 to the last; anything else names none', () => {
    expect(['?tour=1', '?scenario=/cut-off.json&seed=1&at=255&tour=4', `?tour=${STEPS.length}`].map(tourStep)).toEqual([1, 4, STEPS.length]);
    expect(['', '?tour=', '?tour=0', `?tour=${STEPS.length + 1}`, '?tour=-1', '?tour=2.5', '?tour=two', '?tour=1e0', '?tour=01x', '?seed=1'].map(tourStep)).toEqual(Array(10).fill(null));
  });

  test('a bare visit has no start parameter: any of them, the tour’s own among them, is a visit to a scene; a device flag alone stays bare', () => {
    expect(START_PARAMS).toEqual(['scenario', 'seed', 'at', 'lens', 'comms', 'inputs', 'probe', 'tour']);
    expect(['', '?', '?lookahead=0', '?snapshotBudget=16&lookahead=0', '?epoch=2026-09-30T13:59:50Z'].map(bareVisit)).toEqual([true, true, true, true, true]);
    expect(START_PARAMS.map((p) => bareVisit(`?${p}=1`))).toEqual(START_PARAMS.map(() => false));
    expect(['?scenario=/cut-off.json&seed=1&at=360', '?lookahead=0&seed=1', '?tour=3', '?probe=0', '?inputs=[]'].map(bareVisit)).toEqual([false, false, false, false, false]);
  });

  test('a step’s URL is its scene as the documented start parameters, then `tour=<n>`; the scenario’s leading slash as every scene link has it', () => {
    expect(stepUrl(1, root)).toBe('/?scenario=/valley-watch.json&seed=1&at=363&tour=1');
    expect(stepUrl(2, root)).toBe('/?scenario=/valley-watch.json&seed=5&at=266&tour=2');
    expect(stepUrl(3, root)).toBe('/?scenario=/valley-watch-contested.json&seed=1&at=288&comms=1&tour=3');
    expect(stepUrl(4, root)).toBe('/?scenario=/cut-off.json&seed=1&at=255&tour=4');
    // Step 5 carries its order, the scenario's own input log, as the `inputs` parameter reads it: JSON, percent-encoded.
    const five = stepUrl(5, root);
    expect([five.startsWith('/?scenario=/stranded.json&seed=1&at=17&inputs=%5B%7B%22tick%22%3A280%2C%22input%22%3A%7B%22AddWatchArea%22'), five.endsWith('&tour=5'), /[\s"[\]{}]/.test(five)]).toEqual([true, true, false]);
  });

  test('a step’s input log is in its address, and the session reads from it the log the step names: the order is replayed, and a tour page without it is set right', () => {
    const search = stepUrl(5, root).slice(1);
    expect(replayInputs(search)).toEqual(STEPS[4].inputs);
    expect(STEPS.slice(0, 4).map((_, i) => replayInputs(stepUrl(i + 1, root).slice(1)))).toEqual([[], [], [], []]);
    // The address as the step writes it holds its scene; one whose log was dropped or edited does not.
    expect(settledUrl({ pathname: '/', search })).toBeNull();
    const without = new URLSearchParams(search);
    without.delete('inputs');
    expect(settledUrl({ pathname: '/', search: `?${without}` })).toBe(stepUrl(5, root));
    without.set('inputs', '[]');
    expect(settledUrl({ pathname: '/', search: `?${without}` })).toBe(stepUrl(5, root));
    expect(settledUrl({ pathname: '/', search: '?tour=5&lookahead=0' })).toBe(stepUrl(5, { pathname: '/', search: '?lookahead=0' }));
  });

  test('the session a step’s URL starts is the step’s: the scenario, the seed, the second, the lens and the Comms layer, paused there until the tour plays', () => {
    STEPS.forEach((step, i) => {
      const search = stepUrl(i + 1, root).slice(1);
      expect(startParams(search), step.title).toEqual({ scenario: step.scenario, seed: BigInt(step.seed) });
      expect(startFlags(search), step.title).toEqual({ lens: step.lens, comms: step.comms, at: step.start, play: false });
      expect(tourStep(search), step.title).toBe(i + 1);
    });
  });

  test('without `tour` a step’s URL is the same scene with no card: a share link', () => {
    for (let n = 1; n <= STEPS.length; n++) {
      const share = stepUrl(n, root, false);
      expect(share).toBe(stepUrl(n, root).replace(`&tour=${n}`, ''));
      expect([tourStep(share.slice(1)), bareVisit(share.slice(1))]).toEqual([null, false]);
    }
  });

  test('every URL is a query on the page’s own path: a page under /skein/ stays under /skein/', () => {
    const page = { pathname: '/skein/', search: '?lookahead=0' };
    for (let n = 1; n <= STEPS.length; n++) {
      const url = stepUrl(n, page);
      expect(url.startsWith('/skein/?'), url).toBe(true);
      // The scenario parameter's value is unchanged: the file's own path, its slash kept, never the page's.
      expect(new URLSearchParams(url.slice(url.indexOf('?'))).get('scenario')).toBe(STEPS[n - 1].scenario);
      expect(url).toContain(`scenario=${STEPS[n - 1].scenario}&`);
    }
    expect(stepUrl(2, page)).toBe('/skein/?scenario=/valley-watch.json&seed=5&at=266&lookahead=0&tour=2');
    expect(stepUrl(2, { pathname: '/skein/index.html', search: '' })).toBe('/skein/index.html?scenario=/valley-watch.json&seed=5&at=266&tour=2');
    expect(scenarioUrl('/cut-off.json', page)).toBe('/skein/?scenario=/cut-off.json&seed=1&lookahead=0');
    expect(withoutTour({ pathname: '/skein/', search: '?scenario=/valley-watch.json&seed=5&at=266&tour=2' })).toBe('/skein/?scenario=/valley-watch.json&seed=5&at=266');
    expect(settledUrl({ pathname: '/skein/', search: '?tour=4' })).toBe('/skein/?scenario=/cut-off.json&seed=1&at=255&tour=4');
    // No URL the guide builds begins at the domain's root from a page that does not.
    const built = [stepUrl(1, page), stepUrl(1, page, false), scenarioUrl('/far-valleys.json', page), withoutTour(page), settledUrl({ pathname: '/skein/', search: '?tour=1' })!];
    expect(built.filter((u) => !u.startsWith('/skein/'))).toEqual([]);
  });

  test('a path that begins with more than one slash is written with one: no link the guide builds can be another site’s address (review finding 4)', () => {
    // On a host that serves the app for any path, `//evil.invalid/` as a link's start would be the site evil.invalid.
    for (const pathname of ['//evil.invalid/', '///evil.invalid/', '/\\evil.invalid/', '\\\\evil.invalid/']) {
      const page = { pathname, search: '?lookahead=0' };
      const built = [stepUrl(1, page), stepUrl(3, page, false), scenarioUrl('/cut-off.json', page), withoutTour({ pathname, search: '?tour=2' }), settledUrl({ pathname, search: '?tour=2' })!];
      for (const url of built) {
        expect(url.startsWith('/evil.invalid/'), `${pathname} gave ${url}`).toBe(true);
        // Resolved by a browser against the page's own site, it stays on that site.
        expect(new URL(url, 'https://skein.example/').origin, url).toBe('https://skein.example');
      }
    }
    expect(stepUrl(2, { pathname: '//evil.invalid/', search: '' })).toBe('/evil.invalid/?scenario=/valley-watch.json&seed=5&at=266&tour=2');
    // A path with one slash is left as it is, inner doubles included: only the start can change the site.
    expect(stepUrl(5, { pathname: '/skein//x/', search: '' }).startsWith('/skein//x/?')).toBe(true);
  });

  test('a step’s URL keeps the page’s device flags and drops another scene’s parameters, a replay’s and the probe’s', () => {
    const page = { pathname: '/', search: '?scenario=/cut-off.json&seed=9&at=10&lens=truth&comms=1&inputs=%5B%5D&engine=abc&probe=1&coverWait=30&tour=4&lookahead=0&snapshotBudget=16&epoch=2026-09-30T13:59:50Z' };
    expect(stepUrl(1, page)).toBe('/?scenario=/valley-watch.json&seed=1&at=363&lookahead=0&snapshotBudget=16&epoch=2026-09-30T13%3A59%3A50Z&tour=1');
    expect(new URLSearchParams(stepUrl(1, page).slice(1)).get('epoch')).toBe('2026-09-30T13:59:50Z');
  });

  test('Exit leaves the URL at the scene: `tour` gone, the rest as it was', () => {
    expect(withoutTour({ pathname: '/', search: '?scenario=/cut-off.json&seed=1&at=255&tour=4&lookahead=0' })).toBe('/?scenario=/cut-off.json&seed=1&at=255&lookahead=0');
    // Step 5's share link keeps its order: the same run, with no card.
    expect(replayInputs(withoutTour({ pathname: '/', search: stepUrl(5, root).slice(1) }).slice(1))).toEqual(STEPS[4].inputs);
    expect(withoutTour({ pathname: '/', search: '?tour=5' })).toBe('/');
    expect(withoutTour(root)).toBe('/');
  });

  test('a tour page’s URL is set to its step’s scene when it gives the step alone or another scene; a step’s own URL and a page off the tour are left', () => {
    expect(settledUrl({ pathname: '/', search: '?tour=3' })).toBe(stepUrl(3, root));
    expect(settledUrl({ pathname: '/', search: '?tour=3&lookahead=0' })).toBe('/?scenario=/valley-watch-contested.json&seed=1&at=288&comms=1&lookahead=0&tour=3');
    expect(settledUrl({ pathname: '/', search: '?scenario=/cut-off.json&seed=1&at=255&tour=2' })).toBe(stepUrl(2, root));
    expect(settledUrl({ pathname: '/', search: '?scenario=/valley-watch.json&seed=5&at=266&lens=truth&tour=2' })).toBe(stepUrl(2, root));
    for (let n = 1; n <= STEPS.length; n++) expect(settledUrl({ pathname: '/', search: stepUrl(n, root).slice(1) })).toBeNull();
    expect([settledUrl(root), settledUrl({ pathname: '/', search: '?scenario=/cut-off.json&seed=1&at=360' }), settledUrl({ pathname: '/', search: '?tour=9' })]).toEqual([null, null, null]);
  });
});
