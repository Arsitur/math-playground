import { boundsOf, encloses, grow } from '../../board/geometry';
import type { Change } from '../../board/changes';
import type { Box, Camera } from '../../board/types';

/** How the camera follows what is being worked on, while the board is played. Pure. */

/** What changed, as a box. Null when that cannot be seen, like a thread. */
export function placeOf(changes: readonly Change[]): Box | null {
  const boxes = changes.flatMap(({ before, after }) => {
    const object = after ?? before;
    return object && object.type !== 'thread' ? [object] : [];
  });
  return boundsOf(boxes);
}

interface Speed {
  x: number;
  y: number;
  z: number;
}

/** So many seconds behind. */
const LAG = 0.55;
/** What is looked at stays in the frame for so long (seconds). */
const MEMORY = 1.4;
/** Things further apart than this are not looked at together, in board units. */
const APART = 2200;
/** Room around what is being worked on. */
const AROUND = 90;

export interface Screen {
  w: number;
  h: number;
}

/** A camera that swings after what happens, and stands still as long as that is well in view. */
export class Follower {
  #seen: { box: Box; time: number }[] = [];
  #speed: Speed = { x: 0, y: 0, z: 0 };
  #to: Camera | null = null;
  /** All that has just been worked on, as long as it is close together. */
  #target: Box | null = null;

  constructor(
    readonly screen: Screen,
    /** The part of the screen that nothing covers. */
    readonly free: Box,
    readonly framing: (box: Box) => Camera
  ) {}

  /** Something was worked on there. */
  look(box: Box, time: number): void {
    this.#seen = this.#seen.filter((s) => time - s.time < MEMORY);
    this.#seen.push({ box, time });
    let together = box;
    for (const { box: other } of [...this.#seen].reverse()) {
      const both = boundsOf([together, other])!;
      if (Math.max(both.w, both.h) > Math.max(APART, together.w, together.h)) break;
      together = both;
    }
    this.#to = this.framing(grow(together, AROUND));
    this.#target = together;
  }

  /** Where the camera is `dt` seconds later. Null when it stays where it is. */
  next(now: Camera, dt: number): Camera | null {
    const to = this.#to;
    if (!to || !this.#target) return null;
    const { w, h } = this.screen;
    const moving = Math.hypot(this.#speed.x, this.#speed.y) * now.z > 4 || Math.abs(this.#speed.z) > 0.02;
    if (!moving) {
      const { x, y, w: tw, h: th } = this.#target;
      const shown = { x: (x - now.x) * now.z, y: (y - now.y) * now.z, w: tw * now.z, h: th * now.z };
      const legible = now.z > to.z * 0.55 && now.z < to.z * 1.9;
      if (legible && encloses(this.free, shown)) return null;
    }
    const middle = (c: Camera) => ({ x: c.x + w / 2 / c.z, y: c.y + h / 2 / c.z });
    const [from, goal] = [middle(now), middle(to)];
    const x = this.#ease('x', from.x, goal.x, dt);
    const y = this.#ease('y', from.y, goal.y, dt);
    const z = Math.exp(this.#ease('z', Math.log(now.z), Math.log(to.z), dt));
    return { x: x - w / 2 / z, y: y - h / 2 / z, z };
  }

  /** A spring that arrives without swinging over. */
  #ease(axis: keyof Speed, from: number, to: number, dt: number): number {
    const omega = 2 / LAG;
    const k = omega * dt;
    const decay = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    const off = from - to;
    const push = (this.#speed[axis] + omega * off) * dt;
    this.#speed[axis] = (this.#speed[axis] - omega * push) * decay;
    return to + (off + push) * decay;
  }
}
