import { board } from '../../board/current.svelte';
import type { Gesture } from '../../board/store.svelte';
import type { MapsObject, Point } from '../../board/types';
import { isUsable, kept, scaled, shifted, type Range } from './ranges';
import type { Scene } from './scene.svelte';

/** The wheel has come to rest when nothing was heard of it for this long (ms). */
const REST = 260;
/** Of the zoom that is still owed, how much is paid out in one frame. */
const SHARE = 0.32;

/** What the numbers of one line, or of all of them, become when they are looked at differently. */
export function lookAt(object: MapsObject, line: string, range: Range): Partial<MapsObject> {
  if (!isUsable(range)) return {};
  const fresh = kept(range);
  if (object.same) return { same: fresh };
  if (line === object.id) return { range: fresh };
  return { ranges: { ...object.ranges, [line]: fresh } };
}

/** Moves the numbers of a line along it: with a pointer, two fingers, or the wheel. */
export class Explorer {
  readonly #object: () => MapsObject;
  readonly #scene: Scene;
  readonly #pointers = new Map<number, number>();
  /** The line that is moved, where it was, and what the pointers were on. */
  #doing: { line: number; id: string; from: Range; on: readonly number[] } | null = null;
  #gesture: Gesture | null = null;
  #rest: ReturnType<typeof setTimeout> | undefined;
  #owed = { zoom: 0, at: { x: 0, y: 0 } };
  #frame = 0;

  constructor(object: () => MapsObject, scene: Scene) {
    this.#object = object;
    this.#scene = scene;
  }

  get busy(): boolean {
    return this.#doing !== null;
  }

  /** The line closest to a height. */
  lineAt(y: number): number {
    const { ys } = this.#scene.layout;
    return ys.reduce((best, at, i) => (Math.abs(at - y) < Math.abs(ys[best] - y) ? i : best), 0);
  }

  /** Places are in board units from the corner of the object, here and below. */
  press(id: number, at: Point): void {
    this.#stopWheel();
    this.#pointers.set(id, at.x);
    this.#take(this.#doing?.line ?? this.lineAt(at.y));
  }

  #take(line: number): void {
    const axis = this.#scene.axes[line];
    if (!axis) return;
    const on = [...this.#pointers.values()].slice(0, 2).map((x) => axis.u(x));
    this.#doing = { line, id: this.#scene.lines[line].id, from: axis.range, on };
  }

  move(id: number, at: Point): void {
    if (!this.#pointers.has(id)) return;
    this.#pointers.set(id, at.x);
    const doing = this.#doing;
    if (!doing) return;
    const { left, right } = this.#scene.layout.main;
    const { from, on, line } = doing;
    const parts = [...this.#pointers.values()].slice(0, 2).map((x) => (x - left) / (right - left));
    // what was under a finger stays under it
    const [size, first] = [from[1] - from[0], on[0] - from[0]];
    if (on.length < 2 || parts.length < 2) {
      this.#show(line, shifted(from, first / size - parts[0]));
      return;
    }
    const apart = parts[1] - parts[0];
    const wide = (on[1] - on[0]) / apart;
    // two fingers over each other say nothing about how large something should be
    if (Math.abs(apart) < 0.04 || !(wide > size / 60 && wide < size * 60)) return;
    const start = on[0] - parts[0] * wide;
    this.#show(line, [start, start + wide]);
  }

  lift(id: number): void {
    if (!this.#pointers.delete(id)) return;
    if (this.#pointers.size && this.#doing) {
      this.#take(this.#doing.line);
      return;
    }
    this.#doing = null;
    this.#settle();
  }

  wheel(e: WheelEvent, at: Point): void {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
    // a mouse wheel turns in steps and zooms; two fingers on a trackpad move the numbers
    const isCoarse = e.deltaMode !== 0 || (Math.abs(dy) >= 60 && dx === 0);
    if (isCoarse) {
      this.#owed.zoom += Math.min(Math.max(dy, -140), 140) * 0.0021;
      this.#owed.at = at;
      if (!this.#frame) this.#frame = requestAnimationFrame(this.#glide);
    } else if (e.ctrlKey || e.metaKey) this.#zoom(dy * 0.01, at);
    else {
      const line = this.lineAt(at.y);
      const { left, right, range } = this.#scene.axes[line];
      this.#show(line, shifted(range, dx / board.camera.z / this.#scene.scale / (right - left)));
    }
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => this.#settle(), REST);
  }

  /** The object is going away, or nobody is inside any more. */
  stop(): void {
    this.#stopWheel();
    clearTimeout(this.#rest);
    this.#pointers.clear();
    this.#doing = null;
    this.#settle();
  }

  readonly #glide = (): void => {
    const part = this.#owed.zoom * SHARE;
    this.#owed.zoom -= part;
    this.#zoom(part, this.#owed.at);
    const isDone = Math.abs(this.#owed.zoom) < 0.002;
    if (isDone) this.#owed.zoom = 0;
    this.#frame = isDone ? 0 : requestAnimationFrame(this.#glide);
  };

  #stopWheel(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#owed.zoom = 0;
  }

  /** `by` is a logarithm: positive shows more of the line. */
  #zoom(by: number, { x, y }: Point): void {
    const line = this.lineAt(y);
    const axis = this.#scene.axes[line];
    const at = Math.min(Math.max(x, axis.left), axis.right);
    this.#show(line, scaled(axis.range, axis.u(at), Math.exp(by)));
  }

  #show(line: number, range: Range): void {
    const object = this.#object();
    if (!this.#gesture?.open) {
      this.#gesture = board.gesture('Move the numbers', { joins: `numbers ${object.id}` });
    }
    this.#gesture.update(object.id, lookAt(object, this.#scene.lines[line].id, range));
  }

  #settle(): void {
    this.#gesture?.commit();
    this.#gesture = null;
  }
}
