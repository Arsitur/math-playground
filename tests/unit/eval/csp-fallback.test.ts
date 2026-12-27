import { afterEach, describe, expect, test } from 'vitest';
import { probeEvalAllowed, speed, Writer } from '../../../src/lib/math/eval/code';
import { Sheet } from './sheet';

const OriginalFunction = globalThis.Function;

afterEach(() => {
  globalThis.Function = OriginalFunction;
  speed.on = true;
});

function blockEval(): void {
  globalThis.Function = new Proxy(OriginalFunction, {
    construct() {
      throw new EvalError("Refused to evaluate a string as JavaScript because 'unsafe-eval' is not allowed.");
    },
    apply() {
      throw new EvalError("Refused to evaluate a string as JavaScript because 'unsafe-eval' is not allowed.");
    }
  });
}

describe('CSP eval fallback', () => {
  test('probeEvalAllowed reflects whether dynamic Function is permitted', () => {
    expect(probeEvalAllowed()).toBe(true);
    blockEval();
    expect(probeEvalAllowed()).toBe(false);
  });

  test('Writer.build and Writer.filler return undefined and disable speed on EvalError', () => {
    blockEval();
    const w = new Writer();
    w.numeric.ok = true;
    expect(w.build([0], [], { pre: '', out: 'v0 + 1' })).toBeUndefined();
    expect(speed.on).toBe(false);
    expect(w.numeric.ok).toBe(false);

    speed.on = true;
    const w2 = new Writer();
    w2.numeric.ok = true;
    expect(w2.filler([], { pre: '', out: '42' })).toBeUndefined();
    expect(speed.on).toBe(false);
    expect(w2.numeric.ok).toBe(false);
  });

  test('evaluates scalars, functions, sums, and families cleanly with speed.on = false', () => {
    speed.on = false;
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.5', 'f(t) = t^2 + 1');

    const scalar = sheet.ask('f(3)');
    expect(scalar.state).toBe('ok');
    expect(scalar.parts.at(-1)?.value).toBe(10);

    const total = sheet.ask('sum x^2 dx');
    expect(total.state).toBe('ok');
    expect(total.parts.at(-1)?.value).toBeCloseTo(6.875, 12);

    const family = sheet.ask('f(x)');
    expect(family.state).toBe('ok');
    expect(Array.from(family.parts.at(-1)?.family?.data as ArrayLike<number>)).toEqual([
      1, 1.25, 2, 3.25, 5, 7.25
    ]);
  });

  test('falls back to interpreter without crashing when Function throws EvalError', () => {
    blockEval();
    speed.on = true;

    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.5', 'g(t) = 2 t + 1');
    const fnCall = sheet.ask('g(4)');
    expect(fnCall.state).toBe('ok');
    expect(fnCall.parts.at(-1)?.value).toBe(9);

    const total = sheet.ask('sum x^2 dx');
    expect(total.state).toBe('ok');
    expect(total.parts.at(-1)?.value).toBeCloseTo(6.875, 12);

    const running = sheet.ask('cumsum(x dx)');
    expect(running.state).toBe('ok');
    expect(Array.from(running.parts.at(-1)?.family?.data as ArrayLike<number>)).toHaveLength(6);

    // Confirm a compile attempt caught EvalError and flipped speed.on off cleanly.
    expect(speed.on).toBe(false);
  });
});
