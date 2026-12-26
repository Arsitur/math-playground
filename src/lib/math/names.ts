/**
 * The built-in vocabulary. One table feeds the parser (which words are functions), the evaluator
 * (how to apply them), the implementation (`num/builtins.ts`, which must cover every row) and the
 * help inside the app.
 */

export type Group =
  | 'numbers'
  | 'waves'
  | 'families'
  | 'vectors'
  | 'shapes'
  | 'moves'
  | 'chance'
  | 'learning'
  | 'complex';

/**
 * How a function meets its arguments:
 * - `each`: a function of numbers. Acts entry by entry on vectors, matrices and lists.
 * - `whole`: takes its arguments as they are.
 * - `fold`: with one argument, collapses everything that runs in it (or a list, or a vector) into
 *   one value. With several arguments, takes them as the list.
 * - `scan`: turns a family (or a list) into another of the same length.
 * - `gather`: takes everything that runs in its first argument (or a list) as one list.
 */
export type How = 'each' | 'whole' | 'fold' | 'scan' | 'gather';

export interface Name {
  name: string;
  how: How;
  args: readonly [min: number, max: number];
  group: Group;
  /** As it would be typed. */
  sig: string;
  about: string;
  /** LaTeX command, for the ones that have their own: `\sin`. Others print as `\operatorname`. */
  tex?: string;
}

const N = Infinity;

const row = (
  group: Group,
  how: How,
  name: string,
  args: number | readonly [number, number],
  sig: string,
  about: string,
  tex?: string
): Name => ({ name, how, args: typeof args === 'number' ? [args, args] : args, group, sig, about, tex });

/** `dx`: a small change of `x`. */
export const isNudge = (name: string): boolean => name.length > 1 && name.startsWith('d');

export const NAMES: readonly Name[] = [
  row('numbers', 'each', 'sqrt', 1, 'sqrt(x)', 'square root', '\\sqrt'),
  row('numbers', 'each', 'cbrt', 1, 'cbrt(x)', 'cube root'),
  row('numbers', 'each', 'root', 2, 'root(x, n)', 'n-th root'),
  row('numbers', 'each', 'exp', 1, 'exp(x)', 'e to the x', '\\exp'),
  row('numbers', 'each', 'ln', 1, 'ln(x)', 'natural logarithm', '\\ln'),
  row('numbers', 'each', 'log', [1, 2], 'log(x), log_2(x)', 'logarithm, base 10 unless written', '\\log'),
  row('numbers', 'each', 'abs', 1, 'abs(x)', 'distance from zero'),
  row('numbers', 'each', 'sign', 1, 'sign(x)', '-1, 0 or 1'),
  row('numbers', 'each', 'floor', 1, 'floor(x)', 'whole number below'),
  row('numbers', 'each', 'ceil', 1, 'ceil(x)', 'whole number above'),
  row('numbers', 'each', 'round', [1, 2], 'round(x, digits)', 'nearest whole number, or to some digits'),
  row('numbers', 'each', 'gcd', 2, 'gcd(a, b)', 'greatest common divisor', '\\gcd'),
  row('numbers', 'each', 'lcm', 2, 'lcm(a, b)', 'least common multiple'),
  row('numbers', 'each', 'clamp', 3, 'clamp(x, a, b)', 'x kept between a and b'),
  row('numbers', 'each', 'isprime', 1, 'isprime(n)', '1 for primes, 0 otherwise'),
  row('numbers', 'each', 'gamma', 1, 'gamma(x)', 'factorial, continued: gamma(n + 1) = n!'),
  row('numbers', 'each', 'erf', 1, 'erf(x)', 'error function'),
  row('numbers', 'whole', 'zeta', 1, 'zeta(s)', 'Riemann zeta, also for complex s'),
  row('numbers', 'whole', 'iterate', 3, 'iterate(f, x, n)', 'f applied n times to x'),

  row('waves', 'each', 'sin', 1, 'sin(x)', 'sine, x in radians', '\\sin'),
  row('waves', 'each', 'cos', 1, 'cos(x)', 'cosine, x in radians', '\\cos'),
  row('waves', 'each', 'tan', 1, 'tan(x)', 'tangent', '\\tan'),
  row('waves', 'each', 'cot', 1, 'cot(x)', '1/tan', '\\cot'),
  row('waves', 'each', 'sec', 1, 'sec(x)', '1/cos', '\\sec'),
  row('waves', 'each', 'csc', 1, 'csc(x)', '1/sin', '\\csc'),
  row('waves', 'each', 'arcsin', 1, 'arcsin(x)', 'angle with that sine', '\\arcsin'),
  row('waves', 'each', 'arccos', 1, 'arccos(x)', 'angle with that cosine', '\\arccos'),
  row('waves', 'each', 'arctan', [1, 2], 'arctan(x), arctan(y, x)', 'angle with that tangent, or of a point', '\\arctan'),
  row('waves', 'each', 'sinh', 1, 'sinh(x)', 'hyperbolic sine', '\\sinh'),
  row('waves', 'each', 'cosh', 1, 'cosh(x)', 'hyperbolic cosine', '\\cosh'),
  row('waves', 'each', 'tanh', 1, 'tanh(x)', 'hyperbolic tangent', '\\tanh'),
  row('waves', 'each', 'coth', 1, 'coth(x)', '1/tanh', '\\coth'),
  row('waves', 'each', 'sech', 1, 'sech(x)', '1/cosh'),
  row('waves', 'each', 'csch', 1, 'csch(x)', '1/sinh'),
  row('waves', 'each', 'arcsinh', 1, 'arcsinh(x)', 'inverse of sinh'),
  row('waves', 'each', 'arccosh', 1, 'arccosh(x)', 'inverse of cosh'),
  row('waves', 'each', 'arctanh', 1, 'arctanh(x)', 'inverse of tanh'),

  row('families', 'fold', 'sum', [1, N], 'sum(x^2 dx)', 'add everything that runs'),
  row('families', 'fold', 'mean', [1, N], 'mean(sin x)', 'average'),
  row('families', 'fold', 'max', [1, N], 'max(f(x))', 'largest', '\\max'),
  row('families', 'fold', 'min', [1, N], 'min(f(x))', 'smallest', '\\min'),
  row('families', 'fold', 'count', [1, N], 'count(x)', 'how many'),
  row('families', 'fold', 'median', [1, N], 'median(x)', 'the one in the middle'),
  row('families', 'fold', 'std', [1, N], 'std(x)', 'standard deviation'),
  row('families', 'fold', 'var', [1, N], 'var(x)', 'variance'),
  row('families', 'scan', 'cumsum', 1, 'cumsum(v dt)', 'running total'),
  row('families', 'scan', 'diff', 1, 'diff(x^2)', 'change to the next one'),
  row('families', 'gather', 'sort', 1, 'sort(L)', 'a list from small to large'),
  row('families', 'gather', 'reverse', 1, 'reverse(L)', 'a list backwards'),
  row('families', 'gather', 'hist', 2, 'hist(L, n)', 'how many values fall in each of n bins'),

  row('vectors', 'whole', 'dot', 2, 'dot(v, w)', 'dot product'),
  row('vectors', 'whole', 'cross', 2, 'cross(v, w)', 'cross product'),
  row('vectors', 'whole', 'norm', 1, 'norm(v)', 'length of a vector'),
  row('vectors', 'whole', 'unit', 1, 'unit(v)', 'same direction, length 1'),
  row('vectors', 'whole', 'proj', 2, 'proj(v, w)', 'shadow of v on w'),
  row('vectors', 'whole', 'det', 1, 'det(A)', 'how much A stretches area or volume', '\\det'),
  row('vectors', 'whole', 'inv', 1, 'inv(A)', 'the matrix that undoes A'),
  row('vectors', 'whole', 'transpose', 1, 'transpose(A)', 'rows become columns'),
  row('vectors', 'whole', 'trace', 1, 'trace(A)', 'sum of the diagonal'),
  row('vectors', 'whole', 'rank', 1, 'rank(A)', 'dimensions left after A'),
  row('vectors', 'whole', 'rref', 1, 'rref(A)', 'reduced rows'),
  row('vectors', 'whole', 'kernel', 1, 'kernel(A)', 'list of directions A sends to zero'),
  row('vectors', 'whole', 'eigenvalues', 1, 'eigenvalues(A)', 'stretch factors of A'),
  row('vectors', 'whole', 'eigenvectors', 1, 'eigenvectors(A)', 'directions A only stretches'),
  row('vectors', 'whole', 'svd', 1, 'svd(A)', 'list [U, S, V] with A = U S V^T: turn, stretch, turn'),
  row('vectors', 'whole', 'identity', 1, 'identity(n), identity(A)', 'the matrix that does nothing, of that size'),
  row('vectors', 'whole', 'diag', [1, N], 'diag(a, b)', 'diagonal matrix'),
  row('vectors', 'whole', 'rotation', [1, 2], 'rotation(a), rotation(a, axis)', 'matrix that turns by a'),
  row('vectors', 'whole', 'row', 2, 'row(A, i)', 'one row as a vector'),
  row('vectors', 'whole', 'column', 2, 'column(A, i)', 'one column as a vector'),
  row('vectors', 'whole', 'solve', 2, 'solve(A, b)', 'the x with A x = b'),
  row('vectors', 'whole', 'zeros', [1, 2], 'zeros(n), zeros(n, m)', 'all zeros'),
  row('vectors', 'whole', 'ones', [1, 2], 'ones(n), ones(n, m)', 'all ones'),
  row('vectors', 'whole', 'outer', 2, 'outer(v, w)', 'matrix of all products'),
  row('vectors', 'whole', 'reshape', [2, 3], 'reshape(v, m), reshape(v, m, n)', 'the same numbers in m rows'),

  row('shapes', 'whole', 'point', [2, 3], 'point(x, y)', 'a point'),
  row('shapes', 'whole', 'segment', 2, 'segment(P, Q)', 'from P to Q'),
  row('shapes', 'whole', 'line', 2, 'line(P, Q)', 'through P and Q'),
  row('shapes', 'whole', 'ray', 2, 'ray(P, Q)', 'from P through Q'),
  row('shapes', 'whole', 'arrow', [1, 2], 'arrow(P, Q), arrow(v)', 'arrow from P to Q, or v from the origin'),
  row('shapes', 'whole', 'rect', 4, 'rect(x, y, w, h)', 'rectangle: corner, width, height'),
  row('shapes', 'whole', 'square', 2, 'square(P, s)', 'square with corner P and side s'),
  row('shapes', 'whole', 'polygon', [1, N], 'polygon(P, Q, R)', 'closed shape through points'),
  row('shapes', 'whole', 'path', [1, N], 'path(P, Q, R)', 'open line through points'),
  row('shapes', 'whole', 'circle', 2, 'circle(C, r)', 'outline of a circle'),
  row('shapes', 'whole', 'disk', 2, 'disk(C, r)', 'filled circle'),
  row('shapes', 'whole', 'ring', 3, 'ring(C, r, dr)', 'band from r to r + dr'),
  row('shapes', 'whole', 'arc', 4, 'arc(C, r, a, b)', 'part of a circle, angles in radians'),
  row('shapes', 'whole', 'sector', 4, 'sector(C, r, a, b)', 'slice of a disk'),
  row('shapes', 'whole', 'angle', 3, 'angle(P, O, Q)', 'the angle at O'),
  row('shapes', 'whole', 'label', 2, 'label("text", P)', 'words (or a value) at P'),
  row('shapes', 'whole', 'brace', [2, 3], 'brace(P, Q, "text")', 'curly brace along PQ'),
  row('shapes', 'whole', 'box', 4, 'box(P, w, h, d)', 'box in space'),
  row('shapes', 'whole', 'ball', 2, 'ball(C, r)', 'ball in space'),

  row('moves', 'whole', 'area', 1, 'area(S)', 'area (volume for boxes and balls)'),
  row('moves', 'whole', 'length', 1, 'length(S)', 'length or perimeter; how many in a list'),
  row('moves', 'whole', 'center', 1, 'center(S)', 'middle of a shape'),
  row('moves', 'whole', 'move', 2, 'move(S, v)', 'shifted by v'),
  row('moves', 'whole', 'rotate', [2, 3], 'rotate(S, a, C)', 'turned by a, around C or the origin'),
  row('moves', 'whole', 'scale', [2, 3], 'scale(S, k, C)', 'k times larger, from C or the origin'),
  row('moves', 'whole', 'mirror', 3, 'mirror(S, P, Q)', 'reflected in the line PQ'),
  row('moves', 'whole', 'apply', 2, 'apply(f, S)', 'every point of S sent through f'),
  row('moves', 'whole', 'morph', 3, 'morph(S, T, t)', 'S when t = 0, T when t = 1'),

  row('chance', 'whole', 'random', [0, 2], 'random(), random(n), random(m, n)', 'numbers between 0 and 1: one, a list, a matrix'),
  row('chance', 'whole', 'normal', [0, 2], 'normal(), normal(n), normal(m, n)', 'numbers from the bell curve: one, a list, a matrix'),
  row('chance', 'gather', 'shuffle', 1, 'shuffle(L)', 'a list in random order'),
  row('chance', 'each', 'choose', 2, 'choose(n, k)', 'ways to pick k out of n'),
  row('chance', 'each', 'gauss', [1, 3], 'gauss(x, m, s)', 'height of the bell curve'),
  row('chance', 'each', 'gausscdf', [1, 3], 'gausscdf(x, m, s)', 'chance of being below x'),
  row('chance', 'each', 'binom', 3, 'binom(k, n, p)', 'chance of k successes in n tries'),
  row('chance', 'each', 'poisson', 2, 'poisson(k, m)', 'chance of k events when m are expected'),

  row('learning', 'each', 'relu', 1, 'relu(x)', 'x when positive, otherwise 0'),
  row('learning', 'each', 'sigmoid', 1, 'sigmoid(x)', 'squashes to 0..1'),
  row('learning', 'each', 'softplus', 1, 'softplus(x)', 'smooth relu'),
  row('learning', 'each', 'gelu', 1, 'gelu(x)', 'the relu used in transformers'),
  row('learning', 'each', 'step', 1, 'step(x)', '0 below zero, 1 from zero on'),
  row('learning', 'whole', 'softmax', [1, 2], 'softmax(v, T)', 'scores to probabilities, at temperature T'),
  row('learning', 'whole', 'argmax', 1, 'argmax(v)', 'position of the largest entry'),
  row('learning', 'whole', 'argmin', 1, 'argmin(v)', 'position of the smallest entry'),
  row('learning', 'whole', 'onehot', 2, 'onehot(i, n)', '1 at place i, 0 elsewhere'),
  row('learning', 'whole', 'entropy', 1, 'entropy(p)', 'uncertainty of p, in bits'),
  row('learning', 'whole', 'crossentropy', 2, 'crossentropy(p, q)', 'surprise at p when expecting q, in bits'),
  row('learning', 'whole', 'similarity', 2, 'similarity(v, w)', 'cosine of the angle between v and w'),
  row('learning', 'whole', 'mse', 2, 'mse(p, y)', 'mean squared error'),

  row('complex', 'each', 're', 1, 're(z)', 'real part'),
  row('complex', 'each', 'im', 1, 'im(z)', 'imaginary part'),
  row('complex', 'each', 'conj', 1, 'conj(z)', 'mirror image in the real axis'),
  row('complex', 'each', 'arg', 1, 'arg(z)', 'angle', '\\arg')
];

const byName = new Map(NAMES.map((n) => [n.name, n]));
export const builtin = (name: string): Name | undefined => byName.get(name);

/** Built-in quantities. `e` and `i` give way to a definition on the board; `pi` does not. */
export const CONSTANTS: ReadonlySet<string> = new Set(['pi', 'e', 'i', 'tau', 'infinity']);

/**
 * In a matrix that goes from `a` to `i`, `e` is no more a constant than `d` and `f` are. There it
 * has a mark that nobody gets to see.
 */
const LETTER = '\u02d9';
export const asLetter = (name: string): string => (CONSTANTS.has(name) ? name + LETTER : name);
/** The name as it is written. */
export const spelled = (name: string): string => name.replace(LETTER, '');

/** Letters that have to be spelled out. */
export const GREEK: ReadonlySet<string> = new Set(
  (
    'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi ' +
    'omicron pi rho sigma tau upsilon phi varphi chi psi omega'
  ).split(' ')
);

/**
 * What a name nobody has defined is when brackets follow: `f(x)` and `loss(x)` are most likely
 * functions somebody will still write, `a(b + c)`, `x_1(b + c)` and `alpha(b + c)` are products.
 * So are `x(1, 3) + y(2, 4)` and `c_1(1, 3)`, which stretch arrows, but not `u(x, t)`.
 */
export function soundsLikeFunction(name: string, args: number): boolean {
  if (args < 1) return true;
  const [letter, label] = name.split('_');
  const isPair = args > 1;
  if (letter.length === 1) {
    if (/^[fghFGHN]$/.test(letter)) return true;
    return isPair && !/^\d/.test(label ?? '') && !/^[a-eklmnrstxyAM]$/.test(letter);
  }
  if (GREEK.has(letter.toLowerCase())) return isPair && /^(phi|varphi|chi|psi|sigma)$/i.test(letter);
  return isNudge(letter) && !isPair ? soundsLikeFunction(letter.slice(1), args) : true;
}
