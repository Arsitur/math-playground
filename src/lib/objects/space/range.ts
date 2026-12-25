/** Which part of space shows some views well, and from where. */
import { cornersOf, Extent, steadyRange, withZero, type Span } from '../../draw/fit';
import { ticksFor } from '../../draw/ticks';
import type { View, ViewOf } from '../../math/world-types';
import { NO_THREAD } from './drape';
import { Room, type Eye, type Ranges, type V3 } from './lens';
import { finish, solid } from './solid';
import { touchingIn } from './touching';

export interface Fitted {
  range: Ranges;
  /** One unit should be as long on every axis: a ball has to look round. */
  even: boolean;
}

/** Where to look when nothing says otherwise. */
const USUAL: Span = [-3, 3];
/** Space around what is shown, as a part of its size. */
const AIR = 0.06;
/** Heights that are this much longer or shorter than the floor is wide get units of their own. */
const [TALL, LOW] = [1.6, 0.16];

export type Box = readonly [x: Span | undefined, y: Span | undefined, z: Span | undefined];

/** `known` tells where a name runs on the board, for each of the three axes. */
export function fit(views: readonly View[], known: readonly (Span | undefined)[] = []): Fitted {
  const [x, y, z] = [new Extent(), new Extent(), new Extent()];
  const add = (box: Box | undefined): void => {
    if (!box) return;
    [x, y, z].forEach((extent, k) => extent.add(...(box[k] ?? [])));
  };
  for (const view of views) add(boxOf(view));

  // what stands on one axis needs some floor on both sides of it
  const besides = ({ span }: Extent): Span => {
    const wide = span ? Math.max(1, (span[1] - span[0]) / 3) : 3;
    return [-wide, wide];
  };
  const isStanding = views.some(({ k }) => k === 'strips' || k === 'dots' || k === 'area' || k === 'curve' || k === 'ticks');
  const others = views.some((view) => boxOf(view)?.every(Boolean));
  const [across, along] = [
    x.span ?? known[0] ?? (isStanding && !others ? besides(y) : USUAL),
    y.span ?? known[1] ?? (isStanding && !others ? besides(x) : USUAL)
  ];

  // then what goes on forever: it is there over all of the floor
  const floor = [roomy(across), roomy(along)] as const;
  let isFar = false;
  for (const view of views) {
    if (view.k !== 'height') continue;
    const span = heightsOf(view.f, across, along);
    z.add(...span);
    const size = Math.max(...floor.map(([a, b]) => b - a));
    const tall = (span[1] - span[0]) / size;
    isFar ||= tall > TALL || (tall < LOW && tall > 1e-9);
  }
  // numbers next to numbers of another kind, like the pieces of a sum
  for (const view of views) {
    if (view.k !== 'cells' && view.k !== 'strips' && view.k !== 'dots') continue;
    const tall = z.span ? (z.span[1] - z.span[0]) / Math.max(...floor.map(([a, b]) => b - a)) : 1;
    isFar ||= tall > TALL || tall < LOW;
  }
  const upright = z.span ?? known[2] ?? besidesOf(floor);
  return { range: { x: tidy(floor[0]), y: tidy(floor[1]), z: tidy(roomy(upright)) }, even: !isFar };
}

/** Nothing said how high: enough to see that there is space above the floor. */
const besidesOf = (floor: readonly Span[]): Span => {
  const half = Math.max(...floor.map(([a, b]) => b - a)) / 4;
  return [-half, half];
};

/** With air around it. A single number gets a range of its own size. */
function roomy([from, to]: Span): Span {
  if (to - from > 1e-9 * Math.max(Math.abs(from), Math.abs(to), 1e-6)) {
    const air = (to - from) * AIR;
    return [from - air, to + air];
  }
  const half = Math.max(1, Math.abs(from) * 0.5);
  return [from - half, to + half];
}

/** Out to the next round numbers, but never far. */
function tidy([from, to]: Span): [number, number] {
  const { step } = ticksFor(0, 1, (to - from) / 26);
  const round = (x: number) => Number(x.toPrecision(12)) + 0;
  return [round(Math.floor(from / step + 1e-6) * step), round(Math.ceil(to / step - 1e-6) * step)];
}

/** How far something with a size of its own goes, or undefined when it is everywhere. */
export function boxOf(view: View): Box | undefined {
  switch (view.k) {
    case 'strips':
    case 'dots': {
      const { axis, along } = view;
      const [low, high] = steadyRange(view.k === 'strips' ? view.h : view.y);
      const up: Span = [Math.min(0, low), Math.max(0, high)];
      const span: Span = [axis.from, axis.to];
      return along === 'x' ? [span, undefined, up] : [undefined, span, up];
    }
    case 'area':
    case 'curve': {
      const span: Span = view.k === 'area' ? [view.from, view.to] : USUAL;
      const up = withZero(steadyRange(sampled(view.f, span)));
      return view.along === 'x' ? [span, undefined, up] : [undefined, span, up];
    }
    case 'ticks':
      return undefined;
    case 'cells': {
      const span = ({ values, step, counting }: typeof view.x): Span => {
        const [a, b] = [values[0], values[values.length - 1]];
        return [Math.min(a, b), Math.max(a, b) + (counting ? 0 : step)];
      };
      const [low, high] = steadyRange(view.h);
      return [span(view.x), span(view.y), [Math.min(0, low), Math.max(0, high)]];
    }
    case 'trace':
      return boxOfPlaces(sampled((t) => t, view.domain, 240), (t) => view.f(t));
    case 'sheet': {
      const all = Array.from({ length: 24 * 24 }, (_, k) => k);
      const at = ([a, b]: Span, part: number) => a + ((b - a) * part) / 23;
      return boxOfPlaces(all, (k) => view.f(at(view.u, k % 24), at(view.v, Math.floor(k / 24))));
    }
    case 'shapes':
      return boxOfShapes(view);
    case 'solid':
      return boxOfSolid(view);
    case 'map': {
      const furthest = view.m ? Math.max(...view.m.d.map(Math.abs)) : 2;
      const half = Math.min(Math.max(2.5, 1.5 * furthest), 12);
      const span: Span = [-half, half];
      return [span, span, view.m && view.m.rows < 3 ? undefined : span];
    }
    default:
      return undefined;
  }
}

const sampled = (f: (u: number) => number, [from, to]: Span, parts = 120): Float64Array =>
  Float64Array.from({ length: parts + 1 }, (_, k) => f(from + ((to - from) * k) / parts));

function boxOfPlaces(all: ArrayLike<number>, at: (t: number) => readonly number[]): Box | undefined {
  const places = Array.from(all, at).filter((p) => p.every(Number.isFinite));
  if (!places.length) return undefined;
  const spans = [0, 1, 2].map((k) =>
    places[0].length > k ? steadyRange(places.map((p) => p[k])) : undefined
  );
  return spans as unknown as Box;
}

const MOST_SHAPES = 300;

function boxOfShapes({ n, at }: ViewOf<'shapes'>): Box | undefined {
  const all = [new Extent(), new Extent(), new Extent()];
  const add = (points: readonly (readonly number[])[]) => {
    for (const p of points) p.forEach((x, k) => all[k]?.add(x));
  };
  const step = Math.max(1, Math.floor(n / MOST_SHAPES));
  for (let i = 0; i < n; i += step) add(cornersOf(at(i)));
  if (n) add(cornersOf(at(n - 1)));
  const spans = all.map(({ span }) => span);
  if (!spans[0] || !spans[1]) return undefined;
  // a drawing of things says little without the place it is measured from
  const known = spans.filter((s) => s !== undefined);
  const size = Math.max(...known.map(([a, b]) => b - a));
  const far = Math.max(...known.map(([a, b]) => Math.max(-b, a)));
  if (size === 0 || far <= Math.max(1, 1.5 * size)) add([known.map(() => 0)]);
  return all.map(({ span }) => span) as unknown as Box;
}

/** An equation says nothing about where its solutions are, so they are looked for. */
function boxOfSolid({ f, op }: ViewOf<'solid'>): Box | undefined {
  const parts = 20;
  let isAnywhere = false;
  for (const half of [5, 25, 1.2, 120]) {
    const all = [new Extent(), new Extent(), new Extent()];
    const at = (i: number) => half * ((2 * i) / parts - 1);
    const sign = op[0] === '>' ? -1 : 1;
    /** Below 0 is inside. */
    const row = new Float64Array(parts + 1);
    const before = new Float64Array((parts + 1) ** 2);
    for (let k = 0; k <= parts; k++) {
      for (let j = 0; j <= parts; j++) {
        let left = NaN;
        for (let i = 0; i <= parts; i++) {
          const value = sign * f(at(i), at(j), at(k));
          const cell = j * (parts + 1) + i;
          // where it changes its side between two neighbours, about where that is
          const meet = (axis: number, other: number) => {
            if (!(value < 0 !== other < 0) || Number.isNaN(value + other)) return;
            const p = [at(i), at(j), at(k)];
            p[axis] -= ((2 * half) / parts) * (value / (value - other));
            p.forEach((x, n) => all[n].add(x));
          };
          meet(0, left);
          meet(1, row[i]);
          meet(2, before[cell]);
          left = row[i] = before[cell] = value;
        }
      }
      row.fill(NaN);
    }
    const spans = all.map(({ span }) => span);
    if (!spans[0]) continue;
    isAnywhere = true;
    const isInside = spans.every((s) => s && s[0] > -0.97 * half && s[1] < 0.97 * half);
    if (isInside) return spans as unknown as Box;
  }
  return isAnywhere ? [USUAL, USUAL, USUAL] : boxOfTouching({ f, op });
}

/** The places where both sides only touch. Of a whole surface of them only that it is there is known. */
function boxOfTouching(view: Pick<ViewOf<'solid'>, 'f' | 'op'>): Box | undefined {
  for (const half of [5, 25, 1.2, 120]) {
    const span: [number, number] = [-half, half];
    const room = new Room({ x: span, y: span, z: span }, true);
    const { points, isMore } = touchingIn(view, room);
    if (isMore) return [USUAL, USUAL, USUAL];
    if (!points.length) continue;
    const all = [new Extent(), new Extent(), new Extent()];
    for (const p of points) room.numbers(p).forEach((x, k) => all[k].add(x));
    return all.map(({ span }) => span) as unknown as Box;
  }
  return undefined;
}

const PARTS = 40;

/** How low and how high a function goes over a part of the floor. */
function heightsOf(f: (x: number, y: number) => number, [x0, x1]: Span, [y0, y1]: Span): Span {
  const all: number[] = [];
  for (let j = 0; j <= PARTS; j++) {
    for (let i = 0; i <= PARTS; i++) all.push(f(x0 + ((x1 - x0) * i) / PARTS, y0 + ((y1 - y0) * j) / PARTS));
  }
  const span = steadyRange(all);
  return span[1] >= span[0] ? withZero(span) : [-1, 1];
}

/** Where a space is seen from at first: x to the right, y away and z up. */
export const USUAL_EYE: Eye = { theta: -1.05, phi: 1.15, zoom: 1 };
/** Other places to look from, for when nothing but edges can be seen from there. */
const TURNS = [-1.05, -0.65, -1.45, 0.5, -2.1];

/** From where to look at some views: a plane should not be only a line. */
export function goodEye(views: readonly View[], { range, even }: Fitted): Eye {
  const room = new Room(range, even);
  const all = views.filter((view): view is ViewOf<'solid'> => view.k === 'solid');
  if (!all.length) return USUAL_EYE;
  const skins = all.map(({ f, op }) => finish(solid({ f, op }, room, 9, [NO_THREAD, NO_THREAD, NO_THREAD], true)));
  let [best, most] = [USUAL_EYE, 0];
  for (const theta of TURNS) {
    const eye = { ...USUAL_EYE, theta };
    const back: V3 = [Math.sin(eye.phi) * Math.cos(theta), Math.sin(eye.phi) * Math.sin(theta), Math.cos(eye.phi)];
    let [sum, n] = [0, 0];
    for (const { normal } of skins) {
      for (let i = 0; i < normal.length; i += 3) {
        const up = [0, 1, 2].map((k) => normal[i + k] / room.size[k]);
        const long = Math.hypot(...up);
        if (!long) continue;
        sum += Math.abs(up[0] * back[0] + up[1] * back[1] + up[2] * back[2]) / long;
        n++;
      }
    }
    const faces = n ? sum / n : 1;
    if (faces >= 0.33) return eye;
    if (faces > most) [best, most] = [eye, faces];
  }
  return best;
}
