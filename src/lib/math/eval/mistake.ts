import { Disturbed } from '../clock';
import { kindOf } from '../num/say';
import { MathError, type Value } from '../value';
import type { Entry, Locals, Proc } from './entry';
import { eachMember, PROBES } from './plot';
import type { Info, World } from './world';

/**
 * Drawings have no way to complain: where something cannot be worked out, they show nothing. This
 * is where the reason comes from when they stay empty altogether.
 */

/** What comes out for numbers, or what is wrong when nothing does wherever one tries. */
function tried(world: World, proc: Proc): { value?: Value; mistake?: string } {
  const inputs = [...Array.from({ length: proc.arity }, (_, k) => k), ...proc.needs.values()];
  let mistake: string | undefined;
  for (const { as } of eachMember(proc.axes, 3)) {
    for (const u of PROBES) {
      const frame: Locals = new Array(proc.size);
      inputs.forEach((slot, k) => (frame[slot] = u * (1 + 0.37 * k)));
      world.rested();
      try {
        return { value: as(() => proc.run(frame))() };
      } catch (e) {
        if (e instanceof Disturbed) throw e;
        if (!(e instanceof MathError)) return {};
        mistake ??= e.message;
      }
    }
  }
  return { mistake };
}

const procOf = ({ bound, role }: Entry): Proc | undefined =>
  bound && /^(function|value|show|relation)$/.test(role)
    ? (bound.slope ?? bound.graph?.proc ?? bound)
    : undefined;

/** What is wrong with something that can be worked out nowhere: `x + (1, 2)` for a number `x`. */
export function mistakeIn(world: World, entry: Entry): string | undefined {
  const proc = procOf(entry);
  return proc && tried(world, proc).mistake;
}

/**
 * Why there is nothing to see in a line, on a drawing whose axes have these names. Undefined when
 * there is something, or when the line says by itself what is missing.
 */
export function unseenOf(world: World, { line, entries }: Info, names: readonly string[]): string | undefined {
  const views = world.view(line.id, names);
  const isSpace = names.length === 3;
  if (isSpace && views.length && views.every(({ k }) => k === 'slopes')) {
    return 'Slopes are drawn on a plane, not in space.';
  }
  const [first] = views;
  if (first?.k === 'grid') {
    if (first.m.cols === 1) return `This has ${first.m.rows} entries, and there are only ${names.length} axes.`;
    return isSpace ? 'Only 3 by 3 matrices move space.' : 'Only 2 by 2 matrices move a plane.';
  }
  for (const entry of entries) {
    world.settle(entry);
    const proc = procOf(entry);
    if (entry.error || !proc || (entry.role !== 'function' && !proc.arity)) continue;
    const name = entry.name ?? 'This';
    const wanted = entry.params.length;
    if (wanted > names.length) return `${name} takes ${wanted} numbers, and there are only ${names.length} axes.`;
    const { value, mistake } = tried(world, proc);
    if (mistake) return mistake;
    if (!views.length && value !== undefined && typeof value !== 'number') {
      return `${name} gives ${kindOf(value)}, and that has no place here.`;
    }
  }
  return undefined;
}
