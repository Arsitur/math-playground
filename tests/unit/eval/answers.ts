import { valueText } from '../../../src/lib/math/format';
import { Sheet } from './sheet';

/**
 * What the last of some lines says: the verdict on a claim, a value and its exact form, or the
 * formula when some names have no value. The lines are LaTeX, with an `@` between them.
 */
export function answerTo(lines: string): string {
  const sheet = new Sheet();
  let id = '';
  for (const line of lines.split('@')) id = sheet.tex(line);
  const { state, problem, parts } = sheet.read(id);
  const part = parts[parts.length - 1];
  if (part?.verdict) return part.verdict.say;
  if (state === 'error' || state === 'incomplete') return `${state}: ${problem!.message}`;
  const form = part.exact ?? part.formula;
  if (state === 'open') return form ?? `open: ${problem!.missing?.join(', ')}`;
  const value = part.value === undefined ? part.kind : valueText(part.value);
  return form === undefined ? value : `${value} = ${form}`;
}
