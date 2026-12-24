import type { Page } from '@playwright/test';
import { expect, fingers, test, type At, type Desk } from './desk';

/** Networks: watching them learn, changing their numbers by hand, and asking them from a note. */

/** Where neuron `j` of layer `l` is on the screen, or a part of the picture beside them. */
const at = (desk: Desk, id: string, l: number | 'picture', j = 0.5): Promise<At> =>
  desk.page.evaluate(
    ({ id, l, j }) => {
      const { board, layoutOf } = window.playground;
      const net = board.get(id);
      if (net?.type !== 'net') throw new Error('This is no network.');
      const button = matchMedia('(pointer: coarse)').matches ? 44 : 32;
      const { spots, picture } = layoutOf(net, net.layers, button);
      const spot =
        l === 'picture' ? { x: picture.x + j * picture.w, y: picture.y + picture.h / 2 } : spots[l][j];
      const { x, y } = board.camera.toScreen({ x: net.x + spot.x, y: net.y + spot.y });
      return [x, y] as const;
    },
    { id, l, j }
  );

/** The middle of the line between two neurons, where nothing else is. */
async function wire(desk: Desk, id: string, l: number, i: number, j: number): Promise<At> {
  const [a, b] = [await at(desk, id, l - 1, i), await at(desk, id, l, j)];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

const net = (desk: Desk, id: string) => desk.get<'net'>(id);
const total = async (desk: Desk, id: string): Promise<number> =>
  (await net(desk, id)).params.reduce((a, b) => a + b, 0);

const said = async (page: Page): Promise<string> =>
  (await page.locator('.bubble').innerText()).replace(/[\s​]+/g, '');

/** What a line of a note answers. */
const answer = (page: Page, line: string): Promise<unknown> =>
  page.evaluate((line) => window.playground.live.read(line).parts[0]?.value, line);

test('it learns while one watches, and a note about it follows', async ({ page, desk }) => {
  await desk.tool('More').click();
  await page.getByRole('menuitem', { name: 'Neural network' }).click();
  await page.mouse.click(420, 260);
  const [{ id }] = await desk.objects();
  const { lines } = await desk.note(['N\\left(0,0\\right)', 'N\\left(2.4,0\\right)'], -560, 200);

  const thing = desk.thing(id);
  await thing.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => answer(page, lines[0])).toBeGreaterThan(0.6);
  await expect.poll(() => answer(page, lines[1])).toBeLessThan(-0.6);
  // changing how it learns does not stop it
  await page.getByRole('radio', { name: 'Adam' }).click();
  const { step } = await net(desk, id);
  await expect.poll(async () => (await net(desk, id)).step).toBeGreaterThan(step + 20);
  await thing.getByRole('button', { name: 'Pause' }).click();
  await expect(thing).toContainText(/loss 0\.\d+/);

  // from play to pause is one step
  await desk.select();
  const all = (await net(desk, id)).step;
  await thing.getByRole('button', { name: 'One step' }).click();
  expect((await net(desk, id)).step).toBe(all + 1);
  await page.keyboard.press('Control+z');
  expect((await net(desk, id)).step).toBe(all);
  await thing.getByRole('button', { name: 'Start over with new weights' }).click();
  await expect(thing).toContainText('0 steps');
});

test('a weight is dragged up and down, and the network stays where it is', async ({ page, desk }) => {
  const id = await desk.make('net', { x: -260, y: -170 });
  const { x, y } = await net(desk, id);
  const before = await total(desk, id);

  const [a, b] = await wire(desk, id, 1, 0, 0);
  await page.mouse.move(a, b);
  await expect.poll(() => said(page)).toMatch(/^itsweight=−?\d/);
  await desk.drag([a, b], [a, b - 50]);
  expect(await total(desk, id)).toBeCloseTo(before + 1, 1);
  const [c, d] = await at(desk, id, 1, 2);
  await desk.drag([c, d], [c, d + 100]);
  expect(await total(desk, id)).toBeCloseTo(before - 1, 1);
  expect(await net(desk, id)).toMatchObject({ x, y });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await total(desk, id)).toBeCloseTo(before, 9);

  // everything else is a hold on the whole of it
  const [p, q] = await at(desk, id, 'picture');
  await desk.drag([p, q], [p + 40, q + 30]);
  expect(await net(desk, id)).toMatchObject({ x: x + 40, y: y + 30 });
  expect(await total(desk, id)).toBeCloseTo(before, 9);

  // with the space bar down, the board moves and nothing on it
  await desk.select();
  const [e, f] = await wire(desk, id, 1, 0, 0);
  await page.keyboard.down('Space');
  await desk.drag([e, f], [e + 60, f - 60]);
  await page.keyboard.up('Space');
  expect(await wire(desk, id, 1, 0, 0)).toEqual([e + 60, f - 60]);
  expect(await total(desk, id)).toBeCloseTo(before, 9);
});

test('pointing at the picture feeds it through, and a click on a neuron shows what that one sees', async ({
  page,
  desk
}) => {
  const id = await desk.make('net', { x: -260, y: -170 });
  const { lines } = await desk.note(['N\\left(0,0\\right)'], -560, 200);
  await page.mouse.move(...(await at(desk, id, 'picture')));
  await expect.poll(() => said(page)).toMatch(/^x=0y=0N=/);
  const value = Number((await answer(page, lines[0])) as number);
  expect(await said(page)).toBe(`x=0y=0N=${String(Number(value.toFixed(3))).replace('-', '−')}`);

  await page.mouse.click(...(await at(desk, id, 1, 1)));
  await expect(desk.thing(id)).toContainText('what this neuron sees');
  await page.mouse.move(...(await at(desk, id, 'picture')));
  await expect.poll(() => said(page)).toMatch(/^x=0y=0itsays=/);
});

test('it imitates a function from a note, also when the note is gone', async ({ page, desk }) => {
  const note = await desk.note(['f\\left(x\\right)=\\sin\\left(2x\\right)', 'N\\left(0.8\\right)'], -600, -160);
  const id = await desk.make('net', { x: -200, y: -170, adam: true, rate: 0.03 });
  await desk.select(id);
  const thing = desk.thing(id);
  await page.getByRole('radio', { name: /f/ }).last().click();
  expect((await net(desk, id)).layers[0]).toBe(1);
  await thing.getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => Math.abs(((await answer(page, note.lines[1])) as number) - Math.sin(1.6))).toBeLessThan(0.15);
  await thing.getByRole('button', { name: 'Pause' }).click();

  await desk.select(note.id);
  await page.keyboard.press('Delete');
  await thing.getByRole('button', { name: 'Start over with new weights' }).click();
  await thing.getByRole('button', { name: 'One step' }).click();
  await expect(thing).toContainText('1 step');
  await expect(thing.getByRole('status')).toHaveCount(0);
});

test('every network has a name of its own, and only names that can be read', async ({ page, desk }) => {
  await desk.note(['g\\left(x\\right)=x^2'], -600, -160);
  const id = await desk.make('net', { x: -260, y: -170 });
  await desk.select(id);
  const field = page.getByRole('textbox', { name: 'Name' });
  const alert = page.getByRole('alert');
  for (const [name, why] of [
    ['g', 'There already is another g here.'],
    ['sin', 'sin already means something else.'],
    ['N 2', 'A name is made of letters, with an index if you like: N, or N_2.']
  ]) {
    await field.fill(name);
    await field.press('Enter');
    await expect(alert).toHaveText(why);
    expect((await net(desk, id)).name).toBe('N');
  }
  await field.fill('net_1');
  await field.press('Enter');
  await expect(alert).toHaveCount(0);
  expect((await net(desk, id)).name).toBe('net_1');

  // a copy is another network, unless what calls it by its name is copied along
  await desk.select(id);
  await page.keyboard.press('Control+d');
  const nets = (await desk.objects()).filter((o) => o.type === 'net');
  expect(nets.map((o) => o.name)).toEqual(['net_1', 'net_2']);
});

test('while it learns, an earlier moment can be looked at', async ({ page, desk }) => {
  const id = await desk.make('net', { x: -260, y: -170 });
  await desk.thing(id).getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => (await net(desk, id)).step).toBeGreaterThan(30);
  await page.evaluate(() => window.playground.board.travel(0));
  expect(await desk.objects()).toEqual([]);
  await page.evaluate(() => window.playground.board.travel(null));
  // what it had learned by then is there
  const { step } = await net(desk, id);
  expect(step).toBeGreaterThan(30);
  await expect(desk.thing(id).getByRole('button', { name: 'Play' })).toBeVisible();
  await page.keyboard.press('Control+z');
  expect((await net(desk, id)).step).toBe(0);
});

test.describe('with fingers', () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });

  test('its numbers are safe from a finger that means the board', async ({ page, desk }) => {
    const id = await desk.make('net', { x: -400, y: -170 });
    const cdp = await page.context().newCDPSession(page);
    const swipe = async ([x, y]: At, dx: number, dy: number) => {
      await fingers(cdp, 'touchStart', [[x, y]]);
      for (let i = 1; i <= 5; i++) await fingers(cdp, 'touchMove', [[x + (dx * i) / 5, y + (dy * i) / 5]]);
      await fingers(cdp, 'touchEnd', []);
    };
    const before = await total(desk, id);
    await swipe(await wire(desk, id, 1, 0, 0), 0, -50);
    expect(await total(desk, id)).toBeCloseTo(before, 9);

    // it is selected now, so the next one changes the weight
    expect(await desk.selected()).toEqual([id]);
    const { x, y } = await net(desk, id);
    await swipe(await wire(desk, id, 1, 0, 0), 0, -50);
    expect(await total(desk, id)).toBeCloseTo(before + 1, 1);
    expect(await net(desk, id)).toMatchObject({ x, y });

    // two fingers zoom the board, whatever is under them
    const now = await total(desk, id);
    const [a, b] = await wire(desk, id, 1, 0, 0);
    await fingers(cdp, 'touchStart', [[a, b]]);
    await fingers(cdp, 'touchStart', [[a, b], [a + 200, b]]);
    for (let i = 1; i <= 5; i++) {
      await fingers(cdp, 'touchMove', [[a - i * 8, b], [a + 200 + i * 8, b]]);
    }
    await fingers(cdp, 'touchEnd', []);
    expect(await page.evaluate(() => window.playground.board.camera.z)).toBeGreaterThan(1.2);
    expect(await total(desk, id)).toBeCloseTo(now, 9);

    // gone into with a second tap, the picture answers wherever the finger is
    await desk.still();
    const [p, q] = await at(desk, id, 'picture', 0.4);
    await page.touchscreen.tap(p, q);
    expect(await page.evaluate(() => window.playground.board.inside)).toBe(id);
    await fingers(cdp, 'touchStart', [[p, q]]);
    await fingers(cdp, 'touchMove', [[p + 30, q]]);
    const first = await said(page);
    await fingers(cdp, 'touchMove', [[p + 60, q + 20]]);
    await expect.poll(() => said(page)).not.toBe(first);
    await fingers(cdp, 'touchEnd', []);
    expect(await net(desk, id)).toMatchObject({ x, y });
  });
});
