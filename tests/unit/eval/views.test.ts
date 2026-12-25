import { describe, expect, test } from 'vitest';
import type { View } from '../../../src/lib/math/world-types';
import { PLANE, Sheet } from './sheet';

const kinds = (views: readonly View[]) => views.map((v) => v.k);

describe('what a line shows on a plane', () => {
  test('a function is a curve', () => {
    const curve = new Sheet().view('curve', 'f(x) = x^2');
    expect(curve.along).toBe('x');
    expect([curve.f(3), curve.f(-1)]).toEqual([9, 1]);
  });

  test('so is an expression typed on the plane, whatever x is elsewhere', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.5');
    expect(sheet.view('curve', 'x^2', PLANE).f(10)).toBe(100);
    expect(sheet.view('curve', 'y = 2x', PLANE).f(10)).toBe(20);
  });

  test('x = y^2 goes along y, and x = 3 is a vertical line', () => {
    const sheet = new Sheet();
    const parabola = sheet.view('curve', 'x = y^2', PLANE);
    expect([parabola.along, parabola.f(3)]).toEqual(['y', 9]);
    const line = sheet.view('curve', 'x = 3', PLANE);
    expect([line.along, line.f(100)]).toEqual(['y', 3]);
  });

  test('the names of functions draw what they are', () => {
    const sheet = new Sheet('f(x) = x^3', 'g(x, y) = x y');
    expect(sheet.view('curve', 'f', PLANE).f(2)).toBe(8);
    expect(sheet.view('curve', "f'", PLANE).f(2)).toBeCloseTo(12, 8);
    expect(sheet.view('height', 'g', PLANE).f(2, 5)).toBe(10);
    expect(sheet.view('field', 'grad g', PLANE).f(2, 5)[0]).toBeCloseTo(5, 8);
  });

  test('equations and inequalities in x and y', () => {
    const sheet = new Sheet();
    const circle = sheet.view('implicit', 'x^2 + y^2 = 4', PLANE);
    expect(circle.op).toBe('=');
    expect(circle.f(2, 0)).toBe(0);
    expect(circle.f(3, 0)).toBeGreaterThan(0);
    const between = sheet.view('implicit', '1 < x^2 + y^2 < 4', PLANE);
    expect(between.f(1.5, 0)).toBeLessThan(0);
    expect(between.f(0, 0)).toBeGreaterThan(0);
    expect(sheet.view('implicit', 'x^2 + y^2 = 4').f(0, 2)).toBe(0);
  });

  test('an equation in one unknown shows both sides', () => {
    const views = new Sheet().views('sin x = x/2');
    expect(kinds(views)).toEqual(['curve', 'curve']);
  });

  test('dy/dx = x - y is a slope at every point', () => {
    const sheet = new Sheet();
    expect(sheet.view('slopes', 'dy/dx = x - y').f(3, 1)).toBe(2);
    expect(sheet.view('slopes', "y' = x - y", PLANE).f(3, 1)).toBe(2);
  });

  test('pieces f(x) dx are strips, values of f are dots', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.5', 'f(x) = x^2');
    const strips = sheet.view('strips', 'f(x) dx');
    expect(Array.from(strips.h)).toEqual([0, 0.25, 1, 2.25, 4, 6.25]);
    expect(strips.axis.step).toBe(0.5);
    const dots = sheet.view('dots', 'f(x)');
    expect(Array.from(dots.y)).toEqual([0, 0.25, 1, 2.25, 4, 6.25]);
    expect(kinds(sheet.views('sum f(x) dx'))).toEqual(['number', 'strips']);
    expect(kinds(sheet.views('int_0^3 f(x) dx'))).toEqual(['number', 'area', 'curve']);
  });

  test('pieces typed on the plane itself are strips too', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.5');
    expect(Array.from(sheet.view('strips', 'x^2 dx', PLANE).h)).toEqual([0, 0.25, 1, 2.25, 4, 6.25]);
  });

  test('and so are pieces of something else that runs, typed on a plane of x and y', () => {
    const sheet = new Sheet('t = 0 -> 3', 'dt = 0.5', 'k = 1 -> 3', 'a_n = 1/n', 'n = 2 -> 4');
    expect(Array.from(sheet.view('strips', 't^2 dt', PLANE).h)).toEqual([0, 0.25, 1, 2.25, 4, 6.25]);
    expect(Array.from(sheet.view('dots', 'k^2', PLANE).y)).toEqual([1, 4, 9]);
    expect(Array.from(sheet.view('dots', 'a_n', PLANE).x)).toEqual([2, 3, 4]);
    expect(sheet.part('k^2', PLANE).family?.dims).toEqual([3]);
    // with an x in it, it is one curve for each of them
    expect(kinds(sheet.views('k x', PLANE))).toEqual(['curve', 'curve', 'curve']);
  });

  test('points, arrows and shapes', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 1');
    expect(sheet.view('shapes', '(1, 2)').at(0)).toMatchObject({ k: 'point', p: [1, 2] });
    const points = sheet.view('shapes', '(x, x^2)');
    expect(points.n).toBe(3);
    expect(points.at(2)).toMatchObject({ k: 'point', p: [2, 4] });
    const bars = sheet.view('shapes', 'rect(x, 0, dx, x^2)');
    expect(bars.at(1)).toMatchObject({ k: 'rect', x: 1, w: 1, h: 1 });
  });

  test('the path of a point', () => {
    const trace = new Sheet().view('trace', '(cos t, sin t)');
    expect(trace.domain).toEqual([0, 2 * Math.PI]);
    expect(trace.f(0)).toEqual([1, 0]);
    const short = new Sheet('t = 0 -> 1').view('trace', 'P(t) = (t, t^2)');
    expect(short.domain).toEqual([0, 1]);
  });

  test('polar', () => {
    const trace = new Sheet().view('trace', 'r = 1 + cos theta');
    const [x, y] = trace.f(Math.PI / 2);
    expect(x).toBeCloseTo(0, 12);
    expect(y).toBeCloseTo(1, 12);
  });

  test('a matrix moves the plane, a product in steps', () => {
    const sheet = new Sheet('A = [0, -1; 1, 0]', 'B = [2, 0; 0, 1]');
    const map = sheet.view('map', 'A');
    expect(map.f(1, 0)).toEqual([0, 1]);
    expect(sheet.view('map', 'A B').steps!.map((m) => m.d)).toEqual([
      [2, 0, 0, 1],
      [0, -1, 1, 0]
    ]);
  });

  test('a function of z moves the plane as well', () => {
    const map = new Sheet().view('map', 'f(z) = z^2');
    const [x, y] = map.f(1, 1);
    expect(x).toBeCloseTo(0, 12);
    expect(y).toBeCloseTo(2, 12);
  });

  test('complex numbers are places, also those that happen to be real', () => {
    const sheet = new Sheet('t = 0 -> 4', 'dt = 1', 'S(t) = e^(i pi t/2)', 'p_n = i^n');
    // the first of them is the plain number 1
    const places = sheet.view('shapes', '(1 + t) S(t)');
    expect(places.n).toBe(4);
    const [first, second] = [places.at(0), places.at(1)];
    expect(first).toMatchObject({ k: 'point', p: [1, 0] });
    expect(second.k === 'point' && second.p[1]).toBeCloseTo(2, 12);
    expect(sheet.view('shapes', 'e^(i pi)').at(0)).toMatchObject({ k: 'point', p: [-1, 0] });
    expect(sheet.view('shapes', '[1, i, -1]').n).toBe(3);
    expect(kinds(sheet.views('g(s) = e^(i s)'))).toEqual(['trace']);
    expect(sheet.view('shapes', 'p_n').at(1)).toMatchObject({ k: 'path' });
    // what a complex number measures is a plain one
    expect(kinds(sheet.views('|S(t)|'))).toEqual(['dots']);
    expect(kinds(sheet.views('h(s) = Re(e^(i s))'))).toEqual(['curve']);
    expect(kinds(sheet.views('|1 + i|'))).toEqual(['number']);
  });

  test('a function of two numbers with two answers is a field, or a map if asked', () => {
    const views = new Sheet().views('F(x, y) = (-y, x)');
    expect(kinds(views)).toEqual(['field', 'map']);
    expect(views[1].other).toBe(true);
  });

  test('one curve for every value of a', () => {
    const views = new Sheet('a = 1 -> 3', 'da = 1').views('f(x) = a x^2');
    expect(views).toHaveLength(2);
    expect(views.map((v) => v.k === 'curve' && v.f(1))).toEqual([1, 2]);
    expect(views[1].member).toMatchObject({ i: 1, n: 2, at: { a: 2 } });
  });

  test('sequences are dots, and a list is counted', () => {
    const sheet = new Sheet('a_n = 1/n');
    const dots = sheet.view('dots', 'b_n = 2/n');
    expect(dots.x[0]).toBe(1);
    expect(dots.y[0]).toBe(2);
    expect(Array.from(sheet.view('dots', '[5, 7]').y)).toEqual([5, 7]);
  });

  test('without an n on the board, whatever is counted with it begins where it can', () => {
    const sheet = new Sheet('a_n = 1/n', 'b_0 = 1', 'b_{n+1} = 2b_n');
    const firstOf = (text: string) => {
      const { x, y } = sheet.view('dots', text);
      return [x[0], y[0], y[1]];
    };
    expect(firstOf('a_n + 1')).toEqual([1, 2, 1.5]);
    expect(firstOf('b_n')).toEqual([0, 1, 2]);
    expect(firstOf('b_{n+1} - b_n')).toEqual([0, 1, 2]);
    expect(firstOf('a_n b_n')).toEqual([1, 2, 2]);
    expect(firstOf('sum_{k=1}^n a_k')).toEqual([1, 1, 1.5]);
    expect(sheet.view('shapes', '(n, b_n)').at(0)).toMatchObject({ k: 'path' });
    // nothing is counted here
    expect(kinds(sheet.views('m^2 + a_3'))).toEqual(['curve']);
  });

  test('a drawing that stays empty says why', () => {
    const sheet = new Sheet('q = 1');
    // what is typed on it says so itself
    expect(sheet.ask('sort(x)', PLANE).problem?.message).toBe('In sort(L), L has to be a list of numbers, not a number.');
    expect(sheet.ask('y = row([1, 2; 3, 4], 7) . (x, 1)', PLANE).problem?.message).toBe('This matrix has 2 rows, so there is no row 7.');
    expect(sheet.ask('y = sqrt(-1 - x^2)', PLANE).state).toBe('ok');
    expect(sheet.ask('x + (1, 2)', PLANE).state).toBe('ok');
    // and what is written somewhere else is only said next to the drawing
    const why = (text: string, ...names: string[]) => sheet.world.unseen(sheet.write(text), names);
    expect(why('f(v) = det(v)', 'x', 'y')).toBeUndefined();
    expect(why('s(v) = sort(v)', 'x', 'y')).toBe('In sort(L), L has to be a list of numbers, not a number.');
    expect(why('g(x, y, z) = x + y + z', 'x', 'y')).toBe('g takes 3 numbers, and there are only 2 axes.');
    expect(why('M(t) = [t, 0; 0, t]', 'x', 'y')).toBe('M gives a 2 by 2 matrix, and that has no place here.');
    expect(why('dy/dx = x - y', 'x', 'y', 'z')).toBe('Slopes are drawn on a plane, not in space.');
    expect(why('A = [1, 2; 3, 4; 5, 6]', 'x', 'y')).toBe('Only 2 by 2 matrices move a plane.');
    expect(why('B = [1, 2; 3, 4]', 'x', 'y', 'z')).toBe('Only 3 by 3 matrices move space.');
    expect(why('w = (1, 2, 3, 4)', 'x', 'y')).toBe('This has 4 entries, and there are only 2 axes.');
    for (const text of ['h(x) = x^2', 'C = [1, 2; 3, 4]', 'p = (1, 2)', 'k = 1 -> 4', 'a = 3', 'a + 1', 'z + 1']) {
      expect(why(text, 'x', 'y')).toBeUndefined();
    }
  });

  test('an equation says which side its edge belongs to, and how large its numbers are', () => {
    const { view } = { view: (text: string) => new Sheet().view('implicit', text, PLANE) };
    expect(view('x^2 + y^2 <= 4').op).toBe('<=');
    expect(view('1 <= x^2 + y^2 <= 4').op).toBe('<=');
    expect(view('1 < x^2 + y^2 <= 4').op).toBe('<');
    // both sides are the same, but a computer does not get the same number for both
    const same = view('(x + y)^3 = x^3 + 3 x^2 y + 3 x y^2 + y^3');
    const [x, y] = [1.1, 2.7];
    expect(same.size!(x, y)).toBeCloseTo((x + y) ** 3, 9);
    expect(Math.abs(same.f(x, y))).toBeLessThan(1e-12);
  });

  test('a histogram stands over the values it has counted', () => {
    const lines = ['j = 1 -> 5', 'c_j = {j < 4: j/2, 5}', 'L = [2, 2, 2]', 'P = [1, 2; 3, 9]'];
    const drawn = (text: string) => {
      const [view, ...others] = new Sheet(...lines).views(text, { owner: 'plane', coords: ['x', 'y'] });
      expect(others).toEqual([]);
      if (view.k !== 'strips') return view.k;
      return [[...view.x], [...view.h], view.axis.step, view.axis.name];
    };
    // 0.5, 1, 1.5, 5 and 5
    expect(drawn('hist(c_j, 3)')).toEqual([[0.5, 2, 3.5], [3, 0, 2], 1.5, 'c']);
    expect(drawn('hist([1, 2, 4, 5], 2)')).toEqual([[1, 3], [2, 2], 2, 'x']);
    expect(drawn('hist(P, 2)')).toEqual([[1, 5], [3, 1], 4, 'P']);
    expect(drawn('hist(L, 2)')).toEqual([[1.5, 2], [0, 3], 0.5, 'L']);
    // what somebody has worked out from the counts is only a list of numbers
    expect(drawn('hist(c_j, 3)/5')).toBe('dots');
  });

  test('over an axis that is a number on the board, it is drawn for every other number', () => {
    const lines = ['w = 0.9', 'z = 2w', 'a = z^2', 'k = 1 -> 3', 's = k w', 'P = (w, a)', 'E = w^2 + z'];
    const sheet = new Sheet(...lines);
    const shown = (line: number, names: string[]) => sheet.world.view(`line${line}`, names);
    // through z, wherever a stands on the plane
    for (const names of [['w', 'a'], ['w', 'y']]) {
      const [curve, ...others] = shown(2, names);
      expect(others).toEqual([]);
      expect(curve).toMatchObject({ k: 'curve', along: 'x', name: 'w' });
      if (curve.k === 'curve') expect(curve.f(1.5)).toBe(9);
    }
    expect(shown(2, ['a', 'w'])[0]).toMatchObject({ k: 'curve', along: 'y' });
    // closer by: what is given on the way is an axis as well
    const [near] = shown(2, ['z', 'a']);
    if (near.k === 'curve') expect(near.f(3)).toBe(9);
    expect(shown(4, ['w', 's']).map((view) => view.k === 'curve' && view.f(2))).toEqual([2, 4, 6]);
    const [both] = shown(6, ['w', 'z']);
    if (both.k === 'height') expect(both.f(2, 5)).toBe(9);
    expect(both.k).toBe('height');
    // where a point is does not change
    expect(shown(5, ['w', 'a'])[0].k).toBe('shapes');
    // and a number that has nothing to do with the other axis is still a line across the plane
    expect(shown(0, ['w', 'q'])).toMatchObject([{ k: 'number' }, { k: 'curve', along: 'y' }]);
  });

  test('a sequence goes on for as long as somebody looks, unless n stops', () => {
    const sheet = new Sheet('a_n = 1/n', 'b_0 = 1', 'b_{n+1} = b_n/2');
    const on = (coords: string[]) => ({ owner: 'plane', coords });
    const { x, y, more } = sheet.view('dots', 'a_n', on(['n', 'a']), ['n', 'a']);
    expect([x[0], y[0], more!(1000)]).toEqual([1, 1, 0.001]);
    expect(sheet.view('dots', 'b_n', on(['n', 'b']), ['n', 'b']).more!(3)).toBe(0.125);
    // nobody waits for a million steps
    expect(sheet.view('dots', 'b_n').more!(1e6)).toBeNaN();
    expect(sheet.view('dots', 'y = a_n', on(['n', 'y']), ['n', 'y']).more!(4)).toBe(0.25);
    expect(sheet.view('dots', 'binom(k, 4, 1/2)', on(['k', 'p']), ['k', 'p']).more!(2)).toBeCloseTo(0.375, 12);
    expect(sheet.view('dots', 'x = a_n', on(['x', 'n']), ['x', 'n']).along).toBe('y');

    sheet.write('n = 1 -> 4');
    const kept = sheet.view('dots', 'a_n', PLANE);
    expect([kept.x.length, kept.more]).toEqual([4, undefined]);
  });

  test('the terms of vectors are places, and an axis can have the name of a sequence', () => {
    const swing = ['dt = 0.1', 'a_0 = 1', 'a_{n+1} = a_n + w_n dt', 'w_0 = 0', 'w_{n+1} = w_n - a_n dt'];
    const sheet = new Sheet(...swing, 'p_n = (a_n, w_n)', 'F(a, w) = (w, -a)', 'n = 0 -> 50');
    const course = sheet.view('shapes', '(a_n, w_n)');
    expect(course.n).toBe(51);
    expect(course.at(0)).toMatchObject({ k: 'point', p: [1, 0] });
    const where = { owner: 'plane', coords: ['a', 'w'] };
    const field = sheet.view('field', 'F(a, w)', where, ['a', 'w']);
    expect(field.f(2, 3)).toEqual([3, -2]);
    expect(kinds(sheet.views('p_n', where, ['a', 'w']))).toEqual(['shapes']);
  });

  test('a grid of numbers', () => {
    const sheet = new Sheet('x = 0 -> 2', 'y = 0 -> 1', 'dx = 1', 'dy = 0.5');
    const cells = sheet.view('cells', '(x + y) dx dy');
    expect(cells.solid).toBe(true);
    expect(Array.from(cells.h)).toEqual([0, 0.5, 1, 1.5]);
  });

  test('changes with what it depends on', () => {
    const sheet = new Sheet('a = 2', 'f(x) = a x');
    const id = 'line1';
    const [curve] = sheet.world.view(id);
    expect(curve.k === 'curve' && curve.f(3)).toBe(6);
    sheet.rewrite('line0', 'a = 5');
    const [now] = sheet.world.view(id);
    expect(now.k === 'curve' && now.f(3)).toBe(15);
  });

  test('nothing that cannot be drawn', () => {
    const sheet = new Sheet();
    expect(sheet.views('a = [1, 2] + [1, 2, 3]')).toEqual([]);
    expect(sheet.views('dx -> 0')).toEqual([]);
    expect(kinds(sheet.views('2 + 2'))).toEqual(['number']);
  });
});

describe('axes that have the name of a function', () => {
  const TIME = { owner: 'plane', coords: ['t', 's'] } as const;
  const sheet = new Sheet('s(t) = 3t^2 - t^3', 't = 0.6');

  test('the function keeps its name where it is used as one', () => {
    expect(sheet.view('curve', 's(t)', TIME).f(1)).toBe(2);
    expect(sheet.view('curve', "s'(t)", TIME).f(1)).toBe(3);
    expect(sheet.view('curve', "s''(t)", TIME).f(0)).toBe(6);
    expect(sheet.view('curve', 's', TIME).f(1)).toBe(2);
    expect(sheet.view('curve', "s'", TIME).f(1)).toBe(3);
    expect(sheet.view('curve', 'ds/dt', TIME).f(1)).toBe(3);
    expect(sheet.view('curve', 'd/dt s(t)', TIME).f(1)).toBe(3);
    expect(sheet.view('curve', '2 s(t)^2 + 1', TIME).f(1)).toBe(9);
    expect(sheet.view('curve', 'sum_{k=1}^{2} s(k t)', TIME).f(1)).toBe(6);
    expect(sheet.view('curve', 'int_0^t s(u) du', TIME).f(1)).toBeCloseTo(0.75, 12);
  });

  test('and the axis is what stands alone', () => {
    const line = sheet.view('curve', 's = s(t) + 1', TIME);
    expect([line.along, line.f(1)]).toEqual(['x', 3]);
    const above = sheet.view('implicit', 's > s(t)', TIME);
    expect([above.op, above.f(1, 3), above.f(1, 1)]).toEqual(['>', 1, -1]);
    expect(sheet.view('height', 's - s(t)', TIME).f(1, 5)).toBe(3);
  });

  test('without such a function it is a product', () => {
    expect(new Sheet('s = 4').view('height', 's(t)', TIME).f(2, 3)).toBe(6);
    expect(new Sheet().view('height', 's(t)', TIME).f(2, 3)).toBe(6);
  });

  test('and it follows when the function is written later', () => {
    const later = new Sheet();
    const id = later.write('s(t)', TIME);
    expect(kinds(later.world.view(id))).toEqual(['height']);
    later.write('s(t) = t^2');
    const [now] = later.world.view(id);
    expect(now.k === 'curve' && now.f(3)).toBe(9);
  });

  test('a slope at every point, with a function in it', () => {
    const slopes = sheet.view('slopes', 'ds/dt = s(t) - s', TIME);
    expect(slopes.f(1, 5)).toBe(-3);
  });
});

describe('in space', () => {
  const SPACE = { owner: 'space', coords: ['x', 'y', 'z'] } as const;

  test('surfaces', () => {
    const sheet = new Sheet();
    expect(sheet.view('height', 'z = x y', SPACE).f(2, 3)).toBe(6);
    expect(sheet.view('height', 'x y', SPACE).f(2, 3)).toBe(6);
    expect(sheet.view('solid', 'x^2 + y^2 + z^2 = 1', SPACE).f(1, 0, 0)).toBe(0);
    const ball = sheet.view('sheet', 'S(u, v) = (cos u sin v, sin u sin v, cos v)', {}, ['x', 'y', 'z']);
    expect(ball.f(0, Math.PI / 2)[0]).toBeCloseTo(1, 12);
  });

  test('a matrix with three columns moves space', () => {
    const map = new Sheet().view('map', '[1,0,0; 0,2,0; 0,0,3]', SPACE);
    expect(map.f(1, 1, 1)).toEqual([1, 2, 3]);
  });
});

describe('what can be taken by hand', () => {
  test('a point typed with numbers', () => {
    const sheet = new Sheet();
    const id = sheet.write('P = (1, 2)');
    const [handle] = sheet.world.handles(id);
    expect(handle).toMatchObject({ at: [1, 2], x: { value: 1 }, y: { value: 2 } });
  });

  test('a point on a curve slides along it', () => {
    const sheet = new Sheet('a = 2', 'f(x) = x^2');
    const [handle] = sheet.world.handles(sheet.write('(a, f(a))'));
    expect(handle.at).toEqual([2, 4]);
    expect(handle.x).toMatchObject({ line: 'line0', value: 2 });
    expect(handle.y).toBeUndefined();
  });

  test('the columns of a matrix, and the radius of a circle', () => {
    const sheet = new Sheet('r = 2');
    const columns = sheet.world.handles(sheet.write('A = [1, 2; 3, 4]'));
    expect(columns.map((h) => h.at)).toEqual([[1, 3], [2, 4]]);
    const circle = sheet.world.handles(sheet.write('circle((1, 1), r)'));
    expect(circle).toHaveLength(2);
    expect(circle[1]).toMatchObject({ at: [3, 1], x: { line: 'line0', value: 2, zero: 1 } });
  });

  test('where nothing is drawn, like at a corner, it is only a part of something', () => {
    const sheet = new Sheet();
    const parts = (text: string) => sheet.world.handles(sheet.write(text)).map(({ part }) => part ?? false);
    expect(parts('(1, 2)')).toEqual([false]);
    expect(parts('[(1, 2), (3, 4)]')).toEqual([false, false]);
    expect(parts('arrow((0, 0), (1, 2))')).toEqual([true, false]);
    expect(parts('segment((0, 0), (1, 2))')).toEqual([true, true]);
    expect(parts('rect(0, 0, 1, 2)')).toEqual([true, true]);
    expect(parts('circle((1, 1), 2)')).toEqual([true, true]);
    expect(parts('label("a", (1, 1))')).toEqual([true]);
  });
});
