import {
  flatName,
  mapChildren,
  walk,
  type Cmp,
  type Node,
  type Parsed,
  type Statement
} from '../ast';
import { builtin, isNudge } from '../names';
import type { Line, Tune } from '../world-types';
import type { Entry } from './entry';

/** `3`, `-3`: a number that can be dragged. */
export function literal(node: Node): number | undefined {
  if (node.k === 'num') return node.v;
  return node.k === 'neg' && node.a.k === 'num' ? -node.a.v : undefined;
}

export function tuneOf(line: Line, node: Node): Tune | undefined {
  const value = literal(node);
  return value === undefined || !node.at ? undefined : { line: line.id, at: node.at, value };
}

export interface Said {
  st: Statement;
  /** Names that stand for anything in it: the inputs of the function it is about. */
  forAll: readonly string[];
}

/** The statements of a line, with the claims hidden in a chain: `a = b = c` also says `b = c`. */
export function unchain(parts: readonly Statement[]): Said[] {
  const all: Said[] = [];
  for (const st of parts) {
    if (st.k !== 'define' || !st.also?.length) {
      all.push({ st, forAll: [] });
      continue;
    }
    const { also, ...first } = st;
    const cmp: Cmp = { k: 'cmp', ops: also.map(() => '='), items: [st.body, ...also], at: st.at };
    all.push({ st: first, forAll: [] }, { st: { k: 'relate', cmp, at: st.at }, forAll: st.params ?? [] });
  }
  return all;
}

/** `N(x, y) = 0` without the 0, for a function that no formula describes. */
export const headOf = (parsed: Parsed): Parsed =>
  parsed.ok
    ? {
        ...parsed,
        parts: parsed.parts.map((st) => (st.k === 'define' ? { ...st, body: { k: 'hole' } } : st))
      }
    : parsed;

/** Settles what a statement is, as far as that can be said without looking at other lines. */
export function assignRole(entry: Entry): void {
  const { st, line } = entry;
  const { coords } = line;
  entry.name = undefined;
  entry.coords = undefined;
  entry.tune = undefined;
  switch (st.k) {
    case 'show':
    case 'drive':
      entry.role = st.k;
      return;
    case 'relate':
      entry.role = 'claim';
      if (coords?.some((x) => mentionsFreely(st.cmp, x))) {
        entry.role = 'relation';
        entry.coords = coords;
      }
      return;
    case 'recur':
      entry.role = 'sequence';
      entry.name = `${st.name}_`;
      return;
    case 'define': {
      const { body } = st;
      if (body.k !== 'run' && !entry.params.length && coords?.includes(st.name)) {
        // `y = x^2` inside a plane is a curve
        entry.role = 'relation';
        entry.coords = coords;
        return;
      }
      if (isAboutKnown(st)) {
        entry.role = 'claim';
        return;
      }
      entry.name = st.name;
      if (entry.params.length) entry.role = 'function';
      else if (body.k === 'run') entry.role = 'running';
      else if (literal(body) !== undefined) {
        entry.role = 'number';
        entry.num = literal(body)!;
        entry.value = entry.num;
        entry.tune = tuneOf(line, body);
      } else entry.role = 'value';
    }
  }
}

/**
 * `norm(v) = 5` says something about a function that is there already: nobody makes a function
 * without its inputs. Nor out of itself, so `det(AB) = det(A) det(B)` is a claim too. A line like
 * `area(r) = pi r^2` makes a new one. But everybody means the same by `dot(u, v)`, and
 * `dot(u, v) = norm(u) norm(v) cos(theta)` is a rule to try.
 */
export function isAboutKnown({ name, params, body }: Extract<Statement, { k: 'define' }>): boolean {
  const known = builtin(name);
  if (!params || !known) return false;
  const [least, most] = known.args;
  if (known.group === 'vectors' && params.length >= least && params.length <= most) return true;
  const used = new Set<string>();
  walk(body, (n) => {
    const said = flatName(n);
    if (said !== null) used.add(said);
    // the v of v_1
    if (n.k === 'call' && n.f.k === 'sym') used.add(n.f.name);
  });
  return used.has(name) || !params.every((p) => used.has(p));
}

/**
 * The second definition of a name in the same place says that both are equal. So does a definition
 * of something that already follows from the rest: `df = 2x dx`.
 */
export function makeClaim(entry: Entry, rival?: Entry): void {
  const { st } = entry;
  entry.role = 'claim';
  entry.name = undefined;
  entry.tune = undefined;
  entry.rival = rival;
  entry.forAll = st.k === 'recur' ? [st.index] : entry.params;
}

/** `x` or `dx`, outside of anything that has an `x` of its own. */
function mentionsFreely(node: Node, name: string): boolean {
  let found = false;
  walk(node, (n) => {
    if (n.k === 'sym' && (n.name === name || n.name === `d${name}`)) found = true;
    if (flatName(n) === name) found = true;
    if ('v' in n && n.v === name) return false;
    return !found && !(n.k === 'fun' && n.params.includes(name));
  });
  return found;
}

/** In `dy/dx = F` and `y′ = F` with a `y` nobody knows, the names of the axes. */
export function slopeAxes(cmp: Cmp): [string, string] | undefined {
  if (cmp.ops.length !== 1 || cmp.ops[0] !== '=') return undefined;
  for (const side of cmp.items) {
    if (side.k === 'bin' && side.op === '/') {
      const [a, b] = [flatName(side.a), flatName(side.b)];
      if (a && b && isNudge(a) && isNudge(b)) return [b.slice(1), a.slice(1)];
    }
    if (side.k === 'deriv' && side.n === 1) {
      const y = flatName(side.body);
      if (y) return [side.v, y];
    }
  }
  return undefined;
}

/** Whether two statements say the same thing, letter by letter, wherever they stand. */
export function sameStatement(a: Statement, b: Statement): boolean {
  return JSON.stringify(a, withoutPlaces) === JSON.stringify(b, withoutPlaces);
}

const withoutPlaces = (key: string, value: unknown): unknown => (LOOKS.has(key) ? undefined : value);

/** What only says how it was written. */
const LOOKS = new Set(['at', 'raw', 'quiet', 'brackets', 'run']);

/** A copy that no longer says where it came from. */
export const unplaced = (node: Node): Node => {
  const { at: _, ...rest } = mapChildren(node, unplaced);
  return rest as Node;
};
