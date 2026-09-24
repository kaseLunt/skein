import type { RoadsFile, ScenarioFile, TerrainHeader } from '../transport/types';

export interface LoadedScenario {
  scenarioJson: string;
  scenario: ScenarioFile;
  headerJson: string;
  header: TerrainHeader;
  heights: Uint8Array;
  roadsJson: string;
  roads: RoadsFile;
}

export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

async function get(fetchFn: FetchLike, url: string, what: string) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`could not load ${what} (${url}): HTTP ${response.status}`);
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
  return { scenarioJson, scenario, headerJson, header, heights, roadsJson, roads: parse<RoadsFile>(roadsJson, 'roads', roadsAt.href) };
}
