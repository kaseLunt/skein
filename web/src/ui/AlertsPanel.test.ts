import { expect, test } from 'vitest';
import type { AlertEntry, AlertView } from './alerts';
import { attentionKeys, attentionNote } from './AlertsPanel';

/** An entry as `alertsAt` gives it, holding and unacknowledged unless told otherwise. */
function entry(over: Partial<AlertEntry> & Pick<AlertEntry, 'key' | 'level' | 'name' | 'message'>): AlertEntry {
  const annunciated = over.annunciated ?? 1461;
  return { ackKey: `${over.key}@${annunciated}`, annunciated, cause: 'custody', onset: 1461, go: null, state: 'active', at: null, count: 1, counted: over.level !== 'info', lost: null, ...over };
}

const view = (active: AlertEntry[]): AlertView => ({ active, earlier: [], worst: null, count: active.filter((e) => e.counted).length });

test("a new Attention entry is said politely, by its name and its message, once; an Alert's, an Info's and an acknowledged one's are not (Task 7 review m-9)", () => {
  const t006 = entry({ key: 'custody:6:1361', level: 'attention', name: 'T006', message: 'unheld for 0:10' });
  const loss = entry({ key: 'lost:1:1250', level: 'alert', cause: 'lost', name: 'T001', message: 'lost: no measurement for 30 s' });
  const run = entry({ key: 'complete:0:6000', level: 'info', cause: 'complete', name: 'Run', message: 'the run is complete' });
  const quiet = entry({ key: 'stale:2:4404', level: 'attention', cause: 'stale', name: 'T002', message: 'not measured for 0:12', state: 'acknowledged', counted: false });
  const now = view([t006, loss, run, quiet]);
  // What the bell counts at Attention, by annunciation: the acknowledged entry is not among them, nor the loss or the run.
  expect([...attentionKeys(now)]).toEqual(['custody:6:1361@1461']);
  expect(attentionNote(now, new Set())).toBe('Needs attention: T006, unheld for 0:10');
  expect(attentionNote(now, attentionKeys(now))).toBeNull();
  // A loss alone is no Attention entry: its own announcement is the red toast's (Task 8).
  expect(attentionNote(view([loss, run, quiet]), new Set())).toBeNull();
  // Reopened, the same entry is annunciated anew (ISA-18.2: unacknowledged again): said again.
  const reopened = view([{ ...t006, ackKey: 'custody:6:1361@1700', annunciated: 1700, count: 2 }]);
  expect(attentionNote(reopened, attentionKeys(now))).toBe('Needs attention: T006, unheld for 0:10');
  // Two at once, in the queue's order, in one note.
  const t007 = entry({ key: 'custody:7:1450', level: 'attention', name: 'T007', message: 'unheld for 0:10', annunciated: 1550 });
  expect(attentionNote(view([t007, t006]), new Set())).toBe('Needs attention: T007, unheld for 0:10; T006, unheld for 0:10');
});
