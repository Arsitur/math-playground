import type { Locator, Page } from '@playwright/test';
import type { CellsObject } from '../../src/lib/board/types';
import { expect, test, type At, type Desk } from './desk';

/** Matrices as coloured cells: where their numbers come from, and how they are changed. */

const A = 'A=\\begin{bmatrix}1&-2\\\\3&4\\end{bmatrix}';
const B = 'B=\\begin{bmatrix}0.5&1&0\\\\-1&2&3\\end{bmatrix}';

const pictures = async (desk: Desk): Promise<CellsObject[]> =>
  (await desk.objects()).filter((o): o is CellsObject => o.type === 'cells');

/** The middle of a cell on the screen. The label of a matrix says how many it has. */
async function cell(matrix: Locator, r: number, c: number): Promise<At> {
  const [, rows, cols] = /(\d+) by (\d+)/.exec((await matrix.getAttribute('aria-label'))!)!.map(Number);
  const { x, y, width, height } = (await matrix.boundingBox())!;
  return [x + ((c - 0.5) * width) / cols, y + ((r - 0.5) * height) / rows];
}

/** What is said next to the pointer, without the invisible letters of the formulas. */
const said = (page: Page) =>
  expect.poll(async () => {
    const bubble = page.locator('.bubble');
    return (await bubble.count()) ? (await bubble.innerText()).replace(/[\s\u200b]+/g, '') : '';
  });

/** The line of a note as it is written now. */
const written = (page: Page, line: string): Promise<string> =>
  page.evaluate((line) => {
    const { board, kindOf } = window.playground;
    const all = [...board.objects.values()].flatMap((o) => kindOf(o).lines?.(o) ?? []);
    return all.find(({ id }) => id === line)!.src;
  }, line);

const field = (page: Page): Locator => page.locator('.cells input');

test('a product shows which row and which column its numbers come from', async ({ page, desk }) => {
  const { lines } = await desk.note([A, B, 'C=AB'], -420, -200);
  for (const line of lines) {
    await desk.line(line).hover();
    await page.getByRole('button', { name: 'As coloured cells' }).click();
    await desk.still();
  }
  // all of them stand next to one another
  const [picture, more] = await pictures(desk);
  expect(more).toBeUndefined();
  expect(picture.rows.map(({ ref }) => ref)).toEqual(lines);

  const matrix = desk.thing(picture.id).getByRole('img');
  await expect(matrix.nth(0)).toHaveAttribute('aria-label', 'A, 2 by 2: 1, −2; 3, 4');
  await expect(matrix.nth(2)).toHaveAttribute('aria-label', 'C, 2 by 3: 2.5, −3, −6; −2.5, 11, 12');
  await desk.select();
  await page.mouse.move(...(await cell(matrix.nth(2), 1, 3)));
  await said(page).toBe('C1,3=1⋅0+(−2)⋅3=−6');
  await page.mouse.move(...(await cell(matrix.nth(0), 2, 1)));
  await said(page).toBe('A2,1=3');

  // it is about the same numbers as the note
  await desk.drag(await cell(matrix.nth(0), 2, 1), [900, 500]);
  expect(await desk.get(picture.id)).not.toMatchObject({ x: picture.x });
  expect(await written(page, lines[0])).toBe(A);
});

test('numbers are dragged, written and gone through with the keyboard', async ({ page, desk }) => {
  const { lines } = await desk.note([A, B], -420, -200);
  const id = await desk.make('cells', {
    x: 0,
    y: -100,
    rows: [{ ref: lines[0] }, { ref: lines[1] }, { src: 'AB' }]
  });
  const matrix = desk.thing(id).getByRole('img');
  const [x, y] = await cell(matrix.nth(0), 2, 1);
  await page.mouse.dblclick(x, y);
  await expect(field(page)).toHaveAccessibleName('A, row 2, column 1: 3');
  await desk.drag([x, y], [x + 15, y]);
  expect(await written(page, lines[0])).toBe(A.replace('3', '5'));

  // typing replaces it, and Enter goes on below, then at the top of the next column
  await page.keyboard.type('1/2');
  await page.keyboard.press('Enter');
  expect(await written(page, lines[0])).toBe(A.replace('3', '\\frac{1}{2}'));
  await expect(field(page)).toHaveAccessibleName('A, row 1, column 2: −2');
  // sideways it goes on in the next matrix, up to those that nobody can write in
  await page.keyboard.press('ArrowRight');
  await expect(field(page)).toHaveAccessibleName('B, row 1, column 1: 0.5');
  await page.keyboard.type('9');
  await page.keyboard.press('Tab');
  await page.keyboard.type('8 7');
  await page.keyboard.press('Tab');
  expect(await written(page, lines[1])).toBe(B.replace('0.5&1&0', '9&8&7'));
  await expect(field(page)).toHaveAccessibleName('B, row 2, column 1: −1');
  await page.keyboard.press('ArrowUp');
  for (const _ of [1, 2, 3]) await page.keyboard.press('ArrowRight');
  await expect(field(page)).toHaveAccessibleName('Matrix, row 1, column 1: 11');
  await said(page).toBe('(AB)1,1=1⋅9+(−2)⋅(−1)=11');
  await page.keyboard.type('3');
  await expect(field(page)).toHaveAttribute('readonly', '');

  // what cannot be read stays where it is, and Escape gives it up
  await page.mouse.click(...(await cell(matrix.nth(0), 1, 1)));
  await page.keyboard.type('2+');
  await page.keyboard.press('Enter');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveAccessibleName('A, row 1, column 1: 1');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);

  for (const _ of [1, 2, 3, 4]) await page.keyboard.press('Control+z');
  expect(await written(page, lines[0])).toBe(A);
  expect(await written(page, lines[1])).toBe(B);
});

test('a new matrix is filled, takes what a program has printed, and gets larger', async ({ page, desk, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await desk.tool('More').click();
  await page.getByRole('menuitem', { name: 'Matrix' }).click();
  await page.mouse.click(500, 300);
  await expect(field(page)).toHaveAccessibleName('A, row 1, column 1: 1');
  await page.keyboard.type('2 1 0');
  await page.keyboard.press('Enter');
  const [{ id }] = await pictures(desk);
  const source = async () => (await desk.get<'cells'>(id)).rows[0].src;
  expect(await source()).toBe('A=\\begin{bmatrix}2&1&0\\\\0&1&0\\end{bmatrix}');

  await page.evaluate(() => navigator.clipboard.writeText('array([[5, 6],\n       [7, 8]])'));
  await page.keyboard.press('Control+v');
  expect(await source()).toBe('A=\\begin{bmatrix}2&1&0\\\\5&6&0\\\\7&8&0\\end{bmatrix}');
  await page.getByRole('button', { name: 'Add a column' }).click();
  expect(await source()).toBe('A=\\begin{bmatrix}2&1&0&0\\\\5&6&0&0\\\\7&8&0&0\\end{bmatrix}');

  const columns = page.getByRole('textbox', { name: 'Columns of A' });
  await columns.fill('2');
  await columns.press('Enter');
  expect(await source()).toBe('A=\\begin{bmatrix}2&1\\\\5&6\\\\7&8\\end{bmatrix}');
  await page.getByRole('button', { name: 'Copy the numbers' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.split(/\r?\n/)).toEqual(['2\t1', '5\t6', '7\t8']);

  // a second one is called something else
  await desk.tool('More').click();
  await page.getByRole('menuitem', { name: 'Matrix' }).click();
  await page.mouse.click(500, 600);
  await expect.poll(async () => (await pictures(desk)).at(-1)!.rows[0].src).toMatch(/^B=/);
});

test('what runs over two quantities is a picture with numbers along its sides', async ({ page, desk }) => {
  const { lines } = await desk.note(['i=1\\to12', 'j=1\\to12', 'ij', 'ij\\bmod5=0', 'x=-3\\to3', '\\sin(x)'], -560, -200);
  for (const k of [2, 3]) {
    await desk.line(lines[k]).hover();
    await page.getByRole('button', { name: 'As coloured cells' }).click();
    await desk.still();
  }
  const [{ id }] = await pictures(desk);
  const matrix = desk.thing(id).getByRole('img');
  await desk.select();
  await page.mouse.move(...(await cell(matrix.nth(0), 5, 3)));
  await said(page).toBe('i=5j=3ij=15');
  await page.mouse.move(...(await cell(matrix.nth(1), 5, 3)));
  await said(page).toBe('i=5j=3ijmod5=0istrue');

  // a hundred numbers would make all the others tiny, so they get a picture of their own
  await desk.line(lines[5]).hover();
  await page.getByRole('button', { name: 'As coloured cells' }).click();
  expect(await pictures(desk)).toHaveLength(2);
});

test('it is as large as what is in it, and a corner makes everything larger', async ({ page, desk }) => {
  const id = await desk.make('cells', { x: -200, y: -150, rows: [A] });
  await desk.select(id);
  const { x, y, w, h } = await desk.place(id);
  await desk.drag([x + w, y + h], [x + 2 * w, y + 2 * h]);
  const larger = await desk.get<'cells'>(id);
  expect(larger.zoom).toBeCloseTo(2, 1);
  expect(larger.w).toBeCloseTo(2 * w, -1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await desk.get<'cells'>(id)).w).toBeCloseTo(w, 0);
  expect((await desk.get<'cells'>(id)).zoom).toBe(1);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

  test('a tap asks where a number comes from, and the next ones go inside and write', async ({ page, desk }) => {
    const { lines } = await desk.note([A, B], -420, -200);
    const id = await desk.make('cells', {
      x: 0,
      y: -100,
      rows: [{ ref: lines[0] }, { ref: lines[1] }, { src: 'C=AB' }]
    });
    const matrix = desk.thing(id).getByRole('img');
    const tap = async (k: number, r: number, c: number) => {
      await page.touchscreen.tap(...(await cell(matrix.nth(k), r, c)));
      // slower than a double tap
      await page.waitForTimeout(450);
    };
    await tap(2, 1, 2);
    expect(await desk.selected()).toEqual([id]);
    await said(page).toBe('C1,2=1⋅1+(−2)⋅2=−3');
    await tap(2, 2, 2);
    await expect(field(page)).toHaveAccessibleName('C, row 2, column 2: 11');
    // nobody wants the keys on the screen for only looking at a number
    await tap(0, 2, 1);
    await expect(field(page)).toHaveAttribute('readonly', '');
    await tap(0, 2, 1);
    await expect(field(page)).not.toHaveAttribute('readonly', '');
    await page.keyboard.type('7');
    await page.keyboard.press('Enter');
    expect(await written(page, lines[0])).toBe(A.replace('3', '7'));
  });
});
