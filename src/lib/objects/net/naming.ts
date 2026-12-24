import { builtin, CONSTANTS } from '../../math/names';
import { nameLatex } from '../../math/parse';

/** Names of the inputs: `x, y` for two of them. */
export const inputNames = (inputs: number): string[] =>
  inputs <= 3
    ? ['x', 'y', 'z'].slice(0, inputs)
    : Array.from({ length: inputs }, (_, k) => `x_${k + 1}`);

/** `N(x, y)` in LaTeX. */
export const headOf = (name: string, inputs: number): string =>
  `${nameLatex(name)}(${inputNames(inputs).map(nameLatex).join(', ')})`;

/** Why a network cannot be called this, or null when it can. */
export function problemWith(name: string, taken: ReadonlySet<string>): string | null {
  if (!/^\p{L}+(_[\p{L}\d]+)?$/u.test(name)) {
    return 'A name is made of letters, with an index if you like: N, or N_2.';
  }
  if (builtin(name) || CONSTANTS.has(name)) return `${name} already means something else.`;
  if (taken.has(name)) return `There already is another ${name} here.`;
  return null;
}
