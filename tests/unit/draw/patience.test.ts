import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CALM, during, HURRIED, LATER, LOST, NEVER, Patience, Turn } from '../../../src/lib/draw/patience';
import { beat } from '../../../src/lib/math/clock';

/** The clock only moves while something is worked out. */
let now = 0;
/** When somebody does something, for a browser that can tell. */
let touched = Infinity;
beforeEach(() => {
  now = 0;
  touched = Infinity;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('navigator', { scheduling: { isInputPending: () => now >= touched } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A value that takes so many milliseconds. */
const after = (ms: number, value = 1) => () => {
  for (let k = 0; k < ms; k++) {
    now++;
    beat();
  }
  return value;
};
const calm = (ms = Infinity) => new Turn(ms, false, false);
const hurried = (ms = Infinity) => new Turn(ms, true, false);
const quick = (ms = Infinity) => new Turn(ms, true, true);

/** What it is worth, or what was thrown. */
function outcome<T>(run: () => T): unknown {
  try {
    return run();
  } catch (e) {
    return e;
  }
}

describe('waiting for a value', () => {
  it('goes on as long as there is time for new ones', () => {
    const patience = new Patience();
    const turn = calm(100);
    const wait = () => outcome(() => during(turn, () => patience.wait(after(60))));
    expect([wait(), wait(), wait()]).toEqual([1, 1, LATER]);
    expect(turn).toMatchObject({ count: 2, time: 120 });
    expect(patience.pace).toBe(60);
  });

  it('gives up after a while, sooner when somebody waits for the page', () => {
    const slow = after(1000);
    expect(during(calm(), () => new Patience().wait(slow))).toBe(LOST);
    expect(now).toBe(401);
    // a picture that is only for now goes on without, one that stays has to wait for a better time
    expect(during(quick(), () => new Patience().wait(slow))).toBe(HURRIED);
    expect(now).toBe(401 + 41);
    expect(outcome(() => during(hurried(), () => new Patience().wait(slow)))).toBe(CALM);
    // who only points at something gets an answer soon, or none
    expect(new Patience().wait(slow)).toBe(HURRIED);
    expect(now).toBe(401 + 41 + 41 + 101);
  });

  it('expects no more of a function that never comes to an end', () => {
    const patience = new Patience();
    const ask = () =>
      during(calm(), () => {
        const value = patience.wait(after(1000));
        if (value === LOST || value === HURRIED) patience.missed(value);
        return value;
      });
    const said = Array.from({ length: 12 }, () => outcome(ask));
    expect(said).toEqual([...Array.from({ length: 11 }, () => LOST), NEVER]);
    // three times as long as anybody waits, and then only a glance at each
    expect(now).toBe(3 * 401 + 9 * 21);
  });

  it('stops when somebody does something, and knows nothing about the value then', () => {
    const patience = new Patience();
    touched = 100;
    expect(outcome(() => during(calm(), () => patience.wait(after(200))))).toBe(CALM);
    expect(now).toBeLessThan(120);
    expect(patience.pace).toBe(0);
    touched = Infinity;
    expect(during(calm(), () => patience.wait(after(200)))).toBe(1);
  });

  it('does not stop for that when somebody waits for the value', () => {
    touched = 0;
    expect(during(new Turn(Infinity, false, false, true), () => new Patience().wait(after(200)))).toBe(1);
    // and in a hurry it is over soon anyway
    expect(during(hurried(), () => new Patience().wait(after(30)))).toBe(1);
  });
});
