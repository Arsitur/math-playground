import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const svgPath = resolve('docs/pictures/banner.svg');
const outPath = resolve('docs/pictures/banner.png');
const svg = readFileSync(svgPath, 'utf8');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2
  });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:#f8fafb;overflow:hidden">${svg}</body></html>`,
    { waitUntil: 'load' }
  );
  await page.screenshot({ path: outPath, fullPage: false });
  console.log(`Rendered ${outPath}`);
} finally {
  await browser.close();
}
