import { NAMES } from '../../math/names';

/**
 * What letters typed one after another in a formula stand for. Pure: the field asks after every
 * letter, and again when the word is over.
 *
 * A wrong conversion is worse than a missing one. Letters left alone still mean the right thing,
 * because the parser cuts `2pir` by itself, while `num` turned into `νm` would be another name.
 * So a word is converted only when nothing else is likely.
 */

/** A piece of a run of letters: a symbol, or letters that stay letters (`latex` is null). */
export interface Piece {
  text: string;
  latex: string | null;
  /** Greek letters are names like any other; other symbols cannot be on the left of a definition. */
  greek?: boolean;
}

/**
 * - `glue`: may have a letter on each side: `2pir`, `rcostheta`, `xlnx`
 * - `head`: may have one after it: `sumx`, `gradf`
 * - `alone`: only by itself, because it is part of too many other words
 */
type Bond = 'glue' | 'head' | 'alone';

interface Word {
  latex: string;
  bond: Bond;
  greek?: boolean;
}

const words = new Map<string, Word>();

const learn = (names: string, bond: Bond, latex = '', greek = false): void => {
  for (const name of names.split(' ')) words.set(name, { latex: latex || `\\${name}`, bond, greek });
};

for (const { name, tex } of NAMES) if (tex) learn(name, 'alone', tex);
learn('sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan ln log exp sqrt', 'glue');
learn('alpha beta gamma delta zeta theta iota kappa lambda pi rho sigma tau upsilon', 'glue', '', true);
learn('omega Gamma Delta Theta Lambda Pi Sigma Upsilon Phi Psi Omega', 'glue', '', true);
learn('mu nu xi eta chi psi Xi', 'alone', '', true);
learn('epsilon', 'glue', '\\varepsilon', true);
learn('phi', 'glue', '\\varphi', true);
learn('sum prod int partial nabla', 'head');
learn('grad', 'head', '\\nabla');
learn('lim iint', 'alone');
learn('suma', 'alone', '\\sum');
learn('integral integrala', 'alone', '\\int');
learn('limit limita', 'alone', '\\lim');
learn('radical', 'alone', '\\sqrt');
learn('oo infinity infinit', 'alone', '\\infty');
learn('xx', 'alone', '\\times');

/** Read only once the word is over, because so many others begin with them. */
const late = new Map([
  ['in', '\\in'],
  ['to', '\\to'],
  ['and', '\\land'],
  ['or', '\\lor'],
  ['mod', '\\bmod'],
  ['inf', '\\infty'],
  ['deg', '^{\\circ}']
]);

/** Ordinary words that would otherwise be taken apart. */
const ordinary = new Set(
  (
    'cost sins sing sink sine tans tank tang stan asin acos atan logs logo blog slog exps expo secs ' +
    'spin pins pie pig pic pin pip pid api epic tops sums prods ints into grads grade grid taus rhos'
  ).split(' ')
);

/** Functions without a command of their own. They turn upright when their bracket opens. */
const plain = new Set(NAMES.filter((n) => !n.tex && !words.has(n.name)).map((n) => n.name));

const functions = new Set(NAMES.filter((n) => n.tex && n.name !== 'sqrt').map((n) => n.name));
functions.add('lim');

export interface Vocabulary {
  /** Names defined on the board. They are never taken apart. */
  known?: ReadonlySet<string>;
  /** In a subscript only Greek letters and infinity are symbols: `v_max`, `x_in`. */
  label?: boolean;
}

/**
 * How to show a run of letters that is still growing. Null: as plain letters, which is also the
 * answer while it may still become a longer word (`epsi`, `inte`).
 */
export function read(run: string, { known, label }: Vocabulary = {}): Piece[] | null {
  if (known?.has(run) || plain.has(run)) return null;
  const word = words.get(run);
  if (label) return word && (word.greek || word.latex === '\\infty') ? [piece(run, word)] : null;
  if (word) return [piece(run, word)];
  if (run.length < 3 || ordinary.has(run) || begins(run, known)) return null;
  const nudge = run[0] === 'd' ? words.get(run.slice(1)) : undefined;
  if (nudge?.greek) return [{ text: 'd', latex: null, greek: true }, piece(run.slice(1), nudge)];
  return cut(run);
}

/**
 * The words that are only read once they are over. `before` is what they follow: some are signs
 * between two values, and `deg` belongs to a number.
 */
export function readLate(
  run: string,
  before: 'nothing' | 'value' | 'number',
  { known, label }: Vocabulary = {}
): Piece[] | null {
  const latex = late.get(run);
  if (!latex || known?.has(run)) return null;
  if (label && run !== 'inf') return null;
  if (run === 'deg' ? before !== 'number' : run !== 'inf' && before === 'nothing') return null;
  return [{ text: run, latex }];
}

/** A word that is a sign between two values, like `+` is. No thin space belongs around it. */
export const isSign = (run: string): boolean =>
  run === 'xx' || (late.has(run) && run !== 'inf' && run !== 'deg');

/** True for functions that are written out in upright letters: `rect`, `relu`. */
export const isPlainFunction = (run: string): boolean => plain.has(run);

/** The letters behind a command that shows a word: `\sin` → `sin`. Not for symbols like `\pi`. */
export function lettersOf(command: string): string | undefined {
  const name = command.slice(1);
  return functions.has(name) ? name : undefined;
}

/** Can stand on the left of a definition as it is: `\theta`, `d\theta`, but not `\sum`. */
export const isName = (pieces: readonly Piece[]): boolean => pieces.every((p) => p.greek === true);

/** A name as it would be typed, in LaTeX: `x_0`, `theta`, `dtheta`, `v_max`. */
export function nameLatex(name: string): string {
  const greek = (text: string): string | undefined => {
    const word = words.get(text);
    return word?.greek ? word.latex : undefined;
  };
  const part = (text: string): string => {
    const nudged = text[0] === 'd' ? greek(text.slice(1)) : undefined;
    return greek(text) ?? (nudged ? `d${nudged}` : text);
  };
  const [base, ...below] = name.split('_');
  return below.length > 0 ? `${part(base)}_{${below.map(part).join(',')}}` : part(base);
}

const piece = (text: string, word: Word): Piece =>
  word.greek ? { text, latex: word.latex, greek: true } : { text, latex: word.latex };

/** True when a longer word starts with these letters, so it is too early to tell. */
function begins(run: string, known?: ReadonlySet<string>): boolean {
  const longer = (word: string): boolean => word.length > run.length && word.startsWith(run);
  for (const word of words.keys()) if (longer(word)) return true;
  for (const word of plain) if (longer(word)) return true;
  if (known) for (const word of known) if (longer(word)) return true;
  return false;
}

const LONGEST = Math.max(...[...words.keys()].map((w) => w.length));

/**
 * Takes a run apart into words and single letters: `rcostheta`, `pirdr`, `xlnx`. Two loose
 * letters in a row mean that it is some other word (`since`, `pixel`), and then it stays whole.
 */
function cut(run: string): Piece[] | null {
  interface Way {
    cost: number;
    pieces: Piece[];
    /** What comes first: a loose letter, or a word with this bond. */
    first: Bond | 'loose' | 'nudge' | 'end';
  }
  /** The best way to read what starts at each place. */
  const best: (Way | null)[] = new Array<Way | null>(run.length + 1).fill(null);
  best[run.length] = { cost: 0, pieces: [], first: 'end' };

  for (let i = run.length - 1; i >= 0; i--) {
    const consider = (made: Piece, cost: number, first: Way['first']): void => {
      const rest = best[i + made.text.length];
      if (!rest) return;
      const total = cost + rest.cost;
      if (!best[i] || total < best[i]!.cost) {
        best[i] = { cost: total, pieces: [made, ...rest.pieces], first };
      }
    };
    for (let length = Math.min(LONGEST, run.length - i); length > 1; length--) {
      const text = run.slice(i, i + length);
      const word = words.get(text);
      if (!word || word.bond === 'alone' || (word.bond === 'head' && i > 0)) continue;
      // `sine`, `expo` are on their way to becoming other words, and `alphas` is a plural
      const next = best[i + length]?.first === 'loose' ? run[i + length] : '';
      if (next && (word.greek ? 's' : 'eious').includes(next)) continue;
      consider(piece(text, word), 1, word.bond);
    }
    // the nudge that ends an integrand: `2pirdr`
    if (run[i] === 'd' && i > 0 && i + 2 === run.length) {
      consider({ text: run.slice(i), latex: null }, 2, 'nudge');
    }
    if (best[i + 1]?.first !== 'loose') consider({ text: run[i], latex: null }, 4, 'loose');
  }
  const found = best[0];
  return found?.pieces.some((p) => p.latex !== null) ? found.pieces : null;
}
