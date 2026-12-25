import { describe, expect, it } from 'vitest';
import {
  fileName,
  NOT_A_BOARD,
  readBoards,
  together,
  writeBoard
} from '../../../src/lib/board/exchange';
import { fingerprint } from '../../../src/lib/board/hash';
import type { Whole } from '../../../src/lib/board/persist';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { BoardFile, BoardObject } from '../../../src/lib/board/types';
import { file, idea, knowKinds, note, rect, thread } from './make';

knowKinds();

const PICTURE = 'ab'.repeat(16);
const things = [
  { id: 'i', idea: null, born: 1, ...idea(0, 0) },
  { id: 'n', idea: 'i', born: 2, ...note(10, 10) },
  { id: 'p', idea: null, born: 3, type: 'image', picture: PICTURE, of: [40, 30], x: 0, y: 0, w: 4, h: 3 }
] as BoardObject[];
const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) % 256);
const picture = async (id: string) =>
  id === PICTURE ? new Blob([bytes], { type: 'image/png' }) : null;

/** A board nobody knows the history of. */
const bare = (board: BoardFile): Whole => ({ file: board, steps: [] });
const readBoard = (text: string, now: number) => {
  const { boards, several } = readBoards(text, now);
  expect(several).toBe(false);
  expect(boards).toHaveLength(1);
  return boards[0];
};

describe('a board as a file', () => {
  it('comes back as it was, pictures included', async () => {
    const board = file(things, {
      name: 'Chapter 8',
      made: 77,
      changed: 88,
      camera: { x: 5, y: 6, z: 2 }
    });
    const text = await writeBoard(bare(board), picture);
    const { file: read, left, pictures } = readBoard(text, 999);
    expect(read).toEqual({
      v: 1,
      name: 'Chapter 8',
      made: 77,
      changed: 88,
      camera: { x: 5, y: 6, z: 2 },
      objects: things
    });
    expect(left).toBe(0);
    const blob = pictures.get(PICTURE)!;
    expect(blob.type).toBe('image/png');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });

  it('is written even when a picture has gone missing', async () => {
    const text = await writeBoard(bare(file(things)), async () => null);
    const read = readBoard(text, 1);
    expect(read.file.objects).toHaveLength(3);
    expect(read.pictures.size).toBe(0);
  });

  it('says how much of it could not be read', async () => {
    const raw = JSON.parse(await writeBoard(bare(file(things)), picture));
    raw.objects.push({ id: 'x', type: 'shape' });
    expect(readBoard(JSON.stringify(raw), 1)).toMatchObject({ left: 1 });
  });

  it('only takes pictures that are pictures', async () => {
    const raw = JSON.parse(await writeBoard(bare(file(things)), picture));
    for (const address of [
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:text/html;base64,PGI+',
      'https://example.com/a.png',
      'data:image/png;base64,***',
      42
    ]) {
      raw.pictures[PICTURE] = address;
      expect(readBoard(JSON.stringify(raw), 1).pictures.size).toBe(0);
    }
  });

  it.each([
    ['nothing', ''],
    ['no JSON', 'hello'],
    ['other JSON', '{"a":1}'],
    ['a list', '[]'],
    ['null', 'null']
  ])('explains what is wrong with a file that has %s', (_, text) => {
    expect(() => readBoard(text, 1)).toThrow(NOT_A_BOARD);
  });

  it('tells a damaged file from one of a newer version', () => {
    const made = (more: object) =>
      JSON.stringify({ format: 'math-playground/board', v: 1, name: 'x', objects: [], ...more });
    expect(readBoard(made({}), 1).file.objects).toEqual([]);
    expect(() => readBoard(made({ v: 99 }), 1)).toThrow(/newer version/);
    expect(() => readBoard(made({ objects: 'none' }), 1)).toThrow(/damaged/);
    expect(() => readBoard(made({ objects: [1, 2] }), 1)).toThrow(/damaged/);
    expect(() => readBoard(made({ v: 0 }), 1)).toThrow(/damaged/);
  });

  it('can be one of many in a file, and a broken one does not take the others along', async () => {
    const texts = await Promise.all(
      ['One', 'Two'].map((name) => writeBoard(bare(file(things, { name })), picture))
    );
    const read = readBoards(together(texts).join(''), 1);
    expect(read).toMatchObject({ several: true, left: 0 });
    expect(read.boards.map((b) => b.file.name)).toEqual(['One', 'Two']);
    expect(read.boards[1].file.objects).toEqual(things);
    expect(read.boards[1].pictures.size).toBe(1);

    const broken = readBoards(together([texts[0], '{"v":1}', 'null', texts[1]]).join(''), 1);
    expect(broken.boards.map((b) => b.file.name)).toEqual(['One', 'Two']);
    expect(broken.left).toBe(2);
    expect(() => readBoards(together(['null']).join(''), 1)).toThrow(/damaged/);
    expect(readBoards(together([]).join(''), 1)).toEqual({ boards: [], several: true, left: 0 });
  });

  it('has a name every system accepts', () => {
    expect(fileName('Chapter 8: area / slope?')).toBe('Chapter 8 area slope.board.json');
    expect(fileName('..')).toBe('Board.board.json');
    expect(fileName('  Derivata și integrala ')).toBe('Derivata și integrala.board.json');
    expect(fileName('x'.repeat(300)).length).toBeLessThan(100);
  });
});

describe('the history of a board in a file', () => {
  /** Somebody at work: makes things, moves them, writes, deletes, thinks again. */
  function worked(): BoardStore {
    const board = new BoardStore();
    board.open(file());
    const [a, b] = board.add([rect(0, 0), note(200, 0)], { keep: true });
    board.update(a, { x: 40 });
    const [home] = board.add(idea(-50, -50, 600, 400));
    board.add(thread(a, b));
    const [shown] = board.add({ type: 'image', picture: PICTURE, of: [40, 30], x: 0, y: 0, w: 4, h: 3 });
    board.arrange([a], 'front');
    board.remove([shown]);
    board.update(b, { color: 'blue' });
    board.undo();
    board.remove([home]);
    board.undo();
    return board;
  }
  const whole = (board: BoardStore): Whole => ({ file: board.file(), steps: board.log.steps });

  it('comes back step by step', async () => {
    const board = worked();
    const read = readBoard(await writeBoard(whole(board), picture), 1);
    expect(read.steps).toEqual(board.log.steps);
    expect(read.file.objects).toEqual(board.file().objects);
    // also what is not on the board any more, but was
    expect(read.file.objects.some((o) => o.type === 'image')).toBe(false);
    expect(read.pictures.has(PICTURE)).toBe(true);
  });

  it('is left out when it does not fit together, and the board is still there', async () => {
    const board = worked();
    const text = await writeBoard(whole(board), picture);
    const [a] = board.order;
    type Raw = { t: number; l: string; c: Record<string, unknown>[] }[];
    const broken: [string, (steps: Raw) => unknown][] = [
      ['is no list', () => 'steps'],
      ['has a step that is none', (s) => [...s, 7]],
      ['has a step without a time', (s) => [{ ...s[0], t: 'now' }, ...s.slice(1)]],
      ['lacks its beginning', (s) => s.slice(1)],
      ['makes something nobody knows', () => [{ t: 1, l: '', c: [{ id: 'q', o: { id: 'q', type: 'virus' }, i: [null, 0] }] }]],
      ['makes something under another name', (s) => [{ ...s[0], c: [{ ...s[0].c[0], id: 'other' }] }]],
      ['makes something without a place', (s) => [{ ...s[0], c: s[0].c.map(({ i: _, ...c }) => c) }]],
      ['deletes what was never there', () => [{ t: 1, l: '', c: [{ id: a, x: 1, i: [0, null] }] }]],
      ['deletes and leaves the place', (s) => [...s, { t: 1, l: '', c: [{ id: a, x: 1 }] }]],
      ['changes one thing twice', (s) => [...s, { t: 1, l: '', c: [{ id: a, p: { x: 1 } }, { id: a, p: { x: 2 } }] }]],
      ['makes a thing impossible', (s) => [...s, { t: 1, l: '', c: [{ id: a, p: { x: 'left' } }] }]],
      ['puts places nowhere', (s) => [...s, { t: 1, l: '', c: [{ id: a, p: {}, i: [0, -1] }] }]]
    ];
    for (const [what, spoil] of broken) {
      const raw = JSON.parse(text);
      raw.steps = spoil(raw.steps);
      const read = readBoard(JSON.stringify(raw), 1);
      expect(read.steps, what).toBeNull();
      expect(read.file.objects, what).toEqual(board.file().objects);
    }
  });

  it('never puts an idea inside itself', async () => {
    const board = new BoardStore();
    board.open(file());
    const [outer] = board.add(idea(0, 0, 900, 900));
    const [inner] = board.add(idea(100, 100, 200, 200));
    const raw = JSON.parse(await writeBoard(whole(board), picture));
    raw.steps.push({ t: 1, l: 'Tangle', c: [{ id: outer, p: { idea: inner } }] });
    expect(readBoard(JSON.stringify(raw), 1).steps).toBeNull();
  });
});

it('names a picture after its content', () => {
  const text = (s: string) => new TextEncoder().encode(s);
  // published values of MurmurHash3 x86 128 with this seed do not exist, so: stable and distinct
  const names = ['', 'a', 'ab', 'abc', 'x'.repeat(15), 'x'.repeat(16), 'x'.repeat(17)].map((s) =>
    fingerprint(text(s))
  );
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name).toMatch(/^[0-9a-f]{32}$/);
  expect(fingerprint(bytes)).toBe(fingerprint(Uint8Array.from(bytes)));
  // a view into a larger buffer is the same picture
  const padded = new Uint8Array(bytes.length + 8);
  padded.set(bytes, 4);
  expect(fingerprint(padded.subarray(4, 4 + bytes.length))).toBe(fingerprint(bytes));
  const other = Uint8Array.from(bytes);
  other[50_000] ^= 1;
  expect(fingerprint(other)).not.toBe(fingerprint(bytes));
});
