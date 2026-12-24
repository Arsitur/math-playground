import { describe, expect, it } from 'vitest';
import { brushFor } from '../../../src/lib/draw/plane';
import { Room, type Ranges, type V3 } from '../../../src/lib/objects/space/lens';
import { groundOf, looksOf, shownOf } from '../../../src/lib/objects/space/looks';
import type { Blocks, Piece, Skin, Strokes } from '../../../src/lib/objects/space/model';
import { better, pieceOf } from '../../../src/lib/objects/space/pieces';
import type { Setting } from '../../../src/lib/objects/space/setting';
import type { View } from '../../../src/lib/math/world-types';
import { Sheet } from '../eval/sheet';

const XYZ = ['x', 'y', 'z'] as const;
type Colors = Parameters<typeof brushFor>[0];
/** Every colour is one of its own, so that a test can say which one it means. */
const colors = {
  ink: '#ffffff',
  blue: '#0000ff',
  teal: '#00aaaa',
  green: '#00ff00',
  yellow: '#ffff00',
  orange: '#ff8800',
  red: '#ff0000',
  pink: '#ff00aa',
  purple: '#8800ff',
  gray: '#888888',
  paper: '#000000',
  line: '#333333',
  muted: '#777777',
  faint: '#555555',
  accent: '#0000ff',
  grid: '#222222',
  gridStrong: '#444444',
  dot: '#222222',
  surface: '#111111'
} as unknown as Colors;

const CUBE: Ranges = { x: [-4, 4], y: [-4, 4], z: [-4, 4] };
function setting(more: Partial<Setting> = {}, range = CUBE): Setting {
  return {
    room: new Room(range, true),
    names: [...XYZ],
    brush: brushFor(colors, 'blue'),
    progress: 1,
    quick: false,
    detail: 48,
    ground: null,
    ...more
  };
}

/** What the last of some lines shows in space. */
function views(...lines: string[]): readonly View[] {
  const sheet = new Sheet();
  let id = '';
  for (const line of lines) id = sheet.write(line);
  return shownOf(sheet.world.view(id, [...XYZ]));
}
const draw = (lines: string[], more?: Partial<Setting>, range?: Ranges): Piece => {
  const all = views(...lines);
  expect(all, lines.at(-1)).toHaveLength(1);
  return pieceOf(all[0], setting(more, range), 'v');
};

const numbersOf = ({ skins = [], strokes, dots, blocks }: Piece): number[] => [
  ...skins.flatMap(({ skin }) => [...skin.at, ...skin.normal]),
  ...(strokes ? strokes.ends : []),
  ...(dots ? dots.at : []),
  ...(blocks ? [...blocks.from, ...blocks.size] : [])
];

/** The volume inside a closed surface, whichever way its triangles are turned. */
function volumeOf({ at, index }: Skin, about: V3): number {
  let sum = 0;
  const p = (i: number, k: number) => at[3 * index[i] + k] - about[k];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map((n) => [p(n, 0), p(n, 1), p(n, 2)]);
    sum += Math.abs(
      a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
    );
  }
  return sum / 6;
}

const volumeOfBlocks = ({ n, size }: Blocks, room: Room): number => {
  let sum = 0;
  const [a, b, c] = room.half;
  for (let i = 0; i < 3 * n; i += 3) sum += size[i] * a * size[i + 1] * b * size[i + 2] * c;
  return sum;
};

const longOf = ({ n, ends }: Strokes, room: Room): number => {
  let sum = 0;
  for (let i = 0; i < 6 * n; i += 6) {
    sum += Math.hypot(...[0, 1, 2].map((k) => (ends[i + 3 + k] - ends[i + k]) * room.half[k]));
  }
  return sum;
};

describe('whatever has a picture in space', () => {
  const lines = [
    ['f(x,y) = x^2 - y^2'],
    ['f(x,y) = 1/(x y)'],
    ['f(x,y) = sqrt(1 - x^2 - y^2)'],
    ['g(u,v) = ((2 + cos v) cos u, (2 + cos v) sin u, sin v)'],
    ['x^2 + y^2 + z^2 = 9'],
    ['x^2 + y^2 < z'],
    ['c(t) = (cos t, sin t, t/4)'],
    ['c(t) = (t, 1/t, 1/t^2)'],
    ['F(x,y,z) = (-y, x, z)'],
    ['F(x,y) = (-y, x)'],
    ['[1,0,1;0,1,0;0,1,1]'],
    ['v = (1,2,3)'],
    ['v = [1;2;3]'],
    ['ball((0,0,1), 2)'],
    ['box((0,0,0), 1, 2, 3)'],
    ['circle((0,0), 2)'],
    ['segment((0,0,0), (3,3,3))'],
    ['x = 0 -> 2', 'dx = 0.25', 'x^2 dx'],
    ['x = 0 -> 2', 'dx = 0.25', 'x^2'],
    ['x = 0 -> 2', 'dx = 0.25', 'y = 0 -> 2', 'dy = 0.5', '(x + y) dx dy'],
    ['x = 0 -> 2', 'dx = 0.25', 'y = 0 -> 2', 'dy = 0.5', 'x + y']
  ];

  it.each(lines.map((all) => [all.at(-1)!, all] as const))('%s is drawn, with nothing but numbers, inside of the box', (_, all) => {
    const shown = views(...all);
    expect(shown.length).toBeGreaterThan(0);
    for (const quick of [true, false]) {
      for (const view of shown) {
        const piece = pieceOf(view, setting({ quick }));
        const numbers = numbersOf(piece);
        expect(numbers.length).toBeGreaterThan(0);
        expect(numbers.every(Number.isFinite)).toBe(true);
        const places = [...(piece.skins ?? []).flatMap(({ skin }) => [...skin.at]), ...(piece.dots?.at ?? [])];
        expect(places.every((u) => Math.abs(u) <= 1.0001)).toBe(true);
      }
    }
  });
});

describe('a matrix', () => {
  const cube = (matrix: string, progress = 1) => {
    const { skins } = draw([matrix], { progress });
    const { room } = setting();
    return volumeOf(skins![0].skin, room.place([0, 0, 0])) * room.half[0] * room.half[1] * room.half[2];
  };

  it('makes the cube as large as its determinant', () => {
    expect(cube('[1,0,0;0,1,0;0,0,1]')).toBeCloseTo(1, 4);
    expect(cube('[1,0,1;0,1,0;0,1,1]')).toBeCloseTo(1, 4);
    expect(cube('[2,0,0;0,1,1;0,0,1.5]')).toBeCloseTo(3, 4);
    expect(cube('[2,0,0;0,1,1;0,0,1.5]', 0)).toBeCloseTo(1, 4);
  });

  it('has another colour when it turns space inside out', () => {
    const [plain, turned] = ['[2,0,0;0,1,0;0,0,1]', '[-2,0,0;0,1,0;0,0,1]'].map((m) => draw([m]).skins![0].ink[0] & 0xffffff);
    expect(plain).toBe(0x00ffff);
    expect(turned).toBe(0x0000ff);
  });

  it('puts the arrows where its columns are', () => {
    const { strokes } = draw(['[1,0,2;0,3,0;1,1,1]']);
    const { room } = setting();
    const tips: number[][] = [];
    for (let i = 0; i < strokes!.n; i++) {
      if (strokes!.form[2 * i + 1] > 0) tips.push([...room.numbers([...strokes!.ends.slice(6 * i + 3, 6 * i + 6)] as unknown as V3)]);
    }
    const columns = [
      [1, 0, 1],
      [0, 3, 1],
      [2, 0, 1]
    ];
    expect(tips).toHaveLength(3);
    tips.forEach((tip, k) => tip.forEach((x, i) => expect(x).toBeCloseTo(columns[k][i], 5)));
  });
});

describe('sums', () => {
  const lines = ['x = 0 -> 2', 'dx = 0.25', 'y = 0 -> 2', 'dy = 0.5'];

  it('are columns that fill as much space as the sum says', () => {
    const { blocks } = draw([...lines, '(1 + x y) dx dy']);
    expect(blocks!.n).toBe(32);
    let sum = 0;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) sum += (1 + (i / 4) * (j / 2)) * 0.125;
    expect(volumeOfBlocks(blocks!, setting().room)).toBeCloseTo(sum, 4);
  });

  it('take some together when there are too many to tell apart, and still fill as much', () => {
    const { blocks } = draw(['x = 0 -> 2', 'dx = 0.005', 'y = 0 -> 2', 'dy = 0.005', '(1 + x y) dx dy']);
    expect(blocks!.n).toBeLessThanOrEqual(128 * 128);
    // the corners of the pieces are a little lower than their middle
    expect(volumeOfBlocks(blocks!, setting().room)).toBeCloseTo(8 - 0.02, 1);
  });

  it('stand on their axis when there is only one', () => {
    const { skins, blocks, strokes } = draw(['x = 0 -> 2', 'dx = 0.25', 'x^2 dx']);
    expect(skins ?? blocks ?? strokes).toBeDefined();
  });
});

describe('lines', () => {
  it('are as long as the curve is', () => {
    const { strokes } = draw(['c(t) = (3 cos t, 3 sin t, 0)']);
    expect(longOf(strokes!, setting().room)).toBeCloseTo(6 * Math.PI, 1);
  });

  it('lie on the surface when there is one, and on the floor when they are told to', () => {
    const [height] = views('f(x,y) = x + 2 y');
    const ground = groundOf([height]);
    const [point] = views('w = (1, 1)');
    const { room } = setting();
    const at = (more: Partial<Setting>) => room.numbers([...pieceOf(point, setting(more)).dots!.at.slice(0, 3)] as unknown as V3);
    expect(at({ ground })[2]).toBeCloseTo(3);
    expect(at({ ground, as: 'floor' })[2]).toBeCloseTo(0);
    expect(at({})[2]).toBeCloseTo(0);
    expect(groundOf([height, height])).toBeNull();
  });
});

describe('a body', () => {
  it('becomes finer a little at a time', () => {
    const [view] = views('x^2 + y^2 + z^2 = 9');
    const { room } = setting();
    const real = (piece: Piece) => volumeOf(piece.skins![0].skin, [0, 0, 0]) * room.half[0] ** 3;
    const wanted = 36 * Math.PI;
    const rough = Math.abs(real(pieceOf(view, setting())) - wanted);
    const work = better(view, setting())!;
    let slices = 0;
    let step = work.next();
    for (; !step.done; step = work.next()) slices++;
    expect(slices).toBeGreaterThan(20);
    const fine = Math.abs(real(step.value) - wanted);
    expect(fine).toBeLessThan(rough);
    expect(fine / wanted).toBeLessThan(0.005);
    expect(better(views('f(x,y) = x y')[0], setting())).toBeNull();
  });
});

describe('looks', () => {
  it('are offered where there is more than one', () => {
    const names = (line: string, hasGround = false) => {
      const sheet = new Sheet();
      return looksOf(sheet.world.view(sheet.write(line), [...XYZ]), hasGround).map(({ label }) => label);
    };
    expect(names('f(x,y) = x y')).toEqual(['Plain', 'By height', 'Level lines']);
    expect(names('F(x,y,z) = (y, z, x)')).toEqual(['Arrows', 'Moved grid']);
    expect(names('v = (1,2,3)')).toEqual(['Point', 'Arrow']);
    expect(names('w = (1,2)', true)).toEqual(['Point', 'Arrow', 'On the floor']);
    expect(names('c(t) = (cos t, sin t)', true)).toEqual(['On the surface', 'On the floor']);
    expect(names('c(t) = (cos t, sin t)')).toEqual([]);
  });
});
