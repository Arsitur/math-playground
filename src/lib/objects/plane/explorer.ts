import { board } from '../../board/current.svelte';
import type { Gesture } from '../../board/store.svelte';
import type { PlaneObject, Point } from '../../board/types';
import type { Window } from '../../draw/frame';
import type { Scene } from './scene.svelte';
import { isUsable, scaled, shifted, together, type Seen } from './window';

type Doing =
  | { k: 'pan'; from: Window; at: Point }
  /** One axis is pulled longer or shorter. `fixed` stays where it is, in board units. */
  | { k: 'scale'; axis: 'x' | 'y'; from: Window; at: number; fixed: number }
  | { k: 'pinch'; from: Window; ids: readonly [number, number]; a: Point; b: Point };

/** Places next to an axis where it can be taken hold of, in board units. */
const GRIP = { near: 7, numbers: 26, left: 36 };
/** Closer than this to the place that stays, pulling would tear the axis apart. */
const LEAST = 14;
/** The wheel has come to rest when nothing was heard of it for this long (ms). */
const REST = 260;
/** Of the zoom that is still owed, how much is paid out in one frame. */
const SHARE = 0.32;

/** Every plane on the board, for the ties between them. */
export function* allPlanes(): Generator<PlaneObject> {
  for (const object of board.objects.values()) if (object.type === 'plane') yield object;
}

/** Shows another part of a plane, and of those that are tied to it. */
export function lookAt(plane: Seen, window: Window, gesture: Gesture, even = plane.even): void {
  if (!isUsable(window)) return;
  for (const [id, view] of together(allPlanes(), { ...plane, even }, window)) {
    gesture.update(id, id === plane.id && even !== plane.even ? { view, even } : { view });
  }
}

/** Moves around in a plane: with one pointer, two fingers, the wheel, or by one of its axes. */
export class Explorer {
  readonly #plane: () => PlaneObject;
  readonly #scene: Scene;
  readonly #pointers = new Map<number, Point>();
  #doing: Doing | null = null;
  #gesture: Gesture | null = null;
  #rest: ReturnType<typeof setTimeout> | undefined;
  /** What the wheel still has to zoom, as a logarithm, and around which place. */
  #owed = { zoom: 0, at: { x: 0, y: 0 } };
  #frame = 0;

  constructor(plane: () => PlaneObject, scene: Scene) {
    this.#plane = plane;
    this.#scene = scene;
  }

  get busy(): boolean {
    return this.#doing !== null;
  }

  /** What a pointer would take hold of here: an axis, or the paper. */
  gripAt({ x, y }: Point): 'x' | 'y' | null {
    const { axes, ticks } = this.#plane();
    if (!axes) return null;
    const { frame } = this.#scene;
    const { w, h } = frame;
    const [ox, oy] = [frame.x(0), frame.y(0)];
    const isBelow = oy <= h - 22;
    const low = Math.min(Math.max(oy, 0), h);
    const onX = isBelow
      ? y > low - GRIP.near && y < low + GRIP.numbers
      : y > low - GRIP.numbers && y < low + GRIP.near;
    if (onX && ticks[0] !== 'none' && Math.abs(x - ox) > LEAST) return 'x';
    const side = Math.min(Math.max(ox, 0), w);
    const onY =
      side < GRIP.left
        ? x > side - GRIP.near && x < side + GRIP.left
        : x > side - GRIP.left && x < side + GRIP.near;
    return onY && ticks[1] !== 'none' && Math.abs(y - oy) > LEAST ? 'y' : null;
  }

  /** `at` is in board units from the corner of the plane, here and below. */
  press(id: number, at: Point): void {
    this.#stopWheel();
    this.#pointers.set(id, at);
    const from = this.#scene.frame.window;
    const [first, second] = this.#pointers.keys();
    if (second !== undefined) {
      const [a, b] = [this.#pointers.get(first)!, this.#pointers.get(second)!];
      this.#doing = { k: 'pinch', from, ids: [first, second], a, b };
      return;
    }
    const axis = this.gripAt(at);
    if (!axis) {
      this.#doing = { k: 'pan', from, at };
      return;
    }
    const { frame } = this.#scene;
    const { w, h } = frame;
    // around 0 when it can be seen, or else around the middle
    const zero = axis === 'x' ? frame.x(0) : frame.y(0);
    const size = axis === 'x' ? w : h;
    const fixed = zero >= 0 && zero <= size ? zero : size / 2;
    this.#doing = { k: 'scale', axis, from, at: at[axis], fixed };
  }

  move(id: number, at: Point): void {
    if (!this.#pointers.has(id)) return;
    this.#pointers.set(id, at);
    const doing = this.#doing;
    if (!doing) return;
    const { w, h, even } = this.#plane();
    const { from } = doing;
    const place = (p: Point) => ({
      u: from.x0 + (p.x / w) * (from.x1 - from.x0),
      v: from.y1 - (p.y / h) * (from.y1 - from.y0)
    });

    if (doing.k === 'pan') {
      this.#show(shifted(from, (at.x - doing.at.x) / w, (at.y - doing.at.y) / h));
      return;
    }
    if (doing.k === 'scale') {
      const { axis, fixed } = doing;
      const [was, is] = [doing.at - fixed, at[axis] - fixed];
      // never through the place that stays: the axis would turn around
      if (Math.abs(was) < LEAST || is * was <= 0 || Math.abs(is) < 4) return;
      const k = was / is;
      const middle = place(axis === 'x' ? { x: fixed, y: h / 2 } : { x: w / 2, y: fixed });
      this.#show(scaled(from, middle, even ? [k, k] : axis === 'x' ? [k, 1] : [1, k]));
      return;
    }
    const [a, b] = doing.ids.map((id) => this.#pointers.get(id)!);
    const apart = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
    const k = Math.max(apart(doing.a, doing.b), 12) / Math.max(apart(a, b), 12);
    const middle = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    const [was, is] = [middle(doing.a, doing.b), middle(a, b)];
    const zoomed = scaled(from, place(was), [k, k]);
    this.#show(shifted(zoomed, (is.x - was.x) / w, (is.y - was.y) / h));
  }

  lift(id: number): void {
    if (!this.#pointers.delete(id)) return;
    const [left] = this.#pointers;
    // one finger of a pinch is still there: it goes on by moving the paper
    if (left) {
      this.#doing = { k: 'pan', from: this.#scene.frame.window, at: left[1] };
      return;
    }
    this.#doing = null;
    this.#settle();
  }

  /** Returns whether it was meant for the plane. */
  wheel(e: WheelEvent, at: Point): void {
    const { w, h } = this.#plane();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
    // a mouse wheel turns in steps and zooms; two fingers on a trackpad move the paper
    const isCoarse = e.deltaMode !== 0 || (Math.abs(dy) >= 60 && dx === 0);
    const { z } = board.camera;
    if (isCoarse) {
      this.#owed.zoom += Math.min(Math.max(dy, -140), 140) * 0.0021;
      this.#owed.at = at;
      if (!this.#frame) this.#frame = requestAnimationFrame(this.#glide);
    } else if (e.ctrlKey || e.metaKey) this.#zoom(dy * 0.01, at);
    else this.#show(shifted(this.#scene.frame.window, -dx / z / w, -dy / z / h));
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => this.#settle(), REST);
  }

  /** Shows this part of the plane, as a step of its own. */
  show(window: Window, even?: boolean): void {
    this.#stopWheel();
    this.#show(window, even);
    this.#settle();
  }

  /** The plane is going away. */
  stop(): void {
    cancelAnimationFrame(this.#frame);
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

  /** `by` is a logarithm: positive shows more of the plane. */
  #zoom(by: number, { x, y }: Point): void {
    const { frame } = this.#scene;
    const k = Math.exp(by);
    this.#show(scaled(frame.window, { u: frame.u(x), v: frame.v(y) }, [k, k]));
  }

  #show(window: Window, even?: boolean): void {
    const plane = this.#plane();
    if (!this.#gesture?.open) {
      this.#gesture = board.gesture('Move the view', { joins: `view ${plane.id}` });
    }
    lookAt(plane, window, this.#gesture, even);
  }

  #settle(): void {
    this.#gesture?.commit();
    this.#gesture = null;
  }
}
