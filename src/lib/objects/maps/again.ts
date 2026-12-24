import { flatName, type Node, type Statement } from '../../math/ast';
import { freeNames, substitute } from '../../math/cas';
import { nameLatex, parse, toLatex } from '../../math/parse';

/**
 * Doing the last thing once more, to its own result: after `h = 1 + 1/x` comes `h_2 = 1 + 1/h`.
 * What is written is an ordinary line, which can be changed like any other.
 */

export interface Again {
  /** The next line. */
  src: string;
  /** The last line with a name in front of it, when it had none that the next one could use. */
  named?: string;
  /** The last line has not been made in this way itself. */
  isFirst: boolean;
}

/** Letters for a result without a name, the most usual ones first. */
const LETTERS = [...'huvwpqrsabcfgklmnyz'];

/**
 * `src` is the last line, `on` the name of what it is made from, and `taken` are the names that
 * mean something already. Null when the line does not say how to get from the one to the other.
 */
export function again(src: string, on: string, taken: ReadonlySet<string>): Again | null {
  const words = new Set([...taken].filter((name) => /^[A-Za-z]{2,}$/.test(name)));
  const parsed = parse(src, { words });
  if (!parsed.ok || parsed.parts.length !== 1) return null;
  const [said] = parsed.parts;
  if (said.k === 'define' && said.params) return once(said, said.params, taken);
  if (said.k !== 'define' && said.k !== 'show') return null;
  if (said.body.k === 'run' || !freeNames(said.body).has(on)) return null;

  const name = said.k === 'define' ? said.name : (LETTERS.find((l) => !taken.has(l)) ?? null);
  if (name === null) return null;
  const next = after(name, new Set([...taken, name]));
  const body = substitute(said.body, on, nodeOf(name));
  const line = { src: `${nameLatex(next)}=${toLatex(body)}`, isFirst: numbered(name)[1] === 1 };
  return said.k === 'define' ? line : { ...line, named: `${nameLatex(name)}=${src}` };
}

/** `f_2(x) = f(f(x))` after `f(x) = …`, and then `f_3(x) = f(f_2(x))`. */
function once(
  { name, body }: Extract<Statement, { k: 'define' }>,
  params: readonly string[],
  taken: ReadonlySet<string>
): Again | null {
  if (params.length !== 1) return null;
  const [first] = numbered(name);
  // the second time it is still the first function that is done once more
  const isCopy = first !== name && body.k === 'call' && flatName(body.f) === first;
  const f = isCopy ? first : name;
  const next = after(f, new Set([...taken, name]));
  const [x, outer, inner] = [params[0], f, name].map(nameLatex);
  const call = (of: string, arg: string) => `${of}\\left(${arg}\\right)`;
  return { src: `${call(nameLatex(next), x)}=${call(outer, call(inner, x))}`, isFirst: !isCopy };
}

/** `h_2` → `h` and 2. A name without a number is the first one. */
function numbered(name: string): [base: string, n: number] {
  const [, base, n] = /^(.+)_(\d+)$/.exec(name) ?? [];
  return base ? [base, Number(n)] : [name, 1];
}

/** The next free name of the same kind: `h_2`, `h_3` … */
function after(name: string, taken: ReadonlySet<string>): string {
  const [base, n] = numbered(name);
  if (base.includes('_')) {
    // no number can be put below a label
    const letter = LETTERS.find((l) => !taken.has(l)) ?? 'h';
    return taken.has(letter) ? after(letter, taken) : letter;
  }
  let k = n + 1;
  while (taken.has(`${base}_${k}`)) k++;
  return `${base}_${k}`;
}

/** A name as something to put into a formula. */
function nodeOf(name: string): Node {
  const parsed = parse(nameLatex(name));
  const [said] = parsed.ok ? parsed.parts : [];
  return said?.k === 'show' ? said.body : { k: 'sym', name };
}
