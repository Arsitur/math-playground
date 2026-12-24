import { Cell } from './cell';
import { clamp } from './geometry';
import type { Box, Camera, Point } from './types';

export const ZOOM_MIN = 0.05;
export const ZOOM_MAX = 16;

/** How long the camera has to stand still before anything is redrawn sharply. */
const REST = 140;

export interface Size {
  w: number;
  h: number;
}

/** Room to leave free at the edges of the screen, in screen pixels. */
export interface Room {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Leaves the chrome uncovered when something is brought into view. */
const ROOM: Room = { top: 72, right: 48, bottom: 96, left: 48 };
/** Up to this width of the screen, there is none to spare at the sides. */
const NARROW = 720;
const SIDES = { right: 12, left: 12 };

/**
 * Where the person is looking. `x`, `y` are the board coordinates of the top-left corner of the
 * screen and `z` is the zoom. "Screen" coordinates are CSS pixels from that same corner.
 */
export class CameraState implements Camera {
  readonly #at = new Cell<Readonly<Camera>>({ x: 0, y: 0, z: 1 });
  readonly #screen = new Cell<Readonly<Size>>({ w: 1, h: 1 });
  readonly #rest = new Cell(1);
  readonly #moving = new Cell(false);
  #timer: ReturnType<typeof setTimeout> | undefined;
  #flight = 0;
  #flights = 0;
  readonly #onRest = new Set<() => void>();

  get x(): number {
    return this.#at.get().x;
  }
  get y(): number {
    return this.#at.get().y;
  }
  get z(): number {
    return this.#at.get().z;
  }
  /** All three at once. A new object whenever it moves. */
  get now(): Readonly<Camera> {
    return this.#at.get();
  }

  /** Size of the board on screen. Set by `Board.svelte`. */
  get screen(): Readonly<Size> {
    return this.#screen.get();
  }
  set screen(size: Size) {
    const now = this.#screen.get();
    if (size.w !== now.w || size.h !== now.h) this.#screen.set({ w: size.w, h: size.h });
  }

  /** The part of the board that is on screen. */
  get view(): Box {
    const { x, y, z } = this.#at.get();
    const { w, h } = this.#screen.get();
    return { x, y, w: w / z, h: h / z };
  }

  /** True while it pans, zooms or flies, and for a moment after. */
  get moving(): boolean {
    return this.#moving.get();
  }

  /**
   * The zoom when it last stood still. Canvases take their resolution from this (times
   * `devicePixelRatio`), so they are not redrawn on every frame of a pinch.
   */
  get rest(): number {
    return this.#rest.get();
  }

  /** Goes up with every flight, so that leftover movement of a wheel can give way to it. */
  get flights(): number {
    return this.#flights;
  }

  /** Runs `then` every time the camera comes to a stop. Returns how to stop listening. */
  onRest(then: () => void): () => void {
    this.#onRest.add(then);
    return () => this.#onRest.delete(then);
  }

  toBoard(p: Point): Point {
    const { x, y, z } = this.#at.get();
    return { x: x + p.x / z, y: y + p.y / z };
  }

  toScreen(p: Point): Point {
    const { x, y, z } = this.#at.get();
    return { x: (p.x - x) * z, y: (p.y - y) * z };
  }

  boxToScreen(b: Box): Box {
    const { z } = this.#at.get();
    return { ...this.toScreen(b), w: b.w * z, h: b.h * z };
  }

  /** Jumps there. Ends a flight. */
  set(to: Partial<Camera>): void {
    this.#flight++;
    this.#move({ ...this.#at.get(), ...to });
  }

  /** Moves the paper by this many screen pixels. */
  panBy(dx: number, dy: number): void {
    const { x, y, z } = this.#at.get();
    this.set({ x: x - dx / z, y: y - dy / z });
  }

  /** Zooms so that the board point under `at` (screen) stays where it is. */
  zoomTo(z: number, at: Point = this.#middle()): void {
    this.set(this.#zoomed(z, at));
  }

  /** The same, moving there smoothly. */
  flyZoom(z: number, at: Point = this.#middle()): void {
    this.fly(this.#zoomed(z, at), 180);
  }

  /** What stays free at the edges when something is brought into view. */
  get room(): Room {
    return this.#screen.get().w > NARROW ? ROOM : { ...ROOM, ...SIDES };
  }

  /** The part of the board that can be seen at once, without what lies under the chrome. */
  get span(): Size {
    const { w, h } = this.#screen.get();
    const { top, right, bottom, left } = this.room;
    const { z } = this.#at.get();
    return { w: Math.max(1, w - left - right) / z, h: Math.max(1, h - top - bottom) / z };
  }

  /** The camera that shows all of `box`, centred, not closer than `closest`. */
  framing(box: Box, closest = 1, room: Room = this.room): Camera {
    const { w, h } = this.#screen.get();
    const free = {
      w: Math.max(w - room.left - room.right, w / 3),
      h: Math.max(h - room.top - room.bottom, h / 3)
    };
    const z = clamp(
      Math.min(free.w / Math.max(box.w, 1), free.h / Math.max(box.h, 1), closest),
      ZOOM_MIN,
      ZOOM_MAX
    );
    const left = w - room.left - room.right > w / 3 ? room.left : (w - free.w) / 2;
    const top = h - room.top - room.bottom > h / 3 ? room.top : (h - free.h) / 2;
    return {
      x: box.x + box.w / 2 - (left + free.w / 2) / z,
      y: box.y + box.h / 2 - (top + free.h / 2) / z,
      z
    };
  }

  /** Brings `box` into view. */
  show(box: Box, closest = 1, room: Room = this.room): void {
    this.fly(this.framing(box, closest, room));
  }

  /** Moves only as much as needed to have `box` on screen, without changing the zoom. */
  reveal(box: Box, room: Room = this.room): void {
    const { x, y, z } = this.#at.get();
    const { w, h } = this.#screen.get();
    const s = this.boxToScreen(box);
    const nudge = (from: number, size: number, low: number, high: number) => {
      if (size > high - low || from < low) return from - low;
      return from + size > high ? from + size - high : 0;
    };
    const dx = nudge(s.x, s.w, room.left, w - room.right);
    const dy = nudge(s.y, s.h, room.top, h - room.bottom);
    if (dx || dy) this.fly({ x: x + dx / z, y: y + dy / z, z }, 220);
  }

  /** Flies there in one smooth movement. */
  fly(to: Camera, ms = 450): void {
    const from = this.#at.get();
    const flight = ++this.#flight;
    this.#flights++;
    const still =
      Math.abs(from.x - to.x) * to.z < 0.5 &&
      Math.abs(from.y - to.y) * to.z < 0.5 &&
      Math.abs(from.z / to.z - 1) < 1e-4;
    if (still || typeof requestAnimationFrame === 'undefined' || calm()) {
      this.#move(to);
      return;
    }
    let start = 0;
    const zoom = Math.log(to.z / from.z);
    const frame = (time: number) => {
      if (flight !== this.#flight) return;
      start ||= time;
      const t = Math.min((time - start) / ms, 1);
      const s = t * t * t * (t * (t * 6 - 15) + 10);
      const z = from.z * Math.exp(zoom * s);
      // with the zoom changing, the straight way on screen is not the straight way on the board
      const part =
        Math.abs(zoom) < 1e-3 ? s : (1 / from.z - 1 / z) / (1 / from.z - 1 / to.z);
      this.#move(
        t === 1
          ? to
          : { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, z }
      );
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  #middle(): Point {
    const { w, h } = this.#screen.get();
    return { x: w / 2, y: h / 2 };
  }

  #zoomed(z: number, at: Point): Camera {
    const next = clamp(z, ZOOM_MIN, ZOOM_MAX);
    const fixed = this.toBoard(at);
    return { x: fixed.x - at.x / next, y: fixed.y - at.y / next, z: next };
  }

  #move(to: Camera): void {
    if (!Number.isFinite(to.x) || !Number.isFinite(to.y) || !Number.isFinite(to.z)) return;
    const z = clamp(to.z, ZOOM_MIN, ZOOM_MAX);
    const now = this.#at.get();
    if (now.x === to.x && now.y === to.y && now.z === z) return;
    this.#at.set({ x: to.x, y: to.y, z });
    if (!this.#moving.get()) this.#moving.set(true);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#rest.set(this.#at.get().z);
      this.#moving.set(false);
      for (const then of this.#onRest) then();
    }, REST);
  }

  /** Puts it somewhere without it counting as movement: a board that was just opened. */
  place(at: Camera): void {
    this.#flight++;
    this.#flights++;
    clearTimeout(this.#timer);
    const z = clamp(at.z, ZOOM_MIN, ZOOM_MAX);
    this.#at.set({ x: at.x, y: at.y, z });
    this.#rest.set(z);
    this.#moving.set(false);
  }
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
