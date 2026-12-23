export interface Numeral {
  v: number;
  /** The digits as typed, without the gaps between groups of three and without a loose dot. */
  raw: string;
  end: number;
}

/** What may stand between groups of three digits. In `[1 200]` a space separates two numbers. */
const GAPS = {
  latex: ['\\,', '\u2009', '\u202f', '\u00a0'],
  text: [' ', '\u2009', '\u202f', '\u00a0'],
  list: ['\u2009', '\u202f']
} as const;

const POWER_OF_TEN = /[eE][+\-\u2212]?\d+/y;

export const isDigit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';

/**
 * The number that starts at `i`.
 *
 * `2e-1` is a number when typed as text. In a formula `e` is Euler's number, and 2e - 1 looks just
 * the same, so there only `1e-3` and `2.5e-3` are read as powers of ten: nobody writes 1e or 2.5e.
 */
export function numeralAt(src: string, i: number, where: keyof typeof GAPS): Numeral | null {
  let end = i;
  while (isDigit(src[end])) end++;
  let raw = src.slice(i, end);
  if (raw.length <= 3 && raw !== '') {
    for (let next = groupAt(src, end, GAPS[where]); next; next = groupAt(src, end, GAPS[where])) {
      raw += src.slice(next - 3, next);
      end = next;
    }
  }
  if (src[end] === '.' && src[end + 1] !== '.') {
    let to = end + 1;
    while (isDigit(src[to])) to++;
    if (to > end + 1) raw += src.slice(end, to);
    if (raw !== '') end = to;
  }
  if (raw === '') return null;

  if (where !== 'latex' || raw === '1' || raw.includes('.')) {
    POWER_OF_TEN.lastIndex = end;
    const power = POWER_OF_TEN.exec(src)?.[0];
    if (power) {
      raw += power.replace('\u2212', '-');
      end += power.length;
    }
  }
  return { v: Number(raw), raw, end };
}

/** Where three more digits after a gap end, or 0. A fourth one makes it another number. */
function groupAt(src: string, i: number, gaps: readonly string[]): number {
  const gap = gaps.find((g) => src.startsWith(g, i));
  if (!gap) return 0;
  const from = i + gap.length;
  for (let k = from; k < from + 3; k++) if (!isDigit(src[k])) return 0;
  return isDigit(src[from + 3]) ? 0 : from + 3;
}
