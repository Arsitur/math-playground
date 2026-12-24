import {
  complex,
  isComplex,
  isMatrix,
  isVector,
  matrix,
  vector,
  type Complex,
  type Matrix,
  type Value,
  type Vector
} from '../value';
import { lower } from './complex';
import { add } from './ops';
import { Total } from './total';

/** Adds one thing after the other, every entry of a vector as carefully as a number. */
export class Sum {
  private readonly numbers = new Total();
  private entries: Entries | undefined;
  /** What has no entries, or not the same ones. */
  private rest: Value | undefined;
  private isEmpty = true;

  add(x: Value): void {
    const { isEmpty } = this;
    this.isEmpty = false;
    if (this.rest !== undefined) this.rest = add(this.rest, x);
    else if (this.entries) {
      if (!this.entries.add(x)) this.start(add(this.entries.value, x));
    } else if (typeof x === 'number') this.numbers.add(x);
    else if (isEmpty) this.start(x);
    else if (isComplex(x)) {
      this.start(x);
      this.entries!.add(this.numbers.value);
    } else this.start(add(this.numbers.value, x));
  }

  private start(x: Value): void {
    this.entries = Entries.of(x);
    if (!this.entries) this.rest = x;
  }

  get value(): Value {
    return this.rest ?? this.entries?.value ?? this.numbers.value;
  }
}

class Entries {
  private readonly parts: readonly Total[];
  private isColumn = true;

  static of(x: Value): Entries | undefined {
    if (!isVector(x) && !isMatrix(x) && !isComplex(x)) return undefined;
    const all = new Entries(x);
    all.add(x);
    return all;
  }

  private constructor(private readonly like: Vector | Matrix | Complex) {
    this.parts = this.entriesOf(like)!.map(() => new Total());
  }

  /** False when this has no entries of the same kind. */
  add(x: Value): boolean {
    const xs = this.entriesOf(x);
    if (!xs) return false;
    for (let k = 0; k < xs.length; k++) this.parts[k].add(xs[k]);
    if (isVector(x) && !x.col) this.isColumn = false;
    return true;
  }

  private entriesOf(x: Value): readonly number[] | undefined {
    const { like } = this;
    if (isVector(like)) return isVector(x) && x.v.length === like.v.length ? x.v : undefined;
    if (isMatrix(like)) {
      return isMatrix(x) && x.rows === like.rows && x.cols === like.cols ? x.d : undefined;
    }
    if (typeof x === 'number') return [x, 0];
    return isComplex(x) ? [x.re, x.im] : undefined;
  }

  get value(): Value {
    const { like } = this;
    const xs = this.parts.map((part) => part.value);
    if (isVector(like)) return vector(xs, this.isColumn);
    if (isMatrix(like)) return matrix(like.rows, like.cols, xs);
    return lower(complex(xs[0], xs[1]));
  }
}
