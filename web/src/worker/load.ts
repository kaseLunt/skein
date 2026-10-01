import type { RoadsFile, ScenarioFile, SessionInfo, TerrainHeader } from '../transport/types';

/** The resolved URL of every file a scenario is made of. */
export interface ScenarioUrls {
  scenario: string;
  header: string;
  heights: string;
  roads: string;
}

export interface LoadedScenario {
  scenarioJson: string;
  scenario: ScenarioFile;
  headerJson: string;
  header: TerrainHeader;
  heights: Uint8Array;
  roadsJson: string;
  roads: RoadsFile;
  urls: ScenarioUrls;
}

export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

/** Whether a response is the app's own page: Vite's servers (and many static hosts) answer a missing path with index.html. */
export function isAppPage(headers?: { get(name: string): string | null }): boolean {
  return headers?.get('content-type')?.toLowerCase().startsWith('text/html') === true;
}

async function get(fetchFn: FetchLike, url: string, what: string) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`could not load ${what} (${url}): HTTP ${response.status}`);
  if (isAppPage(response.headers)) {
    throw new Error(`could not load ${what} (${url}): not found (server returned an HTML page)`);
  }
  return response;
}

function parse<T>(text: string, what: string, url: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${what} ${url} is not valid JSON`);
  }
}

/** Fetch a scenario and the terrain and road files it references (paths relative to each file). */
export async function loadScenario(fetchFn: FetchLike, scenarioUrl: string, base: string): Promise<LoadedScenario> {
  const scenarioAt = new URL(scenarioUrl, base);
  const scenarioJson = await (await get(fetchFn, scenarioAt.href, 'scenario')).text();
  const scenario = parse<ScenarioFile>(scenarioJson, 'scenario', scenarioAt.href);
  const headerAt = new URL(scenario.terrain, scenarioAt);
  const headerJson = await (await get(fetchFn, headerAt.href, 'terrain header')).text();
  const header = parse<TerrainHeader>(headerJson, 'terrain header', headerAt.href);
  const heightsAt = new URL(header.heights, headerAt);
  const heights = new Uint8Array(await (await get(fetchFn, heightsAt.href, 'terrain heights')).arrayBuffer());
  const roadsAt = new URL(scenario.roads, scenarioAt);
  const roadsJson = await (await get(fetchFn, roadsAt.href, 'roads')).text();
  const urls = { scenario: scenarioAt.href, header: headerAt.href, heights: heightsAt.href, roads: roadsAt.href };
  return {
    scenarioJson,
    scenario,
    headerJson,
    header,
    heights,
    roadsJson,
    roads: parse<RoadsFile>(roadsJson, 'roads', roadsAt.href),
    urls,
  };
}

/**
 * The session's terrain from a loaded scenario: the tile's header and heights (16-bit samples in a buffer of their own, to
 * be transferred to the page), and the header's URL as the worker resolved it. What lies beside the tile, the context ring,
 * loads from there, so the page never resolves the scenario's path again against its own URL (Task 8 review M3).
 */
export function sessionTerrain(loaded: LoadedScenario): SessionInfo['terrain'] {
  return { header: loaded.header, heights: new Uint16Array(loaded.heights.slice().buffer), url: loaded.urls.header };
}

// Engine messages about the height file itself (`TerrainError::HeightBytes`, `HeightCount`, `NonFinite`).
const HEIGHTS_PROBLEM = /^terrain: (expected \d+ (bytes of heights|height samples)|terrain contains a non-finite height)/;

/** Prefix an engine load error (`ScenarioError` text) with the URL of the file it concerns. */
export function withFileUrl(message: string, urls: ScenarioUrls): string {
  let url: string | undefined;
  if (message.startsWith('scenario JSON') || message.startsWith('invalid scenario')) url = urls.scenario;
  else if (message.startsWith('roads')) url = urls.roads;
  else if (message.startsWith('terrain:')) url = HEIGHTS_PROBLEM.test(message) ? urls.heights : urls.header;
  return url ? `${url}: ${message}` : message;
}
