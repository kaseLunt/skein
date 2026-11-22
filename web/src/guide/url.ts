import { STEPS, type Step } from './steps';

/*
 * The guide's URLs. A tour step is one page load: the step's scene as the documented start parameters, with `tour=<n>`
 * added, so the same URL without `tour` is the scene with no card, a share link. Every URL built here is a query on the
 * page's own path (`pagePath`), never on the domain's root, so the app works under a sub-path (`https://host/skein/`). A
 * `scenario` value keeps its leading slash (`/cut-off.json`), as every scene link has it: it names a file under the app's
 * base (`scenarioFileUrl` in `startParams.ts`).
 */

/** The parameters that choose or start a scene: with any of them the visit is not a bare one, and no welcome shows. */
export const START_PARAMS = ['scenario', 'seed', 'at', 'lens', 'comms', 'inputs', 'probe', 'tour'] as const;

/** What a step's URL sets or drops: the start parameters, a replay's engine guard and the probe's wait. */
const SCENE_PARAMS: readonly string[] = [...START_PARAMS, 'engine', 'coverWait'];

/** Where a page stands, as much of `window.location` as a URL here needs. */
export type Page = Pick<Location, 'pathname' | 'search'>;

/**
 * The page's path as a URL here starts with it: one leading slash, whatever the address had. A path that begins with two
 * is, written at the start of a link, another site's address (`//host/…`), and a host that serves the app for any path
 * would let such an address turn the tour's links into links off the site.
 */
export function pagePath(page: Pick<Page, 'pathname'>): string {
  return page.pathname.replace(/^[/\\]+/, '/');
}

/** The tour step the URL names, 1 to the last: `tour=<n>`; null without one, or for anything that is no step. */
export function tourStep(search: string): number | null {
  const raw = new URLSearchParams(search).get('tour');
  const n = raw !== null && /^[1-9]\d*$/.test(raw) ? Number(raw) : NaN;
  return n >= 1 && n <= STEPS.length ? n : null;
}

/** Whether the URL is a bare visit: none of the start parameters. A device flag alone (`lookahead=0`) keeps it bare. */
export function bareVisit(search: string): boolean {
  const q = new URLSearchParams(search);
  return START_PARAMS.every((p) => !q.has(p));
}

/**
 * A step's scene as the start parameters the URL carries: the lens and the Comms layer only when not the defaults, and the
 * step's input log, where it has one, as the `inputs` parameter reads it (`replayInputs`): JSON, so the same address
 * without `tour` replays the same run.
 */
function sceneParams(step: Step): [string, string][] {
  return [
    ['scenario', step.scenario],
    ['seed', String(step.seed)],
    ['at', String(step.start)],
    ...(step.lens === 'truth' ? ([['lens', 'truth']] as [string, string][]) : []),
    ...(step.comms ? ([['comms', '1']] as [string, string][]) : []),
    ...(step.inputs ? ([['inputs', JSON.stringify(step.inputs)]] as [string, string][]) : []),
  ];
}

/** A query string of `params`, each value encoded but for its slashes, which a query may hold as they are. */
function query(params: [string, string][]): string {
  return params.length === 0 ? '' : `?${params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%2F/g, '/')}`).join('&')}`;
}

/** The page's parameters that choose no scene (`lookahead`, `snapshotBudget`, `epoch`): a step's URL keeps them. */
function kept(search: string): [string, string][] {
  return [...new URLSearchParams(search)].filter(([k]) => !SCENE_PARAMS.includes(k));
}

/**
 * Step `n`'s URL from the page at `page`: its path, the step's scene, the page's device flags and, unless `tour` is
 * false, `tour=<n>`. Without `tour` it is the same scene with no card.
 */
export function stepUrl(n: number, page: Page, tour = true): string {
  const tail: [string, string][] = tour ? [['tour', String(n)]] : [];
  return `${pagePath(page)}${query([...sceneParams(STEPS[n - 1]), ...kept(page.search), ...tail])}`;
}

/** A scenario from its start at seed 1, on the page's path: the closing card's other scenes. */
export function scenarioUrl(scenario: string, page: Page): string {
  return `${pagePath(page)}${query([['scenario', scenario], ['seed', '1'], ...kept(page.search)])}`;
}

/** The page's own URL without `tour`: where Exit leaves the visitor, in the scene the step opened. */
export function withoutTour(page: Page): string {
  return `${pagePath(page)}${query([...new URLSearchParams(page.search)].filter(([k]) => k !== 'tour'))}`;
}

/** Whether the URL holds step `n`'s scene as `stepUrl` writes it: the same scenario, seed, second, lens, Comms layer and input log. */
function holdsScene(n: number, search: string): boolean {
  const q = new URLSearchParams(search);
  const want = new Map(sceneParams(STEPS[n - 1]));
  return SCENE_PARAMS.filter((p) => p !== 'tour').every((p) => (q.get(p) ?? null) === (want.get(p) ?? null));
}

/**
 * The URL a tour page should stand at, or null when it does already (or is no tour page): `tour=<n>` means step n's
 * scene, so a link that gives the step alone (`?tour=3`), or one whose scene was edited, is set right before the session
 * reads it (`settleTourUrl`).
 */
export function settledUrl(page: Page): string | null {
  const n = tourStep(page.search);
  return n === null || holdsScene(n, page.search) ? null : stepUrl(n, page);
}

/** Set a tour page's URL to its step's scene, in place, before the session starts from it (`settledUrl`). */
export function settleTourUrl(): void {
  const to = settledUrl(window.location);
  if (to !== null) window.history.replaceState(window.history.state, '', `${to}${window.location.hash}`);
}
