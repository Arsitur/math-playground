import { COUNTING } from '../../math/ast';
import type { Family, Part, Reading } from '../../math/world-types';
import { isList, isMatrix, isShape } from '../../math/value';
import { numberLatex, numberText } from './numbers';
import { countOf, familyText, isCut, isWordy, shorterLatex, termsLatex, valueLatex } from './values';
import { isNowhere } from '../../math/format';
import { nameLatex } from '../../math/parse';

/** One thing said about a line. The view only has to draw these, in this order. */
export type Bit =
  /** A result, with the sign before it. */
  | { k: 'number'; sign: '=' | '≈' | ''; text: string }
  | {
      k: 'math';
      sign: '=' | '';
      latex: string;
      /** The exact form of a result, which comes and goes with the numbers. */
      exact?: boolean;
      /** The result stands next to it, so it can be left out where there is no room. */
      spare?: boolean;
      /** What to say instead where there is no room for all of it, from long to short. */
      shorter?: readonly string[];
    }
  /** Plain words: `3000 pieces`. */
  | { k: 'text'; text: string }
  /** Less important than the rest: a remark. */
  | { k: 'aside'; text: string }
  /** There is nothing to say yet, but there will be. */
  | { k: 'soon' }
  /** What it may be. Nothing has proven it. */
  | { k: 'guess'; latex: string }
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
  /**
   * What was found out late, see `lateIn`, and has not changed for a moment. The rest of it waits,
   * because between two keys it would only flash by. Without this, everything is said at once.
   */
  calm?: ReadonlySet<string>;
  /** The line as it is written. What only repeats it is not said. */
  src?: string;
  /** What a name without a value means in an idea that cannot be seen from this line. */
  elsewhere?: (name: string) => { latex: string; idea: string } | undefined;
}

/** What to say about a line, from what the world knows about it. */
export function answersOf(reading: Reading, how: How = {}): Bit[] {
  const bits = said(reading, how);
  const [first] = bits;
  if (!how.asked || !first || !('sign' in first)) return bits;
  return [{ ...first, sign: '' }, ...bits.slice(1)];
}

/**
 * Everything in a reading that takes the board a moment to find out: other forms of a number,
 * formulas, guesses, and that a name is missing. A value on its own is there at once.
 */
export function lateIn({ state, parts, problem, late: isLate }: Reading): string[] {
  const found = parts.flatMap(({ exact, formula, hint }) => [exact, formula, hint?.latex]);
  const late = found.filter((latex) => latex !== undefined);
  if (isLate) late.push(SOON);
  return state === 'open' && late.length === 0 ? [missingIn(problem)] : late;
}

/** Stands for all that a line has to say, as long as that is being worked out. */
const SOON = '…';

const missingIn = (problem: Reading['problem']): string => problem?.missing?.join(', ') ?? '';

const isCalm = (text: string | undefined, { calm }: How): text is string =>
  text !== undefined && (!calm || calm.has(text));

function said(reading: Reading, how: How): Bit[] {
  switch (reading.state) {
    case 'empty':
      return [];
    case 'incomplete':
      // somebody left it like this, and may wonder why it has no answer
      if (!reading.problem || how.typing || how.compact) return [];
      return [{ k: 'aside', text: reading.problem.message }];
    case 'error':
      if (how.typing) return [];
      return [{ k: 'problem', say: reading.problem?.message ?? 'This cannot be worked out.' }];
    case 'open':
      return openBits(reading, how);
    case 'ok': {
      const bits = reading.parts.flatMap((part) => partBits(part, how));
      const isSoon = reading.late && !bits.length && isCalm(SOON, how);
      return isSoon ? [{ k: 'soon' }] : bits;
    }
  }
}

function openBits({ parts, problem }: Reading, how: How): Bit[] {
  // a formula was found all the same, so nothing has to be done about the names
  if (parts.some((part) => part.exact || part.hint)) {
    return parts.flatMap((part) => (part.exact ? formBits(part.exact, how) : guessBits(part, how)));
  }
  if (how.typing || how.compact || !isCalm(missingIn(problem), how)) return [];
  const names = problem?.missing ?? [];
  if (names.length === 0) return problem ? [{ k: 'aside', text: problem.message }] : [];
  const has = names.length === 1 ? 'has' : 'have';
  const found = names.flatMap((name) => how.elsewhere?.(name) ?? []);
  const missing = { k: 'missing', names: names.map(nameLatex) } as const;
  if (!found.length) return [{ ...missing, say: `${has} no value yet`, offers: offersFor(names[0], how) }];
  // it is on the board all the same, so nobody should have to guess why it does not count here
  const isAll = found.length === names.length;
  const say = isAll ? `${has} a value only in ${whereIn(found.map(({ idea }) => idea))}` : `${has} no value here`;
  return [{ ...missing, say, offers: [...new Set(found.map(({ latex }) => latex))] }];
}

const LONG_TITLE = 32;

/** Some ideas by their titles, as short as they can be told apart. */
function whereIn(titles: readonly string[]): string {
  const [first, ...others] = new Set(titles.map((title) => title.trim()));
  if (others.length) return 'other ideas';
  if (!first) return 'another idea';
  if (first.length <= LONG_TITLE) return `“${first}”`;
  const start = first.slice(0, LONG_TITLE);
  // not in the middle of a word, unless it is a very long one
  return `“${start.replace(/(?<=.{8})\s+\S*$/, '')}…”`;
}

/** Two ways to give a name something to be: one value or many, or a rule where it is used like one. */
function offersFor(name: string, { src = '' }: How): string[] {
  const latex = nameLatex(name);
  const line = bare(src);
  const at = line.indexOf(`${latex}(`);
  // the g in `\\log(` is not a name
  const isRule = at >= 0 && !/[a-zA-Z]/.test(line[at - 1] ?? '');
  if (isRule) return [`${latex}\\left(x\\right)=x^2`, `${latex}=1`];
  return COUNTING.has(name) ? [`${latex}=5`, `${latex}=1\\to10`] : [`${latex}=1`, `${latex}=0\\to3`];
}

type MathBit = Extract<Bit, { k: 'math' }>;

const equals = (latex: string, as: Partial<MathBit> = {}): Bit => ({ k: 'math', sign: '=', latex, ...as });

/** A formula that says more than the line itself, once it is sure. */
const formBits = (latex: string | undefined, how: How, as?: Partial<MathBit>): Bit[] =>
  isCalm(latex, how) && !repeats(latex, how) ? [equals(latex, as)] : [];

const bare = (latex: string): string =>
  latex
    .replace(/\\(left|right|mleft|mright)(?![a-zA-Z])|\\[,:;! ]|\s/g, '')
    .replace(/\\([lr])brack(?![a-zA-Z])/g, (_, side) => (side === 'l' ? '[' : ']'));

/** `(1,2)` as the answer to `v=(1,2)`. */
function repeats(latex: string, { src }: How): boolean {
  if (!src) return false;
  const [said, written] = [bare(latex), bare(src)];
  return written === said || written.endsWith(`=${said}`) || written.includes(`=${said},`);
}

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
  bits.push(...guessBits(part, how));
  if (!how.compact) for (const text of part.notes ?? []) bits.push({ k: 'aside', text });
  return bits;
}

function guessBits({ hint }: Part, how: How): Bit[] {
  if (!hint || how.compact || !isCalm(hint.latex, how) || repeats(hint.latex, how)) return [];
  return [{ k: 'guess', latex: hint.latex }];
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
  const { formula, family } = part;
  if (family) return familyBits(part, family, how);
  // `ds/dt = 3t² + 3t dt + dt²` first, and then what that comes to
  const result = valueBits(part, how);
  const spare = result.length > 0;
  return [...(how.compact ? [] : formBits(formula, how, { spare })), ...result];
}

function familyBits(part: Part, family: Family, how: How): Bit[] {
  const { total } = part;
  if (how.compact && total) return [{ k: 'text', text: totalText(total) }];
  const bits = formBits(part.exact, how, { spare: !how.compact });
  if (!how.compact) {
    bits.push({ k: 'text', text: familyText(family) });
    if (family.data instanceof Float64Array && family.dims.length === 1 && family.data.length > 1) {
      bits.push({ k: 'spark', data: family.data });
    }
    if (total) bits.push({ k: 'text', text: totalText(total) });
  }
  return bits;
}

function valueBits(part: Part, how: How): Bit[] {
  const { value, total } = part;
  if (value === undefined) return formBits(part.exact, how);
  if (isNowhere(value)) return [{ k: 'text', text: 'not defined here' }];
  if (typeof value === 'number') return numberBits(value, part.exact, how);
  if (typeof value === 'boolean') return [{ k: 'verdict', is: value ? 'yes' : 'no', say: String(value) }];
  if (part.kind === 'sequence' && isList(value)) {
    return [equals(termsLatex(value.items), { shorter: [4, 3, 2].map((n) => termsLatex(value.items, n)) })];
  }
  if (isWordy(value)) {
    if (part.exact) return formBits(part.exact, how);
    if (!isShape(value) || how.compact) return [];
    const bits: Bit[] = [{ k: 'text', text: countOf([value]) }];
    if (total) bits.push({ k: 'text', text: totalText(total) });
    return bits;
  }
  const isForm = isCalm(part.exact, how);
  const latex = isForm ? part.exact! : valueLatex(value);
  if (repeats(latex, how)) return [];
  const shorter = isForm ? [] : shorterLatex(value);
  const bit = equals(latex, { ...(isForm && { exact: true }), ...(shorter.length && { shorter }) });
  if (part.exact || how.compact || !isMatrix(value) || !isCut(value)) return [bit];
  return [bit, { k: 'aside', text: `${value.rows} × ${value.cols}` }];
}

function numberBits(value: number, form: string | undefined, how: How): Bit[] {
  // 200! is too large for a number, but not for its first digits and a power of 10
  if (!Number.isFinite(value) && form) return [equals(form)];
  // 1.2 × 10⁻⁷ needs real superscripts
  const text = numberText(value);
  const plain: Bit = text.includes('10') && /[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(text)
    ? { k: 'math', sign: '=', latex: numberLatex(value) }
    : { k: 'number', sign: '=', text };
  const other = form && bare(form) !== numberLatex(value) ? formBits(form, how, { exact: true }) : [];
  if (other.length === 0) return [plain];
  return [...other, { k: 'number', sign: '≈', text }];
}

const totalText = ({ value, what }: NonNullable<Part['total']>): string =>
  `${what === 'sum' ? 'total' : what} ${numberText(value)}`;
