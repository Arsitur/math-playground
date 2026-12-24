import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { mapChildren, walk, type Node, type Span } from '../../../src/lib/math/ast';
import { paint, parse, toLatex, toText, type Mark } from '../../../src/lib/math/parse';
import { brief as briefly, expression } from './say';
import { trees, typedTrees, WORDS } from './trees';

/** `RUNS=30000` looks for what happens once in a blue moon. */
const numRuns = Number(process.env.RUNS ?? 1500);

/** An e among a, b, c, d and f is a letter and no constant, but looks the same. */
const brief = (node: Node): string => briefly(node).replaceAll('\u02d9', '');

/** In brackets, so that `x = 1` is an equation and not a definition. */
const inside = (node: Node): Node => ({ k: 'vec', items: [node, { k: 'num', v: 0 }] });

const readLatex = (src: string): Node => expression(parse(src, { words: WORDS }));
const readText = (src: string): Node => expression(parse(src, { words: WORDS, format: 'text' }));

/** The same, but with brackets around the start of every sum and product that starts another. */
const apart = (node: Node): Node => {
  const now = mapChildren(node, apart);
  return now.k === 'bin' && now.a.k === 'bin' ? { ...now, a: { ...now.a, apart: true } } : now;
};

/** A dot is written before a digit even where the product had no sign: `2π · 3t`. */
const dotted = (node: Node): Node => {
  const now = mapChildren(node, dotted);
  if (now.k !== 'bin' || now.op !== '*' || !now.quiet) return now;
  const beside: Node = { k: 'bin', op: '*', a: { k: 'sym', name: 'x' }, b: now.b, quiet: true };
  if (!toLatex(beside).startsWith('x\\cdot')) return now;
  const { quiet: _, ...rest } = now;
  return { ...rest, op: 'dot' };
};

/** Names and numbers, the things that get painted. */
function atoms(tree: Node): Node[] {
  const found: Node[] = [];
  walk(tree, (n) => {
    if (n.k === 'sym' || n.k === 'num') found.push(n);
  });
  return found.filter((n) => n.at);
}

test('a sum that ends with a bar gets brackets, like the bar itself', () => {
  const src = 'f+\\left(\\sum_{k=1}^{3}\\left.f\\right|_{x=k}\\right)';
  expect(toLatex(readLatex(src))).toBe(src);
});

describe('whatever is printed reads back as the same thing', () => {
  test('in LaTeX', async () => {
    await fc.assert(
      fc.property(trees, fc.boolean(), (tree, isApart) => {
        const src = toLatex(inside(isApart ? apart(tree) : tree));
        expect(brief(readLatex(src)), src).toBe(brief(inside(dotted(tree))));
      }),
      { numRuns }
    );
  });

  test('typed', async () => {
    await fc.assert(
      fc.property(typedTrees, fc.boolean(), (tree, isApart) => {
        const src = toText(inside(isApart ? apart(tree) : tree));
        expect(brief(readText(src)), src).toBe(brief(inside(tree)));
      }),
      { numRuns }
    );
  });
});

test('painting never changes what a line means', async () => {
  const look = fc.record(
    { color: fc.constantFrom('red', '#3a7'), id: fc.constantFrom('a', 'b') },
    { requiredKeys: [] }
  );
  await fc.assert(
    fc.property(trees, fc.array(fc.tuple(fc.nat(), look), { maxLength: 6 }), (tree, picks) => {
      const src = toLatex(inside(tree));
      const all = atoms(readLatex(src));
      const marks = picks.map(([i, look]): Mark => ({ at: all[i % all.length].at!, ...look }));
      const out = paint(src, marks);
      expect(brief(readLatex(out)), out).toBe(brief(inside(dotted(tree))));
      for (const { id } of marks) if (id) expect(out).toContain(`mark=${id}`);
    }),
    { numRuns }
  );
});

test('a name or a number is exactly what stands at its place', async () => {
  const alone = (src: string, [a, b]: Span): string => brief(readLatex(src.slice(a, b)));
  await fc.assert(
    fc.property(trees, (tree) => {
      const src = toLatex(inside(tree));
      walk(readLatex(src), (n) => {
        // a label like max means something else on its own, and so do the letters \sin and \cos
        if (n.k === 'index') return false;
        if ((n.k === 'num' || (n.k === 'sym' && n.name.length === 1)) && n.at) {
          expect(alone(src, n.at), src).toBe(brief(n));
        }
        return true;
      });
    }),
    { numRuns }
  );
});
