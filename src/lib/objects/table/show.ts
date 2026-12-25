import { live } from '../../board/current.svelte';
import type { TableObject } from '../../board/types';
import { ticksFor } from '../../draw/ticks';
import { rangeFor } from '../../ui/math/numbers';
import { markup } from '../../ui/math/render';
import { byUse, inputsOf, isStep, mainPart, tried, type Input } from '../inputs';
import { showIn, written } from '../show';
import { SIZE, sizeOf, usual, withName } from './changes';
import { cutBy } from './scene.svelte';
import { smallSteps, usualValues } from './values';

/** Showing a line of math as a table: for what, and with which numbers. */

/** What a table of a line would be about, when that is clear and something comes out. */
export function inputFor(line: string): Input | null {
  const { kind } = mainPart(live.read(line)) ?? {};
  if (kind === 'number' || kind === 'running' || kind === 'drive') return null;
  const all = byUse(inputsOf(live, line));
  // with a small step in it, the question is what happens as that gets smaller
  const input = all.find(({ name }) => isStep(name, isDividedBy(line, name))) ?? all[0];
  return input && live.ask(line, [input.name]) ? input : null;
}

/**
 * What a table is about once somebody has written its first line: the name it has if that is used
 * there, and otherwise whatever is. Null when nothing has to change.
 */
export function nameFrom(table: TableObject, line: string): Partial<TableObject> | null {
  if (inputsOf(live, line).some(({ name }) => name === table.name)) return null;
  const input = inputFor(line);
  return input && withName(table, input.name, valuesFor(input, line));
}

/** Whether something is not defined at 0 and fine right next to it, like `((2+h)^2-4)/h`. */
function isDividedBy(line: string, name: string): boolean {
  if (name !== 'h') return false;
  const f = live.ask(line, [name]);
  if (typeof f !== 'function') return false;
  const isThere = (x: number): boolean => Number.isFinite(f(x));
  return tried(() => !isThere(0) && isThere(0.1) && isThere(-0.1), false);
}

/** Numbers to begin with. */
function valuesFor({ name, is, value, axis }: Input, line: string): Partial<TableObject> {
  if (isStep(name, isDividedBy(line, name))) return smallSteps(cutBy(line, name));
  if (axis) return { values: spread(axis.values) };
  const [from, to] = is === 'number' && value !== undefined ? rangeFor(value, name) : [0, 5];
  // the usual ones, unless what it is now is far away from them
  const isFar = value !== undefined && (value > 5 || value < 0);
  return { values: isFar ? [...ticksFor(from, to, (to - from) / 5).major] : usualValues(name) };
}

/** All of them when there are only a few, and otherwise some at equal distances. */
function spread(all: ArrayLike<number>): number[] {
  const n = all.length;
  if (n <= MOST) return [...Array.from(all)];
  // 0, 0.5, 1, … rather than what comes out when 300 of them are divided by ten
  const [from, to] = [all[0], all[n - 1]];
  const round = ticksFor(Math.min(from, to), Math.max(from, to), Math.abs(to - from) / 6).major;
  return from < to ? [...round] : [...round].reverse();
}
const MOST = 12;

/** Puts a line into a table next to where it is written. */
export function showLine(line: string): void {
  const input = inputFor(line);
  if (!input) return;
  showIn<TableObject>(line, {
    type: 'table',
    plain: true,
    joins: ({ name }) => name === input.name,
    make() {
      const table = usual({ name: input.name, ...valuesFor(input, line) });
      return { ...table, ...sizeOf(table, [widthOfFormula(written(line)?.line.src ?? '')]) };
    }
  });
}

/** How wide a formula stands at the top of a table (board units). */
function widthOfFormula(latex: string): number {
  const probe = document.createElement('span');
  probe.style.cssText = `position: absolute; visibility: hidden; font: ${SIZE}px var(--font-board)`;
  probe.innerHTML = markup(latex, true);
  document.body.append(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  return width;
}
