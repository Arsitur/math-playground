import type { Why } from './graph';
import type { Next, Step } from './way';

/** Why something is on the way, in a few words. Formulas stand between dollars. Pure. */

export interface Words {
  /** What a line is called, as LaTeX, or a short line itself. Null when it is a long one. */
  nameOf(line: string): string | null;
  /** What a branch says differently. Empty when that is nothing. */
  differenceOf(from: string, branch: string): string;
}

/** So many names are told, the others only counted. */
const NAMES = 3;

export function sayWhy(step: Step, steps: readonly Step[], words: Words): string {
  const at = steps.indexOf(step);
  const place = (id: string): number => steps.findIndex((s) => s.id === id);
  // whoever reads from the top has just read about the one before
  const it = (id: string): string => (place(id) === at - 1 ? 'it' : String(place(id) + 1));

  const held = step.why.filter((w) => w.how === 'holds').map((w) => place(w.from) + 1);
  const said = step.why
    .filter((w) => w.how !== 'holds')
    .sort((a, b) => place(b.from) - place(a.from))
    .map((w) => sayOne(w, it(w.from), step.id, words));
  if (held.length > 0) {
    said.unshift(held.length === at && at > 1 ? 'holds all of these' : `holds ${numbers(held)}`);
  }
  if (said.length > 0) return [...new Set(said)].join(', ');
  return sayWhatFor(step, steps, words) || (step.guess ? 'before that' : '');
}

function sayOne(why: Why, it: string, to: string, words: Words): string {
  switch (why.how) {
    case 'shows': {
      const names = namesOf(why.lines, words);
      return names ? `shows ${names} from ${it}` : `shows ${it}`;
    }
    case 'uses':
      return `uses ${namesOf(why.lines, words) || 'a line'} from ${it}`;
    case 'branch': {
      const different = words.differenceOf(why.from, to);
      return `branch of ${it}${different ? `: ${different}` : ''}`;
    }
    case 'link':
      if (!why.label) return `comes from ${it}`;
      return it === 'it' ? why.label : `${why.label} (from ${it})`;
    case 'holds':
      return `holds ${it}`;
    case 'in':
      return `part of ${it}`;
  }
}

/** The beginning of a way came from nothing, but something came of it. */
function sayWhatFor(step: Step, steps: readonly Step[], words: Words): string {
  const lines = new Set<string>();
  for (const { why } of steps) {
    for (const w of why) {
      if (w.from === step.id && 'lines' in w) for (const line of w.lines) lines.add(line);
    }
  }
  const names = namesOf([...lines], words);
  if (names) return `${names} ${lines.size > 1 ? 'come' : 'comes'} from here`;
  const next = steps.findIndex(({ why }) => why.some((w) => w.from === step.id && w.how !== 'holds'));
  return next < 0 ? '' : `leads to ${next + 1}`;
}

/** What something became later on: seen from where it came from. */
export function sayNext({ id, why }: Next, words: Words): string {
  if (why.how === 'link') return why.label || 'comes from it';
  return sayOne(why, 'it', id, words);
}

/** "f, dx and x", "f, g and 4 more". Empty when none of them has a name. */
function namesOf(lines: readonly string[], words: Words): string {
  const names = [...new Set(lines.map((line) => words.nameOf(line)).filter((n) => n !== null))];
  if (names.length === 0) return '';
  const told = names.slice(0, names.length > NAMES ? NAMES - 1 : NAMES).map((name) => `$${name}$`);
  const more = names.length - told.length;
  return listed(more > 0 ? [...told, `${more} more`] : told);
}

const listed = (words: readonly string[]): string =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** "1, 2 and 5", "2 to 6". */
function numbers(all: readonly number[]): string {
  const sorted = [...all].sort((a, b) => a - b);
  const [first, last] = [sorted[0], sorted.at(-1)!];
  if (sorted.length > 2 && last - first === sorted.length - 1) return `${first} to ${last}`;
  return listed(sorted.map(String));
}
