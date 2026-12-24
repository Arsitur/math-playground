/**
 * How a derivative comes about, one rule at a time, in terms of small nudges. Every step is a true
 * equation on its own: `from` equals `to`. The outermost rule comes first, then the pieces it left
 * open, and the last step puts everything together.
 */

import { add, bin, call, div, flatName, mul, neg, num, pow, sub, sym, walk, type Node } from '../ast';
import { builtin } from '../names';
import { freeNames, substitute } from './binding';
import { cost } from './cost';
import { carefully } from './desk';
import { differentiate, same, settled, simplify } from './exact';
import { bare } from './write';

export interface Step {
  /** The name of the rule: `product rule`. */
  rule: string;
  from: Node;
  to: Node;
  /** One or two sentences for a person. */
  say: string;
}

/** One rule applied to one expression, with the derivatives of its parts still to be found. */
interface Move {
  rule: string;
  say: string;
  parts: readonly Node[];
  /** The derivative, given the derivatives of the parts. */
  build: (changes: readonly Node[]) => Node;
}

/** A line that takes more steps than this is not explained by explaining it. */
const LONGEST = 40;

export function explain(n: Node, v: string): Step[] {
  const whole = bare(settled(n, v));
  const last = differentiate(whole, v);
  return carefully(
    () => {
      const teller = new Teller(v);
      const change = teller.tell(whole);
      const { steps } = teller;
      if (steps.length > LONGEST) return [teller.formula(whole, last)];
      const [first] = steps;
      if (steps.length === 1) {
        if (looksLike(first.to, last)) return steps;
        // 3 1 x^2 instead of 3x^2 is not worth a step of its own
        if (cost(first.to) - cost(last) <= 2 && same(first.to, last)) return [{ ...first, to: last }];
      }
      const from = looksLike(change, last) ? first.to : change;
      if (looksLike(from, last)) return steps;
      const say = steps.length > 1 ? 'Put the pieces together and tidy up.' : 'Tidy up.';
      return [...steps, { rule: 'put together', from, to: last, say }];
    },
    () => [new Teller(v).formula(whole, last)]
  );
}

/** Whether two trees would look the same on paper, however their sums and products are nested. */
const looksLike = (a: Node, b: Node): boolean => shape(a) === shape(b);

function shape(n: Node): string {
  const pieces = (m: Node, op: string): string[] =>
    m.k === 'bin' && (m.op === op || (op === '*' && m.op === 'dot'))
      ? [...pieces(m.a, op), ...pieces(m.b, op)]
      : [shape(m)];
  if (n.k === 'bin' && n.op === '+') return `(${pieces(n, '+').join(' + ')})`;
  if (n.k === 'bin' && (n.op === '*' || n.op === 'dot')) return `(${pieces(n, '*').join(' ')})`;
  if (n.k === 'num') return String(n.v);
  const { at: _, ...rest } = n;
  return JSON.stringify(rest, (key, value: unknown) =>
    key !== '' && isNode(value) ? shape(value) : LOOKS.has(key) ? undefined : value
  );
}
/** What only says how it was written. */
const LOOKS = new Set(['quiet', 'brackets', 'raw']);

const isNode = (x: unknown): x is Node => typeof x === 'object' && x !== null && 'k' in x;

const text = (n: Node): string => shape(bare(n));

const ONE = num(1);
const isNumber = (n: Node, v: number): boolean => n.k === 'num' && n.v === v;

/** a b, without the ones. */
function times(...fs: Node[]): Node {
  if (fs.some((f) => isNumber(f, 0))) return num(0);
  const kept = fs.filter((f) => !isNumber(f, 1));
  return kept.length ? kept.reduce((a, b) => (joinsDigits(b) ? bin('dot', a, b) : mul(a, b))) : ONE;
}
/** 2 3 would be read as 23. */
const joinsDigits = (n: Node): boolean =>
  n.k === 'num' ||
  n.k === 'neg' ||
  (n.k === 'bin' && (n.op === '*' || n.op === '^' || n.op === 'dot') && joinsDigits(n.a));

/** a + b, without the zeros. */
function plus(terms: readonly (readonly [sign: 1 | -1, n: Node])[]): Node {
  let out: Node | null = null;
  for (const [sign, n] of terms) {
    if (isNumber(n, 0)) continue;
    if (!out) out = sign > 0 ? n : neg(n);
    else out = bin(sign > 0 ? '+' : '-', out, n);
  }
  return out ?? num(0);
}

class Teller {
  readonly steps: Step[] = [];
  private readonly told = new Map<string, Node>();

  constructor(private readonly v: string) {}

  private readonly d = (n: Node): Node => ({ k: 'deriv', v: this.v, n: 1, body: n });
  private readonly moves = (n: Node): boolean => freeNames(n).has(this.v);

  /** The derivative of `n`; writes down the steps on the way. */
  tell(n: Node): Node {
    const known = this.told.get(text(n));
    if (known) return known;
    const at = this.steps.length;
    const move = this.moveFor(n);
    // what is obvious is filled in at once: dx/dx = 1, d(3x)/dx = 3
    const open = move.parts.map((p) => this.obvious(p) ?? this.d(p));
    this.steps.push({ rule: move.rule, from: this.d(n), to: move.build(open), say: move.say });
    const changes = move.parts.map(
      (p) => this.obvious(p) ?? (this.steps.length > LONGEST ? this.d(p) : this.tell(p))
    );
    const change = move.build(changes);
    this.told.set(text(n), change);
    if (at === 0) return change;
    // an inner piece is easier to use once it is tidy
    const tidy = simplify(change);
    this.told.set(text(n), tidy);
    if (move.parts.every((p) => this.obvious(p))) this.steps[at] = { ...this.steps[at], to: tidy };
    return tidy;
  }

  private obvious(n: Node): Node | null {
    if (!this.moves(n)) return num(0);
    if (flatName(n) === this.v) return ONE;
    if (n.k === 'bin' && (n.op === '*' || n.op === 'dot') && flatName(n.b) === this.v && !this.moves(n.a)) {
      return n.a;
    }
    return null;
  }

  formula(n: Node, to: Node): Step {
    const stuck = to.k === 'deriv';
    return {
      rule: stuck ? 'no formula' : 'formula',
      from: this.d(n),
      to,
      say: stuck
        ? 'There is no formula for this one. It can still be measured with a small nudge.'
        : 'This one has a formula of its own.'
    };
  }

  private moveFor(n: Node): Move {
    const { v } = this;
    if (!this.moves(n)) {
      return whole('constant', `Nothing here depends on ${v}, so nudging ${v} changes nothing.`, num(0));
    }
    if (flatName(n) === v) {
      return whole('the variable itself', `The change in ${v} is d${v} itself, and d${v}/d${v} is 1.`, ONE);
    }
    switch (n.k) {
      case 'neg':
        return {
          rule: 'constant factor',
          say: 'The minus sign just comes along.',
          parts: [n.a],
          build: ([a]) => (a.k === 'neg' ? a.a : neg(a))
        };
      case 'bin':
        return this.operation(n);
      case 'call':
        return this.call(n);
      case 'bars': {
        const outside = div(n.a, n);
        return this.outside(
          n.a,
          outside,
          'size',
          `|${v}| goes up at rate 1 on the right of zero and down at rate 1 on the left.`,
          'The outside is a size: rate 1 where the inside is positive, −1 where it is negative.'
        );
      }
      case 'vec':
      case 'list': {
        const { items } = n;
        return {
          rule: 'entry by entry',
          say: 'Each entry changes on its own, so differentiate one after the other.',
          parts: items,
          build: (changes) => ({ ...n, items: [...changes] })
        };
      }
      case 'cases':
        return {
          rule: 'case by case',
          say: 'Each piece has its own rate of change. The conditions stay the same.',
          parts: n.rows.map((r) => r.value),
          build: (changes) => ({ k: 'cases', rows: n.rows.map((r, i) => ({ ...r, value: changes[i] })) })
        };
      case 'when':
        return {
          rule: 'same rule, same range',
          say: 'The condition only says where it is defined. Inside, differentiate as usual.',
          parts: [n.body],
          build: ([body]) => ({ ...n, body })
        };
      case 'big':
        if (n.op === 'sum' && ![n.from, n.to].some((k) => k && this.moves(k))) {
          return {
            rule: 'sum rule',
            say: 'The nudge of a sum is the sum of the nudges, one term at a time.',
            parts: [n.body],
            build: ([body]) => (isNumber(body, 0) ? body : { ...n, body })
          };
        }
        break;
      case 'int':
        if (n.from && n.to && !this.moves(n.from) && !this.moves(n.body)) {
          const height = substitute(n.body, n.v, n.to);
          return this.outside(
            n.to,
            height,
            'fundamental theorem',
            'Moving the right end a little adds one thin slice. Its height is what is inside the ' +
              'integral at that end, so the area grows at exactly that rate.',
            'The outside is an area with a moving right end: it grows at the rate of its height there.'
          );
        }
        break;
    }
    const found = differentiate(n, v);
    const { rule, say } = this.formula(n, found);
    return whole(rule, say, found);
  }

  private operation(n: Extract<Node, { k: 'bin' }>): Move {
    switch (n.op) {
      case '+':
      case '-': {
        const terms: [1 | -1, Node][] = [];
        const visit = (m: Node, sign: 1 | -1): void => {
          if (m.k === 'bin' && (m.op === '+' || m.op === '-')) {
            visit(m.a, sign);
            visit(m.b, m.op === '+' ? sign : sign === 1 ? -1 : 1);
          } else if (m.k === 'neg') visit(m.a, sign === 1 ? -1 : 1);
          else terms.push([sign, m]);
        };
        visit(n, 1);
        const still = terms.some(([, t]) => !this.moves(t));
        const rest = still ? ` What does not depend on ${this.v} adds nothing.` : '';
        return {
          rule: 'sum rule',
          say: `The nudge of a sum is the sum of the nudges.${rest}`,
          parts: terms.map(([, t]) => t),
          build: (changes) => plus(changes.map((c, i) => [terms[i][0], c] as const))
        };
      }
      case '*':
      case 'dot':
        return this.product(n);
      case '/':
        return this.quotient(n);
      case '^':
        return this.power(n);
      default: {
        const found = differentiate(n, this.v);
        const { rule, say } = this.formula(n, found);
        return whole(rule, say, found);
      }
    }
  }

  private product(n: Node): Move {
    const fs: Node[] = [];
    const visit = (m: Node): void => {
      if (m.k === 'bin' && (m.op === '*' || m.op === 'dot')) {
        visit(m.a);
        visit(m.b);
      } else fs.push(m);
    };
    visit(n);
    const still = fs.filter((f) => !this.moves(f));
    const moving = fs.filter((f) => this.moves(f));
    if (still.length) {
      return {
        rule: 'constant factor',
        say:
          still.length > 1
            ? 'The constants only scale the change, so they stay in front.'
            : 'The constant only scales the change, so it stays in front.',
        parts: [times(...moving)],
        build: ([change]) => times(...still, change)
      };
    }
    if (moving.length === 2) {
      const [left, right] = moving;
      return {
        rule: 'product rule',
        say:
          'Left d right plus right d left: picture a rectangle with these two sides, where nudging ' +
          'each side adds a thin strip as long as the other one.',
        parts: [left, right],
        build: ([dLeft, dRight]) => add(times(left, dRight), times(right, dLeft))
      };
    }
    return {
      rule: 'product rule',
      say: 'Each factor gets its turn to change while the others hold still.',
      parts: moving,
      build: (changes) =>
        plus(changes.map((c, i) => [1, times(...moving.filter((_, j) => j !== i), c)] as const))
    };
  }

  private quotient(n: Extract<Node, { k: 'bin' }>): Move {
    const [top, bottom] = [n.a, n.b];
    if (!this.moves(bottom)) {
      return {
        rule: 'constant factor',
        say: 'Dividing by a constant only scales the change.',
        parts: [top],
        build: ([change]) => div(change, bottom)
      };
    }
    if (!this.moves(top)) {
      return {
        rule: 'reciprocal rule',
        say:
          'When the bottom grows, the fraction shrinks: minus the nudge of the bottom, over the ' +
          'bottom squared.',
        parts: [bottom],
        build: ([change]) => neg(div(times(top, change), squared(bottom)))
      };
    }
    return {
      rule: 'quotient rule',
      say: 'Bottom d top minus top d bottom, all over the bottom squared.',
      parts: [top, bottom],
      build: ([dTop, dBottom]) => div(sub(times(bottom, dTop), times(top, dBottom)), squared(bottom))
    };
  }

  private power(n: Extract<Node, { k: 'bin' }>): Move {
    const { v } = this;
    const [base, exponent] = [n.a, n.b];
    if (!this.moves(exponent)) {
      const lower = simplify(sub(exponent, ONE));
      const left = isNumber(lower, 1) ? base : pow(base, lower);
      const outside = isNumber(lower, 0) ? exponent : times(exponent, left);
      const hop = 'The exponent hops down in front and leaves one less of itself behind.';
      const picture =
        flatName(base) !== v
          ? hop
          : isNumber(exponent, 2)
            ? `A square with side ${v} grows by two thin strips, each ${v} long and d${v} wide.`
            : isNumber(exponent, 3)
              ? `A cube with side ${v} grows by three thin slabs, each ${v}^2 in area and d${v} thick.`
              : hop;
      const about = 'The outside is a power: its exponent hops down in front.';
      return this.outside(base, outside, 'power rule', picture, about);
    }
    if (!this.moves(base)) {
      const isE = flatName(base) === 'e';
      const outside = isE ? n : times(n, call('ln', base));
      const say = isE
        ? 'It is its own rate of change: the higher it is, the faster it grows.'
        : 'It grows in proportion to its own size, and the natural logarithm of the base is that ' +
          'proportion.';
      const about = isE
        ? 'The outside is e to something, which is its own derivative.'
        : 'The outside is an exponential, which grows in proportion to itself.';
      return this.outside(exponent, outside, 'exponential', say, about);
    }
    return {
      rule: 'moving base and exponent',
      say:
        'Both the base and the exponent move, so write it as e to the (exponent times ln of the ' +
        'base). That changes by itself times the nudge of what is upstairs.',
      parts: [times(exponent, call('ln', base))],
      build: ([change]) => times(n, change)
    };
  }

  private call(n: Extract<Node, { k: 'call' }>): Move {
    const name = flatName(n.f);
    const [inside] = n.args;
    const known = name !== null && builtin(name);
    if (n.args.length !== 1 || (known && known.how !== 'each') || n.f.k === 'fun') {
      const found = differentiate(n, this.v);
      const { rule, say } = this.formula(n, found);
      return whole(rule, say, found);
    }
    const slope = differentiate({ ...n, args: [sym(SLOT)] }, SLOT);
    if (hasDeriv(slope)) {
      const found = differentiate(n, this.v);
      const { rule, say } = this.formula(n, found);
      return whole(rule, say, found);
    }
    const slopeHere = substitute(slope, SLOT, inside);
    if (!known) {
      const unknown =
        `Nothing is known about ${name ?? 'this function'}, so its rate of change just gets a ` +
        `name: ${name ?? 'the function'} with a prime.`;
      return this.outside(inside, slopeHere, 'unknown function', unknown);
    }
    const [rule, say, about] = FUNCTIONS[name] ?? [name, 'This one has a formula of its own.'];
    return this.outside(inside, slopeHere, rule, say, about);
  }

  /** A function of something: on its own when that something is the variable, else the chain rule. */
  private outside(inside: Node, slope: Node, rule: string, say: string, about?: string): Move {
    if (flatName(inside) === this.v) return whole(rule, say, slope);
    return {
      rule: 'chain rule',
      say: `Derivative of the outside, times the nudge of the inside.${about ? ` ${about}` : ''}`,
      parts: [inside],
      build: ([change]) => (isNumber(change, 1) ? slope : bin('dot', slope, change))
    };
  }
}

const SLOT = '\u00a7u';
const whole = (rule: string, say: string, to: Node): Move => ({ rule, say, parts: [], build: () => to });
const squared = (n: Node): Node =>
  n.k === 'bin' && n.op === '^' && n.b.k === 'num' ? pow(n.a, num(2 * n.b.v)) : pow(n, num(2));

function hasDeriv(n: Node): boolean {
  let found = false;
  walk(n, (m) => void (found ||= m.k === 'deriv'));
  return found;
}

/** Name of the rule, what to picture, and what to say when something else is inside. */
const FUNCTIONS: Readonly<Record<string, readonly [rule: string, say: string, about?: string]>> = {
  sin: [
    'sine',
    'On the unit circle, a small step along the arc raises the height by the cosine of the angle ' +
      'times that step.',
    'The outside is a sine, which turns into a cosine.'
  ],
  cos: [
    'cosine',
    'On the unit circle, a small step along the arc pulls you back sideways by the sine of the ' +
      'angle times that step.',
    'The outside is a cosine, which turns into minus a sine.'
  ],
  tan: [
    'tangent',
    'The tangent is sine over cosine, and its rate of change is one over the cosine squared.',
    'The outside is a tangent, which turns into one over the cosine squared.'
  ],
  ln: [
    'logarithm',
    'The natural logarithm undoes e to a power. Its slope is one over how far along you are.',
    'The outside is a logarithm, which turns into one over what is inside.'
  ],
  log: [
    'logarithm',
    'A logarithm with another base is the natural one divided by a constant.',
    'The outside is a logarithm, which turns into one over what is inside, times a constant.'
  ],
  sqrt: [
    'square root',
    'A square with this area grows by two strips along its sides, so the side changes by one over ' +
      'twice its length.',
    'The outside is a square root, which turns into one over twice that root.'
  ],
  exp: [
    'exponential',
    'It is its own rate of change: the higher it is, the faster it grows.',
    'The outside is e to something, which is its own derivative.'
  ],
  abs: ['size', 'It goes up at rate 1 on the right of zero and down at rate 1 on the left.'],
  floor: ['staircase', 'It is flat between the jumps, so a small nudge changes nothing there.'],
  ceil: ['staircase', 'It is flat between the jumps, so a small nudge changes nothing there.'],
  round: ['staircase', 'It is flat between the jumps, so a small nudge changes nothing there.'],
  step: ['staircase', 'It is flat on both sides of the jump, so a small nudge changes nothing there.'],
  sign: ['staircase', 'It is flat on both sides of zero, so a small nudge changes nothing there.'],
  relu: ['ramp', 'It is flat on the left of zero and goes up at rate 1 on the right.'],
  sigmoid: [
    'sigmoid',
    'It is steepest in the middle and flattens towards 0 and 1, which is what this product says.',
    'The outside is a sigmoid: itself times one minus itself.'
  ]
};
