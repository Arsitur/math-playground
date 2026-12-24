import { describe, expect, test } from 'vitest';
import { gridOf } from '../../../src/lib/objects/cells/grids';
import { productOf } from '../../../src/lib/objects/cells/products';
import { sayAt } from '../../../src/lib/objects/cells/say';
import { mainPart } from '../../../src/lib/objects/inputs';
import { Sheet } from '../eval/sheet';

/** What is said about a cell of the last line, with the others next to it. */
function say([r, c]: [number, number], ...lines: string[]) {
  const { world } = new Sheet(...lines);
  const parts = lines.map((_, i) => mainPart(world.read(`line${i}`)));
  const grids = parts.map((part, i) => {
    const grid = part ? gridOf(part, (names) => world.ask(`line${i}`, names)) : '';
    return typeof grid === 'string' ? null : grid;
  });
  const own = lines.length - 1;
  const product = productOf(world.factors(`line${own}`), grids, own);
  return sayAt({ grid: grids[own]!, name: parts[own]?.name ?? null, caption: lines[own], product }, r, c);
}

describe('what is said about a cell', () => {
  test('an entry of a matrix, of a vector, and of something without a name', () => {
    expect(say([1, 0], 'A = [1, 2; 3, 4]')).toEqual([['A_{2,1}', '=3']]);
    expect(say([2, 0], 'v = (1, 2, 5)')).toEqual([['v_{3}', '=5']]);
    expect(say([0, 1], 'W_1 = [1, 2; 3, 4]')).toEqual([['(W_{1})_{1,2}', '=2']]);
    expect(say([0, 1], 'A = [1, 2; 3, 4]', '2 A')).toEqual([['(2 A)_{1,2}', '=4']]);
  });

  test('a product says how it is worked out', () => {
    expect(say([0, 1], 'A = [1, 2; 3, 4]', 'B = [5, -6; 7, 8]', 'C = A B')).toEqual([
      ['C_{1,2}', '=1\\cdot (-6)+2\\cdot 8=10']
    ]);
    const [[, long]] = say([0, 0], 'v = (1, 2, 3, 4, 5, 6)', 'w = (1, 1, 1, 1, 1, 1)', 'v . w');
    expect(long).toBe('=1\\cdot 1+2\\cdot 1+\\cdots+6\\cdot 1=21');
  });

  test('where quantities run, what they are there', () => {
    expect(say([1, 2], 'i = 1 -> 3', 'j = 1 -> 4', 'i j')).toEqual([['i', '=2'], ['j', '=3'], ['i j', '=6']]);
    expect(say([0, 2], 'x = 0 -> 2', 'dx = 0.5', 'y = x^2')).toEqual([['x', '=1'], ['y', '=1']]);
  });

  test('an equation is true there or not', () => {
    expect(say([0, 0], 'i = 1 -> 3', 'j = 1 -> 3', 'i = j').at(-1)).toEqual(['i = j', '\\text{ is true}']);
    expect(say([0, 1], 'i = 1 -> 3', 'j = 1 -> 3', 'i = j').at(-1)?.[1]).toBe('\\text{ is false}');
  });
});
