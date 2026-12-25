import { partOfTheWay } from '../../draw/steps';
import { ticksFor } from '../../draw/ticks';
import type { ViewOf } from '../../math/world-types';
import { clipped, Sheets } from './flat';
import type { V3 } from './lens';
import { dyed, pack, Pen, type Piece } from './model';
import type { Setting } from './setting';
import { trail } from './trail';

/** So many lines of the grid are next to each other: in all of space, and on the floor. */
const IN_SPACE = 7;
const ON_FLOOR = 12;

type Place = readonly number[];

/**
 * What a map does to space. A floor of grid paper and two fainter walls that cross at the origin
 * move with it, and so do the three arrows of length one and the cube between them: how much larger
 * the cube has become is the determinant.
 */
export function moved(view: ViewOf<'map'>, setting: Setting): Piece {
  const { m, f, steps } = view;
  const { progress, room, brush, quick, rough } = setting;
  const isFlat = (m ? m.rows : f(0.1, 0.2, 0.3).length) < 3;
  const n = isFlat ? 2 : 3;

  // where a place has got to by now
  const square = m && partOfTheWay(steps ?? [m], progress, n);
  const to = (p: Place): Place => {
    if (square) {
      return Array.from({ length: n }, (_, r) => p.reduce((sum, x, c) => sum + square[r * n + c] * x, 0));
    }
    const q = f(...p);
    return p.map((x, k) => x + (q[k] - x) * progress);
  };
  const on = (p: Place): V3 => room.place(to(p));
  const orNull = (p: V3): V3 | null => (Number.isFinite(p[0] + p[1] + p[2]) ? p : null);

  const pen = new Pen();
  const axes = isFlat ? [0, 1] : [0, 1, 2];
  const spread = axes.map((k) => {
    const [from, end] = [room.out(k, -1), room.out(k, 1)];
    const all = ticksFor(from, end, (end - from) / (isFlat ? ON_FLOOR : IN_SPACE)).major;
    return { from, to: end, all };
  });
  const [thin, wide] = [Math.max(1, 0.45 * brush.width), Math.max(1.25, 0.7 * brush.width)];
  const looks = {
    floor: { ink: pack(brush.color, 0.6 * brush.opacity), width: thin },
    wall: { ink: pack(brush.color, 0.17 * brush.opacity), width: thin },
    axis: { ink: pack(brush.color, 0.9 * brush.opacity), width: wide }
  };
  /** One line on a wall: `along` runs, and the others stay where they are. */
  const line = (along: number, still: Place) => {
    const { from, to: end } = spread[along];
    const at = (t: number): V3 => on(still.map((x, k) => (k === along ? t : x)));
    const isAxis = still.every((x, k) => k === along || x === 0);
    const isOnFloor = isFlat || (along !== 2 && still[2] === 0);
    const look = looks[isAxis ? 'axis' : isOnFloor ? 'floor' : 'wall'];
    if (square) pen.line(at(from), at(end), look);
    else pen.path(trail((t) => orNull(at(t)), from, end, { parts: quick ? 16 : 32, close: 0.003, rough }), look);
  };
  for (const along of axes) {
    const others = axes.filter((k) => k !== along);
    const go = (still: number[], k: number): void => {
      // off the walls there would be too many of them to see anything
      if (k === others.length) return isFlat || still.some((x, i) => i !== along && x === 0) ? line(along, still) : undefined;
      for (const x of spread[others[k]].all) go(Object.assign([...still], { [others[k]]: x }), k + 1);
    };
    go(axes.map(() => 0), 0);
  }
  if (!square) return pen.piece;

  // the three arrows, and what is between them
  const { colors, opacity } = brush;
  const tips = axes.map((k) => axes.map((i) => (i === k ? 1 : 0)));
  const width = 1.25 * brush.width;
  tips.forEach((tip, k) => {
    const ink = pack([colors.green, colors.red, colors.blue][k], opacity);
    pen.line(on(axes.map(() => 0)), on(tip), { ink, width, tip: 5.2 * width });
  });
  const isTurnedOver = determinant(square, n) < 0;
  const color = isTurnedOver ? colors.red : colors.yellow;
  const sheets = new Sheets();
  const corner = (bits: number): V3 => on(axes.map((k) => (bits >> k) & 1));
  const edge = { ink: pack(color, 0.75 * opacity), width: 1.5 };
  if (isFlat) sheets.polygon(clipped([0, 1, 3, 2].map(corner)));
  else {
    for (let k = 0; k < 3; k++) {
      const [u, v] = [1 << (k + 1) % 3, 1 << (k + 2) % 3];
      for (const base of [0, 1 << k]) sheets.polygon(clipped([base, base | u, base | u | v, base | v].map(corner)));
    }
  }
  for (let bits = 0; bits < 1 << n; bits++) {
    // the arrows themselves are three of the edges
    for (const k of axes) if (bits && !(bits & (1 << k))) pen.line(corner(bits), corner(bits | (1 << k)), edge);
  }
  return {
    ...pen.piece,
    ...(!sheets.isEmpty && { skins: [dyed(sheets.skin, pack(color, (isTurnedOver ? 0.2 : 0.26) * opacity), 0)] })
  };
}

const determinant = (m: readonly number[], n: number): number =>
  n === 2
    ? m[0] * m[3] - m[1] * m[2]
    : m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
