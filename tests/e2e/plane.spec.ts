import { expect, fingers, test, type At } from './desk';

/** Planes, as somebody meets them who has written a line and wants to see it. */

test('a line is seen on a plane with one click, and the plane follows what is written', async ({
  page,
  desk
}) => {
  const { lines } = await desk.note(['f(x)=x^2', 'a=2'], -400, -200);
  await desk.line(lines[0]).hover();
  await page.getByRole('button', { name: 'On a plane' }).click();
  const plane = (await desk.objects()).find((o) => o.type === 'plane')!;
  expect(plane).toMatchObject({ rows: [{ ref: lines[0] }] });

  // next to the note, and where it can be seen
  const [note, box] = [await desk.place((await desk.objects())[0].id), await desk.place(plane.id)];
  expect(box.x).toBeGreaterThan(note.x + note.w);
  expect(box.x + box.w).toBeLessThan(1440);

  // pointing at the curve says where that is
  const read = async (u: number, v: number) => {
    const { x, y } = await desk.onPlane(plane.id, u, v);
    await page.mouse.move(x, y);
    return page.locator('[data-type="plane"] .bubble');
  };
  await expect(await read(2, 4)).toContainText('4');
  await page.evaluate((id) => {
    const { board, live } = window.playground;
    const note = board.objects.get(live.whereIs(id)!)!;
    if (note.type !== 'note') return;
    const doc = JSON.parse(JSON.stringify(note.doc).replace('x^2', 'x^3'));
    board.update(note.id, { doc }, 'Write');
  }, lines[0]);
  await expect(await read(1, 1.02)).toContainText('1');
  await expect(await read(1.5, 3.375)).toContainText('3.375');
});

test('gone into, a plane is moved and zoomed, and one undo takes the looking around back', async ({
  page,
  desk
}) => {
  const id = await desk.make('plane', { x: -300, y: -200, w: 500, h: 360, rows: ['y=\\sin(x)'] });
  const view = async () => (await desk.get<'plane'>(id)).view;
  const zoom = () => page.evaluate(() => window.playground.board.camera.now);
  const [camera, before] = [await zoom(), await view()];
  const at = await desk.onPlane(id, 3, 2.5);

  await page.mouse.dblclick(at.x, at.y);
  await desk.drag([at.x, at.y], [at.x - 100, at.y]);
  const moved = await view();
  // ten units are 500 px wide
  expect(moved.x0 - before.x0).toBeCloseTo(2, 5);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await view()).x1 - (await view()).x0).toBeLessThan(8);
  // all of that was for the plane, and the board has not moved
  expect(await zoom()).toEqual(camera);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+z');
  expect(await view()).toEqual(before);
});

test('planes that share their scale keep it, whatever is done to one of them', async ({ page, desk }) => {
  const a = await desk.make('plane', { x: -500, y: -200, w: 300, h: 240, rows: ['x^2+y^2=4'] });
  const b = await desk.make('plane', { x: -100, y: -200, w: 200, h: 200, rows: ['x^2+y^2=1'] });
  const unit = async (id: string) => {
    const [from, to] = [await desk.onPlane(id, 0, 0), await desk.onPlane(id, 1, 1)];
    return [to.x - from.x, from.y - to.y];
  };
  await desk.select(a, b);
  const same = page.getByRole('button', { name: 'Same scale' });
  await expect(same).toHaveAttribute('aria-pressed', 'false');
  await same.click();
  await expect(same).toHaveAttribute('aria-pressed', 'true');
  const [first] = await unit(a);
  for (const u of await unit(b)) expect(u).toBeCloseTo(first, 6);

  // larger by its corner: it shows more, and the circle on it stays as large as it was
  await page.keyboard.press('Escape');
  await desk.select(b);
  const { x, y, w, h } = await desk.place(b);
  await desk.drag([x + w + 3, y + h + 3], [x + w + 83, y + h + 43], ['Alt']);
  expect((await desk.get(b)).w).toBeCloseTo(280, 0);
  for (const u of await unit(b)) expect(u).toBeCloseTo(first, 6);
  for (const u of await unit(a)) expect(u).toBeCloseTo(first, 6);
});

test('a line that joins a plane is seen on it, and the planes tied to it follow', async ({ page, desk }) => {
  const { lines } = await desk.note(['P=(1,2)', 'f(x)=10+\\sin(x)'], -680, -200);
  const see = async (line: string) => {
    await desk.line(line).hover();
    await page.getByRole('button', { name: 'On a plane' }).click();
  };
  await see(lines[0]);
  const plane = (await desk.objects()).find((o) => o.type === 'plane')!.id;
  // a unit is as long on both of its axes: that is what a point wants
  expect(await desk.get(plane)).toMatchObject({ even: true });
  const other = await desk.make('plane', { x: 200, y: -200, w: 200, h: 200, rows: ['x^2+y^2=1'] });
  await desk.select(plane, other);
  await page.getByRole('button', { name: 'Same scale' }).click();
  await page.keyboard.press('Escape');

  await see(lines[1]);
  expect((await desk.get<'plane'>(plane)).rows).toHaveLength(2);
  const box = await desk.place(plane);
  for (const [u, v] of [[0, 10], [1.57, 11], [-1.57, 9], [1, 2]] as const) {
    const { x, y } = await desk.onPlane(plane, u, v);
    expect(x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h, `(${u}, ${v})`).toBe(true);
  }
  const unit = async (id: string) => (await desk.onPlane(id, 1, 0)).x - (await desk.onPlane(id, 0, 0)).x;
  expect(await unit(other)).toBeCloseTo(await unit(plane), 6);
  // and all of that is one step
  await page.keyboard.press('Control+z');
  expect((await desk.get<'plane'>(plane)).rows).toHaveLength(1);
  expect(await unit(other)).toBeCloseTo(await unit(plane), 6);
});

test('its panel stands where it does not cover it, and writes on it', async ({ page, desk }) => {
  const left = await desk.make('plane', { x: -600, y: -200, w: 300, h: 240, rows: [] });
  const right = await desk.make('plane', { x: 360, y: -200, w: 300, h: 240, rows: [] });
  const panel = page.getByRole('complementary', { name: 'Plane' });
  await desk.select(right);
  await expect(panel).toBeVisible();
  // it slides in
  await expect.poll(async () => (await panel.boundingBox())!.x).toBeCloseTo(14, 0);
  await desk.select(left);
  await expect.poll(async () => (await panel.boundingBox())!.x).toBeGreaterThan(1000);

  await page.keyboard.type('y=x/2');
  await page.keyboard.press('Enter');
  await page.keyboard.type('P=(1,2)');
  await expect(panel.locator('[data-line]')).toHaveCount(3);
  const { rows } = await desk.get<'plane'>(left);
  expect(rows.map((row) => row.src)).toEqual(['y=\\frac{x}{2}', 'P=\\left(1,2\\right)']);
  expect(rows[0].color).not.toBe(rows[1].color);
  await expect(page.locator(`[data-object="${left}"] .label`)).toHaveCount(2);
});

test('its panel says why something cannot be seen, and shows what is only out of sight', async ({ page, desk }) => {
  const rows = ['x^2', '10+\\sin(x)', '\\sqrt{-1-x^2}', 'x^2+y^2=-1', '(x-y)^2=0', '(1,2,3)'];
  const id = await desk.make('plane', { x: -200, y: -200, w: 400, h: 320, rows, view: { x0: -5, x1: 5, y0: -4, y1: 4 } });
  await desk.select(id);
  const panel = page.getByRole('complementary', { name: 'Plane' });
  /** What is said about each of the rows. */
  const said = () =>
    panel.locator('li:has([data-line])').evaluateAll((all) => all.map((li) => li.querySelector('p')?.innerText.replace(/\s+/g, ' ').trim() ?? ''));
  const others = ['Undefined everywhere here.', 'No solutions found.', '', 'Seen from above: its third coordinate is not shown.'];
  await expect.poll(async () => (await said()).slice(0, 6)).toEqual(['', 'Out of sight. Show', ...others]);

  const before = await desk.get<'plane'>(id);
  await panel.getByRole('button', { name: 'Show' }).click();
  await expect.poll(async () => (await said()).slice(0, 6)).toEqual(['', '', ...others]);
  expect((await desk.get<'plane'>(id)).view.y1).toBeGreaterThan(11);
  await page.keyboard.press('Control+z');
  expect((await desk.get<'plane'>(id)).view).toEqual(before.view);
  await expect.poll(async () => (await said())[1]).toBe('Out of sight. Show');
});

test('taken out of its idea, a plane says where its names have a value', async ({ page, desk }) => {
  await page.evaluate(() => {
    const idea = { type: 'idea', title: 'Growth', mood: 'none', color: 'ink', x: -660, y: -300, w: 700, h: 560 };
    window.playground.board.add(idea as never, { select: false });
  });
  await desk.note(['f(x)=x^2'], -620, -220);
  const view = { x0: -4, x1: 4, y0: -3, y1: 3 };
  const id = await desk.make('plane', { x: -340, y: -200, w: 340, h: 260, rows: ['y=f(x)+1'], view });
  const panel = page.getByRole('complementary', { name: 'Plane' });
  const about = panel.getByText(/has a value only in/);
  await desk.select(id);
  await expect(panel).toBeVisible();

  const { x, y, w, h } = await desk.place(id);
  await desk.drag([x + w / 2, y + h * 0.9], [x + w / 2 + 420, y + h * 0.9]);
  await expect(about).toContainText('has a value only in “Growth”');
  // what is said there can be had here as well
  await panel.locator('.offer').click();
  await expect(about).toHaveCount(0);
  const { rows, idea } = await desk.get<'plane'>(id);
  expect(rows.map(({ src }) => src)).toEqual(['f\\left(x\\right)=x^{2}', 'y=f(x)+1']);
  expect(idea).toBeNull();
});

test('a point whose numbers are written somewhere is dragged there', async ({ page, desk }) => {
  const { lines } = await desk.note(['P=(1,2)'], -600, -200);
  const id = await desk.make('plane', { x: -300, y: -200, w: 400, h: 400, rows: [{ src: 'P', ref: lines[0] }] });
  const from = await desk.onPlane(id, 1, 2);
  const to = await desk.onPlane(id, 3, -1);
  await desk.drag([from.x, from.y], [to.x, to.y]);
  await expect(desk.line(lines[0])).toContainText('3');
  const [note] = await desk.objects();
  expect(JSON.stringify(note)).toContain('P=(3,-1)');
  await page.keyboard.press('Control+z');
  expect(JSON.stringify((await desk.objects())[0])).toContain('P=(1,2)');
});

test('what a line has beside it is not covered by a plane', async ({ page, desk }) => {
  const { lines } = await desk.note(['a=2'], -500, -200);
  await desk.make('plane', { x: -420, y: -260, w: 300, h: 240, rows: ['y=a x'] });
  await desk.line(lines[0]).hover({ position: { x: 5, y: 10 } });
  const slider = page.getByRole('slider');
  const { x, y, width, height } = (await slider.boundingBox())!;
  const onTop = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('[role="slider"]') !== null,
    [x + width / 2, y + height / 2]
  );
  expect(onTop).toBe(true);
});

test('a circle around a plane does not come between the plane and the pointer', async ({ page, desk }) => {
  const id = await desk.make('plane', { x: -300, y: -200, w: 400, h: 300, rows: ['y=1'] });
  await page.evaluate(() => {
    const { board } = window.playground;
    board.add({ type: 'shape', kind: 'ellipse', x: -320, y: -220, w: 440, h: 340, color: 'red', size: 3, fill: false, dash: false, flip: [false, false] } as never);
  });
  const { x, y } = await desk.onPlane(id, 1, 1);
  await page.mouse.move(x, y);
  await expect(page.locator('[data-type="plane"] .bubble')).toBeVisible();
});

test.describe('with fingers', () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });

  test('gone into with two taps, a plane has all fingers to itself', async ({ page, context, desk }) => {
    const id = await desk.make('plane', { x: -250, y: -200, w: 500, h: 360, rows: ['y=x^2'] });
    const cdp = await context.newCDPSession(page);
    const camera = () => page.evaluate(() => window.playground.board.camera.now);
    const view = async () => (await desk.get<'plane'>(id)).view;
    const { x, y } = await desk.onPlane(id, -3, -2);
    for (let i = 0; i < 2; i++) {
      await fingers(cdp, 'touchStart', [[x, y]]);
      await fingers(cdp, 'touchEnd', []);
    }
    expect(await page.evaluate(() => window.playground.board.inside)).toBe(id);
    const [place, before] = [await camera(), await view()];

    // one finger moves the paper of the plane
    await fingers(cdp, 'touchStart', [[x, y]]);
    for (let i = 1; i <= 5; i++) await fingers(cdp, 'touchMove', [[x + 10 * i, y]]);
    await fingers(cdp, 'touchEnd', []);
    const moved = await view();
    expect(moved.x0).toBeCloseTo(before.x0 - 1, 1);

    // two make it larger, whether the first of them came down on a line or next to it
    const { x: left, y: top, h } = await desk.place(id);
    for (const at of [await desk.onPlane(id, 1, 1), { x: left + 150, y: top + h / 2 }]) {
      const from = await view();
      await fingers(cdp, 'touchStart', [[at.x, at.y]]);
      await fingers(cdp, 'touchStart', [[at.x, at.y], [at.x + 80, at.y]]);
      for (let i = 1; i <= 5; i++) {
        await fingers(cdp, 'touchMove', [[at.x - 8 * i, at.y], [at.x + 80 + 8 * i, at.y]]);
      }
      await fingers(cdp, 'touchEnd', []);
      const now = await view();
      expect((from.x1 - from.x0) / (now.x1 - now.x0)).toBeCloseTo(2, 1);
    }
    // and nothing of that reached the board
    expect(await camera()).toEqual(place);
  });

  test('a pinch that begins on a number zooms the board and leaves the number alone', async ({
    page,
    context,
    desk
  }) => {
    const { lines } = await desk.note(['a=25', 'b=a+1'], -300, -100);
    const cdp = await context.newCDPSession(page);
    const zoom = () => page.evaluate(() => window.playground.board.camera.z);
    const { x, y, width, height } = (await desk.line(lines[0]).locator('[data-mark]').boundingBox())!;
    const at: At = [x + width / 2, y + height / 2];
    await fingers(cdp, 'touchStart', [at]);
    await fingers(cdp, 'touchStart', [at, [at[0] + 100, at[1] + 60]]);
    for (let i = 1; i <= 6; i++) {
      await fingers(cdp, 'touchMove', [[at[0] - 10 * i, at[1]], [at[0] + 100 + 10 * i, at[1] + 60]]);
    }
    await fingers(cdp, 'touchEnd', []);
    expect(await zoom()).toBeGreaterThan(1.5);
    await expect(desk.line(lines[1])).toContainText('26');

    // with one finger it is the number that moves, and a second one does not disturb that
    const mark = (await desk.line(lines[0]).locator('[data-mark]').boundingBox())!;
    const [mx, my] = [mark.x + mark.width / 2, mark.y + mark.height / 2];
    const before = await zoom();
    await fingers(cdp, 'touchStart', [[mx, my]]);
    for (let i = 1; i <= 4; i++) await fingers(cdp, 'touchMove', [[mx + 6 * i, my]]);
    await fingers(cdp, 'touchStart', [[mx + 24, my], [mx + 300, my + 200]]);
    await fingers(cdp, 'touchMove', [[mx + 30, my], [mx + 340, my + 240]]);
    await fingers(cdp, 'touchEnd', []);
    expect(await zoom()).toBe(before);
    await expect(desk.line(lines[1])).toContainText('31');
  });
});
