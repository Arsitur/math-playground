import { spelled } from '../names';
import { GREEK } from './signs';
import type { Atom } from './vocabulary';

/** How names are written: `v_max` is v with "max" below it, `dtheta` is d and θ. */

/** Marks on top of a letter: `x_hat`. */
export const MARKS: ReadonlySet<string> = new Set([
  'hat',
  'bar',
  'tilde',
  'dot',
  'ddot',
  'check',
  'breve'
]);

const NONE: ReadonlySet<string> = new Set();
const COMMANDS: ReadonlyMap<string, string> = new Map([
  ...GREEK,
  ['infinity', '\\infty'],
  ['nabla', '\\nabla'],
  ['ell', '\\ell'],
  ['hbar', '\\hbar']
]);

/** What a nudge belongs to: `x` for `dx`, `f` for `ddf`. Null when the name is not `d` and a name. */
export function nudgeOf(name: string, known: ReadonlySet<string> = NONE): string | null {
  if (name[0] !== 'd' || name.length < 2) return null;
  const rest = name.slice(1);
  const [base] = rest.split('_', 1);
  const isName = [...base].length === 1 || GREEK.has(base) || known.has(base) || known.has(rest);
  return isName ? rest : nudgeOf(rest, known) && rest;
}

/** `v_max` → `v_{\mathrm{max}}`. `known` are names on the board, which may be written plainly. */
export function nameLatex(name: string, known: ReadonlySet<string> = NONE): string {
  name = spelled(name);
  const nudged = nudgeOf(name, known);
  if (nudged !== null) return `d${nameLatex(nudged, known)}`;
  const [base, ...labels] = name.split('_');
  let out = wordLatex(base, known);
  for (const label of labels) {
    out = MARKS.has(label) ? `\\${label}{${undotted(out)}}` : `${out}_{${labelLatex(label)}}`;
  }
  return out;
}

/** The hat of ı and ȷ takes the place of their dot. */
const undotted = (letter: string): string =>
  letter === 'i' ? '\\imath' : letter === 'j' ? '\\jmath' : letter;

function wordLatex(word: string, known: ReadonlySet<string>): string {
  const command = COMMANDS.get(word);
  if (command) return command;
  if ([...word].length === 1) return word;
  const change = changeOf(word);
  if (change) return known.has(word) ? change : `\\mathit{${change}}`;
  return `\\mathrm{${word}}`;
}

/** `Deltax`: a name made of Δ or δ and one letter. */
function changeOf(word: string): string | null {
  const [, delta, rest] = /^([Dd]elta)(.+)$/u.exec(word) ?? [];
  if (!rest) return null;
  const letter = COMMANDS.get(rest) ?? ([...rest].length === 1 ? ` ${rest}` : null);
  return letter && `\\${delta}${letter}`;
}

/** What stands in a subscript as a word. */
export function labelLatex(label: string): string {
  if (label.includes('_')) return nameLatex(label);
  if (/^\d+$/.test(label) || [...label].length === 1) return label;
  return COMMANDS.get(label) ?? `\\mathrm{${label}}`;
}

/** The signs the LaTeX of a name is read as, to find out what they mean next to others. */
export function atomsOf(name: string, known: ReadonlySet<string> = NONE): Atom[] {
  name = spelled(name);
  const nudged = nudgeOf(name, known);
  if (nudged !== null) return [atom('letter', 'd'), ...atomsOf(nudged, known)];
  const [base] = name.split('_', 1);
  if (GREEK.has(base) || [...base].length === 1) return [atom('letter', base)];
  const change = known.has(base) ? changeOf(base) : null;
  if (change) return [atom('letter', base.slice(0, 5)), atom('letter', base.slice(5))];
  return [atom('word', base)];
}

const atom = (t: Atom['t'], name: string): Atom => ({
  t,
  name,
  a: 0,
  b: 0,
  gap: false,
  wrap: null
});
