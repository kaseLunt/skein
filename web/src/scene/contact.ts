import { CONTACT, CONTACT_CODE, CONTACT_STRIDE } from '../transport/frame';

/*
 * The station's knowledge of each drone the display frame holds: CONTACT, one row per fleet row (M2 §9; departure 5
 * retired). The map, labels, lists and HUD read a drone's state here in Picture and Truth. Under View as the frame holds
 * one heard row for the viewed drone, its own activity (`updateViewFrame`). Custody and holding are not read here: they
 * are the one holder rule's (`holders.ts`), over the frame's links. This module imports nothing from `frameCache.ts`,
 * whose display frame is a `ContactLayer` by its shape.
 */

/** A frame's CONTACT rows and how many it holds: the display frame's (`FrameCache`), or the landed frame's. */
export interface ContactLayer {
  contact: Float32Array;
  contactCount: number;
}

/** Fleet row `i`'s activity code as last heard (`ACTIVITY_CODE`); 0, idle, for a row the frame has no CONTACT for. */
export function rowActivity(c: ContactLayer, i: number): number {
  return i < c.contactCount ? c.contact[i * CONTACT_STRIDE + CONTACT.activity] : 0;
}

/** Whether the station does not hear fleet row `i`'s drone, by its contact rule. */
export function rowSilent(c: ContactLayer, i: number): boolean {
  return i < c.contactCount && c.contact[i * CONTACT_STRIDE + CONTACT.contact] === CONTACT_CODE.silent;
}

/** Fleet row `i`'s display group while silent (its lowest member's id); 0 while heard. */
export function rowGroup(c: ContactLayer, i: number): number {
  return i < c.contactCount ? c.contact[i * CONTACT_STRIDE + CONTACT.group] : 0;
}

/**
 * Drone `id`'s contact in a CONTACT layer (ascending by id): heard, silent, or never heard (no row). It takes an exact-length
 * CONTACT array, the landed frame's rows (`contactCount` rows and no more), and reads every row it holds: it ignores any count,
 * so the display frame's buffer (`MAX_DRONES` rows, those past `contactCount` stale) would answer from stale rows.
 */
export function contactOf(contact: Float32Array, id: number): 'heard' | 'silent' | 'never' {
  for (let o = 0; o + CONTACT_STRIDE <= contact.length; o += CONTACT_STRIDE) {
    if (contact[o + CONTACT.id] !== id) continue;
    return contact[o + CONTACT.contact] === CONTACT_CODE.silent ? 'silent' : 'heard';
  }
  return 'never';
}
