import type { Lens } from '../state/store';
import { CLIMB_CODE, CONTACT, CONTACT_CODE, CONTACT_STRIDE, FLEET, FLEET_STRIDE } from '../transport/frame';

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

/**
 * Fleet row `i`'s climb (`CLIMB_CODE`): none, climbed, or the relay. In Picture and Truth the station's reading: what the
 * drone's last heartbeat reported, and for the relay that the station also hears it and its own radio lists it. Under View
 * as, the viewed drone's own (`updateViewFrame`). None for a row the frame has no CONTACT for.
 */
export function rowClimb(c: ContactLayer, i: number): number {
  return i < c.contactCount ? c.contact[i * CONTACT_STRIDE + CONTACT.climb] : CLIMB_CODE.none;
}

/** Fleet row `i`'s display group while silent (its lowest member's id); 0 while heard. */
export function rowGroup(c: ContactLayer, i: number): number {
  return i < c.contactCount ? c.contact[i * CONTACT_STRIDE + CONTACT.group] : 0;
}

/** The rows a gather of silent groups reads: CONTACT and FLEET, one row each per drone, in the same order. */
export interface ContactRows extends ContactLayer {
  fleet: Float32Array;
  fleetCount: number;
}

/** Most out-of-contact groups gathered: a group is at least one silent drone. A further group is neither outlined nor alerted. */
export const MAX_GROUPS = 128;

/**
 * The display groups of silent drones (`collectGroups`): how many, each one's label, size and newest heartbeat age, s,
 * where its label anchors (the northmost member, e, n, u), and each fleet row's group index (−1 heard).
 */
export interface SilentGroups {
  groups: number;
  groupLabel: Int32Array;
  groupSize: Uint16Array;
  groupAge: Float32Array;
  groupTop: Float32Array;
  rowGroupIndex: Int16Array;
}

/** Buffers for `MAX_GROUPS` groups over `rows` fleet rows. */
export function newSilentGroups(rows: number): SilentGroups {
  return {
    groups: 0,
    groupLabel: new Int32Array(MAX_GROUPS),
    groupSize: new Uint16Array(MAX_GROUPS),
    groupAge: new Float32Array(MAX_GROUPS),
    groupTop: new Float32Array(MAX_GROUPS * 3),
    rowGroupIndex: new Int16Array(rows),
  };
}

/** Gather `c`'s display groups of silent drones (CONTACT's group column), in order of first row. Allocates nothing. */
export function collectGroups(c: ContactRows & SilentGroups): void {
  c.groups = 0;
  for (let i = 0; i < c.fleetCount; i++) {
    c.rowGroupIndex[i] = -1;
    if (!rowSilent(c, i)) continue;
    const label = rowGroup(c, i);
    let g = 0;
    while (g < c.groups && c.groupLabel[g] !== label) g++;
    if (g === c.groups) {
      if (g >= MAX_GROUPS) continue;
      c.groups++;
      c.groupLabel[g] = label;
      c.groupSize[g] = 0;
      c.groupAge[g] = Infinity;
      c.groupTop[g * 3 + 1] = -Infinity;
    }
    const o = i * FLEET_STRIDE;
    c.rowGroupIndex[i] = g;
    c.groupSize[g]++;
    c.groupAge[g] = Math.min(c.groupAge[g], c.fleet[o + FLEET.age]);
    if (c.fleet[o + FLEET.n] > c.groupTop[g * 3 + 1]) {
      c.groupTop[g * 3] = c.fleet[o + FLEET.e];
      c.groupTop[g * 3 + 1] = c.fleet[o + FLEET.n];
      c.groupTop[g * 3 + 2] = c.fleet[o + FLEET.u];
    }
  }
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

/**
 * Drone `id`'s contact as the lens shows it (D12, OD28): the station's (`contactOf`) in Picture and Truth; under View as
 * the viewed drone knows itself, so `heard`. Pure. The one rule the Drones list's `noPosition`, the live query
 * (`selectedDrone`), the drone panel's choice of card and the footprint (`footprintAnswer`) read; `contact` is the landed
 * engine frame's (`curr.contact`), exactly its rows.
 */
export function lensContact(lens: Lens, contact: Float32Array, id: number): 'heard' | 'silent' | 'never' {
  return lens === 'view' ? 'heard' : contactOf(contact, id);
}
