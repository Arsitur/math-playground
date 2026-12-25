import { live } from '../board/current.svelte';
import type { Color, MathRow } from '../board/types';
import type { Reading, Tune } from '../math/world-types';
import { written } from './show';

/**
 * The number that stands for a name on the board, for objects that ask what comes out for others.
 * Shared by number lines and tables.
 */
export interface Given {
  value: number | undefined;
  /** Where it is written, when it can be changed there. */
  tune: Tune | undefined;
  color: Color | undefined;
}

const NOBODY: Given = { value: undefined, tune: undefined, color: undefined };

/**
 * What a name stands for as the rows that are built on it see it. When none of them is, as it is
 * seen from `line`: one of the object's own, which consists of nothing else.
 */
export function givenBy(name: string, rows: readonly MathRow[], line: string): Given {
  const seen = new Set<string>();
  const next = rows.map(({ id, ref }) => ref ?? id);
  for (let source = next.shift(); source !== undefined; source = next.shift()) {
    if (seen.has(source)) continue;
    seen.add(source);
    if (live.read(source).parts.some((part) => part.name === name && part.kind !== 'function')) {
      return inLine(source, name);
    }
    next.push(...live.sources(source));
  }
  return lookedUp(line, name);
}

/** What a name means for a line that consists of nothing else. */
export function lookedUp(line: string, name: string): Given {
  const [token] = live.tokens(line);
  if (!token?.ref) return { ...NOBODY, color: token?.color as Color | undefined };
  const { color, ...found } = inLine(token.ref, name);
  return { ...found, color: (token.color as Color | undefined) ?? color };
}

/** A name where it is written. */
function inLine(line: string, name: string): Given {
  const part = live.read(line).parts.find((p) => p.name === name);
  const { value, tune } = part ?? {};
  const color = written(line)?.line.color as Color | undefined;
  return { value: typeof value === 'number' && Number.isFinite(value) ? value : undefined, tune, color };
}

/** What is said when nobody would wait for any of it. */
export const TOO_LONG = 'This takes too long to work out.';

/** Why a line has nothing to say about `input`. Null when it is only not finished. */
export function whyNot({ state, problem }: Reading, input: string, otherwise: string): string | null {
  if (state === 'empty' || state === 'incomplete') return null;
  // that the input has no value is nothing to complain about: here it has one
  const missing = problem?.missing?.filter((name) => name !== input) ?? [];
  if (missing.length) return `${missing.join(', ')} ${missing.length > 1 ? 'have' : 'has'} no value yet.`;
  return (state === 'error' && problem?.message) || otherwise;
}
