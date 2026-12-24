import type { ThreadObject } from '../../board/types';

type NewThread = Omit<ThreadObject, 'id' | 'idea' | 'born'>;

const between = (a: string, b: string, kind: ThreadObject['kind']): NewThread => ({
  type: 'thread',
  a,
  b,
  label: '',
  kind,
  x: 0,
  y: 0,
  w: 0,
  h: 0
});

/** "a leads to b", drawn by hand. */
export const linkThread = (a: string, b: string): NewThread => between(a, b, 'link');

/** "b started as a copy of a", with the lines that were copied. */
export const branchThread = (
  a: string,
  b: string,
  lines: NonNullable<ThreadObject['lines']>
): NewThread => ({ ...between(a, b, 'branch'), ...(lines.length > 0 ? { lines } : {}) });
