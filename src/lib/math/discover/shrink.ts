/**
 * What something does as a nudge gets smaller and smaller, and where that ends.
 *
 * Small pieces are expensive: a dx ten times smaller means ten times as many to add up. But what
 * is still missing shrinks in a regular way, like c dx + d dx² + …, so a handful of sizes is
 * enough to see through to the end (Richardson's idea). When there is no such pattern, there is
 * nothing to name.
 */

import { MathError } from '../value';
import type { Sweep } from '../world-types';
import { recognizeWithin } from './recognize';

/** More pieces than this are not added up for a single row. All rows together stay below twice that. */
const MOST_PIECES = 2e5;
/** Shown when each is ten times smaller than the one before; with fewer, the steps are smaller. */
const FEWEST_ROWS = 4;
/** How many times smaller the nudge gets when that costs nothing. Later on only rounding is left. */
const FARTHEST = 1e6;
const SMALLEST = 1e-8;
/** Once a single value has taken this long (ms), what comes after it would freeze the page. */
const PATIENCE = 150;

interface Point {
  readonly nudge: number;
  readonly value: number;
}
interface Goal {
  readonly value: number;
  /** How far off it may be. */
  readonly error: number;
}

/**
 * Follows `at` while the nudge goes from `from` to zero. `cost` says how many pieces it takes to
 * work out one value.
 */
export function shrink(
  at: (nudge: number) => number,
  from: number,
  name: string,
  cost: (nudge: number) => number = () => 1
): Sweep {
  const valueAt = carefully(at);
  const first: Point = { nudge: from, value: valueAt(from) };
  if (!Number.isFinite(from) || from === 0) return { name, rows: [first] };

  const isFree = cost(from / 10) <= cost(from);
  const affordable = LADDER.filter((k) =>
    isFree ? k <= FARTHEST && (k === 1 || Math.abs(from / k) >= SMALLEST) : cost(from / k) <= MOST_PIECES
  );
  const tens = affordable.filter((k) => Number.isInteger(Math.log10(k)));
  const shown = new Set(tens.length < FEWEST_ROWS && !isFree ? affordable : tens);

  const points = [first];
  let goal = NOWHERE;
  let slow = 0;
  const visit = (nudge: number): Point | null => {
    const started = performance.now();
    const point = { nudge: tidy(nudge), value: valueAt(tidy(nudge)) };
    slow = performance.now() - started;
    if (!Number.isFinite(point.value)) return null;
    points.push(point);
    goal = goalOf(points, isFree);
    return point;
  };

  const rows = [first];
  for (const k of affordable) {
    if (k === 1 || (!shown.has(k) && isExact(goal))) continue;
    if (slow > PATIENCE) break;
    const point = visit(from / k);
    if (point && shown.has(k)) rows.push(point);
  }
  // larger pieces are cheap, and they tell as much about where it is going
  for (const k of LADDER.slice(1, COARSER)) {
    if (isExact(goal) || slow > PATIENCE) break;
    if (isFree ? Math.abs(from * k) > 0.1 : cost(from * k) < FEWEST_PIECES) break;
    if (isFree || cost(from * k) <= MOST_PIECES / 2) visit(from * k);
  }

  const limit = named(goal, points);
  if (limit === undefined) return { name, rows };
  const hint = recognizeWithin(limit, Math.max(2e-12, (2 * goal.error) / Math.abs(limit)));
  const firm = isFree ? withoutRounding(rows, limit) : rows;
  return hint ? { name, rows: firm, limit, hint } : { name, rows: firm, limit };
}

/** 1, 2, 5, 10, 20, 50 …: dividing by these keeps a short number short. */
const LADDER: readonly number[] = Array.from(
  { length: 24 },
  (_, i) => [1, 2, 5][i % 3] * 10 ** Math.floor(i / 3)
);
/** How many steps of the ladder it climbs back up when small pieces alone do not settle it. */
const COARSER = 13;
const FEWEST_PIECES = 6;
/** 0.7/10 is 0.07, not 0.06999999999999999. */
const tidy = (nudge: number): number => Number(nudge.toPrecision(15));

const carefully = (at: (nudge: number) => number) => (nudge: number): number => {
  try {
    return at(nudge);
  } catch (e) {
    if (e instanceof MathError || e instanceof RangeError) return NaN;
    throw e;
  }
};

// ------------------------------------------------------------------ where it is going

const NOWHERE: Goal = { value: NaN, error: Infinity };
const largest = (points: readonly Point[]): number =>
  points.reduce((m, p) => Math.max(m, Math.abs(p.value)), 0);

/** No further digits to gain. */
const isExact = ({ value, error }: Goal): boolean => error <= 1e-12 * Math.abs(value);

/**
 * The remainder is usually made of dx, dx², dx³ …; where a curve starts out vertically, like √x at
 * 0, of powers of √dx, and of ∛dx for ∛x.
 */
const POWERS = [1, 1 / 2, 1 / 3];

function goalOf(points: readonly Point[], isFree: boolean): Goal {
  const usable = points.filter((p) => Number.isFinite(p.value));
  if (usable.length < FEWEST_ROWS) return NOWHERE;
  const sorted = [...usable].sort((a, b) => Math.abs(b.nudge) - Math.abs(a.nudge));
  const all = POWERS.map((power) => eliminate(sorted, power, isFree));
  return all.reduce((best, goal) => (goal.error < best.error ? goal : best));
}

/**
 * What costs nothing is not a sum but a ratio, such as df/dx, and there the last digits of f are
 * divided by dx. This is how far off that may be, as a share of the value.
 */
const rounding = (nudge: number): number => 2e-16 / Math.abs(nudge);
/** At the very worst, when f is much larger than its change or when it is divided by dx twice. */
const muchRounding = (nudge: number): number => (500 * rounding(nudge)) / Math.abs(nudge);

/** More of these only magnify the rounding in what they are made of. */
const DEEPEST = 8;

/**
 * Neville's scheme: a curve through two neighbours, continued to zero, then through three, four …
 * A value is as good as it agrees with the two it was made from and with the one next to it.
 */
function eliminate(points: readonly Point[], power: number, isFree: boolean): Goal {
  const u = points.map((p) => Math.abs(p.nudge) ** power);
  let best = NOWHERE;
  let before = points.map((p) => p.value);
  for (let j = 1; j < points.length && j <= DEEPEST; j++) {
    const now = before.slice(1).map((y, i) => y + ((y - before[i]) * u[i + j]) / (u[i] - u[i + j]));
    now.forEach((value, i) => {
      const others = [before[i], before[i + 1], now[i ? i - 1 : 1] ?? before[i]];
      const apart = Math.max(...others.map((y) => Math.abs(y - value)));
      const error = isFree ? Math.max(apart, rounding(points[i + j].nudge) * Math.abs(value)) : apart;
      if (error < best.error && comesCloser(points, i, i + j, value, isFree)) best = { value, error };
    });
    before = now;
  }
  return best;
}

/** Nothing after the points it was made from, `i` to `last`, may be farther from it than they are. */
function comesCloser(
  points: readonly Point[],
  i: number,
  last: number,
  goal: number,
  isFree: boolean
): boolean {
  const off = ({ value }: Point): number => Math.abs(value - goal);
  const farthest = Math.max(...points.slice(i, last + 1).map(off));
  return points.slice(last + 1).every((p) => {
    const room = isFree ? muchRounding(p.nudge) * (1 + Math.abs(goal)) : 1e-12 * Math.abs(goal);
    return off(p) <= farthest + room;
  });
}

/** The number it settles on, if that is known to seven digits or more. */
function named({ value, error }: Goal, points: readonly Point[]): number | undefined {
  const size = Math.abs(value);
  if (error <= 1e-7 * size) return neat(value, Math.max(2 * error, 1e-11 * size));
  // nothing is left of it, compared with what it started from
  const seen = points.filter((p) => Number.isFinite(p.value));
  const start = largest(seen);
  if (Math.max(error, size) <= 1e-6 * start) return 0;
  // squeezed to nothing without any pattern, like h sin(1/h)
  const last = [...seen].sort((a, b) => Math.abs(a.nudge) - Math.abs(b.nudge)).slice(0, 4);
  return last.length === 4 && largest(last) <= 1e-5 * start ? 0 : undefined;
}

/** 11.999999999999 is 12, if that is as much as is known about it. */
function neat(value: number, room: number): number {
  const short = Number(value.toPrecision(7));
  return Math.abs(short - value) <= room ? short : value;
}

/**
 * (f(x + dx) - f(x))/dx gets better and better until dx is so small that the digits of f run out.
 * From there on the rows would say something about computers, not about f.
 */
function withoutRounding(rows: readonly Point[], limit: number): Point[] {
  const visible = 1e-8 * Math.max(Math.abs(limit), Math.abs(rows[0].value));
  let closest = Infinity;
  const end = rows.findIndex(({ value }) => {
    const off = Math.abs(value - limit);
    const isWorse = off > 3 * closest && off > visible;
    closest = Math.min(closest, off);
    return isWorse;
  });
  return end < 2 ? [...rows] : rows.slice(0, end);
}
