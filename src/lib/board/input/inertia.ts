import { clamp } from '../geometry';
import type { Point } from '../types';

export type Raf = (cb: FrameRequestCallback) => number;

export interface WheelGlideOptions {
  apply(dx: number, dy: number, dzoom: number, at: Point): void;
  flights(): number;
  raf?: Raf;
}

/** Pays out coarse wheel deltas smoothly across animation frames. */
export class WheelGlide {
  #owed = { x: 0, y: 0, zoom: 0, at: { x: 0, y: 0 } };
  #gliding = false;
  readonly #apply: WheelGlideOptions['apply'];
  readonly #flights: WheelGlideOptions['flights'];
  readonly #raf: Raf;

  constructor(options: WheelGlideOptions) {
    this.#apply = options.apply;
    this.#flights = options.flights;
    this.#raf = options.raf ?? ((cb) => requestAnimationFrame(cb));
  }

  get active(): boolean {
    return this.#gliding;
  }

  addPan(dx: number, dy: number): void {
    this.#owed.x += dx;
    this.#owed.y += dy;
    this.#start();
  }

  addZoom(dzoom: number, at: Point): void {
    this.#owed.zoom += dzoom;
    this.#owed.at = at;
    this.#start();
  }

  reset(): void {
    this.#gliding = false;
    this.#owed = { x: 0, y: 0, zoom: 0, at: this.#owed.at };
  }

  #start(): void {
    if (this.#gliding) return;
    this.#gliding = true;
    const flights = this.#flights();
    const step = () => {
      if (this.#flights() !== flights || !this.#gliding) {
        this.reset();
        return;
      }
      const part = 0.32;
      const dx = this.#owed.x * part;
      const dy = this.#owed.y * part;
      const dzoom = this.#owed.zoom * part;
      this.#owed.x -= dx;
      this.#owed.y -= dy;
      this.#owed.zoom -= dzoom;
      this.#apply(dx, dy, dzoom, this.#owed.at);
      if (Math.abs(this.#owed.x) + Math.abs(this.#owed.y) < 0.5 && Math.abs(this.#owed.zoom) < 0.002) {
        this.reset();
      } else {
        this.#raf(step);
      }
    };
    this.#raf(step);
  }
}

export interface FlickSwingOptions {
  panBy(dx: number, dy: number): void;
  raf?: Raf;
}

/** Tracks recent pan positions and glides briefly after a quick flick. */
export class FlickSwing {
  #trail: { at: Point; time: number }[] = [];
  #swing = 0;
  readonly #panBy: FlickSwingOptions['panBy'];
  readonly #raf: Raf;

  constructor(options: FlickSwingOptions) {
    this.#panBy = options.panBy;
    this.#raf = options.raf ?? ((cb) => requestAnimationFrame(cb));
  }

  reset(at?: Point, time?: number): void {
    this.#trail = at !== undefined && time !== undefined ? [{ at, time }] : [];
  }

  push(at: Point, time: number): void {
    this.#trail.push({ at, time });
    if (this.#trail.length > 8) this.#trail.shift();
  }

  /** Reverts any pan caused by a resting palm right before the pencil landed. */
  undoTrail(): void {
    if (this.#trail.length > 0) {
      const from = this.#trail[0].at;
      const to = this.#trail[this.#trail.length - 1].at;
      this.#panBy(from.x - to.x, from.y - to.y);
    }
    this.#trail = [];
  }

  cancel(): void {
    this.#swing++;
  }

  release(now: number): void {
    const trail = this.#trail.filter((t) => now - t.time < 90);
    this.#trail = [];
    if (trail.length < 2) return;
    const a = trail[0];
    const b = trail[trail.length - 1];
    const elapsed = Math.max(b.time - a.time, 8);
    let vx = (b.at.x - a.at.x) / elapsed;
    let vy = (b.at.y - a.at.y) / elapsed;
    if (Math.hypot(vx, vy) < 0.25) return;
    const swing = ++this.#swing;
    let last = now;
    const step = (time: number) => {
      if (swing !== this.#swing) return;
      const dt = clamp(time - last, 1, 40);
      last = time;
      this.#panBy(vx * dt, vy * dt);
      const slower = Math.exp(-dt / 260);
      vx *= slower;
      vy *= slower;
      if (Math.hypot(vx, vy) > 0.02) this.#raf(step);
    };
    this.#raf(step);
  }
}
