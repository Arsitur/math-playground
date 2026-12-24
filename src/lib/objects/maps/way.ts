/** The way from a place on one number line to a place on another one further down. */

export type Spot = readonly [x: number, y: number];
export type Span = readonly [from: number, to: number];

/** How long it goes straight down before it turns, as a part of the whole height. */
const STRAIGHT = 0.48;

/** Straight down from the one place, straight into the other. */
export function curve(path: Path2D, [x0, y0]: Spot, [x1, y1]: Spot): void {
  const bend = (y1 - y0) * STRAIGHT;
  path.bezierCurveTo(x0, y0 + bend, x1, y1 - bend, x1, y1);
}

/** Where it is after a part of the way. */
export function along([x0, y0]: Spot, [x1, y1]: Spot, part: number): Spot {
  const bend = (y1 - y0) * STRAIGHT;
  const q = 1 - part;
  const at = (a: number, b: number, c: number, d: number) =>
    q * q * q * a + 3 * q * q * part * b + 3 * q * part * part * c + part * part * part * d;
  return [at(x0, x0, x1, x1), at(y0, y0 + bend, y1 - bend, y1)];
}

/** How far to the left and to the right it is between two heights. Null when it is never there. */
export function between(start: Spot, end: Spot, top: number, bottom: number): Span | null {
  const [from, to] = [Math.max(top, start[1]), Math.min(bottom, end[1])];
  if (!(from <= to) || !Number.isFinite(start[0] + end[0])) return null;
  const xs = [from, to].map((height) => {
    let [low, high] = [0, 1];
    for (let k = 0; k < 24; k++) {
      const middle = (low + high) / 2;
      if (along(start, end, middle)[1] < height) low = middle;
      else high = middle;
    }
    return along(start, end, (low + high) / 2)[0];
  });
  return [Math.min(...xs), Math.max(...xs)];
}
