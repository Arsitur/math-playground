/**
 * Where along the number line one side is below the other, where the two are equal, and where they
 * have no value.
 *
 * It is tried at a few hundred places, close together where people usually look and farther and
 * farther apart outside. Wherever two neighbours differ, the place where it changes is tracked down.
 */

import { randomFrom } from '../cas/sample';
import { distance, signOf, type Outcome, type Sign } from './claim';

export interface Stop {
  readonly x: number;
  /** What it is right there. */
  readonly sign: Sign;
}

export interface Course {
  /** The places it was tried at first, the most telling ones in front. No sign where that is in doubt. */
  readonly tried: readonly Stop[];
  /** Every place where something changes, from left to right. */
  readonly stops: readonly Stop[];
  /** Before the first stop, between every two, after the last one. */
  readonly between: readonly Sign[];
  /** There was no time to find out where exactly it changes. */
  readonly isVague: boolean;
  /** Where it changes there are places nobody can tell anything about. */
  readonly isRough: boolean;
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
  /** Whether areas, limits or endless sums are a part of it. Those take long, and are not exact. */
  readonly isApproached: () => boolean;
  /** Whether it is known how much of a gap may be rounding. */
  readonly isMeasured: boolean;
  /** Whether so many separate pieces are too many to say where each of them begins and ends. */
  readonly isTooMany: (signs: readonly Sign[]) => boolean;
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
  /** How much of the gap may be rounding. */
  readonly rest?: number;
  /** There is nothing else left of it. */
  readonly isLost?: boolean;
  /** Part of a whole stretch where the two are equal. */
  readonly isFlat?: boolean;
  /** Nobody could tell what it is there. */
  readonly isUnknown?: boolean;
}
/** Where something changes, and the closest places on either side that were looked at. */
interface Edge {
  readonly x: number;
  readonly inside: Sample;
  readonly outside: Sample;
}
/** Where a stretch ends on which the two are equal, and a place behind it. */
type End = Pick<Edge, 'x' | 'outside'>;
/** `sign` at `x`, and `after` right behind it. */
interface Mark extends Stop {
  readonly after: Sign;
}

class Walk {
  /** Neither side is known to the last digits. */
  private isLoose = false;
  private isVague = false;
  private isRough = false;
  private isShort = false;
  /** Of the stretches on which the two are equal, by the last place on them. */
  private readonly ends = new Map<number, End>();

  constructor(
    private readonly run: (x: number) => Outcome,
    private readonly look: Look
  ) {}

  course(): Course {
    const first = this.samples();
    const samples = this.settled(this.withDips([...first].sort(fromLeft)));
    const signs = new Map(samples.map(({ x, sign }) => [x, sign]));
    const tried = first.map(({ x, sign }) => ({ x, sign: signs.get(x) === sign ? sign : undefined }));
    if (!samples.length) {
      return { tried, stops: [], between: [undefined], isVague: true, isRough: true, isShort: true };
    }
    // to find each end takes many more tries
    if (this.look.isApproached() && this.look.isTooMany(samples.filter(isWide).map(({ sign }) => sign))) {
      this.isVague = true;
    }
    const marks: Mark[][] = [];
    const nearest = samples.map((p, i) => ({ p, i })).sort((a, b) => Math.abs(a.p.x) - Math.abs(b.p.x));
    // in case there is no time for all of them
    for (const { p, i } of nearest) {
      const inner: Mark[] = [];
      const q = samples[i + 1];
      const after = q ? this.changes(p, q, inner) : p.sign;
      marks[i] = [{ x: p.x, sign: p.sign, after }, ...inner];
    }
    const stops: Stop[] = [];
    const between = [samples[0].sign];
    for (const { x, sign, after } of marks.flat()) {
      const before = between[between.length - 1];
      if (sign === before && after === before) continue;
      stops.push({ x, sign });
      between.push(after);
    }
    const { isRough, isShort } = this;
    // a handful of places says nothing about the ones between them
    const isVague = this.isVague || (isShort && first.length < CLOSEST);
    return { tried, stops, between, isVague, isRough, isShort };
  }

  /** How close the two have to be at `x`, relative to their size, to be the same number. */
  private roomAt(x: number): number {
    if (!this.isLoose) return EXACT;
    const size = Math.abs(x);
    // 1 + x has lost most digits of a tiny x
    const lost = size && (8 * Number.EPSILON) / size;
    return Math.max(lost, Math.min(ROUGHER, ROUGH / Math.min(1, size)));
  }

  private at(x: number, tolerance = this.roomAt(x)): Sample {
    const { gap, size, rest, beyond, isUnknown, isLost } = this.run(x);
    if (beyond) {
      // next to 1/0 there are ordinary numbers, next to e^1000 there are not
      const next = this.run(x + 1e-6 * Math.max(1, Math.abs(x)));
      if (next.beyond === beyond) return { x, gap: beyond * Number.MAX_VALUE, size: 0, sign: beyond };
    }
    const sign = signOf({ gap, size, rest }, tolerance);
    const isSmall = sign && tolerance > 0 && Math.abs(gap) <= 1e-3 * size && !this.look.isMeasured;
    return { x, gap, size, rest, sign: isSmall && this.isRounding(x) ? 0 : sign, isUnknown, isLost };
  }

  /** What it is with this many times as much room for rounding. */
  private roughly(s: Sample, times: number): Sign {
    return signOf({ ...s, rest: times * (s.rest ?? 0) }, times * this.roomAt(s.x));
  }

  /** Next to a pole the last digit of x itself makes more of a difference than the gap there is. */
  private isRounding(x: number): boolean {
    const [here, next] = [this.run(x), this.run(x * (1 + 4 * Number.EPSILON))];
    const moved = [distance(here.left, next.left), distance(here.right, next.right)];
    return moved.some((by) => by !== null && by >= Math.abs(here.gap));
  }

  /** Whether there is no more time for something that takes long. */
  private isLate(): boolean {
    if (this.isVague || !this.look.isApproached()) return this.isVague;
    return (this.isVague = this.look.isPast(1));
  }

  // ---------------------------------------------------------------- looking around

  /** The most telling places first. */
  private samples(): Sample[] {
    const { equal, isPast } = this.look;
    const out = new Map<number, Sample>();
    for (const x of equal) out.set(x, { ...this.at(x), gap: 0, sign: 0 });
    for (const x of [...around(equal), ...PLACES]) {
      // far away an area takes much longer, and says less. Right next to 0 it has no digits left
      const isApproached = this.look.isApproached();
      if (isPast(isApproached && Math.abs(x) > FAR ? 0.2 : 0.5)) {
        this.isShort = true;
        break;
      }
      if (isApproached && x && Math.abs(x) < 1 / FAR) continue;
      if (out.has(x) || equal.some((c) => isNext(x, c))) continue;
      const there = this.at(x);
      if (there.isUnknown) this.isShort = true;
      else if (!there.isLost) out.set(x, there);
    }
    if (this.look.isMeasured) return [...out.values()];
    const all = withZeros([...out.values()]);
    // differences that never quite vanish are rounding, and then a smaller one means nothing
    const rough = all.filter(({ gap, size, sign }) => sign && Math.abs(gap) <= ROUGH * size);
    if (rough.length < ENOUGH_ROUGH && !this.look.isApproached()) return all;
    this.isLoose = true;
    const signAt = (s: Sample, isGenerous: boolean): Sign =>
      signOf(s, isGenerous && Math.abs(s.x) > FAR ? ROUGHER : this.roomAt(s.x));
    const isSame = all.every((s) => !signAt(s, true));
    return all.map((s) => ({ ...s, sign: signAt(s, isSame) }));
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
      // on level ground only rounding goes up and down
      const isLevel = (s?: Sample): boolean => !!s && Math.abs(Math.abs(s.gap) - low) <= 1e-9 * low;
      if ((isLevel(a) && isLevel(samples[i - 2] ?? b)) || (isLevel(b) && isLevel(samples[i + 2] ?? a))) continue;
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
      if (j > i && this.isStretch(out, i, j)) {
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

  /** Whether the two are equal all the way from the i-th place to the j-th. */
  private isStretch(samples: readonly Sample[], i: number, j: number): boolean {
    const from = i > 0 ? this.endOf(samples[i], samples.slice(0, i).reverse()) : undefined;
    const to = j + 1 < samples.length ? this.endOf(samples[j], samples.slice(j + 1)) : undefined;
    if (from === null || to === null) return false;
    // everything close to the 0 of x^4 + 1 = 1 is one place
    if (from && to && !(to.x - from.x > 0.5 * (samples[j].x - samples[i].x))) return false;
    if (from) this.ends.set(samples[i].x, from);
    if (to) this.ends.set(samples[j].x, to);
    return true;
  }

  /**
   * Where a stretch ends on which the two are equal, looking at the places beyond the `last` one on
   * it. Close to the end a difference is too small to be told from none, but how fast it shrinks on
   * the way there shows where it began. In tanh x = 1 it never does: null.
   */
  private endOf(last: Sample, beyond: readonly Sample[]): End | null {
    const isOff = (s: Sample, times: number): boolean => this.roughly(s, times) !== 0;
    const straight = this.straightEnd(beyond.filter((s) => isOff(s, 100)));
    if (straight) return straight;
    const edges: Edge[] = [];
    for (const factor of [1, 32, 1024]) {
      const k = beyond.findIndex((s) => isOff(s, factor));
      if (k < 0) return null;
      edges.push(this.edge(beyond[k - 1] ?? last, beyond[k], (s) => !isOff(s, factor)));
    }
    const { outside } = edges[0];
    // e^(-x) is not zero for large x, there only are no numbers that small
    if (outside.size > 0 && outside.size < 1e-290) return null;
    const [a, b, c] = edges.map(({ x }) => x);
    if (Math.abs(a - c) <= 1e-9 * Math.abs(a)) return { x: a, outside };
    // the digits only run out next to a pole, and beyond that there is nothing
    const nothing = edges[2].outside;
    if (nothing.sign === undefined) return { x: tidy(c, Math.abs(a - c)), outside: nothing };
    const shrinks = (a - b) / (b - c);
    if (!(shrinks < 0.7)) return null;
    const x = a + ((a - b) * shrinks) / (1 - shrinks);
    return { x: tidy(x, Math.abs(a - x)), outside };
  }

  /** The same with only a few tries, when the difference grows in proportion to the way from the end. */
  private straightEnd([near, far]: readonly Sample[]): End | null {
    if (!this.look.isApproached()) return null;
    let isStraight = false;
    for (let i = 0; i < 9 && near?.sign && near.sign === far?.sign && !this.isLate(); i++) {
      const x = near.x - (near.gap * (far.x - near.x)) / (far.gap - near.gap);
      const reach = near.x - x;
      const next = this.at(x + 0.1 * reach);
      const isNothing = Math.abs(0.1 * near.gap) <= 10 * this.roomAt(next.x) * near.size;
      if (isNothing) return isStraight ? { x: tidy(x, 0.01 * Math.abs(reach)), outside: near } : null;
      isStraight = Math.abs(next.gap - 0.1 * near.gap) <= 0.005 * Math.abs(near.gap);
      [near, far] = [next, near];
    }
    return null;
  }

  // ---------------------------------------------------------------- between two neighbours

  /** Notes every change between two places and says what it is right behind the first. */
  private changes(p: Sample, q: Sample, marks: Mark[]): Sign {
    if (p.sign === q.sign && !p.sign) {
      if (p.sign === undefined || (p.isFlat && q.isFlat)) return p.sign;
      const inside = this.at(p.x + 0.41 * (q.x - p.x));
      return inside.isUnknown ? p.sign : inside.sign;
    }
    if (p.sign === q.sign) return p.sign;
    if (this.isLate() || this.look.isPast(1)) {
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
      const { x, outside } = this.ends.get(p.x) ?? this.edge(p, q, isEqual);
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
      const { x, outside } = this.ends.get(q.x) ?? this.edge(q, p, isEqual);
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
    if (hole?.isUnknown) {
      marks.push({ ...this.stopAt(this.edge(p, q, (s) => s.sign === p.sign).x), after: q.sign });
      return p.sign;
    }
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

  /** Where a yes turns into a no. `hair`: this much further is the same place. */
  private edge(yes: Sample, no: Sample, is: (s: Sample) => boolean, hair = 0): Edge {
    // most of the time one of the two is the very place, such as the 0 in √x
    const step = 1e-9 * (no.x - yes.x);
    const first = this.at(yes.x + step);
    if (!is(first)) return { x: yes.x, inside: yes, outside: first };
    const last = this.at(no.x - step);
    if (is(last)) return { x: no.x, inside: last, outside: no };
    let [inside, outside] = [first, last];
    const isApproached = this.look.isApproached();
    const least = isApproached ? Math.max(hair, 2 * Math.abs(step)) : 0;
    for (let i = 0; i < 80 && !this.isLate(); i++) {
      const x = (inside.x + outside.x) / 2;
      const size = Math.max(Math.abs(inside.x), Math.abs(outside.x));
      if (Math.abs(inside.x - outside.x) <= (isApproached ? 1e-10 : 4e-16) * size) break;
      if (x === inside.x || x === outside.x) break;
      const s = this.at(x);
      if (s.isUnknown) return this.edgeAround(s, inside, outside, is, least);
      if (is(s)) inside = s;
      else outside = s;
    }
    const room = Math.abs(inside.x - outside.x) + 10 * (this.isLoose ? ROUGH : EXACT) * Math.abs(inside.x);
    return { x: tidy(inside.x, room + least), inside, outside };
  }

  /** The same when nobody can tell what is at `hidden`, as for the sum of sin(nx)/n next to 2π. */
  private edgeAround(hidden: Sample, inside: Sample, outside: Sample, is: (s: Sample) => boolean, hair: number): Edge {
    this.isRough = true;
    for (let i = 0; i < 5 && !this.isLate(); i++) {
      const before = this.at((inside.x + hidden.x) / 2);
      if (!before.isUnknown && !is(before)) return this.edge(inside, before, is, hair);
      if (!before.isUnknown) inside = before;
      const after = this.at((hidden.x + outside.x) / 2);
      if (!after.isUnknown && is(after)) return this.edge(after, outside, is, hair);
      if (!after.isUnknown) outside = after;
    }
    const x = tidy((inside.x + outside.x) / 2, 0.51 * Math.abs(outside.x - inside.x) + hair);
    return { x, inside, outside };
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

const fromLeft = (a: Sample, b: Sample): number => a.x - b.x;
/**
 * Where both sides are 0 at the same place, rounding is all that is left of them, and there is nothing
 * it could be compared with. But the numbers around it are much larger.
 */
function withZeros(samples: readonly Sample[]): Sample[] {
  const sorted = [...samples].sort(fromLeft);
  const zeros = sorted.filter((s, i) => {
    const around = Math.min(sorted[i - 1]?.size ?? 0, sorted[i + 1]?.size ?? 0);
    return s.sign && Math.abs(s.gap) <= EXACT * around;
  });
  return samples.map((s) => (zeros.includes(s) ? { ...s, gap: 0, sign: 0 } : s));
}
/** Not just a single place, such as a solution of an equation. */
const isWide = (s: Sample): boolean => s.sign !== 0 || !!s.isFlat;
const isDefined = (s: Sample): boolean => s.sign !== undefined;
const isEqual = (s: Sample): boolean => s.sign === 0;
/** Of two places that came out equal, the one where it is more so. */
const flatter = (a: Sample, b: Sample): Sample => {
  const [p, q] = [a, b].map((s) => Math.abs(s.gap) / (s.size || 1));
  return p < q || (p === q && Math.abs(a.x) <= Math.abs(b.x)) ? a : b;
};

/** What the end of a stretch probably is: 0, a short number or a part of a turn. */
function tidy(x: number, room: number): number {
  if (Math.abs(x) <= room) return 0;
  const short = shortest(x, room);
  const turn = (Math.round((12 * x) / Math.PI) * Math.PI) / 12;
  const isShort = short === Number(short.toPrecision(3));
  return !isShort && Math.abs(turn - x) <= room ? turn : short;
}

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
/** So many places are tried before those between the whole numbers. */
const CLOSEST = 2 * DENSE + 3;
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
  return [...new Set([0.5, -0.5, ...wholes, ...others, ...quarters, FAR, -FAR, ...tiny, ...far])];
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
