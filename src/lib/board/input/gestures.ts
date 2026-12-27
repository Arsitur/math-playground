import { ZOOM_MAX, ZOOM_MIN } from '../camera.svelte';
import { clamp, distance } from '../geometry';
import type { PointerKind } from '../tools/tool';
import type { Point } from '../types';
import { between, type Contact } from './contacts';

/** Two clicks this close in time are a double click (ms). */
export const DOUBLE = 380;
/** A finger held still this long opens the menu (ms). */
export const LONG = 500;
/** Fingers that come and go within this time are a tap (ms). */
export const TAP = 280;
/** Cooldown after a palm touch before a new two-finger pinch may begin (ms). */
export const PALM_PINCH_COOLDOWN = 220;

export interface PinchCamera {
  readonly z: number;
  toBoard(screen: Point): Point;
  set(next: { x: number; y: number; z: number }): void;
}

export class ClickTracker {
  #last: { at: Point; time: number; clicks: number; kind: PointerKind } = {
    at: { x: 0, y: 0 },
    time: -Infinity,
    clicks: 0,
    kind: 'mouse'
  };

  count(at: Point, kind: PointerKind, now: number): number {
    const last = this.#last;
    const near = distance(at, last.at) < (kind === 'mouse' ? 6 : 26);
    const again = now - last.time < DOUBLE && near && kind === last.kind;
    return again ? last.clicks + 1 : 1;
  }

  record(at: Point, kind: PointerKind, clicks: number, time: number, clicked: boolean): void {
    this.#last = { at, time: clicked ? time : -Infinity, clicks, kind };
  }

  reset(): void {
    this.#last.time = -Infinity;
  }
}

interface ActivePinch {
  ids: [number, number];
  apart: number;
  under: Point;
  z: number;
  far: boolean;
}

export class PinchState {
  #pinch: ActivePinch | null = null;
  #dirty = false;
  #lastPalmAt = -Infinity;

  get active(): boolean {
    return this.#pinch !== null;
  }

  notePalm(now: number): void {
    this.#lastPalmAt = Math.max(this.#lastPalmAt, now);
  }

  inCooldown(now: number, cooldownMs = PALM_PINCH_COOLDOWN): boolean {
    return now - this.#lastPalmAt < cooldownMs;
  }

  start(a: Contact, b: Contact, camera: PinchCamera): void {
    a.role = 'pinch';
    b.role = 'pinch';
    this.#dirty = false;
    const middle = between(a.now, b.now);
    this.#pinch = {
      ids: [a.id, b.id],
      apart: Math.max(distance(a.now, b.now), 1),
      under: camera.toBoard(middle),
      z: camera.z,
      far: false
    };
  }

  moved(contacts: ReadonlyMap<number, Contact>): boolean {
    const pinch = this.#pinch;
    if (!pinch || pinch.far) return false;
    const a = contacts.get(pinch.ids[0]);
    const b = contacts.get(pinch.ids[1]);
    if (!a || !b) return false;
    return (
      Math.abs(distance(a.now, b.now) - pinch.apart) > 4 ||
      distance(a.now, a.start) > 4 ||
      distance(b.now, b.start) > 4
    );
  }

  markDirty(): void {
    this.#dirty = true;
  }

  begin(contacts: ReadonlyMap<number, Contact>, camera: PinchCamera): void {
    const pinch = this.#pinch;
    if (!pinch || pinch.far) return;
    const a = contacts.get(pinch.ids[0]);
    const b = contacts.get(pinch.ids[1]);
    if (!a || !b) return;
    pinch.far = true;
    pinch.apart = Math.max(distance(a.now, b.now), 1);
    pinch.under = camera.toBoard(between(a.now, b.now));
  }

  apply(contacts: ReadonlyMap<number, Contact>, camera: PinchCamera): boolean {
    const pinch = this.#pinch;
    if (!pinch?.far || !this.#dirty) return false;
    this.#dirty = false;
    const a = contacts.get(pinch.ids[0]);
    const b = contacts.get(pinch.ids[1]);
    if (!a || !b) return false;
    const middle = between(a.now, b.now);
    const z = clamp((pinch.z * distance(a.now, b.now)) / pinch.apart, ZOOM_MIN, ZOOM_MAX);
    camera.set({ x: pinch.under.x - middle.x / z, y: pinch.under.y - middle.y / z, z });
    return true;
  }

  clear(): void {
    this.#pinch = null;
    this.#dirty = false;
  }
}
