import { describe, expect, test } from 'vitest';
import { gridOf, isSame, type Grid } from '../../../src/lib/objects/cells/grids';
import { mainPart } from '../../../src/lib/objects/inputs';
import { Sheet } from '../eval/sheet';

/** What the last of some lines has to show. */
function shown(...lines: string[]): Grid | string {
  const { world } = new Sheet(...lines);
  const id = `line${lines.length - 1}`;
  return gridOf(mainPart(world.read(id))!, (names) => world.ask(id, names));
}

const numbers = (grid: Grid | string) => (typeof grid === 'string' ? grid : [...Array.from(grid.d)]);

describe('numbers in rows and columns', () => {
  test('matrices, vectors and lists', () => {
    expect(shown('A = [1, 2, 3; 4, 5, 6]')).toMatchObject({ rows: 2, cols: 3, d: [1, 2, 3, 4, 5, 6] });
    expect(shown('A = [1, 2; 3, 4]', 'v = (1, 1)', 'A v')).toMatchObject({ rows: 2, cols: 1, d: [3, 7] });
    expect(shown('L = [1, 4, 9, 16]')).toMatchObject({ rows: 1, cols: 4, d: [1, 4, 9, 16] });
    expect(shown('[(1, 2), (3, 4), (5, 6)]')).toMatchObject({ rows: 3, cols: 2, d: [1, 2, 3, 4, 5, 6] });
    expect(shown('s = 3 + 4')).toMatchObject({ rows: 1, cols: 1, d: [7] });
  });

  test('two counted quantities make a table, the first one downwards', () => {
    const grid = shown('i = 1 -> 3', 'j = 1 -> 4', 'i j') as Grid;
    expect(grid).toMatchObject({ rows: 3, cols: 4, down: { name: 'i' }, across: { name: 'j' } });
    expect(numbers(grid)).toEqual([1, 2, 3, 4, 2, 4, 6, 8, 3, 6, 9, 12]);
  });

  test('two that run smoothly make a map, with the second one upwards', () => {
    const grid = shown('x = 0 -> 2', 'y = 0 -> 3', 'dx = 1', 'dy = 1', '10 x + y') as Grid;
    expect(grid).toMatchObject({ across: { name: 'x' }, down: { name: 'y' } });
    expect([...Array.from(grid.down!.values)]).toEqual([2, 1, 0]);
    expect(numbers(grid)).toEqual([2, 12, 1, 11, 0, 10]);
  });

  test('one quantity makes a strip, and a vector for each of its values a column', () => {
    const strip = shown('n = 1 -> 5', 'n^2') as Grid;
    expect(strip).toMatchObject({ rows: 1, cols: 5, across: { name: 'n' } });
    expect(numbers(strip)).toEqual([1, 4, 9, 16, 25]);
    const columns = shown('n = 1 -> 3', '(n, n^2)') as Grid;
    expect(columns).toMatchObject({ rows: 2, cols: 3 });
    expect(numbers(columns)).toEqual([1, 2, 3, 1, 4, 9]);
  });

  test('an equation shows where it holds', () => {
    const grid = shown('i = 1 -> 4', 'j = 1 -> 4', 'mod(i j, 4) = 0') as Grid;
    expect(grid).toMatchObject({ rows: 4, cols: 4, yes: true });
    expect(numbers(grid)).toEqual([0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1]);
    expect(numbers(shown('n = 1 -> 6', 'mod(n, 2) = 0'))).toEqual([0, 1, 0, 1, 0, 1]);
  });

  test('it says why there is nothing to show', () => {
    expect(shown('f(x, y) = x y')).toMatch(/Let x run first/);
    expect(shown('i = 1 -> 3', 'j = 1 -> 3', 'k = 1 -> 3', 'i j k')).toMatch(/over i, j and k/);
    expect(shown('circle((0, 0), 1)')).toMatch(/no numbers/);
  });

  test('the same numbers are recognised, whatever they are called', () => {
    const [a, b] = [shown('[1, 2; 3, 4][0, 1; 1, 0]'), shown('[2, 1; 4, 3]')] as Grid[];
    expect(isSame(a, b)).toBe(true);
    expect(isSame(a, shown('[2, 1; 4, 3.001]') as Grid)).toBe(false);
    expect(isSame(a, shown('[2, 1, 4, 3]') as Grid)).toBe(false);
  });
});
