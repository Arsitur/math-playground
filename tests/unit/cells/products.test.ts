import { describe, expect, test } from 'vitest';
import { gridOf, type Grid } from '../../../src/lib/objects/cells/grids';
import { productOf, sourcesOf, termsAt, usesOf, type Product } from '../../../src/lib/objects/cells/products';
import { mainPart } from '../../../src/lib/objects/inputs';
import { Sheet } from '../eval/sheet';

/** All lines next to one another, and how the last one comes out of the others. */
function last(...lines: string[]): { product: Product | null; grids: (Grid | null)[] } {
  const { world } = new Sheet(...lines);
  const grids = lines.map((_, i) => {
    const part = mainPart(world.read(`line${i}`));
    const grid = part ? gridOf(part, (names) => world.ask(`line${i}`, names)) : '';
    return typeof grid === 'string' ? null : grid;
  });
  const own = lines.length - 1;
  return { product: productOf(world.factors(`line${own}`), grids, own), grids };
}

describe('where the entries of a product come from', () => {
  test('a row of the first times a column of the second', () => {
    const { product } = last('A = [1, 2; 3, 4]', 'B = [5, 6; 7, 8]', 'C = A B');
    expect(product).toMatchObject({ left: { at: 0, flipped: false }, right: { at: 1, flipped: false } });
    expect(termsAt(product!, 1, 0)).toEqual([[3, 5], [4, 7]]);
    expect(sourcesOf(product!, 1, 0)).toEqual([{ at: 0, row: 1 }, { at: 1, col: 0 }]);
    // and the other way round: what one number of A has a say in
    expect(usesOf(product!, 2, 0, 1, 0)).toEqual([{ at: 2, row: 1 }]);
    expect(usesOf(product!, 2, 1, 1, 0)).toEqual([{ at: 2, col: 0 }]);
  });

  test('a matrix times a vector', () => {
    const { product } = last('A = [1, 2, 3; 4, 5, 6]', 'v = (1, 0, 2)', 'A v');
    expect(termsAt(product!, 1, 0)).toEqual([[4, 1], [5, 0], [6, 2]]);
    expect(sourcesOf(product!, 1, 0)).toEqual([{ at: 0, row: 1 }, { at: 1, col: 0 }]);
  });

  test('a matrix that stands there the other way round', () => {
    const { product } = last('Q = [1, 2; 3, 4; 5, 6]', 'K = [1, 0; 0, 1; 1, 1]', 'Q K^T');
    expect(product).toMatchObject({ left: { at: 0, flipped: false }, right: { at: 1, flipped: true } });
    expect(sourcesOf(product!, 0, 2)).toEqual([{ at: 0, row: 0 }, { at: 1, row: 2 }]);
    expect(termsAt(product!, 0, 2)).toEqual([[1, 1], [2, 1]]);
  });

  test('two vectors', () => {
    const { product } = last('v = (1, 2, 3)', 'w = (4, 5, 6)', 'v . w');
    expect(termsAt(product!, 0, 0)).toEqual([[1, 4], [2, 5], [3, 6]]);
    expect(sourcesOf(product!, 0, 0)).toEqual([{ at: 0, col: 0 }, { at: 1, col: 0 }]);
  });

  test('a matrix times itself', () => {
    const { product } = last('A = [1, 1; 0, 1]', 'A A');
    expect(product).toMatchObject({ left: { at: 0 }, right: { at: 0 } });
    expect(sourcesOf(product!, 0, 1)).toEqual([{ at: 0, row: 0 }, { at: 0, col: 1 }]);
  });

  test('nothing to point at', () => {
    expect(last('A = [1, 2; 3, 4]', '2 A').product).toBeNull();
    expect(last('A = [1, 2; 3, 4]', 'A + A').product).toBeNull();
    expect(last('A = [1, 2; 3, 4]', 'softmax(A)').product).toBeNull();
    expect(last('x = 3', 'x x').product).toBeNull();
    expect(last('i = 1 -> 3', 'j = 1 -> 3', 'i j').product).toBeNull();
  });
});
