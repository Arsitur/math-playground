/**
 * Starts the app on a free port and opens it in Chromium, for scripts that need to see or drive it.
 *
 *   import { stage } from '<repo>/scripts/stage.mjs';
 *   await stage(async ({ page, shot }) => {
 *     await page.mouse.dblclick(400, 300);
 *     await page.keyboard.type('dx=0.001');
 *     await shot('first-line');            // → .shots/first-line.png
 *   }, { name: 'notes' });
 *
 * Give each script its own `name`: it keeps the dependency caches of parallel runs apart. With
 * `gpu: true` it draws with the graphics card, for measuring how long that takes.
 * In development `window.playground` exposes `{ board, live, theme }`.
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function stage(play, options = {}) {
  const {
    name = 'stage',
    path = '/',
    width = 1440,
    height = 900,
    scale = 1,
    theme = 'night',
    touch = false,
    gpu = false,
    timeout = 15000
  } = options;
  const shots = resolve(root, '.shots');
  mkdirSync(shots, { recursive: true });

  const server = await createServer({
    root,
    configFile: resolve(root, 'vite.config.ts'),
    cacheDir: resolve(root, `node_modules/.vite-${name}`),
    logLevel: 'error',
    server: { port: 0, strictPort: false, hmr: false, watch: null }
  });
  let browser;
  const errors = [];
  try {
    await server.listen();
    const url = server.resolvedUrls.local[0].replace(/\/$/, '');
    // the small browser for tests draws without a graphics card, which says nothing about speed
    browser = await chromium.launch(gpu ? { channel: 'chromium', args: ['--use-angle=d3d11'] } : {});
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      hasTouch: touch
    });
    context.setDefaultTimeout(timeout);
    await context.addInitScript((t) => {
      if (!localStorage.getItem('math-playground:theme')) localStorage.setItem('math-playground:theme', t);
    }, theme);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console: ${m.text()}`);
    });
    await page.goto(url + path, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const shot = async (label, target = page) => {
      const file = resolve(shots, `${name}-${label}.png`);
      await target.screenshot({ path: file });
      console.log('shot', file);
      return file;
    };
    await play({ page, context, browser, url, shot, errors });
  } finally {
    await browser?.close();
    await server.close();
    if (errors.length) console.log('PROBLEMS\n' + [...new Set(errors)].join('\n'));
  }
}
