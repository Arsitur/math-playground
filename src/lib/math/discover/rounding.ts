/**
 * How much of a difference may be nothing but rounding.
 *
 * Next to 0, cos x is 1 down to the last digit, and arccos(cos x) has lost all of its own. How many
 * are lost shows when the same is worked out again with the result of every step one digit off.
 */

import { flatName, type Node } from '../ast';
import { randomFrom } from '../cas/sample';
import { real } from '../num/builtins';
import { power } from '../num/power';
import { factorial } from '../num/special';

/** Of the values of the open names. */
export type Rounding = (at: readonly number[]) => number;

/** Once one way and once the other for each: at the end of a root only one of them has a value. */
const PAIRS = 3;
/** The steps may be off in a worse way than any that is tried. */
const SAFE = 8;

/** Not worked out in a few steps with numbers, or not at all. */
class NotPlain extends Error {}

/** Undefined when there is more to the two sides than a few steps with numbers. */
export function roundingOf(
  { left, right }: { left: Node; right: Node },
  names: readonly string[]
): Rounding | undefined {
  const gapWith = (hair: () => number): Rounding => {
    const [l, r] = [left, right].map((side) => read(side, names, hair));
    return (at) => l(at) - r(at);
  };
  try {
    const gap = gapWith(() => 0);
    const others = Array.from({ length: PAIRS }, (_, k) => [1, -1].map((way) => {
      const random = randomFrom(`rounding ${k}`);
      return gapWith(() => (random() < 0.5 ? way : -way) * Number.EPSILON);
    })).flat();
    return (at) => {
      const here = gap(at);
      let most = 0;
      for (const other of others) {
        const off = Math.abs(other(at) - here);
        if (off > most) most = off;
      }
      return SAFE * most;
    };
  } catch (e) {
    if (e instanceof NotPlain) return undefined;
    throw e;
  }
}

/** The formula as a function, with every result a hair off. */
function read(node: Node, names: readonly string[], hair: () => number): Rounding {
  const part = (n: Node): Rounding => read(n, names, hair);
  const roughly = (f: Rounding): Rounding => {
    const by = 1 + hair();
    return (at) => by * f(at);
  };
  switch (node.k) {
    case 'num': {
      const { v } = node;
      // 0.5 is stored as it is, 0.1 is not
      return Number.isInteger(v * 1024) ? () => v : roughly(() => v);
    }
    case 'sym':
    case 'index': {
      const i = names.indexOf(flatName(node) ?? '');
      if (i >= 0) return (at) => at[i];
      const value = node.k === 'sym' ? CONSTANTS[node.name] : undefined;
      if (value === undefined) throw new NotPlain();
      return roughly(() => value);
    }
    case 'neg': {
      const a = part(node.a);
      return (at) => -a(at);
    }
    case 'bars': {
      const a = part(node.a);
      return (at) => Math.abs(a(at));
    }
    case 'fact': {
      const a = part(node.a);
      return roughly((at) => factorial(a(at)));
    }
    case 'bin': {
      const b = part(node.b);
      if (node.op === '^' && node.a.k === 'sym' && node.a.name === 'e' && !names.includes('e')) {
        return roughly((at) => Math.exp(b(at)));
      }
      const a = part(node.a);
      const step = STEPS[node.op];
      if (!step) throw new NotPlain();
      return roughly((at) => step(a(at), b(at)));
    }
    case 'call': {
      const name = flatName(node.f) ?? '';
      const args = node.args.map(part);
      const f = names.includes(name) ? undefined : args.length > 1 && name in PICKS ? PICKS[name] : own(name);
      if (!f) throw new NotPlain();
      return roughly((at) => f(...args.map((a) => a(at))));
    }
    case 'cases': {
      const rows = node.rows.map(({ value, when }) => ({ value: part(value), when: when && holds(when, part) }));
      return (at) => rows.find(({ when }) => !when || when(at))?.value(at) ?? NaN;
    }
    default:
      throw new NotPlain();
  }
}

function holds(node: Node, part: (n: Node) => Rounding): (at: readonly number[]) => boolean {
  if (node.k === 'logic') {
    const all = node.items.map((n) => holds(n, part));
    if (node.op === 'not') return (at) => !all[0](at);
    return node.op === 'and' ? (at) => all.every((is) => is(at)) : (at) => all.some((is) => is(at));
  }
  if (node.k !== 'cmp') throw new NotPlain();
  const items = node.items.map(part);
  const tests = node.ops.map((op) => ORDERS[op] ?? fail());
  return (at) => {
    const v = items.map((item) => item(at));
    return tests.every((test, i) => test(v[i], v[i + 1]));
  };
}

function fail(): never {
  throw new NotPlain();
}

const CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

const own = (name: string): ((...xs: number[]) => number) | undefined =>
  Object.hasOwn(real, name) ? real[name] : undefined;

/** With several arguments these are functions of numbers as well. */
const PICKS: Readonly<Record<string, (...xs: number[]) => number>> = { max: Math.max, min: Math.min };

const ORDERS: Readonly<Partial<Record<string, (a: number, b: number) => boolean>>> = {
  '=': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b
};

const STEPS: Readonly<Partial<Record<string, (a: number, b: number) => number>>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  dot: (a, b) => a * b,
  cross: (a, b) => a * b,
  '/': (a, b) => a / b,
  '^': power
};
