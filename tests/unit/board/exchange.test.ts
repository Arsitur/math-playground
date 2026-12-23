import { describe, expect, it } from 'vitest';
import { fileName, NOT_A_BOARD, readBoard, writeBoard } from '../../../src/lib/board/exchange';
import { fingerprint } from '../../../src/lib/board/hash';
import type { BoardObject } from '../../../src/lib/board/types';
import { file, idea, note, rect } from './make';

const PICTURE = 'ab'.repeat(16);
const things = [
  { id: 'i', idea: null, born: 1, ...idea(0, 0) },
  { id: 'n', idea: 'i', born: 2, ...note(10, 10) },
  { id: 'p', idea: null, born: 3, type: 'image', picture: PICTURE, of: [40, 30], x: 0, y: 0, w: 4, h: 3 }
] as BoardObject[];
const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) % 256);
const picture = async (id: string) =>
  id === PICTURE ? new Blob([bytes], { type: 'image/png' }) : null;

describe('a board as a file', () => {
  it('comes back as it was, pictures included', async () => {
    const board = file(things, { name: 'Chapter 8', made: 77, camera: { x: 5, y: 6, z: 2 } });
    const text = await writeBoard(board, picture);
    const { file: read, left, pictures } = readBoard(text, 999);
    expect(read).toEqual({
      v: 1,
      name: 'Chapter 8',
      made: 77,
      changed: 999,
      camera: { x: 5, y: 6, z: 2 },
      objects: things
    });
    expect(left).toBe(0);
    const blob = pictures.get(PICTURE)!;
    expect(blob.type).toBe('image/png');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });

  it('is written even when a picture has gone missing', async () => {
    const text = await writeBoard(file(things), async () => null);
    const read = readBoard(text, 1);
    expect(read.file.objects).toHaveLength(3);
    expect(read.pictures.size).toBe(0);
  });

  it('says how much of it could not be read', async () => {
    const raw = JSON.parse(await writeBoard(file(things), picture));
    raw.objects.push({ id: 'x', type: 'shape' });
    expect(readBoard(JSON.stringify(raw), 1)).toMatchObject({ left: 1 });
  });

  it('only takes pictures that are pictures', async () => {
    const raw = JSON.parse(await writeBoard(file(things), picture));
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

  it('has a name every system accepts', () => {
    expect(fileName('Chapter 8: area / slope?')).toBe('Chapter 8 area slope.board.json');
    expect(fileName('..')).toBe('Board.board.json');
    expect(fileName('  Derivata și integrala ')).toBe('Derivata și integrala.board.json');
    expect(fileName('x'.repeat(300)).length).toBeLessThan(100);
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
