import type { Asked } from './around';
import { HURRIED, LOST, Patience, turnNow } from './patience';

/** More values than this are forgotten, all at once. */
const MOST = 400_000;

/**
 * What a function has said, for everybody who draws it: what one plane knows, another one does not
 * have to work out.
 */
export class Memory<T> {
  readonly #f: Asked<T>;
  /** Its value where it has none. */
  readonly #nothing: T;
  readonly #patience: Patience;
  /** By the third, the second and the first number. */
  readonly #known = new Map<number, Map<number, Map<number, unknown>>>();
  /** Those of the row that was asked about last. */
  #row = { y: NaN, z: NaN, values: new Map<number, unknown>() };
  #size = 0;

  constructor(f: Asked<T> | ((x: number) => T), nothing: T, patience = new Patience()) {
    this.#f = f as Asked<T>;
    this.#nothing = nothing;
    this.#patience = patience;
  }

  /** How long one value takes (ms). */
  get pace(): number {
    return this.#patience.pace;
  }

  /** The function itself, of one number, and of two or three. */
  readonly one = (x: number): T => {
    const known = this.#look(x, 0, 0);
    return this.#said(known === undefined ? this.#keep(x, () => (this.#f as (x: number) => T)(x)) : known);
  };
  readonly more = (x: number, y: number, z?: number): T => {
    const known = this.#look(x, y, z ?? 0);
    if (known !== undefined) return this.#said(known);
    return this.#said(this.#keep(x, () => (z === undefined ? this.#f(x, y) : this.#f(x, y, z))));
  };

  /** What is known about a place, without working anything out. */
  known(x: number, y = 0, z = 0): T | undefined {
    const value = this.#known.get(z)?.get(y)?.get(x);
    return value === LOST || value === HURRIED ? undefined : (value as T | undefined);
  }

  /** All values of a function of one number that are known by now. */
  *all(): Generator<readonly [x: number, value: T]> {
    for (const [x, value] of this.#rowOf(0, 0)) if (value !== LOST && value !== HURRIED) yield [x, value as T];
  }

  /** Before something new is drawn: not everything is worth keeping. */
  tidy(): void {
    if (this.#size <= MOST) return;
    this.#known.clear();
    this.#row = { y: NaN, z: NaN, values: new Map() };
    this.#size = 0;
  }

  #look(x: number, y: number, z: number): unknown {
    const value = this.#rowOf(y, z).get(x);
    // there is more time for it now
    return value === HURRIED && !turnNow()?.quick ? undefined : value;
  }

  /** Works it out, for the row that was looked at last. */
  #keep(x: number, find: () => T): unknown {
    const { values } = this.#row;
    const value = this.#patience.wait(find);
    if (!values.has(x)) this.#size++;
    values.set(x, value);
    return value;
  }

  #said(value: unknown): T {
    if (value !== LOST && value !== HURRIED) return value as T;
    this.#patience.missed(value);
    return this.#nothing;
  }

  #rowOf(y: number, z: number): Map<number, unknown> {
    if (this.#row.y === y && this.#row.z === z) return this.#row.values;
    let level = this.#known.get(z);
    if (!level) this.#known.set(z, (level = new Map()));
    let values = level.get(y);
    if (!values) level.set(y, (values = new Map()));
    this.#row = { y, z, values };
    return values;
  }
}

const memories = new WeakMap<object, Memory<unknown>>();

export function memoryOf<T>(f: Asked<T> | ((x: number) => T), nothing: T): Memory<T> {
  let memory = memories.get(f);
  if (!memory) memories.set(f, (memory = new Memory<unknown>(f, nothing)));
  return memory as Memory<T>;
}
