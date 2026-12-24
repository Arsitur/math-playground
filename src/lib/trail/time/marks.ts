import type { Step } from '../../board/log';

/**
 * What stands along the strip of time. It runs by steps and not by the clock, so that a pause of
 * a week takes no more room than one of a second. Pure.
 */

export interface Day {
  /** The day starts after so many steps. */
  n: number;
  label: string;
}

export interface Marks {
  days: Day[];
  /** After which steps an idea or a note had been made. */
  ideas: number[];
  notes: number[];
}

const DAY = 24 * 3600_000;

const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

/** "Today", "Yesterday", "Tuesday", "12 May", "12 May 2025". */
export function dayName(at: number, now = Date.now()): string {
  // half a day more, because of the days when the clock is changed
  const days = Math.floor((startOfDay(now) - startOfDay(at) + DAY / 2) / DAY);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const day = new Date(at);
  if (days < 7) return day.toLocaleDateString('en-GB', { weekday: 'long' });
  const isThisYear = day.getFullYear() === new Date(now).getFullYear();
  return day.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(isThisYear ? {} : { year: 'numeric' })
  });
}

/** "Today, 14:32" */
export const moment = (at: number, now = Date.now()): string =>
  `${dayName(at, now)}, ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;

export function marksOf(steps: readonly Step[], now = Date.now()): Marks {
  const marks: Marks = { days: [], ideas: [], notes: [] };
  let last = NaN;
  steps.forEach(({ at, changes }, i) => {
    const day = startOfDay(at);
    if (day !== last) marks.days.push({ n: i, label: dayName(at, now) });
    last = day;
    let note = false;
    let idea = false;
    for (const { before, after } of changes) {
      if (before !== null || after === null) continue;
      idea ||= after.type === 'idea';
      note ||= after.type === 'note';
    }
    if (idea) marks.ideas.push(i + 1);
    else if (note) marks.notes.push(i + 1);
  });
  return marks;
}

/** The labels that fit next to each other. The first and the last day always have theirs. */
export function daysThatFit(
  days: readonly Day[],
  /** Where a step is on the strip, and how wide a label is, in pixels. */
  placeOf: (n: number) => number,
  widthOf: (label: string) => number,
  end: number,
  gap = 14
): (Day & { x: number })[] {
  const all = days.map((day) => ({ ...day, x: placeOf(day.n), w: widthOf(day.label) }));
  const last = all.at(-1);
  if (!last) return [];
  // the last one is moved in from the edge instead of being cut off
  last.x = Math.max(0, Math.min(last.x, end - last.w));
  const told = [last];
  let from = 0;
  const others: typeof all = [];
  for (const day of all.slice(0, -1)) {
    if (day.x < from || day.x + day.w + gap > last.x) continue;
    others.push(day);
    from = day.x + day.w + gap;
  }
  return [...others, ...told].map(({ n, label, x }) => ({ n, label, x }));
}
