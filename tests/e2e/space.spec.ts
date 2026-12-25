import { expect, fingers, test, type At } from './desk';

/** Spaces: a surface one can turn in the hand, point at, and drag points in. */

const BOX = { x: -240, y: -200, w: 420, h: 360 };

test('a line with two inputs is seen in space, and what belongs to it joins it there', async ({ page, desk }) => {
  const { lines } = await desk.note(['L(x,y)=x^2+y^2', 'v=(1,2,3)', 'w=(1,1)'], -500, -200);
  const see = async (line: string) => {
    await desk.line(line).hover();
    await page.getByRole('button', { name: 'In space' }).click();
  };
  await see(lines[0]);
  const spaces = async () => (await desk.objects()).filter((o) => o.type === 'space');
  const [space] = await spaces();
  expect(space).toMatchObject({ names: ['x', 'y', 'L'], rows: [{ ref: lines[0] }] });
  const { range } = await desk.get<'space'>(space.id);
  expect(range.z[1]).toBeGreaterThan(17);
  await expect(desk.thing(space.id).locator('canvas')).toBeVisible();

  // on that floor, so it lies on the surface
  await see(lines[2]);
  expect(await spaces()).toHaveLength(1);
  expect((await desk.get<'space'>(space.id)).names).toEqual(['x', 'y', 'L']);
  // three numbers: now the third axis belongs to both
  await see(lines[1]);
  expect(await spaces()).toHaveLength(1);
  const joined = await desk.get<'space'>(space.id);
  expect(joined.names).toEqual(['x', 'y', 'z']);
  expect(joined.rows.map(({ ref }) => ref)).toEqual([lines[0], lines[2], lines[1]]);
});

test('its panel says why something cannot be seen, and shows what is only out of sight', async ({ page, desk }) => {
  const rows = ['x^2+y^2', '(9,9,9)', '\\sqrt{-1-x^2-y^2}', 'x^2+y^2+z^2=-1', 'x^2+y^2+z^2=0', '(x+y+z)^2=0', '\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}'];
  const id = await desk.make('space', { ...BOX, rows });
  await desk.select(id);
  const panel = page.getByRole('complementary', { name: 'Space' });
  const said = () =>
    panel.locator('li:has([data-line])').evaluateAll((all) => all.map((li) => li.querySelector('p')?.innerText.replace(/\s+/g, ' ').trim() ?? ''));
  const others = [
    'Undefined everywhere here.',
    'No solutions found.',
    '',
    'Its two sides only touch, and that is not drawn in space.',
    'Only 3 by 3 matrices move space.'
  ];
  await expect.poll(async () => (await said()).slice(0, 7)).toEqual(['', 'Out of sight. Show', ...others]);
  await panel.getByRole('button', { name: 'Show' }).click();
  await expect.poll(async () => (await said()).slice(0, 7)).toEqual(['', '', ...others]);
  for (const [, high] of Object.values((await desk.get<'space'>(id)).range)) expect(high).toBeGreaterThanOrEqual(9);
});

test('from outside it is moved, from inside it is turned, and each is one step', async ({ page, desk }) => {
  const id = await desk.make('space', { ...BOX, rows: ['z=x^2-y^2'] });
  const eye = async () => (await desk.get<'space'>(id)).eye;
  const [before, { x, y, w, h }] = [await eye(), await desk.place(id)];
  const at: At = [x + w * 0.3, y + h * 0.8];

  await desk.drag(at, [at[0] + 60, at[1]]);
  expect((await desk.get(id)).x).toBeCloseTo(BOX.x + 60, 0);
  expect(await eye()).toEqual(before);
  await page.keyboard.press('Control+z');

  await page.mouse.dblclick(...at);
  await desk.drag(at, [at[0] + 90, at[1]]);
  const turned = await eye();
  // a quarter of the way across it is a bit more than a quarter of half a turn
  expect(before.theta - turned.theta).toBeCloseTo((90 / 360) * 1.15 * Math.PI, 3);
  expect(turned.phi).toBeCloseTo(before.phi, 6);
  expect((await desk.get(id)).x).toBeCloseTo(BOX.x, 0);

  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await eye()).zoom).toBeGreaterThan(1.3);
  await page.waitForTimeout(450);
  await page.keyboard.press('Control+z');
  expect(await eye()).toEqual(before);
  expect(await page.evaluate(() => window.playground.board.camera.z)).toBe(1);
});

test('pointing at a surface says where that is, and how steep it is there', async ({ page, desk }) => {
  const id = await desk.make('space', { ...BOX, rows: ['z=x^2+y^2'], range: { x: [-3, 3], y: [-3, 3], z: [0, 10] }, even: false });
  // on the side of the bowl that can be seen from here
  const at = await desk.inSpace(id, 1, -2, 5);
  await page.mouse.move(at.x, at.y);
  const bubble = desk.thing(id).locator('.bubble');
  await expect(bubble).toContainText('x = 1y = −2z = 5');
  await page.mouse.dblclick(at.x, at.y);
  await page.mouse.move(at.x + 1, at.y);
  await page.mouse.move(at.x, at.y);
  await expect(bubble).toContainText('slope along x = 2slope along y = −4');
});

test('a point is dragged over the floor and up and down, and its numbers follow', async ({ page, desk }) => {
  const { lines } = await desk.note(['p=(1,1,1)'], -600, 0);
  const id = await desk.make('space', { ...BOX, rows: [{ src: 'p', ref: lines[0] }], range: { x: [-3, 3], y: [-3, 3], z: [-3, 3] } });
  const src = async () => {
    const all = JSON.stringify(await desk.objects());
    return /p=\([^)]*\)/.exec(all)![0];
  };
  const [from, to] = [await desk.inSpace(id, 1, 1, 1), await desk.inSpace(id, -2, 2, 1)];
  await desk.drag([from.x, from.y], [to.x, to.y]);
  expect(await src()).toBe('p=(-2,2,1)');

  // on the thin line below it there is a grip for its height
  await page.mouse.move(to.x, to.y);
  const grip = desk.thing(id).getByRole('button', { name: /Height of the point/ });
  const box = (await grip.boundingBox())!;
  const middle: At = [box.x + box.width / 2, box.y + box.height / 2];
  const [low, high] = [await desk.inSpace(id, -2, 2, 1), await desk.inSpace(id, -2, 2, 2)];
  await desk.drag(middle, [middle[0] + high.x - low.x, middle[1] + high.y - low.y]);
  expect(await src()).toBe('p=(-2,2,2)');
  await page.keyboard.press('Control+z');
  expect(await src()).toBe('p=(-2,2,1)');
});

test('its panel turns it to a side, names its axes and shows all there is', async ({ page, desk }) => {
  const id = await desk.make('space', { ...BOX, rows: ['z=x+y'] });
  await desk.select(id);
  const panel = page.getByRole('complementary', { name: 'Space' });
  await panel.getByRole('button', { name: 'Above' }).click();
  await expect.poll(async () => (await desk.get<'space'>(id)).eye.phi).toBe(0);
  await expect.poll(async () => (await desk.get<'space'>(id)).eye.theta).toBeCloseTo(-Math.PI / 2, 9);

  const name = panel.getByRole('textbox', { name: 'Name of the axis up' });
  await name.fill('h');
  await name.press('Enter');
  // the equation is about z, which is no axis any more
  expect((await desk.get<'space'>(id)).names).toEqual(['x', 'y', 'h']);
  await page.keyboard.press('Control+z');
  expect((await desk.get<'space'>(id)).names).toEqual(['x', 'y', 'z']);

  await page.evaluate((id) => {
    window.playground.board.update(id, { range: { x: [5, 6], y: [5, 6], z: [0, 1] } } as never, 'Test');
  }, id);
  await panel.getByRole('button', { name: 'Fit' }).click();
  const { range } = await desk.get<'space'>(id);
  expect(range.x).toEqual([-3.5, 3.5]);
  expect(range.z[0]).toBeLessThan(-6);
});

test('what a matrix does to space can be played', async ({ page, desk }) => {
  const id = await desk.make('space', { ...BOX, rows: ['\\begin{bmatrix}1&0&1\\\\0&1&0\\\\0&1&1\\end{bmatrix}'] });
  const { x, y, w, h } = await desk.place(id);
  await page.mouse.move(x + w / 2, y + h / 2);
  const slider = desk.thing(id).getByRole('slider');
  await expect(slider).toHaveValue('1');
  await desk.thing(id).getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeLessThan(0.9);
  await expect(slider).toHaveValue('1', { timeout: 6000 });
});

test('without a graphics card it says so, and everything else goes on', async ({ page, context }) => {
  await context.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...more: unknown[]) {
      return kind.startsWith('webgl') ? null : (real as (...all: unknown[]) => unknown).call(this, kind, ...more);
    } as never;
  });
  await page.goto('/');
  await page.waitForFunction(() => window.playground?.board.loaded);
  await page.evaluate(() => {
    const { board, findKind, newRow } = window.playground;
    const rows = [newRow([], { src: 'z=x y' })];
    board.add(findKind('space')!.create!({ x: -200, y: -200 }, { rows } as never) as never);
  });
  await expect(page.getByText('This browser cannot draw in 3D.')).toBeVisible();
});

test.describe('with fingers', () => {
  test.use({ hasTouch: true, viewport: { width: 834, height: 1112 } });

  test('one turns it, two come closer, and a tap says what is there', async ({ page, context, desk }) => {
    const id = await desk.make('space', { ...BOX, rows: ['z=x^2+y^2'] });
    const cdp = await context.newCDPSession(page);
    const eye = async () => (await desk.get<'space'>(id)).eye;
    const first = await desk.place(id);
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(first.x + first.w / 2, first.y + first.h / 2);
    await expect.poll(() => page.evaluate(() => window.playground.board.inside)).toBe(id);

    // the board makes room, so that its panel does not cover it
    const panel = page.getByRole('complementary', { name: 'Space' });
    await expect
      .poll(async () => {
        const [{ x, w }, side] = [await desk.place(id), (await panel.boundingBox())!];
        return x + w <= side.x || x >= side.x + side.width;
      })
      .toBe(true);
    await page.waitForTimeout(300);

    const { x, y, w, h } = await desk.place(id);
    const at: At = [x + w / 2, y + h * 0.6];
    const before = await eye();
    await fingers(cdp, 'touchStart', [at]);
    for (let i = 1; i <= 5; i++) await fingers(cdp, 'touchMove', [[at[0] + 12 * i, at[1]]]);
    await fingers(cdp, 'touchEnd', []);
    const turned = await eye();
    expect(turned.theta).toBeLessThan(before.theta - 0.4);

    await fingers(cdp, 'touchStart', [[at[0] - 40, at[1]], [at[0] + 40, at[1]]]);
    for (let i = 1; i <= 5; i++) await fingers(cdp, 'touchMove', [[at[0] - 40 - 8 * i, at[1]], [at[0] + 40 + 8 * i, at[1]]]);
    await fingers(cdp, 'touchEnd', []);
    expect((await eye()).zoom).toBeCloseTo(2, 1);

    // the middle of the box is the lowest place of the bowl, and above it is its outside
    await page.touchscreen.tap(x + w / 2, y + h * 0.45);
    await expect(desk.thing(id).locator('.bubble')).toContainText('slope along x');
  });
});
