import { describe, expect, it } from 'vitest';
import { list, matrix, vector, type Value } from '../../../src/lib/math/value';
import type { Axis, Part, Reading, Verdict } from '../../../src/lib/math/world-types';
import { answersOf, lateIn, type Bit, type How } from '../../../src/lib/ui/math/answer';
import { sentence } from '../../../src/lib/ui/math/sentence';
import { Steady } from '../../../src/lib/ui/math/steady';

const ok = (...parts: Partial<Part>[]): Reading => ({
  id: 'l',
  rev: 1,
  state: 'ok',
  parts: parts.map((part) => ({ kind: 'expression', axes: [], ...part }))
});
const open = (missing: string[], part: Partial<Part> = {}): Reading => ({
  ...ok(part),
  state: 'open',
  problem: { message: `${missing.join(', ')} has no value yet.`, missing }
});
const axis = (n: number, more: Partial<Axis> = {}): Axis => ({
  line: 'x', name: 'x', from: 0, to: 3, step: 3 / n, counting: false,
  values: Float64Array.from({ length: n }, (_, i) => (3 * i) / n),
  ...more
});
const family = (data: Float64Array | Value[], dims = [data.length]): Pick<Part, 'family'> => ({
  family: { axes: dims.map((n) => axis(n)), dims, data }
});
const verdict = (is: Verdict['is'], say: string, by?: Verdict['by']): Partial<Part> => ({
  kind: 'claim', verdict: { is, by, say }
});

/** In one line, the way it is read. */
const show = (bit: Bit): string => {
  switch (bit.k) {
    case 'number':
      return `${bit.sign} ${bit.text}`.trim();
    case 'math':
      return `${bit.sign} $${bit.latex}$`.trim();
    case 'guess':
      return `looks like $${bit.latex}$`;
    case 'spark':
      return '~';
    case 'soon':
      return '…';
    case 'verdict':
      return `${bit.is}: ${bit.say}`;
    case 'problem':
      return `! ${bit.say}`;
    case 'missing':
      return `${bit.names.join(' and ')} ${bit.say} ${bit.offers.map((o) => `[${o}]`).join('')}`;
    default:
      return bit.text;
  }
};
const said = (reading: Reading, how?: How): string => answersOf(reading, how).map(show).join(' | ');

describe('what is said about a line', () => {
  it('is nothing when there is nothing to add', () => {
    expect(said(ok({ kind: 'number', name: 'a', value: 2 }))).toBe('');
    expect(said(ok({ kind: 'drive', name: 'dx' }))).toBe('');
    expect(said(ok({ kind: 'function', name: 'f' }))).toBe('');
    expect(said({ ...ok(), state: 'empty', parts: [] })).toBe('');
    expect(said({ ...ok(), state: 'incomplete', parts: [] })).toBe('');
  });

  it('is a number, with its exact form in front', () => {
    expect(said(ok({ value: 8.9955005 }))).toBe('= 8.9955');
    expect(said(ok({ value: 256 / 3, exact: '\\frac{256}{3}' }))).toBe('= $\\frac{256}{3}$ | ≈ 85.3333');
    expect(said(ok({ value: 12, exact: '12' }))).toBe('= 12');
    expect(said(ok({ value: NaN }))).toBe('not defined here');
    expect(said(ok({ value: 1e30 }))).toBe('= $10^{30}$');
  });

  it('is how a change is made up, and then what that comes to', () => {
    const change = { value: 12.61, formula: '3t^{2}+3t\\,dt+dt^{2}', notes: ['uses dt = 0.1'] };
    expect(said(ok(change))).toBe('= $3t^{2}+3t\\,dt+dt^{2}$ | = 12.61 | uses dt = 0.1');
    // there is no room for that in a sentence
    expect(said(ok(change), { compact: true })).toBe('= 12.61');
  });

  it('counts the pieces of what runs', () => {
    expect(said(ok({ kind: 'running', axes: [axis(3000)] }))).toBe('3000 pieces');
    expect(said(ok({ kind: 'running', axes: [axis(1)] }))).toBe('1 piece');
    expect(said(ok({ kind: 'running', axes: [axis(10, { counting: true })] }))).toBe('10 numbers');
    expect(said(ok({ kind: 'running', axes: [axis(4)], notes: ['0.2 left over'] })))
      .toBe('4 pieces | 0.2 left over');
  });

  it('sums up many values', () => {
    const values = family(Float64Array.of(0, 1, 4));
    expect(said(ok(values))).toBe('3 values | ~');
    expect(said(ok({ ...values, exact: '3x^{2}' }))).toBe('= $3x^{2}$ | 3 values | ~');
    expect(said(ok({ ...values, total: { value: 5, what: 'sum' } }))).toBe('3 values | ~ | total 5');
    expect(said(ok(family(new Float64Array(12), [3, 4])))).toBe('3 × 4 values');
    // in a sentence, one of them is enough
    const both = ok({ ...values, exact: '3x^{2}', total: { value: 5, what: 'sum' } });
    expect(said(both, { compact: true })).toBe('total 5');
    expect(said(ok({ ...values, exact: '3x^{2}' }), { compact: true })).toBe('= $3x^{2}$');
  });

  it('typesets vectors and matrices, and says true and false', () => {
    expect(said(ok({ value: vector([4, 6]) }))).toBe('= $\\left(4,\\,6\\right)$');
    expect(said(ok({ value: vector([1, 2]) }), { src: 'v=\\left(1,2\\right)' })).toBe('');
    expect(said(ok({ value: matrix(1, 2, [3, 4]) }))).toBe('= $\\begin{bmatrix}3&4\\end{bmatrix}$');
    const large = matrix(8, 7, Array.from({ length: 56 }, (_, i) => i));
    expect(said(ok({ value: large }))).toBe(
      '= $\\begin{bmatrix}0&1&2&\\cdots&6\\\\7&8&9&\\cdots&13\\\\14&15&16&\\cdots&20\\\\' +
        '\\vdots&\\vdots&\\vdots&\\ddots&\\vdots\\\\49&50&51&\\cdots&55\\end{bmatrix}$ | 8 × 7'
    );
    const long = list(Array.from({ length: 20 }, (_, i) => i));
    expect(said(ok({ value: long }))).toBe(
      '= $\\left[0,\\,1,\\,2,\\,3,\\,4,\\,\\ldots,\\,19\\right]$'
    );
    expect(said(ok({ value: true }))).toBe('yes: true');
    expect(said(ok({ value: false }))).toBe('no: false');
  });

  it('shows how a sequence begins, and that it goes on', () => {
    const terms = (n: number) => list(Array.from({ length: n }, (_, k) => k * k));
    const sequence = (n: number, more = {}) => ok({ kind: 'sequence', name: 'a', value: terms(n), ...more });
    expect(said(sequence(8))).toBe('= $0,\\,1,\\,4,\\,9,\\,16,\\,\\ldots$');
    expect(answersOf(sequence(8))).toMatchObject([
      { shorter: ['0,\\,1,\\,4,\\,\\ldots', '0,\\,1,\\,\\ldots', '0,\\,\\ldots'] }
    ]);
    const notes = ['undefined after a₂'];
    expect(said(sequence(3, { notes }))).toBe('= $0,\\,1,\\,4$ | undefined after a₂');
  });

  it('knows what to leave out or to shorten where there is little room', () => {
    const math = (reading: Reading) => answersOf(reading).filter((bit) => bit.k === 'math');
    // the exact form of a number stays, a formula beside a number is only an extra
    expect(math(ok({ value: 1 / 3, exact: '\\frac{1}{3}' }))).toMatchObject([{ exact: true }]);
    expect(math(ok({ value: 12, formula: '3t^{2}' }))).toMatchObject([{ spare: true }]);
    expect(math(ok({ ...family(Float64Array.of(0, 1)), exact: '3x^{2}' }))).toMatchObject([{ spare: true }]);
    expect(math(open(['x'], { exact: '3x^{2}' }))).toEqual([{ k: 'math', sign: '=', latex: '3x^{2}' }]);
    const long = [0.6, 2.66667, 1.375, 1.72727, 1.62036];
    expect(math(ok({ value: list(long) }))).toMatchObject([
      { shorter: ['\\left[0.6,\\,2.6667,\\,\\ldots,\\,1.6204\\right]'] }
    ]);
    expect(math(ok({ value: vector(long) }))).toMatchObject([
      { shorter: ['\\left(0.6,\\,2.6667,\\,\\ldots,\\,1.6204\\right)'] }
    ]);
    expect(math(ok({ value: list([1, 2, 3, 4]) }))[0]).not.toHaveProperty('shorter');
    const wide = matrix(1, 6, [1, 2, 3, 4, 5, 6]);
    expect(math(ok({ value: wide }))[0]).toMatchObject({
      latex: '\\begin{bmatrix}1&2&3&\\cdots&6\\end{bmatrix}',
      shorter: ['\\begin{bmatrix}1&2&\\cdots&6\\end{bmatrix}', '\\begin{bmatrix}1&\\cdots&6\\end{bmatrix}']
    });
  });

  it('judges claims', () => {
    const moods = (['true', 'always', 'false', 'never', 'sometimes', 'limit', 'unknown'] as const)
      .map((is) => said(ok(verdict(is, 'so'))));
    expect(moods).toEqual([
      'yes: so', 'yes: so', 'no: so', 'no: so', 'partly: so', 'closer: so', 'unknown: so'
    ]);
    // an equation that is to be drawn is no claim about anything
    expect(said(ok({ kind: 'claim' }))).toBe('');
  });

  it('leaves out what the line says itself', () => {
    const points = list([vector([1, 2]), vector([3, 4])]);
    const written = 'P=\\left\\lbrack\\left(1,2\\right),\\left(3,4\\right)\\right\\rbrack';
    expect(said(ok({ value: points }), { src: written })).toBe('');
    const v = { value: 0.5, exact: '\\frac{1}{2}' };
    expect(said(ok(v), { src: 'h=\\frac{1}{2}' })).toBe('= 0.5');
    expect(said(ok(v), { src: '\\frac{1}{4}+\\frac{1}{4}' })).toBe('= $\\frac{1}{2}$ | ≈ 0.5');
    const hint = { latex: '\\sqrt{2}', text: '√2' };
    expect(said(ok({ value: Math.SQRT2, hint }), { src: '\\sqrt{2}' })).toBe('= 1.41421');
    expect(said(ok({ value: Math.SQRT2, hint }), { src: 'L' })).toBe('= 1.41421 | looks like $\\sqrt{2}$');
  });

  it('does not repeat an equals sign that is there already', () => {
    expect(said(ok({ value: 5 }), { asked: true })).toBe('5');
    expect(said(ok({ value: 12.61, formula: '3t^{2}' }), { asked: true })).toBe('$3t^{2}$ | = 12.61');
  });
});

describe('names without a value', () => {
  it('get two offers: one value, or many', () => {
    expect(said(open(['a']))).toBe('a has no value yet [a=1][a=0\\to3]');
    expect(said(open(['theta', 'v_max']))).toBe(
      '\\theta and v_{\\mathrm{max}} have no value yet [\\theta=1][\\theta=0\\to3]'
    );
    // what counts starts with 1 and goes a little further
    expect(said(open(['n']))).toBe('n has no value yet [n=5][n=1\\to10]');
  });

  it('get a rule when they are used like a function', () => {
    const offers = '[g\\left(x\\right)=x^2][g=1]';
    expect(said(open(['g']), { src: 'g\\left(2\\right)' })).toBe(`g has no value yet ${offers}`);
    expect(said(open(['g']), { src: 'g+\\log\\left(2\\right)' })).toBe(
      'g has no value yet [g=1][g=0\\to3]'
    );
  });

  it('may have one in another idea, and then that is what is offered', () => {
    const board: Record<string, { latex: string; idea: string }> = {
      f: { latex: 'f\\left(x\\right)=x^{2}', idea: 'Area as a sum' },
      dx: { latex: 'dx=0.5', idea: 'Area as a sum' },
      c: { latex: 'c=3', idea: '' },
      k: { latex: 'k=1\\to4', idea: 'The derivative of the area is what we began with' }
    };
    const ask = (...names: string[]) => said(open(names), { elsewhere: (name) => board[name] });
    expect(ask('f')).toBe('f has a value only in “Area as a sum” [f\\left(x\\right)=x^{2}]');
    expect(ask('f', 'dx')).toBe('f and dx have a value only in “Area as a sum” [f\\left(x\\right)=x^{2}][dx=0.5]');
    expect(ask('c')).toBe('c has a value only in another idea [c=3]');
    expect(ask('c', 'f')).toBe('c and f have a value only in other ideas [c=3][f\\left(x\\right)=x^{2}]');
    expect(ask('k')).toBe('k has a value only in “The derivative of the area is…” [k=1\\to4]');
    expect(ask('z', 'dx')).toBe('z and dx have no value here [dx=0.5]');
    expect(ask('z')).toBe('z has no value yet [z=1][z=0\\to3]');
  });

  it('are fine when there is a formula, or a guess at one', () => {
    expect(said(open(['x'], { exact: '3x^{2}' }))).toBe('= $3x^{2}$');
    const hint = { latex: '\\frac{n(n+1)}{2}', text: 'n(n+1)/2' };
    expect(said(open(['n'], { hint }))).toBe('looks like $\\frac{n(n+1)}{2}$');
  });

  it('are not mentioned while the line is written or in a sentence', () => {
    expect(said(open(['a']), { typing: true })).toBe('');
    expect(said(open(['a']), { compact: true })).toBe('');
    expect(said(open(['x'], { exact: '3x^{2}' }), { typing: true })).toBe('= $3x^{2}$');
  });
});

describe('while a line is written', () => {
  const wrong: Reading = { ...ok(), state: 'error', problem: { message: 'No.' }, parts: [] };

  it('nothing is missing until somebody leaves it unfinished', () => {
    const half: Reading = {
      ...ok(), state: 'incomplete', problem: { message: 'Something is missing after +.' }, parts: []
    };
    expect(said(half, { typing: true })).toBe('');
    expect(said(half)).toBe('Something is missing after +.');
    expect(said(half, { compact: true })).toBe('');
  });

  it('mistakes wait, and so do claims that do not hold yet', () => {
    expect(said(wrong, { typing: true })).toBe('');
    expect(said(wrong)).toBe('! No.');
    expect(said(ok(verdict('false', 'off by 3')), { typing: true })).toBe('');
    expect(said(ok(verdict('always', 'always true')), { typing: true })).toBe('yes: always true');
  });
});

describe('while something changes', () => {
  const third = ok({ value: 1 / 3, exact: '\\frac{1}{3}' });
  const guess = ok({ value: Math.LN2, hint: { latex: '\\ln 2', text: 'ln 2' } });
  const rate = ok({ value: 12, formula: '3t^{2}' });
  const slope = open(['x'], { exact: '3x^{2}' });
  const nobody = new Set<string>();

  it('values are said at once, and the rest when it is calm', () => {
    const late = [third, guess, rate, slope, open(['n', 'x'])];
    expect(late.map((reading) => said(reading, { calm: nobody }))).toEqual([
      '= 0.333333', '= 0.693147', '= 12', '', ''
    ]);
    for (const reading of late) {
      expect(said(reading, { calm: new Set(lateIn(reading)) })).toBe(said(reading));
    }
  });

  it('what has not changed stays', () => {
    const both = ok({ value: 37 / 3, exact: '\\frac{37}{3}', formula: '3t^{2}+t' });
    expect(said(both, { calm: new Set(['3t^{2}+t']) })).toBe('= $3t^{2}+t$ | = 12.3333');
  });

  it('a line that is still being worked out says what it said before, or that there is more to come', () => {
    const [before, fresh] = [ok({ value: 5 }), ok({ kind: 'definition', name: 's' })];
    expect(said({ ...before, late: true })).toBe('= 5');
    expect(said({ ...fresh, late: true })).toBe('…');
    // not between two keys
    expect(said({ ...fresh, late: true }, { calm: nobody })).toBe('');
    expect(said(fresh)).toBe('');
  });

  it('nothing is late about plain values', () => {
    expect(lateIn(ok({ value: 5 }))).toEqual([]);
    expect(lateIn(ok(verdict('true', 'true')))).toEqual([]);
    expect(lateIn({ ...ok(), state: 'error', parts: [] })).toEqual([]);
  });
});

describe('names in a sentence', () => {
  /** With the names between underscores. */
  const set = (text: string, src?: string): string =>
    sentence(text, src).map((p) => (p.isName ? `_${p.text}_` : p.text)).join('');

  it.each([
    ['off by 0.61, and equal as dt → 0', '', 'off by 0.61, and equal as _dt_ → 0'],
    ['not always: with a = 1, b = 1 it is 4 and 2', '', 'not always: with _a_ = 1, _b_ = 1 it is 4 and 2'],
    ['true for 0 ≤ x ≤ 3', '', 'true for 0 ≤ _x_ ≤ 3'],
    ['uses dtheta = 0.01', '', 'uses _dθ_ = 0.01'],
    ['true for θ ≈ 1.2 and 3 more', '', 'true for _θ_ ≈ 1.2 and 3 more'],
    ['give y a value first', 'x^2+y^2=9', 'give _y_ a value first'],
    ['give a a value first', 'a\\,x=2', 'give a a value first'],
    ['never true for real x', '\\sqrt{x}=-1', 'never true for real _x_'],
    ['never true for real x₁, dx', 'x_{1}=dx', 'never true for real _x₁_, _dx_'],
    ['true, ignoring what shrinks faster than dx', 'df=2x\\,dx', 'true, ignoring what shrinks faster than _dx_'],
    ['give loss a value first', 'loss=3k', 'give _loss_ a value first'],
    // letters of commands and of other words are no names
    ['true for all 3 values tried', '\\sin\\left(t\\right)=s', 'true for all 3 values tried'],
    ['0.2 left over', 'x=0\\to3', '0.2 left over'],
    ['These vectors have 2 and 3 entries.', 'v+w', 'These vectors have 2 and 3 entries.'],
    ['', 'x', '']
  ])('%s', (text, src, expected) => {
    expect(set(text, src)).toBe(expected);
  });
});

describe('while numbers move', () => {
  const rest = ok({ value: 12.61, formula: '3t^{2}+3t\\,dt+dt^{2}' });
  const quick = ok({ value: 12.3 });
  /** One line, first at rest and then on the move, built on `basis`. */
  const follow = (steady = new Steady()) => ({
    rests: (reading: Reading, basis = 's=t^3') => steady.keep(reading, () => basis, () => false),
    moves: (reading: Reading, basis = 's=t^3') => steady.keep(reading, () => basis, () => true)
  });

  it('formulas in names stay', () => {
    const line = follow();
    expect(line.rests(rest)).toBe(rest);
    expect(line.moves(quick).parts[0]).toMatchObject({
      value: 12.3, formula: '3t^{2}+3t\\,dt+dt^{2}'
    });
  });

  it('they go when something else has changed', () => {
    const line = follow();
    line.rests(rest);
    expect(line.moves(quick, 's=2t^3')).toBe(quick);
    expect(line.moves({ ...quick, state: 'error', parts: [] }).parts).toEqual([]);
  });

  it('without a value, a formula is the answer itself', () => {
    const line = follow();
    line.rests(open(['u'], { exact: '2a\\,u' }));
    expect(said(line.moves(open(['u'])))).toBe('= $2a\\,u$');
    // next to a value it is another way to write that value, which has changed
    const third = follow();
    third.rests(ok({ value: 1 / 3, exact: '\\frac{1}{3}' }));
    expect(said(third.moves(ok({ value: 0.35 })))).toBe('= 0.35');
  });

  describe('a claim that was proven', () => {
    const proven = ok(verdict('always', 'always true', 'proof'));
    const tried = ok(verdict('always', 'true for all 9 values tried', 'test'));
    const partly = ok(verdict('sometimes', 'true for t = 0', 'test'));

    it('stays proven while nothing speaks against it', () => {
      const line = follow();
      line.rests(proven);
      expect(said(line.moves(tried))).toBe('yes: always true');
      expect(said(line.moves(partly))).toBe('partly: true for t = 0');
      expect(said(line.moves(tried))).toBe('yes: always true');
      expect(said(line.moves(tried, 's=2t^3'))).toBe('yes: true for all 9 values tried');
    });

    it('is only tested when that is all the board has found in the end', () => {
      const line = follow();
      line.rests(proven);
      expect(said(line.rests(tried))).toBe('yes: true for all 9 values tried');
      expect(said(line.moves(tried))).toBe('yes: true for all 9 values tried');
    });

    it('says at once where it is true, because that moves too', () => {
      const line = follow();
      line.rests(ok(verdict('sometimes', 'true for t = √2', 'proof')));
      const near = ok(verdict('sometimes', 'true for t ≈ 1.5', 'test'));
      expect(said(line.moves(near))).toBe('partly: true for t ≈ 1.5');
    });
  });

  it('lines that have nothing of this cost nothing', () => {
    const steady = new Steady();
    const never = () => {
      throw new Error('not needed');
    };
    expect(steady.keep(quick, never, never)).toBe(quick);
    expect(steady.keep(quick, never, never)).toBe(quick);
  });
});
