/*
 * About's words (docs/specs/2026-11-20-guide-and-tour.md): what the model is, what is simulated and what is not, what
 * was found against a central controller, the limits, what it covers, and the data and font credits. Data, apart from
 * the dialog that shows it, so `aboutText.test.ts` reads every figure here against the file it comes from: a scenario, a
 * measurement, the terrain tile's header, the parity cases, the design's budget table. Nothing claims what is not built.
 */

/** The opening paragraph. The tile is 1,024 cells of 10 m each way (`scenarios/tiles/valley-of-fire/tile.json`). */
export const INTRO =
  'Skein is a simulation of a team of small drones that searches about 10 by 10 km of desert for vehicles and keeps the ones it finds in view, together with the console one person would use to supervise it. It is a software project about how such a team can share the work with no central controller and still explain every choice. The drones and the vehicles are simulated: no aircraft, no vehicle and no live or recorded feed is behind them. The ground is real, from public data.';

/**
 * What the model simulates, in a newcomer's words. The sensor's range, the report period, the auction's round and its
 * horizon are the model's defaults, as `scenarios/ridge-handoff.json` and `scenarios/crossing.json` write them out
 * (`sensor.max_range_m`, `tracking.report_period_s`, `custody.round_period_s`, `custody.horizon_s`).
 */
export const SIMULATED: readonly [string, string][] = [
  ['Sensing', 'Each drone has a simple camera model. It sees a vehicle only with a clear line of sight over the terrain and within 1,500 m, less reliably with distance. It gets a position with some error, never an identity.'],
  ['Tracking', 'Each drone estimates where every vehicle it has seen is and how fast it moves, and shares that twice a second; whoever hears it merges it with what they know. The ground station does the same from the reports that reach it. That is the operator’s picture.'],
  ['Coordination', 'There is no central controller. Once a second the drones bid for each vehicle, looking 20 s ahead along the roads and over the terrain. A drone that can follow its vehicle keeps it; one about to lose sight can be outbid first, and keeps watching until its successor reports.'],
  ['Communications', 'Radio links are worked out from the distance and the terrain between two antennas. A scenario can script a source of interference, a break in the network or a raised antenna mast. A drone that hears nothing carries on with the instructions it last received.'],
  ['Supervision', 'The operator can draw priority watch areas and mark a track high priority. Every drone’s card says what it is doing, why, and what else it weighed. Three views: the operator’s picture, Truth (the simulator’s own state, for checking) and View as one drone.'],
];

/**
 * Against a central controller: what the study of docs/specs/2026-11-22-why-decentralized.md found, a paragraph each for
 * what was run, the two set against each other, the station cut off from every drone, and what was not measured. Every
 * figure is read from docs/perf/why-decentralized/sweep.json, whose `about` defines its fields; the fleet and the vehicles
 * are the scenes'. The earlier reading is sweep-third.json beside it, and the fault is the one
 * docs/perf/identity/gate.json counts before and after its repair. The lead as it was read again on other seeds, by a
 * rule committed first, is replication.json beside them (the design note's fifth addendum and "The fifth reading, read").
 */
export const AGAINST_CENTRAL: readonly string[] = [
  'The team here has no central controller. To see what that is worth, the same scenes were also run with the ground station deciding once a second which drone watches which vehicle: 14 settings, from a perfect network to the station cut off from all 50 drones, on 60 seeds each.',
  'An earlier reading had the station slightly ahead in every setting. A fault was then found in the team and repaired, two drones holding one vehicle under different names. The two were then measured again on other seeds, chosen before any was run. On a perfect network, on 480 of them, the station had led by 0.30 points of custody in the operator’s picture before the repair, and after it the gap was 0.07 points, which is less than those seeds can tell from none; a gap of 0.10 could have shown. With the station cut off from 30 of the 50 drones, on 240 seeds, the run with the station assigning held 0.5 points more in the operator’s picture, and what the drones themselves were watching was not shown to differ. On the first sixty seeds, what a drone did when no order reached it made no difference that was shown.',
  'With the station cut off from every drone for four minutes, the operator’s picture held almost nothing. The team went on as before: what its own drones were watching was the same as with no break, on every one of the 60 seeds.',
  'These scenes fly 50 drones over 12 vehicles, which leaves an auction little to decide. A scarcer fleet, vehicles that arrive during a break and drones that are lost are not measured.',
];

/** The limits (docs/releases/m2b-jamming.md "Limits", m2a-radio-engine.md and m2a-ui.md "Honest limits"). */
export const LIMITS: readonly string[] = [
  // tools/parity/cases.txt: native and WebAssembly digests agree on each of its cases.
  'It is a model, not a prediction. The software is checked against itself: the same run gives the same result natively and in the browser, on 16 of 16 test cases. It has not been compared with real radios or field data.',
  'The radio model is simple: loss over distance and over one terrain edge, with no fading and no limit on how much a link can carry.',
  'The tracker can merge or swap two vehicles that pass close together, and is overconfident while a vehicle turns.',
  'The measured interference region shows where radios suffer. It never locates the source.',
  // docs/perf/m2c/check-intent.json, check-reconnect.json; `custody.helpers` is `climb` in scenarios/stranded.json alone.
  // The console's part (docs/specs/2026-11-21-heal-console.md) reads the station's heartbeats and its own radio, so it
  // trails the drones: `sim/heal_console_tests.rs` has the picture mark Stranded's climb after the drone has climbed.
  'The ground station sends an instruction again until every drone has it, so one given during a break reaches the cut-off drones when it heals. Only one scenario, Stranded, has cut-off drones climb to relay for the others; elsewhere a cut-off team waits for the break to end. What the console says of a climb, of the relay and of who has received an instruction is what the ground station has heard, so it trails what the drones themselves know.',
  // M2 D12, as the code branches (`DronePanel`): a heard drone's card is `droneCard` over the drone's own record's query
  // (`Sim::drone_info`), a silent one's `stationCard` over the station's fleet entry; the frame's FLEET, CONTACT, LINK and
  // MESH layers are the station's. No message carries a decision record (`skein_model::msg`).
  'While a drone is heard, its card reads the drone’s own record, its reasons included; the map, the lists, the counts and a silent drone’s card are built from what the ground station has received. Sending a drone’s reasons over the radio is not built.',
  // docs/perf/m2b/scale-200.json: 18.906 ms a tick at 200 drones, natively; the 3 ms is the design's tick budget.
  'The scenes here fly 50 drones or fewer. At 200, one step of the simulation takes 18.9 ms in a native build, against a budget of 3 ms; larger teams are future work.',
];

/** What it covers: the content boundary, said as what is there. */
export const COVERS =
  'Skein covers sensing, tracking, communications, coordination and human supervision, and nothing else. The vehicles are of unknown affiliation: the team finds them and keeps them in view, and that is all it does.';

/** The data and the type the app shows (the tile's `provenance`, `imagery.json`'s, `web/src/fonts/OFL.txt`). */
export const CREDITS: readonly string[] = [
  'Terrain: USGS 3DEP elevation, 1/3 arc-second, public domain. The place is Valley of Fire, Nevada.',
  'Roads: US Census TIGER/Line, public domain.',
  'Imagery (the B key): USDA NAIP, 2022, public domain, shown in gray.',
  'Type: IBM Plex Sans and IBM Plex Mono, © IBM Corp., under the SIL Open Font License 1.1.',
  'Map symbols follow the frame shapes of MIL-STD-2525D.',
  'The green banner at the top and bottom is a convention of consoles like this one, not a status: this is an independent project on public data.',
];
