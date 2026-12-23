/** Small formulas as text and LaTeX at the same time: `3 ln 2`, `(1+√5)/2`, `π²/6`. */

import { superscript } from '../format';
import type { Hint } from '../world-types';

/** What has to stand in parentheses inside what. */
const SUM = 1;
const PRODUCT = 2;
const ATOM = 3;

export interface Form extends Hint {
  /** How tightly it holds together: a sum, a product, or a single thing. */
  readonly holds: number;
  /** Starts with a digit, so another number in front needs a sign in between. */
  readonly digit?: boolean;
}

export const hintOf = ({ latex, text }: Form): Hint => ({ latex, text });

export const symbol = (text: string, latex: string): Form => ({ text, latex, holds: ATOM });

/** A number as it is, with a proper minus sign. */
export function numeral(n: number | bigint): Form {
  if (n < 0) return minus(numeral(-n));
  return { text: String(n), latex: String(n), holds: ATOM, digit: true };
}
export const ONE = numeral(1);
const isOne = (f: Form): boolean => f.text === '1';

export const minus = (f: Form): Form => {
  const inner = f.holds === SUM ? inside(f) : f;
  return { text: `−${inner.text}`, latex: `-${inner.latex}`, holds: SUM };
};

/** In plain text a sum in parentheses is written tightly: (n+1). */
const tightly = (text: string): string => text.replace(/ ([+−]) /g, '$1');
export const inside = (f: Form): Form => ({
  text: `(${tightly(f.text)})`,
  latex: `\\left(${f.latex}\\right)`,
  holds: ATOM
});
const atLeast = (f: Form, holds: number): Form => (f.holds < holds ? inside(f) : f);

/** `a b`, with a number written tightly in front: 9π, 3 ln 2, 2·3ⁿ. */
export function times(a: Form, b: Form): Form {
  if (isOne(a)) return b;
  if (isOne(b)) return a;
  const [x, y] = [atLeast(a, PRODUCT), atLeast(b, PRODUCT)];
  // 9π and 3(n+1), but 3 ln 2 and √2 n
  const joins = /^(\d+(\.\d+)?|.*\))$/.test(x.text) && !/^(ln|log|sin|cos|tan)/.test(y.text);
  const between = y.digit ? '·' : joins || y.text.startsWith('(') ? '' : ' ';
  return {
    text: `${x.text}${between}${y.text}`,
    latex: `${x.latex}${y.digit ? ' \\cdot ' : ' '}${y.latex}`,
    holds: PRODUCT,
    digit: x.digit
  };
}

export function over(a: Form, b: Form): Form {
  if (isOne(b)) return a;
  return {
    text: `${atLeast(a, PRODUCT).text}/${atLeast(b, ATOM).text}`,
    latex: `\\frac{${a.latex}}{${b.latex}}`,
    holds: PRODUCT,
    digit: a.digit
  };
}

/** `a + b - c` */
export function plus(terms: readonly (readonly [sign: 1 | -1, f: Form])[]): Form {
  if (terms.length === 1 && terms[0][0] > 0) return terms[0][1];
  let text = '';
  let latex = '';
  terms.forEach(([sign, f], i) => {
    const g = f.holds === SUM && (sign < 0 || f.text.startsWith('−')) ? inside(f) : f;
    text += i ? ` ${sign < 0 ? '−' : '+'} ${g.text}` : sign < 0 ? `−${g.text}` : g.text;
    latex += i ? ` ${sign < 0 ? '-' : '+'} ${g.latex}` : sign < 0 ? `-${g.latex}` : g.latex;
  });
  return { text, latex, holds: SUM, digit: /^\d/.test(text) };
}

/** `b^e`; whole exponents are raised digits in plain text as well. */
export function power(b: Form, e: Form): Form {
  if (isOne(e)) return b;
  const base = atLeast(b, ATOM);
  const n = Number(e.text.replace('−', '-'));
  const up = Number.isInteger(n) ? superscript(n) : null;
  const letter = /^[a-z]$/.test(e.text) ? RAISED[e.text] : undefined;
  return {
    text: base.text + (up ?? letter ?? `^${e.holds < ATOM ? inside(e).text : e.text}`),
    latex: `${base.latex}^{${e.latex}}`,
    holds: ATOM,
    digit: base.digit
  };
}
const RAISED: Readonly<Record<string, string>> = { n: 'ⁿ', i: 'ⁱ', k: 'ᵏ', j: 'ʲ', m: 'ᵐ' };

export function root(f: Form, k = 2): Form {
  const sign = ['', '', '√', '∛', '∜'][k];
  const text = f.holds === ATOM ? f.text : `(${tightly(f.text)})`;
  return {
    text: sign ? sign + text : `${text}^(1/${k})`,
    latex: k === 2 ? `\\sqrt{${f.latex}}` : `\\sqrt[${k}]{${f.latex}}`,
    holds: ATOM
  };
}

/** `ln 2`, `ln(3/2)` */
export const applied = (name: string, f: Form): Form => ({
  text: f.holds === ATOM ? `${name} ${f.text}` : `${name}(${tightly(f.text)})`,
  latex: f.holds === ATOM ? `\\${name} ${f.latex}` : `\\${name}\\left(${f.latex}\\right)`,
  holds: PRODUCT
});

/** (p/q) f, the way it is written by hand: π/6, 2π/3, 3 ln 2, 2/π. */
export function portion(p: number | bigint, q: number | bigint, f: Form): Form {
  const top = times(numeral(p < 0 ? -p : p), f);
  const whole = over(top, numeral(q));
  return p < 0 ? minus(whole) : whole;
}
