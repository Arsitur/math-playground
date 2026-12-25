/**
 * Where along the number line one side is below the other, where the two are equal, and where they
 * have no value.
 *
 * It is tried at a few hundred places, close together where people usually look and farther and
 * farther apart outside. Wherever two neighbours differ, the place where it changes is tracked down.
 */

import { randomFrom } from '../cas/sample';
import { signOf, type Outcome, type Sign } from './claim';

export interface Stop {
  readonly x: number;
  /** What it is right there. */
  readonly sign: Sign;
}

export interface Course {
  /** Every place where something changes, from left to right. */
  readonly stops: readonly Stop[];
  /** Before the first stop, between every two, after the last one. */
  readonly between: readonly Sign[];
  /** There was no time to find out where exactly it changes. */
  readonly isVague: boolean;
  /** There was no time to look everywhere. */
  readonly isShort: boolean;
}

interface Look {
  /** Places where the two are known to be equal. */
  readonly equal: readonly number[];
  /** Whether there are no others. */
  readonly isAll: boolean;
  /** Whether this share of the time there is has passed. */
  readonly isPast: (share: number) => boolean;
}

export function follow(run: (x: number) => Outcome, look: Look): Course {
  return new Walk(run, look).course();
}

/** Two sides this close, relative to their size, are the same number. */
const EXACT = 1e-13;
/** Sums and integrals are not known any better than this. */
const ROUGH = 1e-9;
/** And slopes that no formula gives, far away from zero, not even that well. */
const ROUGHER = 1e-6;
const FAR = 100;

interface Sample {
  readonly x: number;
  readonly gap: number;
  readonly size: number;
  readonly sign: Sign;
  /** Part of a whole stretch where the two are equal. */
  readonly isFlat?: boolean;
}
/** Where something changes, and the closest places on either side that were looked at. */
interface Edge {
  readonly x: number;
  readonly inside: Sample;
  readonly outside: Sample;
}
/** `sign` at `x`, and `after` right behind it. */
interface Mark extends Stop {
  readonly after: Sign;
}

class Walk {
  private tolerance = EXACT;
  private isVague = false;
  private isShort = false;

  constructor(
    private readonly run: (x: number) => Outcome,
    private readonly look: Look
  ) {}

  course(): Course {
    const samples = this.settled(this.withDips(this.samples()));
    if (!samples.length) return { stops: [], between: [undefined], isVague: true, isShort: true };
    const marks: Mark[] = [];
    samples.forEach((p, i) => {
      const inner: Mark[] = [];
      const q = samples[i + 1];
      const after = q ? this.changes(p, q, inner) : p.sign;
      marks.push({ x: p.x, sign: p.sign, after }, ...inner);
    });
    const stops: Stop[] = [];
    const between = [samples[0].sign];
    for (const { x, sign, after } of marks) {
      const before = between[between.length - 1];
      if (sign === before && after === before) continue;
      stops.push({ x, sign });
      between.push(after);
    }
    return { stops, between, isVague: this.isVague, isShort: this.isShort };
  }

  private at(x: number, tolerance = this.tolerance): Sample {
    const { gap, size, beyond } = this.run(x);
    if (beyond) {
      // next to 1/0 there are ordinary numbers, next to e^1000 there are not
      const next = this.run(x + 1e-6 * Math.max(1, Math.abs(x)));
      if (next.beyond === beyond) return { x, gap: beyond * Number.MAX_VALUE, size: 0, sign: beyond };
    }
    return { x, gap, size, sign: signOf({ gap, size }, tolerance) };
  }

  // ---------------------------------------------------------------- looking around

  private samples(): Sample[] {
    const { equal, isPast } = this.look;
    const out = new Map<number, Sample>();
    for (const x of equal) out.set(x, { ...this.at(x), gap: 0, sign: 0 });
    for (const x of [...around(equal), ...PLACES]) {
      if (isPast(0.5)) {
        this.isShort = true;
        break;
      }
      if (!out.has(x) && !equal.some((c) => isNext(x, c))) out.set(x, this.at(x));
    }
    const all = [...out.values()].sort((a, b) => a.x - b.x);
    // differences that never quite vanish are rounding, and then a smaller one means nothing
    const rough = all.filter(({ gap, size, sign }) => sign && Math.abs(gap) <= ROUGH * size);
    if (rough.length < ENOUGH_ROUGH) return all;
    const isSame = (s: Sample): boolean => !signOf(s, Math.abs(s.x) > FAR ? ROUGHER : ROUGH);
    this.tolerance = all.every(isSame) ? ROUGHER : ROUGH;
    return all.map((s) => ({ ...s, sign: signOf(s, this.tolerance) }));
  }

  /** With another sample wherever it comes down to zero and turns back, like (x - 1)^2 does. */
  private withDips(samples: Sample[]): Sample[] {
    if (this.look.isAll) return samples;
    const out = [...samples];
    for (let i = 1; i + 1 < samples.length; i++) {
      const [a, m, b] = samples.slice(i - 1, i + 2);
      if (!m.sign || a.sign !== m.sign || b.sign !== m.sign || Math.abs(m.x) > DENSE) continue;
      const low = Math.abs(m.gap);
      if (low >= Math.abs(a.gap) || low > Math.abs(b.gap) || this.look.isPast(0.75)) continue;
      const found = this.bottom(a, m, b);
      if (found && found.x !== m.x) out.push(found);
      else if (found) out[out.indexOf(m)] = found;
    }
    return out.sort((a, b) => a.x - b.x);
  }

  /** The lowest place between `a` and `b`, if it is on the ground or below. */
  private bottom(a: Sample, m: Sample, b: Sample): Sample | null {
    const start = Math.abs(m.gap);
    const ground = 1e-12 * Math.max(m.size, a.size, b.size);
    let [low, best, high] = [a.x, m, b.x];
    for (let i = 0; i < 60 && high - low > 1e-15 * Math.abs(best.x); i++) {
      // the golden section of the longer half
      const isRight = high - best.x > best.x - low;
      const x = best.x + 0.381966 * (isRight ? high - best.x : low - best.x);
      const now = this.at(x, 0);
      if (now.sign === undefined) return null;
      if (now.sign && now.sign !== m.sign) return now;
      const isLower = Math.abs(now.gap) < Math.abs(best.gap);
      // the lowest one stays between the two ends
      if (isLower === isRight) low = isLower ? best.x : x;
      else high = isLower ? best.x : x;
      if (isLower) best = now;
      if (now.sign === 0 || (i === 14 && Math.abs(best.gap) > 0.1 * start)) break;
    }
    if (Math.abs(best.gap) > ground) return null;
    return { ...this.snapped(best, 1e-6), sign: 0 };
  }

  /**
   * Sorts out several neighbours that all came out equal. Either that is so on the whole stretch,
   * as in |x| = x, or it is one place with very flat surroundings, as in x^4 + 1 = 1, or the two
   * only get closer and closer, as in tanh x = 1.
   */
  private settled(samples: Sample[]): Sample[] {
    const out = [...samples];
    for (let i = 0; i < out.length; i++) {
      if (out[i].sign !== 0) continue;
      let j = i;
      while (out[j + 1]?.sign === 0) j++;
      const [before, after] = [out[i - 1], out[j + 1]];
      if (j > i && this.isStretch(out[i], out[j], before, after)) {
        for (let k = i; k <= j; k++) out[k] = { ...out[k], isFlat: true };
      } else if (j > i) {
        const run = out.slice(i, j + 1);
        const closest = before && after ? run.reduce(flatter) : undefined;
        run.forEach((s, k) => {
          const isLeft = closest ? s.x < closest.x : !!before;
          if (s !== closest) out[i + k] = { ...s, sign: (isLeft ? before : after)?.sign };
        });
      }
      i = j;
    }
    return out;
  }

  private isStretch(first: Sample, last: Sample, before?: Sample, after?: Sample): boolean {
    const strict = this.tolerance;
    const ends = (tolerance: number): (Edge | undefined)[] => {
      const is = ({ gap, size }: Sample): boolean => signOf({ gap, size }, tolerance) === 0;
      return [before && this.edge(first, before, is), after && this.edge(last, after, is)];
    };
    const near = ends(strict);
    const wide = ends(1000 * strict);
    const length = (near[1]?.x ?? Infinity) - (near[0]?.x ?? -Infinity);
    return near.every((end, i) => {
      if (!end) return true;
      // e^(-x) is not zero for large x, there only are no numbers that small
      if (end.outside.size > 0 && end.outside.size < 1e-290) return false;
      const other = wide[i]!.x;
      const room = Math.min(length, Math.abs(end.x) + Math.abs(other));
      return Math.abs(end.x - other) <= 0.02 * room + 1e-9;
    });
  }

  // ---------------------------------------------------------------- between two neighbours

  /** Notes every change between two places and says what it is right behind the first. */
  private changes(p: Sample, q: Sample, marks: Mark[]): Sign {
    if (p.sign === q.sign && !p.sign) {
      if (p.sign === undefined || (p.isFlat && q.isFlat)) return p.sign;
      return this.at(p.x + 0.41 * (q.x - p.x)).sign;
    }
    if (p.sign === q.sign) return p.sign;
    if (this.look.isPast(1)) {
      this.isVague = true;
      return p.sign;
    }
    if (p.sign === undefined) return this.entering(p, q, marks);
    if (q.sign === undefined) return this.leaving(p, q, marks);
    if (p.sign === 0) return this.fromZero(p, q, marks);
    return q.sign === 0 ? this.toZero(p, q, marks) : this.crossing(p, q, marks);
  }

  private entering(p: Sample, q: Sample, marks: Mark[]): Sign {
    const next = this.at(p.x + 1e-9 * (q.x - p.x));
    if (next.sign !== undefined) return this.changes(next, q, marks);
    // a value right there and nowhere around it
    if (!isDefined(this.at(q.x - 1e-9 * (q.x - p.x)))) return undefined;
    const { x, inside } = this.edge(q, p, isDefined);
    const inner: Mark[] = [];
    const after = this.changes(inside, q, inner);
    marks.push({ ...this.border(x, inside, q), after }, ...inner);
    return undefined;
  }

  private leaving(p: Sample, q: Sample, marks: Mark[]): Sign {
    const last = this.at(q.x - 1e-9 * (q.x - p.x));
    if (last.sign !== undefined) return this.changes(p, last, marks);
    if (!isDefined(this.at(p.x + 1e-9 * (q.x - p.x)))) return undefined;
    const { x, inside } = this.edge(p, q, isDefined);
    const after = this.changes(p, inside, marks);
    marks.push({ ...this.border(x, inside, p), after: undefined });
    return after;
  }

  private fromZero(p: Sample, q: Sample, marks: Mark[]): Sign {
    if (p.isFlat) {
      const { x, outside } = this.edge(p, q, isEqual);
      const inner: Mark[] = [];
      const after = this.changes(outside, q, inner);
      marks.push({ ...this.stopAt(x), after }, ...inner);
      return 0;
    }
    const next = this.at(p.x + 1e-3 * (q.x - p.x));
    return next.sign && next.sign !== q.sign ? this.changes(next, q, marks) : q.sign;
  }

  private toZero(p: Sample, q: Sample, marks: Mark[]): Sign {
    if (q.isFlat) {
      const { x, outside } = this.edge(q, p, isEqual);
      const after = this.changes(p, outside, marks);
      marks.push({ ...this.stopAt(x), after: 0 });
      return after;
    }
    const last = this.at(q.x - 1e-3 * (q.x - p.x));
    return last.sign && last.sign !== p.sign ? this.changes(p, last, marks) : p.sign;
  }

  /** From one side of zero to the other: through zero, or with a jump. */
  private crossing(p: Sample, q: Sample, marks: Mark[]): Sign {
    const { l, r, hole } = this.narrow(p, q);
    if (hole) {
      const after = this.changes(l, hole, marks);
      const inner: Mark[] = [];
      marks.push({ x: hole.x, sign: undefined, after: this.changes(hole, r, inner) }, ...inner);
      return after;
    }
    const left = Math.max(Math.abs(l.gap), Math.abs(r.gap));
    const around = [p, q].map((s) => Math.abs(s.gap)).filter((gap) => gap < 1e100);
    const near = 1e-5 * Math.max(Math.abs(l.x), q.x - p.x);
    const isZero =
      left <= 1e-10 * Math.max(l.size, r.size, ...around) ||
      left <= 0.01 * Math.abs(this.at(Math.min(q.x, r.x + near), 0).gap);
    const closest = Math.abs(l.gap) < Math.abs(r.gap) ? l : r;
    const stop = isZero
      ? { x: this.snapped(closest, ROUGH).x, sign: 0 as const }
      : this.stopAt(this.edge(p, q, (s) => s.sign === p.sign).x);
    marks.push({ ...stop, after: q.sign });
    return p.sign;
  }

  /**
   * Closes in on a change of sign: a curve through the last three points where that works, halves
   * where it does not (Chandrupatla's method).
   */
  private narrow(p: Sample, q: Sample): { l: Sample; r: Sample; hole?: Sample } {
    let [now, other, last] = [q, p, p];
    let t = 0.5;
    const ordered = (): { l: Sample; r: Sample } =>
      now.x < other.x ? { l: now, r: other } : { l: other, r: now };
    for (let i = 0; i < 150; i++) {
      const x = now.x + t * (other.x - now.x);
      if (x === now.x || x === other.x) break;
      const next = this.at(x, 0);
      if (next.sign === undefined) return { ...ordered(), hole: next };
      if (next.sign === 0) return { l: next, r: next };
      if (next.sign === now.sign) last = now;
      else [last, other] = [other, now];
      now = next;
      const width = Math.abs(other.x - now.x);
      const least = (2.3e-16 * Math.max(Math.abs(now.x), Math.abs(other.x))) / width;
      if (least > 0.5) break;
      const xi = (now.x - other.x) / (last.x - other.x);
      const phi = (now.gap - other.gap) / (last.gap - other.gap);
      const isSmooth = phi ** 2 < xi && (1 - phi) ** 2 < 1 - xi;
      const [f1, f2, f3] = [now.gap, other.gap, last.gap];
      t = isSmooth
        ? (f1 / (f2 - f1)) * (f3 / (f2 - f3)) +
          (((last.x - now.x) / (other.x - now.x)) * (f1 / (f3 - f1)) * f2) / (f3 - f2)
        : 0.5;
      t = Math.min(1 - least, Math.max(least, Number.isFinite(t) ? t : 0.5));
    }
    return ordered();
  }

  /** Where a yes turns into a no. */
  private edge(yes: Sample, no: Sample, is: (s: Sample) => boolean): Edge {
    // most of the time one of the two is the very place, such as the 0 in √x
    const step = 1e-9 * (no.x - yes.x);
    const first = this.at(yes.x + step);
    if (!is(first)) return { x: yes.x, inside: yes, outside: first };
    const last = this.at(no.x - step);
    if (is(last)) return { x: no.x, inside: last, outside: no };
    let [inside, outside] = [first, last];
    for (let i = 0; i < 80; i++) {
      const x = (inside.x + outside.x) / 2;
      const size = Math.max(Math.abs(inside.x), Math.abs(outside.x));
      if (Math.abs(inside.x - outside.x) <= 4e-16 * size) break;
      if (x === inside.x || x === outside.x) break;
      const s = this.at(x);
      if (is(s)) inside = s;
      else outside = s;
    }
    const room = Math.abs(inside.x - outside.x) + 10 * this.tolerance * Math.abs(inside.x);
    return { x: shortest(inside.x, room), inside, outside };
  }

  private readonly stopAt = (x: number): Stop => ({ x, sign: this.at(x).sign });

  /**
   * Where the values begin or end. No decimal is exactly √2, so whether √(x² - 2) still has a value
   * there cannot be tried. But it does settle on one on the way there, which ln(x² - 2) does not.
   */
  private border(x: number, inside: Sample, far: Sample): Stop {
    if (x !== inside.x || x === Number(x.toPrecision(7))) return this.stopAt(x);
    const [a, b, c] = [1e-3, 1e-6, 1e-9].map((part) => this.at(x + part * (far.x - x), 0).gap);
    if (!(Math.abs(c - b) <= 0.5 * Math.abs(b - a) + 1e-9 * Math.abs(b))) return { x, sign: undefined };
    return { x, sign: Math.abs(inside.gap) <= 1e-6 * Math.abs(far.gap) ? 0 : inside.sign };
  }

  /** 1.2999999999 is 1.3 when that fits at least as well, and 6.28318530 is 2π. */
  private snapped(s: Sample, room: number): Sample {
    const reach = room * Math.abs(s.x);
    const turns = (12 * s.x) / Math.PI;
    const tries = [shortest(s.x, reach), (Math.round(turns) * Math.PI) / 12];
    for (const x of tries) {
      if (x === s.x || Math.abs(x - s.x) > reach) continue;
      const there = this.at(x, 0);
      if (Math.abs(there.gap) <= 4 * Math.abs(s.gap) + 2e-16 * there.size) return there;
    }
    return s;
  }
}

const isDefined = (s: Sample): boolean => s.sign !== undefined;
const isEqual = (s: Sample): boolean => s.sign === 0;
/** Of two places that came out equal, the one where it is more so. */
const flatter = (a: Sample, b: Sample): Sample => {
  const [p, q] = [a, b].map((s) => Math.abs(s.gap) / (s.size || 1));
  return p < q || (p === q && Math.abs(a.x) <= Math.abs(b.x)) ? a : b;
};

/** A short number that is no farther away than `room`, if there is one. */
function shortest(x: number, room: number): number {
  for (let digits = 1; digits <= 7; digits++) {
    const short = Number(x.toPrecision(digits));
    if (Math.abs(short - x) <= room) return short;
  }
  return x;
}

// -------------------------------------------------------------------- where to look

/** Between -10 and 10 nothing wider than about 0.2 is missed. */
export const DENSE = 10;
const ENOUGH_ROUGH = 6;

/** The most telling places first, in case there is no time for all of them. */
const PLACES: readonly number[] = (() => {
  const next = randomFrom('places');
  const both = (x: number): number[] => [x, -x];
  const wholes = [0, ...Array.from({ length: DENSE }, (_, i) => i + 1).flatMap(both)];
  const quarters = Array.from({ length: 4 * DENSE }, (_, i) => (i + 1) / 4).flatMap(both);
  // no pattern, or waves could hide in it
  const others = Array.from({ length: 8 * DENSE }, (_, i) => i / 4 - DENSE + 0.09 + 0.08 * next());
  const far = Array.from({ length: 26 }, (_, i) => DENSE * 1.557 ** (i + 1)).flatMap(both);
  const tiny = Array.from({ length: 16 }, (_, i) => 0.1 / 10 ** (i / 2)).flatMap(both);
  return [...new Set([0.5, -0.5, ...wholes, ...others, ...quarters, 100, -100, ...far, ...tiny])];
})();

const isNext = (x: number, c: number): boolean => Math.abs(x - c) <= 1e-9 * Math.max(1, Math.abs(c));

/** A place between every two known ones, and one on either side of them all. */
function around(known: readonly number[]): number[] {
  if (!known.length) return [];
  const first = known[0];
  const last = known[known.length - 1];
  const inner = known.slice(1).map((x, i) => (x + known[i]) / 2);
  return [first - Math.max(1, Math.abs(first)), ...inner, last + Math.max(1, Math.abs(last))];
}
