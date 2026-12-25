import type { P, Shape } from '../math/value';
import type { View, ViewOf } from '../math/world-types';
import { region } from './contour';
import { Hurry, scattered } from './hurry';
import { Frame, type Window } from './frame';

export type Span = readonly [from: number, to: number];

/** What there is to see, and how to look at it. */
export interface Fitted {
  window: Window;
  /** One unit should be as long on one axis as on the other: a circle has to look round. */
  even: boolean;
}

/** Where to look when nothing says otherwise. */
const USUAL: Span = [-5, 5];
/** Space around what is shown, as a part of its size. */
const AIR = 0.09;
/** Values that are looked at along a line. */
const SAMPLES = 256;

/** A range that grows with every number it meets. */
export class Extent {
  from = Infinity;
  to = -Infinity;

  add(...values: readonly number[]): void {
    for (const x of values) {
      if (!Number.isFinite(x)) continue;
      if (x < this.from) this.from = x;
      if (x > this.to) this.to = x;
    }
  }

  get span(): Span | undefined {
    return this.to >= this.from ? [this.from, this.to] : undefined;
  }
}

/**
 * The part of a plane that shows these views well. `known` is where the first axis runs on the
 * board, when it does; `w` and `h` are the size of the plane.
 */
export function fit(
  all: readonly View[],
  { w, h, known }: { w: number; h: number; known?: Span }
): Fitted {
  const hurry = new Hurry();
  const views = all.map((view) => hurry.around(view));
  const [x, y] = [new Extent(), new Extent()];
  let even = false;
  let isOpen = true;
  const add = (box: readonly [Span, Span] | undefined): void => {
    if (!box) return;
    isOpen = false;
    x.add(...box[0]);
    y.add(...box[1]);
  };

  // first what has a size of its own
  for (const view of views) {
    switch (view.k) {
      case 'area':
        (view.along === 'x' ? x : y).add(view.from, view.to);
        break;
      case 'ticks':
        x.add(view.axis.from, view.axis.to);
        break;
      case 'strips':
      case 'dots': {
        const { axis } = view;
        const numbers = view.k === 'strips' ? view.h : view.y;
        const [first, second] = view.along === 'x' ? [x, y] : [y, x];
        first.add(axis.from, axis.to);
        second.add(...steadyRange(numbers));
        second.add(0);
        isOpen = false;
        break;
      }
      case 'cells':
        add([
          [view.x.from, view.x.to],
          [view.y.from, view.y.to]
        ]);
        break;
      case 'trace': {
        const box = boxOfTrace(view);
        add(box);
        even ||= isRound(box);
        break;
      }
      case 'shapes':
        add(boxOfShapes(view));
        even = true;
        break;
      case 'implicit': {
        even = true;
        const box = boxOfEdge(view);
        // half of an equation says nothing about where the other half is
        if (!hurry.isOver) add(box);
        break;
      }
      case 'map':
        even = true;
        add(boxOfMap(view));
        break;
      case 'field':
      case 'height':
      case 'slopes':
        even = view.k !== 'slopes';
        break;
    }
  }

  const across = x.span ?? known ?? USUAL;
  // then what goes on forever: it fills the width there is
  const curves = views.filter((v): v is ViewOf<'curve'> => v.k === 'curve');
  for (const { f, along } of curves) {
    if (along === 'x') y.add(...heightsOf(f, x.span ? wider(across) : across));
    else x.add(...heightsOf(f, y.span ?? USUAL));
  }
  if (curves.length) isOpen = false;

  const upright = y.span ?? (isOpen ? undefined : USUAL);
  const isFixed = x.span !== undefined || known !== undefined || curves.length > 0;
  const xs = roomy(x.span ?? across, isFixed);
  if (!upright) {
    // nothing said how high: as high as it is wide
    const half = ((xs[1] - xs[0]) / w) * (h / 2);
    return { window: { x0: xs[0], x1: xs[1], y0: -half, y1: half }, even: true };
  }
  const window = { x0: xs[0], x1: xs[1], ...asY(roomy(upright, true)) };
  return { window: even ? evened(window, w, h) : window, even };
}

const asY = ([y0, y1]: Span) => ({ y0, y1 });
const wider = ([a, b]: Span): Span => [a - (b - a) * AIR, b + (b - a) * AIR];

/** With air around it. A single number gets a range of its own size. */
function roomy([from, to]: Span, isFixed: boolean): Span {
  if (!isFixed) return [from, to];
  if (to - from > 1e-9 * Math.max(Math.abs(from), Math.abs(to), 1e-6)) return wider([from, to]);
  const half = Math.max(1, Math.abs(from) * 0.5);
  return [from - half, to + half];
}

/** The same middle, and the same length of a unit on both axes: nothing gets lost. */
export function evened({ x0, x1, y0, y1 }: Window, w: number, h: number): Window {
  const unit = Math.min(w / (x1 - x0), h / (y1 - y0));
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const [dx, dy] = [w / unit / 2, h / unit / 2];
  return { x0: mx - dx, x1: mx + dx, y0: my - dy, y1: my + dy };
}

/** How low and how high a function goes, without the ends of its poles, and with the axis when it is near. */
function heightsOf(f: (u: number) => number, [from, to]: Span): Span {
  const span = steadyRange(scattered(SAMPLES + 1, (k) => f(from + ((to - from) * k) / SAMPLES)));
  return span[1] >= span[0] ? withZero(span) : [-1, 1];
}

/** 1000 + sin x is about the waves, x² is also about where it touches 0. */
export function withZero([low, high]: Span): Span {
  const reach = (high - low) * 1.5;
  return [low > 0 && low <= reach ? 0 : low, high < 0 && -high <= reach ? 0 : high];
}

/** From the lowest to the highest, unless a few of them are out of all proportion. */
export function steadyRange(values: ArrayLike<number>): Span {
  const all = Float64Array.from(values).filter(Number.isFinite).sort();
  if (!all.length) return [NaN, NaN];
  const at = (part: number) => all[Math.round(part * (all.length - 1))];
  const [low, high] = [all[0], all[all.length - 1]];
  const [near, far] = [at(0.08), at(0.92)];
  const usual = far - near || high - low;
  return [low < near - 3 * usual ? near - usual / 2 : low, high > far + 3 * usual ? far + usual / 2 : high];
}

function boxOfTrace({ f, domain: [from, to] }: ViewOf<'trace'>): [Span, Span] | undefined {
  const all = scattered(SAMPLES + 1, (k) => f(from + ((to - from) * k) / SAMPLES));
  const places = all.filter(([x, y]) => Number.isFinite(x + y));
  if (!places.length) return undefined;
  return [steadyRange(places.map(([x]) => x)), steadyRange(places.map(([, y]) => y))];
}

/** Both coordinates go about as far: more likely the path of a point than a graph. */
function isRound(box: readonly [Span, Span] | undefined): boolean {
  if (!box) return false;
  const [wide, tall] = box.map(([a, b]) => b - a);
  return wide < 4 * tall && tall < 4 * wide;
}

function boxOfMap({ m }: ViewOf<'map'>): [Span, Span] {
  const furthest = m ? Math.max(...m.d.map(Math.abs)) : 2;
  const half = Math.min(Math.max(3, 1.6 * furthest), 12);
  return [
    [-half, half],
    [-half, half]
  ];
}

/** An equation says nothing about where its solutions are, so they are looked for. */
export function boxOfEdge({ f, op, size }: ViewOf<'implicit'>): [Span, Span] | undefined {
  for (const half of [5, 1.2, 25, 120]) {
    const window = { x0: -half, x1: half, y0: -half, y1: half };
    const { edge, points } = region(f, op, new Frame(window, 160, 160), size);
    if (!edge.length && !points.length) continue;
    const [x, y] = [new Extent(), new Extent()];
    for (const path of [...edge, points]) {
      for (let k = 0; k < path.length; k += 2) {
        x.add(path[k] / 80 - 1);
        y.add(1 - path[k + 1] / 80);
      }
    }
    const isInside = Math.max(-x.from, x.to, -y.from, y.to) < 0.985;
    if (!isInside) return [[-half, half], [-half, half]];
    const scaled = ({ from, to }: Extent): Span => [from * half, to * half];
    return [scaled(x), scaled(y)];
  }
  return undefined;
}

const MOST_SHAPES = 300;

function boxOfShapes({ n, at }: ViewOf<'shapes'>): [Span, Span] | undefined {
  const [x, y] = [new Extent(), new Extent()];
  const add = (...points: readonly P[]) => {
    for (const p of points) {
      x.add(p[0]);
      y.add(p[1]);
    }
  };
  const step = Math.max(1, Math.floor(n / MOST_SHAPES));
  for (let i = 0; i < n; i += step) add(...cornersOf(at(i)));
  if (n) add(...cornersOf(at(n - 1)));
  if (!x.span || !y.span) return undefined;
  // a drawing of things says little without the place it is measured from
  const size = Math.max(x.to - x.from, y.to - y.from);
  const far = Math.max(-x.to, x.from, -y.to, y.from);
  if (size === 0 || far <= Math.max(1, 1.5 * size)) add([0, 0]);
  return [x.span, y.span];
}

/** Points that a shape reaches in every direction. */
export function cornersOf(shape: Shape): P[] {
  const around = ([cx, cy, ...up]: P, r: number): P[] => [
    [cx - r, cy - r, ...up],
    [cx + r, cy + r, ...up]
  ];
  switch (shape.k) {
    case 'point':
      return [shape.p];
    case 'label':
      return [shape.at];
    case 'segment':
    case 'line':
    case 'ray':
    case 'arrow':
    case 'brace':
      return [shape.a, shape.b];
    case 'rect':
      return [
        [shape.x, shape.y],
        [shape.x + shape.w, shape.y + shape.h]
      ];
    case 'box': {
      const [x, y, z = 0] = shape.p;
      return [shape.p, [x + shape.w, y + shape.h, z + shape.d]];
    }
    case 'polygon':
    case 'path':
      return [...shape.pts];
    case 'ring':
      return around(shape.c, Math.abs(shape.r + shape.dr));
    case 'circle':
    case 'disk':
    case 'arc':
    case 'sector':
      return around(shape.c, Math.abs(shape.r));
    case 'ball': {
      const { c, r } = shape;
      return [c.map((x) => x - r), c.map((x) => x + r)];
    }
    case 'angle':
      return [shape.a, shape.o, shape.b];
    case 'group':
      return shape.items.flatMap(cornersOf);
  }
}
