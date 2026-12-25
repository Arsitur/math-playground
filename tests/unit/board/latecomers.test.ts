import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Latecomers } from '../../../src/lib/board/late';
import { beat } from '../../../src/lib/math/clock';
import { Sheet } from '../eval/sheet';

/** The clock only moves while something is worked out. */
let now = 0;
/** What somebody does while the page is busy, and when. */
let pending: 'move' | 'click' | null = null;
let touched = Infinity;
beforeEach(() => {
  now = 0;
  [pending, touched] = [null, Infinity];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const isInputPending = ({ includeContinuous }: { includeContinuous: boolean }) =>
    now >= touched && (pending === 'click' || (pending === 'move' && includeContinuous));
  vi.stubGlobal('navigator', { scheduling: { isInputPending } });
  vi.stubGlobal('requestAnimationFrame', () => 1);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A page with lines that take so many milliseconds each. */
function pageWith(...times: number[]) {
  const sheet = new Sheet();
  const { world } = sheet;
  world.patience = 80;
  const ids = times.map((ms, k) => {
    const run = (x: number) => {
      for (let i = 0; i < ms; i++) {
        now++;
        beat();
      }
      return x;
    };
    sheet.write('W(x)', { id: `W${k}`, owner: `${k}`, fn: { outputs: 1, run } });
    return sheet.write(`W(${k + 1})`, { owner: `${k}` });
  });
  const said = () => ids.map((id) => (sheet.read(id).late ? '…' : sheet.read(id).parts[0]?.value));
  said();
  const late = new Latecomers(world);
  late.begin();
  /** One frame of a page where nobody does anything. */
  const goOn = (): number => {
    const start = now;
    late.work();
    return now - start;
  };
  return { said, late, goOn, sheet };
}

describe('lines that are late', () => {
  it('come one after the other, the quick ones first', () => {
    const { said, late, goOn } = pageWith(900, 200, 10, 2000);
    expect(said()).toEqual(['…', '…', 3, '…']);
    expect(late.state).toBe('open');
    // nobody waits longer than that for the page
    const times = [goOn(), goOn(), goOn()];
    expect(Math.max(...times)).toBeLessThan(310);
    expect(said()).toEqual(['…', 2, 3, '…']);
    while (late.state === 'open' && now < 20_000) goOn();
    expect(said()).toEqual([1, 2, 3, 4]);
    expect(late.state).toBe('done');
  });

  it('leave room for whoever does something', () => {
    const { said, late, goOn } = pageWith(2000);
    [pending, touched] = ['click', now + 100];
    expect(goOn()).toBeLessThan(120);
    for (let k = 0; k < 10; k++) expect(goOn()).toBeLessThan(20);
    expect(said()).toEqual(['…']);
    expect(late.state).toBe('open');
    pending = null;
    while (late.state === 'open' && now < 20_000) goOn();
    expect(said()).toEqual([1]);
  });

  it('come even when the pointer never rests', () => {
    const { said, late, goOn } = pageWith(250);
    [pending, touched] = ['move', 0];
    const times = [goOn(), goOn(), goOn()];
    expect(Math.max(...times)).toBeLessThan(20);
    expect(said()).toEqual(['…']);
    goOn();
    expect(said()).toEqual([1]);
    expect(late.state).toBe('done');
  });

  it('are forgotten when they are gone', () => {
    const { late, goOn, sheet } = pageWith(500);
    sheet.world.clear();
    expect(goOn()).toBe(0);
    expect(late.state).toBe('done');
  });
});
