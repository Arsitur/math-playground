import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve('.');
const SVG_PATH = join(ROOT, 'public', 'icon.svg');
const svg = readFileSync(SVG_PATH, 'utf8');

// Full-bleed variant for iPadOS / Android maskable icons (obsidian fills 100% with zero transparent corners)
const fullBleedSvg = svg
  .replace(
    /<rect x="4" y="4" width="504" height="504" rx="116" fill="url\(#bg-04-twin-filament\)"\/>/,
    '<rect x="0" y="0" width="512" height="512" fill="url(#bg-04-twin-filament)"/>'
  )
  .replace(
    /<rect x="5\.5" y="5\.5" width="501" height="501" rx="114\.5"[^>]*\/>/,
    ''
  );

const temp1024 = join(tmpdir(), 'mp-icon-1024.png');

async function renderPng(browser, markup, size, outPath, omitBackground) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1
  });
  await page.setContent(
    `<!doctype html><html><head><style>*{margin:0;padding:0;border:0;}html,body{width:${size}px;height:${size}px;overflow:hidden;background:transparent;}svg{display:block;width:${size}px;height:${size}px;}</style></head><body>${markup}</body></html>`,
    { waitUntil: 'load' }
  );
  await page.screenshot({ path: outPath, omitBackground });
  await page.close();
  console.log(`Rendered ${outPath} (${size}x${size}${omitBackground ? ', alpha' : ', full-bleed'})`);
}

const browser = await chromium.launch();
try {
  // Transparent-corner squircle PNGs (web favicon, PWA, desktop .ico/.icns source)
  await renderPng(browser, svg, 192, join(ROOT, 'public', 'icon-192.png'), true);
  await renderPng(browser, svg, 512, join(ROOT, 'public', 'icon-512.png'), true);
  await renderPng(browser, svg, 1024, temp1024, true);

  // Full-bleed obsidian PNGs (iPad Home Screen & Android maskable icons — zero corner fringe)
  await renderPng(browser, fullBleedSvg, 180, join(ROOT, 'public', 'icon-180.png'), false);
  await renderPng(browser, fullBleedSvg, 512, join(ROOT, 'public', 'icon-mask-512.png'), false);
} finally {
  await browser.close();
}

// Regenerate every Tauri desktop/mobile icon asset (.ico, .icns, Square*Logo.png, ios/, android/)
try {
  const tauriBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execFileSync(tauriBin, ['tauri', 'icon', temp1024], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
} finally {
  rmSync(temp1024, { force: true });
}

// Also ensure public/icon.svg is normalized with LF endings
writeFileSync(SVG_PATH, svg.replace(/\r\n/g, '\n'), 'utf8');
console.log('Done regenerating all public and src-tauri icons.');
