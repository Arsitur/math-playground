import { convertLatexToMarkup } from 'mathlive';
import type { Span } from '../../math/ast';
import { paint } from '../../math/parse';

/** Something to point out in a line: a name in its colour, a number that can be dragged. */
export interface Mark {
  /** Where it is in the LaTeX. */
  at: Span;
  /** Any CSS colour. */
  color?: string;
  /** Ends up as `data-mark` on the element that shows it, which then also deals with dragging. */
  id?: string;
}

// what almost every formula is set in; asked for only when it is drawn, the first one would wait
for (const font of ['1em KaTeX_Main', 'italic 1em KaTeX_Math', '1em KaTeX_Size1', '1em KaTeX_Size2']) {
  globalThis.document?.fonts.load(font).catch(() => {});
}
// and the raised digits of 10⁻⁷, which a canvas would otherwise draw with another font first
globalThis.document?.fonts.load('1em "CMU Serif"', '⁻⁷').catch(() => {});

const REMEMBER = 3000;
const cache = new Map<string, string>();

/**
 * A formula at rest, as HTML that needs `mathlive/static.css`. Drawn exactly like the field draws
 * it, to the pixel, so that one can take the place of the other.
 *
 * `display` gives big signs their bounds above and below and fractions their full size, as on a
 * line of their own; otherwise everything stays within the height of a line of text.
 */
export function markup(latex: string, display: boolean, marks: readonly Mark[] = []): string {
  const drawn = prepare(latex, marks).replaceAll('\\placeholder{}', '\\mathord{▢}');
  const source = display ? drawn : `\\textstyle ${drawn}`;
  let html = cache.get(source);
  if (html === undefined) {
    html = convertLatexToMarkup(source, { defaultMode: display ? 'math' : 'inline-math' });
    // the oldest go first
    if (cache.size >= REMEMBER) cache.delete(cache.keys().next().value!);
  } else cache.delete(source);
  cache.set(source, html);
  return html;
}

/** Marks the parts so that they can be found and coloured, and closes the gaps before brackets. */
export function prepare(latex: string, marks: readonly Mark[]): string {
  const painted = marks.length
    ? paint(latex, marks.map(({ id, ...mark }) => (id === undefined ? mark : { ...mark, id: `${id},grab=1` })))
    : latex;
  let out = '';
  let done = 0;
  for (const at of tightBrackets(painted)) {
    out += `${painted.slice(done, at)}m`;
    done = at;
  }
  return out + painted.slice(done);
}

const VALUES =
  /^(\p{L}|[\d.!'"]|\\(alpha|beta|gamma|delta|(var)?epsilon|zeta|eta|(var)?theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|(var)?phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|infty|partial|nabla|%))$/u;

/**
 * TeX leaves a small gap before `\left(`. After a sign that is right, in `f(x)` or `x(8 - x)` it
 * is not, and `\mleft(` has none. Gives the places where the `m` belongs. `Formula.tighten` does
 * the same in the field; the two have to agree, or formulas move when they are clicked.
 */
export function tightBrackets(latex: string): number[] {
  const places: number[] = [];
  if (!latex.includes('\\left')) return places;
  /** Whether what comes before is a value, which a bracket can lean on. */
  let value = false;
  let script = false;
  let delimiter = false;
  /** What `value` will be again when a brace is closed. */
  const braces: boolean[] = [];
  const brackets: boolean[] = [];
  for (const { 0: token, index } of latex.matchAll(/\\[a-zA-Z]+|\\.|\S/gu)) {
    if (delimiter) {
      delimiter = false;
      continue;
    }
    const inScript = script;
    script = token === '^' || token === '_';
    if (script) continue;
    if (token === '{') {
      braces.push(inScript ? value : true);
      value = false;
    } else if (token === '}') {
      value = braces.pop() ?? true;
    } else if (token === '\\left') {
      const tight = value && /^\s*[([|]/.test(latex.slice(index + 5));
      if (tight) places.push(index + 1);
      brackets.push(tight);
      delimiter = true;
      value = false;
    } else if (token === '\\right') {
      if (brackets.pop()) places.push(index + 1);
      delimiter = true;
      value = true;
    } else if (!inScript) {
      // the minus of -(x+1) belongs to what follows
      value = token === '+' || token === '-' ? !value : VALUES.test(token);
    }
  }
  return places;
}
