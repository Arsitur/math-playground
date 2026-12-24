import { readFile } from 'node:fs/promises';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import type { BoardStore } from '../../src/lib/board/store.svelte';
import type { BoardObject } from '../../src/lib/board/types';

declare global {
  interface Window {
    /** Only there in development, see `main.ts`. */
    playground: { board: BoardStore };
  }
}

type At = readonly [x: number, y: number];

/** The board as one person with a mouse and a keyboard uses it. */
class Desk {
  constructor(readonly page: Page) {}

  async open(address = '/'): Promise<void> {
    await this.page.goto(address);
    await this.ready();
  }

  async ready(): Promise<void> {
    await this.page.waitForFunction(() => window.playground?.board.loaded);
  }

  /** Everything on the board, from back to front. */
  objects(): Promise<BoardObject[]> {
    return this.page.evaluate(() => {
      const { board } = window.playground;
      return JSON.parse(JSON.stringify(board.order.map((id) => board.get(id))));
    });
  }

  selected(): Promise<string[]> {
    return this.page.evaluate(() => [...window.playground.board.selection]);
  }

  /** Where an object is on the screen. */
  async place(id: string): Promise<{ x: number; y: number; w: number; h: number }> {
    return this.page.evaluate((id) => {
      const { board } = window.playground;
      const { x, y, w, h } = board.camera.boxToScreen(board.get(id)!);
      return { x, y, w, h };
    }, id);
  }

  async drag(from: At, to: At, keys: readonly string[] = []): Promise<void> {
    const { mouse, keyboard } = this.page;
    await mouse.move(...from);
    for (const key of keys) await keyboard.down(key);
    await mouse.down();
    await mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
    await mouse.move(...to, { steps: 4 });
    await mouse.up();
    for (const key of keys) await keyboard.up(key);
  }

  tool(name: string) {
    return this.page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name, exact: true });
  }

  /** Waits until everything on the board is stored, without hurrying it along. */
  async saved(): Promise<void> {
    const status = () =>
      this.page.evaluate(async (file) => {
        const { keeper } = await import(file);
        return keeper.status as string;
      }, '/src/lib/board/current.svelte.ts');
    await expect.poll(status).toBe('saved');
  }
}

let desk: Desk;
let problems: string[];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  desk = new Desk(page);
  await desk.open();
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

test('draws, selects, moves, resizes, undoes, and finds it all after a reload', async ({ page }) => {
  await expect(page.getByText('Double-click anywhere and write')).toBeVisible();

  await page.keyboard.press('r');
  await desk.drag([500, 300], [700, 400]);
  await expect(page.getByText('Double-click anywhere and write')).toBeHidden();
  let [box] = await desk.objects();
  expect(box).toMatchObject({ type: 'shape', kind: 'rect', w: 200, h: 100 });
  expect(await desk.selected()).toEqual([box.id]);

  // the pen stays in hand, everything else goes back to selecting
  await page.keyboard.press('p');
  await desk.drag([300, 500], [450, 560]);
  await desk.drag([300, 560], [450, 500]);
  await expect(desk.tool('Pen')).toHaveAttribute('aria-pressed', 'true');
  expect((await desk.objects()).map((o) => o.type)).toEqual(['shape', 'ink', 'ink']);

  // moved by its outline
  await page.keyboard.press('v');
  await desk.drag([560, 300], [610, 340]);
  [box] = await desk.objects();
  expect(await desk.place(box.id)).toMatchObject({ x: 550, y: 340, w: 200, h: 100 });

  // made larger by its corner
  await desk.drag([752, 442], [812, 482]);
  [box] = await desk.objects();
  expect(box.w).toBeCloseTo(260, 0);
  expect(box.h).toBeCloseTo(140, 0);

  // one step each, there and back
  await page.keyboard.press('Control+z');
  expect((await desk.objects())[0].w).toBe(200);
  await page.keyboard.press('Control+z');
  expect((await desk.place(box.id)).x).toBe(500);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  expect((await desk.objects())[0]).toEqual(box);

  const before = await desk.objects();
  await desk.saved();
  await page.reload();
  await desk.ready();
  expect(await desk.objects()).toEqual(before);
});

test('keeps what was drawn a moment before the page is gone', async ({ page }) => {
  await page.keyboard.press('p');
  await desk.drag([300, 300], [600, 420]);
  await page.reload();
  await desk.ready();
  const [stroke] = await desk.objects();
  expect(stroke).toMatchObject({ type: 'ink', pen: 'pen' });
  expect(stroke.w).toBeCloseTo(300, 0);
});

test('selects a region, and moves and scales everything in it together', async ({ page }) => {
  for (const x of [300, 500]) {
    await page.keyboard.press('o');
    await desk.drag([x, 300], [x + 100, 400]);
  }
  await page.keyboard.press('Escape');
  await desk.drag([250, 250], [650, 450]);
  expect(await desk.selected()).toHaveLength(2);

  await desk.drag([350, 300], [350, 360], ['Alt']);
  await desk.drag([602, 462], [902, 562]);
  const [a, b] = await desk.objects();
  expect(a.w).toBeCloseTo(200, 0);
  expect(b.w).toBeCloseTo(200, 0);
  expect(b.x - a.x).toBeCloseTo(400, 0);
  await page.keyboard.press('Control+z');
  expect((await desk.objects()).map((o) => o.w)).toEqual([100, 100]);
});

test('erases whole strokes, and only strokes', async ({ page }) => {
  await page.keyboard.press('r');
  await desk.drag([300, 200], [500, 300]);
  await page.keyboard.press('p');
  await desk.drag([300, 350], [500, 360]);
  await desk.drag([300, 400], [500, 410]);
  await page.keyboard.press('e');
  await desk.drag([400, 150], [400, 450]);
  expect((await desk.objects()).map((o) => o.type)).toEqual(['shape']);
  await page.keyboard.press('Control+z');
  expect(await desk.objects()).toHaveLength(3);
});

test('turns a stroke that is held at its end into the shape it looks like', async ({ page }) => {
  await page.keyboard.press('p');
  const { mouse } = page;
  await mouse.move(600, 300);
  await mouse.down();
  for (let i = 1; i <= 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    await mouse.move(500 + Math.cos(t) * 100 + (i % 3), 300 + Math.sin(t) * 97 - (i % 2));
  }
  await page.waitForTimeout(700);
  await mouse.up();
  const [circle] = await desk.objects();
  expect(circle.type).toBe('ink');
  expect(Math.abs(circle.w - circle.h)).toBeLessThan(1);
});

test('an idea holds what is put into it', async ({ page }) => {
  await page.keyboard.press('i');
  await desk.drag([300, 200], [800, 600]);
  await page.keyboard.type('Area is a sum');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await desk.drag([400, 300], [500, 400]);

  let [idea, box] = await desk.objects();
  expect(idea).toMatchObject({ type: 'idea', title: 'Area is a sum' });
  expect(box.idea).toBe(idea.id);

  // carried along, and copied along
  await page.keyboard.press('Escape');
  await desk.drag([300, 500], [360, 540], ['Alt']);
  const moved = await desk.objects();
  expect(moved[1].x - box.x).toBeCloseTo(60, 0);
  await page.keyboard.press('Control+d');
  const all = await desk.objects();
  expect(all).toHaveLength(4);
  expect(all[3].idea).toBe(all[2].id);

  // goes away with everything in it, and comes back the same way
  await page.keyboard.press('Delete');
  expect(await desk.objects()).toHaveLength(2);
  await page.keyboard.press('Control+z');
  expect(await desk.objects()).toEqual(all);

  // out of the idea, out of its reach
  await page.keyboard.press('Escape');
  [idea, box] = moved;
  const at = await desk.place(box.id);
  await desk.drag([at.x, at.y + 50], [120, 700], ['Alt']);
  expect((await desk.objects())[1].idea).toBeNull();
});

test('copies between boards, and lists, finds, renames and deletes them', async ({ page }) => {
  await page.keyboard.press('r');
  await desk.drag([500, 300], [700, 400]);
  await page.getByRole('button', { name: 'Untitled' }).click();
  await page.getByRole('textbox', { name: 'Name of the board' }).fill('Chapter 8');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+c');

  await page.getByRole('button', { name: 'All boards' }).click();
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(page.getByText('Double-click anywhere and write')).toBeVisible();
  await page.keyboard.press('Control+v');
  expect(await desk.objects()).toHaveLength(1);
  await desk.saved();

  await page.getByRole('button', { name: 'All boards' }).click();
  await expect(page.locator('.card')).toHaveCount(2);
  await page.getByRole('searchbox').fill('chap');
  await expect(page.locator('.card')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveTitle(/^Chapter 8/);

  // back is back
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Boards' })).toBeVisible();
  await page.getByRole('button', { name: 'More about Untitled' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: /Delete/ }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.card')).toHaveCount(1);
});

test('text from somewhere else becomes a note, and one undo takes it away', async ({ page }) => {
  await page.mouse.move(500, 400);
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'The area under a curve\nis a sum of thin rectangles');
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
  });
  await expect(page.getByText('is a sum of thin rectangles')).toBeVisible();
  const [note, ...others] = await desk.objects();
  expect(note.type).toBe('note');
  expect(others).toEqual([]);
  // selected, and nobody is left writing in it
  expect(await desk.selected()).toEqual([note.id]);
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect(await desk.objects()).toEqual([]);
});

test('exports a board and reads it back, and explains a file that is not one', async ({ page }) => {
  await page.keyboard.press('y');
  await desk.drag([300, 300], [600, 320]);
  await page.keyboard.press('a');
  await desk.drag([300, 400], [500, 500]);
  const before = await desk.objects();
  expect(before).toMatchObject([{ type: 'ink', pen: 'marker' }, { type: 'shape', kind: 'arrow' }]);

  const menu = page.getByRole('button', { name: 'Board menu' });
  const pick = async (item: string) => {
    await menu.click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  const [download] = await Promise.all([page.waitForEvent('download'), pick('Export board')]);
  expect(download.suggestedFilename()).toBe('Untitled.board.json');
  const buffer = await readFile(await download.path());

  await pick('New board');
  await expect.poll(async () => (await desk.objects()).length).toBe(0);
  const choose = async (name: string, buffer: Buffer) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pick('Import board')]);
    await chooser.setFiles({ name, mimeType: 'application/json', buffer });
  };
  await choose('x.board.json', buffer);
  await expect.poll(async () => (await desk.objects()).length).toBe(2);
  expect(await desk.objects()).toEqual(before);

  await choose('notes.json', Buffer.from('{"hello": 1}'));
  await expect(page.getByRole('alert')).toContainText('not a board');
  expect(await desk.objects()).toHaveLength(2);
});

test('everything can be found and done from the keyboard', async ({ page }) => {
  await page.keyboard.press('/');
  await page.keyboard.type('rect');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.mouse.click(600, 400);
  expect(await desk.objects()).toHaveLength(1);

  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+d');
  expect(await desk.objects()).toHaveLength(2);

  await page.keyboard.press('?');
  const list = page.getByRole('dialog', { name: 'Shortcuts' });
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  // Escape only closed what was on top
  expect(await desk.selected()).toHaveLength(1);
});

test('one thing that cannot be shown does not take the others along', async ({ page }) => {
  const swap = (broken: boolean) =>
    page.evaluate(
      async ([file, broken]) => {
        const { findKind, register } = await import(file as string);
        const kind = findKind('shape');
        const view = () => {
          throw new Error('broken on purpose');
        };
        register(broken ? { ...kind, view, whole: kind.view } : { ...kind, view: kind.whole });
      },
      ['/src/lib/objects/registry.ts', broken] as const
    );
  await page.keyboard.press('r');
  await desk.drag([300, 300], [500, 400]);
  await swap(true);
  await page.keyboard.press('o');
  await desk.drag([600, 300], [900, 400]);
  const [whole, broken] = await desk.objects();
  await expect(page.locator(`[data-object="${broken.id}"]`)).toContainText('cannot be shown');
  await expect(page.locator(`[data-object="${whole.id}"] rect`)).toBeVisible();

  // it is an object like any other, and gets another chance when it changes
  await swap(false);
  await desk.drag([750, 350], [750, 500]);
  expect((await desk.objects())[1]).toMatchObject({ id: broken.id, y: broken.y + 150 });
  await expect(page.locator(`[data-object="${broken.id}"] ellipse`)).toBeVisible();

  // whoever wrote the view is told
  expect(problems.length).toBeGreaterThan(0);
  problems = problems.filter((p) => !p.includes('broken on purpose'));
});

test('zooms around the pointer and never past its limits', async ({ page }) => {
  await page.keyboard.press('r');
  await desk.drag([500, 300], [700, 400]);
  await page.keyboard.press('Escape');
  const [box] = await desk.objects();
  await page.mouse.move(500, 300);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -500);
  await expect.poll(async () => (await desk.place(box.id)).w).toBeGreaterThan(250);
  const corner = await desk.place(box.id);
  expect(corner.x).toBeCloseTo(500, 0);
  expect(corner.y).toBeCloseTo(300, 0);
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400);
  await expect(page.getByRole('button', { name: '5%' })).toBeVisible();
  await page.keyboard.up('Control');
  await page.keyboard.press('Shift+1');
  await expect(page.getByRole('button', { name: '100%' })).toBeVisible();
});

test.describe('with fingers', () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });

  const fingers = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', at: At[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });

  test('draws with one, pinches with two, undoes with a tap of two', async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    const zoom = () => page.evaluate(() => window.playground.board.camera.z);
    await desk.tool('Pen').tap();
    await fingers(cdp, 'touchStart', [[300, 300]]);
    for (let i = 1; i <= 8; i++) await fingers(cdp, 'touchMove', [[300 + i * 20, 300 + i * 5]]);
    await fingers(cdp, 'touchEnd', []);
    expect(await desk.objects()).toHaveLength(1);

    // the first finger had begun a stroke, which was never meant
    await fingers(cdp, 'touchStart', [[400, 500]]);
    await fingers(cdp, 'touchMove', [[420, 505]]);
    await fingers(cdp, 'touchStart', [[420, 505], [600, 505]]);
    for (let i = 1; i <= 8; i++) {
      await fingers(cdp, 'touchMove', [[420 - i * 10, 505], [600 + i * 10, 505]]);
    }
    await fingers(cdp, 'touchEnd', []);
    expect(await desk.objects()).toHaveLength(1);
    expect(await zoom()).toBeGreaterThan(1.5);

    await fingers(cdp, 'touchStart', [[400, 500], [500, 500]]);
    await fingers(cdp, 'touchEnd', []);
    await expect.poll(async () => (await desk.objects()).length).toBe(0);
  });
});
