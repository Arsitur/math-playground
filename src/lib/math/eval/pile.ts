import { OPS } from '../num/ops';
import { call as callBuiltin } from '../num/builtins';
import { isShape, list, MathError, type Shape, type Value } from '../value';
import { Adder, addUp, type Writer } from './code';

export type FoldKind =
  | 'sum'
  | 'prod'
  | 'mean'
  | 'max'
  | 'min'
  | 'count'
  | 'median'
  | 'std'
  | 'var';

/** Values thrown together one by one, and what becomes of them. */
export interface Pile {
  add(x: Value): void;
  readonly total: Value;
}

export function newPile(kind: FoldKind): Pile {
  switch (kind) {
    case 'sum':
      return new Sum();
    case 'mean':
      return new Mean();
    case 'prod':
      return new Product();
    case 'max':
      return new Extreme(1);
    case 'min':
      return new Extreme(-1);
    case 'count':
      return new Count();
    default:
      return new Collection(kind);
  }
}

/** True counts as one, so a condition can be added up. */
const plain = (x: Value): Value => (typeof x === 'boolean' ? Number(x) : x);

class Sum implements Pile {
  private readonly numbers = new Adder();
  private rest: Value | undefined;
  private shapes: Shape[] | undefined;
  private n = 0;

  add(given: Value): void {
    const x = plain(given);
    this.n++;
    if (typeof x === 'number' && this.rest === undefined && !this.shapes) this.numbers.add(x);
    else if (this.shapes || (isShape(x) && this.n === 1)) this.addShape(x);
    else if (this.rest === undefined) this.rest = this.n === 1 ? x : OPS['+'](this.numbers.total, x);
    else this.rest = OPS['+'](this.rest, x);
  }

  private addShape(x: Value): void {
    if (!isShape(x)) throw new MathError('Shapes can only be added to other shapes.');
    (this.shapes ??= []).push(x);
  }

  get total(): Value {
    if (this.shapes) return { t: 'shape', k: 'group', items: this.shapes };
    return this.rest ?? this.numbers.total;
  }
}

class Mean implements Pile {
  private readonly sum = new Sum();
  private n = 0;

  add(x: Value): void {
    this.sum.add(x);
    this.n++;
  }

  get total(): Value {
    return this.n ? OPS['/'](this.sum.total, this.n) : NaN;
  }
}

class Product implements Pile {
  private value: Value = 1;

  add(given: Value): void {
    const x = plain(given);
    this.value =
      typeof x === 'number' && typeof this.value === 'number' ? this.value * x : OPS['*'](this.value, x);
  }

  get total(): Value {
    return this.value;
  }
}

class Extreme implements Pile {
  private best = NaN;

  constructor(private readonly sign: 1 | -1) {}

  add(given: Value): void {
    const x = plain(given);
    if (typeof x !== 'number') {
      throw new MathError('Only numbers have a largest and a smallest. For a vector, use its length.');
    }
    // members where it is not defined do not take part
    if (Number.isNaN(this.best) || x * this.sign > this.best * this.sign) {
      if (!Number.isNaN(x)) this.best = x;
    }
  }

  get total(): Value {
    return this.best;
  }
}

/** How many there are. Given conditions: how many of them hold. */
class Count implements Pile {
  private n = 0;

  add(x: Value): void {
    if (x !== false) this.n++;
  }

  get total(): Value {
    return this.n;
  }
}

class Collection implements Pile {
  private readonly items: Value[] = [];

  constructor(private readonly name: string) {}

  add(x: Value): void {
    this.items.push(plain(x));
  }

  get total(): Value {
    if (!this.items.length) return NaN;
    return callBuiltin(this.name, [list(this.items)], { random: () => 0 });
  }
}

export interface PileText {
  start: string;
  add: (x: string) => string;
  out: string;
}

/** The same as JavaScript text, for plain numbers. */
export function pileText(kind: FoldKind, w: Writer): PileText | undefined {
  const t = w.temp();
  switch (kind) {
    case 'sum':
      return addUp(w);
    case 'mean': {
      const sum = addUp(w);
      return {
        start: `${sum.start}let ${t}=0;`,
        add: (x) => `${sum.add(x)}${t}++;`,
        out: `(${t}?${sum.out}/${t}:NaN)`
      };
    }
    case 'prod':
      return { start: `let ${t}=1;`, add: (x) => `${t}*=${x};`, out: t };
    case 'max':
    case 'min': {
      const x = w.temp();
      const better = kind === 'max' ? '>' : '<';
      return {
        start: `let ${t}=NaN;`,
        add: (value) => `{const ${x}=${value};if(${x}${better}${t}||(${t}!==${t}))${t}=${x};}`,
        out: t
      };
    }
    case 'count':
      return { start: `let ${t}=0;`, add: (x) => `${x};${t}++;`, out: t };
    default:
      return undefined;
  }
}
