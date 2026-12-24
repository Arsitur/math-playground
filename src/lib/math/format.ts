/** Turning values into something a person can read: `85.25`, `1.2 × 10⁻⁷`, `(1, 2)`, `2 + 3i`. */

import { spelled } from './names';
import type { Matrix, P, Shape, Value } from './value';

export interface Written {
  text: string;
  latex: string;
}
export interface FormatOptions {
  /** Significant digits, 7 when left out. Whole numbers are only shortened when it is given. */
  digits?: number;
}

const DIGITS = 7;
/** More than this many are rounding noise in a 64-bit number. */
const TRUSTED = 15;
const THIN = '\u2009';
const MINUS = '\u2212';

export function formatNumber(x: number, opts: FormatOptions = {}): Written {
  if (Number.isNaN(x)) return { text: 'undefined', latex: '\\text{undefined}' };
  if (!Number.isFinite(x)) {
    return x > 0 ? { text: '∞', latex: '\\infty' } : { text: `${MINUS}∞`, latex: '-\\infty' };
  }
  if (x === 0) return { text: '0', latex: '0' };
  const digits = Math.min(TRUSTED, Math.max(1, Math.round(opts.digits ?? DIGITS)));
  // a whole number is known to the last digit, so 123 456 789 keeps all of them
  const whole = opts.digits === undefined && Number.isSafeInteger(x);
  const { mantissa, exponent } = rounded(Math.abs(x), whole ? TRUSTED + 1 : digits);
  const plain = isReadable(mantissa, exponent, digits, whole);
  const size = plain ? inPlaces(mantissa, exponent) : withPower(mantissa, exponent);
  return x < 0 ? { text: MINUS + size.text, latex: `-${size.latex}` } : size;
}

/** The digits that count, `8525`, and the power of ten of the first one. */
function rounded(size: number, digits: number): { mantissa: string; exponent: number } {
  const [m, e] = size.toExponential(digits - 1).split('e');
  return { mantissa: m.replace('.', '').replace(/0+$/, ''), exponent: Number(e) };
}

function isReadable(mantissa: string, exponent: number, digits: number, whole: boolean): boolean {
  if (exponent < 0) return exponent >= -4 || (exponent === -5 && mantissa.length === 1);
  if (!whole) return exponent < Math.max(digits, DIGITS);
  // 2 500 000 000 000 is all zeros, 1 307 674 368 000 is a number
  return exponent < 9 || mantissa.length > 4;
}

function inPlaces(mantissa: string, exponent: number): Written {
  if (exponent < 0) {
    const s = `0.${'0'.repeat(-exponent - 1)}${mantissa}`;
    return { text: s, latex: s };
  }
  const whole = mantissa.slice(0, exponent + 1).padEnd(exponent + 1, '0');
  const rest = mantissa.slice(exponent + 1);
  const tail = rest && `.${rest}`;
  // four digits are read at a glance
  const groups = whole.length > 4 ? whole.replace(/\B(?=(\d{3})+$)/g, ' ') : whole;
  return { text: groups.replaceAll(' ', THIN) + tail, latex: groups.replaceAll(' ', '\\,') + tail };
}

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
export const superscript = (n: number): string =>
  (n < 0 ? '⁻' : '') + [...String(Math.abs(n))].map((d) => RAISED[Number(d)]).join('');

function withPower(mantissa: string, exponent: number): Written {
  const front = mantissa.length > 1 ? `${mantissa[0]}.${mantissa.slice(1)}` : mantissa;
  const [text, latex] = [`10${superscript(exponent)}`, `10^{${exponent}}`];
  if (front === '1') return { text, latex };
  return { text: `${front} × ${text}`, latex: `${front} \\times ${latex}` };
}

/** `7.886579 × 10^374`: a number that no computer number can hold, out of its first digits. */
export function formatPower(sign: number, front: number, exponent: number, digits: number): Written {
  const { mantissa, exponent: more } = rounded(front, digits);
  const { text, latex } = withPower(mantissa, exponent + more);
  return sign < 0 ? { text: MINUS + text, latex: `-${latex}` } : { text, latex };
}

/** Next to something 10^13 times larger, a number is what rounding left behind. */
const NOISE = 1e-13;
function withoutNoise(xs: readonly number[]): number[] {
  const largest = xs.reduce((m, x) => (Number.isFinite(x) ? Math.max(m, Math.abs(x)) : m), 0);
  return xs.map((x) => (Math.abs(x) <= NOISE * largest ? 0 : x));
}

export function valueText(v: Value, opts?: FormatOptions): string {
  return written(v, opts ?? {}).text;
}

export function valueLatex(v: Value, opts?: FormatOptions): string {
  return written(v, opts ?? {}).latex;
}

/** Whether nothing in it is defined, like the inverse of a matrix that has none. */
export const isNowhere = (v: Value): boolean =>
  typeof v === 'number'
    ? Number.isNaN(v)
    : typeof v === 'object' &&
      ((v.t === 'vector' && v.v.length > 0 && v.v.every(Number.isNaN)) ||
        (v.t === 'matrix' && v.d.length > 0 && v.d.every(Number.isNaN)));

function written(v: Value, opts: FormatOptions): Written {
  if (typeof v === 'number' || isNowhere(v)) return formatNumber(typeof v === 'number' ? v : NaN, opts);
  if (typeof v === 'boolean') return words(String(v));
  if (typeof v === 'string') return words(v);
  switch (v.t) {
    case 'complex':
      return complexNumber(v.re, v.im, opts);
    case 'vector': {
      const entries = few(withoutNoise(v.v).map((x) => formatNumber(x, opts)), DOTS);
      const text = `(${join(entries, 'text', ', ')})`;
      if (!v.col) return { text, latex: `(${join(entries, 'latex', ', ')})` };
      const rows = few(withoutNoise(v.v).map((x) => formatNumber(x, opts)), DOWN);
      return { text, latex: `\\begin{pmatrix}${join(rows, 'latex', ' \\\\ ')}\\end{pmatrix}` };
    }
    case 'matrix':
      return matrixOf(v, opts);
    case 'list': {
      const items = few(v.items, null).map((x) => (x === null ? DOTS : written(x, opts)));
      return { text: `[${join(items, 'text', ', ')}]`, latex: `[${join(items, 'latex', ', ')}]` };
    }
    case 'fn':
      return v.name === undefined ? words('a function') : words('the function ', nameOf(v.name));
    case 'shape':
      return inWords(v, opts);
  }
}

function complexNumber(re: number, im: number, opts: FormatOptions): Written {
  if (Number.isNaN(re) || Number.isNaN(im)) return formatNumber(NaN);
  const [a, b] = withoutNoise([re, im]);
  if (b === 0) return formatNumber(a, opts);
  const size = formatNumber(Math.abs(b), opts);
  const isOne = size.text === '1';
  const i = isOne ? { text: 'i', latex: 'i' } : { text: `${size.text}i`, latex: `${size.latex}i` };
  if (a === 0) return b < 0 ? { text: MINUS + i.text, latex: `-${i.latex}` } : i;
  const front = formatNumber(a, opts);
  return {
    text: `${front.text} ${b < 0 ? MINUS : '+'} ${i.text}`,
    latex: `${front.latex} ${b < 0 ? '-' : '+'} ${i.latex}`
  };
}

const DOTS: Written = { text: '…', latex: '\\ldots' };
const DOWN: Written = { text: '…', latex: '\\vdots' };
/** How many entries of a list or a vector are shown before it is cut short. */
const SHOWN = 7;

/** The first few and the last, with `gap` for what is left out. */
function few<T, G>(xs: readonly T[], gap: G): (T | G)[] {
  return xs.length <= SHOWN ? [...xs] : [...xs.slice(0, SHOWN - 2), gap, xs[xs.length - 1]];
}
const join = (xs: readonly Written[], key: keyof Written, by: string): string =>
  xs.map((x) => x[key]).join(by);

function matrixOf({ rows, cols, d }: Matrix, opts: FormatOptions): Written {
  const entries = withoutNoise(d);
  const all = Array.from({ length: rows }, (_, i) => entries.slice(i * cols, (i + 1) * cols));
  const across = few(all, null).map((row) =>
    (row ? few(row, null) : []).map((x) => (x === null ? { text: '…', latex: '\\cdots' } : formatNumber(x, opts)))
  );
  const gap = across[0]?.map((x) => (x.latex === '\\cdots' ? { text: '…', latex: '\\ddots' } : DOWN));
  const shown = across.map((row) => (row.length ? row : gap));
  return {
    text: `[${shown.map((row) => join(row, 'text', ', ')).join('; ')}]`,
    latex: `\\begin{bmatrix}${shown.map((row) => join(row, 'latex', ' & ')).join(' \\\\ ')}\\end{bmatrix}`
  };
}

const SPECIAL: Readonly<Record<string, string>> = {
  '\\': '\\textbackslash{}',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}'
};
const escaped = (s: string): string =>
  s.replace(/[\\^~]|[{}$&#_%]/g, (c) => SPECIAL[c] ?? `\\${c}`);

/** Words, with math where the pieces are math already. */
function words(...parts: (string | Written)[]): Written {
  return {
    text: parts.map((p) => (typeof p === 'string' ? p : p.text)).join(''),
    latex: parts.map((p) => (typeof p === 'string' ? p && `\\text{${escaped(p)}}` : p.latex)).join('')
  };
}

/** A name on its own: `dtheta` is `dθ`, `x_1` is `x₁`, and `v_max` is `v_{\text{max}}` in LaTeX. */
export function nameOf(name: string): Written {
  const [base, ...labels] = spelled(name).split('_').map(letter);
  if (!labels.length) return base;
  const isCount = labels.length === 1 && /^\d+$/.test(labels[0].text);
  const low = isCount ? lowered(labels[0].text) : `_${labels.map((l) => l.text).join('_')}`;
  return { text: base.text + low, latex: `${base.latex}_{${labels.map((l) => l.latex).join(',')}}` };
}

function letter(s: string): Written {
  const greek = GREEK[s];
  if (greek) return { text: greek, latex: `\\${s}` };
  if (s.length === 1 || /^\d+$/.test(s)) return { text: s, latex: s };
  // a small change of whatever comes after the d
  const rest = s.slice(1);
  if (s.startsWith('d') && (rest.length === 1 || GREEK[rest])) {
    const { text, latex } = letter(rest);
    return { text: `d${text}`, latex: latex.length > 1 ? `d${latex}` : s };
  }
  return { text: s, latex: `\\text{${escaped(s)}}` };
}
const LOWERED = '₀₁₂₃₄₅₆₇₈₉';
const lowered = (digits: string): string => [...digits].map((d) => LOWERED[Number(d)]).join('');

const GREEK: Readonly<Record<string, string>> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ',
  tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ',
  Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω'
};

function inWords(s: Shape, opts: FormatOptions): Written {
  const n = (x: number): Written => formatNumber(x, opts);
  const at = (p: P): Written => written({ t: 'vector', v: p }, opts);
  switch (s.k) {
    case 'point':
      return words('a point at ', at(s.p));
    case 'segment':
      return words('a segment from ', at(s.a), ' to ', at(s.b));
    case 'line':
      return words('a line through ', at(s.a), ' and ', at(s.b));
    case 'ray':
      return words('a ray from ', at(s.a), ' through ', at(s.b));
    case 'arrow':
      return words('an arrow from ', at(s.a), ' to ', at(s.b));
    case 'rect':
      return words(
        'a rectangle, ', n(Math.abs(s.w)), ' wide and ', n(Math.abs(s.h)), ' high, at ',
        at([Math.min(s.x, s.x + s.w), Math.min(s.y, s.y + s.h)])
      );
    case 'polygon':
      return words(`a polygon with ${s.pts.length} corners`);
    case 'path':
      return words(`a path through ${s.pts.length} points`);
    case 'circle':
    case 'disk':
    case 'ball':
      return words(`a ${s.k} with centre `, at(s.c), ' and radius ', n(s.r));
    case 'ring':
      return words('a ring around ', at(s.c), ' from radius ', n(s.r), ' to ', n(s.r + s.dr));
    case 'arc':
    case 'sector':
      return words(
        `${s.k === 'arc' ? 'an arc' : 'a sector'} around `, at(s.c), ' with radius ', n(s.r),
        ', from angle ', n(s.from), ' to ', n(s.to)
      );
    case 'angle':
      return words('an angle at ', at(s.o));
    case 'label':
      return words(`the label “${s.text}” at `, at(s.at));
    case 'brace':
      return words('a brace from ', at(s.a), ' to ', at(s.b));
    case 'box':
      return words(
        'a box, ', n(Math.abs(s.w)), ' by ', n(Math.abs(s.h)), ' by ', n(Math.abs(s.d)), ', at ', at(s.p)
      );
    case 'group':
      if (s.items.length > 1) return words(`${s.items.length} shapes`);
      return words(s.items.length ? 'one shape' : 'no shapes');
  }
}
