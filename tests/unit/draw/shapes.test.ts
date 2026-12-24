import { describe, expect, it } from 'vitest';
import { labelOf } from '../../../src/lib/draw/shapes';

describe('what is written beside a shape', () => {
  it('looks like in a formula when it is a name', () => {
    expect(labelOf('x')).toEqual({ text: 'x', italic: true });
    expect(labelOf('dx')).toEqual({ text: 'dx', italic: true });
    expect(labelOf('ddf')).toEqual({ text: 'ddf', italic: true });
    expect(labelOf('theta')).toEqual({ text: 'θ', italic: true });
    expect(labelOf('x_1')).toEqual({ text: 'x₁', italic: true });
  });

  it('and like words when it is not', () => {
    for (const text of ['king', '3 m', 'x + 1', 'one step', '12', '']) {
      expect(labelOf(text)).toEqual({ text, italic: false });
    }
  });
});
