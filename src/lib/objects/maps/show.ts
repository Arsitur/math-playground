import { board, live } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import type { MapsObject, MathRow } from '../../board/types';
import { ticksFor } from '../../draw/ticks';
import { walk, flatName } from '../../math/ast';
import { parse } from '../../math/parse';
import { rangeFor } from '../../ui/math/numbers';
import { fitting, freePlace, makeRoom, neighbours } from '../beside';
import { freshColor } from '../rows/rows';
import { madeFrom, reveal, viewThread, written } from '../show';
import { usual, withRows } from './changes';
import { byUse, inputsOf, isVaried, mainPart, tried, type Input } from '../inputs';
import type { Range } from './ranges';

/** Showing a line of math on number lines, together with what it is built on. */

/** Narrower than this, a new one could hardly be read. */
const LEAST = { w: 300, h: 90 };
/** More lines than this under one another say nothing any more. */
const MOST = 7;
/** Numbers that a line is tried with: whether it gives numbers, and whether they are different. */
const TRIED = [0.7, 1.9, 3.3, -1.3];

/** What comes out for them. Null when it is no number, and `slow` when nobody would wait for it. */
const numbers = (line: string, name: string): number[] | 'slow' | null => {
  const f = live.ask(line, [name]);
  if (typeof f !== 'function') return f && 'slow';
  return tried(() => {
    const values = TRIED.map((x) => f(x));
    return values.every((y) => typeof y === 'number') ? values : null;
  }, 'slow');
};
/** Whether they are different, as far as one can tell. */
const varies = (values: readonly number[] | 'slow'): boolean =>
  values === 'slow' || new Set(values.filter(Number.isFinite)).size > 1;

/** What a line is a function of, when that is clear and it gives numbers. */
export function inputFor(line: string): Input | null {
  const { kind } = mainPart(live.read(line)) ?? {};
  if (kind === 'claim' || kind === 'drive' || kind === 'running') return null;
  const all = byUse(inputsOf(live, line)).filter(({ name }) => !/^d./.test(name));
  const open = all.filter(({ is }) => is === 'open');
  const candidates = open.length ? open : all;
  const usual = candidates.filter(({ name }) => isVaried(name));
  const [input, other] = candidates.length === 1 ? candidates : usual;
  if (!input || other) return null;
  const values = numbers(line, input.name);
  return values && varies(values) ? input : null;
}

/** The lines it is built on that depend on the same input, each after those it is built on itself. */
function chainOf(line: string, name: string): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  const known: (number[] | 'slow' | null)[] = [numbers(line, name)];
  const isStep = (id: string, user: string): boolean => {
    const { kind, params = [] } = mainPart(live.read(id)) ?? {};
    if (kind === 'number' || kind === 'running' || kind === 'drive' || kind === 'claim') return false;
    // f is a stop on the way only when it gets the very number the first line has
    if (params.length && !(params[0] === name && callsWith(user, id, name))) return false;
    const values = numbers(id, name);
    if (!values || !varies(values)) return false;
    // the same thing with another name: `y = f(x)`
    const isKnown = known.some(
      (other) => Array.isArray(other) && values !== 'slow' && other.every((y, i) => Object.is(y, values[i]))
    );
    if (!isKnown) known.push(values);
    return !isKnown;
  };
  const visit = (id: string, user: string | null): void => {
    if (seen.has(id)) return;
    seen.add(id);
    live.sources(id).forEach((source) => visit(source, id));
    if (user !== null && isStep(id, user)) order.push(id);
  };
  visit(line, null);
  return [...order.slice(1 - MOST), line];
}

/** Whether a line contains `f(x)` with nothing else than x in it. */
function callsWith(line: string, f: string, x: string): boolean {
  const src = written(line)?.line.src;
  const name = mainPart(live.read(f))?.name;
  if (src === undefined || !name) return false;
  const parsed = parse(src, { words: new Set([name, x]) });
  let found = false;
  if (!parsed.ok) return false;
  for (const said of parsed.parts) {
    if (!('body' in said)) continue;
    walk(said.body, (n) => {
      if (n.k === 'call' && flatName(n.f) === name) found ||= n.args.length === 1 && flatName(n.args[0]) === x;
      return !found;
    });
  }
  return found;
}

/** What the first line runs over: something one would try, where the others have values. */
function rangeOf({ name, value, axis }: Input, line: string): Range {
  if (axis) return [axis.from, axis.to];
  const runs = live.runs(line, name);
  if (runs) return runs;
  if (value !== undefined) return rangeFor(value, name);
  const f = live.ask(line, [name]);
  const isThere = (x: number) => typeof f === 'function' && Number.isFinite(f(x));
  return tried(() => [-2.7, -1.6, -0.4].some(isThere), false) ? [-3, 3] : [0, 4];
}

/** Somewhere to the right of the middle, at a round number. */
function placeIn([from, to]: Range): number {
  const { step } = ticksFor(from, to, (to - from) / 6);
  return Number((Math.round((from + 0.6 * (to - from)) / step) * step).toPrecision(12)) + 0;
}

/** Puts a line on number lines, next to where it is written, after all that it is built on. */
export function showLine(line: string): void {
  const from = written(line);
  const input = inputFor(line);
  if (!from || !input) return;
  const { owner } = from;
  const { name } = input;
  const label = 'Show number lines';
  const made = madeFrom(owner.id).filter((o) => o.type === 'maps').reverse();

  const already = made.find((o) => o.rows.some((row) => row.ref === line));
  if (already) {
    reveal(already.id);
    board.select([already.id]);
    return;
  }

  const chain = chainOf(line, name);
  const added = (rows: readonly MathRow[]): MathRow[] => {
    const all = [...rows];
    for (const ref of chain) {
      const src = written(ref)?.line.src;
      if (src === undefined || all.some((row) => row.ref === ref)) continue;
      all.push({ id: newId(), src, ref, color: freshColor(all) });
    }
    return all;
  };

  const home = made.find((o) => o.name === name);
  if (home) {
    board.update<MapsObject>(home.id, withRows(home, added(home.rows)), label);
    reveal(home.id);
    return;
  }

  const range = rangeOf(input, line);
  const object = usual({
    name,
    range: [range[0], range[1]],
    at: input.value ?? placeIn(range),
    rows: added([])
  });
  const { span } = board.camera;
  const size = fitting(object, span, LEAST, true);
  const at = freePlace(owner, size, neighbours(owner), span);
  const gesture = board.gesture(label);
  makeRoom(gesture, owner, { ...at, ...size });
  const id = gesture.add({ ...object, ...size, ...at });
  gesture.add(viewThread(owner.id, id));
  gesture.commit();
  reveal(id, owner);
}
