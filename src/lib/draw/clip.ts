import type { Path } from './sample';

/** A box from 0, 0 to its size. */
interface Size {
  readonly w: number;
  readonly h: number;
}

/** The parts of a line that are in a box, and end exactly where it ends. */
export function clipLine(line: Path, { w, h }: Size): Path[] {
  if (isInside(line, w, h)) return [line];
  const parts: Path[] = [];
  let open: Path | null = null;
  for (let k = 0; k + 3 < line.length; k += 2) {
    const [ax, ay, bx, by] = [line[k], line[k + 1], line[k + 2], line[k + 3]];
    // from which part of the way to which it is between each two sides
    const [x0, x1] = between(ax, bx, w);
    const [y0, y1] = between(ay, by, h);
    const [from, to] = [Math.max(x0, y0, 0), Math.min(x1, y1, 1)];
    if (!(from <= to)) {
      open = null;
      continue;
    }
    if (!open || from > 0) parts.push((open = place(ax, ay, bx, by, from)));
    open.push(...place(ax, ay, bx, by, to));
    if (to < 1) open = null;
  }
  return parts.filter(hasLength);
}

/** The part of an area that is in a box. Empty when there is none. */
export function clipArea(area: Path, { w, h }: Size): Path {
  if (isInside(area, w, h)) return area;
  let shape = area;
  for (const [side, limit, sign] of [
    [0, 0, 1],
    [0, w, -1],
    [1, 0, 1],
    [1, h, -1]
  ] as const) {
    const next: Path = [];
    for (let k = 0; k < shape.length; k += 2) {
      const l = (k || shape.length) - 2;
      const [before, here] = [(shape[l + side] - limit) * sign, (shape[k + side] - limit) * sign];
      if (before < 0 !== here < 0) next.push(...place(shape[l], shape[l + 1], shape[k], shape[k + 1], before / (before - here)));
      if (here >= 0) next.push(shape[k], shape[k + 1]);
    }
    shape = next;
  }
  return shape.length > 4 ? shape : [];
}

function isInside(p: Path, w: number, h: number): boolean {
  for (let k = 0; k < p.length; k += 2) {
    if (!(p[k] >= 0 && p[k] <= w && p[k + 1] >= 0 && p[k + 1] <= h)) return false;
  }
  return true;
}

/** Which part of the way from `a` to `b` is between 0 and `limit`. */
function between(a: number, b: number, limit: number): readonly [from: number, to: number] {
  if (a === b) return a >= 0 && a <= limit ? [0, 1] : [1, 0];
  const [s, t] = [-a / (b - a), (limit - a) / (b - a)];
  return s < t ? [s, t] : [t, s];
}

const place = (ax: number, ay: number, bx: number, by: number, part: number): [number, number] =>
  part === 0 ? [ax, ay] : part === 1 ? [bx, by] : [ax + (bx - ax) * part, ay + (by - ay) * part];

/** A line that only comes to the edge and turns back is not in the box. */
const hasLength = (p: Path): boolean => {
  for (let k = 2; k < p.length; k += 2) if (p[k] !== p[0] || p[k + 1] !== p[1]) return true;
  return false;
};
