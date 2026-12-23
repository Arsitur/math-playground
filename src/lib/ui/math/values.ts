import {
  isComplex,
  isFn,
  isList,
  isMatrix,
  isObject,
  isShape,
  isVector,
  type Shape,
  type ShapeKind,
  type Value
} from '../../math/value';
import type { Family } from '../../math/world-types';
import { numberLatex, numberText } from './numbers';

/** What is written out of a long list before it is cut short. */
const SHOWN = 6;

/** A value in LaTeX, short enough to stand next to a line. */
export function valueLatex(value: Value, digits?: number): string {
  if (typeof value === 'number') return numberLatex(value, digits);
  if (typeof value === 'boolean') return `\\text{${value ? 'true' : 'false'}}`;
  if (typeof value === 'string') return `\\text{${value.replace(/[\\{}$&#^_%~]/g, ' ')}}`;
  const show = (v: Value): string => valueLatex(v, digits ?? 5);
  if (isComplex(value)) return complexLatex(value.re, value.im);
  if (isVector(value)) {
    if (value.col) return `\\begin{pmatrix}${value.v.map(show).join('\\\\')}\\end{pmatrix}`;
    return `\\left(${cut(value.v.map(show)).join(',\\,')}\\right)`;
  }
  if (isMatrix(value)) {
    const rows: string[] = [];
    for (let r = 0; r < value.rows; r++) {
      const row = value.d.slice(r * value.cols, (r + 1) * value.cols).map(show);
      rows.push(cut(row, 8, '\\cdots').join('&'));
    }
    return `\\begin{bmatrix}${cut(rows, 8, '\\vdots').join('\\\\')}\\end{bmatrix}`;
  }
  if (isList(value)) return `\\left[${cut(value.items.map(show)).join(',\\,')}\\right]`;
  if (isFn(value)) return '\\text{a function}';
  return `\\text{${countOf([value])}}`;
}

function complexLatex(re: number, im: number): string {
  const size = Math.hypot(re, im);
  // what is left over from rounding is not part of the answer
  const [a, b] = [re, im].map((x) => (Math.abs(x) < size * 1e-12 ? 0 : x));
  if (b === 0) return numberLatex(a);
  const unit = Math.abs(b) === 1 ? 'i' : `${numberLatex(Math.abs(b), 5)}i`;
  if (a === 0) return b < 0 ? `-${unit}` : unit;
  return `${numberLatex(a, 5)}${b < 0 ? '-' : '+'}${unit}`;
}

function cut(parts: string[], most = SHOWN, dots = '\\ldots'): string[] {
  return parts.length <= most + 1 ? parts : [...parts.slice(0, most - 1), dots, parts.at(-1)!];
}

/** Something that reads best as words: shapes and functions. */
export const isWordy = (value: Value): boolean => isShape(value) || isFn(value);

const NOUNS: Readonly<Record<ShapeKind, readonly [one: string, many: string]>> = {
  point: ['point', 'points'],
  segment: ['segment', 'segments'],
  line: ['line', 'lines'],
  ray: ['ray', 'rays'],
  arrow: ['arrow', 'arrows'],
  rect: ['rectangle', 'rectangles'],
  polygon: ['polygon', 'polygons'],
  path: ['path', 'paths'],
  circle: ['circle', 'circles'],
  disk: ['disk', 'disks'],
  ring: ['ring', 'rings'],
  arc: ['arc', 'arcs'],
  sector: ['sector', 'sectors'],
  angle: ['angle', 'angles'],
  label: ['label', 'labels'],
  brace: ['brace', 'braces'],
  box: ['box', 'boxes'],
  ball: ['ball', 'balls'],
  group: ['shape', 'shapes']
};

/** `30 rings`, `a point`, `100 points`. */
export function countOf(values: readonly Value[]): string {
  const [first] = values;
  const n = values.length;
  let noun: readonly [string, string] = ['value', 'values'];
  if (first !== undefined && isObject(first)) {
    if (isShape(first)) {
      const { k } = first;
      noun = values.every((v) => isShape(v) && (v as Shape).k === k) ? NOUNS[k] : NOUNS.group;
    } else if (isVector(first)) noun = NOUNS.point;
    else if (isMatrix(first)) noun = ['matrix', 'matrices'];
    else if (isFn(first)) noun = ['function', 'functions'];
    else if (isList(first)) noun = ['list', 'lists'];
  }
  if (n === 1) return `${/^[aeiou]/.test(noun[0]) ? 'an' : 'a'} ${noun[0]}`;
  return `${numberText(n)} ${noun[1]}`;
}

/** `3000 values`, `100 × 50 values`, `30 rings`. */
export function familyText({ dims, data }: Family): string {
  if (data instanceof Float64Array) {
    const size = dims.length > 1 ? dims.join(' × ') : numberText(data.length);
    return data.length === 1 ? '1 value' : `${size} values`;
  }
  const all = data as Value[];
  if (dims.length < 2) return countOf(all);
  return countOf(all).replace(/^\S+/, dims.join(' × '));
}

/**
 * A line through the values, as an SVG path in a box of `w` × `h`. With more values than there is
 * room for, each step shows the lowest and the highest of its share, so that no spike is lost.
 */
export function sparkline(data: ArrayLike<number>, w: number, h: number): string {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) continue;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  if (data.length < 2 || low > high) return '';
  const span = high - low;
  const y = (v: number): string => (span === 0 ? h / 2 : h - ((v - low) / span) * h).toFixed(1);
  const x = (i: number): string => ((i / (data.length - 1)) * w).toFixed(1);
  const steps = Math.floor(w);
  let path = '';
  let pen = false;
  const to = (i: number): void => {
    if (!Number.isFinite(data[i])) {
      pen = false;
      return;
    }
    path += `${pen ? 'L' : 'M'}${x(i)} ${y(data[i])}`;
    pen = true;
  };
  if (data.length <= steps * 2) {
    for (let i = 0; i < data.length; i++) to(i);
    return path;
  }
  for (let s = 0; s < steps; s++) {
    const from = Math.floor((s / steps) * data.length);
    const until = Math.max(from + 1, Math.floor(((s + 1) / steps) * data.length));
    let least = from;
    let most = from;
    for (let i = from; i < until; i++) {
      if (data[i] < data[least]) least = i;
      if (data[i] > data[most]) most = i;
    }
    to(Math.min(least, most));
    if (least !== most) to(Math.max(least, most));
  }
  return path;
}
