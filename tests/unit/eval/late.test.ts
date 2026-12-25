import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beat } from '../../../src/lib/math/clock';
import type { Machine, Reading } from '../../../src/lib/math/world-types';
import { PLANE, Sheet } from './sheet';

/** On this clock nothing takes any time but what is said to, however busy the computer is. */
let now = 0;
beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => void vi.restoreAllMocks());

/** Ten times what goes in, after so many milliseconds. */
const after = (ms: number): Machine => ({
  outputs: 1,
  run: (x) => {
    for (let k = 0; k < ms; k++) {
      now++;
      beat();
    }
    return 10 * x;
  }
});

/** What the lines below can use: `W` takes longer than there is time for, `H` longer than anybody would wait. */
function sheetWith(...lines: string[]): Sheet {
  const sheet = new Sheet();
  sheet.write('W(x)', { id: 'W', fn: after(100) });
  sheet.write('H(x)', { id: 'H', fn: after(5000) });
  lines.forEach((line, k) => sheet.write(line, { id: `line${k}` }));
  return sheet;
}
/** The same on a page that has to go on: no line may hold it up for long. */
function hurried(...lines: string[]): Sheet {
  const sheet = sheetWith(...lines);
  sheet.world.patience = 40;
  return sheet;
}
/** Until nothing is left to be worked out. Returns how many steps that took. */
function rest({ world }: Sheet): number {
  let steps = 0;
  for (; world.waiting; steps++) {
    if (steps > 1000) throw new Error('It never comes to an end.');
    world.goOn();
  }
  return steps;
}
const valueOf = ({ parts }: Reading): unknown => parts[0]?.value;

describe('a line that takes long', () => {
  it('does not hold up the others', () => {
    const sheet = hurried('a = 1', 'S = W(a)', 'b = a + 1');
    const [slow, quick] = ['line1', 'line2'].map((id) => sheet.read(id));
    expect(now).toBeLessThan(50);
    // only what it is about
    expect(slow).toMatchObject({ state: 'ok', late: true });
    expect(slow.parts).toEqual([{ kind: 'definition', name: 'S', axes: [] }]);
    expect(quick.late).toBeUndefined();
    expect(valueOf(quick)).toBe(2);
    expect(sheet.world.waiting).toBe(1);

    expect(rest(sheet)).toBe(1);
    const said = sheet.read('line1');
    expect(said.late).toBeUndefined();
    expect(valueOf(said)).toBe(10);
  });

  it('looks at the clock while it adds up, or multiplies large matrices', () => {
    vi.mocked(performance.now).mockImplementation(() => (now += 1));
    for (const slow of ['sum_(k=1)^400000 sin(a k)/k', 'prod_(k=1)^400000 (1 + a/k^2)', 'det(random(300, 300) a)']) {
      const sheet = hurried('a = 1', `S = ${slow}`);
      const start = now;
      expect(sheet.read('line1').late).toBe(true);
      expect(now - start).toBeLessThan(60);
      rest(sheet);
      expect(typeof valueOf(sheet.read('line1'))).toBe('number');
    }
  });

  it('is told about when it is there', () => {
    const sheet = hurried('a = 1', 'S = W(a)', 'T = S + a');
    const heard: string[] = [];
    sheet.world.subscribe((ids) => heard.push(...ids));
    const before = ['line1', 'line2'].map((id) => sheet.read(id));
    expect(before.map(({ late }) => late)).toEqual([true, true]);
    rest(sheet);
    expect(new Set(heard)).toEqual(new Set(['line1', 'line2']));
    const said = ['line1', 'line2'].map((id) => sheet.read(id));
    expect(said.every(({ rev }, i) => rev > before[i].rev)).toBe(true);
    expect(said.map(valueOf)).toEqual([10, 11]);
  });

  it('says what it said before, and so does everything built on it', () => {
    const sheet = hurried('a = 1', 'S = W(a)', 'T = S + a', 'c = 2 a');
    const ids = ['line1', 'line2', 'line3'];
    ids.forEach((id) => sheet.read(id));
    rest(sheet);
    ids.forEach((id) => sheet.read(id));

    sheet.world.quick = true;
    for (const a of [2, 3, 4]) {
      sheet.rewrite('line0', `a = ${a}`);
      const start = now;
      const readings = ids.map((id) => sheet.read(id));
      // it is known by now that there is no point in trying
      expect(now - start).toBe(0);
      expect(readings.map(({ late }) => late)).toEqual([true, true, undefined]);
      // never the old S and the new a
      expect(readings.map(valueOf)).toEqual([10, 11, 2 * a]);
      // that would hold up whoever is moving it
      expect(sheet.world.waiting).toBe(0);
    }
    sheet.world.quick = false;
    ids.forEach((id) => sheet.read(id));
    rest(sheet);
    const said = ids.map((id) => sheet.read(id));
    expect(said.map(({ late }) => late)).toEqual([undefined, undefined, undefined]);
    expect(said.map(valueOf)).toEqual([40, 44, 8]);
  });

  it('does not say what another line in its place has said', () => {
    const sheet = hurried('a = 1', 'S = W(a)');
    sheet.read('line1');
    rest(sheet);
    sheet.rewrite('line1', 'S = W(a) + 1');
    const said = sheet.read('line1');
    expect(said.late).toBe(true);
    expect(valueOf(said)).toBeUndefined();
  });

  it('is still the same line with another number in it', () => {
    const sheet = hurried('S = W(1) + 2');
    const { world } = sheet;
    const point = sheet.write('(W(1), 2)', PLANE);
    const read = () => (world.view(point), sheet.read('line0'));
    read();
    rest(sheet);
    const views = world.view(point);
    expect(views).toHaveLength(1);
    expect(valueOf(read())).toBe(12);
    world.quick = true;
    // through 0, and to more digits
    for (const c of ['+3', '-1', '-1.25']) {
      sheet.rewrite('line0', `S = W(1) ${c}`);
      sheet.rewrite(point, `(W(1), ${Number(c)})`);
      const start = now;
      expect(read()).toMatchObject({ late: true, parts: [{ value: 12 }] });
      expect(world.view(point)).toBe(views);
      expect(world.isOld(point)).toBe(true);
      expect(now - start).toBe(0);
    }
    world.quick = false;
    read();
    rest(sheet);
    expect(valueOf(read())).toBe(8.75);
    expect(world.isOld(point)).toBe(false);
  });

  it('knows its name and its numbers all the same', () => {
    const sheet = hurried('a = 1', 'S = W(a), c = 2');
    sheet.read('line1');
    rest(sheet);
    sheet.rewrite('line0', 'a = 3');
    expect(sheet.read('line1').parts).toMatchObject([{ name: 'S', value: 10 }, { name: 'c', value: 2 }]);
    sheet.rewrite('line1', 'R = W(a), c = 4');
    const { parts } = sheet.read('line1');
    expect(parts).toMatchObject([{ kind: 'definition', name: 'R' }, { kind: 'number', name: 'c', value: 4 }]);
    expect(parts[0].value).toBeUndefined();
    expect(parts[1].tune).toBeDefined();
  });

  it('is tried again now and then, because it may be quicker by now', () => {
    const sheet = hurried('a = 1', 'S = W(a)', 'T = {a < 2: S, a}');
    sheet.read('line1');
    rest(sheet);
    sheet.world.set({ ...sheet.world.lines.get('W')!.line, fn: after(1) });
    sheet.world.quick = true;
    sheet.rewrite('line0', 'a = 2');
    expect(sheet.read('line1').late).toBe(true);
    now += 1000;
    sheet.rewrite('line0', 'a = 3');
    expect(valueOf(sheet.read('line1'))).toBe(30);
    expect(sheet.read('line1').late).toBeUndefined();
  });

  it('is given up when nobody would wait for it, and sooner the next time', () => {
    const sheet = hurried('a = 1', 'S = H(a)', 'T = S + 1');
    const read = () => ['line1', 'line2'].map((id) => sheet.read(id));
    const says = [
      { state: 'error', problem: { message: 'This takes too long to work out.' } },
      { state: 'error', problem: { message: 'S does not work yet.' } }
    ];
    const times = [1, 2].map((a) => {
      sheet.rewrite('line0', `a = ${a}`);
      expect(read().map(({ late }) => late)).toEqual([true, true]);
      const start = now;
      rest(sheet);
      expect(read()).toMatchObject(says);
      return now - start;
    });
    expect(times[0]).toBeGreaterThan(3000);
    expect(times[1]).toBeLessThan(1500);

    // something else may be easier
    sheet.rewrite('line1', 'S = W(a)');
    read();
    rest(sheet);
    expect(read().map(valueOf)).toEqual([20, 21]);
  });

  it('has its mistakes all the same', () => {
    const sheet = hurried('a = 1', 'S = W(a)', 'x = S + (1, 2) (1, 2, 3)');
    sheet.read('line2');
    rest(sheet);
    const { state, problem } = sheet.read('line2');
    expect(state).toBe('error');
    expect(problem!.message).toMatch(/Vectors/);
  });

  it('means the same whenever that is found out', () => {
    // no time at all to begin with
    const sheet = sheetWith('a = 2', 'f(x) = a x + W(1)', 'f(3)');
    sheet.world.patience = 0;
    sheet.read('line2');
    rest(sheet);
    expect(valueOf(sheet.read('line2'))).toBe(16);
  });
});

describe('somebody who does something meanwhile', () => {
  it('does not have to wait, and the line begins again', () => {
    const sheet = hurried('a = 1', 'S = W(a)', 'T = W(a) + W(a + 1)');
    const { world } = sheet;
    const read = () => ['line1', 'line2'].map((id) => sheet.read(id));
    expect(read().map(({ late }) => late)).toEqual([true, true]);
    const told = vi.fn();
    world.subscribe(told);
    const start = now;
    expect(world.goOn(Infinity, () => now > start + 30)).toBe(false);
    expect(now - start).toBeLessThan(45);
    expect(told).not.toHaveBeenCalled();
    expect(read().map(({ late }) => late)).toEqual([true, true]);
    // the other one had to wait long enough
    expect(world.goOn()).toBe(true);
    expect(read().map(valueOf)).toEqual([undefined, 30]);
    rest(sheet);
    expect(read().map(valueOf)).toEqual([10, 30]);
  });

  it('has a chance to do so now and then where the browser does not tell', () => {
    const sheet = hurried('a = 1', 'S = W(a) + W(a + 1) + W(a + 2)');
    const { world } = sheet;
    sheet.read('line1');
    const tries = [100, 200, 400].map((ms) => {
      const start = now;
      return [world.goOn(ms), now - start <= ms + 1];
    });
    expect(tries).toEqual([[false, true], [false, true], [true, true]]);
    expect(valueOf(sheet.read('line1'))).toBe(60);
  });

  /** Lines whose meaning, value or exact form takes some looks at the clock. */
  const LINES = [
    'f(x) = x^3 - a x',
    "f'(2)",
    'int_0^2 f(x) dx',
    'sum_(k=1)^5 a/k',
    'lim_(h->0) sin(a h)/h',
    'A = [1, a; 3, 4]',
    'A^(-1)',
    'S = int_0^a t^2 dt',
    'S^2 + 1',
    'g(x) = int_0^x f(t) dt',
    'g(2)',
    'sqrt(12 a)',
    'x = 0 -> 3',
    'sum f(x) dx',
    'h(x) = f(x) + g(x)',
    "h'(1)",
    'solve(x^2 = a, x)',
    'W(a) + S'
  ];

  it('never leaves anything half done', async () => {
    // every look at the clock is a moment later
    vi.mocked(performance.now).mockImplementation(() => (now += 0.5));
    await fc.assert(
      fc.property(
        fc.shuffledSubarray(LINES, { minLength: 4 }),
        fc.array(fc.record({ looks: fc.nat(60), a: fc.option(fc.integer({ min: 1, max: 4 }), { freq: 4 }) }), {
          minLength: 6,
          maxLength: 30
        }),
        (lines, stops) => {
          const start = ['a = 2', ...lines];
          const [sheet, calm] = [hurried(...start), sheetWith(...start)];
          const ids = start.map((_, i) => `line${i}`);
          // nothing but what needs no look at the clock is there at once
          sheet.world.patience = 0;
          for (const { looks, a } of stops) {
            if (a) for (const s of [sheet, calm]) s.rewrite('line0', `a = ${a}`);
            ids.forEach((id) => sheet.read(id));
            let left = looks;
            sheet.world.goOn(Infinity, () => --left < 0);
          }
          sheet.world.patience = 40;
          for (let i = 0; i < 3; i++) {
            ids.forEach((id) => sheet.read(id));
            rest(sheet);
          }
          const said = (s: Sheet) => ids.map((id) => ({ ...s.read(id), rev: 0 }));
          expect(said(sheet)).toEqual(said(calm));
        }
      ),
      { numRuns: 60 }
    );
  });
});

describe('what is drawn', () => {
  it('stays as it is while something in it is late', () => {
    const sheet = hurried('a = 1', 'S = W(a)');
    const { world } = sheet;
    const id = sheet.write('y = S x', PLANE);
    expect(world.view(id)).toEqual([]);
    expect(world.isOld(id)).toBe(true);
    rest(sheet);
    const views = world.view(id);
    expect(world.isOld(id)).toBe(false);
    expect(views).toHaveLength(1);

    world.quick = true;
    sheet.rewrite('line0', 'a = 2');
    expect(world.view(id)).toBe(views);
    expect(world.isOld(id)).toBe(true);

    world.quick = false;
    world.view(id);
    rest(sheet);
    const [view] = world.view(id);
    if (view.k !== 'curve') throw new Error(view.k);
    expect(world.isOld(id)).toBe(false);
    expect(view.f(2)).toBe(40);
  });

  it('can be asked for by somebody who waits', () => {
    const sheet = hurried('a = 1', 'S = W(a)');
    const { world } = sheet;
    const id = sheet.write('y = S x', PLANE);
    sheet.read('line1');
    const heard: string[] = [];
    world.subscribe((ids) => heard.push(...ids));
    expect(world.patiently(() => world.view(id))).toHaveLength(1);
    expect(world.hasTime).toBe(false);
    rest(sheet);
    expect(valueOf(sheet.read('line1'))).toBe(10);
    expect(heard).toContain('line1');
  });
});

describe('a line as a function', () => {
  it('is not there as long as something in it is late', () => {
    const sheet = hurried('a = 1', 'S = W(a)', 'f(x) = S x');
    const { world } = sheet;
    expect(world.ask('line2', ['x'])).toBe('later');
    rest(sheet);
    const f = world.ask('line2', ['x']);
    expect(f).toBeInstanceOf(Function);
    expect((f as (x: number) => number)(3)).toBe(30);
    // what takes long itself is there at once, and whoever asks it has to look at the clock
    const g = world.ask('W', ['x']);
    expect(g).toBeInstanceOf(Function);
    expect(world.ask('line2', ['q'])).toBeNull();
  });
});

describe('in the end', () => {
  /** Lines of all kinds. Some take long, and most are built on others. */
  const LINES = [
    'S = W(a)',
    'R = W(b)/2',
    'T = S + a',
    'U = T R',
    'f(x) = S x + b',
    'f(2)',
    "f'(1)",
    'g(x) = f(x) + R',
    'g(1) = f(1) + R',
    'h(x) = W(x) + a',
    'int_0^1 h(t) dt',
    'S = T - a',
    'x = 0 -> 3',
    'f(x) dx',
    'sum f(x) dx',
    'int_0^1 f(t) dt',
    'v = (S, a)',
    'v * v',
    'S = 5 R',
    'H(1) + S'
  ];

  it('says the same as if there had been all the time', async () => {
    const step = fc.oneof(
      fc.record({ k: fc.constant('set' as const), name: fc.constantFrom('a', 'b'), to: fc.integer({ min: 1, max: 5 }) }),
      fc.record({ k: fc.constant('read' as const), i: fc.nat(20) }),
      fc.record({ k: fc.constant('quick' as const), is: fc.boolean() }),
      fc.record({ k: fc.constant('go' as const) }),
      fc.record({ k: fc.constant('wait' as const) })
    );
    await fc.assert(
      fc.property(
        fc.shuffledSubarray(LINES, { minLength: 3 }),
        fc.array(step, { maxLength: 14 }),
        (lines, steps) => {
          const start = ['a = 1', 'b = 2', ...lines];
          const [sheet, calm] = [hurried(...start), sheetWith(...start)];
          for (const step of steps) {
            if (step.k === 'set') {
              for (const s of [sheet, calm]) s.rewrite(step.name === 'a' ? 'line0' : 'line1', `${step.name} = ${step.to}`);
            } else if (step.k === 'read') sheet.read(`line${step.i % start.length}`);
            else if (step.k === 'quick') sheet.world.quick = step.is;
            else if (step.k === 'go') sheet.world.goOn();
            else now += 500;
          }
          sheet.world.quick = false;
          const ids = start.map((_, i) => `line${i}`);
          for (let i = 0; i < 3; i++) {
            ids.forEach((id) => sheet.read(id));
            rest(sheet);
          }
          const said = (s: Sheet) => ids.map((id) => ({ ...s.read(id), rev: 0 }));
          expect(said(sheet)).toEqual(said(calm));
        }
      ),
      { numRuns: 200 }
    );
  });
});
