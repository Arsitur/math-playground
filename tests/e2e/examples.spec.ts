import type { Page } from '@playwright/test';
import { expect, test, type Desk } from './desk';

const address = (page: Page) => page.evaluate(() => location.hash);
const cards = (page: Page) => page.locator('.card');
/** What stands beside the name of an example in sandbox mode. */
const label = (page: Page) => page.getByRole('button', { name: 'Save copy' });

/** Waits until a board can be seen and used. */
async function shows(page: Page, name: string): Promise<void> {
  await expect(page).toHaveTitle(`${name} – Math playground`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('an example stays in sandbox until Save copy turns it into a board', async ({ page, desk }) => {
  await page.getByRole('link', { name: 'browse examples' }).click();
  await page.getByRole('link', { name: 'Speed in a single moment' }).click();
  await shows(page, 'Speed in a single moment');
  expect(await address(page)).toBe('#example/speed');
  await expect(label(page)).toBeVisible();

  // all of it is on the screen, and below the title
  const seen = await page.evaluate(() => {
    const { board } = window.playground;
    return board.list().filter((o) => o.type !== 'thread').map((o) => board.camera.boxToScreen(o));
  });
  for (const { x, y, w, h } of seen) {
    expect(x).toBeGreaterThan(20);
    expect(y).toBeGreaterThan(50);
    expect(x + w).toBeLessThan(1440 - 20);
    expect(y + h).toBeLessThan(900 - 50);
  }

  // looking around is not changing anything
  await desk.drag([1400, 700], [1300, 760], [' ']);
  await page.keyboard.press('Shift+1');
  await page.waitForTimeout(500);
  expect(await address(page)).toBe('#example/speed');
  await page.getByRole('button', { name: 'All boards' }).click();
  await expect(page.getByText('No boards yet.')).toBeVisible();
  await page.keyboard.press('Escape');

  // `dt` is dragged in sandbox mode — still does not clutter Boards
  const dt = page.locator('.math').filter({ hasText: /^dt=0.5/ }).locator('[data-mark]').last();
  const at = (await dt.boundingBox())!;
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await desk.drag([x, y], [x - 30, y]);
  await expect(label(page)).toBeVisible();
  expect(await address(page)).toBe('#example/speed');

  // Explicitly clicking Save copy promotes it into Boards
  await label(page).click();
  await expect(label(page)).toHaveCount(0);
  const id = await page.evaluate(() => window.playground.board.id);
  expect(await address(page)).toBe(`#${id}`);
  await desk.saved();
  const before = await desk.objects();

  await page.reload();
  await desk.ready();
  await expect.poll(() => desk.objects()).toEqual(before);
  await expect(label(page)).toHaveCount(0);

  // it is a board like any other, and the example is what it was
  await page.getByRole('button', { name: 'All boards' }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText('Speed in a single moment');
  await page.getByRole('link', { name: 'Examples' }).click();
  await page.getByRole('link', { name: 'Speed in a single moment' }).click();
  await expect(label(page)).toBeVisible();
  expect(await page.evaluate(() => window.playground.board.id)).not.toBe(id);
  await expect(page.locator('.math').filter({ hasText: /^dt=0.5/ })).toBeVisible();
});

test('going back leads from an example to the others, and to the board before', async ({ page, desk }) => {
  await page.keyboard.press('r');
  await desk.drag([500, 300], [700, 400]);
  await desk.saved();
  const mine = await address(page);

  await page.getByRole('button', { name: 'All boards' }).click();
  await page.getByRole('link', { name: 'Examples' }).click();
  await page.getByRole('link', { name: 'A swing, step by step' }).click();
  await shows(page, 'A swing, step by step');
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Examples' })).toBeVisible();
  await page.goBack();
  await expect(cards(page)).toHaveCount(1);
  // under the page still lies the example, so this opens the board again
  await page.goBack();
  await shows(page, 'Untitled');
  expect(await address(page)).toBe(mine);
  expect(await desk.objects()).toHaveLength(1);
});

test('whoever changes their mind while something opens stays where they are', async ({ page, desk }) => {
  expect(await desk.objects()).toEqual([]);
  await page.getByRole('link', { name: 'browse examples' }).click();
  const link = page.getByRole('link', { name: 'A network learns' });
  await link.waitFor();
  // the click and the way back, before anything can have been opened
  await page.evaluate(async () => {
    const links = [...document.querySelectorAll('a')];
    links.find((a) => (a.getAttribute('aria-label') ?? a.textContent)?.includes('A network learns'))!.click();
    await new Promise((then) => setTimeout(then, 10));
    history.back();
  });
  await page.waitForTimeout(1200);
  await expect(page.getByRole('dialog', { name: 'Examples' })).toBeVisible();
  expect(await address(page)).toBe('#examples');

  // of two, the last one
  await page.evaluate(() => {
    location.hash = '#example/eigen';
    location.hash = '#example/dot';
  });
  await shows(page, 'The dot product is a shadow');
  expect(await address(page)).toBe('#example/dot');
});

test('examples are found by what books call them', async ({ page, desk }) => {
  await page.goto('/#examples');
  await page.reload();
  await desk.ready();
  const links = page.getByRole('dialog', { name: 'Examples' }).getByRole('listitem');
  await expect.poll(() => links.count()).toBeGreaterThan(40);
  await page.getByRole('searchbox').fill('fourier');
  await expect(links).toHaveCount(2);
  await page.getByRole('searchbox').fill('quaternions');
  await expect(page.getByText('No example is about "quaternions".')).toBeVisible();
  await page.getByRole('searchbox').fill('taylor');
  await page.keyboard.press('Enter');
  await shows(page, 'A curve from a single point');

  await page.keyboard.press('/');
  await page.keyboard.type('eigenvec');
  await page.getByRole('option', { name: /Directions that stay/ }).click();
  await shows(page, 'Directions that stay');
  expect(await address(page)).toBe('#example/eigen');

  await page.goto('/#example/nothing');
  await expect(page.getByRole('alert')).toContainText('There is no such example.');
  await expect.poll(() => address(page)).toBe('#example/eigen');
});

test('what is left to chance can be rolled again', async ({ page, desk }) => {
  await desk.open('/#example/rain');
  await page.reload();
  await desk.ready();
  const drops = () => page.locator('.math').filter({ hasText: /^4mean/ }).innerText();
  await expect.poll(drops).toMatch(/3\.\d/);
  const before = await drops();
  await page.locator('.math').filter({ hasText: /^P=random/ }).hover();
  await page.getByRole('button', { name: 'Roll again' }).first().click();
  await expect.poll(drops).not.toBe(before);
  const second = await drops();
  await page.keyboard.press('n');
  await expect.poll(drops).not.toBe(second);
  // and is still the same example
  await expect(label(page)).toBeVisible();
});

/** What the examples ask on purpose, with nobody having said what the letters are. */
const OPEN: Readonly<Record<string, number>> = {
  ladder: 1,
  taylor: 1,
  stretch: 1,
  order: 1,
  equations: 4,
  eigen: 4,
  euler: 1,
  heat: 4
};

/** Opens an example and says what is wrong with it. */
async function mistakesOf(page: Page, desk: Desk, id: string): Promise<string[]> {
  await page.evaluate((id) => void (location.hash = `#example/${id}`), id);
  await expect(label(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.playground.keeper.untouched && location.hash)).toBe(`#example/${id}`);
  await page.waitForTimeout(400);
  const { mistakes, open } = await page.evaluate(() => {
    const { board, kindOf, live, readObjects } = window.playground;
    const mistakes: string[] = [];
    let open = 0;
    const objects = board.list();
    const { left } = readObjects(JSON.parse(JSON.stringify(objects)));
    if (left) mistakes.push(`${left} things would not be read from a file`);
    for (const object of objects) {
      for (const line of kindOf(object).lines?.(object) ?? []) {
        const { state, problem } = live.read(line.ref ?? line.id);
        if (state === 'open') open++;
        else if (state !== 'ok') mistakes.push(`${object.type}, ${line.src}: ${state}, ${problem?.message}`);
      }
      if (object.type !== 'plane' && object.type !== 'space') continue;
      for (const { id, ref, src } of object.rows) {
        const why = live.unseen(ref ?? id, object.names);
        if (why) mistakes.push(`${src} shows nothing: ${why}`);
      }
    }
    const things = objects.filter(({ type }) => type !== 'thread' && type !== 'idea');
    for (const a of things) {
      for (const b of things) {
        const isOver = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        if (a.id < b.id && isOver) mistakes.push(`${a.type} and ${b.type} lie on each other`);
      }
    }
    for (const note of document.querySelectorAll('.note.fixed')) {
      const { right } = note.getBoundingClientRect();
      for (const line of note.querySelectorAll('.math > .line')) {
        const ends = [...line.querySelectorAll('*')].map((part) => part.getBoundingClientRect().right);
        const off = (Math.max(...ends) - right) / board.camera.z;
        if (off > 5) mistakes.push(`${line.textContent?.slice(0, 40)} sticks out by ${Math.round(off)}`);
      }
    }
    if (board.edits) mistakes.push(`${board.edits} changes by themselves`);
    return { mistakes, open };
  });
  if (open !== (OPEN[id] ?? 0)) mistakes.push(`${open} open lines`);
  return [...mistakes, ...desk.problems.splice(0)].map((what) => `${id}: ${what}`);
}

test('examples do not depend on the board that was open before', async ({ page, desk }) => {
  const all = () =>
    page.evaluate(async () => {
      const { SHELVES, drawn } = await window.playground.examples();
      return SHELVES.flatMap(({ examples }) => examples).map((example) => {
        // every id is another one each time, and so is what a network starts with
        const seen = new Map<string, number>();
        const text = JSON.stringify(drawn(example), (key, value) => (key === 'born' || key === 'params' ? 0 : value));
        const plain = text.replace(/"[\w-]{12}"/g, (id) => {
          if (!seen.has(id)) seen.set(id, seen.size);
          return `"#${seen.get(id)}"`;
        });
        return { id: example.id, plain };
      });
    });
  const before = await all();
  const names = [...'abcdfghklmnpqrstuvwxyzABCDFGHKLMNPQRSTUVWXYZ'].map((name) => `${name}=1`);
  await desk.note(names, 0, 0);
  const after = await all();
  const others = after.filter(({ plain }, i) => plain !== before[i].plain).map(({ id }) => id);
  expect(others).toEqual([]);
});

for (const shelf of ['Calculus', 'Linear algebra', 'Waves', 'Chance', 'Learning']) {
  test(`every example works: ${shelf}`, async ({ page, desk }) => {
    const ids = await page.evaluate(async (shelf) => {
      const { SHELVES } = await window.playground.examples();
      return SHELVES.find(({ title }) => title === shelf)!.examples.map(({ id }) => id);
    }, shelf);
    const mistakes: string[] = [];
    for (const id of ids) mistakes.push(...(await mistakesOf(page, desk, id)));
    expect(mistakes).toEqual([]);
  });
}
