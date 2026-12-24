import { on } from '../../draw/colors';
import type { ViewOf } from '../../math/world-types';
import { isTurned } from './lines';
import type { V3 } from './lens';
import { Crates, pack, Pen, type Piece } from './model';
import type { Setting } from './setting';
import { calm } from './surfaces';

/** So many columns next to each other can be told apart. More of them are taken together. */
const FINE = 128;
const ROUGH = 72;

/**
 * A number for every pair of values. When each of them is a piece of something, as in
 * `f(x, y) dx dy`, it is a column that stands on `dx` by `dy`: together they fill the space under a
 * surface. Otherwise it is a point.
 */
export function cells({ x, y, h, solid }: ViewOf<'cells'>, { room, names, brush, quick }: Setting): Piece {
  const [nx, ny] = [x.values.length, y.values.length];
  const swapped = isTurned(x, y, names);
  const most = quick ? ROUGH : FINE;
  const [gx, gy] = [Math.ceil(nx / most), Math.ceil(ny / most)];
  const crates = new Crates();
  const pen = new Pen();
  const base = room.out(2, room.base[2]);
  const place = (u: number, v: number, z: number): V3 => room.place(swapped ? [v, u, z] : [u, v, z]);
  const size = Math.max(1.2, 1.7 * brush.width - 0.5 * brush.width * Math.log10(Math.max(1, (nx * ny) / 24)));

  for (let i = 0; i < nx; i += gx) {
    const color = on(brush.ramp, nx > 1 ? i / (nx - 1) : 0);
    const [ink, below] = [1, 0.5].map((part) => pack(calm(color, brush, 0.86), part * brush.opacity));
    const point = pack(color, brush.opacity);
    for (let j = 0; j < ny; j += gy) {
      let [sum, many] = [0, 0];
      const [endX, endY] = [Math.min(nx, i + gx), Math.min(ny, j + gy)];
      for (let a = i; a < endX; a++) {
        for (let b = j; b < endY; b++) {
          const z = h[a * ny + b];
          if (!Number.isFinite(z)) continue;
          sum += z;
          many++;
        }
      }
      if (!many) continue;
      const z = sum / many;
      const [u, v] = [x.values[i], y.values[j]];
      if (solid) {
        const [wide, deep] = [x.step * (endX - i), y.step * (endY - j)];
        // where the floor is not at 0 there is no 0 to stand on
        const from = room.base[2] > -1 || room.ranges.z[0] === 0 ? 0 : base;
        crates.add(place(u, v, from), place(u + wide, v + deep, z), z < 0 ? below : ink);
      } else pen.dot(place(u, v, z), point, size);
    }
  }
  return solid ? crates.piece : pen.piece;
}
