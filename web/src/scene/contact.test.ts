import { describe, expect, test } from 'vitest';
import { CONTACT_CODE, HELD_KIND } from '../transport/frame';
import { contactOf } from './contact';

describe("a drone's contact in a CONTACT layer (contactOf)", () => {
  test('a row heard is heard, a row silent is silent, and a drone with no row was never heard', () => {
    // A landed frame's rows, ascending by id: D1 heard, D3 silent in the group it labels; D2 never heard, so no row.
    const contact = new Float32Array([1, CONTACT_CODE.heard, 3, 7, 1, HELD_KIND.custody, 0, 0, 3, CONTACT_CODE.silent, 2, -1, -1, HELD_KIND.none, 3, 0]);
    expect([1, 2, 3].map((id) => contactOf(contact, id))).toEqual(['heard', 'never', 'silent']);
    // No rows at all: never heard.
    expect(contactOf(new Float32Array(0), 1)).toBe('never');
  });
});
