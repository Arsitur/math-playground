import type { ThreadObject } from '../../src/lib/board/types';
import { Desk, expect, test } from './desk';

/** All ideas in one place, and how one got there. */

const heading = (text: string) => ({
  type: 'heading',
  attrs: { level: 1 },
  content: [{ type: 'text', text }]
});

/** Something that came from something: a function, a sum over it, and what it was good for. */
async function story(desk: Desk) {
  const f = await desk.note(['f(x)=x^2', 'dx=0.1', 'x=0\\to 3'], -500, -250);
  const sum = await desk.note(['\\sum f(x)\\,dx'], -500, 100);
  const last = await desk.note(['9'], 200, 100);
  await desk.page.evaluate(
    ([a, b]) => {
      const { board } = window.playground;
      const tie = { type: 'thread', kind: 'link', label: 'so it is', x: 0, y: 0, w: 0, h: 0 };
      board.add({ ...tie, a, b } as never);
      board.select([]);
    },
    [sum.id, last.id]
  );
  return { f, sum, last };
}

const camera = (desk: Desk) => desk.page.evaluate(() => ({ ...window.playground.board.camera.now }));
const threads = async (desk: Desk) =>
  (await desk.objects()).filter((o): o is ThreadObject => o.type === 'thread');
/** The middle of something on the screen. */
async function middle(desk: Desk, id: string): Promise<[number, number]> {
  const { x, y, w, h } = await desk.place(id);
  return [x + w / 2, y + h / 2];
}

// ——— threads and branches ———

test('two things are tied with the arrow tool, and the thread can say why', async ({ page, desk }) => {
  const a = await desk.note(['f(x)=x^2'], -400, -200);
  const b = await desk.note(['g(x)=x^3'], 100, 100);
  await page.mouse.move(10, 450);
  await page.keyboard.press('a');
  const [from, to] = [await middle(desk, a.id), await middle(desk, b.id)];
  await desk.drag(from, to);
  const [thread] = await threads(desk);
  expect(thread).toMatchObject({ a: a.id, b: b.id, kind: 'link', label: '' });
  expect(await desk.selected()).toEqual([thread.id]);

  await page.keyboard.press('Enter');
  await page.keyboard.type('one more dimension');
  await page.keyboard.press('Enter');
  expect((await threads(desk))[0].label).toBe('one more dimension');

  // it follows what it ties, and goes with it
  await desk.select(b.id);
  await page.keyboard.press('Delete');
  expect(await threads(desk)).toEqual([]);
  await page.keyboard.press('Control+z');
  expect(await threads(desk)).toHaveLength(1);
});

test('a branch is a copy to try something else in, and says what is different', async ({ page, desk }) => {
  const { id } = await desk.note(['dx=0.1', 'x=0\\to 3', '\\sum x\\,dx'], -500, -200);
  await desk.select(id);
  await page.keyboard.press('b');
  const objects = await desk.objects();
  const [thread] = await threads(desk);
  expect(thread).toMatchObject({ kind: 'branch', a: id });
  const copy = objects.find((o) => o.idea === thread.b && o.type === 'note')!;
  expect(copy).toBeDefined();

  await page.evaluate((id) => {
    const { board } = window.playground;
    const note = board.get(id)!;
    if (note.type === 'note') {
      board.update(id, { doc: JSON.parse(JSON.stringify(note.doc).replace('dx=0.1', 'dx=0.01')) });
    }
  }, copy.id);
  // the two know nothing of each other
  await expect(desk.thing(id)).toContainText('30 pieces');
  await expect(desk.thing(copy.id)).toContainText('300 pieces');
});

// ——— how did I get here? ———

test('the way that led to something is walked with the arrow keys', async ({ page, desk }) => {
  const { f, last } = await story(desk);
  await desk.select(last.id);
  const before = await camera(desk);
  await page.keyboard.press('j');
  const panel = page.getByRole('complementary', { name: 'How did I get here?' });
  const stations = panel.locator('ol > li');
  await expect(stations).toHaveCount(3);
  await expect(stations.nth(0)).toContainText('f, x and dx come from here');
  await expect(stations.nth(2)).toContainText('so it is');
  await expect(panel).toContainText('The whole way');

  await page.keyboard.press('ArrowRight');
  await expect(panel).toContainText('1 of 3');
  await expect(stations.nth(0).getByRole('button')).toHaveAttribute('aria-current', 'step');
  await page.keyboard.press('ArrowLeft');
  await expect(panel).toContainText('The whole way');
  await page.keyboard.press('ArrowLeft');
  await expect(panel).toContainText('3 of 3');

  // the things themselves can be clicked, and nothing on the board can be changed meanwhile
  const steps = await page.evaluate(() => window.playground.board.log.length);
  await page.waitForTimeout(1100);
  await page.mouse.click(...(await middle(desk, f.id)));
  await expect(panel).toContainText('1 of 3');
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => window.playground.board.log.length)).toBe(steps);

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect.poll(() => camera(desk)).toEqual(before);
  expect(await desk.selected()).toEqual([last.id]);
});

test('from what came of something one can go on, or turn to something else', async ({ page, desk }) => {
  const { f, sum } = await story(desk);
  const other = await desk.note(['h=1'], -500, 250);
  await desk.select(f.id);
  await page.keyboard.press('j');
  const panel = page.getByRole('complementary', { name: 'How did I get here?' });
  await expect(panel).toContainText('Nothing on this board led here');
  const then = panel.locator('ul > li');
  await expect(then).toHaveCount(1);
  await then.getByRole('button').click();
  await expect(panel.locator('ol > li')).toHaveCount(2);
  expect(await page.evaluate(() => window.playground.board.looking !== null)).toBe(true);

  // something that is not on the way ends it
  await page.waitForTimeout(1100);
  await page.mouse.click(...(await middle(desk, other.id)));
  await expect(panel).toBeHidden();
  expect(await desk.selected()).toEqual([other.id]);

  // and so does a pen
  await desk.select(sum.id);
  await page.keyboard.press('j');
  await expect(panel).toBeVisible();
  await page.keyboard.press('p');
  await expect(panel).toBeHidden();
  await desk.drag([700, 500], [800, 560]);
  expect((await desk.objects()).some((o) => o.type === 'ink')).toBe(true);
});

// ——— the board through time ———

/** Steps that follow each other quickly would become one. */
const pause = (desk: Desk) => desk.page.waitForTimeout(2100);
const strip = (desk: Desk) => desk.page.getByRole('region', { name: 'The board through time' });
const time = (desk: Desk) => strip(desk).getByRole('slider', { name: 'Time' });

test('the board is seen as it was, and something from there is brought back', async ({ page, desk }) => {
  const a = await desk.note(['x=1', '\\int_0^x t^2\\,dt'], -300, -100);
  const b = await desk.note(['y=x+1'], 100, -100);
  await pause(desk);
  await desk.select(b.id);
  await page.keyboard.press('Delete');
  expect(await desk.objects()).toHaveLength(1);

  await page.keyboard.press('Shift+T');
  await expect(time(desk)).toHaveAttribute('aria-valuenow', '3');
  await page.keyboard.press('ArrowLeft');
  await expect(time(desk)).toHaveAttribute('aria-valuenow', '2');
  expect(await desk.objects()).toHaveLength(2);
  await expect(desk.thing(b.id)).toContainText('2');
  // while time runs only quick answers are given, and the exact ones when it stands still
  const exact = (line: string) =>
    page.evaluate((id) => window.playground.live.read(id).parts[0].exact, line);
  await expect.poll(() => exact(a.lines[1])).toBe('\\frac{1}{3}');

  // only to look at
  await page.waitForTimeout(500);
  const place = await middle(desk, b.id);
  await desk.drag(place, [place[0] + 100, place[1] + 60]);
  await page.mouse.click(...(await middle(desk, b.id)));
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.playground.board.log.length)).toBe(3);
  expect(await desk.selected()).toEqual([b.id]);

  await strip(desk).getByRole('button', { name: 'Bring note back' }).click();
  await expect(strip(desk)).toBeHidden();
  expect((await desk.objects()).map((o) => o.id)).toEqual([a.id, b.id]);
  await expect(desk.thing(b.id)).toContainText('2');
  await page.keyboard.press('Control+z');
  expect(await desk.objects()).toHaveLength(1);
});

test('dragging along the strip, playing it, and back to now', async ({ page, desk }) => {
  for (let i = 0; i < 6; i++) await desk.make('shape', { kind: 'rect', x: i * 120 - 400, y: -100 } as never);
  await page.getByRole('button', { name: 'The board through time' }).click();
  await expect(page.getByRole('navigation', { name: 'Tools' })).toBeHidden();
  const { x, y, width } = (await time(desk).boundingBox())!;
  await desk.drag([x + width - 12, y + 15], [x + 9 + (width - 18) / 2, y + 15]);
  expect(await desk.objects()).toHaveLength(3);
  await page.keyboard.press('Home');
  expect(await desk.objects()).toHaveLength(0);
  await page.keyboard.press('Space');
  await expect(strip(desk).getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(time(desk)).toHaveAttribute('aria-valuenow', '6');
  await expect(strip(desk).getByRole('button', { name: 'Play how it came about' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(strip(desk)).toBeHidden();
  expect(await desk.objects()).toHaveLength(6);
  expect(await page.evaluate(() => window.playground.board.log.length)).toBe(6);
});

test('from an earlier moment one goes on, on another board or on this one', async ({ page, desk }) => {
  await page.evaluate(() => (window.playground.board.name = 'Areas'));
  await desk.note(['a=1'], -300, -100);
  await desk.note(['b=2'], 100, -100);
  const here = page.url();

  await page.keyboard.press('Shift+T');
  await page.keyboard.press('ArrowLeft');
  await strip(desk).getByRole('button', { name: 'Continue from here' }).click();
  await expect(strip(desk)).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.playground.board.name)).toMatch(/^Areas, Today, \d\d:\d\d$/);
  expect(await desk.objects()).toHaveLength(1);
  await desk.note(['c=3'], 100, 100);
  await desk.saved();

  // the other one is as it was
  await page.goto(here);
  await desk.ready();
  expect(await desk.objects()).toHaveLength(2);
  expect(await page.evaluate(() => window.playground.board.name)).toBe('Areas');

  await page.keyboard.press('Shift+T');
  await page.keyboard.press('ArrowLeft');
  await strip(desk).getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Go back to this' }).click();
  await expect(strip(desk)).toBeHidden();
  expect(await desk.objects()).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect(await desk.objects()).toHaveLength(2);
});

// ——— all ideas ———

test('ideas are found, marked and gone to', async ({ page, desk }) => {
  const [area, , slope] = await page.evaluate(
    (doc) => {
      const { board } = window.playground;
      const idea = { type: 'idea', color: 'ink', w: 500, h: 300 };
      const ids = [
        { ...idea, title: 'Area of a circle', mood: 'question', x: -400, y: -200 },
        { ...idea, title: 'Rings', mood: 'none', x: -380, y: -150, w: 200, h: 200 },
        { ...idea, title: 'Slopes', mood: 'none', x: 4000, y: 3000 },
        { type: 'note', doc, size: 22, font: 'serif', color: 'ink', fixed: false, x: 0, y: 400, w: 200, h: 80 }
      ].map((draft) => board.add(draft as never)[0]);
      board.select([]);
      return ids;
    },
    { type: 'doc', content: [heading('A note of its own')] }
  );
  await page.keyboard.press('Shift+I');
  const panel = page.getByRole('complementary', { name: 'Ideas' });
  const rows = panel.locator('li');
  await expect(rows).toHaveCount(4);

  // what is typed goes into the search
  await page.keyboard.type('slo');
  await expect(rows).toHaveCount(1);
  await page.keyboard.press('Enter');
  expect(await desk.selected()).toEqual([slope]);
  await expect.poll(async () => (await desk.place(slope)).x).toBeLessThan(1000);
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(4);

  // marked right there, and then only the open questions
  await rows.filter({ hasText: 'Slopes' }).getByRole('button', { name: 'Not marked. Mark it' }).click();
  await page.getByRole('menuitemradio', { name: 'Open question' }).click();
  expect((await desk.get<'idea'>(slope)).mood).toBe('question');
  await panel.getByRole('button', { name: 'Open question: 2' }).click();
  await expect(rows).toHaveCount(2);
  expect(await rows.locator('.title').allInnerTexts()).toEqual(['Area of a circle', 'Slopes']);

  // from here to how one got there, and back to the list
  await rows.filter({ hasText: 'Area' }).hover();
  await rows.filter({ hasText: 'Area' }).getByRole('button', { name: 'How did I get here?' }).click();
  await expect(page.getByRole('complementary', { name: 'How did I get here?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeVisible();
  expect(area).toBeTruthy();
});

test('ideas of all other boards are there too, one click away', async ({ page, desk }) => {
  const make = (name: string, title: string) =>
    page.evaluate(
      ([name, title]) => {
        const { board } = window.playground;
        board.name = name;
        board.add({ type: 'idea', title, mood: 'insight', color: 'ink', x: 900, y: 700, w: 400, h: 300 } as never);
      },
      [name, title]
    );
  await make('Chapter 1', 'Rings');
  await desk.saved();
  const first = await page.evaluate(() => window.playground.board.id);
  await page.getByRole('button', { name: 'All boards' }).click();
  await page.getByRole('button', { name: 'New board' }).click();
  await expect.poll(() => desk.objects()).toEqual([]);
  await make('Chapter 2', 'Slopes');

  await page.keyboard.press('Shift+I');
  const panel = page.getByRole('complementary', { name: 'Ideas' });
  await expect(panel.locator('li')).toHaveCount(1);
  await panel.getByRole('radio', { name: 'All boards' }).click();
  await expect(panel.locator('li')).toHaveCount(2);
  expect(await panel.locator('h3').allInnerTexts()).toEqual([
    expect.stringContaining('Chapter 2'),
    expect.stringContaining('Chapter 1')
  ]);
  await panel.getByRole('button', { name: /^Rings/ }).click();
  await expect.poll(() => page.evaluate(() => window.playground.board.id)).toBe(first);
  const [idea] = await desk.objects();
  await expect.poll(() => desk.selected()).toEqual([idea.id]);
  // the one that was left is among the others now
  await expect(panel.locator('li')).toHaveCount(2);
  expect(await panel.locator('h3').first().innerText()).toContain('Chapter 1');
});
