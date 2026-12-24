import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { World } from '../../../src/lib/math';
import type { Idea, Line } from '../../../src/lib/math/world-types';

/**
 * However a board came to be, it says the same as one on which everything is written afresh, and
 * nobody has to ask again about a line that was not announced.
 */

const SOURCES = [
  'a=1',
  'a=2',
  'b=a+1',
  'a+b',
  'f(x)=a x',
  'f(x)=x^2+b',
  'g(t)=f(t)+a',
  'f(2)',
  'g(3)-a',
  "f'(1)",
  'x=0\\to 2',
  'dx=0.5',
  'dx=0.25',
  '\\sum f(x)\\,dx',
  'df=2x\\,dx',
  '\\int_0^b f(x)\\,dx',
  'c_1=4',
  'c_2=a',
  'c_n=c_{n-1}+1',
  'c_3',
  'cost=3',
  'cost+a',
  'a=b',
  'a=\\text{Uniform}(0,1)',
  ''
];
/** Sequences that are built from each other: each stands on the other. */
const CHAINS = [
  'x_0=1',
  'v_0=a',
  'v_0=2',
  'x_{n+1}=x_n+v_n',
  'v_{n+1}=v_n-a x_n',
  'x_{n+1}=v_n+b_n',
  'b_n=a v_n',
  'a=1',
  'a=3',
  'x_4',
  'v_3-x_2',
  'n=0\\to 3',
  'x_n',
  's_n=x_n+v_n'
];
const OWNERS = ['o1', 'o2', 'o3', 'o4'];
const IDEAS = ['i1', 'i2', 'i3'];

type Act =
  | { k: 'write'; line: number; owner: number; src: number; color: boolean }
  | { k: 'show'; line: number; owner: number; ref: number }
  | { k: 'delete'; line: number }
  | { k: 'move'; owner: number; x: number; y: number }
  | { k: 'put'; owner: number; idea: number }
  | { k: 'nest'; idea: number; parent: number }
  | { k: 'read'; line: number };

const small = (max: number) => fc.integer({ min: 0, max });
const line = small(9);
const owner = small(OWNERS.length - 1);
const actOn = (sources: readonly string[]): fc.Arbitrary<Act> => fc.oneof(
  { weight: 5, arbitrary: fc.record({ k: fc.constant('write' as const), line, owner, src: small(sources.length - 1), color: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('show' as const), line, owner, ref: line }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('delete' as const), line }) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant('move' as const), owner, x: small(3), y: small(3) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('put' as const), owner, idea: small(IDEAS.length) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('nest' as const), idea: small(IDEAS.length - 1), parent: small(IDEAS.length) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('read' as const), line }) }
);

/** A board, as far as the math on it is concerned. */
class Paper {
  readonly lines = new Map<string, Line>();
  readonly at = new Map(OWNERS.map((o, i) => [o, { x: i, y: 0 }]));
  readonly home = new Map<string, string | null>(OWNERS.map((o) => [o, null]));
  readonly parents = new Map<string, string | null>(IDEAS.map((i) => [i, null]));

  constructor(private readonly sources: readonly string[]) {}

  /** Changes what is written, and hands `world` what is different now. */
  do(act: Act, world: World): void {
    const where = (o: string) => ({ owner: o, at: this.at.get(o)!, idea: this.home.get(o)! });
    const again = (o: string) => {
      for (const [id, line] of this.lines) if (line.owner === o) this.lines.set(id, { ...line, ...where(o) });
    };
    const tell = () => world.batch(() => {
      for (const line of this.lines.values()) if (world.lines.get(line.id)?.line !== line) world.set(line);
    });
    if (act.k === 'write' || act.k === 'show') {
      const id = `l${act.line}`;
      const what =
        act.k === 'show'
          ? { src: 'a', ref: `l${act.ref}` }
          : { src: this.sources[act.src], ...(act.color && { color: 'red' }) };
      this.lines.set(id, { id, order: act.line, ...where(OWNERS[act.owner]), ...what });
    } else if (act.k === 'delete') {
      this.lines.delete(`l${act.line}`);
      world.delete(`l${act.line}`);
    } else if (act.k === 'move') {
      this.at.set(OWNERS[act.owner], { x: act.x, y: act.y });
      again(OWNERS[act.owner]);
    } else if (act.k === 'put') {
      this.home.set(OWNERS[act.owner], IDEAS[act.idea] ?? null);
      again(OWNERS[act.owner]);
    } else if (act.k === 'nest') {
      this.parents.set(IDEAS[act.idea], act.parent === act.idea ? null : (IDEAS[act.parent] ?? null));
      world.setIdeas(this.ideas());
    } else {
      world.read(`l${act.line}`);
    }
    tell();
  }

  ideas(): Idea[] {
    return [...this.parents].map(([id, parent]) => ({ id, parent }));
  }

  /** The same board, written in one go. */
  afresh(): World {
    const world = new World();
    world.setIdeas(this.ideas());
    for (const line of [...this.lines.values()].reverse()) world.set(line);
    return world;
  }
}

/** Everything somebody can see of a line. */
function said(world: World, id: string): string {
  const { state, parts, problem } = world.read(id);
  const seen = { state, parts, problem, tokens: world.tokens(id), sources: world.sources(id).sort() };
  return JSON.stringify(seen, (_, v) => {
    if (typeof v === 'function') return 'function';
    return ArrayBuffer.isView(v) ? [...(v as Float64Array)] : v;
  });
}

describe('a board that was changed in any way', () => {
  test.each([
    ['all kinds of lines', SOURCES],
    ['sequences that need each other', CHAINS]
  ])('%s: says the same as one that is written afresh, and announces what is different', async (_, sources) => {
    await fc.assert(
      fc.property(fc.array(actOn(sources), { minLength: 5, maxLength: 40 }), (acts) => {
        const paper = new Paper(sources);
        const world = new World();
        world.setIdeas(paper.ideas());
        const heard = new Map<string, string>();
        const known = (id: string) => {
          if (!heard.has(id)) heard.set(id, said(world, id));
          return heard.get(id)!;
        };
        world.subscribe((ids) => ids.forEach((id) => heard.delete(id)));
        acts.forEach((act, i) => {
          paper.do(act, world);
          if (i % 3 === 0) for (const id of paper.lines.keys()) known(id);
        });
        const fresh = paper.afresh();
        for (const id of paper.lines.keys()) {
          const now = said(fresh, id);
          expect(said(world, id)).toBe(now);
          expect(known(id)).toBe(now);
        }
      }),
      { numRuns: Number(process.env.RUNS ?? 400) }
    );
  }, 60_000);
});
