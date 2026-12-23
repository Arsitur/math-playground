import type { Part, Reading } from '../../math/world-types';
import { isShape } from '../../math/value';
import { numberLatex, numberText } from './numbers';
import { countOf, familyText, isWordy, valueLatex } from './values';
import { nameLatex } from './words';

/** One thing said about a line. The view only has to draw these, in this order. */
export type Bit =
  /** A result, with the sign before it. */
  | { k: 'number'; sign: '=' | '≈' | ''; text: string }
  | { k: 'math'; sign: '=' | ''; latex: string }
  /** Plain words: `3000 pieces`. */
  | { k: 'text'; text: string }
  /** Less important than the rest: a remark, a guess. */
  | { k: 'aside'; text: string }
  /** The shape of a family of numbers. */
  | { k: 'spark'; data: Float64Array }
  | { k: 'verdict'; is: Mood; say: string }
  | { k: 'problem'; say: string }
  /** Names that need a value, and what could be written to give them one. */
  | { k: 'missing'; say: string; names: string[]; offers: string[] };

export type Mood = 'yes' | 'no' | 'partly' | 'closer' | 'unknown';

export interface How {
  /** The line is being typed. What is wrong now may be right with the next key. */
  typing?: boolean;
  /** In the middle of a sentence there is only room for the result. */
  compact?: boolean;
  /** The line itself ends with `=`, so the answer does not have to start with one. */
  asked?: boolean;
}

/** What to say about a line, from what the world knows about it. */
export function answersOf(reading: Reading, how: How = {}): Bit[] {
  const bits = said(reading, how);
  const [first] = bits;
  if (!how.asked || !first || !('sign' in first)) return bits;
  return [{ ...first, sign: '' }, ...bits.slice(1)];
}

function said(reading: Reading, how: How): Bit[] {
  switch (reading.state) {
    case 'empty':
    case 'incomplete':
      return [];
    case 'error':
      if (how.typing) return [];
      return [{ k: 'problem', say: reading.problem?.message ?? 'This cannot be worked out.' }];
    case 'open':
      return openBits(reading, how);
    case 'ok':
      return reading.parts.flatMap((part) => partBits(part, how));
  }
}

function openBits({ parts, problem }: Reading, how: How): Bit[] {
  // a formula was found all the same, so nothing has to be done about the names
  const known = parts.flatMap((part) => (part.exact ? [exact(part.exact)] : []));
  if (known.length > 0 || how.typing || how.compact) return known;
  const names = problem?.missing ?? [];
  if (names.length === 0) return problem ? [{ k: 'aside', text: problem.message }] : [];
  const say = names.length === 1 ? 'has no value yet' : 'have no value yet';
  return [{ k: 'missing', say, names: names.map(nameLatex), offers: offersFor(names[0]) }];
}

/** The two ways to give a name something to be: one value, or many. */
const offersFor = (name: string): string[] =>
  [`${nameLatex(name)}=1`, `${nameLatex(name)}=0\\to3`];

const exact = (latex: string): Bit => ({ k: 'math', sign: '=', latex });

function partBits(part: Part, how: How): Bit[] {
  const { kind, verdict } = part;
  if (kind === 'number' || kind === 'drive') return [];
  if (kind === 'claim') {
    if (!verdict) return [];
    const mood = MOODS[verdict.is];
    // half an equation is usually wrong
    if (how.typing && mood !== 'yes') return [];
    return [{ k: 'verdict', is: mood, say: verdict.say }];
  }
  const bits = kind === 'running' ? runningBits(part) : resultBits(part, how);
  if (part.hint && !how.compact) bits.push({ k: 'aside', text: `looks like ${part.hint.text}` });
  if (!how.compact) for (const text of part.notes ?? []) bits.push({ k: 'aside', text });
  return bits;
}

const MOODS: Readonly<Record<NonNullable<Part['verdict']>['is'], Mood>> = {
  true: 'yes',
  always: 'yes',
  false: 'no',
  never: 'no',
  sometimes: 'partly',
  limit: 'closer',
  unknown: 'unknown'
};

function runningBits({ axes: [axis] }: Part): Bit[] {
  if (!axis) return [];
  const n = axis.values.length;
  const noun = axis.counting ? 'number' : 'piece';
  return [{ k: 'text', text: `${numberText(n)} ${noun}${n === 1 ? '' : 's'}` }];
}

function resultBits(part: Part, how: How): Bit[] {
  const { value, family, total } = part;
  if (family) {
    if (how.compact) return total ? [{ k: 'text', text: totalText(total) }] : [];
    const bits: Bit[] = [{ k: 'text', text: familyText(family) }];
    if (family.data instanceof Float64Array && family.dims.length === 1 && family.data.length > 1) {
      bits.push({ k: 'spark', data: family.data });
    }
    if (total) bits.push({ k: 'text', text: totalText(total) });
    return bits;
  }
  if (value === undefined) return part.exact ? [exact(part.exact)] : [];
  if (typeof value === 'number') return numberBits(value, part.exact);
  if (typeof value === 'boolean') return [{ k: 'verdict', is: value ? 'yes' : 'no', say: String(value) }];
  if (isWordy(value)) {
    if (part.exact) return [exact(part.exact)];
    if (!isShape(value) || how.compact) return [];
    const bits: Bit[] = [{ k: 'text', text: countOf([value]) }];
    if (total) bits.push({ k: 'text', text: totalText(total) });
    return bits;
  }
  return [exact(part.exact ?? valueLatex(value))];
}

function numberBits(value: number, form: string | undefined): Bit[] {
  if (Number.isNaN(value)) return [{ k: 'text', text: 'not defined here' }];
  // 1.2 × 10⁻⁷ needs real superscripts
  const text = numberText(value);
  const plain: Bit = text.includes('10') && /[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(text)
    ? { k: 'math', sign: '=', latex: numberLatex(value) }
    : { k: 'number', sign: '=', text };
  if (!form || form.replace(/\s/g, '') === numberLatex(value)) return [plain];
  const about: Bit = { k: 'number', sign: '≈', text };
  return [exact(form), about];
}

const totalText = ({ value, what }: NonNullable<Part['total']>): string =>
  `${what === 'sum' ? 'total' : what} ${numberText(value)}`;
