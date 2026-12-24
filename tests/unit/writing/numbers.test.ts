import { describe, expect, it } from 'vitest';
import { gripAt, retune } from '../../../src/lib/ui/math/grip';
import {
  atPlace,
  decimalsNeeded,
  isNudge,
  numberLatex,
  numberText,
  placeOnSlider,
  rangeFor,
  readNumber,
  roomFor,
  stepped,
  widthOf
} from '../../../src/lib/ui/math/numbers';
import { approach, bounce } from '../../../src/lib/ui/math/play';

describe('numbers as they are shown', () => {
  it.each([
    [8.9955005, '8.9955'],
    [27.331856, '27.3319'],
    [256 / 3, '85.3333'],
    [85.25, '85.25'],
    [0, '0'],
    [-0, '0'],
    [-0.25, '−0.25'],
    [3000, '3000'],
    [123456789, '123456789'],
    [0.1 + 0.2, '0.3'],
    [0.00012, '0.00012'],
    [1.2e-7, '1.2 × 10⁻⁷'],
    [1e-9, '10⁻⁹'],
    [6.02e23, '6.02 × 10²³'],
    [0.99999999, '1'],
    [Infinity, '∞'],
    [-Infinity, '−∞'],
    [NaN, 'not defined']
  ])('%f is %s', (x, text) => expect(numberText(x)).toBe(text));

  it('writes powers of ten in LaTeX', () => {
    expect(numberLatex(1.2e-7)).toBe('1.2\\cdot10^{-7}');
    expect(numberLatex(-1e12)).toBe('-10^{12}');
    expect(numberLatex(4)).toBe('4');
  });
});

describe('numbers as they are read', () => {
  it.each([
    ['10', 10],
    ['-2.5', -2.5],
    ['−3', -3],
    ['2,5', 2.5],
    ['pi', Math.PI],
    ['2pi', 2 * Math.PI],
    ['-pi/2', -Math.PI / 2],
    ['1/4', 0.25],
    ['1e-3', 0.001]
  ])('%s', (text, x) => expect(readNumber(text)).toBeCloseTo(x, 12));

  it.each(['', 'x', '1..2', '--1', 'pie', '2 3x'])('%s is not a number', (text) => {
    expect(readNumber(text)).toBeNaN();
  });
});

/** Takes the last run of digits in the source and drags it to `value`. */
function drag(src: string, value: number, decimals?: number, which = -1): string {
  const all = [...src.matchAll(/\d+(\.\d+)?/g)];
  const m = all.at(which)!;
  const grip = gripAt(src, [m.index, m.index + m[0].length]);
  return retune(src, grip, value, decimals ?? grip.decimals).src;
}

describe('dragging a number in a line', () => {
  it.each([
    ['dx=0.001', 0.002, 'dx=0.002'],
    ['a=3', 12, 'a=12'],
    ['a=3', -1, 'a=-1'],
    ['a=-3', -2, 'a=-2'],
    ['a=-3', 4, 'a=4'],
    ['x=0\\to3', -2, 'x=0\\to-2'],
    ['y=x^2+3', -2, 'y=x^2-2'],
    ['y=x^2-2', 1, 'y=x^2+1'],
    ['y=x^2-2', -5, 'y=x^2-5'],
    ['y=x^2+3', 0, 'y=x^2+0'],
    ['x^2', 10, 'x^{10}'],
    ['x^2', -1, 'x^{-1}'],
    ['x^{10}', 3, 'x^{3}'],
    ['x\\cdot3', -4, 'x\\cdot0'],
    ['\\frac{1}{2}', -1, '\\frac{1}{-1}'],
    ['\\left(1,2\\right)', -2, '\\left(1,-2\\right)'],
    ['a=0.5', 1, 'a=1.0'],
    ['a=0.5', -0.01, 'a=0.0']
  ])('%s to %f', (src, value, to) => expect(drag(src, value)).toBe(to));

  it('follows the number while its length changes', () => {
    let src = 'y=x^2+9';
    let grip = gripAt(src, [6, 7]);
    for (const value of [10, 11, 9, 0, -1, -12, 3]) ({ src, grip } = retune(src, grip, value, 0));
    expect(src).toBe('y=x^2+3');
    expect(grip.value).toBe(3);
  });

  it('never writes a number with an exponent', () => {
    expect(drag('dx=0.001', 1e-8, 8)).toBe('dx=0.00000001');
  });
});

describe('sliders', () => {
  it('starts with a range that has room on both sides', () => {
    expect(rangeFor(2, 'a')).toEqual([0, 5]);
    expect(rangeFor(3, 'a')).toEqual([0, 10]);
    expect(rangeFor(0.3, 't')).toEqual([0, 1]);
    expect(rangeFor(0, 't')).toEqual([0, 1]);
    expect(rangeFor(0, 'a')).toEqual([-5, 5]);
    expect(rangeFor(-2, 'a')).toEqual([-5, 5]);
    expect(rangeFor(5, 'n')).toEqual([1, 10]);
    expect(rangeFor(100, 'a')).toEqual([0, 200]);
  });

  it('puts every number where it can be found again', () => {
    for (const [value, name] of [[2, 'a'], [0.3, 't'], [5, 'n'], [0.001, 'dx'], [0.1, 'dr'], [-2, 'b']] as const) {
      const range = rangeFor(value, name);
      expect(atPlace(placeOnSlider(value, range, name), range, name)).toBeCloseTo(value, 10);
    }
  });

  it('moves nudges by factors and counting names by ones', () => {
    const nudge = rangeFor(0.1, 'dx');
    expect([0, 1 / 3, 2 / 3, 1].map((p) => atPlace(p, nudge, 'dx'))).toEqual([0.001, 0.01, 0.1, 1]);
    expect(placeOnSlider(0.1, nudge, 'dx')).toBeCloseTo(2 / 3, 10);
    const n = rangeFor(5, 'n');
    for (let p = 0; p <= 1; p += 0.07) expect(Number.isInteger(atPlace(p, n, 'n'))).toBe(true);
  });

  it('knows a nudge by its name', () => {
    for (const name of ['dx', 'dt', 'dtheta', 'dx_1', 'h']) expect(isNudge(name)).toBe(true);
    for (const name of ['d', 'data', 'det', 'x', 'distance', undefined]) expect(isNudge(name)).toBe(false);
  });
});

describe('dragging', () => {
  const walk = (from: number, dir: 1 | -1, decimals: number, times: number, nudge = false) => {
    const seen = [from];
    for (let i = 0; i < times; i++) seen.push(stepped(seen.at(-1)!, dir, decimals, nudge));
    return seen;
  };

  it('moves a number by its last digit, through zero', () => {
    expect(walk(0.2, -1, 1, 4)).toEqual([0.2, 0.1, 0, -0.1, -0.2]);
    expect(stepped(3, 5, 0)).toBe(8);
    expect(stepped(0.001, 2, 3)).toBe(0.003);
    // what was gained with finer steps is kept
    expect(stepped(3.1, 1, 0)).toBe(4.1);
  });

  it('never makes a nudge nothing', () => {
    expect(walk(0.3, -1, 1, 5, true)).toEqual([0.3, 0.2, 0.1, 0.09, 0.08, 0.07]);
    expect(walk(0.02, -1, 2, 3, true)).toEqual([0.02, 0.01, 0.009, 0.008]);
    expect(walk(0.12, -1, 2, 4, true)).toEqual([0.12, 0.11, 0.1, 0.09, 0.08]);
    expect(walk(1, -1, 0, 2, true)).toEqual([1, 0.9, 0.8]);
    expect(walk(-0.2, 1, 1, 2, true)).toEqual([-0.2, -0.1, -0.09]);
    expect(walk(0.5, -1, 1, 200, true).at(-1)).toBeGreaterThan(0);
    expect(stepped(0.5, -30, 1, true)).toBe(walk(0.5, -1, 1, 30, true).at(-1));
  });

  it('makes it larger again the same way', () => {
    expect(walk(0.08, 1, 1, 4, true)).toEqual([0.08, 0.09, 0.1, 0.2, 0.3]);
    expect(walk(0.25, 1, 2, 2, true)).toEqual([0.25, 0.26, 0.27]);
    // a nudge of zero is on its way to becoming one
    expect(stepped(0, 1, 1, true)).toBe(0.1);
  });

  it('leaves room for every number the slider can show', () => {
    for (const [value, name] of [[2, 'a'], [0.3, 't'], [5, 'n'], [0.5, 'dx'], [-2, 'b'], [100, 'k']] as const) {
      const range = rangeFor(value, name);
      const room = roomFor(range, name);
      for (let p = 0; p <= 1; p += 0.003) {
        const shown = String(atPlace(p, range, name));
        expect(widthOf(shown), `${name} ${shown}`).toBeLessThanOrEqual(room + 1e-9);
      }
    }
  });
});

describe('play', () => {
  it('goes to both ends and comes back', () => {
    const at = bounce(2, [0, 5], 'a');
    const seen = Array.from({ length: 200 }, (_, i) => at(i * 50)!);
    expect(Math.max(...seen)).toBe(5);
    expect(Math.min(...seen)).toBe(0);
    expect(seen[0]).toBe(2);
  });

  /** What it shows, one step after the other. */
  const steps = (from: number, to: number, near?: number): number[] => {
    const at = approach(from, to, near);
    const seen: number[] = [];
    for (let i = 0; at(i * 700 + 1) !== null; i++) seen.push(at(i * 700 + 1)!);
    return seen;
  };

  it('cuts a nudge in two as long as that can be seen, and leaves a round number behind', () => {
    expect(steps(0.5, 0)).toEqual([
      0.5, 0.25, 0.125, 0.0625, 0.03125, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002, 0.0001
    ]);
    expect(steps(0.1, 0).slice(0, 7)).toEqual([0.1, 0.05, 0.025, 0.0125, 0.00625, 0.005, 0.002]);
    expect(approach(0.5, 0)(1e6)).toBeNull();
  });

  it('ends exactly where the slider does', () => {
    expect(steps(0.5, 0, 0.001).slice(-2)).toEqual([0.002, 0.001]);
    expect(steps(0.001, 0, 0.0001)).toEqual([0.001, 0.0005, 0.00025, 0.000125, 0.0001]);
    expect(steps(0.5, 0, 1e-6).at(-1)).toBe(1e-6);
    // further than that already
    expect(steps(0.0005, 0, 0.001)).toEqual([0.0005]);
  });

  it('comes closer to any other place, from both sides', () => {
    expect(steps(3, 1).slice(0, 7)).toEqual([3, 2, 1.5, 1.25, 1.125, 1.1, 1.05]);
    expect(steps(3, 1).at(-1)).toBe(1.0005);
    expect(steps(0, 1).slice(-3)).toEqual([0.999, 0.9995, 0.9998]);
    // nothing to do when it is there already
    expect(steps(2, 2)).toEqual([]);
  });

  it('comes closer to numbers that never end', () => {
    const near = steps(2, Math.PI / 2);
    expect(near).toHaveLength(13);
    near.forEach((x, i) => {
      expect(decimalsNeeded(x)).toBeLessThan(9);
      if (i > 0) expect(Math.abs(x - Math.PI / 2)).toBeLessThan(Math.abs(near[i - 1] - Math.PI / 2));
    });
  });

  it('grows towards infinity', () => {
    expect(steps(4, Infinity).slice(0, 9)).toEqual([4, 8, 16, 32, 64, 100, 200, 500, 1000]);
    expect(steps(-1, -Infinity).slice(0, 3)).toEqual([-1, -2, -4]);
  });
});
