import type { PointerKind } from '../tools/tool';
import type { Point } from '../types';

/** Touches this soon after the pencil are the hand that holds it (ms). */
export const PALM = 160;
/** Contacts larger than this are not a fingertip, in CSS pixels. */
export const FAT = 58;
/** Orphaned contacts untouched longer than this are purged automatically (ms). */
export const STALE_CONTACT_MS = 30_000;

export type Role =
  /** Drives the active tool. */
  | 'tool'
  | 'pan'
  /** One of the two fingers of a pinch. */
  | 'pinch'
  /** On something inside an object that deals with it, unless a second finger joins. */
  | 'theirs'
  /** A palm, or a finger that has already done its work. */
  | 'ignored';

export interface Contact {
  id: number;
  kind: PointerKind;
  role: Role;
  start: Point;
  now: Point;
  since: number;
  /** Last timestamp when this contact reported activity. */
  seen: number;
  /** Went further than a tap would. */
  moved: boolean;
  /** What it came down on. */
  target: EventTarget | null;
  /** Ignored palm contact so it never blocks two-finger undo / pinch. */
  palm?: boolean;
}

export interface ContactEventLike {
  pointerId: number;
  target: EventTarget | null;
}

export interface PalmEventLike {
  width: number;
  height: number;
}

export const kindOf = (e: { pointerType: string }): PointerKind =>
  e.pointerType === 'pen' ? 'pen' : e.pointerType === 'touch' ? 'touch' : 'mouse';

export const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function createContact(
  e: ContactEventLike,
  kind: PointerKind,
  role: Role,
  at: Point,
  since: number
): Contact {
  return {
    id: e.pointerId,
    kind,
    role,
    start: at,
    now: at,
    since,
    seen: since,
    moved: false,
    target: e.target
  };
}

export function isPalmContact(
  contacts: ReadonlyMap<number, Contact>,
  e: PalmEventLike,
  now: number,
  pencilSeen: boolean,
  pencilAt: number
): boolean {
  if (!pencilSeen) return false;
  for (const c of contacts.values()) {
    if (c.kind === 'pen') return true;
  }
  return now - pencilAt < PALM || Math.max(e.width, e.height) > FAT;
}

export function liveFingers(contacts: ReadonlyMap<number, Contact>): Contact[] {
  const out: Contact[] = [];
  for (const c of contacts.values()) {
    if (c.kind === 'touch' && !c.palm) out.push(c);
  }
  return out;
}

/**
 * Marks all active touch contacts as palms when a pencil lands.
 * Returns whether a recent non-ignored touch was dropped (so its pan twitch can be undone).
 */
export function dropPalms(
  contacts: Map<number, Contact>,
  now: number,
  cancelTool: () => void
): boolean {
  let recent = false;
  for (const c of contacts.values()) {
    if (c.kind !== 'touch') continue;
    if (now - c.since < PALM && c.role !== 'ignored') recent = true;
    if (c.role === 'tool') cancelTool();
    c.role = 'ignored';
    c.palm = true;
  }
  return recent;
}

/** Drops orphaned contacts whose last event is older than `maxAgeMs`. Returns removed IDs. */
export function purgeStaleContacts(
  contacts: Map<number, Contact>,
  now: number,
  maxAgeMs = STALE_CONTACT_MS
): number[] {
  const removed: number[] = [];
  for (const [id, c] of contacts) {
    if (now - c.seen > maxAgeMs) {
      contacts.delete(id);
      removed.push(id);
    }
  }
  return removed;
}
