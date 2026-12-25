import { nameOf } from '../math/format';
import type { P, Shape, ShapeKind } from '../math/value';
import type { ViewOf } from '../math/world-types';
import { drawArrow } from './arrows';
import { on } from './colors';
import { bandsOf, courseOf, isClose, MOST_PLACES } from './course';
import type { Frame } from './frame';
import { spotsAt, type Spot as NameSpot } from './labels';
import { stroke, toPath2D } from './lines';
import { once, type Brush, type Ctx, type Near, type Picture, type Setting } from './picture';
import { isOn } from './pieces';
import type { Path } from './sample';

/** Drawing more of them than this takes too long, and nobody could count them. */
const MOST = { point: 6000, other: 700 };
/** Pieces thinner than this many pixels run together. */
const APART = 3.5;
/** Points closer than this to the next one are drawn as a line. */
const CLOSE = 5;
/** The font of the board, and the one its formulas are set in for the Greek letters it lacks. */
const TEXT = '"CMU Serif", KaTeX_Main, Georgia, serif';
const NAMES = 'KaTeX_Math, "CMU Serif", Georgia, serif';
/** For numbers and words, or for the names of quantities. */
export const fontOf = (size: number, italic = false): string =>
  italic ? `italic ${size}px ${NAMES}` : `${size}px ${TEXT}`;

/** The name of a quantity looks like in a formula: `x`, `dx`, `theta`. Everything else is words. */
export function labelOf(text: string): { text: string; italic: boolean } {
  const name = nameOf(text).text;
  return /^d{0,2}\p{L}[₀-₉]*$/u.test(name) ? { text: name, italic: true } : { text, italic: false };
}

/** One shape, or many that make up something larger. */
export function shapes(view: ViewOf<'shapes'>, setting: Setting): Picture {
  const { frame, names, name, as } = setting;
  const { n, at, axes } = view;
  const course = as === undefined || as === 'line' ? courseOf(view) : null;
  if (course) {
    const places = course.map(([x, y]) => [frame.x(x), frame.y(y)]);
    if (as === 'line' || isClose(places, CLOSE)) return joined(view, course, places, setting);
  }
  const step = Math.max(1, Math.ceil(n / (n && at(0).k === 'point' ? MOST.point : MOST.other)));
  const all: { shape: Shape; i: number }[] = [];
  for (let i = 0; i < n; i += step) {
    for (const shape of partsOf(at(i))) all.push({ shape: turned(shape, as), i });
  }
  const isMany = n > 1;
  const color = (b: Brush, i: number) => (isMany ? on(b.ramp, i / (n - 1)) : b.color);
  const says = memberOf(axes);
  return {
    fill(ctx, b) {
      for (const { shape, i } of all) {
        const outline = areaOf(shape, frame);
        if (!outline) continue;
        const thin = thinnest(shape, frame) * step;
        ctx.fillStyle = color(b, i);
        // pieces of something cover what is behind them, a shape of its own lets it show
        ctx.globalAlpha = b.opacity * (!isMany ? 0.3 : thin < APART ? 1 : 0.88);
        ctx.fill(outline, 'evenodd');
        if (!isMany) continue;
        // apart: a line of paper between them. Too thin for that: no gap at all
        ctx.strokeStyle = thin >= APART ? b.colors.paper : color(b, i);
        ctx.lineWidth = thin >= APART ? Math.min(1.25, thin * 0.14) : Math.max(0.5, step > 1 ? thin : 0.5);
        ctx.stroke(outline);
      }
      ctx.globalAlpha = 1;
    },
    line(ctx, b) {
      for (const { shape, i } of all) {
        if (isMany && coversArea(shape)) continue;
        ctx.globalAlpha = b.opacity;
        ctx.strokeStyle = ctx.fillStyle = color(b, i);
        paintLine(ctx, shape, frame, b, n);
      }
      ctx.globalAlpha = 1;
    },
    near(x, y) {
      let best: Near | null = null;
      for (const { shape, i } of all) {
        const p = middle(shape);
        if (!p) continue;
        const [px, py] = [frame.x(p[0]), frame.y(p[1])];
        const off = Math.hypot(px - x, py - y);
        if (!(off < (best?.off ?? Infinity))) continue;
        const isPoint = shape.k === 'point' || shape.k === 'arrow';
        best = { x: px, y: py, off, says: [...says(i), ...(isPoint ? coordinates(p, names) : [])] };
      }
      return best?.says.length ? best : null;
    },
    ...(name !== undefined && all.length === 1 && { spots: spotsOf(all[0].shape, frame) })
  };
}

/** Which one of many it is: `n = 12`. */
const memberOf =
  (axes: ViewOf<'shapes'>['axes']) =>
  (i: number): Near['says'] => {
    const last = axes.at(-1);
    if (axes.length !== 1 || !last || i >= last.values.length) return [];
    return [[last.name, last.values[i]]];
  };

/** Points that come one after the other, as the way that leads through them. */
function joined(
  { axes }: ViewOf<'shapes'>,
  course: readonly P[],
  places: readonly (readonly number[])[],
  { names }: Setting
): Picture {
  const n = places.length;
  const step = Math.max(1, Math.ceil(n / MOST_PLACES));
  const says = memberOf(axes);
  const bands = once(() =>
    bandsOf(n).map(({ from, to, share }) => {
      const paths: Path[] = [];
      let path: Path | null = null;
      for (let i = from; i <= to; i = i < to ? Math.min(to, i + step) : i + 1) {
        const [x, y] = places[i];
        if (!Number.isFinite(x + y)) path = null;
        else if (path) path.push(x, y);
        else paths.push((path = [x, y]));
      }
      return { line: toPath2D(paths), share };
    })
  );
  return {
    line(ctx, b) {
      for (const { line, share } of bands()) stroke(ctx, line, { ...b, color: on(b.ramp, share) });
    },
    near(x, y) {
      let [best, off] = [-1, Infinity];
      places.forEach(([px, py], i) => {
        const far = Math.hypot(px - x, py - y);
        if (far < off) [best, off] = [i, far];
      });
      if (best < 0) return null;
      const [px, py] = places[best];
      return { x: px, y: py, off, says: [...says(best), ...coordinates(course[best], names)] };
    }
  };
}

/** Where the name of a point or an arrow can stand: next to its tip. */
function spotsOf(shape: Shape, frame: Frame): NameSpot[] {
  if (shape.k !== 'point' && shape.k !== 'arrow') return [];
  const tip = shape.k === 'point' ? shape.p : shape.b;
  const from = shape.k === 'point' ? [tip[0] - 1, tip[1] - 1] : shape.a;
  const [x, y] = [frame.x(tip[0]), frame.y(tip[1])];
  if (!isOn(frame, x, y, 0)) return [];
  return spotsAt(x, y, tip[0] - from[0], from[1] - tip[1]);
}

/** The same vector as an arrow from the origin, or as the point where it ends. */
export function turned(shape: Shape, as: Setting['as']): Shape {
  if (as === 'arrow' && shape.k === 'point') {
    return { t: 'shape', k: 'arrow', a: shape.p.map(() => 0), b: shape.p };
  }
  const isVector = shape.k === 'arrow' && shape.a.every((u) => u === 0);
  return as === 'point' && isVector ? { t: 'shape', k: 'point', p: shape.b } : shape;
}

const coordinates = ([x, y]: P, [first, second]: Setting['names']): Near['says'] => [
  [first, x],
  [second, y]
];

/** What a shape is made of, without groups. */
export const partsOf = (shape: Shape): Shape[] =>
  shape.k === 'group' ? shape.items.flatMap(partsOf) : [shape];

/** What it is about, when it is about one place. */
function middle(shape: Shape): P | null {
  switch (shape.k) {
    case 'point':
      return shape.p;
    case 'arrow':
      return shape.b;
    case 'rect':
      return [shape.x + shape.w / 2, shape.y + shape.h / 2];
    case 'circle':
    case 'disk':
      return shape.c;
    default:
      return null;
  }
}

/** The smallest side of a piece, on screen. */
function thinnest(shape: Shape, { kx, ky }: Frame): number {
  switch (shape.k) {
    case 'rect':
      return Math.min(Math.abs(shape.w) * kx, Math.abs(shape.h) * ky);
    case 'ring':
      return Math.abs(shape.dr) * Math.min(kx, ky);
    case 'disk':
      return 2 * Math.abs(shape.r) * Math.min(kx, ky);
    case 'sector':
      return Math.abs(shape.r * (shape.to - shape.from)) * Math.min(kx, ky);
    default:
      return Infinity;
  }
}

const FLAT_SHAPES: readonly ShapeKind[] = ['rect', 'box', 'polygon', 'disk', 'ball', 'ring', 'sector'];
const coversArea = (shape: Shape): boolean => FLAT_SHAPES.includes(shape.k);

/** The outline of something that covers an area. */
function areaOf(shape: Shape, frame: Frame): Path2D | undefined {
  if (!coversArea(shape)) return undefined;
  const { kx, ky } = frame;
  const path = new Path2D();
  const at = (p: P): [number, number] => [frame.x(p[0]), frame.y(p[1])];
  const round = ([cx, cy]: P, r: number) => {
    path.moveTo(frame.x(cx) + Math.abs(r) * kx, frame.y(cy));
    path.ellipse(frame.x(cx), frame.y(cy), Math.abs(r) * kx, Math.abs(r) * ky, 0, 0, 2 * Math.PI);
  };
  switch (shape.k) {
    case 'rect':
    case 'box': {
      const [x, y] = shape.k === 'box' ? shape.p : [shape.x, shape.y];
      path.rect(frame.x(x), frame.y(y), shape.w * kx, -shape.h * ky);
      return path;
    }
    case 'polygon':
      shape.pts.forEach((p, k) => (k ? path.lineTo(...at(p)) : path.moveTo(...at(p))));
      path.closePath();
      return path;
    case 'disk':
    case 'ball':
      round(shape.c, shape.r);
      return path;
    case 'ring':
      round(shape.c, shape.r);
      round(shape.c, shape.r + shape.dr);
      return path;
    case 'sector': {
      const [x, y] = at(shape.c);
      path.moveTo(x, y);
      path.ellipse(x, y, shape.r * kx, shape.r * ky, 0, -shape.from, -shape.to, shape.to > shape.from);
      path.closePath();
      return path;
    }
    default:
      return path;
  }
}

function paintLine(ctx: Ctx, shape: Shape, frame: Frame, b: Brush, n: number): void {
  const at = (p: P): [number, number] => [frame.x(p[0]), frame.y(p[1])];
  ctx.lineWidth = b.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (shape.k) {
    case 'point': {
      const size = Math.max(1.4, 1.9 * b.width - 0.55 * b.width * Math.log10(n));
      const [x, y] = at(shape.p);
      if (!isOn(frame, x, y, size)) return;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, 2 * Math.PI);
      ctx.fill();
      return;
    }
    case 'segment':
    case 'line':
    case 'ray': {
      const [a, z] = [at(shape.a), at(shape.b)];
      const long = Math.hypot(z[0] - a[0], z[1] - a[1]);
      // far enough to leave the picture
      const more = shape.k === 'segment' || !long ? 0 : (frame.w + frame.h + Math.hypot(...a) + Math.hypot(...z)) / long;
      const [dx, dy] = [(z[0] - a[0]) * more, (z[1] - a[1]) * more];
      const back = shape.k === 'line' ? 1 : 0;
      ctx.beginPath();
      ctx.moveTo(a[0] - dx * back, a[1] - dy * back);
      ctx.lineTo(z[0] + dx, z[1] + dy);
      ctx.stroke();
      return;
    }
    case 'arrow':
      drawArrow(ctx, at(shape.a), at(shape.b), b.width * 1.15);
      return;
    case 'path':
      ctx.beginPath();
      shape.pts.forEach((p, k) => (k ? ctx.lineTo(...at(p)) : ctx.moveTo(...at(p))));
      ctx.stroke();
      return;
    case 'circle':
    case 'arc': {
      const { kx, ky } = frame;
      const [from, to] = shape.k === 'arc' ? [shape.from, shape.to] : [0, 2 * Math.PI];
      ctx.beginPath();
      ctx.ellipse(...at(shape.c), Math.abs(shape.r) * kx, Math.abs(shape.r) * ky, 0, -from, -to, to > from);
      ctx.stroke();
      return;
    }
    case 'angle':
      paintAngle(ctx, at(shape.a), at(shape.o), at(shape.b), b);
      return;
    case 'label': {
      const { text, italic } = labelOf(shape.text);
      paintText(ctx, text, ...at(shape.at), b, { size: italic ? 19 : 17, italic });
      return;
    }
    case 'brace':
      paintBrace(ctx, at(shape.a), at(shape.b), shape.text, b);
      return;
    case 'group':
      return;
    default:
      ctx.stroke(areaOf(shape, frame)!);
  }
}

type Spot = [x: number, y: number];

function paintAngle(ctx: Ctx, a: Spot, o: Spot, z: Spot, b: Brush): void {
  const [from, to] = [a, z].map(([x, y]) => Math.atan2(y - o[1], x - o[0]));
  const short = Math.min(...[a, z].map(([x, y]) => Math.hypot(x - o[0], y - o[1])));
  const r = Math.min(26, short * 0.45);
  let turn = to - from;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  ctx.lineWidth = b.width * 0.75;
  ctx.beginPath();
  if (Math.abs(Math.abs(turn) - Math.PI / 2) < 1e-3) {
    const side = r * 0.62;
    const [ax, ay] = [Math.cos(from) * side, Math.sin(from) * side];
    const [zx, zy] = [Math.cos(to) * side, Math.sin(to) * side];
    ctx.moveTo(o[0] + ax, o[1] + ay);
    ctx.lineTo(o[0] + ax + zx, o[1] + ay + zy);
    ctx.lineTo(o[0] + zx, o[1] + zy);
    ctx.stroke();
    return;
  }
  ctx.arc(o[0], o[1], r, from, from + turn, turn < 0);
  ctx.stroke();
  ctx.lineTo(...o);
  ctx.globalAlpha *= 0.22;
  ctx.fill();
}

/** Text with a rim of paper around it, so that it can be read on top of anything. */
export function paintText(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  { colors, color }: Pick<Brush, 'colors' | 'color'>,
  { size = 17, italic = false, align = 'center' as CanvasTextAlign } = {}
): void {
  ctx.font = fontOf(size, italic);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.26;
  ctx.strokeStyle = colors.paper;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  if (text.includes(MINUS)) paintMinus(ctx, text, x, y, size);
}

const MINUS = '−';

/**
 * The minus sign of the font is so thin that it fades away between two rows of pixels, and then
 * -4 reads like 4. Here it is drawn over once more, on whole pixels.
 */
function paintMinus(ctx: Ctx, text: string, x: number, y: number, size: number): void {
  const { width } = ctx.measureText(text);
  const left = ctx.textAlign === 'center' ? x - width / 2 : ctx.textAlign === 'right' ? x - width : x;
  const align = ctx.textAlign;
  ctx.textAlign = 'left';
  const sign = ctx.measureText(MINUS);
  const { a, d, f } = ctx.getTransform();
  const deep = Math.max(1, Math.round(0.055 * size * d));
  const middle = (y + (sign.actualBoundingBoxDescent - sign.actualBoundingBoxAscent) / 2) * d + f;
  const top = Math.round(middle - deep / 2);
  for (let k = text.indexOf(MINUS); k >= 0; k = text.indexOf(MINUS, k + 1)) {
    const from = left + ctx.measureText(text.slice(0, k)).width - sign.actualBoundingBoxLeft;
    const wide = sign.actualBoundingBoxLeft + sign.actualBoundingBoxRight;
    ctx.fillRect(from + 0.25 / a, (top - f) / d, wide - 0.5 / a, deep / d);
  }
  ctx.textAlign = align;
}

/** A curly brace on the left of the way from `a` to `b`, with its text behind it. */
function paintBrace(ctx: Ctx, a: Spot, z: Spot, text: string, b: Brush): void {
  const long = Math.hypot(z[0] - a[0], z[1] - a[1]);
  if (!(long > 0)) return;
  const [ux, uy] = [(z[0] - a[0]) / long, (z[1] - a[1]) / long];
  const deep = Math.min(11, long * 0.28);
  const gap = 4;
  /** `s` along the way, `t` away from it. */
  const at = (s: number, t: number): Spot => [
    a[0] + ux * s + uy * (t + gap),
    a[1] + uy * s - ux * (t + gap)
  ];
  const [half, r] = [long / 2, Math.min(deep, long / 4)];
  ctx.lineWidth = Math.max(1.25, b.width * 0.75);
  ctx.beginPath();
  ctx.moveTo(...at(0, 0));
  ctx.quadraticCurveTo(...at(0, deep / 2), ...at(r, deep / 2));
  ctx.lineTo(...at(half - r, deep / 2));
  ctx.quadraticCurveTo(...at(half, deep / 2), ...at(half, deep));
  ctx.quadraticCurveTo(...at(half, deep / 2), ...at(half + r, deep / 2));
  ctx.lineTo(...at(long - r, deep / 2));
  ctx.quadraticCurveTo(...at(long, deep / 2), ...at(long, 0));
  ctx.stroke();
  if (!text) return;
  const { text: said, italic } = labelOf(text);
  const size = italic ? 19 : 17;
  ctx.font = fontOf(size, italic);
  const wide = ctx.measureText(said).width;
  const away = deep + 5 + (Math.abs(uy) * wide) / 2 + Math.abs(ux) * 9;
  paintText(ctx, said, ...at(half, away), b, { size, italic });
}
