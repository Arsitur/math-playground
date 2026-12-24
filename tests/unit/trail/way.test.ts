import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Graph, Thing, Tie } from '../../../src/lib/trail/way/graph';
import { sayNext, sayWhy, type Words } from '../../../src/lib/trail/way/say';
import { thenFrom, wayTo } from '../../../src/lib/trail/way/way';

const MINUTE = 60_000;

interface Written {
  id: string;
  /** In minutes. */
  at: number;
  /** The lines in it, and what they are built on. */
  lines?: Record<string, readonly string[]>;
  /** The lines from elsewhere that it draws. */
  shows?: readonly string[];
  idea?: string;
  isIdea?: boolean;
  tells?: boolean;
  x?: number;
}

function graphOf(all: readonly Written[], ties: readonly Partial<Tie>[] = []): Graph {
  const things = new Map<string, Thing>();
  const rows = new Map<string, { id: string; ref?: string }[]>();
  const sources = new Map<string, readonly string[]>();
  const owners = new Map<string, string>();
  for (const { id, at, lines = {}, shows = [], idea = null, isIdea = false, tells = true, x = 0 } of all) {
    things.set(id, { id, born: at * MINUTE, idea, isIdea, tells: tells && !isIdea, x, y: 0, w: 100, h: 50 });
    rows.set(id, [
      ...Object.keys(lines).map((line) => ({ id: line })),
      ...shows.map((ref, i) => ({ id: `${id}/${i}`, ref }))
    ]);
    for (const [line, from] of Object.entries(lines)) sources.set(line, from);
    for (const row of rows.get(id)!) owners.set(row.id, id);
  }
  return {
    things,
    ties: ties.map((tie) => ({ a: '', b: '', kind: 'link', label: '', ...tie })),
    linesOf: (id) => rows.get(id) ?? [],
    sources: (line) => sources.get(line) ?? [],
    ownerOf: (line) => owners.get(line)
  };
}

const words: Words = { nameOf: (line) => (line.length > 3 ? null : line), differenceOf: () => '' };
const told = (here: string, graph: Graph): string[] => {
  const steps = wayTo(here, graph);
  return steps.map((step) => `${step.id}: ${sayWhy(step, steps, words)}`);
};

describe('the way that led to something', () => {
  it('goes back over threads and names, and says why', () => {
    const graph = graphOf(
      [
        { id: 'note', at: 1, lines: { f: [], dx: [] } },
        { id: 'plane', at: 2, shows: ['f'] },
        { id: 'sum', at: 3, lines: { s: ['f', 'dx'] } },
        { id: 'remark', at: 4 },
        { id: 'other', at: 3.5, lines: { g: [] } }
      ],
      [
        { a: 'note', b: 'plane', kind: 'view' },
        { a: 'sum', b: 'remark', label: 'but then' }
      ]
    );
    expect(told('plane', graph)).toEqual(['note: $f$ comes from here', 'plane: shows $f$ from it']);
    expect(told('remark', graph)).toEqual([
      'note: $f$ and $dx$ come from here',
      'sum: uses $f$ and $dx$ from it',
      'remark: but then'
    ]);
  });

  it('only follows the lines that matter', () => {
    const graph = graphOf([
      { id: 'k', at: 1, lines: { k: [] } },
      { id: 'm', at: 2, lines: { m: [] } },
      { id: 'many', at: 3, lines: { a: ['k'], b: ['m'], c: ['a'] } },
      { id: 'here', at: 4, lines: { h: ['c'] } }
    ]);
    // c is built on a, which is in the same note, and that on k; b and m have nothing to do with it
    expect(told('here', graph)).toEqual([
      'k: $k$ comes from here',
      'many: uses $k$ from it',
      'here: uses $c$ from it'
    ]);
  });

  it('tells things in the order in which they were made', () => {
    const graph = graphOf([
      { id: 'late', at: 5, lines: { b: [] } },
      { id: 'here', at: 3, lines: { h: ['a', 'b'] } },
      { id: 'early', at: 1, lines: { a: [] } }
    ]);
    expect(told('here', graph)).toEqual([
      'early: $a$ comes from here',
      'late: $b$ comes from here',
      'here: uses $b$ from it, uses $a$ from 1'
    ]);
  });

  it('guesses when something comes from nothing: close by, just before, in the same sitting', () => {
    const graph = graphOf([
      { id: 'yesterday', at: 0 },
      { id: 'first', at: 1000 },
      { id: 'stroke', at: 1002, tells: false },
      { id: 'far', at: 1003, x: 9000 },
      { id: 'here', at: 1005 },
      { id: 'later', at: 1006 }
    ]);
    const steps = wayTo('here', graph);
    expect(steps.map(({ id, guess }) => [id, guess])).toEqual([
      ['first', true],
      ['here', false]
    ]);
    expect(told('here', graph)).toEqual(['first: before that', 'here: ']);
  });

  it('follows a guess as well, but does not go on guessing for ever', () => {
    const graph = graphOf([
      { id: 'k', at: 0, lines: { k: [] } },
      ...Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, at: 100 + i })),
      { id: 'uses', at: 120, lines: { u: ['k'] } },
      { id: 'here', at: 121 }
    ]);
    expect(told('here', graph)).toEqual([
      'k: $k$ comes from here',
      'uses: uses $k$ from it',
      'here: '
    ]);
    const plain = graphOf(Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, at: i })));
    expect(wayTo('n8', plain).map(({ id }) => id)).toEqual(['n4', 'n5', 'n6', 'n7', 'n8']);
  });

  it('ends when threads run in circles', () => {
    const graph = graphOf(
      [
        { id: 'a', at: 1, lines: { a: ['b'] } },
        { id: 'b', at: 2, lines: { b: ['a'] } }
      ],
      [
        { a: 'a', b: 'b' },
        { a: 'b', b: 'a' },
        { a: 'b', b: 'b' }
      ]
    );
    expect(wayTo('a', graph).map(({ id }) => id)).toEqual(['b', 'a']);
  });

  it('knows nothing about what is not there', () => {
    expect(wayTo('gone', graphOf([]))).toEqual([]);
    expect(thenFrom('gone', graphOf([]))).toEqual([]);
    const graph = graphOf([{ id: 'a', at: 1, lines: { a: ['gone'] } }], [{ a: 'gone', b: 'a' }]);
    expect(wayTo('a', graph)).toEqual([{ id: 'a', why: [], guess: false }]);
  });

  it('lets a branch stand for what was copied into it', () => {
    const graph = graphOf(
      [
        { id: 'k', at: 1, lines: { k: [] } },
        { id: 'note', at: 2, lines: { f: ['k'], dx: [] } },
        { id: 'what if', at: 5, isIdea: true },
        { id: 'copy', at: 5, idea: 'what if', lines: { f2: ['k'], dx2: [] } },
        { id: 'sum', at: 7, idea: 'what if', lines: { s: ['f2', 'dx2'] } }
      ],
      [{ a: 'note', b: 'what if', kind: 'branch', lines: [['f', 'f2'], ['dx', 'dx2']] }]
    );
    expect(told('sum', graph)).toEqual([
      'k: $k$ comes from here',
      'note: uses $k$ from it',
      'what if: branch of it',
      'sum: uses $f2$ and $dx2$ from it'
    ]);
    // asked about the copy itself, it is a station of its own
    expect(told('copy', graph).slice(-2)).toEqual(['what if: branch of it', 'copy: part of it']);
  });

  it('says what a branch uses that its original did not', () => {
    const graph = graphOf(
      [
        { id: 'k', at: 1, lines: { k: [] } },
        { id: 'm', at: 1.5, lines: { m: [] } },
        { id: 'note', at: 2, lines: { f: ['k'] } },
        { id: 'what if', at: 5, isIdea: true },
        { id: 'copy', at: 5, idea: 'what if', lines: { g: ['k', 'm'] } }
      ],
      [{ a: 'note', b: 'what if', kind: 'branch', lines: [['f', 'g']] }]
    );
    expect(told('what if', graph)).toEqual([
      'k: $k$ comes from here',
      'm: $m$ comes from here',
      'note: uses $k$ from 1',
      'what if: branch of it, uses $m$ from 2'
    ]);
  });

  it('tells how an idea came together by what is in it', () => {
    const graph = graphOf([
      { id: 'k', at: 1, lines: { k: [] } },
      { id: 'idea', at: 9, isIdea: true },
      { id: 'one', at: 2, idea: 'idea', lines: { a: ['k'] } },
      { id: 'two', at: 3, idea: 'idea' },
      { id: 'stroke', at: 4, idea: 'idea', tells: false }
    ]);
    expect(told('idea', graph)).toEqual([
      'k: $k$ comes from here',
      'one: uses $k$ from it',
      'two: ',
      'idea: holds 2 and 3'
    ]);
  });

  it('takes an idea as one thing when it is only on the way', () => {
    const graph = graphOf(
      [
        { id: 'k', at: 1, lines: { k: [] } },
        { id: 'one', at: 2, idea: 'idea', lines: { a: ['k'], b: ['a'] } },
        { id: 'two', at: 3, idea: 'idea', lines: { c: ['b'] } },
        { id: 'here', at: 4 },
        // the frame was drawn later than what came of it
        { id: 'idea', at: 9, isIdea: true }
      ],
      [{ a: 'idea', b: 'here', label: 'so' }]
    );
    expect(told('here', graph)).toEqual(['k: $k$ comes from here', 'idea: uses $k$ from it', 'here: so']);
    const last = graphOf(
      [
        { id: 'one', at: 2, idea: 'idea' },
        { id: 'then', at: 4 },
        { id: 'here', at: 5 },
        { id: 'idea', at: 9, isIdea: true }
      ],
      [
        { a: 'idea', b: 'then' },
        { a: 'then', b: 'here' }
      ]
    );
    expect(wayTo('here', last).map(({ id }) => id)).toEqual(['idea', 'then', 'here']);
  });

  it('goes back over everything that several things were copied from', () => {
    const graph = graphOf(
      [
        { id: 'one', at: 1, lines: { a: [] } },
        { id: 'two', at: 2, lines: { b: [] } },
        { id: 'branch', at: 5, isIdea: true }
      ],
      [{ a: 'two', b: 'branch', kind: 'branch', lines: [['a', 'a2'], ['b', 'b2']] }]
    );
    expect(told('branch', graph).at(-1)).toBe('branch: branch of it, branch of 1');
  });

  it('always ends with here, names every step once and only gives reasons that are on the way', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
    const some = fc.constantFrom(...ids);
    const written = fc.array(
      fc.record({ at: fc.integer({ min: 0, max: 90 }), uses: fc.array(some, { maxLength: 3 }), home: fc.option(some), isIdea: fc.boolean() }),
      { minLength: 12, maxLength: 12 }
    );
    const ties = fc.array(
      fc.record({ a: some, b: some, kind: fc.constantFrom('view' as const, 'branch' as const, 'link' as const) }),
      { maxLength: 14 }
    );
    await fc.assert(
      fc.property(written, ties, some, (all, ties, here) => {
        const things = all.map(({ at, uses, home, isIdea }, i): Written => ({
          id: ids[i],
          at,
          isIdea,
          // ideas only lie in later ones here, so never in each other
          idea: home && Number(home.slice(1)) > i && all[Number(home.slice(1))].isIdea ? home : undefined,
          lines: isIdea ? {} : { [`l${ids[i]}`]: uses.map((id) => `l${id}`) }
        }));
        const graph = graphOf(things, ties);
        const steps = wayTo(here, graph);
        expect(steps.at(-1)!.id).toBe(here);
        const on = new Set(steps.map(({ id }) => id));
        expect(on.size).toBe(steps.length);
        for (const step of steps) {
          for (const { from } of step.why) expect(on.has(from) && from !== step.id).toBe(true);
          expect(sayWhy(step, steps, words)).not.toContain('undefined');
        }
        for (const next of thenFrom(here, graph)) expect(next.id).not.toBe(here);
      }),
      { numRuns: 300 }
    );
  });
});

describe('what came of something', () => {
  it('goes one step on, over threads and names', () => {
    const graph = graphOf(
      [
        { id: 'note', at: 1, lines: { f: [], dx: [] } },
        { id: 'plane', at: 2, shows: ['f'] },
        { id: 'sum', at: 3, lines: { s: ['f', 'dx'] } },
        { id: 'picture', at: 4, shows: ['s'] },
        { id: 'what if', at: 5, isIdea: true },
        { id: 'copy', at: 5, idea: 'what if', lines: { f2: [], dx2: [] } },
        { id: 'remark', at: 6 }
      ],
      [
        { a: 'note', b: 'plane', kind: 'view' },
        { a: 'note', b: 'what if', kind: 'branch', lines: [['f', 'f2'], ['dx', 'dx2']] },
        { a: 'note', b: 'remark', label: 'because' }
      ]
    );
    expect(thenFrom('note', graph).map((next) => `${next.id}: ${sayNext(next, words)}`)).toEqual([
      'plane: shows $f$ from it',
      'sum: uses $f$ and $dx$ from it',
      'what if: branch of it',
      'remark: because'
    ]);
    expect(thenFrom('remark', graph)).toEqual([]);
  });

  it('counts what came of the things in an idea', () => {
    const graph = graphOf(
      [
        { id: 'idea', at: 1, isIdea: true },
        { id: 'one', at: 2, idea: 'idea', lines: { a: [] } },
        { id: 'inside', at: 3, idea: 'idea', lines: { b: ['a'] } },
        { id: 'outside', at: 4, lines: { c: ['b'] } }
      ],
      []
    );
    expect(thenFrom('idea', graph).map(({ id }) => id)).toEqual(['outside']);
  });
});

describe('saying it', () => {
  it('counts names that would be too many', () => {
    const graph = graphOf([
      { id: 'n', at: 1, lines: { a: [], b: [], c: [], d: [] } },
      { id: 'here', at: 2, lines: { h: ['a', 'b', 'c', 'd'] } }
    ]);
    expect(told('here', graph)).toEqual([
      'n: $a$, $b$ and 2 more come from here',
      'here: uses $a$, $b$ and 2 more from it'
    ]);
  });
});
