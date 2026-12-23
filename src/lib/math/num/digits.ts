/** Numbers as short text, for labels on the board and for messages. */

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/**
 * A number the way one would write it next to a drawing: `3.142`, `1234.5`, `1.2×10⁻⁷`. Numbers
 * that are short already are kept in full, the others get four digits.
 */
export function shortNumber(x: number): string {
  if (x !== x) return 'undefined';
  if (!Number.isFinite(x)) return x < 0 ? '-∞' : '∞';
  if (x === 0) return '0';
  const size = Math.abs(x);
  if (Number.isInteger(x) && size < 1e9) return String(x);
  if (size >= 1e6 || size < 1e-4) {
    const [front, power] = x.toExponential(3).split('e');
    const digits = String(Number(front));
    const raised = [...power.replace('+', '')].map((c) => (c === '-' ? '⁻' : RAISED[Number(c)]));
    return `${digits}×10${raised.join('')}`;
  }
  const clean = String(Number(x.toPrecision(12)));
  return clean.length <= 6 ? clean : String(Number(x.toPrecision(4)));
}

export const shortPoint = (p: readonly number[]): string => `(${p.map(shortNumber).join(', ')})`;

export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;
