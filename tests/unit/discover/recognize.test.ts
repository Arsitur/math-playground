import { describe, expect, test } from 'vitest';
import { recognize } from '../../../src/lib/math/discover';
import { recognizeWithin } from '../../../src/lib/math/discover/recognize';
import { randomFrom } from '../../../src/lib/math/cas/sample';

const { PI, E, LN2, SQRT2, sqrt, log, exp, cbrt } = Math;

describe('recognize', () => {
  test.each([
    [256 / 3, '256/3', '\\frac{256}{3}'],
    [-256 / 3, '−256/3', '-\\frac{256}{3}'],
    [137 / 60, '137/60', '\\frac{137}{60}'],
    [5269 / 3600, '5269/3600', '\\frac{5269}{3600}'],
    [PI, 'π', '\\pi'],
    [9 * PI, '9π', '9 \\pi'],
    [(4 * PI) / 3, '4π/3', '\\frac{4 \\pi}{3}'],
    [2 / PI, '2/π', '\\frac{2}{\\pi}'],
    [PI ** 2 / 6, 'π²/6', '\\frac{\\pi^{2}}{6}'],
    [PI ** 4 / 90, 'π⁴/90', '\\frac{\\pi^{4}}{90}'],
    [PI - 3, 'π − 3', '\\pi - 3'],
    [sqrt(PI) / 2, '√π/2', '\\frac{\\sqrt{\\pi}}{2}'],
    [1 / sqrt(2 * PI), '1/√(2π)', '\\frac{1}{\\sqrt{2 \\pi}}'],
    [E, 'e', 'e'],
    [E ** 2, 'e²', 'e^{2}'],
    [1 - 1 / E, '1 − 1/e', '1 - \\frac{1}{e}'],
    [exp(1.5), 'e^(3/2)', 'e^{\\frac{3}{2}}'],
    [LN2, 'ln 2', '\\ln 2'],
    [3 * LN2, '3 ln 2', '3 \\ln 2'],
    [log(1.5), 'ln(3/2)', '\\ln\\left(\\frac{3}{2}\\right)'],
    [1 + LN2, '1 + ln 2', '1 + \\ln 2'],
    [SQRT2, '√2', '\\sqrt{2}'],
    [SQRT2 / 2, '√2/2', '\\frac{\\sqrt{2}}{2}'],
    [(1 + sqrt(5)) / 2, '(1+√5)/2', '\\frac{1 + \\sqrt{5}}{2}'],
    [2 - sqrt(3), '2 − √3', '2 - \\sqrt{3}'],
    [cbrt(2), '∛2', '\\sqrt[3]{2}'],
    [1.2020569031595942, 'ζ(3)', '\\zeta(3)'],
    [0.5772156649015329, 'γ', '\\gamma'],
    [Math.sin(1), 'sin 1', '\\sin 1']
  ])('%d looks like %s', (x, text, latex) => expect(recognize(x)).toEqual({ text, latex }));

  test('a little rounding noise does not hide it', () => {
    expect(recognize(SQRT2 * (1 + 1e-12))?.text).toBe('√2');
    expect(recognize(PI * (1 - 1.5e-12))?.text).toBe('π');
    // the area under x(8 - x), measured with a few thousand pieces and extrapolated
    expect(recognize(85.33333333333137)?.text).toBe('256/3');
  });

  test.each([
    0, 1, -3, 1024, 1e15, 0.5, 0.25, 85.25, 1.1, 0.001, 0.1 + 0.2, 2.9999999999999996, 1e-20,
    NaN, Infinity, -Infinity
  ])('%d needs no explanation', (x) => expect(recognize(x)).toBeNull());

  test.each([3.14, 3.1415, 3.14159, 1.618, 2.718, 0.333, 0.123456789])(
    '%d was typed with few digits, and is only what it says',
    (x) => expect(recognize(x)).toBeNull()
  );

  test.each<[string, (u: number) => number]>([
    ['between 0 and 1', (u) => u],
    ['up to 10', (u) => 10 * u],
    ['up to 1000', (u) => 1000 * u],
    ['of every size', (u) => 10 ** (8 * u - 4)]
  ])('20 000 random numbers %s look like nothing', (_, make) => {
    const next = randomFrom('recognize');
    const seen: string[] = [];
    for (let i = 0; i < 20_000; i++) {
      const x = make(next());
      const hint = recognize(x);
      if (hint) seen.push(`${x} = ${hint.text}`);
    }
    expect(seen.length, seen.join(', ')).toBeLessThanOrEqual(3);
  });

  test('of a number known to fewer digits, only the simplest things are said', () => {
    expect(recognizeWithin(PI / 4 + 3e-10, 1e-9)?.text).toBe('π/4');
    // 5269/3600 needs more digits than these to be more than a coincidence
    expect(recognizeWithin(5269 / 3600 + 3e-7, 1e-6)).toBeNull();
    const next = randomFrom('within');
    const seen: string[] = [];
    for (let i = 0; i < 20_000; i++) {
      const x = 10 * next();
      const hint = recognizeWithin(x, 1e-8);
      if (hint) seen.push(`${x} = ${hint.text}`);
    }
    expect(seen.length, seen.join(', ')).toBeLessThanOrEqual(3);
  });
});
