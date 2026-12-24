import { describe, expect, test, vi } from 'vitest';
import type { ViewOf } from '../../../src/lib/math/world-types';
import { Sheet } from './sheet';

/** What happens when things change. */

const pieces = () => new Sheet('x = 0 -> 3', 'dx = 0.5', 'f(x) = x^2', 'S = sum f(x) dx');

describe('following changes', () => {
  test('a smaller dx reaches the sum', () => {
    const sheet = pieces();
    expect(sheet.read('line3').parts[0].value).toBeCloseTo(6.875, 12);
    sheet.rewrite('line1', 'dx = 0.001');
    expect(sheet.read('line3').parts[0].value).toBeCloseTo(8.9955005, 9);
    expect(sheet.read('line0').parts[0].axes[0].values).toHaveLength(3000);
  });

  test('dragging a number does not work out what anything means again', () => {
    const sheet = pieces();
    sheet.read('line3');
    const { bound } = sheet.world.lines.get('line3')!.entries[0];
    for (const dx of [0.4, 0.3, 0.2, 0.1]) {
      sheet.rewrite('line1', `dx = ${dx}`);
      sheet.read('line3');
    }
    expect(sheet.world.lines.get('line3')!.entries[0].bound).toBe(bound);
  });

  test('only lines that could be different are announced', () => {
    const sheet = pieces();
    sheet.write('b = 1');
    sheet.write('b + 1');
    for (const id of sheet.world.lines.keys()) sheet.read(id);
    const heard = vi.fn();
    sheet.world.subscribe((ids) => heard([...ids].sort()));
    sheet.rewrite('line1', 'dx = 0.1');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith(['line0', 'line1', 'line3']);
    sheet.rewrite('line4', 'b = 2');
    expect(heard).toHaveBeenLastCalledWith(['line4', 'line5']);
  });

  test('the same source again changes nothing', () => {
    const sheet = pieces();
    const before = sheet.read('line3');
    sheet.rewrite('line1', 'dx = 0.5');
    expect(sheet.read('line3').parts[0].value).toBe(before.parts[0].value);
  });

  test('a new definition nearby takes over, and gives back when it goes', () => {
    const sheet = new Sheet();
    sheet.write('a = 1', { owner: 'far', at: { x: 900, y: 0 } });
    const user = sheet.write('a + 1');
    expect(sheet.read(user).parts[0].value).toBe(2);
    const near = sheet.write('a = 10', { owner: 'near', at: { x: 5, y: 0 } });
    expect(sheet.read(user).parts[0].value).toBe(11);
    sheet.world.delete(near);
    expect(sheet.read(user).parts[0].value).toBe(2);
  });

  test('moving a note can change which definition is closer', () => {
    const sheet = new Sheet();
    sheet.write('a = 1', { owner: 'left', at: { x: -10, y: 0 } });
    sheet.write('a = 2', { owner: 'right', at: { x: 20, y: 0 } });
    const user = sheet.write('a');
    expect(sheet.read(user).parts[0].value).toBe(1);
    const { line } = sheet.world.lines.get(user)!;
    sheet.world.set({ ...line, at: { x: 15, y: 0 } });
    expect(sheet.read(user).parts[0].value).toBe(2);
  });

  test('a word becomes one name once somebody defines it', () => {
    const sheet = new Sheet();
    const user = sheet.tex('cost+1');
    expect(sheet.read(user).problem!.missing!.length).toBeGreaterThan(1);
    sheet.write('cost = 4');
    expect(sheet.read(user).parts[0].value).toBe(5);
  });

  test('a definition can turn into something else', () => {
    const sheet = new Sheet('x = 3', 'x^2');
    expect(sheet.read('line1').parts[0].value).toBe(9);
    sheet.rewrite('line0', 'x = 0 -> 2');
    sheet.write('dx = 1');
    expect(Array.from(sheet.read('line1').parts[0].family!.data as Float64Array)).toEqual([0, 1]);
    sheet.rewrite('line0', 'x = 4');
    expect(sheet.read('line1').parts[0].value).toBe(16);
  });

  test('deleting what a line needs leaves it open', () => {
    const sheet = new Sheet('a = 2', 'a + 1');
    sheet.read('line1');
    sheet.world.delete('line0');
    expect(sheet.read('line1')).toMatchObject({ state: 'open', problem: { missing: ['a'] } });
  });

  test('the first definition of a note wins wherever the lines move', () => {
    const sheet = new Sheet('a = 2', 'a = 3', 'a + 1');
    expect(sheet.read('line2').parts[0].value).toBe(3);
    sheet.world.set({ ...sheet.world.lines.get('line1')!.line, order: -1 });
    expect(sheet.read('line2').parts[0].value).toBe(4);
    expect(sheet.read('line0').parts[0].verdict).toMatchObject({ is: 'false' });
  });
});

describe('mistakes', () => {
  test('two names that need each other', () => {
    const sheet = new Sheet('a = b + 1', 'b = a + 1');
    expect(sheet.read('line0').problem!.message).toMatch(/a and b go round in circles/);
    expect(sheet.read('line1').problem!.message).toMatch(/go round in circles/);
    sheet.rewrite('line1', 'b = 1');
    expect(sheet.read('line0').parts[0].value).toBe(2);
  });

  test('a name that is defined by itself', () => {
    expect(new Sheet().problem('a = a + 1')).toMatch(/defined by itself/);
  });

  test('a function that never stops calling itself', () => {
    const sheet = new Sheet('f(n) = f(n + 1)');
    expect(sheet.problem('f(1)')).toMatch(/never gets to an end|too much to work out/);
  });

  test('recursion that ends', () => {
    const sheet = new Sheet('f(n) = {n < 2: 1, n f(n - 1)}');
    expect(sheet.number('f(5)')).toBe(120);
  });

  test('a mistake elsewhere is named, and pointed at', () => {
    const sheet = new Sheet('a = [1, 2] + [1, 2, 3]', 'b = a + 1', 'b + 1');
    expect(sheet.read('line0').problem!.message).toMatch(/2 and 3|lengths/);
    expect(sheet.read('line1').problem!.message).toBe('a does not work yet.');
    expect(sheet.read('line2').problem!.message).toBe('b does not work yet.');
  });

  test('too many pieces', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.0000000001');
    expect(sheet.read('line0').problem!.message).toMatch(/too many/);
    expect(sheet.problem('sum x^2 dx')).toMatch(/x does not work yet|too many/);
  });

  test('dx = 0 is explained', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0');
    expect(sheet.read('line0').problem!.message).toMatch(/dx is 0/);
  });

  test('a second interval for the same name in one note', () => {
    const sheet = new Sheet('x = 0 -> 3');
    expect(sheet.problem('x = 0 -> 5')).toMatch(/already has a value/);
  });
});

describe('what if', () => {
  test('probe puts other values in place of the ones on the board', () => {
    const sheet = pieces();
    expect(sheet.world.probe('line3', { dx: 0.001 })).toBeCloseTo(8.9955005, 9);
    expect(sheet.world.probe('line2', { x: 5 })).toBe(25);
    expect(sheet.read('line3').parts[0].value).toBeCloseTo(6.875, 12);
    const open = sheet.write('a^2 + 1');
    expect(sheet.world.probe(open, { a: 3 })).toBe(10);
    expect(sheet.world.probe(open, { q: 3 })).toBeNull();
  });

  test('the same question many times over', () => {
    const sheet = pieces();
    const area = sheet.world.ask('line3', ['dx'])!;
    expect([0.5, 0.001].map((dx) => area(dx))).toEqual([6.875, expect.closeTo(8.9955005, 9)]);
    // through a name that has a value, and through one that runs
    const h = sheet.write('h = x^2');
    const g = sheet.write('g = sin(h)');
    expect(sheet.world.ask(g, ['x'])!(2)).toBeCloseTo(Math.sin(4), 12);
    expect(sheet.world.ask(h, ['h'])!(7)).toBe(7);
    // a function of two numbers with one of them asked for, the other from the board
    sheet.write('w = 3');
    const area2 = sheet.write('A(w, k) = w k');
    expect(sheet.world.ask(area2, ['k'])!(5)).toBe(15);
    expect(sheet.world.ask(area2, ['w'])).toBeNull();
  });

  test('an equation says whether it holds', () => {
    const sheet = new Sheet('f(x) = x^2');
    const over = (src: string, name: string, ...at: number[]) => {
      const f = sheet.world.ask(sheet.write(src), [name])!;
      return at.map((x) => f(x));
    };
    expect(over('x > 2', 'x', 1, 2, 3)).toEqual([false, false, true]);
    expect(over('x^2 = 4', 'x', -2, 0, 2)).toEqual([true, false, true]);
    expect(over('1 < x < 3', 'x', 0, 2, 3)).toEqual([false, true, false]);
    expect(over('sqrt(x) <= 2', 'x', -1, 4, 5)).toEqual([NaN, true, false]);
    // 0.33 stands for everything that rounds to it
    expect(over('1/n = 0.33', 'n', 2, 3)).toEqual([false, true]);
    // over everything that runs, all of them have to agree
    sheet.write('k = 1 → 9');
    expect(over('k < m', 'm', 5, 10)).toEqual([false, true]);
  });

  test('a question that has no answer gives NaN', () => {
    const sheet = new Sheet('x = 4', 'v = [1, 2, 3]', 'sqrt(x)', 'v_x');
    expect(sheet.world.ask('line2', ['x'])!(-4)).toBeNaN();
    expect(sheet.world.ask('line3', ['x'])?.(9) ?? NaN).toBeNaN();
  });

  test('sweep follows a sum as the pieces get smaller', () => {
    const sheet = pieces();
    const sweep = sheet.world.sweep('line3')!;
    expect(sweep.name).toBe('dx');
    expect(sweep.rows.length).toBeGreaterThan(4);
    expect(sweep.limit).toBeCloseTo(9, 5);
    const nudges = sweep.rows.map((r) => r.nudge);
    expect([...nudges].sort((a, b) => b - a)).toEqual(nudges);
  });

  test('sweep follows a ratio', () => {
    const sheet = new Sheet('f(x) = x^3', 'x = 2', 'dx = 0.1');
    const sweep = sheet.world.sweep(sheet.write('df/dx'))!;
    expect(sweep.limit).toBeCloseTo(12, 5);
  });

  test('nothing to sweep', () => {
    const sheet = new Sheet('a = 2');
    expect(sheet.world.sweep(sheet.write('a^2'))).toBeNull();
  });
});

describe('how lines hang together', () => {
  test('sources and users', () => {
    const { world } = pieces();
    expect(world.sources('line3').sort()).toEqual(['line0', 'line1', 'line2']);
    expect(world.users('line1').sort()).toEqual(['line0', 'line3']);
    expect(world.sources('line1')).toEqual([]);
  });

  test('a name has one colour everywhere, and dx the colour of x', () => {
    const sheet = new Sheet();
    sheet.write('x = 0 -> 3', { color: 'blue' });
    sheet.write('dx = 0.5');
    sheet.write('f(x) = x^2', { color: 'yellow' });
    const id = sheet.write('sum f(x) dx');
    const tokens = sheet.world.tokens(id);
    const src = sheet.world.lines.get(id)!.line.src;
    const seen = tokens.map((t) => [src.slice(...t.at), t.color, t.ref]);
    expect(seen).toEqual([
      ['f', 'yellow', 'line2'],
      ['x', 'blue', 'line0'],
      [expect.stringMatching(/d.*x/), 'blue', 'line1']
    ]);
  });

  test('the names that signs bring along have their colour too', () => {
    const sheet = new Sheet();
    sheet.write('x = 0 -> 3', { color: 'blue' });
    const seen = (tex: string) => {
      const id = sheet.tex(tex);
      const blue = sheet.world.tokens(id).filter((t) => t.color === 'blue');
      return blue.map((t) => tex.slice(...t.at));
    };
    expect(seen('\\int_0^3x^2\\,dx')).toEqual(['x', 'dx']);
    expect(seen('\\frac{d}{dx}x^2')).toEqual(['dx', 'x']);
    expect(seen('\\frac{\\partial}{\\partial x}x^2')).toEqual(['\\partial x', 'x']);
    expect(seen('\\left.x^2\\right|_{x=3}')).toEqual(['x', 'x']);
  });

  test('what stands before a bar is on the line once', () => {
    const sheet = new Sheet();
    const src = '\\left.\\frac{x^3}{3}\\right|_0^2';
    const tokens = sheet.world.tokens(sheet.tex(src));
    expect(tokens.map((t) => src.slice(...t.at))).toEqual(['x', '3', '3', '0', '2']);
  });

  test('numbers can be found in the source', () => {
    const sheet = new Sheet();
    const id = sheet.write('3x + 0.25');
    const { src } = sheet.world.lines.get(id)!.line;
    const numbers = sheet.world.tokens(id).filter((t) => t.k === 'number');
    expect(numbers.map((t) => [src.slice(...t.at), t.value])).toEqual([['3', 3], ['0.25', 0.25]]);
  });
});

describe('a function written down a second time', () => {
  const verdict = (sheet: Sheet, text: string) => sheet.part(text).verdict!;

  test('with the same letter it is about every value', () => {
    const sheet = new Sheet('f(x) = x^2', 'x = 3');
    expect(verdict(sheet, 'f(x) = 2x + 3').say).toBe('true for x = −1, x = 3');
    expect(verdict(sheet, 'f(x) = x x').is).toBe('always');
  });

  test('with a letter that has a value it is about that one', () => {
    const sheet = new Sheet('f(x) = 1 + 1/x', 'phi = (1 + sqrt(5))/2', 'a = 2');
    expect(verdict(sheet, 'f(phi) = phi')).toMatchObject({ is: 'true', say: 'true' });
    const id = sheet.write('f(a) = 3/2');
    expect(sheet.read(id).parts[0].verdict!.is).toBe('true');
    sheet.rewrite('line2', 'a = 4');
    expect(sheet.read(id).parts[0].verdict!.is).toBe('false');
    sheet.rewrite('line2', 'b = 4');
    expect(sheet.read(id).parts[0].verdict!.say).toBe('true for a = 2');
  });
});

describe('while something is dragged', () => {
  test('exact forms wait until it stops', () => {
    const sheet = new Sheet('a = 2');
    const id = sheet.write('int_0^a x^2 dx');
    sheet.world.quick = true;
    const quick = sheet.read(id);
    expect(quick.parts[0].value).toBeCloseTo(8 / 3, 12);
    expect(quick.parts[0].exact).toBeUndefined();
    const heard = vi.fn();
    sheet.world.subscribe((ids) => heard([...ids]));
    sheet.world.quick = false;
    expect(heard).toHaveBeenCalledWith([id]);
    expect(sheet.read(id).parts[0].exact).toBe('\\frac{8}{3}');
  });
});

describe('lines that show another line', () => {
  const AT = { owner: 'plane', idea: null, at: { x: 0, y: 0 }, order: 0 };
  const echo = (sheet: Sheet, id: string, ref: string, coords?: string[], src = '') =>
    sheet.world.set({ ...AT, id, src, ref, coords });
  const curveOf = (sheet: Sheet, id: string) => (sheet.world.view(id)[0] as ViewOf<'curve'>).f;

  test('say what the original says, and hear when it changes', () => {
    const sheet = new Sheet('a = 2', 'f(x) = a x');
    echo(sheet, 'row', 'line1', ['x', 'y']);
    const heard: string[] = [];
    sheet.world.subscribe((lines) => heard.push(...lines));
    expect(curveOf(sheet, 'row')(3)).toBe(6);
    // showing it does not define f a second time
    expect(sheet.world.read('line1').parts[0].kind).toBe('function');
    sheet.rewrite('line0', 'a = 5');
    expect(heard).toContain('row');
    expect(curveOf(sheet, 'row')(3)).toBe(15);
    sheet.rewrite('line1', 'f(x) = x^2');
    expect(curveOf(sheet, 'row')(3)).toBe(9);
  });

  test('speak for themselves once it is gone, and stop when it is back', () => {
    const sheet = new Sheet('f(x) = x^2');
    const { line } = sheet.world.lines.get('line0')!;
    echo(sheet, 'row', 'line0', ['x', 'y'], 'f(x)=x^3');
    expect(curveOf(sheet, 'row')(2)).toBe(4);
    sheet.world.delete('line0');
    expect(sheet.read('row').parts[0].name).toBe('f');
    expect(curveOf(sheet, 'row')(2)).toBe(8);
    // now it is a definition, so everybody else can use it
    expect(sheet.number('f(2)')).toBe(8);
    sheet.world.set(line);
    expect(sheet.number('f(2)')).toBe(4);
    expect(curveOf(sheet, 'row')(2)).toBe(4);
  });

  test('may come before the line they show', () => {
    const sheet = new Sheet();
    echo(sheet, 'row', 'later');
    expect(sheet.world.read('row').state).toBe('empty');
    sheet.world.set({ ...AT, id: 'later', owner: 'note', src: '2+3' });
    expect(sheet.world.read('row').parts[0].value).toBe(5);
  });

  test('give the name the colour it is drawn in, unless it has one of its own', () => {
    const sheet = new Sheet('f(x) = x^2');
    const user = sheet.write('sum_{x=0}^{3} f(x)');
    const color = () => sheet.world.tokens(user).find(({ ref }) => ref === 'line0')?.color;
    expect(color()).toBeUndefined();
    const heard: string[] = [];
    sheet.world.subscribe((lines) => heard.push(...lines));
    sheet.world.set({ ...AT, id: 'row', ref: 'line0', src: '', color: 'blue' });
    expect(heard).toContain(user);
    expect(color()).toBe('blue');
    sheet.world.set({ ...AT, id: 'row', ref: 'line0', src: '', color: 'green' });
    expect(color()).toBe('green');
    const { line } = sheet.world.lines.get('line0')!;
    sheet.world.set({ ...line, color: 'red' });
    expect(color()).toBe('red');
    sheet.world.set(line);
    expect(color()).toBe('green');
    sheet.world.delete('row');
    expect(color()).toBeUndefined();
  });
});

describe('a line that is written next to axes', () => {
  const beside = (sheet: Sheet, src: string) => sheet.read(sheet.write(src, { coords: ['x', 'y'] })).parts[0];

  test('is worth something when it does not mention them', () => {
    const sheet = new Sheet('f(x) = x^2', 'a = 2', 'x = 0 -> 3');
    expect(beside(sheet, 'a + 1').value).toBe(3);
    const area = beside(sheet, 'int_0^a f(x) dx');
    expect(area.value).toBeCloseTo(8 / 3, 12);
    expect(area.exact).toBe('\\frac{8}{3}');
  });

  test('is a curve when it does', () => {
    const sheet = new Sheet('a = 2');
    expect(beside(sheet, 'a x')).not.toHaveProperty('value');
    expect(beside(sheet, 'b + 1')).not.toHaveProperty('value');
  });

  test('follows the names in it', () => {
    const sheet = new Sheet('a = 2');
    const id = sheet.write('a^2', { coords: ['x', 'y'] });
    expect(sheet.read(id).parts[0].value).toBe(4);
    sheet.rewrite('line0', 'a = 3');
    expect(sheet.read(id).parts[0].value).toBe(9);
  });
});

describe('the axes a line would choose for itself', () => {
  const axes = (...lines: string[]) => {
    const sheet = new Sheet(...lines);
    return sheet.world.axes(`line${lines.length - 1}`).join(' ');
  };

  test.each([
    ['f(x) = x^2', 'x y'],
    ['v(t) = t(8 - t)', 't y'],
    ['g(y) = y^2', 'x y'],
    ['t^2 + 1', 't y'],
    ['r(theta) = 1 + cos(theta)', 'x y'],
    ['x^2 + y^2 = 4', 'x y'],
    ['u^2 + v^2 = 4', 'u v'],
    ['f(x, y) = x y', 'x y'],
    ['g(u, v) = u v', 'u v'],
    ['P = (1, 2)', 'x y'],
    ['P = (1, 2, 3)', 'x y z'],
    ['p(t) = (cos t, sin t)', 'x y'],
    ['p(t) = (cos t, sin t, t)', 'x y z'],
    ['s(u, v) = (u, v, u v)', 'x y z'],
    ['x^2 + y^2 + z^2 = 9', 'x y z'],
    ['M = [1, 1; 0, 1]', 'x y'],
    ['dy/dx = x - y', 'x y'],
    ['x = 0 -> 3', 'x y'],
    ['t = 0 -> 3', 't y'],
    ['a = 2', ''],
    ['2 + 3', '']
  ])('%s', (line, names) => expect(axes(line)).toBe(names));

  test('of what is made of pieces', () => {
    expect(axes('t = 0 -> 3', 'dt = 0.5', 't^2 dt')).toBe('t y');
    expect(axes('t = 0 -> 3', 'dt = 0.5', 'sum t^2 dt')).toBe('t y');
    expect(axes('r = 0 -> 3', 'dr = 0.5', 'ring((0,0), r, dr)')).toBe('x y');
  });

  test('and where a name runs, seen from a line', () => {
    const sheet = new Sheet('x = 0 -> 3', 'f(x) = x^2');
    expect(sheet.world.runs('line1', 'x')).toEqual([0, 3]);
    expect(sheet.world.runs('line1', 't')).toBeUndefined();
    sheet.rewrite('line0', 'x = 5 -> 1');
    expect(sheet.world.runs('line1', 'x')).toEqual([1, 5]);
  });
});

describe('a function that no formula describes', () => {
  const learned = (k: number) => ({ run: (x: number, y: number) => k * x + y, outputs: 1 });

  test('is used like any other', () => {
    const sheet = new Sheet();
    const net = sheet.write('N(x, y)', { fn: learned(2) });
    expect(sheet.read(net).parts[0]).toMatchObject({ kind: 'function', name: 'N', params: ['x', 'y'] });
    expect(sheet.value('N(3, 1)')).toBe(7);
    expect(sheet.value('w = (3, 1)')).toEqual([3, 1]);
    expect(sheet.value('N(w)')).toBe(7);
    sheet.write('p = 0 -> 1');
    sheet.write('dp = 0.5');
    expect(sheet.value('N(p, 0)')).toEqual([0, 1]);
    expect(sheet.value('sum N(p, 0) dp')).toBe(0.5);
    const [x, y] = sheet.value('grad N(1, 1)') as number[];
    expect(x).toBeCloseTo(2, 6);
    expect(y).toBeCloseTo(1, 6);
  });

  test('can be seen on a plane, and changes while it learns', () => {
    const sheet = new Sheet();
    const net = sheet.write('N(x, y)', { fn: learned(2) });
    const user = sheet.write('N(3, 1)');
    const [view] = sheet.world.view(net) as ViewOf<'height'>[];
    expect(view.k).toBe('height');
    expect(view.f(3, 1)).toBe(7);
    expect(sheet.read(user).parts[0].value).toBe(7);
    const { bound } = sheet.world.lines.get(user)!.entries[0];
    const heard = vi.fn();
    sheet.world.subscribe((ids) => heard([...ids].sort()));
    sheet.world.set({ ...sheet.world.lines.get(net)!.line, fn: learned(10) });
    expect(heard).toHaveBeenLastCalledWith([net, user]);
    expect(sheet.read(user).parts[0].value).toBe(31);
    // nothing had to be compiled again
    expect(sheet.world.lines.get(user)!.entries[0].bound).toBe(bound);
  });

  test('with several outputs gives a vector', () => {
    const sheet = new Sheet();
    sheet.write('N(x)', { fn: { run: (x) => [x, 2 * x, 3 * x], outputs: 3 } });
    expect(sheet.value('N(2)')).toEqual([2, 4, 6]);
    expect(sheet.value('softmax(N(0))')).toEqual([1 / 3, 1 / 3, 1 / 3]);
  });

  test('has no formula, and says so by not showing one', () => {
    const sheet = new Sheet();
    const net = sheet.write('N(x)', { fn: { run: (x) => x * x, outputs: 1 } });
    expect(sheet.read(net).parts[0].exact).toBeUndefined();
    expect(sheet.number("N'(3)")).toBeCloseTo(6, 5);
    expect(sheet.number('int_0^3 N(x) dx')).toBeCloseTo(9, 6);
  });
});
