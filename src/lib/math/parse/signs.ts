import { NAMES } from '../names';
import type { Bracket, Sign } from './token';

/** The signs both lexers know: by character, and by LaTeX command. */

const op = (op: Extract<Sign, { t: 'op' }>['op']): Sign => ({ t: 'op', op });
const rel = (op: Extract<Sign, { t: 'rel' }>['op']): Sign => ({ t: 'rel', op });
const open = (kind: Bracket): Sign => ({ t: 'open', kind });
const close = (kind: Bracket): Sign => ({ t: 'close', kind });
const letter = (name: string): Sign => ({ t: 'letter', name });
const command = (name: string): Sign => ({ t: 'word', name, command: true });
const bad = (message: string): Sign => ({ t: 'bad', why: 'syntax', message });
const TO: Sign = { t: 'to' };
const DOTS: Sign = { t: 'dots' };
const BAR: Sign = { t: 'bar', double: false };
const BARS: Sign = { t: 'bar', double: true };
/** No letter joins this name: `d\infty` is not a nudge. */
const INFINITY: Sign = { t: 'word', name: 'infinity' };

const NEXT_LINE = 'Write the next step on its own line.';
const TWO_ANSWERS = bad('± is two answers at once. Write them as a list: [a + b, a - b].');
const RING: Sign = { t: 'ring' };
const DEGREE: Sign = { t: 'post', mark: 'deg' };

/** Greek letters: what they are called in the tree, and the command that draws them. */
export const GREEK: ReadonlyMap<string, string> = new Map(
  (
    'alpha beta gamma delta zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau ' +
    'upsilon chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'
  )
    .split(' ')
    .map((name): [string, string] => [name, `\\${name}`])
    .concat([
      ['epsilon', '\\varepsilon'],
      ['phi', '\\varphi']
    ])
);

/** Other letters that have a command, and spellings of Greek ones. */
const LETTERS: Readonly<Record<string, string>> = {
  varepsilon: 'epsilon',
  varphi: 'phi',
  vartheta: 'theta',
  varrho: 'rho',
  varsigma: 'sigma',
  varpi: 'pi',
  varkappa: 'kappa',
  varGamma: 'Gamma',
  varDelta: 'Delta',
  varTheta: 'Theta',
  varLambda: 'Lambda',
  varXi: 'Xi',
  varPi: 'Pi',
  varSigma: 'Sigma',
  varUpsilon: 'Upsilon',
  varPhi: 'Phi',
  varPsi: 'Psi',
  varOmega: 'Omega',
  Alpha: 'A',
  Beta: 'B',
  Epsilon: 'E',
  Zeta: 'Z',
  Eta: 'H',
  Iota: 'I',
  Kappa: 'K',
  Mu: 'M',
  Nu: 'N',
  Omicron: 'O',
  Rho: 'P',
  Tau: 'T',
  Chi: 'X',
  imath: 'i',
  jmath: 'j',
  ell: 'ell',
  hbar: 'hbar',
  hslash: 'hbar',
  exponentialE: 'e',
  imaginaryI: 'i',
  imaginaryJ: 'i',
  differentialD: 'd',
  capitalDifferentialD: 'D',
  // the letter of a transposed matrix
  top: 'T',
  intercal: 'T'
};

/** What functions are called in other books, on other keyboards and in other languages. */
export const ALIASES: ReadonlyMap<string, string> = new Map([
  ['tg', 'tan'],
  ['ctg', 'cot'],
  ['cotg', 'cot'],
  ['arctg', 'arctan'],
  ['sh', 'sinh'],
  ['ch', 'cosh'],
  ['th', 'tanh'],
  ['cth', 'coth'],
  ['cosec', 'csc'],
  ['ker', 'kernel'],
  ['tr', 'trace'],
  ['Tr', 'trace'],
  ['eig', 'eigenvalues'],
  ['eigvals', 'eigenvalues'],
  ['eigvecs', 'eigenvectors'],
  ['sgn', 'sign'],
  ['lg', 'log'],
  ['asin', 'arcsin'],
  ['acos', 'arccos'],
  ['atan', 'arctan'],
  ['asinh', 'arcsinh'],
  ['acosh', 'arccosh'],
  ['atanh', 'arctanh'],
  ['arsinh', 'arcsinh'],
  ['arcosh', 'arccosh'],
  ['artanh', 'arctanh'],
  ['ReLU', 'relu'],
  ['GELU', 'gelu'],
  ['MSE', 'mse'],
  ['Re', 're'],
  ['Im', 'im']
]);

/** `\sin`, `\max` and the other functions MathLive has a command for. */
const FUNCTIONS =
  'arctg arcctg ch cotg coth ctg cth cosec dim hom inf ker lg liminf limsup Pr sh sup tg th ' +
  'arcsec arccsc arsinh arcosh artanh argmax argmin Re Im';

/** Commands that stand for one sign. */
export const COMMANDS: ReadonlyMap<string, Sign> = new Map<string, Sign>([
  ...[...GREEK.keys()].map((name): [string, Sign] => [name, letter(name)]),
  ...Object.entries(LETTERS).map(([name, l]): [string, Sign] => [name, letter(l)]),
  ...FUNCTIONS.split(' ').map((name): [string, Sign] => [name, command(name)]),
  ...NAMES.filter(({ tex }) => tex && tex !== '\\sqrt').map(({ tex, name }): [string, Sign] => [
    tex!.slice(1),
    command(name)
  ]),
  ['infty', INFINITY],

  ['cdot', op('dot')],
  ['cdotp', op('dot')],
  ['centerdot', op('dot')],
  ['bullet', op('dot')],
  ['ast', op('*')],
  ['times', op('cross')],
  ['odot', op('odot')],
  ['div', op('/')],
  ['slash', op('/')],
  ['bmod', op('mod')],
  ['mod', op('mod')],
  ['lbrack', open('[')],
  ['rbrack', close('[')],
  ['lparen', open('(')],
  ['rparen', close('(')],
  ['lbrace', open('{')],
  ['rbrace', close('{')],
  ['{', open('{')],
  ['}', close('{')],
  ['lvert', open('|')],
  ['rvert', close('|')],
  ['lVert', open('||')],
  ['rVert', close('||')],
  ['lfloor', open('floor')],
  ['rfloor', close('floor')],
  ['lceil', open('ceil')],
  ['rceil', close('ceil')],
  ['vert', BAR],
  ['mid', BAR],
  ['|', BARS],
  ['Vert', BARS],
  ['parallel', BARS],

  ['ne', rel('!=')],
  ['neq', rel('!=')],
  ['lt', rel('<')],
  ['gt', rel('>')],
  ['le', rel('<=')],
  ['leq', rel('<=')],
  ['leqslant', rel('<=')],
  ['ge', rel('>=')],
  ['geq', rel('>=')],
  ['geqslant', rel('>=')],
  ['approx', rel('~')],
  ['approxeq', rel('~')],
  ['simeq', rel('~')],
  ['cong', rel('~')],
  ['sim', rel('~')],
  ['in', rel('in')],
  ['equiv', rel('=')],
  ['coloneq', rel('=')],
  ['coloneqq', rel('=')],
  ['colonequals', rel('=')],
  ['to', TO],
  ['rightarrow', TO],
  ['longrightarrow', TO],
  ['searrow', { t: 'to', side: 1 }],
  ['downarrow', { t: 'to', side: 1 }],
  ['nearrow', { t: 'to', side: -1 }],
  ['uparrow', { t: 'to', side: -1 }],
  ['mapsto', { t: 'maps' }],
  ['longmapsto', { t: 'maps' }],
  ['colon', { t: 'sep', mark: ':' }],

  ['ldots', DOTS],
  ['dots', DOTS],
  ['cdots', DOTS],
  ['dotsb', DOTS],
  ['dotsc', DOTS],
  ['dotsm', DOTS],
  ['dotsi', DOTS],
  ['dotso', DOTS],
  ['vdots', DOTS],
  ['ddots', DOTS],
  ['land', { t: 'logic', op: 'and' }],
  ['wedge', { t: 'logic', op: 'and' }],
  ['lor', { t: 'logic', op: 'or' }],
  ['vee', { t: 'logic', op: 'or' }],
  ['lnot', { t: 'logic', op: 'not' }],
  ['neg', { t: 'logic', op: 'not' }],

  ['sum', { t: 'big', op: 'sum' }],
  ['prod', { t: 'big', op: 'prod' }],
  ['lim', { t: 'big', op: 'lim' }],
  ['int', { t: 'int', times: 1 }],
  ['iint', { t: 'int', times: 2 }],
  ['iiint', { t: 'int', times: 3 }],
  ['nabla', { t: 'nabla' }],
  ['partial', { t: 'partial' }],
  ['degree', DEGREE],
  ['deg', DEGREE],
  ['%', { t: 'post', mark: '%' }],
  ['prime', { t: 'prime', n: 1 }],
  ['doubleprime', { t: 'prime', n: 2 }],

  ['circ', RING],
  ['pm', TWO_ANSWERS],
  ['mp', TWO_ANSWERS],
  ['implies', bad(NEXT_LINE)],
  ['iff', bad(NEXT_LINE)],
  ['Rightarrow', bad(NEXT_LINE)],
  ['Leftrightarrow', bad(NEXT_LINE)],
  ['Longrightarrow', bad(NEXT_LINE)],
  ['Longleftrightarrow', bad(NEXT_LINE)],
  ['hline', bad('I can only read tables without lines.')]
]);

/** Characters that stand for one sign, in LaTeX and in typed text. */
export const CHARS: ReadonlyMap<string, Sign> = new Map<string, Sign>([
  ['+', op('+')],
  ['-', op('-')],
  ['\u2212', op('-')],
  ['\u2013', op('-')],
  ['*', op('*')],
  ['\u2217', op('*')],
  ['/', op('/')],
  ['\u00f7', op('/')],
  ['\u2215', op('/')],
  ['\u00d7', op('cross')],
  ['\u00b7', op('dot')],
  ['\u22c5', op('dot')],
  ['\u2022', op('dot')],
  ['\u2299', op('odot')],
  ['=', rel('=')],
  ['<', rel('<')],
  ['>', rel('>')],
  ['\u2260', rel('!=')],
  ['\u2264', rel('<=')],
  ['\u2a7d', rel('<=')],
  ['\u2265', rel('>=')],
  ['\u2a7e', rel('>=')],
  ['\u2248', rel('~')],
  ['\u223c', rel('~')],
  ['\u2243', rel('~')],
  ['\u2245', rel('~')],
  ['\u2254', rel('=')],
  ['\u2261', rel('=')],
  ['\u2208', rel('in')],
  ['\u2192', TO],
  ['\u27f6', TO],
  ['\u21a6', { t: 'maps' }],
  ['(', open('(')],
  [')', close('(')],
  ['[', open('[')],
  [']', close('[')],
  ['\u230a', open('floor')],
  ['\u230b', close('floor')],
  ['\u2308', open('ceil')],
  ['\u2309', close('ceil')],
  ['|', BAR],
  ['\u2223', BAR],
  ['\u2016', BARS],
  ['\u2225', BARS],
  [',', { t: 'sep', mark: ',' }],
  [';', { t: 'sep', mark: ';' }],
  [':', { t: 'sep', mark: ':' }],
  ['\u2026', DOTS],
  ['\u22ef', DOTS],
  // what toText writes for a place that is still empty
  ['?', { t: 'hole' }],
  ['!', { t: 'post', mark: '!' }],
  ['%', { t: 'post', mark: '%' }],
  ['\u00b0', DEGREE],
  ['\u00ba', DEGREE],
  ['\u02da', DEGREE],
  ["'", { t: 'prime', n: 1 }],
  ['\u2018', { t: 'prime', n: 1 }],
  ['\u2019', { t: 'prime', n: 1 }],
  ['\u2032', { t: 'prime', n: 1 }],
  ['\u2033', { t: 'prime', n: 2 }],
  ['\u2034', { t: 'prime', n: 3 }],
  ['\u2227', { t: 'logic', op: 'and' }],
  ['\u2228', { t: 'logic', op: 'or' }],
  ['\u00ac', { t: 'logic', op: 'not' }],
  ['\u2211', { t: 'big', op: 'sum' }],
  ['\u220f', { t: 'big', op: 'prod' }],
  ['\u222b', { t: 'int', times: 1 }],
  ['\u222c', { t: 'int', times: 2 }],
  ['\u222d', { t: 'int', times: 3 }],
  ['\u2207', { t: 'nabla' }],
  ['\u2202', { t: 'partial' }],
  ['\u221e', INFINITY],
  ['\u22a4', letter('T')],
  ['\u00b1', TWO_ANSWERS],
  ['\u2213', TWO_ANSWERS],
  ['\u2218', RING],
  ['\u21d2', bad(NEXT_LINE)],
  ['\u21d4', bad(NEXT_LINE)]
]);

/** Signs of several characters, longest first. */
const PAIRS: readonly [string, Sign][] = [
  ['|->', { t: 'maps' }],
  [':=', rel('=')],
  ['==', rel('=')],
  ['<=', rel('<=')],
  ['>=', rel('>=')],
  ['!=', rel('!=')],
  ['->', TO],
  ['=>', bad(NEXT_LINE)]
];

/** The sign of several characters that starts here, with its length. */
export function pairAt(src: string, i: number): readonly [string, Sign] | undefined {
  return PAIRS.find(([text]) => src.startsWith(text, i));
}

/** What a word among the math says: `\text{if }x<0`, `\text{sau}`. */
export const WORDS: ReadonlyMap<string, Extract<Sign, { t: 'logic' }>['op']> = new Map([
  ['and', 'and'],
  ['si', 'and'],
  ['și', 'and'],
  ['or', 'or'],
  ['sau', 'or'],
  ['not', 'not'],
  ['if', 'if'],
  ['for', 'if'],
  ['when', 'if'],
  ['where', 'if'],
  ['daca', 'if'],
  ['dacă', 'if'],
  ['pentru', 'if'],
  ['cand', 'if'],
  ['când', 'if'],
  ['otherwise', 'else'],
  ['else', 'else'],
  ['altfel', 'else'],
  ['in rest', 'else'],
  ['în rest', 'else']
]);

const UP = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207a\u207b\u207f\u1d40';
const DOWN = '\u2080\u2081\u2082\u2083\u2084\u2085\u2086\u2087\u2088\u2089\u208a\u208b\u2099';
const PLAIN = '0123456789+-nT';

/** Small raised and lowered characters: `x²`, `a₁`. Which way, and what they are when not small. */
export function smallAt(char: string | undefined): { up: boolean; plain: string } | undefined {
  // the end of a line is in every text
  if (!char) return undefined;
  const high = UP.indexOf(char);
  if (high >= 0) return { up: true, plain: PLAIN[high] };
  const low = DOWN.indexOf(char);
  return low >= 0 ? { up: false, plain: PLAIN[low] } : undefined;
}

/** `½` as its two numbers. */
export function fractionOf(char: string): string[] | undefined {
  const parts = char.normalize('NFKC').split('\u2044');
  return parts.length === 2 && parts[0] !== '' && parts[1] !== '' ? parts : undefined;
}

const GREEK_CHARS: ReadonlyMap<string, string> = new Map([
  ...[...'\u03b1\u03b2\u03b3\u03b4\u03b5\u03b6\u03b7\u03b8\u03b9\u03ba\u03bb\u03bc'].map(
    (char, i): [string, string] => [
      char,
      'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu'.split(' ')[i]
    ]
  ),
  ...[...'\u03bd\u03be\u03bf\u03c0\u03c1\u03c3\u03c4\u03c5\u03c6\u03c7\u03c8\u03c9'].map(
    (char, i): [string, string] => [
      char,
      'nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ')[i]
    ]
  ),
  ...[...'\u0393\u0394\u0398\u039b\u039e\u03a0\u03a3\u03a5\u03a6\u03a8\u03a9'].map(
    (char, i): [string, string] => [
      char,
      'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'.split(' ')[i]
    ]
  ),
  ['\u03d1', 'theta'],
  ['\u03d5', 'phi'],
  ['\u03f5', 'epsilon'],
  ['\u03f1', 'rho'],
  ['\u03c2', 'sigma'],
  ['\u2206', 'Delta'],
  ['\u2113', 'ell'],
  ['\u210f', 'hbar'],
  ['\u0131', 'i']
]);

/** The name of the letter a character is, whatever font or alphabet it comes from. */
export function letterOf(char: string): string | undefined {
  if (/^[a-zA-Z]$/.test(char)) return char;
  const greek = GREEK_CHARS.get(char);
  if (greek) return greek;
  const plain = char.normalize('NFKC');
  return GREEK_CHARS.get(plain) ?? (/^\p{L}$/u.test(plain) ? plain : undefined);
}
