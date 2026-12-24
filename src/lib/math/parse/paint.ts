import type { Span } from '../ast';
import { traceLatex, type Trace } from './latex-lexer';
import { COMMANDS } from './signs';

/** Something to point out in a line. */
export interface Mark {
  at: Span;
  /** Any CSS color. */
  color?: string;
  /** Ends up as `data-mark` on the element that shows it. */
  id?: string;
}

interface Place {
  mark: Mark;
  start: number;
  end: number;
}

/**
 * Wraps parts of a line of LaTeX, so that MathLive draws them in color and they can be found on
 * the page. The line still means the same and looks the same, down to the pixel: the text that is
 * painted takes the place of the same text in an editor.
 *
 * That is why there are no braces around a mark except where TeX takes one thing, as in `x^2` and
 * `\frac12`: `{x}+1` loses the space around the `+`. It is why scripts stay with what they belong
 * to: after a wrapper of its own, the 2 of `x^2+1` would move away from the x. And it is why the
 * name of a function is still an operator afterwards, which has a place of its own in the line.
 */
export function paint(src: string, marks: readonly Mark[]): string {
  const wanted = marks.filter(({ color, id }) => color || id !== undefined);
  if (wanted.length === 0) return src;
  const trace = traceLatex(src);
  const places = wanted
    .map((mark) => placeOf(src, mark, trace))
    .filter((place) => place !== null)
    .sort((a, b) => a.start - b.start || b.end - a.end);

  /** The source from `from` to `to` with the marks that are completely inside of it. */
  const painted = (from: number, to: number, within: readonly Place[]): string => {
    let out = '';
    let done = from;
    within.forEach(({ mark, start, end }, i) => {
      if (start < done || end > to) return;
      const isBare = trace.bare.has(start);
      const tail = isBare ? end : tailOf(src, end, to, trace);
      const inner = within.slice(i + 1);
      const kind = isOperator(src.slice(start, end)) ? '\\mathop' : '\\mathord';
      const text = wrapped(painted(start, end, inner), painted(end, tail, inner), mark, kind);
      out += src.slice(done, start) + (isBare ? `{${text}}` : text);
      done = tail;
    });
    return out + src.slice(done, to);
  };
  return painted(0, src.length, places);
}

function wrapped(text: string, scripts: string, { color, id }: Mark, kind: string): string {
  const tint = (what: string): string => (color ? `\\textcolor{${color}}{${what}}` : what);
  if (id === undefined) return scripts ? `${kind}{${tint(text)}${scripts}}` : tint(text);
  const layer = `\\htmlData{mark=${id}}`;
  const out = scripts ? `${layer}{${tint(text)}${scripts}}` : tint(`${layer}{${text}}`);
  return kind === '\\mathop' ? `${kind}{${out}}` : out;
}

/** `\sin` and `\operatorname{rect}`. */
function isOperator(text: string): boolean {
  const [, name] = /^\\([a-zA-Z]+)(?=$|\{[^{}]*\}$)/.exec(text) ?? [];
  if (name === undefined) return false;
  const sign = COMMANDS.get(name);
  return name === 'operatorname' || (sign?.t === 'word' && sign.command === true);
}

/** Where the exponents, subscripts and primes end that start at `end`. */
function tailOf(src: string, end: number, to: number, { scripts }: Trace): number {
  let tail = end;
  for (;;) {
    let i = tail;
    while (/\s/.test(src[i] ?? '')) i++;
    const next = scripts.get(i);
    if (!next || next > to) return tail;
    tail = next;
  }
}

/** Null when the mark does not fit the line, because it was made for an earlier version of it. */
function placeOf(src: string, mark: Mark, { starts, ends, wraps }: Trace): Place | null {
  let [start, end] = mark.at;
  if (start >= end || !starts.has(start) || !ends.has(end)) return null;
  if (!isBalanced(src.slice(start, end))) return null;
  // all of \mathrm{loss}, not only the letters in it
  for (let wrap = wraps.get(start); wrap?.end === end; wrap = wraps.get(start)) {
    start = wrap.a;
    end = wrap.b;
  }
  return { mark, start, end };
}

const PAIRS: Readonly<Record<string, number>> = {
  '{': 1,
  '}': -1,
  '\\left': 1,
  '\\right': -1,
  '\\begin': 1,
  '\\end': -1
};

function isBalanced(text: string): boolean {
  let depth = 0;
  for (const [sign] of text.matchAll(/\\[a-zA-Z]+|\\.|[{}]/gs)) {
    depth += PAIRS[sign] ?? 0;
    if (depth < 0) return false;
  }
  return depth === 0;
}
