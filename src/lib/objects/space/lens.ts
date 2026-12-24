import type { SpaceObject } from '../../board/types';

export type V3 = readonly [x: number, y: number, z: number];
export type Ranges = SpaceObject['range'];
export type Eye = SpaceObject['eye'];
/** A part of a picture, in board units from its corner. */
export interface Part {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const plus = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
export const unit = (a: V3): V3 => {
  const long = Math.hypot(...a);
  return long > 0 ? [a[0] / long, a[1] / long, a[2] / long] : [0, 0, 0];
};

/** How far the eye is from the middle of the box, when a corner of the box is 1 away. */
export const FAR = 5.6;
/** The part of depth that is drawn, around the middle. Names and tips reach a little further. */
const DEEP = 1.7;
/** What a picture keeps free around the ball that the box turns in, as a part of its size. */
const RIM = 0.01;

/**
 * The box that three ranges form. In its own measure every range goes from -1 to 1, so that a
 * graphics card gets small numbers, whatever the numbers on the axes are.
 */
export class Room {
  readonly ranges: Ranges;
  readonly mid: V3;
  /** Half of every range. */
  readonly half: V3;
  /** Half of the box as it looks: as long as its units say, or a cube. Its corners are 1 away. */
  readonly size: V3;
  /** Where the floor and the axes are, in the measure of the box: at 0, or at the lower end. */
  readonly base: V3;

  constructor(ranges: Ranges, even: boolean) {
    this.ranges = ranges;
    const all = [ranges.x, ranges.y, ranges.z];
    this.mid = all.map(([a, b]) => a / 2 + b / 2) as unknown as V3;
    this.half = all.map(([a, b]) => Math.max(b / 2 - a / 2, Number.MIN_VALUE)) as unknown as V3;
    const long: V3 = even ? unit(this.half) : unit([1, 1, 1]);
    // thinner than this it could not be seen at all
    this.size = long.map((x) => Math.max(x, 1e-6)) as unknown as V3;
    this.base = all.map(([a, b], k) => (a <= 0 && b >= 0 ? this.into(k, 0) : -1)) as unknown as V3;
  }

  /** From a number on an axis to the measure of the box, and back. */
  into(axis: number, x: number): number {
    return (x - this.mid[axis]) / this.half[axis];
  }
  out(axis: number, u: number): number {
    return this.mid[axis] + this.half[axis] * u;
  }

  /** A place that has two or three coordinates. Two of them are on the floor. */
  place(p: readonly number[]): V3 {
    return [this.into(0, p[0]), this.into(1, p[1]), p.length > 2 ? this.into(2, p[2]) : this.base[2]];
  }
  numbers(u: V3): V3 {
    return [this.out(0, u[0]), this.out(1, u[1]), this.out(2, u[2])];
  }
}

/** A line of sight, in the measure of the box: `from + t · way`. */
export interface Ray {
  from: V3;
  way: V3;
}

/** How a box looks from somewhere, as a picture of this size. */
export class Lens {
  readonly room: Room;
  readonly w: number;
  readonly h: number;
  /** To the right, upwards and towards the eye, where the box looks as it does. */
  readonly right: V3;
  readonly up: V3;
  readonly back: V3;
  /** The same three for places in the measure of the box. */
  readonly scaled: Readonly<Record<'right' | 'up' | 'back', V3>>;
  /** How large something is that is as far away from the eye as it is long. */
  readonly focus: number;

  constructor(room: Room, { theta, phi, zoom }: Eye, w: number, h: number) {
    this.room = room;
    this.w = w;
    this.h = h;
    const [st, ct, sp, cp] = [Math.sin(theta), Math.cos(theta), Math.sin(phi), Math.cos(phi)];
    this.back = [sp * ct, sp * st, cp];
    this.right = [-st, ct, 0];
    this.up = [-cp * ct, -cp * st, sp];
    const { size } = room;
    const by = (a: V3): V3 => [a[0] * size[0], a[1] * size[1], a[2] * size[2]];
    this.scaled = { right: by(this.right), up: by(this.up), back: by(this.back) };
    // the ball around the box just fits, so nothing changes its size while it is turned
    const ball = (Math.min(w, h) / 2) * (1 - RIM);
    this.focus = ball * zoom * Math.sqrt(FAR * FAR - 1);
  }

  /** Where a place of the box is in the picture, and how much closer than the middle it is. */
  project(u: V3): V3 {
    const { right, up, back } = this.scaled;
    const near = dot(u, back);
    const k = this.focus / (FAR - near);
    return [this.w / 2 + k * dot(u, right), this.h / 2 - k * dot(u, up), near];
  }

  /** How many board units one unit of the real size is, at a place that is this near. */
  grain(near = 0): number {
    return this.focus / (FAR - near);
  }

  /** The same for a graphics card: -1 is right in front of the eye, 1 as far away as it goes. */
  depth(near: number): number {
    const [from, to] = [FAR - DEEP, FAR + DEEP];
    return ((to + from) * (FAR - near) - 2 * to * from) / ((to - from) * (FAR - near));
  }

  /** What is behind a place of the picture. */
  ray(x: number, y: number): Ray {
    const { size } = this.room;
    const [a, b] = [(x - this.w / 2) / this.focus, (this.h / 2 - y) / this.focus];
    const way = [0, 1, 2].map((k) => a * this.right[k] + b * this.up[k] - this.back[k]);
    return {
      from: [0, 1, 2].map((k) => (FAR * this.back[k]) / size[k]) as unknown as V3,
      way: way.map((c, k) => c / size[k]) as unknown as V3
    };
  }

  /**
   * From the measure of the box to what a graphics card draws of one part of the picture, column
   * by column.
   */
  matrix(part: Part): number[] {
    const { right, up, back } = this.scaled;
    const [kx, ky] = [(2 * this.focus) / part.w, (2 * this.focus) / part.h];
    const [ox, oy] = [(this.w - 2 * part.x) / part.w - 1, 1 - (this.h - 2 * part.y) / part.h];
    const [near, far] = [FAR - DEEP, FAR + DEEP];
    const a = (far + near) / (far - near);
    const b = (-2 * far * near) / (far - near);
    const columns = [0, 1, 2].flatMap((k) => [
      kx * right[k] - ox * back[k],
      ky * up[k] - oy * back[k],
      -a * back[k],
      -back[k]
    ]);
    return [...columns, ox * FAR, oy * FAR, a * FAR + b, FAR];
  }
}

/** The part of a line that is inside the box, as two numbers `t`, or null. */
export function inBox({ from, way }: Ray, reach = 1): readonly [enter: number, leave: number] | null {
  let [enter, leave] = [-Infinity, Infinity];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(way[k]) < 1e-12) {
      if (Math.abs(from[k]) > reach) return null;
      continue;
    }
    const a = (-reach - from[k]) / way[k];
    const b = (reach - from[k]) / way[k];
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave ? [enter, leave] : null;
}

/** Straight down and straight up are as far as it can be turned: never upside down. */
export const turned = ({ theta, phi, zoom }: Eye, across: number, down: number): Eye => ({
  theta: tidyAngle(theta - across),
  phi: Math.min(Math.PI, Math.max(0, phi - down)),
  zoom
});

/** Between -π and π, so that turning around and around does not add up. */
export function tidyAngle(a: number): number {
  const turns = a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  return turns + 0;
}

export const LEAST_ZOOM = 0.4;
export const MOST_ZOOM = 12;
export const zoomed = (eye: Eye, by: number): Eye => ({
  ...eye,
  zoom: Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, eye.zoom * by))
});

/** Part of the way from one place to another, the short way around. */
export function between(a: Eye, b: Eye, part: number): Eye {
  return {
    theta: tidyAngle(a.theta + tidyAngle(b.theta - a.theta) * part),
    phi: a.phi + (b.phi - a.phi) * part,
    zoom: a.zoom * (b.zoom / a.zoom) ** part
  };
}
