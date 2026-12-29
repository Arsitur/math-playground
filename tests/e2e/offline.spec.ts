import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build, preview, type PreviewServer } from 'vite';

/** The finished app, as somebody uses it who has started it once. */
test.describe.configure({ mode: 'serial' });

const PORT = 5184;
const address = `http://localhost:${PORT}/`;
let folder: string;
let server: PreviewServer | null = null;

const serve = async () => {
  server = await preview({
    build: { outDir: folder },
    preview: { port: PORT, strictPort: true },
    logLevel: 'error'
  });
};
const stop = async () => {
  await server?.close();
  server = null;
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  folder = await mkdtemp(join(tmpdir(), 'math-playground-'));
  await build({ build: { outDir: folder, emptyOutDir: true }, logLevel: 'error' });
});
test.beforeEach(serve);
test.afterEach(stop);
test.afterAll(() => rm(folder, { recursive: true, force: true }));

/** Waits until all files are kept here. */
const kept = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => true));

test('what has been opened once opens without the program behind it', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(address);
  await kept(page);
  await page.keyboard.press('m');
  await page.mouse.click(400, 300);
  await page.keyboard.type('dx=0.001');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x=0->3');
  await page.keyboard.press('Enter');
  await page.keyboard.type('sum x^2dx');
  await expect(page.getByText('8.9955', { exact: false })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);

  await stop();
  await page.goto('about:blank');
  await page.goto(address);
  await expect(page.getByText('8.9955', { exact: false })).toBeVisible();

  // also the parts that are only fetched when somebody needs them
  await page.keyboard.press('/');
  await page.keyboard.type('Space');
  await page.keyboard.press('Enter');
  await page.mouse.click(900, 450);
  await expect(page.locator('[data-type="space"] canvas')).toBeVisible();
  await page.goto(`${address}#examples`);
  await expect(page.getByText('How far did the car go?')).toBeVisible();
  expect(problems).toEqual([]);
});

test('a new version is there at once, and the old copy goes when nobody uses it', async ({ context }) => {
  const first = await context.newPage();
  const about = (page: Page) => page.locator('meta[name="description"]');
  await first.goto(address);
  await kept(first);
  const names = () => first.evaluate(() => caches.keys());
  const [old] = await names();
  expect(await names()).toEqual([old]);

  const page = join(folder, 'index.html');
  await writeFile(page, (await readFile(page, 'utf8')).replace('An infinite board', 'A newer board'));
  const worker = join(folder, 'sw.js');
  const version = old.split('/')[1];
  await writeFile(worker, (await readFile(worker, 'utf8')).replace(version, 'newer'));

  await first.reload();
  await expect(about(first)).toHaveAttribute('content', /^A newer board/);
  await expect.poll(names).toEqual([old, 'math-playground/newer']);
  await first.close();

  const second = await context.newPage();
  await stop();
  await second.goto(address);
  await expect(about(second)).toHaveAttribute('content', /^A newer board/);
  await expect.poll(() => second.evaluate(() => caches.keys())).toEqual(['math-playground/newer']);
});
