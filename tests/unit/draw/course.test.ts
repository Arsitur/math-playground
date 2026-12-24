import { describe, expect, it } from 'vitest';
import { bandsOf, courseOf, isClose } from '../../../src/lib/draw/course';
import { looksOf } from '../../../src/lib/draw/plane';
import { PLANE, Sheet } from '../eval/sheet';

const swing = () => new Sheet('n = 0 -> 100', 'a_0 = 1', 'a_{n+1} = 0.9 a_n');

describe('points that come one after the other', () => {
  it('are a way when they are places of one running quantity', () => {
    const course = courseOf(swing().view('shapes', '(n, a_n)', PLANE));
    expect(course).toHaveLength(101);
    expect(course![1]).toEqual([1, 0.9]);
  });

  it('are none when there is one, a grid of them, or something else', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 1', 'y = 0 -> 2', 'dy = 1');
    for (const line of ['(1, 2)', '(x, y)', 'circle((x, 0), 1)', 'arrow((x, 0), (x, 1))']) {
      expect(courseOf(sheet.view('shapes', line)), line).toBeNull();
    }
    expect(courseOf(sheet.view('curve', 'x^2', PLANE))).toBeNull();
  });

  it('can be drawn as dots, as a line or as arrows', () => {
    const labels = (line: string) => looksOf(swing().views(line, PLANE)).map(({ label }) => label);
    expect(labels('(n, a_n)')).toEqual(['Auto', 'Dots', 'Line', 'Arrows']);
    expect(labels('(1, 2)')).toEqual(['Point', 'Arrow']);
  });

  it('are close when most of them are, whatever a few do', () => {
    const row = Array.from({ length: 60 }, (_, k) => [k, 0]);
    expect(isClose(row, 2)).toBe(true);
    expect(isClose(row, 0.5)).toBe(false);
    expect(isClose([...row.slice(0, 30), [500, 0], ...row.slice(30)], 2)).toBe(true);
    expect(isClose([...row, [NaN, 0], null], 2)).toBe(true);
    expect(isClose([[0, 0]], 2)).toBe(false);
  });
});

describe('the parts of a way, each in its own colour', () => {
  it('leave nothing out and begin where the last one ended', () => {
    for (const n of [2, 3, 47, 48, 49, 50, 1000, 12_345]) {
      const bands = bandsOf(n);
      expect(bands[0]).toMatchObject({ from: 0, share: 0 });
      expect(bands.at(-1)!.to).toBe(n - 1);
      bands.forEach(({ from, to }, k) => {
        expect(to).toBeGreaterThan(from);
        if (k) expect(from).toBe(bands[k - 1].to);
      });
      if (bands.length > 1) expect(bands.at(-1)!.share).toBe(1);
    }
  });
});
