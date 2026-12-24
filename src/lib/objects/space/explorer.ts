import { board } from '../../board/current.svelte';
import type { Gesture } from '../../board/store.svelte';
import type { Point, SpaceObject } from '../../board/types';
import { Wheel } from '../wheel';
import { between, turned, zoomed, type Eye } from './lens';

type Doing =
  | { k: 'turn'; from: Eye; at: Point }
  | { k: 'pinch'; from: Eye; ids: readonly [number, number]; a: Point; b: Point };

/** Dragging from one side of a space to the other turns it this far. */
const TURN = 1.15 * Math.PI;
/** How long it takes to turn to one of the usual places (ms). */
const LOOK = 350;

/** Turns a space with a pointer, two fingers or the wheel. */
export class Explorer {
  readonly #space: () => SpaceObject;
  readonly #pointers = new Map<number, Point>();
  #doing: Doing | null = null;
  #gesture: Gesture | null = null;
  readonly #wheel = new Wheel({
    zoom: (by) => this.#show(zoomed(this.#space().eye, Math.exp(-by))),
    slide: (dx, dy) => {
      const { z } = board.camera;
      this.#show(turned(this.#space().eye, ...this.#angles({ x: 0, y: 0 }, { x: -dx / z, y: -dy / z })));
    },
    rest: () => this.#settle()
  });

  constructor(space: () => SpaceObject) {
    this.#space = space;
  }

  get busy(): boolean {
    return this.#doing !== null;
  }

  /** `at` is in board units from the corner of the space, here and below. */
  press(id: number, at: Point): void {
    this.#wheel.stop();
    this.#pointers.set(id, at);
    this.#begin();
  }

  move(id: number, at: Point): void {
    if (!this.#pointers.has(id)) return;
    this.#pointers.set(id, at);
    const doing = this.#doing;
    if (!doing) return;
    if (doing.k === 'turn') {
      this.#show(turned(doing.from, ...this.#angles(doing.at, at)));
      return;
    }
    const [a, b] = doing.ids.map((id) => this.#pointers.get(id)!);
    const apart = (p: Point, q: Point) => Math.max(12, Math.hypot(p.x - q.x, p.y - q.y));
    const middle = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    const eye = zoomed(doing.from, apart(a, b) / apart(doing.a, doing.b));
    this.#show(turned(eye, ...this.#angles(middle(doing.a, doing.b), middle(a, b))));
  }

  lift(id: number): void {
    if (!this.#pointers.delete(id)) return;
    // one finger of a pinch is still there: it goes on by turning
    if (this.#pointers.size) return this.#begin();
    this.#doing = null;
    this.#settle();
  }

  wheel(e: WheelEvent, at: Point): void {
    this.#wheel.turn(e, at);
  }

  /** The space is going away, or nobody plays with it any more. */
  stop(): void {
    this.#wheel.stop();
    this.#pointers.clear();
    this.#doing = null;
    this.#settle();
  }

  #begin(): void {
    const from = this.#space().eye;
    const [first, second] = this.#pointers.keys();
    const at = (id: number) => this.#pointers.get(id)!;
    this.#doing =
      second === undefined
        ? { k: 'turn', from, at: at(first) }
        : { k: 'pinch', from, ids: [first, second], a: at(first), b: at(second) };
  }

  /** How far it turns when something is dragged from one place to another. */
  #angles(from: Point, to: Point): [across: number, down: number] {
    const { w, h } = this.#space();
    const k = TURN / Math.min(w, h);
    return [(to.x - from.x) * k, (to.y - from.y) * k];
  }

  #show(eye: Eye): void {
    const { id } = this.#space();
    if (!this.#gesture?.open) this.#gesture = board.gesture('Turn', { joins: `eye ${id}` });
    this.#gesture.update(id, { eye });
  }

  #settle(): void {
    this.#gesture?.commit();
    this.#gesture = null;
  }
}

/** Looks at a space from one of the usual places, and turns there so that one sees how. */
export function lookFrom(space: SpaceObject, eye: Eye): void {
  const from = space.eye;
  const gesture = board.gesture('Turn');
  const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let since = 0;
  const step = (now: number): void => {
    since ||= now;
    const part = isStill ? 1 : Math.min(1, (now - since) / LOOK);
    if (!gesture.open || !board.objects.has(space.id)) return gesture.commit();
    gesture.update(space.id, { eye: between(from, eye, 1 - (1 - part) ** 3) });
    if (part < 1) requestAnimationFrame(step);
    else gesture.commit();
  };
  requestAnimationFrame(step);
}
