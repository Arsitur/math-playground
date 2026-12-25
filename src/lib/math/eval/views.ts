import { flatName, type Node, type Statement } from '../ast';
import {
  complex,
  isFn,
  isList,
  isMatrix,
  isShape,
  isVector,
  MathError,
  matrix,
  type Matrix,
  type Shape,
  type Value
} from '../value';
import type { Axis, Relation, View } from '../world-types';
import { snapshot, type RunningAxis } from './axis';
import type { Bound, Entry, Proc } from './entry';
import { kindOf } from './kinds';
import { hasFactor } from './place';
import {
  asNumber,
  asPlace,
  eachMember,
  inPlane,
  placeOr,
  plotted,
  sampleOf,
  shapesIn,
  type One,
  type Plotted
} from './plot';
import { countedFrom, firstTerm, isStepwise, lastTerm } from './sequence';
import type { Info, World } from './world';

/**
 * What there is to see in a line, on a drawing whose axes have these names.
 *
 * Nothing is drawn unless somebody puts the line on a plane or in space. What it then looks like
 * follows from what it is: `f(x)` is a curve, `f(x) dx` strips, a matrix moves the whole plane.
 */
export function viewsOf(world: World, info: Info, names: readonly string[]): View[] {
  return world.onBehalfOf(info, () =>
    info.entries.flatMap((entry) => {
      world.settle(entry);
      if (entry.error || !entry.bound) return [];
      try {
        return new Painter(world, names).views(entry, entry.bound);
      } catch (e) {
        if (e instanceof MathError) return [];
        throw e;
      }
    })
  );
}

const FULL_TURN: [number, number] = [0, 2 * Math.PI];
const ANGLES = new Set(['theta', 'phi']);
/** Terms to begin with, of a sequence that nobody counts through. */
const TERMS = 21;
const MOST_TERMS = 2000;
/** Terms that are built from each other are not worked out further than this just to be seen. */
const FAR = 20_000;

class Painter {
  private readonly inSpace: boolean;

  constructor(
    private readonly world: World,
    private readonly names: readonly string[]
  ) {
    this.inSpace = names.length === 3;
  }

  views(entry: Entry, bound: Bound): View[] {
    switch (entry.role) {
      case 'drive':
        return [];
      case 'running':
        return bound.needs.size ? [] : [{ k: 'ticks', axis: snapshot(entry.axis!) }];
      case 'number':
        return this.single(entry, entry.value);
      case 'function':
        return bound.needs.size ? [] : this.function(entry, bound);
      case 'sequence':
        return bound.needs.size ? [] : this.sequence(entry, bound);
      case 'relation':
        return this.relation(entry, bound);
      case 'claim':
        return this.claim(entry, bound);
      case 'value':
      case 'show':
        if (bound.arity || bound.needs.size) return this.open(entry, bound);
        return this.overAxes(entry, bound) ?? this.asItIs(entry, bound);
    }
  }

  // ---------------------------------------------------------------- functions

  private function(entry: Entry, bound: Bound): View[] {
    const { params } = entry;
    const f = plotted(this.world, entry, bound, params.map((_, k) => k));
    return this.eachPlot(entry, bound.axes, params, f);
  }

  /** Something that depends on the axes, or on names nobody has given a value. */
  private open(entry: Entry, bound: Bound): View[] {
    const { names } = this;
    const coords = bound.arity ? entry.line.coords! : [];
    const inputs = [
      ...coords.map((name, slot) => ({ name, slot })).filter(({ slot }) => bound.reads.includes(slot)),
      ...[...bound.needs].map(([name, slot]) => ({ name, slot }))
    ];
    // in a line of its own drawing, every other name has to have a value
    if (coords.length && bound.needs.size) return [];
    if (!inputs.length) return this.single(entry, plotted(this.world, entry, bound, [])());
    if (inputs.every(({ name }) => names.includes(name))) {
      inputs.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
    }
    const [{ name, slot }] = inputs;
    const start = inputs.length === 1 ? countedFrom(entry.body!, name, entry.line, this.world) : undefined;
    if (start !== undefined) return this.terms(entry, bound, name, start, undefined, slot);
    const f = plotted(this.world, entry, bound, inputs.map(({ slot }) => slot));
    return this.eachPlot(entry, bound.axes, inputs.map(({ name }) => name), f);
  }

  /**
   * With `w = 0.9` on the board, `L` is one number. But on axes `w` and `L` it is what it would be
   * for every other `w`. Undefined when it has nothing to do with the axes.
   */
  private overAxes(entry: Entry, { on, axes }: Bound): View[] | undefined {
    const { names, world } = this;
    const isOne = ({ role, value, num }: Entry) => role === 'number' || (role === 'value' && num === value);
    const inputs = names.filter((name) => {
      const other = name === entry.name ? undefined : on.get(name);
      return other && isOne(other);
    });
    const isNumber = axes.length ? entry.data instanceof Float64Array : typeof entry.value === 'number';
    if (!inputs.length || !isNumber) return undefined;
    const bound = world.asking(entry, inputs);
    if (!bound || inputs.some((name) => !bound.needs.has(name))) return undefined;
    const f = plotted(world, entry, bound, inputs.map((name) => bound.needs.get(name)!));
    return this.eachPlot(entry, bound.axes, inputs, f);
  }

  private asItIs(entry: Entry, bound: Bound): View[] {
    return bound.axes.length ? this.family(entry, bound) : this.single(entry, entry.value);
  }

  /** One drawing for each value of whatever runs in it. */
  private eachPlot(
    entry: Entry,
    axes: readonly RunningAxis[],
    inputs: readonly string[],
    f: Plotted
  ): View[] {
    return eachMember(axes).flatMap((one) =>
      this.plot(entry, inputs, one.as(f)).map((view) =>
        one.member ? { ...view, member: one.member } : view
      )
    );
  }

  private plot(entry: Entry, inputs: readonly string[], f: Plotted): View[] {
    const { inSpace, names } = this;
    const [first, second] = inputs;
    if (inputs.length === 1) {
      if (first === 'z' && !names.includes('z')) return this.complexMap(f);
      const known = this.interval(entry, first);
      const out = this.sample(entry, f, 1, known);
      if (typeof out === 'number') {
        const g = (u: number) => asNumber(f(u));
        if (this.isPolar(entry, first)) {
          const round = (t: number) => [g(t) * Math.cos(t), g(t) * Math.sin(t)];
          return [{ k: 'trace', f: round, domain: known ?? FULL_TURN, name: first }];
        }
        const along = first === names[1] && first !== names[0] ? 'y' : 'x';
        if (inSpace) return [{ k: 'height', f: along === 'y' ? (_, y) => g(y) : (x) => g(x) }];
        return [{ k: 'curve', along, f: g, name: first }];
      }
      if (!asPlace(out)) return [];
      const wide: [number, number] = names.includes(first) ? [-10, 10] : FULL_TURN;
      return [{ k: 'trace', f: (t) => placeOr(f(t)), domain: known ?? wide, name: first }];
    }

    const out = this.sample(entry, f, inputs.length);
    const place = (...at: number[]) => placeOr(f(...at));
    if (inputs.length === 2) {
      if (typeof out === 'number') return [{ k: 'height', f: (x, y) => asNumber(f(x, y)) }];
      const to = asPlace(out)?.length;
      if (to === 3 && inSpace) {
        const u = this.interval(entry, first) ?? FULL_TURN;
        const v = this.interval(entry, second) ?? FULL_TURN;
        return [{ k: 'sheet', f: place, u, v, names: [first, second] }];
      }
      return to === 2 ? [{ k: 'field', f: place }, { k: 'map', f: place, other: true }] : [];
    }
    if (inputs.length === 3 && inSpace && asPlace(out)?.length === 3) {
      return [{ k: 'field', f: place }, { k: 'map', f: place, other: true }];
    }
    return [];
  }

  /** Whether a plain number that comes out is only a complex one that happens to be real. */
  private isComplex({ body, line, params }: Entry): boolean {
    const inputs = { has: (name: string) => params.includes(name) };
    return !!body && kindOf(body, line, this.world, inputs) === 'complex';
  }

  /** `f(z) = z²` moves every point of the plane. */
  private complexMap(f: Plotted): View[] {
    return [{ k: 'map', f: (x, y) => placeOr(f(complex(x, y))) }];
  }

  /** `r = 1 + cos θ`, on a plane that is not about `θ` itself. */
  private isPolar(entry: Entry, input: string): boolean {
    return (
      ANGLES.has(input) &&
      (entry.name === 'r' || entry.name === 'rho') &&
      !this.names.includes(input) &&
      !this.inSpace
    );
  }

  /** Where a name runs, if it runs on the board. */
  private interval(entry: Entry, name: string): [number, number] | undefined {
    const { world } = this;
    const running = world.lookup(name, entry.line);
    if (!running?.axis) return undefined;
    world.settle(running);
    world.follow(entry, running);
    const { from, to } = running.axis;
    if (running.error || !(from !== to) || Number.isNaN(from)) return undefined;
    return [Math.min(from, to), Math.max(from, to)];
  }

  // ---------------------------------------------------------------- equations

  private relation(entry: Entry, bound: Bound): View[] {
    if (bound.needs.size) return [];
    const { slope, graph, sides } = bound;
    const coords = entry.coords!;
    const all = coords.map((_, k) => k);
    if (slope) {
      const f = plotted(this.world, entry, slope, all);
      return this.each(slope, (one) => ({ k: 'slopes', f: numbers(one.as(f)) }));
    }
    if (graph) {
      const k = coords.indexOf(graph.of);
      const inputs = coords.filter((_, j) => j !== k);
      const slots = all.filter((j) => j !== k);
      const f = plotted(this.world, entry, graph.proc, slots);
      if (coords.length === 2) {
        const along = k === 1 ? 'x' : 'y';
        const [name] = inputs;
        const start = countedFrom(entry.body ?? sides!.nodes[1], name, entry.line, this.world);
        if (start !== undefined) return this.terms(entry, graph.proc, name, start, undefined, slots[0]);
        return this.each(graph.proc, (one) => ({ k: 'curve', along, f: numbers(one.as(f)), name }));
      }
      if (k === 2) return this.each(graph.proc, (one) => ({ k: 'height', f: numbers(one.as(f)) }));
    }
    return this.compared(entry, bound, all, sides!.ops);
  }

  /** `x² + y² = 4` in a note, where nobody has said what `x` and `y` are. */
  private claim(entry: Entry, bound: Bound): View[] {
    const { names } = this;
    const { ops, items } = bound.sides!;
    const open = [...bound.needs];
    if (!open.length || open.length > names.length) return [];
    if (open.length === 1) {
      // each side is a curve of its own, and the solutions are where they meet
      const [[name, slot]] = open;
      const isAxis = names.includes(name);
      if (isAxis && ops.length === 1 && ops[0] !== '=') {
        const slots = names.map((n) => (n === name ? slot : -1));
        return this.compared(entry, bound, slots, ops);
      }
      return items.flatMap((side) => {
        const f = plotted(this.world, entry, { ...bound, run: side.run, go: undefined }, [slot]);
        return this.eachPlot(entry, side.axes, [name], f);
      });
    }
    const known = open.every(([name]) => names.includes(name));
    if (known) open.sort(([a], [b]) => names.indexOf(a) - names.indexOf(b));
    const slots = known
      ? names.map((n) => bound.needs.get(n) ?? -1)
      : open.map(([, slot]) => slot);
    return this.compared(entry, bound, slots, ops);
  }

  private compared(
    entry: Entry,
    bound: Bound,
    slots: readonly number[],
    ops: readonly string[]
  ): View[] {
    // `1 <= r <= 2` ends where it says, and `1 < r < 2` does not
    const op = ops.length === 1 ? ops[0] : ops.every((op) => op.endsWith('=')) ? '<=' : '<';
    if (!/^([<>]=?|=)$/.test(op)) return [];
    const f = plotted(this.world, entry, bound, slots);
    if (this.inSpace) return this.each(bound, (one) => ({ k: 'solid', f: numbers(one.as(f)), op: op as Relation }));
    const sides = bound.sides!.items.map((side) =>
      plotted(this.world, entry, { ...bound, run: side.run, go: undefined }, slots)
    );
    return this.each(bound, (one) => {
      const all = sides.map((side) => numbers(one.as(side)));
      const size = (x: number, y: number) => Math.max(...all.map((side) => Math.abs(side(x, y))));
      return { k: 'implicit', f: numbers(one.as(f)), op: op as Relation, size };
    });
  }

  private each({ axes }: Proc, make: (one: One) => View): View[] {
    return eachMember(axes).map((one) => {
      const view = make(one);
      return one.member ? { ...view, member: one.member } : view;
    });
  }

  // ---------------------------------------------------------------- values

  /** What kind of thing comes out. */
  private sample(entry: Entry, f: Plotted, inputs: number, near?: readonly [number, number]): Value {
    const out = sampleOf(f, inputs, near);
    return typeof out === 'number' && this.isComplex(entry) ? complex(out, 0) : out;
  }

  /** Many values at once: one for each member of whatever runs. */
  private family(entry: Entry, { axes }: Bound): View[] {
    const data = this.isComplex(entry) ? inPlane([...entry.data!], true) : entry.data!;
    const kept = axes.map(snapshot);
    const [ax, ay] = kept;
    if (!(data instanceof Float64Array)) {
      const isFlat = data.every((x) => isShape(x) || asPlace(x));
      const shapes = isFlat ? undefined : data.flatMap(shapesIn);
      const n = shapes?.length ?? data.length;
      if (!n) return [];
      const at = (i: number): Shape => (shapes ? shapes[i] : shapesIn(data[i])[0]);
      return [{ k: 'shapes', n, at, axes: kept }];
    }
    const { body } = entry;
    const isPiece = (axis: Axis) => hasFactor(body!, `d${axis.name}`);
    if (kept.length === 1) {
      const along = ax.name === this.names[1] && ax.name !== this.names[0] ? 'y' : 'x';
      if (!isPiece(ax)) return [{ k: 'dots', along, x: ax.values, y: data, axis: ax }];
      const step = axes[0].stride;
      const h = data.map((piece) => piece / step);
      return [{ k: 'strips', along, x: ax.values, h, axis: ax }];
    }
    if (kept.length > 2) return [];
    const solid = isPiece(ax) && isPiece(ay);
    const base = solid ? axes[0].stride * axes[1].stride : 1;
    const h = solid ? data.map((piece) => piece / base) : data;
    return [{ k: 'cells', x: ax, y: ay, h, solid }];
  }

  private single(entry: Entry, value: Value): View[] {
    if (typeof value === 'number' && Number.isFinite(value) && this.isComplex(entry)) value = complex(value, 0);
    if (typeof value === 'number') return this.number(entry, value);
    if (isMatrix(value)) return this.matrix(entry, value);
    if (isFn(value)) return this.plot(entry, this.names.slice(0, value.arity), value.call);
    if (isList(value)) return this.histogram(entry, value.items) ?? this.list(entry, value.items);
    if (isVector(value) && value.v.length > 3) {
      return [{ k: 'grid', m: matrix(value.v.length, 1, value.v) }];
    }
    const shapes = shapesIn(value);
    return shapes.length ? [{ k: 'shapes', n: 1, at: () => shapes[0], axes: [] }] : [];
  }

  private number(entry: Entry, value: number): View[] {
    const { inSpace, names } = this;
    const all: View[] = [{ k: 'number', value }];
    if (!inSpace && entry.name !== undefined && Number.isFinite(value)) {
      const k = names.indexOf(entry.name);
      // `x = 3` is a line across the plane
      if (k >= 0) all.push({ k: 'curve', along: k ? 'x' : 'y', f: () => value, name: names[1 - k] });
    }
    const { body } = entry;
    return body && entry.role !== 'number' ? [...all, ...this.madeOf(entry, body)] : all;
  }

  /** The pieces of a Σ, the area of an ∫. */
  private madeOf(entry: Entry, body: Node): View[] {
    const { world } = this;
    if (body.k === 'neg') return this.madeOf(entry, body.a);
    if (body.k === 'int' && body.from && body.to) {
      const { v, from, to } = body;
      const curve = world.aside(entry, 'curve', () => functionOf(v, body.body));
      const ends = world.aside(entry, 'ends', () => ({
        k: 'show',
        body: { k: 'list', items: [from, to] }
      }));
      if (curve.error || ends.error || !isList(ends.value) || !curve.bound) return [];
      const [a, b] = ends.value.items.map(asNumber);
      if (curve.bound.needs.size || Number.isNaN(a) || Number.isNaN(b)) return [];
      const f = numbers(plotted(world, curve, curve.bound, [0]));
      const along = v === this.names[1] && v !== this.names[0] ? 'y' : 'x';
      return [
        { k: 'area', along, f, from: a, to: b, name: v },
        { k: 'curve', along, f, name: v, edge: true }
      ];
    }
    if (body.k === 'big' && body.v !== undefined && body.from && body.to) {
      const { v, from, to } = body;
      const term = world.aside(entry, 'term', () => functionOf(v, body.body));
      const ends = world.aside(entry, 'ends', () => ({
        k: 'show',
        body: { k: 'list', items: [from, to] }
      }));
      if (term.error || ends.error || !isList(ends.value) || !term.bound?.arity) return [];
      if (term.bound.needs.size) return [];
      const [a, b] = ends.value.items.map(asNumber);
      return this.terms(term, term.bound, v, a, Math.min(b, a + 60));
    }
    const isSum = body.k === 'call' && flatName(body.f) === 'sum' && body.args.length === 1;
    if (body.k !== 'big' && !isSum) return [];
    const inside = body.k === 'big' ? body.body : body.args[0];
    const cond = body.k === 'big' ? body.over?.find((n) => n.k === 'cmp') : undefined;
    const pieces = world.aside(entry, 'pieces', () => ({
      k: 'show',
      body: cond ? { k: 'when', body: inside, cond } : inside
    }));
    if (pieces.error || !pieces.bound || pieces.bound.needs.size) return [];
    if (!pieces.bound.axes.length) return [];
    return this.family(pieces, pieces.bound);
  }

  private matrix(entry: Entry, m: Matrix): View[] {
    const n = this.names.length;
    const grid: View = { k: 'grid', m };
    if (m.rows !== n || m.cols !== n) return [grid];
    const f = (...at: number[]) =>
      Array.from({ length: n }, (_, r) => at.reduce((sum, x, c) => sum + m.d[r * n + c] * x, 0));
    return [{ k: 'map', f, m, steps: this.steps(entry, n) }, { ...grid, other: true }];
  }

  /** `A B` first does `B` and then `A`. */
  private steps(entry: Entry, n: number): Matrix[] | undefined {
    const { body } = entry;
    const factors = body ? factorsOf(body) : [];
    if (factors.length < 2) return undefined;
    const all = factors.map((node, k) => this.world.aside(entry, `factor ${k}`, () => ({ k: 'show', body: node })));
    const values = all.map((e) => e.value);
    const isStep = (x: Value): x is Matrix => isMatrix(x) && x.rows === n && x.cols === n;
    return all.every((e) => !e.error) && values.every(isStep) ? values.reverse() : undefined;
  }

  /** `hist(L, n)` stands over the values it has counted, and not over 1, 2, 3 … */
  private histogram(entry: Entry, counts: readonly Value[]): View[] | undefined {
    const { world, inSpace } = this;
    const { body, line } = entry;
    const isOurs = ['hist', 'min', 'max'].every((name) => !world.lookup(name, line));
    if (inSpace || !isOurs || body?.k !== 'call' || flatName(body.f) !== 'hist') return undefined;
    const [counted] = body.args;
    const furthest = ['min', 'max'].map((name): Node => ({ k: 'call', f: { k: 'sym', name }, args: [counted] }));
    const ends = world.aside(entry, 'ends', () => ({ k: 'show', body: { k: 'list', items: furthest } }));
    if (ends.error || !isList(ends.value)) return undefined;
    let [from, to] = ends.value.items.map(asNumber);
    if (!Number.isFinite(from + to)) return undefined;
    // all the same: they are in the middle
    if (from === to) [from, to] = [from - 0.5, to + 0.5];
    const step = (to - from) / counts.length;
    const x = Float64Array.from(counts, (_, k) => from + k * step);
    const axis = { line: line.id, name: nameIn(counted) ?? 'x', from, to, step, values: x, counting: false };
    return [{ k: 'strips', along: 'x', x, h: Float64Array.from(counts, asNumber), axis, counts: true }];
  }

  private list(entry: Entry, items: readonly Value[]): View[] {
    if (!items.length) return [];
    if (items.every((x) => typeof x === 'number')) {
      const axis = counted(entry, 'i', 1, items.length);
      return [{ k: 'dots', along: 'x', x: axis.values, y: Float64Array.from(items), axis }];
    }
    const rows = items.map((x) => (isList(x) ? x.items : isVector(x) && x.v.length > 3 ? x.v : []));
    const cols = rows[0].length;
    if (cols && rows.every((r) => r.length === cols && r.every((x) => typeof x === 'number'))) {
      return [{ k: 'grid', m: matrix(rows.length, cols, rows.flat() as number[]) }];
    }
    const shapes = inPlane(items).flatMap(shapesIn);
    return shapes.length ? [{ k: 'shapes', n: shapes.length, at: (i) => shapes[i], axes: [] }] : [];
  }

  // ---------------------------------------------------------------- sequences

  private sequence(entry: Entry, bound: Bound): View[] {
    if (entry.st.k !== 'recur') return [];
    const { index } = entry.st;
    return this.terms(entry, bound, index, firstTerm(entry), lastTerm(this.world, entry, index));
  }

  /** The values of something for `n = first … last`, or as far as one can see. */
  private terms(entry: Entry, proc: Proc, index: string, first: number, last?: number, slot = 0): View[] {
    const { names } = this;
    const end = Math.min(last ?? first + TERMS - 1, first + MOST_TERMS - 1);
    if (proc.axes.length || !(end >= first)) return [];
    const axis = counted(entry, index, first, end);
    const f = plotted(this.world, entry, proc, [slot]);
    const values = Array.from(axis.values, (n) => f(n));
    if (values.every((x) => typeof x === 'number')) {
      const along = index === names[1] && index !== names[0] ? 'y' : 'x';
      const far = isStepwise(entry) ? first + FAR : Infinity;
      const more = (n: number) => (n <= far ? asNumber(f(n)) : NaN);
      const y = Float64Array.from(values);
      return [{ k: 'dots', along, x: axis.values, y, axis, ...(last === undefined && { more }) }];
    }
    const places = inPlane(values).map(asPlace);
    if (places.every((p) => p !== undefined)) {
      const path: Shape = { t: 'shape', k: 'path', pts: places };
      const at = (i: number): Shape => ({ t: 'shape', k: 'point', p: places[i] });
      return [
        { k: 'shapes', n: 1, at: () => path, axes: [] },
        { k: 'shapes', n: places.length, at, axes: [axis] }
      ];
    }
    const shapes = values.flatMap(shapesIn);
    return shapes.length ? [{ k: 'shapes', n: shapes.length, at: (i) => shapes[i], axes: [axis] }] : [];
  }
}

const numbers =
  (f: Plotted) =>
  (...at: number[]): number =>
    asNumber(f(...at));

const functionOf = (v: string, body: Node): Statement => ({
  k: 'define',
  name: 'f',
  params: [v],
  body,
  lhs: { k: 'sym', name: 'f' }
});

/** The matrices of a product, from left to right. */
function factorsOf(node: Node): Node[] {
  if (node.k !== 'bin' || (node.op !== '*' && node.op !== 'dot')) return [node];
  return [...factorsOf(node.a), ...factorsOf(node.b)];
}

/** What `c_j` or `c` is about. */
const nameIn = (node: Node): string | undefined =>
  node.k === 'sym' ? node.name : node.k === 'index' ? nameIn(node.of) : undefined;

/** An axis for things that are numbered. */
function counted(entry: Entry, name: string, from: number, to: number): Axis {
  const values = Float64Array.from({ length: Math.floor(to - from) + 1 }, (_, k) => from + k);
  return { line: entry.line.id, name, from, to, step: 1, values, counting: true };
}
