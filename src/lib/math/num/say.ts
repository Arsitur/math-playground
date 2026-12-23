/** Values in words, for messages and labels. */

import type { Value } from '../value';
import { plural, shortNumber } from './digits';
import { describe } from './shapes';

/** "a number", "a vector with 3 entries", "a 2 by 3 matrix", "a disk". */
export function kindOf(v: Value): string {
  switch (typeof v) {
    case 'number':
      return 'a number';
    case 'boolean':
      return 'a yes-or-no answer';
    case 'string':
      return 'text';
  }
  switch (v.t) {
    case 'complex':
      return 'a complex number';
    case 'vector':
      return `a vector with ${plural(v.v.length, 'entry', 'entries')}`;
    case 'matrix':
      return `a ${v.rows} by ${v.cols} matrix`;
    case 'list':
      return `a list of ${v.items.length}`;
    case 'fn':
      return 'a function';
    case 'shape':
      if (v.k === 'group') return 'a group of shapes';
      return `${/^[aeiou]/.test(v.k) ? 'an' : 'a'} ${v.k}`;
  }
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const MOST = 6;

/** A value the way it would be written, short enough for a label. */
export function textOf(v: Value): string {
  switch (typeof v) {
    case 'number':
      return shortNumber(v);
    case 'boolean':
      return v ? 'true' : 'false';
    case 'string':
      return v;
  }
  const row = (items: readonly Value[]) => {
    const shown = items.slice(0, MOST).map(textOf);
    return (items.length > MOST ? [...shown, '…'] : shown).join(', ');
  };
  switch (v.t) {
    case 'complex': {
      const size = shortNumber(Math.abs(v.im));
      const im = `${size === '1' ? '' : size}i`;
      if (v.re === 0) return v.im < 0 ? `-${im}` : im;
      return `${shortNumber(v.re)} ${v.im < 0 ? '-' : '+'} ${im}`;
    }
    case 'vector':
      return `(${row(v.v)})`;
    case 'matrix': {
      const rows = Array.from({ length: Math.min(v.rows, MOST) }, (_, i) =>
        row(v.d.slice(i * v.cols, (i + 1) * v.cols))
      );
      return `[${(v.rows > MOST ? [...rows, '…'] : rows).join('; ')}]`;
    }
    case 'list':
      return `[${row(v.items)}]`;
    case 'fn':
      return v.name ?? 'a function';
    case 'shape':
      return describe(v);
  }
}
