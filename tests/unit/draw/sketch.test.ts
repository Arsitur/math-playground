import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beat } from '../../../src/lib/math/clock';
import { around } from '../../../src/lib/draw/around';
import { carried } from '../../../src/lib/draw/carried';
import { Frame, type Window } from '../../../src/lib/draw/frame';
import type { Picture, Setting } from '../../../src/lib/draw/picture';
import { pictureOf } from '../../../src/lib/draw/plane';
import { isAsking, Sketch as AnySketch, soon as anySoon } from '../../../src/lib/draw/sketch';
import { onPlane } from '../../../src/lib/objects/plane/craft';
import type { View, ViewOf } from '../../../src/lib/math/world-types';

class Sketch extends AnySketch<Setting, Picture> {
  constructor(view: View) {
    super(onPlane, view);
  }
  get frame() {
    return this.drawnFor?.frame;
  }
}
const soon = (view: View, setting: Setting, ms: number) => anySoon(onPlane, view, setting, ms);

const USUAL: Window = { x0: -5, x1: 5, y0: -4, y1: 4 };
const setting = (window = USUAL, more: Partial<Setting> = {}): Setting => ({
  frame: new Frame(window, 500, 400),
  names: ['x', 'y'],
  ...more
});

// time only passes where something is said to take a while, so nobody has to wait for it here
let clock = 0;
beforeEach(() => {
  clock = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterEach(() => vi.restoreAllMocks());

/** Takes this long (ms), like the area under something that is an area itself. */
function slowly<T>(ms: number, value: T): T {
  const step = Math.min(ms / 10, 5);
  for (const end = clock + ms - step / 2; clock < end; ) {
    clock += step;
    beat();
  }
  return value;
}

/** Counts how often a function was asked about every place. */
function counted<A extends number[], T>(f: (...at: A) => T) {
  const asked = new Map<string, number>();
  const count = (...at: A): T => {
    const key = at.join();
    asked.set(key, (asked.get(key) ?? 0) + 1);
    return f(...at);
  };
  return Object.assign(count, { asked, most: () => Math.max(0, ...asked.values()) });
}

const curve = (f: (x: number) => number): ViewOf<'curve'> => ({ k: 'curve', along: 'x', f, name: 'x' });

/** Draws until nothing is left to do, in slices of so many milliseconds. */
function finish(sketch: Sketch, ms = 10): number {
  let slices = 0;
  for (; sketch.state === 'open' && slices < 5000; slices++) sketch.work(ms);
  return slices;
}

describe('a picture that is drawn bit by bit', () => {
  const VIEWS: Record<string, View> = {
    curve: curve((x) => Math.sin(3 * x) / x),
    'a curve with gaps': curve((x) => Math.sqrt(Math.sin(x)) + Math.floor(x)),
    area: { k: 'area', along: 'x', f: Math.cos, from: 0, to: 3, name: 'x' },
    trace: { k: 'trace', f: (t) => [3 * Math.cos(t), 2 * Math.sin(3 * t)], domain: [0, 7], name: 't' },
    equation: { k: 'implicit', f: (x, y) => x * x + y * y * y - 3 * x * y - 1, op: '=' },
    inequality: { k: 'implicit', f: (x, y) => y - Math.sin(x), op: '<' },
    sequence: {
      k: 'dots',
      along: 'x',
      x: Float64Array.of(1, 2),
      y: Float64Array.of(1, 0.5),
      axis: { name: 'n', from: 1, to: 2, step: 1, counting: true, values: Float64Array.of(1, 2) } as never,
      more: (n) => 1 / n
    }
  };

  it('is in the end the same as one that is drawn in one go', () => {
    for (const [name, quickly] of Object.entries(VIEWS)) {
      const view = around(quickly, {
        one: (f) => (u) => slowly(0.1, f(u)),
        more: (f) => (x, y) => slowly(0.01, f(x, y))
      });
      const sketch = new Sketch(view);
      sketch.aim(setting(), '');
      expect(finish(sketch, 1), name).toBeGreaterThan(name === 'sequence' ? 0 : 5);
      expect(sketch.state, name).toBe('done');
      expect(sketch.isPoor, name).toBe(false);
      const whole = pictureOf(view, setting());
      expect(sketch.picture!.paths, name).toEqual(whole.paths);
      expect(sketch.picture!.spots, name).toEqual(whole.spots);
      expect(Object.keys(whole).filter((key) => !sketch.picture![key as keyof Picture] && key !== 'covers'), name).toEqual([]);
    }
  });

  it('asks about every place only once', () => {
    const f = counted((x: number) => slowly(0.2, Math.sin(x * x)));
    const sketch = new Sketch(curve(f));
    sketch.aim(setting(), '');
    expect(finish(sketch, 3)).toBeGreaterThan(10);
    expect(f.most()).toBe(1);
    const g = counted((x: number, y: number) => slowly(0.01, x * x + y * y - 4));
    const circle = new Sketch({ k: 'implicit', f: g, op: '=' });
    circle.aim(setting(), '');
    expect(finish(circle, 2)).toBeGreaterThan(10);
    expect(g.most()).toBe(1);
    // the first rough ones help the last one: together they ask hardly more than it does alone
    const h = counted((x: number, y: number) => x * x + y * y - 4);
    pictureOf({ k: 'implicit', f: h, op: '=' }, setting());
    expect(g.asked.size).toBeLessThan(1.35 * h.asked.size);
  });

  it('stops when its time is over, and has something to show early', () => {
    const sketch = new Sketch(curve((x) => slowly(2, Math.cos(x))));
    sketch.aim(setting(), '');
    let first = 0;
    for (let slices = 0; sketch.state === 'open'; slices++) {
      const start = performance.now();
      const isNews = sketch.work(10);
      // one value may still be on its way when the time is over
      expect(performance.now() - start).toBeLessThan(12.1);
      if (sketch.picture && !first) first = slices;
      if (isNews && sketch.state === 'open') expect(sketch.rough).toBeGreaterThan(1);
    }
    expect(sketch.rough).toBe(1);
    expect(first).toBeLessThan(20);
  });

  it('has most of it already when the plane is moved', () => {
    const f = counted((x: number) => slowly(0.1, Math.sin(x)));
    const sketch = new Sketch(curve(f));
    sketch.aim(setting(), '');
    finish(sketch);
    const before = f.asked.size;
    expect(sketch.aim(setting({ x0: -4.7, x1: 5.3, y0: -4.1, y1: 3.9 }), '')).toBe(true);
    // what there is belongs to where the plane was
    expect(sketch.isThere).toBe(false);
    expect(sketch.picture).toBeDefined();
    finish(sketch);
    expect(sketch.isThere).toBe(true);
    expect(f.asked.size - before).toBeLessThan(0.08 * before);

    const g = counted((x: number, y: number) => x * y);
    const heat = new Sketch({ k: 'height', f: g });
    heat.aim(setting(), '');
    finish(heat);
    const all = g.asked.size;
    heat.aim(setting({ x0: -4.7, x1: 5.3, y0: -4.1, y1: 3.9 }), '');
    finish(heat);
    expect(g.asked.size - all).toBeLessThan(0.08 * all);
  });

  it('is shared by all who draw the same', () => {
    const f = counted(Math.sin);
    const view = curve(f as (x: number) => number);
    const [first, second] = [new Sketch(view), new Sketch(view)];
    first.aim(setting(), '');
    finish(first);
    const { size } = f.asked;
    second.aim(setting(), '');
    finish(second);
    expect(f.asked.size).toBe(size);
  });

  it('is only as good as it can be at once as long as something moves', () => {
    // for one picture in every frame there is time for so many values
    for (const [each, rough] of [[0, 2], [0.05, 2], [0.1, 8], [0.4, 32], [1, 32]] as const) {
      const quick = new Sketch(curve((x) => slowly(each, Math.sin(x))));
      quick.aim(setting(USUAL, { quick: true }), '');
      const start = clock;
      quick.work(60, true);
      expect([quick.state, quick.rough], `${each}`).toEqual(['done', rough]);
      expect(clock - start, `${each}`).toBeLessThan(rough < 32 ? 26 : 60);
    }
    const sketch = new Sketch(curve((x) => slowly(2, Math.sin(x))));
    const same = setting(USUAL, { quick: true });
    expect(sketch.aim(same, '')).toBe(true);
    sketch.work(60, true);
    // the same again, when there is nothing to do, and then all of it
    expect(sketch.aim({ ...same }, '')).toBe(false);
    expect(sketch.aim({ ...same, quick: false }, '')).toBe(true);
    finish(sketch);
    expect([sketch.state, sketch.rough]).toEqual(['done', 1]);
  });

  it('answers whoever points at it, but not more often than the page can take', () => {
    const sketch = new Sketch(curve((x) => slowly(50, x / 2)));
    sketch.aim(setting(), '');
    finish(sketch, 60);
    const { near, over } = sketch.picture!;
    // what it was drawn with is known already
    const start = clock;
    expect(near!(250, 200)?.says).toEqual([['x', 0], ['y', 0]]);
    expect(clock).toBe(start);
    expect(over!(0.123)).toBe(0.0615);
    expect(over!(0.456)).toBeNaN();
    clock += 60;
    expect(over!(0.456)).toBe(0.228);
  });
});

describe('a picture that takes too long', () => {
  it('is as fine as it could be in the time there is', () => {
    for (const [each, rough] of [[300, 32], [70, 8], [12, 1]] as const) {
      const sketch = new Sketch(curve((x) => slowly(each, Math.sin(x))));
      sketch.aim(setting(), '');
      const start = clock;
      finish(sketch);
      expect(clock - start, `${each}`).toBeLessThan(31_000);
      expect([sketch.isThere, sketch.isPoor, sketch.rough], `${each}`).toEqual([true, rough > 2, rough]);
    }
  });

  it('has gaps where nobody would wait for a value, and says so', () => {
    // two or three places in the middle of it never come to an end
    const sketch = new Sketch(curve((x) => (Math.abs(x - 0.5) < 0.04 ? slowly(1e6, x) : x)));
    sketch.aim(setting(), '');
    finish(sketch, 50);
    expect([sketch.state, sketch.isThere, sketch.hasGaps, sketch.isPoor, sketch.rough]).toEqual(['stopped', true, true, true, 1]);
    // nothing is drawn there, and everything is up to where it begins
    const { frame } = setting();
    const ends = sketch.picture!.paths!.map((p) => [frame.u(p[0]), frame.u(p[p.length - 2])]);
    expect(ends.map((all) => all.map((x) => Number(x.toFixed(3))))).toEqual([[-5, 0.46], [0.54, 5]]);
    expect(clock).toBeLessThan(5000);
  });

  it('is nothing at all when every value takes too long', () => {
    const sketch = new Sketch(curve((x) => slowly(1e6, x)));
    sketch.aim(setting(), '');
    finish(sketch, 50);
    expect([sketch.state, sketch.isThere, sketch.isPoor]).toEqual(['stopped', false, true]);
    expect(clock).toBeLessThan(3000);
  });

  it('waits when a value holds up somebody who does something', () => {
    const f = (x: number) => slowly(Math.abs(x - 0.5) < 0.3 ? 200 : 1, x);
    const sketch = new Sketch(curve(f));
    sketch.aim(setting(), '');
    for (let k = 0; k < 100 && !sketch.waits; k++) {
      const start = clock;
      sketch.work(8, true);
      expect(clock - start).toBeLessThan(60);
    }
    expect([sketch.state, sketch.waits]).toEqual(['open', true]);
    // and then there is time for it
    finish(sketch, 28);
    expect([sketch.state, sketch.waits, sketch.hasGaps]).toEqual(['done', false, false]);
  });

  it('has a gap as long as something moves, and then it is filled', () => {
    const sketch = new Sketch(curve((x) => slowly(Math.abs(x - 0.5) < 0.04 ? 200 : 0.1, x)));
    const now = setting(USUAL, { quick: true });
    sketch.aim(now, '');
    const start = clock;
    finish(sketch, 60);
    expect([sketch.state, sketch.isPoor]).toEqual(['done', false]);
    expect(clock - start).toBeLessThan(200);
    sketch.aim({ ...now, quick: false }, '');
    finish(sketch, 60);
    expect([sketch.state, sketch.hasGaps, sketch.isPoor, sketch.picture!.paths!.length]).toEqual(['done', false, false, 1]);
  });

  it('does not go on forever when the drawing itself has a mistake', () => {
    const sketch = new Sketch(curve(() => { throw new RangeError('no'); }));
    sketch.aim(setting(), '');
    expect(() => sketch.work(10)).toThrow('no');
    expect(sketch.state).toBe('stopped');
  });
});

describe('a picture in one go', () => {
  it('is only there when it does not take too long', () => {
    expect(soon(curve(Math.sin), setting(), 200)?.paths).toHaveLength(1);
    expect(soon(curve((x) => slowly(1, x)), setting(), 20)).toBeUndefined();
    expect(clock).toBeLessThan(1030);
    expect(soon(curve(Math.sin), setting(), 0)).toBeUndefined();
  });

  it('is what everything gets that asks no function', () => {
    expect(isAsking(onPlane, curve(Math.sin), setting())).toBe(true);
    expect(isAsking(onPlane, { k: 'map', f: (x, y) => [x, y], m: { t: 'matrix', rows: 2, cols: 2, d: [1, 0, 0, 1] } as never }, setting())).toBe(false);
    expect(isAsking(onPlane, { k: 'number', value: 3 }, setting())).toBe(false);
  });
});

describe('a picture in another frame', () => {
  const view = curve((x) => x / 2);
  const [from, to] = [setting().frame, setting({ x0: -3, x1: 9, y0: -2, y1: 3 }).frame];

  it('is where it belongs there', () => {
    const { paths, spots, near } = carried(pictureOf(view, setting()), from, to);
    for (const path of paths!) {
      for (let k = 0; k < path.length; k += 2) expect(to.v(path[k + 1])).toBeCloseTo(to.u(path[k]) / 2, 9);
      // it ends where the first frame did
      expect([to.u(path[0]), to.u(path[path.length - 2])].map((x) => Number(x.toFixed(6)))).toEqual([-5, 5]);
    }
    expect(spots!.length).toBeGreaterThan(0);
    const place = near!(to.x(2) + 1, to.y(1))!;
    expect(to.v(place.y)).toBeCloseTo(to.u(place.x) / 2, 9);
    expect(place.off).toBeLessThan(3);
    expect(place.says[0][1]).toBeCloseTo(to.u(place.x), 9);
  });

  it('stays as it is when nothing has changed', () => {
    const picture = pictureOf(view, setting());
    expect(carried(picture, from, from)).toBe(picture);
    expect(carried(picture, from, new Frame(USUAL, 500, 400, 0.5))).toBe(picture);
  });
});
