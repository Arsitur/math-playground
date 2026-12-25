import type { Page } from '@playwright/test';
import { expect, test, type Desk } from './desk';

/** So many terms take about a second. */
const TERMS = 2_000_000;
/** What is said about it. */
function sumOf(a: number): string {
  let sum = 0;
  for (let k = 1; k <= TERMS; k++) sum += 1 / k ** a;
  return `= ${Number(sum.toPrecision(6))}`;
}

/** Takes hold of the only number in a line, and moves it to the right by so many pixels. */
async function pull(page: Page, desk: Desk, line: string, by: number): Promise<void> {
  const { x, y, width, height } = (await desk.line(line).locator('[data-mark]').boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + by, y + height / 2, { steps: 6 });
}

test('a line that takes long leaves the others alone, and shows what was there until it comes', async ({
  page,
  desk
}) => {
  const { lines } = await desk.note(['a=2', `S=\\sum_{k=1}^{${TERMS}}\\frac{1}{k^{a}}`, 'q=10a'], 200, 200);
  const [a, sum, quick] = lines;
  const answer = (id: string) => desk.line(id).locator('.reading');
  await expect(answer(quick)).toHaveText('= 20');
  await expect(answer(sum)).toHaveText(sumOf(2));

  await pull(page, desk, a, 12);
  // everything else is new already
  await expect(answer(quick)).not.toHaveText('= 20');
  await expect(answer(sum)).toHaveClass(/old/);
  await expect(answer(sum)).toHaveText(sumOf(2));
  await page.mouse.up();
  const now = await page.evaluate((id) => window.playground.live.read(id).parts[0].value as number, a);
  expect(now).not.toBe(2);
  await expect(answer(sum)).toHaveText(sumOf(now));
  await expect(answer(sum)).not.toHaveClass(/old/);
});

test('a table and number lines follow it later on', async ({ page, desk }) => {
  /** Which things have shown something from before, even if only for a moment. */
  const old = await page.evaluateHandle(() => {
    const seen = new Set<string>();
    const look = () => {
      for (const { dataset } of document.querySelectorAll<HTMLElement>('[data-object]:has(.old)')) seen.add(dataset.type!);
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributeFilter: ['class'] });
    return seen;
  });
  const { lines } = await desk.note(['a=2', `V(x)=\\sum_{k=1}^{${TERMS}}\\frac{1}{k^{a x}}`], -600, -200);
  const row = { src: 'V(x)', ref: lines[1] };
  const table = desk.thing(await desk.make('table', { x: 0, y: -300, name: 'x', values: [1, 2, 3, 4], rows: [row] }));
  const maps = desk.thing(
    await desk.make('maps', { x: 0, y: 0, w: 500, h: 220, name: 'x', range: [0, 4], at: 1, mode: 'point', rows: [row] })
  );
  const cell = (i: number) => table.locator('tbody tr').nth(i).locator('td').last();
  await expect(cell(0)).toHaveText(sumOf(2).slice(2), { timeout: 15_000 });
  await expect(cell(3)).toHaveText(sumOf(8).slice(2));
  await expect(maps).toContainText(sumOf(2).slice(0, 6));
  await expect(page.locator('.old')).toHaveCount(0);

  await old.evaluate((seen) => seen.clear());
  await pull(page, desk, lines[0], 12);
  await expect.poll(() => old.evaluate((seen) => [...seen].sort())).toEqual(['maps', 'table']);
  await page.mouse.up();
  await expect(page.locator('.old')).toHaveCount(0, { timeout: 15_000 });
  const a = await page.evaluate((id) => window.playground.live.read(id).parts[0].value as number, lines[0]);
  expect(a).not.toBe(2);
  await expect(cell(0)).toHaveText(sumOf(a).slice(2));
  await expect(cell(3)).toHaveText(sumOf(4 * a).slice(2));
  await expect(maps).toContainText(sumOf(a).slice(0, 6));
});

test('a drawing that takes long is there roughly at first, and the board goes on', async ({ page, desk }) => {
  /** On how much of a plane something in blue can be seen, from left to right. */
  const covered = (id: string) =>
    page.evaluate((id) => {
      const canvas = document.querySelector<HTMLCanvasElement>(`[data-object="${id}"] canvas`)!;
      const { width, height } = canvas;
      const copy = Object.assign(document.createElement('canvas'), { width, height });
      const ctx = copy.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(canvas, 0, 0);
      const { data } = ctx.getImageData(0, 0, width, height);
      const isBlue = (at: number) => data[at + 3] > 100 && data[at + 2] > data[at] + 60;
      let count = 0;
      for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
          if (!isBlue(4 * (y * width + x))) continue;
          count++;
          break;
        }
      }
      return count / width;
    }, id);

  const slow = { src: 'y=\\sum_{k=1}^{50000}\\frac{\\sin(k x)}{k^2}', color: 'blue' as const };
  const view = { x0: -5, x1: 5, y0: -2, y1: 2 };
  const plane = await desk.make('plane', { x: -500, y: -200, w: 480, h: 320, rows: [slow], view });
  const drawing = desk.thing(plane).getByText('Drawing…');
  await expect(drawing).toBeVisible();
  await expect.poll(() => covered(plane)).toBeGreaterThan(0.95);
  await expect(drawing).toBeVisible();
  // something else is written meanwhile, and answered at once
  const { lines } = await desk.note(['6\\cdot 7'], 200, -200);
  await expect(desk.line(lines[0]).locator('.reading')).toHaveText('= 42');
  await expect(drawing).toBeVisible();
  await expect(drawing).toBeHidden({ timeout: 40_000 });
  expect(await covered(plane)).toBeGreaterThan(0.95);
  await expect(desk.thing(plane).getByText(/Drawn|Too slow/)).toHaveCount(0);
});

test('and so is one in space', async ({ page, desk }) => {
  const slow = 'z=\\sum_{k=1}^{4000}\\frac{\\sin(k x y)}{k^2}';
  const range = { x: [-2, 2], y: [-2, 2], z: [-2, 2] } as const;
  const id = await desk.make('space', { x: -300, y: -260, w: 520, h: 440, rows: [slow], range: range as never });
  const space = desk.thing(id);
  const drawing = space.getByText('Drawing…');
  await expect(drawing).toBeVisible();
  // it is turned while it is being drawn
  const { x, y, w, h } = await desk.place(id);
  await desk.select(id);
  await page.keyboard.press('Enter');
  const before = (await desk.get<'space'>(id)).eye;
  await desk.drag([x + w / 2, y + h / 2], [x + w / 2 + 120, y + h / 2]);
  expect((await desk.get<'space'>(id)).eye).not.toEqual(before);
  await expect(drawing).toBeHidden({ timeout: 40_000 });
  await expect(space.getByText(/Drawn|Too slow/)).toHaveCount(0);
});
