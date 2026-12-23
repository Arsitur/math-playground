import { describe, expect, it } from 'vitest';
import { hits, pick, within } from '../../../src/lib/board/hit';
import type { Draft } from '../../../src/lib/board/store.svelte';
import type { BoardObject } from '../../../src/lib/board/types';
import { inkFrom } from '../../../src/lib/objects/ink/builder';
import { idea, knowKinds, note, rect, thread } from './make';

knowKinds();

const real = (draft: Draft, id = 'a'): BoardObject =>
  ({ id, idea: null, born: 0, ...draft }) as BoardObject;
const stroke = (points: [number, number][], id = 'ink'): BoardObject =>
  real(
    inkFrom(
      points.flatMap(([x, y]) => [x, y, 0.5]),
      { pen: 'pen', color: 'ink', size: 4, unit: 1 }
    ) as Draft,
    id
  );
const at = (x: number, y: number) => ({ x, y });

describe('what is under the pointer', () => {
  it('a box without a fill is only its outline', () => {
    const empty = real(rect(0, 0, 100, 100));
    expect(hits(empty, at(50, 50), 3)).toBe(false);
    expect(hits(empty, at(1, 50), 3)).toBe(true);
    expect(hits(empty, at(-3, 50), 3)).toBe(true);
    expect(hits(real(rect(0, 0, 100, 100, { fill: true })), at(50, 50), 3)).toBe(true);
  });

  it('an ellipse does not reach into the corners of its box', () => {
    const round = real(rect(0, 0, 100, 100, { kind: 'ellipse', fill: true }));
    expect(hits(round, at(4, 4), 3)).toBe(false);
    expect(hits(round, at(50, 50), 3)).toBe(true);
    const ring = real(rect(0, 0, 100, 100, { kind: 'ellipse' }));
    expect(hits(ring, at(50, 50), 3)).toBe(false);
    expect(hits(ring, at(100, 50), 3)).toBe(true);
  });

  it('a line is found along the line', () => {
    const line = real(rect(0, 0, 100, 100, { kind: 'line' }));
    expect(hits(line, at(50, 52), 3)).toBe(true);
    expect(hits(line, at(80, 20), 3)).toBe(false);
    const other = real(rect(0, 0, 100, 100, { kind: 'line', flip: [true, false] }));
    expect(hits(other, at(80, 20), 3)).toBe(true);
  });

  it('a stroke is found along the stroke, also after it was made larger', () => {
    const ink = stroke([[0, 0], [100, 0], [100, 100]]);
    expect(hits(ink, at(50, 4), 3)).toBe(true);
    expect(hits(ink, at(50, 50), 3)).toBe(false);
    const larger = { ...ink, w: 200, h: 200 } as BoardObject;
    expect(hits(larger, at(200, 150), 3)).toBe(true);
    expect(hits(larger, at(100, 60), 3)).toBe(false);
  });

  it('takes the topmost, ink before everything, ideas after everything', () => {
    const things = [
      real(idea(0, 0, 400, 300), 'idea'),
      real(rect(0, 0, 100, 100, { fill: true }), 'below'),
      real(rect(0, 0, 100, 100, { fill: true }), 'above')
    ];
    expect(pick(things, at(50, 50), 3)?.id).toBe('above');
    expect(pick([stroke([[40, 50], [60, 50]]), ...things], at(50, 50), 3)?.id).toBe('ink');
    expect(pick(things, at(0, 200), 3)?.id).toBe('idea');
    // the inside of an idea is for the things in it
    expect(pick(things, at(200, 200), 3)).toBeNull();
  });

  it('takes the inner one of two ideas whose edges meet', () => {
    const things = [real(idea(0, 0, 200, 200), 'inner'), real(idea(0, 0, 400, 400), 'outer')];
    expect(pick(things, at(0, 100), 3)?.id).toBe('inner');
  });
});

describe('what a box around things selects', () => {
  const things = [
    real(idea(0, 0, 400, 300), 'idea'),
    real(note(20, 20), 'note'),
    real(rect(200, 20, 100, 100), 'empty'),
    real(rect(0, 400, 300, 300, { kind: 'line' }), 'line'),
    stroke([[500, 0], [600, 0], [600, 100]]),
    real(thread('note', 'empty'), 'thread')
  ];

  it('whatever it touches', () => {
    expect(within(things, { x: 10, y: 10, w: 20, h: 20 })).toEqual(['note']);
    expect(within(things, { x: 590, y: 40, w: 20, h: 20 })).toEqual(['ink']);
  });

  it('ideas only when all of them is inside', () => {
    expect(within(things, { x: -5, y: -5, w: 410, h: 200 })).not.toContain('idea');
    expect(within(things, { x: -5, y: -5, w: 410, h: 310 })).toContain('idea');
  });

  it('nothing whose box it only shares', () => {
    // inside the outline of a box, beside a diagonal, in the elbow of a stroke
    expect(within(things, { x: 230, y: 50, w: 20, h: 20 })).toEqual([]);
    expect(within(things, { x: 200, y: 420, w: 40, h: 40 })).toEqual([]);
    expect(within(things, { x: 520, y: 40, w: 20, h: 20 })).toEqual([]);
    // but it does find a diagonal that only passes through
    expect(within(things, { x: 140, y: 540, w: 20, h: 20 })).toEqual(['line']);
  });

  it('never threads, which go along with their ends', () => {
    expect(within(things, { x: -1e4, y: -1e4, w: 3e4, h: 3e4 })).not.toContain('thread');
  });
});
