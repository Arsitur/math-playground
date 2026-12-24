import type { Locator } from '@playwright/test';
import type { TableObject } from '../../src/lib/board/types';
import { expect, test, type Desk } from './desk';

/** Tables: the same question for many numbers, and where the answers are going. */

const SLOPE = '\\frac{(2+h)^3-2^3}{h}';

const tables = async (desk: Desk): Promise<TableObject[]> =>
  (await desk.objects()).filter((o): o is TableObject => o.type === 'table');

/** What stands in the cells, row by row, as somebody reads it. */
const cells = async (table: Locator): Promise<string[][]> =>
  table.evaluate((element) => {
    const read = (cell: Element): string => {
      const copy = cell.cloneNode(true) as Element;
      copy.querySelectorAll('button').forEach((e) => e.remove());
      return copy.textContent!.replace(/[\s\u200b]+/g, ' ').trim();
    };
    return [...element.querySelectorAll('tbody tr')].map((row) => [...row.children].map(read));
  });

const input = (table: Locator, row: number): Locator => table.locator('tbody tr').nth(row).getByRole('textbox');

test('a slope is seen settling down as the step gets smaller', async ({ page, desk }) => {
  const { id: note, lines } = await desk.note([SLOPE], -400, -200);
  await desk.line(lines[0]).hover();
  await page.getByRole('button', { name: 'As a table' }).click();
  const [table] = await tables(desk);
  expect(table).toMatchObject({ name: 'h', values: [1, 0.1, 0.01, 0.001, 0.0001] });
  expect(table.rows).toMatchObject([{ ref: lines[0] }]);

  const thing = desk.thing(table.id);
  await expect.poll(() => cells(thing)).toEqual([
    ['1', '19'],
    ['0.1', '12.61'],
    ['0.01', '12.0601'],
    ['0.001', '12.006001'],
    ['0.0001', '12.00060001'],
    ['⋮'],
    ['→ 0', '→ 12']
  ]);

  // it hangs together with the note: what is written there is answered here
  await page.evaluate(
    ([note]) => {
      const { board, mathNode } = window.playground;
      const { content = [] } = (board.get(note) as { doc: { content?: { attrs: { id: string } }[] } }).doc;
      const line = mathNode('math', { id: content[0].attrs.id, src: 'h+5' });
      board.update(note, { doc: { type: 'doc', content: [line] } } as never, 'Write');
    },
    [note]
  );
  await expect.poll(async () => (await cells(thing)).at(-1)).toEqual(['→ 0', '→ 5']);
});

test('the numbers are chosen, typed over and gone through with the keyboard', async ({ page, desk }) => {
  const { lines } = await desk.note(['x=2', 'y=x^3'], -480, -240);
  await desk.line(lines[1]).hover();
  await page.getByRole('button', { name: 'As a table' }).click();
  const [{ id }] = await tables(desk);
  const thing = desk.thing(id);
  const x = () => page.evaluate((line) => window.playground.live.read(line).parts[0].value, lines[0]);
  const values = async () => (await desk.get<'table'>(id)).values;

  // a row that is chosen is what the board looks at
  await input(thing, 3).click();
  expect(await x()).toBe(3);
  await page.keyboard.press('ArrowDown');
  await expect(input(thing, 4)).toBeFocused();
  expect(await x()).toBe(4);
  expect(await values()).toEqual([0, 1, 2, 3, 4, 5]);

  // typing replaces it, and Enter goes on below
  await page.keyboard.type('pi/2');
  await page.keyboard.press('Enter');
  expect(await values()).toEqual([0, 1, 2, 3, Math.PI / 2, 5]);
  await expect(input(thing, 5)).toBeFocused();
  expect((await cells(thing))[4]).toEqual(['π/2', '3.87578']);

  // after the last one comes the next one, and nothing that is not a number gets in
  await page.keyboard.press('Backspace');
  await expect(input(thing, 5)).toBeFocused();
  await page.keyboard.type('nothing');
  await page.keyboard.press('Enter');
  await expect(input(thing, 5)).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  expect(await values()).toEqual([0, 1, 2, 3, Math.PI / 2, 7]);

  // Escape stops writing first, and then leaves the table
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('12');
  await page.keyboard.press('Escape');
  await expect(input(thing, 5)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(input(thing, 5)).not.toBeFocused();
  expect(await values()).toEqual([0, 1, 2, 3, Math.PI / 2, 7]);

  // the last thing that happened was that another row was chosen, before that one was added
  expect(await x()).toBe(7);
  await page.keyboard.press('Control+z');
  expect(await x()).toBe(5);
  await page.keyboard.press('Control+z');
  expect(await values()).toEqual([0, 1, 2, 3, Math.PI / 2]);
});

test('an empty table finds out what it is about, and one can see that a number looks like e', async ({ page, desk }) => {
  await desk.tool('More').click();
  await page.getByRole('menuitem', { name: 'Table' }).click();
  await page.mouse.click(400, 160);
  await expect.poll(async () => (await tables(desk)).length).toBe(1);
  const [{ id, name }] = await tables(desk);
  expect(name).toBe('x');

  // it waits for the first question right away
  await page.keyboard.type('(1+1/n)^n');
  await page.keyboard.press('ArrowDown');
  const thing = desk.thing(id);
  await expect(input(thing, 0)).toBeFocused();
  expect(await desk.get<'table'>(id)).toMatchObject({ name: 'n', values: [1, 2, 3, 4, 5, 6, 7, 8] });

  await page.keyboard.type('1, 10, 100, 1000, 10000');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Enter');
  const { values } = await desk.get<'table'>(id);
  expect(values).toEqual([1, 10, 100, 1000, 1e4, 1e5, 1e6]);
  await expect.poll(async () => (await cells(thing)).at(-1)).toEqual(['→ ∞', '→ 2.718282 looks like e']);

  // a second question, and what happens from one row to the next
  await thing.getByRole('columnheader').last().click();
  await page.keyboard.type('n^2');
  await page.keyboard.press('Escape');
  expect((await desk.get<'table'>(id)).rows).toHaveLength(2);
  await page.getByRole('button', { name: 'Changes from row to row' }).click();
  expect((await cells(thing))[0]).toEqual(['1', '2', '0.593742', '1', '99']);
});

test('it is moved by its results, from inside as well, and its cells are written in', async ({ page, desk }) => {
  const id = await desk.make('table', { x: -200, y: -150, rows: ['x^2', 'x>2'] });
  const thing = desk.thing(id);
  const result = thing.locator('tbody td').nth(4);
  const { x: left, y: top, width, height } = (await result.boundingBox())!;
  const at = [left + width / 2, top + height / 2] as const;
  await desk.drag(at, [at[0] + 80, at[1] + 40]);
  expect(await desk.get(id)).toMatchObject({ x: -120, y: -110 });

  await input(thing, 1).click();
  await expect(input(thing, 1)).toBeFocused();
  await desk.drag([at[0] + 80, at[1] + 40], [at[0], at[1]]);
  expect(await desk.get(id)).toMatchObject({ x: -200, y: -150 });
  await expect(input(thing, 1)).not.toBeFocused();

  // a double click goes to the row that was meant
  await page.mouse.dblclick(...at);
  await expect(input(thing, 2)).toBeFocused();
  expect((await cells(thing))[3]).toEqual(['3', '9', 'true']);
  // clicked twice, not as fast, a cell is written in
  await input(thing, 1).click();
  await input(thing, 1).click();
  await page.keyboard.type('2.5');
  await page.keyboard.press('Tab');
  expect((await desk.get<'table'>(id)).values).toEqual([0, 2.5, 2, 3, 4, 5]);
});

test('numbers come from a spreadsheet and go back to one', async ({ page, desk, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const id = await desk.make('table', { x: -200, y: -150, rows: ['\\frac{x}{4}'] });
  const thing = desk.thing(id);
  await page.evaluate(() => navigator.clipboard.writeText('1\t7\r\n2\t8\r\n0,5\t9\r\n'));
  await input(thing, 0).click();
  await page.keyboard.press('Control+v');
  expect((await desk.get<'table'>(id)).values).toEqual([1, 2, 0.5]);

  await page.getByRole('button', { name: 'Copy the numbers' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.split(/\r?\n/)).toEqual(['x\tx/4', '1\t0.25', '2\t0.5', '0.5\t0.125']);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 780 } });

  test('a table stands under its note on a phone, and a second tap writes in a cell', async ({ page, desk }) => {
    const { id: note, lines } = await desk.note(['h=0.1', SLOPE], -180, -340);
    // chosen first, and gone into with the next tap
    const formula = desk.line(lines[1]).locator('.formula');
    await formula.tap();
    expect(await desk.selected()).toEqual([note]);
    await page.waitForTimeout(500);
    await formula.tap();
    await page.getByRole('button', { name: 'As a table' }).tap();
    await desk.still();
    const [table] = await tables(desk);
    const { x, y, h } = await desk.get(note);
    expect(table.x).toBe(x);
    expect(table.y).toBeGreaterThan(y + h);

    const thing = desk.thing(table.id);
    await input(thing, 2).tap();
    // nobody wants the keys on the screen for only looking at a row
    await expect(input(thing, 2)).toHaveAttribute('readonly', '');
    await input(thing, 2).tap();
    await expect(input(thing, 2)).not.toHaveAttribute('readonly', '');
    await page.keyboard.type('0.02');
    await page.keyboard.press('Enter');
    expect((await desk.get<'table'>(table.id)).values).toEqual([1, 0.1, 0.02, 0.001, 0.0001]);
    await expect.poll(async () => (await cells(thing)).at(-1)).toEqual(['→ 0', '→ 12']);
  });
});
