import { expect, test, type Locator, type Page } from '@playwright/test';
import type { NoteNode, NoteObject } from '../../src/lib/board/types';
import type { playground } from '../../src/lib/dev';

declare global {
  interface Window {
    /** Only there in development, see `lib/dev.ts`. */
    playground: typeof playground;
  }
}

type Glyph = readonly [char: string, x: number, y: number];

/** Somebody who takes notes, with a plain keyboard and a mouse. */
class Writer {
  constructor(readonly page: Page) {}

  async open(): Promise<void> {
    // when a file is saved meanwhile, Vite would load the page again in the middle of a sentence
    await this.page.routeWebSocket(/^ws:/, () => {});
    await this.page.goto('/');
    await this.page.waitForFunction(() => window.playground?.board.loaded);
    await this.page.evaluate(() => document.fonts.ready.then(() => true));
  }

  /** Starts a new note with the tool of that name. */
  async start(how: 'text' | 'math', x: number, y: number): Promise<void> {
    await this.leave();
    await this.page.keyboard.press(how === 'math' ? 'm' : 't');
    await this.page.mouse.click(x, y);
  }

  async leave(): Promise<void> {
    await this.page.keyboard.press('Escape');
    await this.page.keyboard.press('Escape');
    await expect(this.page.locator('.ProseMirror')).toHaveCount(0);
  }

  /** Types lines one under another. */
  async type(...lines: string[]): Promise<void> {
    for (const [i, line] of lines.entries()) {
      if (i > 0) await this.page.keyboard.press('Enter');
      await this.page.keyboard.type(line);
    }
  }

  async press(...keys: string[]): Promise<void> {
    for (const key of keys) await this.page.keyboard.press(key);
  }

  /**
   * All notes, block by block: formulas in a sentence between ⟨ and ⟩, lines of math as they are.
   * The spaces that MathLive puts around signs are left out.
   */
  async written(): Promise<string[]> {
    const docs = await this.page.evaluate(() => {
      const { board } = window.playground;
      const notes = board.list().filter((o): o is NoteObject => o.type === 'note');
      return JSON.parse(JSON.stringify(notes.map((note) => note.doc))) as NoteNode[];
    });
    const bare = (node: NoteNode) => String(node.attrs?.src).replace(/\\[,:;! ]|\s+/g, '');
    const words = (node: NoteNode): string => {
      if (node.text !== undefined) return node.text;
      if (node.type === 'imath') return `⟨${bare(node)}⟩`;
      return node.type === 'math' ? bare(node) : (node.content ?? []).map(words).join('');
    };
    const blocks = (node: NoteNode): string[] =>
      /^(doc|.*list.*)$/.test(node.type) ? (node.content ?? []).flatMap(blocks) : [words(node)];
    return docs.flatMap(blocks);
  }

  /** A formula, counted from the first one on the board. */
  line(n: number): Locator {
    return this.page.locator('[data-line]').nth(n);
  }

  /** What the board says about it. */
  answer(n: number): Locator {
    return this.line(n).locator('.reading');
  }

  /** Every character of the notes and where it stands, also in the field of a formula. */
  glyphs(): Promise<Glyph[]> {
    return this.page.evaluate(() => {
      const found: [string, number, number][] = [];
      const range = document.createRange();
      const read = (text: Text) => {
        for (let i = 0; i < text.length; i++) {
          if (/[\s\u200b\u2060\ufeff]/.test(text.data[i])) continue;
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const { x, y, width } = range.getBoundingClientRect();
          if (width > 0) found.push([text.data[i], x, y]);
        }
      };
      const walk = (node: Node): void => {
        if (node instanceof Text) return read(node);
        const field = node instanceof Element && node.shadowRoot?.querySelector('[part=content]');
        (field || node).childNodes.forEach(walk);
      };
      document.querySelectorAll('.note .words').forEach(walk);
      return found;
    });
  }

  /** Characters that are not where they were. */
  async moved(before: readonly Glyph[]): Promise<string[]> {
    const now = await this.glyphs();
    const same = (a: Glyph, b: Glyph) =>
      a[0] === b[0] && Math.abs(a[1] - b[1]) < 0.05 && Math.abs(a[2] - b[2]) < 0.05;
    return before.filter((a) => !now.some((b) => same(a, b))).map(([char, x, y]) => `${char} ${x} ${y}`);
  }

  /** Where the middle of a word or a sign is that somebody wrote, at rest or not. */
  async find(char: string, nth = 0): Promise<{ x: number; y: number }> {
    return this.page.evaluate(
      ([char, nth]) => {
        const all: DOMRect[] = [];
        const walk = document.createTreeWalker(document.querySelector('.note')!, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const text = walk.currentNode as Text;
          if (text.parentElement!.closest('.reading')) continue;
          for (let at = text.data.indexOf(char); at >= 0; at = text.data.indexOf(char, at + 1)) {
            const range = document.createRange();
            range.setStart(text, at);
            range.setEnd(text, at + char.length);
            all.push(range.getBoundingClientRect());
          }
        }
        const { x, y, width, height } = all.at(nth)!;
        return { x: x + width / 2, y: y + height / 2 };
      },
      [char, nth] as const
    );
  }
}

let writer: Writer;
let problems: string[];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  writer = new Writer(page);
  await writer.open();
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

/** Pressed key by key, and the LaTeX it has to become. */
const TABLE: readonly (readonly [typed: string, latex: string])[] = [
  ['dx=0.001', 'dx=0.001'],
  ['x=0->3', 'x=0\\to3'],
  ['1/2', '\\frac{1}{2}'],
  ['x+1/2', 'x+\\frac{1}{2}'],
  ['sum x^2 dx', '\\sumx^2dx'],
  ['sum_x<2 x dx', '\\sum_{x<2}xdx'],
  ['sum_n=1^10 n', '\\sum_{n=1}^{10}n'],
  ['int_0^8 t(8-t)dt', '\\int_{0}^{8}t\\left(8-t\\right)dt'],
  ['f(x)=x(8-x)', 'f\\left(x\\right)=x\\left(8-x\\right)'],
  ['x_n+1=1+1/x_n', 'x_{n+1}=1+\\frac{1}{x_{n}}'],
  ['v_1+3', 'v_{1}+3'],
  ['lim_x->0 sin(x)/x', '\\lim_{x\\to0}\\frac{\\sin\\left(x\\right)}{x}'],
  ['rect(x,0,dx,x^2)', '\\operatorname{rect}\\left(x,0,dx,x^2\\right)'],
  ['tr(A)', '\\operatorname{tr}\\left(A\\right)'],
  ['d/dx x^3', '\\frac{d}{dx}x^3'],
  ['df/dx', '\\frac{df}{dx}'],
  ['x in [0,3]', 'x\\in\\left[0,3\\right]'],
  ['x<=3', 'x\\le3'],
  ['|x|', '\\left|x\\right|'],
  ['sqrt(2)', '\\sqrt{2}'],
  ['alpha', '\\alpha'],
  ['oo', '\\infty'],
  ['infinit', '\\infty'],
  ['A=[1,2;3,4]', 'A=\\left[1,2;3,4\\right]'],
  ['(1,2)', '\\left(1,2\\right)'],
  ['{x<0:-x,x}', '\\left\\{x<0:-x,x\\right\\}'],
  ['loss=(y-p)^2', 'loss=\\left(y-p\\right)^2'],
  ['area=3', 'area=3'],
  ['v_max=3', 'v_{max}=3'],
  // a bar with something under it looks back
  ['x^2|_3', '\\left.x^2\\right|_{3}'],
  ['1+dg/dt|_t=2 +1', '1+\\left.\\frac{dg}{dt}\\right|_{t=2}+1'],
  ['-e^-x|_0^oo', '-\\left.e^{-x}\\right|_{0}^{\\infty}'],
  ['x^3/3|_0^3=9', '\\left.\\frac{x^3}{3}\\right|_{0}^{3}=9'],
  ['[sin(x)]_0^pi/2', '\\left[\\sin\\left(x\\right)\\right]_{0}^{\\frac{\\pi}{2}}'],
  ['df/dx|_(1,2)', '\\left.\\frac{df}{dx}\\right|_{\\left(1,2\\right)}'],
  ['xy|_x=1,y=2 =2', '\\left.xy\\right|_{x=1,y=2}=2'],
  ['2|x-1|', '2\\left|x-1\\right|']
];

test('what is typed on a plain keyboard comes out as math', async () => {
  await writer.start('math', 300, 60);
  await writer.type(...TABLE.map(([typed]) => typed));
  await writer.leave();
  expect(await writer.written()).toEqual(TABLE.map(([, latex]) => latex));
});

test('a bar that looks back is taken away piece by piece', async () => {
  await writer.start('math', 300, 200);
  await writer.type('1+x^2|_x=3');
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await writer.press('Backspace');
    seen.push(...(await writer.written()));
  }
  expect(seen).toEqual([
    '1+\\left.x^2\\right|_{x=}',
    '1+\\left.x^2\\right|_{x}',
    '1+\\left.x^2\\right|_{}',
    '1+\\left.x^2\\right|',
    '1+x^2',
    '1+x^{}'
  ]);
});

test('sentences in Romanian and English keep their words, and their math becomes math', async () => {
  await writer.start('text', 200, 120);
  await writer.type(
    'Aria de sub x^2 de la 0 la 3 este suma x^2 dx, unde dx -> 0.',
    'Fie f(x)=x^2 și dx=0.001; jumătate e 1/2, dar 22/12/2026, și/sau, km/h și s-a rămân text.',
    'Suma de la n=1 la infinit din 1/n^2 este pi^2/6, iar radical din 2 nu e 1.5.',
    'The integral from 0 to 8 of t(8-t) dt is 256/3, i.e. about 85.3 m/s at 12:30.',
    'dx = 0.5',
    'x = 0 -> 3'
  );
  await writer.leave();
  expect(await writer.written()).toEqual([
    'Aria de sub ⟨x^2⟩ de la 0 la 3 este suma ⟨x^2dx⟩, unde ⟨dx\\to0⟩.',
    'Fie ⟨f\\left(x\\right)=x^2⟩ și ⟨dx=0.001⟩; jumătate e ⟨\\frac{1}{2}⟩, dar 22/12/2026, ' +
      'și/sau, km/h și s-a rămân text.',
    '⟨\\sum_{n=1}^{\\infty}\\frac{1}{n^2}⟩ este ⟨\\frac{\\pi^2}{6}⟩, iar ⟨\\sqrt{2}⟩ nu e 1.5.',
    '⟨\\int_{0}^{8}t\\left(8-t\\right)dt⟩ is ⟨\\frac{256}{3}⟩, i.e. about 85.3 m/s at 12:30.',
    'dx=0.5',
    'x=0\\to3'
  ]);
});

test('a word that became math can be taken back, and stays a word', async () => {
  await writer.start('text', 300, 200);
  await writer.type('deci 1/2 ');
  expect(await writer.written()).toEqual(['deci ⟨\\frac{1}{2}⟩ ']);
  await writer.press('Backspace');
  expect(await writer.written()).toEqual(['deci 1/2 ']);
  await writer.type('și x^2 ');
  expect(await writer.written()).toEqual(['deci 1/2 și ⟨x^2⟩ ']);
  // undo gives the word back too, before it takes away what was typed
  await writer.press('Control+z');
  expect(await writer.written()).toEqual(['deci 1/2 și x^2 ']);
  await writer.press('Control+z');
  expect(await writer.written()).toEqual(['deci 1/2 ']);
});

test('the caret walks through words and formulas', async () => {
  await writer.start('text', 300, 200);
  await writer.type('ab $xy$cd');
  // home, over the words, into the formula, and out again on the other side
  await writer.press('Home', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight');
  await writer.type('+');
  await writer.press('End', 'ArrowRight');
  await writer.type('!');
  expect(await writer.written()).toEqual(['ab ⟨x+y⟩!cd']);
  // a word at a time, where a formula is a word: nothing typed after that replaces it
  await writer.press('End', 'Control+ArrowLeft', 'Control+ArrowLeft', 'Control+ArrowLeft');
  await writer.type('z');
  expect(await writer.written()).toEqual(['ab z⟨x+y⟩!cd']);
  await writer.press('Control+Home');
  await writer.type('1');
  await writer.press('Control+End');
  await writer.type('2');
  expect(await writer.written()).toEqual(['1ab z⟨x+y⟩!cd2']);
});

test('lines of math and lines of words follow each other', async () => {
  await writer.start('text', 300, 200);
  // the equals sign makes it math, and Enter in an empty line of math goes back to words
  await writer.type('f(x) = x^2', '', 'cuvinte', '- unu', 'doi', '', '# Titlu', 'a = 2', 'b = 3');
  expect((await writer.written()).slice(-3)).toEqual(['Titlu', 'a=2', 'b=3']);
  // Backspace takes an empty one away and goes on in the line above it
  await writer.press('Backspace', 'Backspace', 'Backspace', 'Backspace');
  await writer.type('1');
  await writer.type('', '', 'gata');
  await writer.leave();
  expect(await writer.written()).toEqual([
    'f\\left(x\\right)=x^2',
    'cuvinte',
    'unu',
    'doi',
    'Titlu',
    'a=21',
    'gata'
  ]);
});

test('nothing moves when a note is entered, and nothing when it is left', async ({ page }) => {
  await writer.start('text', 240, 120);
  await writer.type('# Arii mici', 'Fie f(x)=x^2 și ');
  await writer.press('Control+b');
  await writer.type('suma');
  await writer.press('Control+b');
  await writer.type(' de la 0 la 3 din x^2 dx, adică 1/2 din ceva.', '- unu', 'radical din 2 aici', '');
  await writer.type('a = 1/2+sqrt(3)', 'int_0^8 t(8-t)dt');
  await writer.leave();
  await page.mouse.click(1200, 700);
  // exact answers take a moment longer
  await expect(writer.answer(5)).toContainText('≈ 85.3333');

  const note = page.locator('.note');
  const [rest, box] = [await writer.glyphs(), await note.boundingBox()];
  expect(rest.length).toBeGreaterThan(60);
  // into a word, into a formula in a sentence, and into a line of math
  for (const place of [await writer.find('mici'), await writer.find('f'), await writer.find('8', -1)]) {
    await page.mouse.dblclick(place.x, place.y);
    await expect(page.locator('.ProseMirror')).toHaveCount(1);
    expect(await writer.moved(rest)).toEqual([]);
    expect(await note.boundingBox()).toEqual(box);
    await writer.leave();
    await page.mouse.click(1200, 700);
    expect(await writer.moved(rest)).toEqual([]);
    expect(await note.boundingBox()).toEqual(box);
  }
});

test('the first click in a formula puts the caret where it was clicked', async ({ page }) => {
  await writer.start('math', 300, 200);
  await writer.type('abcde');
  await writer.leave();
  const c = await writer.find('c');
  await page.mouse.dblclick(c.x + 3, c.y);
  await writer.type('+');
  expect(await writer.written()).toEqual(['abc+de']);
});

test('in an open note every click takes the caret with it', async ({ page }) => {
  await writer.start('text', 300, 200);
  await writer.type('Aici $pq+1$ si', 'rs=2', 'uv+3');
  /** Clicks right after a character, and types without waiting. */
  const after = async (char: string, typed: string) => {
    const { x, y } = await writer.find(char);
    await page.mouse.click(x + 2, y);
    await writer.type(typed);
  };
  // on names and signs, from line to line, into the sentence and out of it
  await after('p', '8');
  await after('u', '7');
  await after('=', '4');
  await after('A', 'b');
  await after('r', '5');
  await after('+', '6');
  expect(await writer.written()).toEqual(['Abici ⟨p8q+61⟩ si', 'r5s=42', 'u7v+3']);
});

/** The area under a parabola, in pieces. */
const PARABOLA = ['x=0->3', 'dx=0.5', 'f(x)=x^2', 'sum f(x) dx'];
/** What the second line says. */
const dx = async (): Promise<string> => (await writer.written())[1];

test('a dragged number changes every answer, and is one step of undo', async ({ page }) => {
  await writer.start('math', 300, 200);
  await writer.type(...PARABOLA);
  await writer.leave();
  await expect(writer.answer(0)).toHaveText('6 pieces');
  await expect(writer.answer(3)).toHaveText('= 6.875');

  const number = (await writer.line(1).locator('[data-mark]').boundingBox())!;
  const [x, y] = [number.x + number.width / 2, number.y + number.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 24, y);
  expect(await dx()).toBe('dx=0.1');
  await expect(writer.answer(0)).toHaveText('30 pieces');
  await expect(writer.answer(3)).toHaveText('= 8.555');
  // smaller and smaller, but never nothing
  await page.mouse.move(x - 30, y);
  expect(await dx()).toBe('dx=0.09');
  await page.mouse.move(x - 84, y);
  expect(await dx()).toBe('dx=0.009');
  await page.mouse.move(x - 24, y);
  await page.mouse.up();
  expect(await dx()).toBe('dx=0.1');

  await writer.press('Control+z');
  expect(await dx()).toBe('dx=0.5');
  await expect(writer.answer(3)).toHaveText('= 6.875');
});

test('a slider follows the pointer, and play makes a nudge smaller by itself', async ({ page }) => {
  await writer.start('math', 300, 200);
  await writer.type('a=2', ...PARABOLA.slice(1), 'x=0->3');
  await writer.leave();
  await page.mouse.click(1200, 700);

  // the number gets longer on the way, and the slider stays where it is
  await writer.line(0).hover();
  const slider = page.getByRole('slider', { name: 'a', exact: true });
  const track = (await slider.boundingBox())!;
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width * 0.4, y);
  await page.mouse.down();
  const seen: number[] = [];
  for (let by = 1; by <= 30; by++) {
    await page.mouse.move(track.x + track.width * 0.4 + by, y);
    seen.push(Number((await writer.written())[0].slice(2)));
    expect((await slider.boundingBox())!.x).toBeCloseTo(track.x, 0);
  }
  await page.mouse.up();
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(seen.at(-1)).toBeGreaterThan(3);
  await writer.press('Control+z');
  expect((await writer.written())[0]).toBe('a=2');

  await writer.line(1).hover();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(dx, { intervals: [100] }).toBe('dx=0.125');
  await expect(writer.answer(3)).toHaveText('= 8.44531');
  await page.getByRole('button', { name: 'Pause' }).click();
  const paused = await dx();
  await page.waitForTimeout(900);
  expect(await dx()).toBe(paused);
  await writer.press('Control+z');
  expect(await dx()).toBe('dx=0.5');
});

test('a sum settles on its integral as the pieces shrink, and a claim about it says so', async ({
  page
}) => {
  await writer.start('math', 300, 200);
  await writer.type(...PARABOLA, 'sum f(x) dx = 9', 'int_0^3 f(x) dx = 9', '(a+b)^2 = a^2+b^2');
  await writer.leave();
  await expect(writer.answer(4)).toHaveText('off by 2.13, and equal as dx → 0');
  await expect(writer.answer(5)).toHaveText('true');
  await expect(writer.answer(6)).toHaveText(/^not always: with a = 1, b = 1 it is 4 and 2$/);

  await writer.line(3).hover();
  await page.getByRole('button', { name: 'Shrink dx' }).click();
  const table = page.getByRole('dialog', { name: 'As the nudge shrinks' });
  await expect(table.getByRole('row')).toHaveCount(6);
  await expect(table).toContainText('It settles on 9.');
  await writer.press('Escape');
  await expect(table).toHaveCount(0);
});

test('a mistake is only pointed out when the typing stops, and forgotten when it is repaired', async ({
  page
}) => {
  await writer.start('math', 300, 200);
  await writer.type('f(x)=x^2', 'f(1,2)');
  await expect(writer.answer(1)).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(writer.answer(1)).toHaveCount(0);
  await expect(writer.answer(1).locator('.problem')).toHaveCount(1);
  await writer.press('ArrowLeft', 'Backspace', 'Backspace');
  await expect(writer.answer(1)).toHaveText('= 1');

  // left unfinished, a line says what is missing
  await writer.press('End');
  await writer.type('+');
  await writer.leave();
  await expect(writer.answer(1)).toHaveText('Something is missing after +.');
});

test('a name without a value can be given one with a click', async ({ page }) => {
  await writer.start('math', 300, 200);
  await writer.type('q+1');
  await writer.leave();
  await expect(writer.answer(0)).toContainText('q has no value yet');
  await writer.answer(0).getByRole('button').first().click();
  expect(await writer.written()).toEqual(['q=1', 'q+1']);
  await expect(writer.answer(1)).toHaveText('= 2');
  await writer.press('Control+z');
  expect(await writer.written()).toEqual(['q+1']);
});

test('a formula in a sentence answers when it is asked', async ({ page }) => {
  await writer.start('text', 300, 200);
  await writer.type('Fie a=3, atunci $a^2=$ este aria, iar $a^3$ tace.', '2+3=');
  await writer.leave();
  await page.mouse.click(1200, 700);
  await expect(writer.answer(1)).toHaveText('9');
  await expect(writer.answer(3)).toHaveText('5');
  // the others keep it to themselves until somebody points at them
  await expect(writer.answer(2)).toHaveCount(0);
  await writer.line(2).hover();
  await expect(writer.answer(2)).toHaveText('= 27');

  const { x, y } = await writer.find('3');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y);
  await page.mouse.up();
  await expect(writer.answer(1)).toHaveText('25');
  // and it is still a question when one of its own numbers changes
  const two = await writer.find('2', -1);
  await page.mouse.move(two.x, two.y);
  await page.mouse.down();
  await page.mouse.move(two.x + 6, two.y);
  await page.mouse.up();
  await expect(writer.answer(3)).toHaveText('6');
  expect((await writer.written()).at(-1)).toBe('3+3=');
});

test.describe('with nothing but a finger', () => {
  test.use({ hasTouch: true });

  test('the keys come up on the screen, and stay from line to line', async ({ page }) => {
    const keyboard = page.locator('.ML__keyboard');
    const tap = async (target: Locator) => {
      const { x, y, width, height } = (await target.boundingBox())!;
      await page.touchscreen.tap(x + width / 2, y + height / 2);
    };
    const keys = keyboard.locator('.MLK__layer.is-visible :is(.MLK__keycap, .action)');
    const type = async (...labels: string[]) => {
      for (const label of labels) await tap(keys.filter({ hasText: label }).first());
    };
    const enter = () => tap(keys.last());

    await tap(page.getByRole('button', { name: 'Math' }));
    // where the keys are going to be
    await page.touchscreen.tap(300, 800);
    await expect(keyboard).toHaveClass(/is-visible/);
    // they slide in
    await expect(keyboard).not.toHaveClass(/animate/);
    const first = await keyboard.elementHandle();
    await type('dx', '=', '0', '.', '5');
    await enter();
    await type('x', '=', '0', '→', '3');
    await enter();
    await type('∑', 'x', 'dx');
    expect(await writer.written()).toEqual(['dx=0.5', 'x=0\\to3', '\\sumxdx']);
    // still the same ones, and what is written is not behind them
    expect(await first!.evaluate((e) => e.isConnected)).toBe(true);
    const [line, plate] = [writer.line(2), keyboard.locator('.MLK__plate')];
    const [low, top] = [(await line.boundingBox())!, (await plate.boundingBox())!];
    expect(low.y + low.height).toBeLessThan(top.y);

    // what a mouse finds by hovering is there once the typing stops
    await tap(line.getByRole('button', { name: 'Shrink dx' }));
    await expect(page.getByRole('dialog')).toContainText('It settles on 4.5.');
    await expect(keyboard).toHaveCount(0);
  });
});

test('a note without anything in it leaves no trace', async () => {
  await writer.start('text', 300, 200);
  await writer.leave();
  expect(await writer.written()).toEqual([]);
  // undo has nothing to bring back
  await writer.press('Control+z');
  expect(await writer.written()).toEqual([]);

  // emptied on purpose, it can be had back
  await writer.start('math', 300, 200);
  await writer.type('a=1');
  await writer.leave();
  await writer.press('Enter', 'Control+a', 'Control+a', 'Delete');
  await writer.leave();
  expect(await writer.written()).toEqual([]);
  await writer.press('Control+z');
  expect(await writer.written()).toEqual(['a=1']);
});
