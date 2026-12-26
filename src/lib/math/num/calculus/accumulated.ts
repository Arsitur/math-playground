import { asOne } from '../choices';
import { alone } from './accuracy';
import { integral } from './integral';

type Fn = (x: number) => number;

/** So many equal pieces, at least, between where it begins and where it ends. */
const PIECES = 64;
const MOST = 1000;

/**
 * F(x) = ∫ f from one place to x, for whoever compares F at hundreds of places that are nearly the
 * same. Those areas share almost everything, so each of them is put together from a half, a quarter, an
 * eighth … that are kept, and the bit that is left. The same x always has the same area, whatever has
 * been asked for before: otherwise F(x) - F(x) would not be 0.
 */
export class Accumulated {
  /** For every size of a piece: what is known up to the nth of them, from the last corner before it. */
  private readonly known = new Map<number, number[]>();
  /** Up to where somebody has asked for it lately. In (F(x + h) - F(x))/h the x stays the same. */
  private readonly asked = new Map<number, number>();

  constructor(
    private readonly f: Fn,
    private readonly from: number
  ) {}

  upTo = (to: number): number => asOne(() => this.asked.get(to) ?? this.workOut(to));

  private workOut(to: number): number {
    const { asked } = this;
    const sum = this.sum(to);
    if (asked.size >= MOST) asked.clear();
    asked.set(to, sum);
    return sum;
  }

  private sum(to: number): number {
    const { f, from } = this;
    const length = to - from;
    if (!length || !Number.isFinite(length)) return integral(f, from, to);
    const piece = (Math.sign(length) * 2 ** Math.floor(Math.log2(Math.abs(length)))) / PIECES;
    const n = Math.floor(length / piece);
    let [sum, k] = [0, 0];
    for (let some = PIECES; some >= 1; some /= 2) if (n & some) sum += this.between(piece, k, (k += some));
    const last = from + n * piece;
    if (last !== to) sum += alone(() => integral(f, last, to));
    // what cannot be put together may still have an area: that is for others to say
    return Number.isFinite(sum) ? sum : integral(f, from, to);
  }

  private between(piece: number, k: number, n: number): number {
    const { f, from, known } = this;
    let row = known.get(piece);
    if (!row) known.set(piece, (row = []));
    return (row[n] ??= alone(() => integral(f, from + k * piece, from + n * piece)));
  }
}
