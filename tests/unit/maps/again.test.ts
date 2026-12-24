import { describe, expect, it } from 'vitest';
import { again } from '../../../src/lib/objects/maps/again';
import { statementLatex, parse } from '../../../src/lib/math/parse';
import { World } from '../../../src/lib/math';

const NONE: ReadonlySet<string> = new Set();
/** As it would be typed, to compare what was meant and not how it was spaced. */
const plain = (latex: string | undefined) => {
  const parsed = parse(latex ?? '');
  return parsed.ok ? parsed.parts.map(statementLatex).join() : null;
};

describe('doing the last thing once more', () => {
  it('puts the result where the input was', () => {
    const made = again('h=1+\\frac{1}{x}', 'x', new Set(['h']));
    expect(made).toEqual({ src: 'h_{2}=1+\\frac{1}{h}', isFirst: true });
  });

  it('goes on with the next number', () => {
    const made = again('h_{2}=1+\\frac{1}{h}', 'h', new Set(['h', 'h_2']));
    expect(plain(made?.src)).toBe(plain('h_{3}=1+\\frac{1}{h_{2}}'));
    expect(made?.isFirst).toBe(false);
  });

  it('never takes a name that is in use', () => {
    const made = again('h=x^2', 'x', new Set(['h', 'h_2', 'h_3']));
    expect(plain(made?.src)).toBe(plain('h_{4}=h^{2}'));
  });

  it('gives a line without a name one first', () => {
    const made = again('\\cos x', 'x', new Set(['h', 'u']));
    expect(made?.named).toBe('v=\\cos x');
    expect(plain(made?.src)).toBe(plain('v_{2}=\\cos v'));
  });

  it('keeps functions as functions', () => {
    const second = again('f\\left(x\\right)=\\frac{x}{2}+1', 'x', new Set(['f']));
    expect(plain(second?.src)).toBe(plain('f_{2}(x)=f(f(x))'));
    const third = again(second!.src, 'x', new Set(['f', 'f_2']));
    expect(plain(third?.src)).toBe(plain('f_{3}(x)=f(f_{2}(x))'));
  });

  it('takes a name with a word below it for what it is', () => {
    const made = again('v_{\\mathrm{new}}=\\frac{v}{2}', 'v', new Set(['v', 'v_new']));
    expect(plain(made?.src)).toBe(plain('h=\\frac{v_{\\mathrm{new}}}{2}'));
  });

  it('leaves letters alone that only count', () => {
    const made = again('s=\\sum_{x=1}^{3}x+x', 'x', new Set(['s']));
    expect(plain(made?.src)).toBe(plain('s_{2}=\\sum_{x=1}^{3}x+s'));
  });

  it.each([
    ['what does not use the line above', 'h=u+1', 'x'],
    ['a function of two numbers', 'f(x,y)=x+y', 'x'],
    ['an equation', 'x^2+y^2=1', 'x'],
    ['something that runs', 'h=0\\to x', 'x'],
    ['what cannot be read', 'h=1+', 'x'],
    ['nothing', '', 'x']
  ])('says no to %s', (_, src, on) => {
    expect(again(src, on, NONE)).toBeNull();
  });

  it('runs into the golden ratio', () => {
    const world = new World();
    const lines = ['x=3', 'h=1+\\frac{1}{x}'];
    const names = new Set(['x', 'h']);
    for (let k = 0; k < 24; k++) {
      const made = again(lines.at(-1)!, k ? (k === 1 ? 'h' : `h_${k}`) : 'x', names)!;
      lines.push(made.src);
      names.add(`h_${k + 2}`);
    }
    lines.forEach((src, order) =>
      world.set({ id: `l${order}`, owner: 'o', idea: null, at: { x: 0, y: 0 }, order, src })
    );
    const last = world.read(`l${lines.length - 1}`).parts[0].value as number;
    expect(last).toBeCloseTo((1 + Math.sqrt(5)) / 2, 8);
  });
});
