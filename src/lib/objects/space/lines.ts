import { on } from '../../draw/colors';
import { nameOf } from '../../math/format';
import type { Axis, ViewOf } from '../../math/world-types';
import { clipped, Sheets } from './flat';
import type { Room, V3 } from './lens';
import { Crates, dyed, pack, Pen, veiled, type Piece } from './model';
import { placed, type Setting } from './setting';
import { calm } from './surfaces';
import { trail } from './trail';

/** What fills the space between a curve and its axis lets everything behind it show. */
const FILL = 0.5;
/** More strips than this next to each other are one surface. */
const MOST = 320;
/** More points than this next to each other are a line. */
const MANY = 160;

/** A place over one of the axes on the floor. */
const over = (room: Room, along: 'x' | 'y') => {
  const axis = along === 'x' ? 0 : 1;
  return (u: number, h: number): V3 => {
    const at = room.into(axis, u);
    const other = room.base[1 - axis];
    return axis ? [other, at, room.into(2, h)] : [at, other, room.into(2, h)];
  };
};

const isThere = (p: V3): boolean => Number.isFinite(p[0] + p[1] + p[2]);
const orNull = (p: V3): V3 | null => (isThere(p) ? p : null);

/** The path of a point. */
export function trace({ f, domain }: ViewOf<'trace'>, setting: Setting): Piece {
  const { brush, quick, rough } = setting;
  const pen = new Pen();
  const places = trail((t) => orNull(placed(setting, f(t))), domain[0], domain[1], {
    parts: quick ? 64 : 256,
    close: quick ? 0.004 : 0.0012,
    rough
  });
  pen.path(places, { ink: pack(brush.color, brush.opacity), width: brush.width });
  return pen.piece;
}

/** `z = f(x)`, standing on its axis. */
export function curve({ along, f }: ViewOf<'curve'>, { room, brush, quick, rough }: Setting): Piece {
  const at = over(room, along);
  const axis = along === 'x' ? 0 : 1;
  const pen = new Pen();
  const places = trail((u) => orNull(at(u, f(u))), room.out(axis, -1), room.out(axis, 1), {
    parts: quick ? 64 : 256,
    rough
  });
  pen.path(places, { ink: pack(brush.color, brush.opacity), width: brush.width });
  return pen.piece;
}

/** What an integral adds up, standing on its axis. */
export function area({ along, f, from, to }: ViewOf<'area'>, { room, brush, quick, rough }: Setting): Piece {
  const at = over(room, along);
  const axis = along === 'x' ? 0 : 1;
  // only the part of it that is in the box
  const [low, high] = [Math.max(Math.min(from, to), room.out(axis, -1)), Math.min(Math.max(from, to), room.out(axis, 1))];
  if (!(low < high)) return {};
  const parts = (quick ? 64 : 128) / rough;
  const sheets = new Sheets();
  for (let k = 0; k < parts; k++) {
    const [u, v] = [low + ((high - low) * k) / parts, low + ((high - low) * (k + 1)) / parts];
    const [p, q] = [at(u, f(u)), at(v, f(v))];
    if (!isThere(p) || !isThere(q)) continue;
    // where it changes its side there are two triangles
    if (f(u) * f(v) < 0) {
      const zero = at(u + ((v - u) * f(u)) / (f(u) - f(v)), 0);
      sheets.polygon(clipped([at(u, 0), zero, p]));
      sheets.polygon(clipped([zero, at(v, 0), q]));
    } else sheets.polygon(clipped([at(u, 0), at(v, 0), q, p]));
  }
  if (sheets.isEmpty) return {};
  return { skins: [dyed(sheets.skin, pack(calm(brush.color, brush, 0.8), FILL * brush.opacity), 0)] };
}

/** `f(x) dx`: strips standing on their axis. */
export function strips({ along, x, h, axis }: ViewOf<'strips'>, { room, brush }: Setting): Piece {
  const at = over(room, along);
  const crates = new Crates();
  const together = Math.max(1, Math.ceil(x.length / MOST));
  for (let i = 0; i < x.length; i += together) {
    const [height, n] = middleOf(h, i, together);
    if (!n) continue;
    const color = on(brush.ramp, x.length > 1 ? i / (x.length - 1) : 0);
    const ink = pack(calm(color, brush, 0.86), brush.opacity * (height < 0 ? 0.45 : 0.92));
    crates.add(at(x[i], 0), at(x[i] + axis.step * Math.min(together, x.length - i), height), ink);
  }
  return crates.piece;
}

/** The mean of some numbers that are next to each other, and how many of them there are. */
function middleOf(all: ArrayLike<number>, from: number, many: number, step = 1): readonly [mean: number, n: number] {
  let [sum, n] = [0, 0];
  for (let k = 0; k < many && from + k * step < all.length; k++) {
    const x = all[from + k * step];
    if (!Number.isFinite(x)) continue;
    sum += x;
    n++;
  }
  return [n ? sum / n : NaN, n];
}

/** One number for each value of a running quantity. */
export function dots({ along, x, y }: ViewOf<'dots'>, { room, brush, as }: Setting): Piece {
  const at = over(room, along);
  const pen = new Pen();
  const n = x.length;
  const isLine = as === 'line' || (n > MANY && as !== 'dots' && as !== 'bars');
  const step = Math.max(1, Math.floor(n / 1500));
  const all: (V3 | null)[] = [];
  for (let i = 0; i < n; i += step) all.push(orNull(at(x[i], y[i])));
  const ink = pack(brush.color, brush.opacity);
  if (isLine) pen.path(all, { ink, width: brush.width });
  else {
    const size = Math.max(1.4, 1.7 * brush.width - 0.5 * brush.width * Math.log10(Math.max(1, n / 12)));
    all.forEach((p, i) => {
      if (!p) return;
      if (as === 'bars') {
        pen.line(at(x[i * step], 0), p, { ink: veiled(ink, 0.55), width: Math.max(1, brush.width * 0.6) });
      }
      pen.dot(p, ink, size);
    });
  }
  return pen.piece;
}

/** More pieces than this cannot be told apart on an axis. */
const TOLD_APART = 60;

/** `x = 0 → 3`: its pieces, one after the other on the axis. Every second one is lighter. */
export function ticks({ axis }: ViewOf<'ticks'>, { room, names, brush }: Setting): Piece {
  const k = Math.max(0, names.indexOf(axis.name));
  const at = (u: number): V3 => room.base.map((b, i) => (i === k ? room.into(k, u) : b)) as unknown as V3;
  const pen = new Pen();
  const ink = pack(brush.color, brush.opacity);
  const { from, to, step, values, counting } = axis;
  if (counting) {
    for (const u of values.length > 400 ? [] : values) pen.dot(at(u), ink, 1.6 * brush.width);
    return pen.piece;
  }
  const [low, high] = [Math.min(from, to), Math.max(from, to)];
  const width = 2 * brush.width;
  const isFine = values.length <= TOLD_APART;
  pen.line(at(low), at(high), { ink: veiled(ink, isFine ? 0.5 : 0.9), width });
  if (isFine) {
    for (let i = 0; i < values.length; i += 2) {
      pen.line(at(values[i]), at(Math.min(high, values[i] + step)), { ink, width });
    }
  }
  return pen.piece;
}

/** Which axis on the floor each of two running quantities belongs to. */
export const isTurned = (x: Axis, y: Axis, names: Setting['names']): boolean =>
  x.name === names[1] || y.name === names[0];

/** How the name of something is written next to it. */
export const written = (name: string): string => nameOf(name).text;
