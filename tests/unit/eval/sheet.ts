import { parse, statementLatex } from '../../../src/lib/math/parse';
import {
  isComplex,
  isList,
  isMatrix,
  isVector,
  type Value
} from '../../../src/lib/math/value';
import type { Line, Part, Reading, View, ViewOf } from '../../../src/lib/math/world-types';
import { World } from '../../../src/lib/math';

/** A piece of paper with math on it, written the way one would type it. */
export class Sheet {
  readonly world = new World();
  private count = 0;

  constructor(...lines: string[]) {
    for (const line of lines) this.write(line);
  }

  /** Adds a line and returns its id. All lines are in the same note unless told otherwise. */
  write(text: string, where: Partial<Line> = {}): string {
    const n = this.count++;
    const id = where.id ?? `line${n}`;
    this.world.set({
      owner: 'note',
      idea: null,
      at: { x: 0, y: 0 },
      order: n,
      ...where,
      id,
      src: this.latex(text)
    });
    return id;
  }

  /** The same with LaTeX, just as the editor hands it over. */
  tex(src: string): string {
    const id = this.write('0');
    this.world.set({ ...this.world.lines.get(id)!.line, src });
    return id;
  }

  /** Writes something else in the place of a line. */
  rewrite(id: string, text: string): void {
    const { line } = this.world.lines.get(id)!;
    this.world.set({ ...line, src: this.latex(text) });
  }

  private latex(text: string): string {
    const words = new Set([...this.world.lines.values()].flatMap((l) => l.words));
    const parsed = parse(text, { format: 'text', words });
    if (!parsed.ok) throw new Error(`"${text}" cannot be read: ${parsed.message}`);
    return parsed.parts.map(statementLatex).join(',\\ ');
  }

  read(id: string): Reading {
    return this.world.read(id);
  }

  /** A line as a function of these names. Here everything is worked out at once. */
  asked(id: string, names: readonly string[]): ((...at: number[]) => Value) | null {
    const f = this.world.ask(id, names);
    if (f === 'later') throw new Error(`${id} is late`);
    return f;
  }

  /** What the board says about one more line. */
  ask(text: string, where?: Partial<Line>): Reading {
    return this.read(this.write(text, where));
  }

  part(text: string, where?: Partial<Line>): Part {
    const { parts, problem, state } = this.ask(text, where);
    if (state !== 'ok') throw new Error(`"${text}": ${problem?.message ?? state}`);
    return parts.at(-1)!;
  }

  /** The value of an expression, as ordinary JavaScript. A family gives all its members. */
  value(text: string): unknown {
    const { family, value } = this.part(text);
    if (family) return Array.from(family.data as ArrayLike<Value>, plain);
    return value === undefined ? undefined : plain(value);
  }

  number(text: string): number {
    const x = this.value(text);
    if (typeof x !== 'number') throw new Error(`"${text}" is not a number: ${JSON.stringify(x)}`);
    return x;
  }

  problem(text: string): string {
    const { problem, state } = this.ask(text);
    if (state !== 'error') throw new Error(`"${text}" is ${state}, not an error`);
    return problem!.message;
  }

  views(text: string, where?: Partial<Line>, names?: readonly string[]): View[] {
    return this.world.view(this.write(text, where), names);
  }

  view<K extends View['k']>(k: K, text: string, where?: Partial<Line>, names?: readonly string[]): ViewOf<K> {
    const views = this.views(text, where, names);
    const found = views.find((v) => v.k === k);
    if (!found) throw new Error(`"${text}" shows ${views.map((v) => v.k).join(', ') || 'nothing'}`);
    return found as ViewOf<K>;
  }
}

export function plain(x: Value): unknown {
  if (isVector(x)) return [...x.v];
  if (isMatrix(x)) {
    return Array.from({ length: x.rows }, (_, r) => x.d.slice(r * x.cols, (r + 1) * x.cols));
  }
  if (isList(x)) return x.items.map(plain);
  if (isComplex(x)) return { re: x.re, im: x.im };
  return x;
}

/** Where lines typed inside a plane live. */
export const PLANE = { owner: 'plane', coords: ['x', 'y'] } as const;
