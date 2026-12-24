import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Wheel } from '../../../src/lib/objects/wheel';

const AT = { x: 3, y: 4 };
/** As much of a wheel event as is looked at. */
const turn = (deltaY: number, more: Partial<WheelEvent> = {}) =>
  ({ deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, ...more }) as WheelEvent;

describe('the wheel over something one is inside of', () => {
  let frame = 16;
  beforeEach(() => {
    vi.useFakeTimers();
    frame = 16;
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, frame));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const make = () => {
    const said: string[] = [];
    let sum = 0;
    const wheel = new Wheel({
      zoom: (by) => {
        sum += by;
        if (said.at(-1) !== 'zoom') said.push('zoom');
      },
      slide: (dx, dy) => said.push(`slide ${dx} ${dy}`),
      rest: () => said.push('rest')
    });
    return { wheel, said, sum: () => sum };
  };

  it('zooms smoothly by all that was asked for, and then comes to rest once', () => {
    const { wheel, said, sum } = make();
    wheel.turn(turn(100), AT);
    vi.advanceTimersByTime(2000);
    expect(sum()).toBeCloseTo(0.21, 2);
    expect(said).toEqual(['zoom', 'rest']);
  });

  it('only rests when nothing moves any more, also on a slow computer', () => {
    const { wheel, said } = make();
    frame = 120;
    wheel.turn(turn(-100), AT);
    vi.advanceTimersByTime(10_000);
    // nothing may come after it: what one does next would not be a step of its own
    expect(said).toEqual(['zoom', 'rest']);
  });

  it('is one step however often it is turned', () => {
    const { wheel, said } = make();
    for (let k = 0; k < 6; k++) {
      wheel.turn(turn(100), AT);
      vi.advanceTimersByTime(150);
    }
    vi.advanceTimersByTime(2000);
    expect(said.filter((what) => what === 'rest')).toHaveLength(1);
  });

  it('moves with two fingers on a trackpad, and pinches with ctrl', () => {
    const { wheel, said, sum } = make();
    wheel.turn(turn(4, { deltaX: 3 }), AT);
    expect(said).toEqual(['slide 3 4']);
    wheel.turn(turn(-10, { ctrlKey: true }), AT);
    expect(sum()).toBeCloseTo(-0.1);
    vi.advanceTimersByTime(1000);
    expect(said.at(-1)).toBe('rest');
  });

  it('forgets everything when it is stopped', () => {
    const { wheel, said } = make();
    wheel.turn(turn(100), AT);
    wheel.stop();
    vi.advanceTimersByTime(2000);
    expect(said).toEqual([]);
  });
});
