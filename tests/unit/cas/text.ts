/**
 * A tiny notation for trees, so that a test reads like math. It is separate from the real parser
 * on purpose: these tests must not depend on it.
 *
 * `2x sin(x)`, `x^2/3`, `|x|`, `n!`, `f'(x)`, `v_max`, `(1, 2)`, `[1, 2]`, `[1, 2; 3, 4]`, and
 * `sum(k, 1, n, k^2)`, `prod(…)`, `int(x, 0, 8, x^2)`, `int(x, x^2)`, `d(x, x^3)`, `lim(h, 0, …)`,
 * `cases(x < 0, -x, x)`, `when(x, x > 0)`, `fun(x, x^2)`.
 */

import { bin, call, neg, num, sym, type CmpOp, type Node } from '../../../src/lib/math/ast';
import { builtin } from '../../../src/lib/math/names';

const GREEK = [
  'alpha', 'beta', 'theta', 'phi', 'lambda', 'mu', 'sigma', 'omega', 'pi', 'tau', 'infinity'
];
const FORMS = ['sum', 'prod', 'int', 'd', 'lim', 'cases', 'when', 'fun'];

/** `gap`: there was a space in front, so `x^x (1 + x)` is a product and `f(x)` a call. */
type Token = { t: 'num' | 'name' | 'op' | 'end'; s: string; gap?: boolean };

function tokens(src: string): Token[] {
  const out: Token[] = [];
  const re = /\s*(?:(\d+\.?\d*(?:e-?\d+)?|\.\d+)|([a-zA-Z]+(?:_[a-zA-Z0-9]+)*)|(<=|>=|!=|\|\||[-+*/^()|,!'=<>;.\[\]]))/gy;
  let m: RegExpExecArray | null;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[1]) out.push({ t: 'num', s: m[1] });
    else if (m[2]) out.push(...words(m[2]));
    else out.push({ t: 'op', s: m[3], gap: /^\s/.test(m[0]) });
  }
  return [...out, { t: 'end', s: '' }];
}

/** `xsin` is not a word: letters fall apart unless they spell something known. */
function words(run: string): Token[] {
  const known = [...GREEK, ...FORMS, 'oo'].includes(run) || builtin(run) || run.includes('_');
  if (known || /^d[a-z]$/.test(run)) return [{ t: 'name', s: run }];
  return [...run].map((s) => ({ t: 'name', s }));
}

export function p(src: string): Node {
  const ts = tokens(src);
  let i = 0;
  const is = (s: string): boolean => ts[i].t === 'op' && ts[i].s === s;
  const eat = (s: string): void => {
    if (!is(s)) throw new Error(`expected ${s} at "${ts.slice(i).map((t) => t.s).join(' ')}" in "${src}"`);
    i++;
  };
  let bars = 0;

  const relation = (): Node => {
    const items = [sum()];
    const ops: CmpOp[] = [];
    while (ts[i].t === 'op' && ['<', '<=', '>', '>=', '=', '!='].includes(ts[i].s)) {
      ops.push(ts[i++].s as CmpOp);
      items.push(sum());
    }
    return ops.length ? { k: 'cmp', ops, items } : items[0];
  };
  const sum = (): Node => {
    let a = product();
    while (is('+') || is('-')) {
      const op = ts[i++].s as '+' | '-';
      a = bin(op, a, product());
    }
    return a;
  };
  const starts = (): boolean =>
    ts[i].t === 'num' || ts[i].t === 'name' || is('(') || is('[') || (is('|') && bars === 0);
  const product = (): Node => {
    let a = unary();
    for (;;) {
      if (is('*')) {
        i++;
        a = bin('dot', a, unary());
      } else if (is('/')) {
        i++;
        a = bin('/', a, unary());
      } else if (starts()) a = { k: 'bin', op: '*', a, b: power(), quiet: true };
      else return a;
    }
  };
  const unary = (): Node => {
    if (!is('-')) return power();
    i++;
    return neg(unary());
  };
  const power = (): Node => {
    const start = i;
    const a = postfix();
    if (!is('^')) return a;
    i++;
    return { ...bin('^', a, is('-') ? unary() : power()), at: [start, i] };
  };
  const postfix = (): Node => {
    let a = atom();
    while (is('!')) {
      i++;
      a = { k: 'fact', a };
    }
    return a;
  };
  const list = (end: string): Node[] => {
    const items = [relation()];
    while (is(',')) {
      i++;
      items.push(relation());
    }
    eat(end);
    return items;
  };
  const atom = (): Node => {
    const start = i;
    const t = ts[i++];
    if (t.t === 'num') return { k: 'num', v: Number(t.s), raw: t.s };
    if (t.t === 'op' && t.s === '(') {
      const items = list(')');
      return items.length === 1 ? items[0] : { k: 'vec', items };
    }
    if (t.t === 'op' && t.s === '[') {
      const rows = [[relation()]];
      while (!is(']')) {
        if (is(';')) rows.push([]);
        else if (!is(',')) eat(']');
        i++;
        rows[rows.length - 1].push(relation());
      }
      i++;
      return rows.length > 1 ? { k: 'mat', rows } : { k: 'list', items: rows[0] };
    }
    if (t.t === 'op' && t.s === '|') {
      bars++;
      const a = sum();
      bars--;
      eat('|');
      return { k: 'bars', double: false, a };
    }
    if (t.t !== 'name') throw new Error(`unexpected "${t.s}" in "${src}"`);
    if (t.s === 'oo') return sym('infinity');
    if (FORMS.includes(t.s) && is('(')) {
      i++;
      return form(t.s, list(')'));
    }
    const name = named(t.s);
    let primes = 0;
    while (is("'")) {
      i++;
      primes++;
    }
    const f: Node = primes ? { k: 'prime', a: name, n: primes } : name;
    if (!is('(') || ts[i].gap) return f;
    if (!builtin(t.s) && !primes && !/^[a-zA-Z](_|$)/.test(t.s)) return f;
    i++;
    const args = list(')');
    if (builtin(t.s) || primes) return call(f, ...args);
    return { k: 'call', f, args, maybe: true, at: [start, i] };
  };
  const result = relation();
  if (ts[i].t !== 'end') throw new Error(`left over "${ts[i].s}" in "${src}"`);
  return result;
}

function named(name: string): Node {
  const [base, ...labels] = name.split('_');
  return labels.reduce<Node>(
    (of, l) => ({ k: 'index', of, sub: [/^\d+$/.test(l) ? num(Number(l)) : sym(l)] }),
    sym(base)
  );
}

function form(name: string, xs: Node[]): Node {
  const v = xs[0].k === 'sym' ? xs[0].name : '';
  switch (name) {
    case 'sum':
    case 'prod':
      if (xs.length === 1) return call(name, xs[0]);
      return { k: 'big', op: name, v, from: xs[1], to: xs[2], body: xs[3] };
    case 'int':
      return xs.length === 2
        ? { k: 'int', v, body: xs[1] }
        : { k: 'int', v, from: xs[1], to: xs[2], body: xs[3] };
    case 'd':
      return { k: 'deriv', v, n: 1, body: xs[1] };
    case 'lim':
      return { k: 'lim', v, to: xs[1], body: xs[2] };
    case 'when':
      return { k: 'when', body: xs[0], cond: xs[1] };
    case 'fun':
      return {
        k: 'fun',
        params: xs.slice(0, -1).map((x) => (x.k === 'sym' ? x.name : '')),
        body: xs[xs.length - 1]
      };
    default: {
      const rows: { value: Node; when?: Node }[] = [];
      for (let i = 0; i + 1 < xs.length; i += 2) rows.push({ when: xs[i], value: xs[i + 1] });
      if (xs.length % 2) rows.push({ value: xs[xs.length - 1] });
      return { k: 'cases', rows };
    }
  }
}

const LEVEL = { sum: 1, product: 2, neg: 2, power: 4, atom: 5 };

/** The tree as one line of text: `2x cos(x) - x^2 sin(x)`, fractions as `(x + 1)/2`. */
export function show(n: Node): string {
  return text(n)[0];
}

function text(n: Node): [string, number] {
  const at = (k: Node, level: number): string => {
    const [s, l] = text(k);
    return l < level ? `(${s})` : s;
  };
  const all = (ks: Node[]): string => ks.map(show).join(', ');
  switch (n.k) {
    case 'num':
      return [n.raw ?? String(n.v), n.v < 0 ? LEVEL.neg : LEVEL.atom];
    case 'sym':
      return [n.name === 'infinity' ? 'oo' : n.name, LEVEL.atom];
    case 'index': {
      const isShort = n.sub.length === 1 && n.sub[0].k !== 'bin';
      return [`${at(n.of, 5)}_${isShort ? show(n.sub[0]) : `(${all(n.sub)})`}`, 5];
    }
    case 'str':
      return [JSON.stringify(n.s), 5];
    case 'neg':
      return [`-${at(n.a, 2)}`, 1.5];
    case 'bin':
      switch (n.op) {
        case '+':
        case '-':
          return [`${at(n.a, 1)} ${n.op} ${at(n.b, 1.7)}`, 1];
        case '/':
          return [`${at(n.a, 2)}/${at(n.b, 3)}`, 2];
        case '^':
          return [`${at(n.a, 4.5)}^${at(n.b, 4)}`, 4];
        case '*': {
          const [a, b] = [at(n.a, 2), at(n.b, 2.5)];
          const tight = /\d$/.test(a) && n.a.k !== 'bin' && /^[a-zA-Z(]/.test(b);
          return [tight ? a + b : `${a} ${b}`, 2.2];
        }
        case 'dot':
          return [`${at(n.a, 2)}*${at(n.b, 2.5)}`, 2.2];
        default:
          return [`${at(n.a, 3)} ${n.op} ${at(n.b, 3)}`, 2];
      }
    case 'call':
      return [`${at(n.f, 5)}(${all(n.args)})`, 5];
    case 'prime':
      return [at(n.a, 5) + "'".repeat(n.n), 5];
    case 'fact':
      return [`${at(n.a, 5)}!`, 5];
    case 'bars':
      return [n.double ? `||${show(n.a)}||` : `|${show(n.a)}|`, 5];
    case 'vec':
      return [`(${all(n.items)})`, 5];
    case 'list':
      return [`[${all(n.items)}]`, 5];
    case 'mat':
      return [`[${n.rows.map(all).join('; ')}]`, 5];
    case 'dots':
      return [`[${show(n.from)}${n.next ? `, ${show(n.next)}` : ''} ... ${show(n.to)}]`, 5];
    case 'run':
      return [`${show(n.from)} -> ${show(n.to)}`, 0];
    case 'big':
      return n.v === undefined
        ? [`${n.op}(${all([...(n.over ?? []), n.body])})`, 5]
        : [`${n.op}(${n.v}, ${show(n.from!)}, ${show(n.to!)}, ${show(n.body)})`, 5];
    case 'int':
      return [`int(${n.v}, ${n.from ? `${show(n.from)}, ${show(n.to!)}, ` : ''}${show(n.body)})`, 5];
    case 'deriv':
      return [`d${n.n > 1 ? n.n : ''}(${n.v}, ${show(n.body)})`, 5];
    case 'lim':
      return [`lim(${n.v}, ${show(n.to)}, ${show(n.body)})`, 5];
    case 'cases':
      return [`{${n.rows.map((r) => (r.when ? `${show(r.when)}: ` : '') + show(r.value)).join(', ')}}`, 5];
    case 'when':
      return [`${at(n.body, 2)} {${show(n.cond)}}`, 1];
    case 'cmp':
      return [n.items.map((x, i) => (i ? ` ${n.ops[i - 1]} ` : '') + at(x, 1)).join(''), 0.5];
    case 'logic':
      return [n.op === 'not' ? `not ${show(n.items[0])}` : n.items.map(show).join(` ${n.op} `), 0.4];
    case 'fun':
      return [`(${n.params.join(', ')} -> ${show(n.body)})`, 5];
    case 'hole':
      return ['?', 5];
  }
}
