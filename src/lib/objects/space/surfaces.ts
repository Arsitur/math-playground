import { mix, on, speedRamp, type Ramp } from '../../draw/colors';
import { level } from '../../draw/contour';
import type { Brush } from '../../draw/picture';
import { ticksFor } from '../../draw/ticks';
import type { ViewOf } from '../../math/world-types';
import { drape, NO_THREAD, type Cloth, type Thread } from './drape';
import type { Room, V3 } from './lens';
import { dyed, pack, Pen, type Dyed, type Piece, type Skin } from './model';
import type { Setting } from './setting';
import { solid } from './solid';
import { touchingIn } from './touching';

/** How much of what is behind a surface it hides. */
export const VEIL = 0.86;
/** A surface is large: in its full colour it would outshine everything else. */
const CALM = 0.66;
/** The lines on a surface: hints of where round numbers are. */
const NET = 0.22;
/** Level lines are what one looks at, so they are clearer. */
const LEVELS = 0.75;

/** Round numbers along an axis for the lines on surfaces, 8 to 16 of them. */
export const netStep = (room: Room, axis: number, parts = 16): number =>
  ticksFor(0, 1, (2 * room.half[axis]) / parts).step;

/** Lines at the multiples of `step`, for something that runs from `from` over a length of `long`. */
export function threadOver(from: number, long: number, step: number): Thread {
  // counted from the first line on, or large numbers would lose their digits
  const first = Math.ceil(from / step) * step;
  return [(from - first) / step, long / step];
}

const across = (room: Room, axis: number, step = netStep(room, axis)): Thread =>
  threadOver(room.out(axis, -1), 2 * room.half[axis], step);

/** The same for a coordinate that runs from -1 to 1. */
const throughout = (room: Room, axis: number, step?: number): Thread => {
  const [offset, scale] = across(room, axis, step);
  return [offset + scale / 2, scale / 2];
};

/** `z = f(x, y)`: a surface over the floor. */
export function height({ f }: ViewOf<'height'>, setting: Setting): Piece {
  const { room, detail, quick, as } = setting;
  const { mid, half } = room;
  const cloth: Cloth = (s, t, to) => {
    const [u, v] = [2 * s - 1, 2 * t - 1];
    to[0] = u;
    to[1] = v;
    to[2] = (f(mid[0] + half[0] * u, mid[1] + half[1] * v) - mid[2]) / half[2];
  };
  const hasLevels = as === 'contours';
  const step = levelStep(room);
  const skin = drape(cloth, {
    cols: detail,
    rows: detail,
    net: hasLevels
      ? [NO_THREAD, NO_THREAD, throughout(room, 2, step)]
      : [across(room, 0), across(room, 1), NO_THREAD],
    quick
  });
  const skins = [clothed(skin, setting, hasLevels ? LEVELS : NET)];
  return hasLevels ? { skins, ...floorLevels(f, setting, step) } : { skins };
}

/** A surface that two numbers draw. */
export function sheet({ f, u, v }: ViewOf<'sheet'>, setting: Setting): Piece {
  const { room, detail, quick } = setting;
  const { mid, half } = room;
  const [wide, high] = [u[1] - u[0], v[1] - v[0]];
  const cloth: Cloth = (s, t, to) => {
    const p = f(u[0] + wide * s, v[0] + high * t);
    for (let k = 0; k < 3; k++) to[k] = (p[k] - mid[k]) / half[k];
  };
  const skin = drape(cloth, {
    cols: detail,
    rows: detail,
    net: [threadOver(u[0], wide, partStep(wide)), threadOver(v[0], high, partStep(high)), NO_THREAD],
    quick
  });
  return { skins: [clothed(skin, setting, NET)] };
}

/**
 * Where both sides of an equation are the same, or everything inside. It takes a while, so it comes
 * in slices: `parts` is how many little cubes there are along each side of the box.
 */
export function* body({ f, op }: ViewOf<'solid'>, setting: Setting, parts: number): Generator<undefined, Piece> {
  const { room, brush, quick } = setting;
  // three kinds of lines instead of two: fewer of each
  const [a, b, c] = [0, 1, 2].map((axis) => throughout(room, axis, netStep(room, axis, 8)));
  const net = [a, b, c] as const;
  const skin = yield* solid({ f, op }, room, parts, net, quick);
  const { points } = touchingIn({ f, op }, room);
  const pen = new Pen();
  for (const at of points) pen.dot(at, pack(brush.color, brush.opacity), 2.2 * brush.width);
  return {
    ...(skin.index.length && { skins: [clothed(skin, setting, NET)] }),
    ...(points.length && pen.piece)
  };
}

/** Lines at round numbers, or at round angles when it goes around. */
function partStep(long: number): number {
  const twelfths = (12 * long) / Math.PI;
  const isAngle = twelfths > 5.5 && Math.abs(twelfths - Math.round(twelfths)) < 1e-6;
  return isAngle ? (Math.PI / 12) * Math.ceil(twelfths / 24.5) : ticksFor(0, 1, long / 16).step;
}

/** A surface in the colour of its row, or in the colours of its heights. */
export function clothed(skin: Skin, { brush, as }: Setting, net: number): Dyed {
  const opacity = VEIL * brush.opacity;
  if (as !== 'heat') return dyed(skin, pack(calm(brush.color, brush), opacity), net);
  const table = inks(speedRamp(brush.colors).map((color) => calm(color, brush, 0.8)), opacity);
  const { at } = skin;
  const ink = new Uint32Array(at.length / 3);
  let [low, high] = [Infinity, -Infinity];
  for (let i = 2; i < at.length; i += 3) {
    low = Math.min(low, at[i]);
    high = Math.max(high, at[i]);
  }
  const k = high > low ? (table.length - 1) / (high - low) : 0;
  for (let i = 0; i < ink.length; i++) ink[i] = table[Math.round((at[3 * i + 2] - low) * k)];
  return { skin, ink, net };
}

/** A colour for something large, closer to the paper. */
export const calm = (color: string, { colors }: Pick<Brush, 'colors'>, part = CALM): string =>
  mix(colors.paper, color, part);

/** A ramp as bytes, in fine steps. */
export function inks(ramp: Ramp, opacity: number, steps = ramp.length): Uint32Array {
  return Uint32Array.from({ length: steps }, (_, k) => pack(on(ramp, k / Math.max(1, steps - 1)), opacity));
}

const levelStep = (room: Room): number => netStep(room, 2, 12);

/** The same level lines on the floor: a map of the surface above it. */
function floorLevels(f: (x: number, y: number) => number, setting: Setting, step: number): Piece {
  const { room, detail, brush } = setting;
  const parts = Math.min(detail, 96);
  const nodes = parts + 1;
  const v = new Float64Array(nodes * nodes);
  for (let j = 0, node = 0; j < nodes; j++) {
    const y = room.out(1, (2 * j) / parts - 1);
    for (let i = 0; i < nodes; i++, node++) v[node] = f(room.out(0, (2 * i) / parts - 1), y);
  }
  const pen = new Pen();
  const look = { ink: pack(brush.color, 0.75 * brush.opacity), width: 1.25 };
  const place = (x: number, y: number): V3 => [x - 1, y - 1, room.base[2]];
  const all = { cols: nodes, rows: nodes, dx: 2 / parts, dy: 2 / parts, v };
  for (const z of ticksFor(room.out(2, -1), room.out(2, 1), step).major) {
    const line = level(all, z);
    for (let k = 0; k < line.length; k += 4) {
      pen.line(place(line[k], line[k + 1]), place(line[k + 2], line[k + 3]), look);
    }
  }
  return pen.piece;
}
