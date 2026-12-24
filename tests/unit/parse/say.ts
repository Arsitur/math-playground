import type { Node, Parsed, Statement } from '../../../src/lib/math/ast';
import { parse } from '../../../src/lib/math/parse';

/**
 * A tree on one line, so that a test can say what something means: `((x ^ 2) + 1)`. Shows all that
 * counts, and leaves out what only says how it was written: `at`, `raw`, `run`, `quiet`.
 *
 * A call that could also be a product has a question mark: `f?(x)`. So does what stands right
 * behind its brackets: `(x?((8 - x)) ^? 2)`.
 */
export function brief(node: Node | undefined): string {
  if (!node) return '';
  const all = (nodes: readonly Node[]): string => nodes.map(brief).join(', ');
  switch (node.k) {
    case 'num':
      return String(node.v);
    case 'sym':
      return node.name;
    case 'str':
      return JSON.stringify(node.s);
    case 'index':
      return `${brief(node.of)}${node.maybe ? '?' : ''}[${all(node.sub)}]`;
    case 'neg':
      return `-(${brief(node.a)})`;
    case 'bin':
      return `(${brief(node.a)} ${node.op}${node.maybe ? '?' : ''} ${brief(node.b)})`;
    case 'call':
      return `${brief(node.f)}${node.maybe ? '?' : ''}(${all(node.args)})`;
    case 'prime':
      return brief(node.a) + (node.maybe ? '?' : '') + "'".repeat(node.n);
    case 'fact':
      return `${brief(node.a)}${node.maybe ? '?' : ''}!`;
    case 'bars':
      return `${node.double ? 'norm' : 'size'}<${brief(node.a)}>`;
    case 'vec':
      return `${node.col ? 'column' : 'vector'}<${all(node.items)}>`;
    case 'mat':
      return `matrix<${node.rows.map(all).join('; ')}>`;
    case 'list':
      return `list<${all(node.items)}>`;
    case 'dots': {
      const { from, next, to } = node;
      return `list<${all(next ? [from, next] : [from])} ... ${brief(to)}>`;
    }
    case 'run':
      return `<${brief(node.from)} -> ${brief(node.to)}>`;
    case 'big': {
      const { v, from, to, over } = node;
      const under = v === undefined ? (over ? all(over) : '') : `${v}=${brief(from)}..${brief(to)}`;
      return `${node.op}{${under}}(${brief(node.body)})`;
    }
    case 'int': {
      const ends = node.from ? ` ${brief(node.from)}..${brief(node.to)}` : '';
      return `int{${node.v}${ends}}(${brief(node.body)})`;
    }
    case 'deriv': {
      const by = node.v + (node.n > 1 ? ` ${node.n}` : '');
      return `${node.partial ? 'partial' : 'slope'}{${by}}(${brief(node.body)})`;
    }
    case 'lim': {
      const side = node.side ? (node.side > 0 ? ' from above' : ' from below') : '';
      return `lim{${node.v} -> ${brief(node.to)}${side}}(${brief(node.body)})`;
    }
    case 'cases':
      return `cases<${node.rows
        .map(({ value, when }) => brief(value) + (when ? ` if ${brief(when)}` : ''))
        .join('; ')}>`;
    case 'when':
      return `(${brief(node.body)} where ${brief(node.cond)})`;
    case 'cmp': {
      const { ops, items } = node;
      return `<${items.map((item, i) => (i ? `${ops[i - 1]} ` : '') + brief(item)).join(' ')}>`;
    }
    case 'logic':
      return node.op === 'not'
        ? `not(${brief(node.items[0])})`
        : `(${node.items.map(brief).join(` ${node.op} `)})`;
    case 'fun':
      if (node.bar) return `bar{${node.params.join(', ')}}<${brief(node.body)}>`;
      return `(${node.params.join(', ')} => ${brief(node.body)})`;
    case 'hole':
      return '_';
  }
}

export function sayStatement(s: Statement): string {
  switch (s.k) {
    case 'define': {
      const params = s.params ? `(${s.params.join(', ')})` : '';
      const also = s.also ? ` also ${s.also.map(brief).join(' and ')}` : '';
      return `define ${s.name}${params} as ${brief(s.body)}${also}`;
    }
    case 'recur': {
      const shift = s.shift ? (s.shift > 0 ? `+${s.shift}` : s.shift) : '';
      return `define ${s.name}[${s.index}${shift}] as ${brief(s.body)}`;
    }
    case 'drive':
      return `drive ${s.name} to ${brief(s.to)}`;
    case 'relate':
      return `claim ${brief(s.cmp)}`;
    case 'show':
      return brief(s.body);
  }
}

export const say = (parsed: Parsed): string =>
  parsed.ok ? parsed.parts.map(sayStatement).join(' ; ') : `${parsed.why}: ${parsed.message}`;

/** What a line of LaTeX means, with some words known on the board. */
export const latex = (src: string, ...words: string[]): string =>
  say(parse(src, { words: new Set(words) }));

/** The same for something typed. */
export const typed = (src: string, ...words: string[]): string =>
  say(parse(src, { words: new Set(words), format: 'text' }));

/** The expression on a line that is nothing more than one. */
export function expression(parsed: Parsed): Node {
  if (!parsed.ok) throw new Error(`${parsed.why}: ${parsed.message}`);
  const [part, ...more] = parsed.parts;
  if (more.length || part?.k !== 'show') throw new Error(`Not an expression: ${say(parsed)}`);
  return part.body;
}
