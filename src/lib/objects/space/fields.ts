import { on, speedRamp } from '../../draw/colors';
import { ticksFor } from '../../draw/ticks';
import type { ViewOf } from '../../math/world-types';
import type { V3 } from './lens';
import { pack, Pen, type Piece } from './model';
import type { Setting } from './setting';

/** How many arrows there are next to each other: in all of space, and on the floor. */
const IN_SPACE = { rest: 6, quick: 4 };
const ON_FLOOR = { rest: 11, quick: 8 };

/** An arrow at every point. Its colour says how strong it is there, and its length hints at it. */
export function field({ f }: ViewOf<'field'>, { room, brush, quick, rough }: Setting): Piece {
  const isFlat = f(0.1, 0.2, 0.3).length < 3;
  const many = (isFlat ? ON_FLOOR : IN_SPACE)[quick || rough > 1 ? 'quick' : 'rest'];
  const axes = isFlat ? [0, 1] : [0, 1, 2];
  // round numbers, so that they stay where they are when the box gets larger
  const spread = axes.map((k) => {
    const [from, to] = [room.out(k, -1), room.out(k, 1)];
    const { major, step } = ticksFor(from, to, (to - from) / many);
    return { major, long: (step / room.half[k]) * room.size[k] };
  });
  const cell = Math.min(...spread.map(({ long }) => long));
  const [xs, ys, zs = [NaN]] = spread.map(({ major }) => major);

  const arrows: { at: V3; way: V3; size: number }[] = [];
  const sizes: number[] = [];
  for (const z of zs) {
    for (const y of ys) {
      for (const x of xs) {
        const [a, b, c = 0] = isFlat ? f(x, y) : f(x, y, z);
        const size = Math.hypot(a, b, c);
        if (!Number.isFinite(size)) continue;
        sizes.push(size);
        if (size > 0) {
          arrows.push({
            at: room.place(isFlat ? [x, y] : [x, y, z]),
            way: [a / room.half[0], b / room.half[1], c / room.half[2]],
            size
          });
        }
      }
    }
  }
  sizes.sort((a, b) => a - b);
  // near a pole a few are endless: they must not make all the others vanish
  const strongest = sizes[Math.floor(0.95 * (sizes.length - 1))] || 1;
  const ramp = brush.isChosen ? null : speedRamp(brush.colors);
  const pen = new Pen();
  for (const { at, way, size } of arrows) {
    const part = Math.min(1, size / strongest);
    const real = Math.hypot(...way.map((x, k) => x * room.size[k]));
    const half = (cell * 0.86 * Math.sqrt(part)) / real / 2;
    const color = ramp ? on(ramp, part) : brush.color;
    const ink = pack(color, brush.opacity * (ramp ? 0.92 : 0.45 + 0.5 * part));
    const [from, to] = [-half, half].map((k) => at.map((x, i) => x + way[i] * k) as unknown as V3);
    // the outermost ones look out of the box a little: better than without their tips
    pen.free(from, to, { ink, width: 1.7, tip: 8.5 });
  }
  return pen.piece;
}
