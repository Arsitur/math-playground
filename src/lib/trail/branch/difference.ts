/** What a branch says differently, line by line, in words short enough to stand on a thread. */

/** Longer formulas than this are not worth reading there. */
const SHORT = 22;
/** So many changes are told, the others only counted. */
const TOLD = 2;

export interface Changed {
  was: string;
  is: string;
}

const tidy = (src: string): string => src.replace(/\\[,:;! ]|~|\s+/g, ' ').replace(/ +/g, ' ').trim();
const alike = (a: string, b: string): boolean => a.replaceAll(' ', '') === b.replaceAll(' ', '');

/** The copied lines that no longer say the same as the ones they were copied from. */
export function changedLines(
  pairs: readonly (readonly [was: string, is: string])[],
  srcOf: (line: string) => string | undefined
): Changed[] {
  return pairs.flatMap(([a, b]) => {
    const [was, is] = [srcOf(a), srcOf(b)];
    if (was === undefined || is === undefined) return [];
    const [x, y] = [tidy(was), tidy(is)];
    return alike(x, y) || x === '' || y === '' ? [] : [{ was: x, is: y }];
  });
}

/**
 * The same as a short text, formulas between dollars: `$dx$: $0.1 \to 0.01$`. Empty when nothing
 * has changed.
 */
export function difference(changes: readonly Changed[]): string {
  const looked = changes.slice(0, changes.length > TOLD + 1 ? TOLD : TOLD + 1);
  const told = [...new Set(looked.map(tell).filter((t) => t !== null))];
  const more = changes.length - told.length;
  if (told.length === 0) return more === 0 ? '' : `${more} ${more === 1 ? 'line' : 'lines'} changed`;
  return told.join(', ') + (more > 0 ? ` and ${more} more` : '');
}

function tell({ was, is }: Changed): string | null {
  const [a, b] = [halves(was), halves(is)];
  const name = a && b && alike(a[0], b[0]) ? a[0] : null;
  const [from, to] = name ? [a![1], b![1]] : [was, is];
  const readable = from !== '' && to !== '' && lengthOf(from) <= SHORT && lengthOf(to) <= SHORT;
  if (readable && (!name || lengthOf(name) <= SHORT)) {
    return `${name ? `$${name}$: ` : ''}$${from} \\to ${to}$`;
  }
  return name && lengthOf(name) <= SHORT ? `$${name}$ is different` : null;
}

/** What stands left and right of the first equals sign that is not inside of anything. */
export function halves(src: string): [string, string] | null {
  let depth = 0;
  // a command and an escaped sign count as one: `\{` opens nothing
  for (const { 0: sign, index } of src.matchAll(/\\[a-zA-Z]+|\\.|[^\\]/g)) {
    if (sign === '{' || sign === '(' || sign === '[') depth++;
    else if (sign === '}' || sign === ')' || sign === ']') depth--;
    else if (sign === '=' && depth === 0) {
      return [src.slice(0, index).trim(), src.slice(index + 1).trim()];
    }
  }
  return null;
}

/** About how many signs a formula has when it is typeset. */
export const lengthOf = (latex: string): number =>
  latex
    .replace(/\\(left|right|mleft|mright|mathrm|text|operatorname|displaystyle)(?![a-zA-Z])/g, '')
    .replace(/\\[a-zA-Z]+|\\./g, '#')
    .replace(/[{}^_&\s]/g, '').length;
