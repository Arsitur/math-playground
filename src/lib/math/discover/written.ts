/** Exact results in a sentence: `√2`, `(1+√5)/2`, `2π/3`. */

import { flatName, type Node } from '../ast';
import { nameOf } from '../format';
import { applied, minus, over, plus, power, root, symbol, times, type Form } from './form';

/** The tree as text and LaTeX at once, or null when it holds something no sentence has room for. */
export function written(n: Node): Form | null {
  switch (n.k) {
    case 'num': {
      const digits = n.raw ?? String(n.v);
      return /^[\d.]+$/.test(digits) ? { ...symbol(digits, digits), digit: true } : null;
    }
    case 'sym':
    case 'index': {
      const name = flatName(n);
      return name === null ? null : named(name);
    }
    case 'neg':
      return through([n.a], minus);
    case 'fact':
      return through([n.a], (f) => symbol(`${tight(f)}!`, `${tight(f, 'latex')}!`));
    case 'bars':
      return through([n.a], (f) => symbol(`|${f.text}|`, `\\left|${f.latex}\\right|`));
    case 'bin':
      return ofTwo(n);
    case 'call':
      return ofCall(n);
    default:
      return null;
  }
}

export function named(name: string): Form {
  if (name === 'infinity') return symbol('∞', '\\infty');
  const { text, latex } = nameOf(name);
  return symbol(text, latex);
}

function through(parts: readonly Node[], build: (...forms: Form[]) => Form): Form | null {
  const forms = parts.map(written);
  return forms.every((f) => f !== null) ? build(...forms) : null;
}

const tight = (f: Form, how: 'text' | 'latex' = 'text'): string =>
  power(f, symbol('x', 'x'))[how].replace(how === 'text' ? /\^x$/ : /\^\{x\}$/, '');

function ofTwo(n: Extract<Node, { k: 'bin' }>): Form | null {
  switch (n.op) {
    case '+':
    case '-': {
      const signs: (1 | -1)[] = [];
      const parts: Node[] = [];
      const gather = (term: Node, sign: 1 | -1): void => {
        if (term.k === 'bin' && (term.op === '+' || term.op === '-')) {
          gather(term.a, sign);
          gather(term.b, term.op === '+' ? sign : (-sign as 1 | -1));
        } else if (term.k === 'neg') gather(term.a, -sign as 1 | -1);
        else {
          signs.push(sign);
          parts.push(term);
        }
      };
      gather(n, 1);
      return through(parts, (...forms) => plus(forms.map((f, i) => [signs[i], f])));
    }
    case '*':
    case 'dot':
    case '/': {
      const join = n.op === '/' ? over : times;
      // -π/6 rather than (-π)/6
      if (n.a.k === 'neg') return through([n.a.a, n.b], (a, b) => minus(join(a, b)));
      return through([n.a, n.b], join);
    }
    case '^':
      return through([n.a, n.b], power);
    default:
      return null;
  }
}

/** Functions that are written without brackets when there is only one thing inside: ln 2. */
const PLAIN = new Set(['ln', 'log', 'sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan']);

function ofCall({ f, args }: Extract<Node, { k: 'call' }>): Form | null {
  const name = flatName(f);
  const [x, k] = args;
  if (name === 'sqrt') return through([x], (a) => root(a));
  if (name === 'cbrt') return through([x], (a) => root(a, 3));
  if (name === 'root' && k?.k === 'num') return through([x], (a) => root(a, k.v));
  if (name === null || !PLAIN.has(name) || args.length !== 1) return null;
  return through([x], (a) => applied(name, a));
}
