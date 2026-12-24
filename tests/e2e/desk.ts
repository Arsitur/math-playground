import { expect, test as base, type CDPSession, type Page } from '@playwright/test';
import type { Draft } from '../../src/lib/board/store.svelte';
import type { BoardObject, MathRow, ObjectOf, ObjectType } from '../../src/lib/board/types';
import type { playground } from '../../src/lib/dev';

declare global {
  interface Window {
    /** Only there in development, see `lib/dev.ts`. */
    playground: typeof playground;
  }
}

export type At = readonly [x: number, y: number];

type Init<T extends ObjectType> = Omit<Partial<ObjectOf<T>>, 'rows'> & {
  x: number;
  y: number;
  rows?: (string | Partial<MathRow>)[];
};

/** The board as one person with a mouse and a keyboard uses it. */
export class Desk {
  /** What the page has complained about. */
  problems: string[] = [];

  constructor(readonly page: Page) {
    page.on('pageerror', (e) => this.problems.push(e.message));
    page.on('console', (m) => {
      // a browser without a graphics card says how slow that is
      if (m.text().includes('GL Driver Message (OpenGL, Performance')) return;
      if (m.type() === 'error' || m.type() === 'warning') this.problems.push(m.text());
    });
  }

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

  async get<T extends ObjectType>(id: string): Promise<ObjectOf<T>> {
    const found = (await this.objects()).find((o) => o.id === id);
    expect(found, `an object with the id ${id}`).toBeDefined();
    return found as ObjectOf<T>;
  }

  selected(): Promise<string[]> {
    return this.page.evaluate(() => [...window.playground.board.selection]);
  }

  /** Selects these, as clicking on them would. */
  async select(...ids: string[]): Promise<void> {
    await this.page.evaluate((ids) => window.playground.board.select(ids), ids);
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
    const status = () => this.page.evaluate(() => window.playground.keeper.status);
    await expect.poll(status).toBe('saved');
  }

  // ——— putting things on the board, for tests that are not about writing them ———

  /** Lines of LaTeX as one note. */
  note(lines: readonly string[], x: number, y: number): Promise<{ id: string; lines: string[] }> {
    return this.page.evaluate(
      ({ lines, x, y }) => {
        const { board, findKind, mathNode, newId } = window.playground;
        const ids = lines.map(() => newId());
        const content = lines.map((src, i) => mathNode('math', { id: ids[i], src }));
        const draft = findKind('note')!.create!({ x, y }, { doc: { type: 'doc', content } } as never);
        const [id] = board.add(draft as Draft, { select: false });
        return { id, lines: ids };
      },
      { lines, x, y }
    );
  }

  /** Anything that has rows, with `rows` as LaTeX or as rows. */
  make<T extends ObjectType>(type: T, init: Init<T>): Promise<string> {
    return this.page.evaluate(
      ({ type, init }) => {
        const { board, findKind, newRow } = window.playground;
        const rows: MathRow[] = [];
        for (const row of init.rows ?? []) {
          rows.push(newRow(rows, typeof row === 'string' ? { src: row } : row));
        }
        const more = init.rows ? { rows } : {};
        const at = { x: init.x, y: init.y };
        const draft = findKind(type)!.create!(at, { ...init, ...more } as never);
        return board.add(draft as Draft, { select: false })[0];
      },
      { type, init: init as Init<ObjectType> }
    );
  }

  /** Where numbers on the axes of a plane are on the screen. */
  onPlane(id: string, u: number, v: number): Promise<{ x: number; y: number }> {
    return this.page.evaluate(
      ({ id, u, v }) => {
        const { board, windowOf } = window.playground;
        const plane = board.get(id) as ObjectOf<'plane'>;
        const w = windowOf(plane);
        return board.camera.toScreen({
          x: plane.x + ((u - w.x0) / (w.x1 - w.x0)) * plane.w,
          y: plane.y + ((w.y1 - v) / (w.y1 - w.y0)) * plane.h
        });
      },
      { id, u, v }
    );
  }

  /** Where numbers on the axes of a space are on the screen. */
  inSpace(id: string, ...p: number[]): Promise<{ x: number; y: number }> {
    return this.page.evaluate(
      ({ id, p }) => {
        const { board, Lens, Room } = window.playground;
        const { x, y, w, h, eye, range, even } = board.get(id) as ObjectOf<'space'>;
        const room = new Room(range, even);
        const [left, top] = new Lens(room, eye, w, h).project(room.place(p));
        return board.camera.toScreen({ x: x + left, y: y + top });
      },
      { id, p }
    );
  }

  /** Waits until the board stands still. Playwright scrolls what moves, and that pans the board. */
  async still(): Promise<void> {
    await this.page.waitForFunction(() => !window.playground.board.camera.moving);
  }

  /** Something on the board, as it is on the page. */
  thing(id: string) {
    return this.page.locator(`[data-object="${id}"]`);
  }

  /** A line in a note or in a panel. */
  line(id: string) {
    return this.page.locator(`[data-line="${id}"]`).first();
  }
}

/** What fingers do on the screen: where all of them are now. */
export const fingers = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', at: At[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });

/** An empty board. Whatever the page complains about during a test is a mistake. */
export const test = base.extend<{ desk: Desk }>({
  desk: async ({ page }, use) => {
    const desk = new Desk(page);
    await desk.open();
    await use(desk);
    expect(desk.problems).toEqual([]);
  }
});

export { expect };
