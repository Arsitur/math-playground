import type { Locator } from '@playwright/test';
import type { MapsObject } from '../../src/lib/board/types';
import { expect, fingers, test, type At, type Desk } from './desk';

/** Number lines: what becomes of a number, and of a small step, on the way through functions. */

const CHAIN = ['x=1.2', 'dx=0.4', 'h=x^2', 'g=\\sin(h)'];

const numberLines = async (desk: Desk): Promise<MapsObject[]> =>
  (await desk.objects()).filter((o): o is MapsObject => o.type === 'maps');

/** The formulas in a note, in their order. */
const written = async (desk: Desk, note: string): Promise<string[]> => {
  const all = JSON.stringify((await desk.get<'note'>(note)).doc);
  return [...all.matchAll(/"src":("(?:[^"\\]|\\.)*")/g)].map(([, src]) => JSON.parse(src));
};

const middle = async (thing: Locator): Promise<At> => {
  const { x, y, width, height } = (await thing.boundingBox())!;
  return [x + width / 2, y + height / 2];
};

test('a line is seen with all it is built on, in the order in which one follows from the other', async ({ page, desk }) => {
  const { lines } = await desk.note(CHAIN, -560, -200);
  await desk.line(lines[3]).hover();
  await page.getByRole('button', { name: 'As number lines' }).click();
  const [maps] = await numberLines(desk);
  expect(maps).toMatchObject({ name: 'x', mode: 'neighbours' });
  expect(maps.rows.map(({ ref }) => ref)).toEqual([lines[2], lines[3]]);

  // 1.2² = 1.44, (1.6² − 1.2²) / 0.4 = 2.8, and the smaller the step, the closer to 2.4
  const thing = desk.thing(maps.id);
  const says = async () => (await thing.innerText()).replace(/\s+/g, ' ');
  await expect.poll(says).toContain('= 1.44');
  await expect.poll(says).toContain('= 1.12');
  await expect.poll(says).toMatch(/2\.8 → 2\.4/);

  // asked for again, it is only shown
  await desk.line(lines[2]).hover();
  await page.getByRole('button', { name: 'As number lines' }).click();
  expect(await numberLines(desk)).toHaveLength(1);
});

test('the point and the end of its step are dragged, and the numbers in the note follow', async ({ page, desk }) => {
  const { id: note, lines } = await desk.note(CHAIN, -560, -200);
  await desk.line(lines[3]).hover();
  await page.getByRole('button', { name: 'As number lines' }).click();
  const [{ id, range, rows }] = await numberLines(desk);
  expect(range).toEqual([0, 5]);
  expect(rows).toHaveLength(2);
  const point = page.getByRole('button', { name: 'Move the point' });
  const step = page.getByRole('button', { name: 'Change the step' });

  await expect(point).toBeVisible();
  await page.waitForTimeout(300);
  const from = await middle(point);
  await desk.drag(from, [from[0] + 56, from[1]]);
  const [moved] = await written(desk, note);
  const x = Number(moved.slice(2));
  expect(x).toBeGreaterThan(1.7);
  expect(x).toBeLessThan(2.6);

  const end = await middle(step);
  await desk.drag(end, [end[0] - 12, end[1]]);
  const dx = Number((await written(desk, note))[1].slice(3));
  expect(dx).toBeGreaterThan(0);
  expect(dx).toBeLessThan(0.4);

  // the arrow keys do the same, and each of the three is one step back
  await point.focus();
  await page.keyboard.press('ArrowRight');
  expect(Number((await written(desk, note))[0].slice(2))).toBeGreaterThan(x);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect((await written(desk, note)).slice(0, 2)).toEqual([moved, 'dx=0.4']);
  await page.keyboard.press('Control+z');
  expect(await written(desk, note)).toEqual(CHAIN);
  expect((await desk.get<'maps'>(id)).rows).toEqual(rows);
});

test('a function that is applied again and again runs into its fixed point', async ({ page, desk }) => {
  const id = await desk.make('maps', { x: -300, y: -280, rows: ['h=1+\\frac{1}{x}'], at: 4 });
  await desk.select(id);
  const again = page.getByRole('button', { name: 'Apply it again' });
  for (let i = 0; i < 5; i++) await again.click();
  const { rows, h } = await desk.get<'maps'>(id);
  expect(rows.map(({ src }) => src).slice(0, 3)).toEqual([
    'h=1+\\frac{1}{x}',
    'h_{2}=1+\\frac{1}{h}',
    'h_{3}=1+\\frac{1}{h_{2}}'
  ]);
  expect(rows).toHaveLength(6);
  expect(h).toBeGreaterThan(300);
  // 1 + 1/(1 + 1/(…)) six times, from 4: 1.625, and the golden ratio is 1.618
  const last = page.locator(`[data-line="${rows[5].id}"]`).first();
  await expect(last).toBeVisible();
  const value = await page.evaluate((line) => {
    const f = window.playground.live.ask(line, ['x']);
    return typeof f === 'function' ? f(4) : f;
  }, rows[5].id);
  expect(Math.abs((value as number) - (1 + Math.sqrt(5)) / 2)).toBeLessThan(0.01);

  await page.keyboard.press('Control+z');
  expect((await desk.get<'maps'>(id)).rows).toHaveLength(5);
});

test('from inside a line is moved along and zoomed, and Fit brings everything back', async ({ page, desk }) => {
  const id = await desk.make('maps', { x: -400, y: -200, rows: ['h=x^2'] });
  const row = (await desk.get<'maps'>(id)).rows[0].id;
  const { x, y, w, h } = await desk.place(id);
  // on the second line, away from everything that can be taken hold of
  const at: At = [x + w * 0.8, y + h * 0.85];

  await desk.drag(at, [at[0] - 60, at[1]]);
  expect((await desk.get(id)).x).toBeCloseTo(-460, 0);
  await page.keyboard.press('Control+z');

  await page.mouse.dblclick(...at);
  await desk.drag(at, [at[0] - 60, at[1]]);
  const { ranges, range } = await desk.get<'maps'>(id);
  expect(range).toEqual([0, 5]);
  const [from, to] = ranges[row];
  expect(from).toBeGreaterThan(2);
  expect((await desk.get(id)).x).toBeCloseTo(-400, 0);

  await page.mouse.wheel(0, 300);
  await expect
    .poll(async () => {
      const [a, b] = (await desk.get<'maps'>(id)).ranges[row];
      return b - a;
    })
    .toBeGreaterThan(1.3 * (to - from));
  await page.waitForTimeout(400);
  await page.getByRole('complementary').getByRole('button', { name: 'Fit' }).click();
  expect((await desk.get<'maps'>(id)).ranges).toEqual({});
  expect(await page.evaluate(() => window.playground.board.camera.z)).toBe(1);
});

test('all points travel from line to line, and one of them says its numbers', async ({ page, desk }) => {
  const id = await desk.make('maps', { x: -400, y: -200, rows: ['h=x^2', 'g=\\sqrt{h}'], mode: 'all' });
  const { x, y, w, h } = await desk.place(id);
  await page.mouse.move(x + w * 0.7, y + h * 0.5);
  const slider = desk.thing(id).getByRole('slider');
  await expect(slider).toHaveValue('1');
  await desk.thing(id).getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeLessThan(0.9);
  await expect(slider).toHaveValue('1', { timeout: 8000 });

  // somewhere on the first line there is a point close enough
  const says = async () => (await desk.thing(id).innerText()).replace(/\s+/g, ' ');
  expect(await says()).not.toMatch(/= \d/);
  let found = '';
  for (let k = 0; k < 30 && !found; k++) {
    await page.mouse.move(x + w * 0.6 + 4 * k, y + 34);
    const now = await says();
    if (/= \d/.test(now)) found = now;
  }
  expect(found).toMatch(/= \d/);
});

test.describe('with fingers', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('on a phone they are as wide as the screen, below their note', async ({ page, desk }) => {
    const { id: note, lines } = await desk.note(CHAIN, -170, -330);
    await page.evaluate(([line]) => {
      const { waysFor } = window.playground;
      waysFor(line).find(({ id }) => id === 'maps')!.show(line);
    }, [lines[3]]);
    const [maps] = await numberLines(desk);
    const from = await desk.get<'note'>(note);
    expect(maps.x).toBe(from.x);
    expect(maps.y - from.y - from.h).toBeLessThan(60);
    await expect
      .poll(async () => {
        const { x, w } = await desk.place(maps.id);
        return x >= 0 && x + w <= 390;
      })
      .toBe(true);
  });

  test('a finger moves the point, and two of them come closer to the numbers', async ({ page, context, desk }) => {
    const id = await desk.make('maps', { x: -180, y: -250, w: 366, rows: ['h=x^2'], at: 2 });
    const cdp = await context.newCDPSession(page);
    const point = page.getByRole('button', { name: 'Move the point' });
    await expect(point).toBeVisible();
    const from = await middle(point);
    await fingers(cdp, 'touchStart', [from]);
    for (let i = 1; i <= 5; i++) await fingers(cdp, 'touchMove', [[from[0] + 10 * i, from[1]]]);
    await fingers(cdp, 'touchEnd', []);
    expect((await desk.get<'maps'>(id)).at).toBeGreaterThan(2.5);

    await page.evaluate((id) => window.playground.board.enter(id), id);
    await page.waitForTimeout(700);
    const { x, y, w } = await desk.place(id);
    const row = (await desk.get<'maps'>(id)).rows[0].id;
    const at: At = [x + w * 0.7, y + 128];
    await fingers(cdp, 'touchStart', [[at[0] - 25, at[1]], [at[0] + 25, at[1]]]);
    for (let i = 1; i <= 5; i++) {
      await fingers(cdp, 'touchMove', [[at[0] - 25 - 5 * i, at[1]], [at[0] + 25 + 5 * i, at[1]]]);
    }
    await fingers(cdp, 'touchEnd', []);
    const [a, b] = (await desk.get<'maps'>(id)).ranges[row];
    expect(b - a).toBeLessThan(20);
    expect(b - a).toBeGreaterThan(8);
    expect(await page.evaluate(() => window.playground.board.inside)).toBe(id);
  });
});
