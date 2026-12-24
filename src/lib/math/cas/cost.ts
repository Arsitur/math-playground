/** How much there is to read: about one for every sign on the paper. */

import { walk, type Node } from '../ast';
import { builtin, CONSTANTS } from '../names';

/** Something still to be worked out. Any actual answer is better, however long. */
const UNWORKED = 1000;

const isSum = (n: Node): boolean => (n.k === 'bin' && (n.op === '+' || n.op === '-')) || n.k === 'neg';

const GREEK = new Set(
  (
    'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau ' +
    'upsilon phi chi psi omega infinity'
  ).split(' ')
);
const isGreek = (name: string): boolean => GREEK.has(name.toLowerCase());

function nameCost(name: string): number {
  return name
    .split('_')
    .reduce((t, part) => t + (isGreek(part) ? 1 : isGreek(part.slice(1)) ? 2 : part.length), 0);
}

/** Nothing but numbers, pi and roots of them. */
function isFixed(n: Node): boolean {
  let fixed = true;
  walk(n, (k) => {
    if (k.k === 'call' && k.f.k === 'sym') {
      fixed &&= k.args.every(isFixed);
      return false;
    }
    if (k.k === 'sym' && !CONSTANTS.has(k.name)) fixed = false;
    return fixed;
  });
  return fixed;
}

/** sin^2 x is a familiar sight, sigmoid(x)^2 is not. */
const clumsy = (n: Node): number =>
  n.k === 'call' && n.f.k === 'sym' && n.f.name.length > 5 && !builtin(n.f.name)?.tex ? 3 : 0;

export function cost(n: Node): number {
  const inside = (k: Node): number => cost(k) + (isSum(k) ? 2 : 0);
  const all = (ks: readonly Node[]): number => ks.reduce((t, k) => t + cost(k) + 1, 0);
  switch (n.k) {
    case 'num':
      return (n.raw ?? String(n.v)).length;
    case 'sym':
      return nameCost(n.name);
    case 'str':
      return n.s.length;
    case 'index':
      return cost(n.of) + all(n.sub) - 1;
    case 'neg':
      return 1 + inside(n.a);
    case 'bin':
      switch (n.op) {
        case '+':
          return cost(n.a) + 1 + cost(n.b);
        case '-':
          return cost(n.a) + 1 + inside(n.b);
        case '/': {
          // something that cancels is worth a little more than the signs it saves
          const above = Number(isSum(n.a) && n.a.k !== 'neg');
          return cost(n.a) + above + (isFixed(n.b) ? 1 : 2.1 + Number(isSum(n.b))) + cost(n.b);
        }
        case '^': {
          const simple = n.a.k === 'num' || n.a.k === 'sym' || n.a.k === 'index' || n.a.k === 'call';
          const upstairs = n.b.k === 'num' ? 0 : 2;
          return cost(n.a) + (simple || n.a.k === 'bars' ? 0 : 2) + clumsy(n.a) + cost(n.b) + upstairs;
        }
        default:
          return inside(n.a) + (n.quiet ? 0 : 1) + inside(n.b);
      }
    case 'call': {
      if (n.f.k === 'sym' && (n.f.name === 'sqrt' || n.f.name === 'root')) return 1 + all(n.args) - 1;
      return cost(n.f) + all(n.args);
    }
    case 'prime':
      return cost(n.a) + n.n;
    case 'fact':
      return cost(n.a) + 1 + (isSum(n.a) || n.a.k === 'bin' ? 2 : 0);
    case 'bars':
      return cost(n.a) + 2;
    case 'vec':
    case 'list':
      return 1 + all(n.items);
    case 'mat':
      return 1 + n.rows.reduce((t, r) => t + all(r), 0);
    case 'dots':
      return 4 + cost(n.from) + cost(n.to) + (n.next ? cost(n.next) : 0);
    case 'run':
      return 1 + cost(n.from) + cost(n.to);
    case 'big': {
      // from 1 to 5 there is something to add up, from 1 to n there is not
      const open = n.from?.k === 'num' && n.to?.k === 'num' ? 12 : 0;
      const ends = (n.from ? cost(n.from) : 0) + (n.to ? cost(n.to) : 0) + all(n.over ?? []);
      return 4 + open + ends + cost(n.body);
    }
    case 'int':
      return UNWORKED + 3 + cost(n.body) + (n.from ? cost(n.from) : 0) + (n.to ? cost(n.to) : 0);
    case 'deriv':
    case 'lim':
      return UNWORKED + 4 + cost(n.body);
    case 'cases':
      return 2 + n.rows.reduce((t, r) => t + cost(r.value) + (r.when ? cost(r.when) + 1 : 1), 0);
    case 'when':
      return cost(n.body) + cost(n.cond) + 2;
    case 'cmp':
    case 'logic':
      return all(n.items);
    case 'fun':
      return 1 + n.params.length + cost(n.body);
    case 'hole':
      return 1;
  }
}
