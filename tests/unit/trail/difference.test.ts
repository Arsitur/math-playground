import { describe, expect, it } from 'vitest';
import {
  changedLines,
  difference,
  halves,
  lengthOf
} from '../../../src/lib/trail/branch/difference';

const say = (...lines: [string, string][]) => difference(lines.map(([was, is]) => ({ was, is })));

describe('what is different in a branch', () => {
  it('finds the lines that no longer say the same', () => {
    const lines: Record<string, string> = {
      a: 'dx=0.1',
      b: 'dx = 0.01',
      c: 'f(x)=x^2',
      e: 'y=1',
      f: 'y = 1'
    };
    const pairs = [
      ['a', 'b'],
      ['e', 'f'],
      ['c', 'gone']
    ] as const;
    expect(changedLines(pairs, (id) => lines[id])).toEqual([{ was: 'dx=0.1', is: 'dx = 0.01' }]);
  });

  it('says a number that changed', () => {
    expect(say(['dx=0.1', 'dx=0.01'])).toBe('$dx$: $0.1 \\to 0.01$');
  });

  it('says a formula when it is short, and only its name when it is long', () => {
    expect(say(['f(x)=x^2', 'f(x)=x^3'])).toBe('$f(x)$: $x^2 \\to x^3$');
    const long = '\\frac{x^2+3x+1}{x^3-4x^2+2x+17}+\\sin x+\\cos x';
    expect(say(['f(x)=x^2', `f(x)=${long}`])).toBe('$f(x)$ is different');
    expect(say([long, `${long}+1`])).toBe('1 line changed');
    expect(say(['a+b', 'a-b'])).toBe('$a+b \\to a-b$');
  });

  it('counts what would be too much', () => {
    const n = (name: string): [string, string] => [`${name}=1`, `${name}=2`];
    expect(say(n('a'), n('b'), n('c'))).toBe('$a$: $1 \\to 2$, $b$: $1 \\to 2$, $c$: $1 \\to 2$');
    expect(say(n('a'), n('b'), n('c'), n('d'))).toBe('$a$: $1 \\to 2$, $b$: $1 \\to 2$ and 2 more');
    expect(say()).toBe('');
  });

  it('only splits at an equals sign of its own', () => {
    expect(halves('\\sum_{i=1}^{n}i')).toBeNull();
    expect(halves('S=\\sum_{i=1}^{n}i')).toEqual(['S', '\\sum_{i=1}^{n}i']);
    expect(halves('a\\ne b')).toBeNull();
    expect(halves('\\{x\\}=1')).toEqual(['\\{x\\}', '1']);
    expect(lengthOf('\\frac{1}{2}')).toBe(3);
  });
});
