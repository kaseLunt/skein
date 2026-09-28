import { describe, expect, test } from 'vitest';
import { panelCaption } from './Panel';

describe("the panel's caption", () => {
  test('outside the operator picture, says whose knowledge the panel shows (M6)', () => {
    // The track panel is station knowledge; the drone panel is the drone's own decision record.
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'truth')).toBe('Operator picture');
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'view')).toBe('Operator picture');
    expect(panelCaption({ kind: 'drone', id: 12 }, 'truth')).toBe("D12's own record");
    expect(panelCaption({ kind: 'drone', id: 12 }, 'view')).toBe("D12's own record");
    // In the operator picture, and with nothing selected, no caption.
    expect(panelCaption({ kind: 'drone', id: 12 }, 'picture')).toBeNull();
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'picture')).toBeNull();
    expect(panelCaption(null, 'truth')).toBeNull();
  });
});
