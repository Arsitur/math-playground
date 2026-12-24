import { patched, type Change } from './changes';
import type { Step } from './log';
import type { BoardObject } from './types';

/**
 * How boards and their logs are written down. Objects are immutable, so each is turned into text
 * once and that text is used every time the board is saved: after a stroke on a board with
 * thousands of others, only that stroke is new work.
 */
const written = new WeakMap<BoardObject, string>();

export function writeObject(object: BoardObject): string {
  let text = written.get(object);
  if (text === undefined) {
    text = JSON.stringify(object);
    written.set(object, text);
  }
  return text;
}

export function readObject(text: string): BoardObject {
  const object = JSON.parse(text) as BoardObject;
  written.set(object, text);
  return object;
}

/**
 * One change without what it was before, which is known when the log is read from the start:
 * `o` made, `x` deleted, `p` keys that changed, `u` keys that went, `i` places in the order.
 */
interface WrittenChange {
  id: string;
  o?: BoardObject;
  x?: 1;
  p?: Record<string, unknown>;
  u?: string[];
  i?: [number | null, number | null];
}
interface WrittenStep {
  t: number;
  l: string;
  c: WrittenChange[];
}

const steps = new WeakMap<Step, string>();

export function writeStep(step: Step): string {
  let text = steps.get(step);
  if (text === undefined) {
    const written: WrittenStep = { t: step.at, l: step.label, c: step.changes.map(writeChange) };
    text = JSON.stringify(written);
    steps.set(step, text);
  }
  return text;
}

function writeChange({ id, before, after, index }: Change): WrittenChange {
  const place = index ? { i: index } : {};
  if (!after) return { id, x: 1, ...place };
  if (!before) return { id, o: after, ...place };
  const a = before as unknown as Record<string, unknown>;
  const b = after as unknown as Record<string, unknown>;
  const p: Record<string, unknown> = {};
  for (const key of Object.keys(b)) if (!Object.is(a[key], b[key])) p[key] = b[key];
  const u = Object.keys(a).filter((key) => !(key in b));
  return { id, p, ...(u.length > 0 ? { u } : {}), ...place };
}

/**
 * Reads a log from its first step on, or from where the board had the objects of `start`. Throws
 * when it does not fit together; the board itself is saved separately, so a broken log costs the
 * history and nothing else.
 */
export function readSteps(
  texts: readonly string[],
  start: ReadonlyMap<string, BoardObject> = new Map()
): Step[] {
  const objects = new Map(start);
  return texts.map((text) => {
    const { t, l, c } = JSON.parse(text) as WrittenStep;
    const step: Step = {
      at: t,
      label: l,
      changes: c.map((change) => {
        const { id, o, x, p, u, i } = change;
        const before = objects.get(id) ?? null;
        let after: BoardObject | null = null;
        if (o) after = o;
        else if (!x) {
          if (!before) throw new Error(`The log changes ${id} before it was made.`);
          const gone = Object.fromEntries((u ?? []).map((key) => [key, undefined]));
          after = patched(before, { ...p, ...gone });
        }
        if (after) objects.set(id, after);
        else objects.delete(id);
        return i ? { id, before, after, index: i } : { id, before, after };
      })
    };
    steps.set(step, text);
    return step;
  });
}
