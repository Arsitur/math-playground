import { expect, test } from 'vitest';
import { fade, heatOf, mix, on, scaleFor } from '../../../src/lib/draw/colors';

const channels = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));

test('mixing keeps the ends and goes evenly between them', () => {
  expect(mix('#58c4dd', '#f4d345', 0)).toBe('#58c4dd');
  expect(mix('#58c4dd', '#f4d345', 1)).toBe('#f4d345');
  // to OKLab and back
  channels(mix('#58c4dd', '#58c4dd', 0.5)).forEach((c, k) => {
    expect(Math.abs(c - [0x58, 0xc4, 0xdd][k])).toBeLessThanOrEqual(1);
  });
  const [r, g, b] = channels(mix('#58c4dd', '#f4d345', 0.5));
  // green, not grey
  expect(g).toBeGreaterThan(r);
  expect(g).toBeGreaterThan(b);
  expect(fade('#58c4dd', 0.5)).toBe('rgb(88 196 221 / 0.5)');
});

test('a place on a ramp', () => {
  const ramp = ['a', 'b', 'c'];
  expect([-1, 0, 0.5, 1, 2, NaN].map((x) => on(ramp, x))).toEqual(['a', 'a', 'b', 'c', 'c', 'a']);
});

test('scales', () => {
  expect(scaleFor([1, 2, 3])).toEqual({ low: 1, high: 3, signed: false });
  expect(scaleFor([-1, 2, NaN])).toEqual({ low: -2, high: 2, signed: true });
  expect(scaleFor([NaN])).toBeNull();
  // one pole does not turn the rest into a single colour
  const wild = Array.from({ length: 1000 }, (_, k) => k / 1000);
  wild[500] = 1e9;
  expect(scaleFor(wild)!.high).toBeLessThan(2);
  const scale = { low: -2, high: 2, signed: true };
  expect([-9, -2, 0, 2, 9].map((v) => heatOf(v, scale))).toEqual([0, 0, 128, 255, 255]);
  expect(heatOf(5, { low: 5, high: 5, signed: false })).toBe(160);
});
