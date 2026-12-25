import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beat } from '../../../src/lib/math/clock';
import { Later, paceOf, type Ask, type Found } from '../../../src/lib/objects/later.svelte';

/** The clock only moves while something is worked out. It never goes back: the page has a memory. */
let now = 0;
let frames: (() => void)[] = [];
beforeEach(() => {
  now += 60_000;
  frames = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A function that takes so many milliseconds for every value, and how often it was asked. */
function squares(ms: number, times = 1) {
  const f = Object.assign(
    (x: number): number => {
      f.asked++;
      for (let k = 0; k < ms; k++) {
        now++;
        beat();
      }
      return times * x * x;
    },
    { asked: 0 }
  );
  return f;
}

/** The first five of them. */
const five =
  (f: (x: number) => number) =>
  (ask: Ask): number[] => {
    const known = ask(f);
    return [1, 2, 3, 4, 5].map((x) => known(x));
  };

/** The page goes on. */
const pause = () => new Promise((resolve) => setTimeout(resolve));

/** What one object shows, and the page around it. */
class Shown {
  readonly later: Later;
  moves = false;

  constructor(
    public all: (later: Later) => Found<unknown>,
    isPatient = false
  ) {
    this.later = new Later(isPatient);
  }

  look(): Found<unknown> {
    return this.later.open(this.moves, () => this.all(this.later));
  }

  /** So many frames. Returns how long the longest of them has taken. */
  async go(count = 1): Promise<number> {
    let longest = 0;
    for (; count > 0; count--) {
      await pause();
      now += 16;
      const start = now;
      for (const run of frames.splice(0)) run();
      longest = Math.max(longest, now - start);
      this.look();
    }
    return longest;
  }

  /** Until it is there, or nobody works at it any more. */
  async finish(): Promise<number> {
    let longest = 0;
    for (let k = 0; k < 2000 && frames.length; k++) longest = Math.max(longest, await this.go());
    return longest;
  }
}

describe('what one object shows', () => {
  it('is there at once when it is quick', () => {
    const f = squares(1);
    const shown = new Shown((later) => later.find('row', [f], five(f)));
    expect(shown.look()).toEqual({ is: 'there', value: [1, 4, 9, 16, 25] });
    expect(frames).toHaveLength(0);
    // and it is not worked out again
    shown.look();
    expect(f.asked).toBe(5);
  });

  it('comes bit by bit when it is not, and until then there is what was there before', async () => {
    const [before, after] = [squares(1), squares(20, 2)];
    let f = before;
    const shown = new Shown((later) => later.find('row', [f], five(f)));
    shown.look();
    await pause();
    f = after;
    expect(shown.look()).toEqual({ is: 'soon', value: [1, 4, 9, 16, 25] });
    // one value more than there is time for: nothing can be stopped in the middle
    expect(await shown.finish()).toBeLessThan(28 + 20);
    expect(shown.look()).toEqual({ is: 'there', value: [2, 8, 18, 32, 50] });
    // what was known was not asked for again
    expect(after.asked).toBe(5);
    expect(paceOf(after)).toBe(20);
  });

  it('is never there when nobody would wait for it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const f = squares(5000);
    const shown = new Shown((later) => later.find('row', [f], five(f)));
    expect(shown.look().is).toBe('soon');
    await shown.finish();
    expect(shown.look()).toEqual({ is: 'never', value: undefined });
    expect(error).not.toHaveBeenCalled();
  });

  it('can do without some of it', async () => {
    const quick = squares(1);
    const slow = squares(5000);
    const f = (x: number) => (x === 3 ? slow(x) : quick(x));
    const shown = new Shown((later) =>
      later.find('row', [f], (ask) => {
        const known = ask(f, null);
        return [1, 2, 3, 4].map((x) => known(x));
      })
    );
    shown.look();
    await shown.finish();
    expect(shown.look()).toEqual({ is: 'there', value: [1, 4, null, 16] });
  });

  it('says so when something is wrong with it, and leaves the others alone', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const f = squares(20);
    const shown = new Shown((later) => {
      const broken = later.find('broken', [], () => {
        throw new TypeError('no such thing');
      });
      expect(broken.is).toBe('never');
      return later.find('row', [f], five(f));
    });
    shown.look();
    await shown.finish();
    expect(shown.look().is).toBe('there');
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe('while something moves', () => {
  it('what is quick keeps up with it', () => {
    let f = squares(2);
    const shown = new Shown((later) => later.find('row', [f], five(f)));
    shown.moves = true;
    expect(shown.look().is).toBe('there');
    f = squares(2, 3);
    expect(shown.look()).toEqual({ is: 'there', value: [3, 12, 27, 48, 75] });
  });

  it('what holds up the page waits until it is calm', async () => {
    let f = squares(100);
    const shown = new Shown((later) => later.find('row', [f], five(f)));
    shown.moves = true;
    shown.look();
    await pause();
    // it was too slow once, so nobody tries it again with every step
    const times: number[] = [];
    for (let step = 1; step <= 10; step++) {
      f = squares(100, step);
      const start = now;
      expect(shown.look().is).toBe('soon');
      times.push(now - start);
      expect(await shown.go()).toBeLessThan(5);
    }
    expect(times.filter((ms) => ms > 45)).toEqual([]);
    expect(times.filter((ms) => ms > 5).length).toBeLessThan(3);
    shown.moves = false;
    await shown.finish();
    expect(shown.look()).toEqual({ is: 'there', value: [10, 40, 90, 160, 250] });
  });
});

describe('something that cannot even be asked now', () => {
  it('shows what was there before, and nobody works at it', async () => {
    const f = squares(1);
    let isLate = false;
    const shown = new Shown((later) =>
      isLate ? later.wait('row') : later.find('row', [f], five(f))
    );
    shown.look();
    isLate = true;
    expect(shown.look()).toEqual({ is: 'soon', value: [1, 4, 9, 16, 25] });
    expect(frames).toHaveLength(0);
    isLate = false;
    expect(shown.look()).toEqual({ is: 'there', value: [1, 4, 9, 16, 25] });
    expect(f.asked).toBe(5);
    // nothing was there before
    const other = new Shown((later) => later.wait('row'));
    expect(other.look()).toEqual({ is: 'soon', value: undefined });
  });
});

describe('somebody who has asked for it', () => {
  it('waits until it is there, but not for ever', () => {
    const f = squares(500);
    const patient = new Shown((later) => later.find('row', [f], five(f)), true);
    const start = now;
    expect(patient.look()).toEqual({ is: 'there', value: [1, 4, 9, 16, 25] });
    expect(now - start).toBe(2500);

    const all = Array.from({ length: 10 }, () => squares(400));
    const many = new Shown(
      (later) => all.map((g, k) => later.find(`${k}`, [g], five(g))).at(-1)!,
      true
    );
    const begin = now;
    expect(many.look().is).toBe('soon');
    expect(now - begin).toBeLessThan(6500);
    expect(frames).toHaveLength(0);
  });
});
