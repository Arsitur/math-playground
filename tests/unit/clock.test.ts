import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { afresh, beat, Disturbed, ifQuick, TooLong, undisturbed, within } from '../../src/lib/math/clock';
import { MathError } from '../../src/lib/math/value';

/** Work that says how long it may take. The clock only moves when a test says so. */

let now = 0;

beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Something that takes a while, and looks at the clock when it is done. */
function work(ms: number): string {
  now += ms;
  beat();
  return 'done';
}

describe('a deadline', () => {
  test('in time', () => {
    expect(within(100, () => work(90))).toBe('done');
    expect(within(100, () => work(50) + work(50))).toBe('donedone');
  });

  test('too late', () => {
    expect(() => within(100, () => work(101))).toThrow(TooLong);
    expect(() => within(100, () => work(50) + work(51))).toThrow('This takes too long to work out.');
  });

  test('nobody waits without one', () => {
    expect(work(1e9)).toBe('done');
    // and nothing is left over from one that is over
    expect(() => within(1, () => work(2))).toThrow(TooLong);
    expect(work(1e9)).toBe('done');
  });

  test('an answer that somebody made up on the way out is none', () => {
    const careless = () => {
      try {
        return work(200);
      } catch (e) {
        // the way undefined values are dealt with everywhere
        if (e instanceof MathError) return 'nothing here';
        throw e;
      }
    };
    expect(careless()).toBe('done');
    expect(() => within(100, careless)).toThrow(TooLong);
  });
});

describe('one inside another', () => {
  test('never has more time than what is left', () => {
    expect(() => within(100, () => within(1000, () => work(101)))).toThrow(TooLong);
  });

  test('is too late for all of them, whoever goes on without it', () => {
    expect(() =>
      within(100, () => {
        work(60);
        expect(() => within(1000, () => work(41))).toThrow(TooLong);
        return 'nobody has looked at the clock since';
      })
    ).toThrow(TooLong);
    expect(() => within(100, () => ifQuick(1000, () => work(101), () => 'plain'))).toThrow(TooLong);
    expect(within(100, () => ifQuick(10, () => work(20), () => 'plain'))).toBe('plain');
  });

  test('may have less, and the others go on', () => {
    expect(
      within(100, () => {
        expect(() => within(10, () => work(20))).toThrow(TooLong);
        return work(30);
      })
    ).toBe('done');
  });

  test('time of its own, for what others use as well', () => {
    expect(
      within(100, () => {
        const kept = afresh(1000, () => work(500));
        // nobody looked at the first clock since
        return kept;
      })
    ).toBe('done');
    expect(() => within(100, () => afresh(1000, () => work(500)) + work(0))).toThrow(TooLong);
    expect(() => afresh(100, () => work(101))).toThrow(TooLong);
  });
});

describe('something that would be nice to have', () => {
  test('or something else instead', () => {
    expect(ifQuick(100, () => work(50), () => 'plain')).toBe('done');
    expect(ifQuick(100, () => work(150), () => 'plain')).toBe('plain');
    expect(within(1000, () => ifQuick(100, () => work(150), () => 'plain') + work(100))).toBe('plaindone');
  });

  test('a mistake is still a mistake', () => {
    const wrong = () => {
      throw new MathError('These two cannot be added.');
    };
    expect(() => ifQuick(100, wrong, () => 'plain')).toThrow('These two cannot be added.');
  });
});

describe('something that can wait', () => {
  /** Somebody does something at that time. */
  const at = (time: number) => () => now >= time;
  /** Steps of a millisecond, each with a look at the clock. */
  const steps = (ms: number): string => {
    for (let k = 0; k < ms; k++) work(1);
    return 'done';
  };

  test('goes on as long as nobody wants anything', () => {
    expect(undisturbed(at(Infinity), () => steps(500))).toBe('done');
  });

  test('stops soon after somebody does', () => {
    expect(() => undisturbed(at(1200), () => steps(500))).toThrow(Disturbed);
    expect(now).toBeGreaterThanOrEqual(1200);
    expect(now).toBeLessThan(1220);
    // and is over with that
    expect(steps(500)).toBe('done');
  });

  test('is not asked all the time', () => {
    const isDisturbed = vi.fn(() => false);
    undisturbed(isDisturbed, () => steps(400));
    expect(isDisturbed.mock.calls.length).toBeLessThan(60);
    expect(isDisturbed.mock.calls.length).toBeGreaterThan(30);
  });

  test('has nothing else instead', () => {
    const careless = () => {
      try {
        return steps(300);
      } catch (e) {
        if (e instanceof MathError) return 'nothing here';
        throw e;
      }
    };
    expect(() => undisturbed(at(1100), () => ifQuick(200, careless, () => 'plain'))).toThrow(Disturbed);
    expect(() => undisturbed(at(1100), () => afresh(4000, careless))).toThrow(Disturbed);
  });

  test('may still take too long', () => {
    expect(() => undisturbed(at(Infinity), () => within(100, () => steps(200)))).toThrow(TooLong);
    expect(undisturbed(at(Infinity), () => ifQuick(100, () => steps(200), () => 'plain'))).toBe('plain');
  });
});
