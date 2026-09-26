import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  EVENT_KINDS,
  INPUTS,
  REASONS,
  decodeDroneInfo,
  decodeDroneView,
  decodeEvents,
  decodeInput,
  decodeReason,
} from './decode';
import { trackPriorityInput, watchAreaInput } from './inputs';
import type { OperatorInput } from './types';

/** A fixture the Rust side generates (`skein web-fixtures`); `committed_web_fixtures_match_the_generator` keeps it current. */
function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

const variantOf = (v: unknown) => (typeof v === 'string' ? v : Object.keys(v as object)[0]);

describe('the engine contract', () => {
  test('every event kind decodes, and both sides list the same kinds', () => {
    const events = decodeEvents(fixture('events.json'));
    expect(new Set(events.map((e) => variantOf(e.kind)))).toEqual(new Set(EVENT_KINDS));
  });

  test('every reason decodes, and both sides list the same reasons', () => {
    const reasons = (fixture('reasons.json') as unknown[]).map((r) => decodeReason(r));
    expect(new Set(reasons.map(variantOf))).toEqual(new Set(REASONS));
  });

  test('a drone query and a drone view decode', () => {
    const info = decodeDroneInfo(fixture('drone-info.json'));
    expect(info.record.alternatives.map(variantOf)).toEqual(['Hold', 'Search', 'Hold']);
    expect(info.record.alternatives[info.record.chosen!]).toHaveProperty('Hold');
    expect(info.footprint.length).toBeGreaterThan(0);
    const view = decodeDroneView(fixture('drone-view.json'));
    expect(view.tracks[0].confirmed).toBe(true);
    // The drone's own copy of the operator intent, whole: its version, watch areas and high tracks.
    expect(view.intent.version).toBe(view.intent_version);
    expect(view.intent.areas.length).toBeGreaterThan(0);
    expect(view.intent.high.length).toBeGreaterThan(0);
  });

  test('the inputs the web app builds are the ones the engine reads', () => {
    const engine = (fixture('inputs.json') as unknown[]).map((i) => decodeInput(i));
    expect(new Set(engine.map(variantOf))).toEqual(new Set(INPUTS));
    const web: OperatorInput[] = [
      { SetPatrolArea: { center: { e: 5115, n: 5115 }, radius: 4500 } },
      watchAreaInput(
        'Junction west',
        [
          { e: 2400, n: 4400 },
          { e: 2700, n: 4400 },
          { e: 2700, n: 4800 },
        ],
        2,
      ),
      trackPriorityInput({ origin: 12, seq: 3 }, true),
    ];
    expect(JSON.parse(JSON.stringify(web))).toEqual(engine);
  });

  test('a drifted shape fails with the path of the field', () => {
    const info = fixture('drone-info.json') as { record: Record<string, unknown> };
    delete info.record.chosen;
    expect(() => decodeDroneInfo(info)).toThrow('drone.record.chosen should be a finite number, found undefined');
    expect(() => decodeReason({ Promoted: { to: 3 } })).toThrow('reason should be one of None, Started');
  });
});
