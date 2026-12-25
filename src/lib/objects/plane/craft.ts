import { around } from '../../draw/around';
import { carried, silent } from '../../draw/carried';
import type { Near, Picture, Setting } from '../../draw/picture';
import { pictureOf } from '../../draw/plane';
import { sightOf } from '../../draw/sight';
import type { Craft } from '../../draw/sketch';
import type { View } from '../../math/world-types';

/** How many times coarser than it should be it is drawn at first, and then. */
const PASSES: Partial<Record<View['k'], readonly number[]>> = {
  implicit: [16, 8, 4, 2, 1],
  height: [16, 8, 4, 2, 1],
  map: [8, 4, 2, 1],
  field: [2, 1],
  slopes: [4, 2, 1]
};
const USUAL: readonly number[] = [32, 8, 2, 1];

/** Most things are drawn in much less time than this (ms). */
const AT_ONCE = 30;

/** How things are drawn on a plane. */
export const onPlane: Craft<Setting, Picture> = {
  around: (view, setting, wrap) => [around(view, wrap), setting],
  draw: (view, setting, rough) =>
    pictureOf(view, rough > 1 ? { ...setting, frame: setting.frame.coarser(rough) } : setting),
  passes: ({ k }) => PASSES[k] ?? USUAL,
  fine: 2,
  isSamePlace: (a, b) => a.frame === b.frame,
  share({ as: before, frame: { window: a } }, { as: now, frame: { window: b } }) {
    // points are somewhere else than the line through them
    if (before !== now) return 0;
    const part = (from: number, to: number, low: number, high: number) =>
      Math.max(0, Math.min(to, high) - Math.max(from, low)) / (high - low);
    return part(a.x0, a.x1, b.x0, b.x1) * part(a.y0, a.y1, b.y0, b.y1);
  },
  look: (view, picture, { frame, names }) => sightOf(view, picture, frame, names[1]),
  patient(picture, breath) {
    const { near, over } = picture;
    let last: Near | null = null;
    return {
      ...picture,
      near: near && ((x, y) => breath.ask(() => (last = near(x, y)), () => last)),
      over: over && ((u) => breath.ask(() => over(u), () => NaN)),
      // names would ask this about every place where they could stand
      covers: undefined
    };
  },
  moved: (picture, from, to) => carried(picture, from.frame, to.frame),
  silent,
  atOnce: () => AT_ONCE
};
