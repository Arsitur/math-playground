import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Draft } from '../../../src/lib/draw/draft';
import { brushFor } from '../../../src/lib/draw/plane';
import { isAsking, Sketch, soon } from '../../../src/lib/draw/sketch';
import { beat } from '../../../src/lib/math/clock';
import type { View, ViewOf } from '../../../src/lib/math/world-types';
import { carried, faded } from '../../../src/lib/objects/space/carried';
import { Carving } from '../../../src/lib/objects/space/carving';
import { inSpace } from '../../../src/lib/objects/space/craft';
import { Room, type Ranges } from '../../../src/lib/objects/space/lens';
import type { Piece } from '../../../src/lib/objects/space/model';
import { pieceOf } from '../../../src/lib/objects/space/pieces';
import type { Setting } from '../../../src/lib/objects/space/setting';

/** Only what is asked for takes time, so that nothing here depends on how fast a computer is. */
let clock = 0;
const slowly = <T>(ms: number, value: T): T => {
  clock += ms;
  beat();
  return value;
};
beforeEach(() => {
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterEach(() => vi.restoreAllMocks());

const colors = new Proxy({}, { get: () => '#445566' }) as Parameters<typeof brushFor>[0];
const CUBE: Ranges = { x: [-2, 2], y: [-2, 2], z: [-2, 2] };
const room = new Room(CUBE, true);
const setting = (more: Partial<Setting> = {}): Setting => ({
  room,
  names: ['x', 'y', 'z'],
  brush: brushFor(colors, 'blue'),
  progress: 1,
  quick: false,
  rough: 1,
  surfaces: 1,
  ground: null,
  ...more
});

const height = (f: (x: number, y: number) => number): View => ({ k: 'height', f }) as View;
const body = (f: (x: number, y: number, z: number) => number): View & ViewOf<'solid'> =>
  ({ k: 'solid', f, op: '=' }) as View & ViewOf<'solid'>;
const ball = (x: number, y: number, z: number) => x * x + y * y + z * z - 1;

/** Goes on until nothing is left to do, and says how often it had to. */
function finish(draft: Draft<Setting, Piece>, ms = 10): number {
  let n = 0;
  for (; draft.state === 'open' && n < 100_000; n++) draft.work(ms);
  return n;
}

const partsOf = (piece: Piece | undefined) => [piece?.skins?.[0].skin.at, piece?.strokes?.ends, piece?.dots?.at];

describe('a surface that takes long', () => {
  it('is in the end the same as one that is made in one go', () => {
    const ground = (x: number, y: number) => x - y * y;
    const all: readonly (readonly [string, View, Partial<Setting>?])[] = [
      ['a surface', height((x, y) => Math.sin(x) * y)],
      ['one that ends', height((x, y) => Math.sqrt(1 - x * x - y * y))],
      ['one that leaves the box', height((x, y) => 3 * x * y)],
      ['level lines', height((x, y) => x * y), { as: 'contours' }],
      ['a sheet', { k: 'sheet', f: (u: number, v: number) => [u, v, u * v], u: [-1, 1], v: [-1, 1] } as unknown as View],
      ['a curve', { k: 'curve', f: (x) => x * x, along: 'x' } as View],
      ['an area', { k: 'area', f: (x) => x, along: 'x', from: -1, to: 1 } as View],
      ['a trace', { k: 'trace', f: (t) => [t, t * t], domain: [-1, 1], name: 't' } as View, { ground }],
      ['a field', { k: 'field', f: (x, y) => [y, -x] } as View]
    ];
    for (const [name, view, more] of all) {
      const own = setting(more);
      const sketch = new Sketch(inSpace, view);
      sketch.aim(own, '');
      // every value takes a moment, and there is never time for more than some of them
      const { f } = view as { f: (...at: number[]) => unknown };
      (view as { f: unknown }).f = (...at: number[]) => slowly(0.1, f(...at));
      expect(finish(sketch, view.k === 'height' || view.k === 'sheet' ? 40 : 2), name).toBeGreaterThan(3);
      expect(sketch.state, name).toBe('done');
      expect(partsOf(sketch.picture), name).toEqual(partsOf(pieceOf(view, own)));
    }
  });

  it('has something to show early, and is finer after a while', () => {
    const sketch = new Sketch(inSpace, height((x, y) => slowly(2, x * y)));
    sketch.aim(setting(), '');
    const seen: [rough: number, at: number][] = [];
    while (sketch.state === 'open') {
      if (sketch.work(28) && sketch.isThere) seen.push([sketch.rough, clock]);
    }
    expect(seen.map(([rough]) => rough).slice(0, 3)).toEqual([8, 4, 2]);
    expect(seen[0][1]).toBeLessThan(800);
    expect(seen[1][1]).toBeLessThan(3000);
    // all of it would take half a minute and more, and that is fine: nobody sees the difference
    expect(sketch.isPoor).toBe(false);
  });

  it('asks about every place only once, also when it gets another colour', () => {
    const asked = new Map<string, number>();
    const sketch = new Sketch(
      inSpace,
      height((x, y) => {
        asked.set(`${x} ${y}`, (asked.get(`${x} ${y}`) ?? 0) + 1);
        return slowly(0.1, x + y);
      })
    );
    sketch.aim(setting(), 'blue');
    finish(sketch);
    const many = asked.size;
    expect(many).toBeGreaterThan(129 * 129 - 1);
    expect(Math.max(...asked.values())).toBe(1);
    sketch.aim(setting({ brush: brushFor(colors, 'red') }), 'red');
    // it is not coarse again for a moment
    sketch.work(10);
    expect([sketch.state, sketch.rough, asked.size]).toEqual(['done', 1, many]);
  });

  it('also when it only lies on something that takes long', () => {
    const point: View = { k: 'shapes', n: 1, at: () => ({ k: 'point', p: [1, 1] }), axes: [] } as unknown as View;
    expect(isAsking(inSpace, point, setting())).toBe(false);
    const ground = (x: number, y: number) => slowly(50, x + y);
    expect(isAsking(inSpace, point, setting({ ground }))).toBe(true);
    expect(soon(inSpace, point, setting({ ground }), 30)).toBeUndefined();
    const sketch = new Sketch(inSpace, point);
    sketch.aim(setting({ ground }), '');
    finish(sketch, 60);
    // it is on the surface, and right below it there is a hint of where that is
    expect([...sketch.picture!.dots!.at.slice(0, 3)]).toEqual([0.5, 0.5, 1]);
  });
});

describe('a body', () => {
  /** The volume inside, in the numbers of the axes. */
  const volumeOf = (piece: Piece | undefined): number => {
    const { at, index } = piece!.skins![0].skin;
    let sum = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at.subarray(3 * index[i + k], 3 * index[i + k] + 3));
      sum += Math.abs(
        a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
      );
    }
    return (sum / 6) * 8;
  };
  const real = (4 / 3) * Math.PI;

  it('becomes finer a little at a time', () => {
    const carving = new Carving(body((x, y, z) => slowly(0.002, ball(x, y, z))));
    carving.aim(setting(), '');
    const off: number[] = [];
    let slices = 0;
    for (; carving.state === 'open'; slices++) {
      if (carving.work(10)) off.push(Math.abs(volumeOf(carving.picture) - real) / real);
    }
    // everything else has its turn in between
    expect(slices).toBeGreaterThan(40);
    expect(off).toHaveLength(4);
    expect(off).toEqual([...off].sort((a, b) => b - a));
    expect(off[3]).toBeLessThan(0.003);
    expect([carving.state, carving.rough, carving.sight]).toEqual(['done', 1, 'seen']);
  });

  it('is never late by more than a few values', () => {
    for (const each of [0.0005, 0.05, 1, 10]) {
      const carving = new Carving(body((x, y, z) => slowly(each, ball(x, y, z))));
      carving.aim(setting(), '');
      let late = 0;
      for (let n = 0; n < 300 && carving.state === 'open'; n++) {
        const start = clock;
        carving.work(8);
        // it has to get to know how long a value takes
        if (n) late = Math.max(late, clock - start - 8);
      }
      expect(late, `${each}`).toBeLessThanOrEqual(Math.max(each * 1.01, 1));
    }
  });

  it('has another colour without being carved again', () => {
    let calls = 0;
    const carving = new Carving(body((x, y, z) => (calls++, slowly(0.01, ball(x, y, z)))));
    carving.aim(setting(), 'blue');
    finish(carving);
    const before = calls;
    const { skin } = carving.picture!.skins![0];
    carving.aim(setting({ brush: brushFor(colors, 'red') }), 'red');
    carving.work(10);
    expect([carving.state, carving.rough, calls]).toEqual(['done', 1, before]);
    expect(carving.picture!.skins![0].skin).toBe(skin);
    // another box shows another part of it
    carving.aim(setting({ room: new Room({ ...CUBE, x: [0, 2] }, true) }), 'red');
    expect(carving.state).toBe('open');
    finish(carving);
    expect(calls).toBeGreaterThan(before);
  });

  it('is as good as it can be at once as long as something moves', () => {
    const quick = setting({ quick: true });
    for (const [each, rough] of [
      [0, 2],
      [0.002, 4],
      [0.05, 8]
    ] as const) {
      const carving = new Carving(body((x, y, z) => slowly(each, ball(x, y, z))));
      carving.aim(quick, '');
      const start = clock;
      carving.work(carving.first(true), true);
      expect([carving.state, carving.rough], `${each}`).toEqual(['done', rough]);
      expect(clock - start).toBeLessThan(62);
    }
  });

  it('has holes where nobody would wait for a value, and says so', () => {
    // there it never comes to an end
    const stuck = (x: number, y: number, z: number) => x > 0.9 && y > 0.9 && z > 0.9;
    const carving = new Carving(
      body((x, y, z) => {
        if (stuck(x, y, z)) for (;;) slowly(10, 0);
        return slowly(0.01, ball(x / 2, y / 2, z / 2));
      })
    );
    carving.aim(setting(), '');
    finish(carving, 28);
    expect([carving.state, carving.hasGaps, carving.isPoor]).toEqual(['stopped', true, true]);
    expect(carving.picture!.skins![0].skin.index.length).toBeGreaterThan(1000);
    expect(clock).toBeLessThan(31_000);
  });

  it('is nothing at all when every value takes too long', () => {
    const carving = new Carving(
      body(() => {
        for (;;) slowly(10, 0);
      })
    );
    carving.aim(setting(), '');
    finish(carving, 28);
    expect([carving.state, carving.isThere, carving.picture]).toEqual(['stopped', false, undefined]);
    expect(clock).toBeLessThan(13_000);
  });

  it('waits when a value holds up somebody who does something', () => {
    const carving = new Carving(body((x, y, z) => slowly(60, ball(x, y, z))));
    carving.aim(setting(), '');
    // it does not know yet
    for (let n = 0; n < 40; n++) carving.work(8, true);
    expect(carving.waits).toBe(true);
    const start = clock;
    for (let n = 0; n < 40; n++) carving.work(8, true);
    expect(clock).toBe(start);
    carving.work(8);
    expect(clock).toBeGreaterThan(start);
  });

  it('says when it is somewhere else, only touches, or is nowhere', () => {
    const sightOf = (f: (x: number, y: number, z: number) => number) => {
      const carving = new Carving(body(f));
      carving.aim(setting(), '');
      finish(carving);
      return carving.sight;
    };
    expect(sightOf(ball)).toBe('seen');
    expect(sightOf((x, y, z) => ball(x - 9, y, z))).toBe('outside');
    expect(sightOf((x, y, z) => ball(x, y, z) + 9)).toBe('nowhere');
    expect(sightOf((x) => (x - 0.1) ** 2)).toBe('thin');
    // a single point is drawn as one
    expect(sightOf((x, y, z) => (x - 0.1) ** 2 + y * y + z * z)).toBe('seen');
  });
});

describe('a piece in another box', () => {
  const other = new Room({ x: [-1, 3], y: [-2, 2], z: [-4, 4] }, true);

  it('is where it belongs there', () => {
    const views: View[] = [
      height((x, y) => x * y * 0.4),
      { k: 'trace', f: (t: number) => [t, t, t], domain: [-1, 1], name: 't' } as unknown as View
    ];
    for (const view of views) {
      const moved = carried(pieceOf(view, setting()), room, other);
      const { at, normal } = moved.skins?.[0].skin ?? { at: moved.strokes!.ends, normal: [] as number[] };
      expect(at.length).toBeGreaterThan(100);
      for (let i = 0; i < at.length; i += 3) {
        const [x, y, z] = other.numbers([at[i], at[i + 1], at[i + 2]]);
        if (view.k !== 'height') {
          expect([y, z]).toEqual([expect.closeTo(x, 5), expect.closeTo(x, 5)]);
          continue;
        }
        expect(z).toBeCloseTo(x * y * 0.4, 1);
        // it still stands upright on the surface, in the measure of the other box
        const along = [1 / other.half[0], 0, (0.4 * y) / other.half[2]];
        const long = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) * Math.hypot(...along);
        const dot = (normal[i] * along[0] + normal[i + 1] * along[1] + normal[i + 2] * along[2]) / long;
        expect(Math.abs(dot)).toBeLessThan(0.05);
      }
    }
  });

  it('has nothing outside of it', () => {
    const small = new Room({ x: [0, 1], y: [0, 1], z: [0, 1] }, true);
    const { skins } = carried(pieceOf(height((x, y) => x * y), setting()), room, small);
    const { at, index } = skins![0].skin;
    expect(index.length).toBeGreaterThan(100);
    for (const i of index) for (let k = 0; k < 3; k++) expect(Math.abs(at[3 * i + k])).toBeLessThan(1.0001);
  });

  it('is the same one when nothing has changed', () => {
    const piece = pieceOf(height((x) => x), setting());
    expect(carried(piece, room, room)).toBe(piece);
    expect(carried(piece, room, new Room(CUBE, true))).toBe(piece);
  });

  it('can be pale, and is only made so once', () => {
    const piece = pieceOf(height((x) => x), setting());
    const pale = faded(piece);
    expect(faded(piece)).toBe(pale);
    const alpha = ({ skins }: Piece) => skins![0].ink[0] >>> 24;
    expect(alpha(pale) / alpha(piece)).toBeCloseTo(0.3, 1);
    expect(pale.skins![0].skin).toBe(piece.skins![0].skin);
  });
});
